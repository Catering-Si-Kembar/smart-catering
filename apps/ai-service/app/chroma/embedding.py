from __future__ import annotations

import hashlib
import importlib
import json
import math
import re
import threading
import urllib.error
import urllib.request
from collections import OrderedDict
from collections.abc import Mapping, Sequence
from typing import Any, Final, Protocol

from app.chroma.schemas import ChromaUnavailableError
from app.config import AppSettings

DEFAULT_EMBEDDING_DIM: Final[int] = 384
DEFAULT_LOCAL_HASH_MAX_DISTANCE: Final[float] = 0.65
DEFAULT_SEMANTIC_MAX_DISTANCE: Final[float] = 0.55
# Empirically calibrated on Proxmox CT 104 for Qwen3-Embedding-0.6B with asymmetric query
# instruction (16 Indonesian paraphrases max=0.4378, hardest OOD min=0.5007 -> +0.0629 gap).
DEFAULT_QWEN3_MAX_DISTANCE: Final[float] = 0.47
DEFAULT_QWEN3_QUERY_INSTRUCTION: Final[str] = (
    "Given a catering customer or staff query in Indonesian, "
    "retrieve relevant menu, policy, FAQ, or SOP passages."
)
DEFAULT_EMBEDDING_BATCH_SIZE: Final[int] = 32
DEFAULT_QUERY_CACHE_SIZE: Final[int] = 256
LOCAL_MODEL_PREFIXES: Final[tuple[str, ...]] = ("local:", "hf:")


class EmbeddingFunction(Protocol):
    """Protocol for pluggable text embedding providers (offline CI or semantic production)."""

    def __call__(self, input: Sequence[str]) -> list[list[float]]: ...


CATERING_SYNONYM_MAP: Final[dict[str, tuple[str, ...]]] = {
    "dp": ("uang", "muka", "down", "payment", "dp"),
    "down": ("dp", "uang", "muka"),
    "payment": ("pembayaran", "tagihan", "bayar", "transfer", "pelunasan"),
    "pembayaran": ("payment", "transfer", "lunas", "pelunasan", "tagihan", "dp"),
    "katering": ("catering", "katering", "konsumsi"),
    "catering": ("catering", "katering", "konsumsi"),
    "order": ("pesanan", "pemesanan", "order", "porsi"),
    "pesanan": ("order", "pemesanan", "pesan", "porsi"),
    "pemesanan": ("order", "pesanan", "pesan", "porsi"),
    "ongkir": ("ongkos", "kirim", "pengantaran", "antar", "ongkir"),
    "pengantaran": ("kirim", "antar", "pengiriman", "delivery"),
    "revisi": ("perubahan", "reschedule", "ubah", "ganti", "revisi"),
    "batal": ("pembatalan", "cancel", "refund", "pengembalian"),
    "pembatalan": ("batal", "cancel", "refund", "pengembalian"),
    "refund": ("pengembalian", "dana", "batal", "pembatalan"),
    "tumpeng": ("tumpeng", "kuning", "liwet", "tampah"),
    "snack": ("snack", "kue", "box"),
    "prasmanan": ("buffet", "prasmanan", "silver", "gold"),
    "sop": ("standar", "operasional", "prosedur", "sop"),
    "lead": ("lead", "time", "waktu", "tenggat", "jadwal"),
}


def l2_normalize(vector: Sequence[float]) -> list[float]:
    """L2-normalize a numeric embedding vector for consistent cosine distance calculation."""
    floats = [float(x) for x in vector]
    norm = math.sqrt(sum(x * x for x in floats))
    if norm > 0.0:
        return [x / norm for x in floats]
    return [0.0] * len(floats)


def cosine_distance(a: Sequence[float], b: Sequence[float]) -> float:
    """Compute cosine distance between two L2-normalized vectors in [0.0, 2.0]."""
    if len(a) != len(b):
        raise ValueError(f"Vector dimension mismatch: {len(a)} vs {len(b)}")
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    return max(0.0, min(2.0, 1.0 - dot))


class LocalHashEmbeddingFunction:
    """Deterministic pure-Python feature hashing embedding function for offline CI/test."""

    provider_name: str = "local-hash"

    def __init__(self, dim: int = DEFAULT_EMBEDDING_DIM) -> None:
        if dim <= 0:
            raise ValueError(f"Embedding dimension must be positive, got {dim}")
        self.dim = dim

    def embed_text(self, text: str) -> list[float]:
        cleaned = re.sub(r"[^a-z0-9\s]", " ", text.lower())
        raw_words = [w for w in cleaned.split() if len(w) >= 2]
        if not raw_words:
            return [0.0] * self.dim

        expanded_words: list[str] = []
        for word in raw_words:
            expanded_words.append(word)
            synonyms = CATERING_SYNONYM_MAP.get(word)
            if synonyms:
                expanded_words.extend(synonyms)

        vec = [0.0] * self.dim

        # Unigrams (weight 2.0)
        for w in expanded_words:
            digest = hashlib.blake2b(f"u:{w}".encode(), digest_size=8).digest()
            val = int.from_bytes(digest, "big")
            sign = 1.0 if ((val >> 16) & 1) == 0 else -1.0
            vec[val % self.dim] += sign * 2.0

        # Bigrams (weight 1.5)
        for i in range(len(expanded_words) - 1):
            bg = f"b:{expanded_words[i]}_{expanded_words[i + 1]}"
            digest = hashlib.blake2b(bg.encode("utf-8"), digest_size=8).digest()
            val = int.from_bytes(digest, "big")
            sign = 1.0 if ((val >> 16) & 1) == 0 else -1.0
            vec[val % self.dim] += sign * 1.5

        # Character 3-grams (weight 0.6)
        for w in raw_words:
            for j in range(len(w) - 2):
                c3 = f"c:{w[j : j + 3]}"
                digest = hashlib.blake2b(c3.encode("utf-8"), digest_size=8).digest()
                val = int.from_bytes(digest, "big")
                sign = 1.0 if ((val >> 16) & 1) == 0 else -1.0
                vec[val % self.dim] += sign * 0.6

        return l2_normalize(vec)

    def __call__(self, input: Sequence[str]) -> list[list[float]]:
        return [self.embed_text(item) for item in input]


class OpenAICompatibleEmbeddingFunction:
    """Semantic embedding provider calling any OpenAI-compatible ``/embeddings`` API.

    Supports OpenAI, Google Gemini OpenAI-compatibility endpoints, OpenRouter, LiteLLM,
    or local Ollama/vLLM servers. Uses ``httpx`` when available and falls back to stdlib
    ``urllib.request`` so base CI stays dependency-free.
    """

    def __init__(
        self,
        *,
        model: str,
        base_url: str,
        api_key: str = "",
        timeout_seconds: float = 15.0,
        query_instruction: str | None = None,
        batch_size: int = DEFAULT_EMBEDDING_BATCH_SIZE,
        query_cache_size: int = DEFAULT_QUERY_CACHE_SIZE,
    ) -> None:
        if not model.strip():
            raise ValueError("Embedding model name must not be empty.")
        if timeout_seconds <= 0:
            raise ValueError(f"timeout_seconds must be positive, got {timeout_seconds}")
        if batch_size <= 0:
            raise ValueError(f"batch_size must be positive, got {batch_size}")
        if query_cache_size < 0:
            raise ValueError(f"query_cache_size must be non-negative, got {query_cache_size}")
        self.model = model.strip()
        self.base_url = base_url.strip().rstrip("/")
        self._api_key = api_key.strip()
        self.timeout_seconds = float(timeout_seconds)
        self.batch_size = int(batch_size)
        self.query_cache_size = int(query_cache_size)
        if query_instruction is None:
            self.query_instruction = (
                DEFAULT_QWEN3_QUERY_INSTRUCTION if is_qwen3_embedding_model(self.model) else ""
            )
        else:
            self.query_instruction = query_instruction.strip()
        self.provider_name = f"openai-compatible:{self.model}"
        self._http_client: Any = None
        self._http_lock = threading.Lock()
        self._query_cache: OrderedDict[str, list[float]] = OrderedDict()
        self._cache_lock = threading.Lock()

    def _get_httpx_client(self, httpx: Any) -> Any:
        with self._http_lock:
            if self._http_client is None:
                self._http_client = httpx.Client(
                    timeout=self.timeout_seconds,
                    limits=httpx.Limits(max_connections=10, max_keepalive_connections=5),
                )
            return self._http_client

    def close(self) -> None:
        with self._http_lock:
            if self._http_client is not None:
                try:
                    self._http_client.close()
                finally:
                    self._http_client = None

    def resolve_endpoint(self) -> str:
        if not self.base_url:
            raise ChromaUnavailableError(
                "EMBEDDING_BASE_URL or LLM_BASE_URL must be configured when EMBEDDING_MODEL is set."
            )
        if self.base_url.endswith("/embeddings"):
            return self.base_url
        if self.base_url.endswith(("/v1", "/openai")):
            return f"{self.base_url}/embeddings"
        return f"{self.base_url}/v1/embeddings"

    def _post_json(
        self,
        endpoint: str,
        headers: Mapping[str, str],
        payload: dict[str, Any],
    ) -> tuple[int, Any]:
        try:
            httpx = importlib.import_module("httpx")
        except ImportError:
            httpx = None

        if httpx is not None:
            try:
                client = self._get_httpx_client(httpx)
                response = client.post(endpoint, headers=dict(headers), json=payload)
                body = response.json() if response.content else {}
                return int(response.status_code), body
            except Exception as exc:
                raise ChromaUnavailableError(f"Embedding API request failed: {exc}") from exc

        data_bytes = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(
            endpoint,
            data=data_bytes,
            headers=dict(headers),
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_seconds) as resp:  # noqa: S310
                raw = resp.read().decode("utf-8")
                parsed: Any = json.loads(raw) if raw.strip() else {}
                return int(resp.status), parsed
        except urllib.error.HTTPError as exc:
            raw_err = exc.read().decode("utf-8", errors="replace")
            try:
                parsed_err: Any = json.loads(raw_err) if raw_err.strip() else {}
            except ValueError:
                parsed_err = {"detail": raw_err[:200]}
            return int(exc.code), parsed_err
        except Exception as exc:
            raise ChromaUnavailableError(f"Embedding API request failed: {exc}") from exc

    def _embed_batch(self, texts: list[str]) -> list[list[float]]:
        endpoint = self.resolve_endpoint()
        headers: dict[str, str] = {
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"

        payload: dict[str, Any] = {
            "model": self.model,
            "input": texts,
        }
        status_code, body = self._post_json(endpoint, headers, payload)
        if status_code != 200:
            raise ChromaUnavailableError(
                f"Embedding provider '{self.model}' returned HTTP {status_code}."
            )
        if not isinstance(body, Mapping):
            raise ChromaUnavailableError("Embedding provider returned malformed JSON payload.")

        raw_data = body.get("data")
        if not isinstance(raw_data, list) or len(raw_data) != len(texts):
            raise ChromaUnavailableError(
                "Embedding provider returned unexpected number of embedding vectors."
            )

        indexed_vectors: list[tuple[int, list[float]]] = []
        for fallback_idx, item in enumerate(raw_data):
            if not isinstance(item, Mapping):
                raise ChromaUnavailableError("Malformed item in embedding provider response.")
            raw_vec = item.get("embedding")
            if not isinstance(raw_vec, list) or not raw_vec:
                raise ChromaUnavailableError("Missing embedding vector in provider response.")
            raw_index = item.get("index", fallback_idx)
            order_idx = int(raw_index) if isinstance(raw_index, int) else fallback_idx
            indexed_vectors.append((order_idx, l2_normalize(raw_vec)))

        indexed_vectors.sort(key=lambda pair: pair[0])
        return [vec for _, vec in indexed_vectors]

    def clear_query_cache(self) -> None:
        with self._cache_lock:
            self._query_cache.clear()

    def format_query_text(self, query_text: str) -> str:
        """Apply asymmetric instruction framing for query embeddings when configured."""
        if not self.query_instruction:
            return query_text
        return f"Instruct: {self.query_instruction}\nQuery: {query_text}"

    def embed_query(self, query_text: str) -> list[float]:
        """Embed a single retrieval query with optional instruction prefix and bounded LRU cache."""
        cache_key = query_text.strip().lower()
        if self.query_cache_size > 0 and cache_key:
            with self._cache_lock:
                cached = self._query_cache.get(cache_key)
                if cached is not None:
                    self._query_cache.move_to_end(cache_key)
                    return list(cached)

        formatted = self.format_query_text(query_text)
        vector = self._embed_batch([formatted])[0]

        if self.query_cache_size > 0 and cache_key:
            with self._cache_lock:
                self._query_cache[cache_key] = list(vector)
                self._query_cache.move_to_end(cache_key)
                while len(self._query_cache) > self.query_cache_size:
                    self._query_cache.popitem(last=False)
        return vector

    def __call__(self, input: Sequence[str]) -> list[list[float]]:
        texts = list(input)
        if not texts:
            return []

        results: list[list[float]] = []
        for start in range(0, len(texts), self.batch_size):
            batch = texts[start : start + self.batch_size]
            results.extend(self._embed_batch(batch))
        return results


class SentenceTransformerEmbeddingFunction:
    """Lazy-loaded local multilingual SentenceTransformer embedding provider.

    Activated when ``EMBEDDING_MODEL`` uses a ``local:`` or ``hf:`` prefix
    (for example ``local:intfloat/multilingual-e5-small``).
    """

    def __init__(self, model_name: str) -> None:
        cleaned = model_name.strip()
        if not cleaned:
            raise ValueError("SentenceTransformer model_name must not be empty.")
        self.model_name = cleaned
        self.provider_name = f"sentence-transformers:{self.model_name}"
        self._model: Any = None

    def _get_model(self) -> Any:
        if self._model is not None:
            return self._model
        try:
            st_mod = importlib.import_module("sentence_transformers")
        except Exception as exc:
            raise ChromaUnavailableError(
                f"sentence-transformers is not installed: {exc}. "
                "Install it or configure an OpenAI-compatible EMBEDDING_MODEL."
            ) from exc

        try:
            self._model = st_mod.SentenceTransformer(self.model_name)
            return self._model
        except Exception as exc:
            self._model = None
            raise ChromaUnavailableError(
                f"Failed to load SentenceTransformer model '{self.model_name}': {exc}"
            ) from exc

    def __call__(self, input: Sequence[str]) -> list[list[float]]:
        texts = list(input)
        if not texts:
            return []
        model = self._get_model()
        try:
            encoded = model.encode(texts, normalize_embeddings=True)
            rows = encoded.tolist() if hasattr(encoded, "tolist") else encoded
            return [l2_normalize(row) for row in rows]
        except Exception as exc:
            raise ChromaUnavailableError(f"SentenceTransformer encoding failed: {exc}") from exc


def is_qwen3_embedding_model(model: str) -> bool:
    """Return True for Qwen3-Embedding family models that benefit from query instruction framing."""
    return "qwen3-embedding" in model.strip().lower()


def embed_query_text(embedding_function: EmbeddingFunction, query_text: str) -> list[float]:
    """Embed a retrieval query using asymmetric ``embed_query`` when supported by the provider."""
    query_fn = getattr(embedding_function, "embed_query", None)
    if callable(query_fn):
        result: list[float] = query_fn(query_text)
        return result
    return embedding_function([query_text])[0]


def is_semantic_embedding_configured(settings: AppSettings) -> bool:
    """Return True when a non-hash production semantic embedding model is configured."""
    model = settings.embedding_model.strip()
    return bool(model) and model.lower() != "local-hash"


def resolve_default_max_distance(settings: AppSettings) -> float:
    """Resolve calibrated cosine distance threshold from settings and active embedding mode."""
    if settings.chroma_max_distance is not None:
        return settings.chroma_max_distance
    if is_qwen3_embedding_model(settings.embedding_model):
        return DEFAULT_QWEN3_MAX_DISTANCE
    if is_semantic_embedding_configured(settings):
        return DEFAULT_SEMANTIC_MAX_DISTANCE
    return DEFAULT_LOCAL_HASH_MAX_DISTANCE


def build_embedding_function(settings: AppSettings) -> EmbeddingFunction:
    """Construct the active EmbeddingFunction based on ``EMBEDDING_MODEL`` settings."""
    raw_model = settings.embedding_model.strip()
    if not raw_model or raw_model.lower() == "local-hash":
        return LocalHashEmbeddingFunction(dim=DEFAULT_EMBEDDING_DIM)

    lowered = raw_model.lower()
    for prefix in LOCAL_MODEL_PREFIXES:
        if lowered.startswith(prefix):
            local_model_name = raw_model[len(prefix) :].strip()
            if not local_model_name:
                raise ValueError(
                    f"EMBEDDING_MODEL with prefix '{prefix}' must specify a model name."
                )
            return SentenceTransformerEmbeddingFunction(model_name=local_model_name)

    base_url = settings.embedding_base_url.strip() or settings.llm_base_url.strip()
    api_key = settings.embedding_api_key.strip() or settings.llm_api_key.strip()
    return OpenAICompatibleEmbeddingFunction(
        model=raw_model,
        base_url=base_url,
        api_key=api_key,
        timeout_seconds=settings.rag_timeout_seconds,
    )


def describe_embedding_provider(embedding_function: EmbeddingFunction) -> str:
    """Return a concise non-secret identifier for the active embedding provider."""
    provider = getattr(embedding_function, "provider_name", None)
    if isinstance(provider, str) and provider.strip():
        return provider.strip()
    return type(embedding_function).__name__
