from __future__ import annotations

import asyncio
import importlib
import threading
from collections.abc import Sequence
from pathlib import Path
from typing import Any, Protocol, cast
from urllib.parse import urlparse

from app.chroma.chunker import load_and_chunk_knowledge_dir
from app.chroma.embedding import (
    DEFAULT_EMBEDDING_DIM,
    DEFAULT_LOCAL_HASH_MAX_DISTANCE,
    EmbeddingFunction,
    LocalHashEmbeddingFunction,
    build_embedding_function,
    cosine_distance,
    embed_query_text,
    resolve_default_max_distance,
)
from app.chroma.schemas import (
    ChromaCollectionNotFoundError,
    ChromaIngestSummary,
    ChromaQueryHit,
    ChromaUnavailableError,
    ChunkMetadataRecord,
    KnowledgeChunkRecord,
    KnowledgeVisibility,
)
from app.config import AppSettings
from app.rag.ports import RagUpstreamError
from app.rag.schemas import KnowledgeChunk


class VectorStoreAdapter(Protocol):
    """Protocol defining vector store backend capabilities."""

    def collection_exists(self) -> bool: ...

    def count(self) -> int: ...

    def upsert_chunks(self, chunks: Sequence[KnowledgeChunkRecord]) -> int: ...

    def query(
        self,
        query_text: str,
        *,
        top_k: int = 3,
        category: str | None = None,
        visibility: KnowledgeVisibility | None = None,
        max_distance: float = 0.65,
    ) -> list[ChromaQueryHit]: ...


class InMemoryVectorStoreAdapter:
    """Pure-Python in-memory vector store implementation for isolated test/CI execution."""

    def __init__(
        self,
        collection_name: str = "catering_knowledge",
        embedding_function: EmbeddingFunction | None = None,
    ) -> None:
        self.collection_name = collection_name
        self.embedding_function: EmbeddingFunction = (
            embedding_function if embedding_function is not None else LocalHashEmbeddingFunction()
        )
        self._chunks: dict[str, KnowledgeChunkRecord] = {}
        self._embeddings: dict[str, list[float]] = {}
        self._initialized: bool = False

    def collection_exists(self) -> bool:
        return self._initialized

    def count(self) -> int:
        return len(self._chunks)

    def reset_collection(self) -> None:
        self._chunks.clear()
        self._embeddings.clear()
        self._initialized = False

    def prune_stale_ids(self, keep_ids: set[str]) -> int:
        stale_ids = [cid for cid in self._chunks if cid not in keep_ids]
        for cid in stale_ids:
            self._chunks.pop(cid, None)
            self._embeddings.pop(cid, None)
        return len(stale_ids)

    def upsert_chunks(self, chunks: Sequence[KnowledgeChunkRecord]) -> int:
        self._initialized = True
        texts = [chunk.content for chunk in chunks]
        embeddings = self.embedding_function(texts)
        for chunk, emb in zip(chunks, embeddings, strict=True):
            self._chunks[chunk.chunk_id] = chunk
            self._embeddings[chunk.chunk_id] = emb
        return len(chunks)

    def query(
        self,
        query_text: str,
        *,
        top_k: int = 3,
        category: str | None = None,
        visibility: KnowledgeVisibility | None = None,
        max_distance: float = 0.65,
    ) -> list[ChromaQueryHit]:
        if not self.collection_exists():
            raise ChromaCollectionNotFoundError(
                f"Collection '{self.collection_name}' does not exist. Run ingest first."
            )

        query_emb = embed_query_text(self.embedding_function, query_text)
        scored_hits: list[ChromaQueryHit] = []

        for chunk_id, chunk in self._chunks.items():
            meta = chunk.metadata
            if not (meta.is_verified is True and meta.validation_status == "verified"):
                continue
            if category is not None and meta.category != category:
                continue
            if visibility is not None and meta.visibility != visibility:
                continue

            emb = self._embeddings[chunk_id]
            dist = cosine_distance(query_emb, emb)
            if dist <= max_distance:
                scored_hits.append(
                    ChromaQueryHit(
                        chunk_id=chunk.chunk_id,
                        content=chunk.content,
                        distance=round(dist, 4),
                        metadata=meta,
                    )
                )

        scored_hits.sort(key=lambda hit: hit.distance)
        return scored_hits[:top_k]

    def has_visibility_metadata(self) -> bool:
        if not self._chunks:
            return False
        return all(bool(chunk.metadata.visibility) for chunk in self._chunks.values())


class ChromaHttpVectorStoreAdapter:
    """HTTP client vector store adapter connecting to remote/local ChromaDB with lazy import.

    Uses ``LocalHashEmbeddingFunction`` by default for deterministic offline CI/testing,
    and accepts any pluggable ``EmbeddingFunction`` implementation (e.g. multilingual
    semantic embedding model or API provider configured for M2/M3 production deployment).
    """

    def __init__(
        self,
        chroma_url: str,
        collection_name: str = "catering_knowledge",
        embedding_function: EmbeddingFunction | None = None,
        timeout_seconds: float = 15.0,
    ) -> None:
        if timeout_seconds <= 0:
            raise ValueError(f"timeout_seconds must be positive, got {timeout_seconds}")
        self.chroma_url = chroma_url
        self.collection_name = collection_name
        self.timeout_seconds = float(timeout_seconds)
        self.embedding_function: EmbeddingFunction = (
            embedding_function
            if embedding_function is not None
            else LocalHashEmbeddingFunction(dim=DEFAULT_EMBEDDING_DIM)
        )

        parsed = urlparse(chroma_url)
        self.ssl_enabled: bool = parsed.scheme.lower() == "https"
        self.host: str = parsed.hostname or "127.0.0.1"
        if parsed.port is not None:
            self.port: int = parsed.port
        else:
            self.port = 443 if self.ssl_enabled else 8000

        self._client: Any = None
        self._collection: Any = None
        self._lock = threading.RLock()

    def _build_chroma_settings(self, chromadb_module: Any) -> Any | None:
        config_mod = getattr(chromadb_module, "config", None)
        settings_cls = getattr(config_mod, "Settings", None)
        if settings_cls is None or not callable(settings_cls):
            return None

        desired: dict[str, Any] = {
            "anonymized_telemetry": False,
            "chroma_query_request_timeout_seconds": self.timeout_seconds,
            "chroma_sysdb_request_timeout_seconds": self.timeout_seconds,
        }
        model_fields = getattr(settings_cls, "model_fields", None)
        if isinstance(model_fields, dict):
            kwargs = {k: v for k, v in desired.items() if k in model_fields}
        else:
            kwargs = desired

        try:
            return settings_cls(**kwargs)
        except Exception:
            try:
                return settings_cls(anonymized_telemetry=False)
            except Exception:
                return None

    def _get_client(self) -> Any:
        with self._lock:
            if self._client is not None:
                return self._client
            try:
                chromadb = importlib.import_module("chromadb")
            except Exception as exc:
                raise ChromaUnavailableError(
                    f"ChromaDB library is not installed: {exc}. Install with [rag] extra."
                ) from exc

            try:
                client_kwargs: dict[str, Any] = {
                    "host": self.host,
                    "port": self.port,
                    "ssl": self.ssl_enabled,
                }
                chroma_settings = self._build_chroma_settings(chromadb)
                if chroma_settings is not None:
                    client_kwargs["settings"] = chroma_settings
                self._client = chromadb.HttpClient(**client_kwargs)
                return self._client
            except Exception as exc:
                self._client = None
                self._collection = None
                raise ChromaUnavailableError(
                    f"Failed to connect to ChromaDB at {self.host}:{self.port}: {exc}"
                ) from exc

    def _get_collection(self, create_if_missing: bool = False) -> Any:
        with self._lock:
            if self._collection is not None:
                return self._collection

            client = self._get_client()
            try:
                if create_if_missing:
                    self._collection = client.get_or_create_collection(
                        name=self.collection_name,
                        metadata={"hnsw:space": "cosine"},
                    )
                else:
                    self._collection = client.get_collection(name=self.collection_name)
                return self._collection
            except Exception as exc:
                self._collection = None
                err_name = type(exc).__name__
                if "InvalidCollection" in err_name or "NotFoundError" in err_name:
                    raise ChromaCollectionNotFoundError(
                        f"Collection '{self.collection_name}' not found in ChromaDB."
                    ) from exc
                raise ChromaUnavailableError(f"ChromaDB collection access failed: {exc}") from exc

    def collection_exists(self) -> bool:
        client = self._get_client()
        try:
            collections = client.list_collections()
            return any(
                (c.name if hasattr(c, "name") else str(c)) == self.collection_name
                for c in collections
            )
        except Exception as exc:
            self._collection = None
            raise ChromaUnavailableError(f"Failed to list collections: {exc}") from exc

    def count(self) -> int:
        col = self._get_collection(create_if_missing=False)
        try:
            return int(col.count())
        except Exception as exc:
            self._collection = None
            raise ChromaUnavailableError(f"Failed to count collection items: {exc}") from exc

    def reset_collection(self) -> None:
        with self._lock:
            client = self._get_client()
            try:
                client.delete_collection(name=self.collection_name)
            except Exception as exc:
                err_name = type(exc).__name__
                if "InvalidCollection" not in err_name and "NotFoundError" not in err_name:
                    self._collection = None
                    raise ChromaUnavailableError(
                        f"Failed to reset ChromaDB collection '{self.collection_name}': {exc}"
                    ) from exc
            finally:
                self._collection = None

    def has_visibility_metadata(self) -> bool:
        with self._lock:
            col = self._get_collection(create_if_missing=False)
            try:
                sample = col.get(limit=5, include=["metadatas"])
                metadatas = sample.get("metadatas") if isinstance(sample, dict) else []
                if not metadatas:
                    return False
                return any(
                    isinstance(meta, dict) and meta.get("visibility") in {"public", "internal"}
                    for meta in metadatas
                )
            except Exception:
                return False

    def prune_stale_ids(self, keep_ids: set[str]) -> int:
        col = self._get_collection(create_if_missing=False)
        try:
            existing = col.get(include=[])
            existing_ids = existing.get("ids") if isinstance(existing, dict) else []
            stale_ids = [str(cid) for cid in (existing_ids or []) if str(cid) not in keep_ids]
            if stale_ids:
                col.delete(ids=stale_ids)
            return len(stale_ids)
        except Exception as exc:
            self._collection = None
            raise ChromaUnavailableError(f"Failed to prune stale ChromaDB chunks: {exc}") from exc

    def upsert_chunks(self, chunks: Sequence[KnowledgeChunkRecord]) -> int:
        if not chunks:
            return 0
        col = self._get_collection(create_if_missing=True)
        try:
            ids = [chunk.chunk_id for chunk in chunks]
            documents = [chunk.content for chunk in chunks]
            metadatas: list[dict[str, Any]] = [
                {
                    "doc_id": chunk.metadata.doc_id,
                    "source": chunk.metadata.source,
                    "category": chunk.metadata.category,
                    "version": chunk.metadata.version,
                    "validated_at": chunk.metadata.validated_at,
                    "validation_status": chunk.metadata.validation_status,
                    "is_verified": chunk.metadata.is_verified,
                    "visibility": chunk.metadata.visibility,
                }
                for chunk in chunks
            ]
            embeddings = self.embedding_function(documents)
            col.upsert(
                ids=ids,
                documents=documents,
                metadatas=metadatas,
                embeddings=embeddings,
            )
            return len(chunks)
        except ChromaUnavailableError:
            self._collection = None
            raise
        except Exception as exc:
            self._collection = None
            raise ChromaUnavailableError(f"ChromaDB upsert failed: {exc}") from exc

    def query(
        self,
        query_text: str,
        *,
        top_k: int = 3,
        category: str | None = None,
        visibility: KnowledgeVisibility | None = None,
        max_distance: float = 0.65,
    ) -> list[ChromaQueryHit]:
        col = self._get_collection(create_if_missing=False)
        try:
            query_emb = embed_query_text(self.embedding_function, query_text)
            where_filter: dict[str, Any] = {
                "$and": [
                    {"is_verified": True},
                    {"validation_status": "verified"},
                ]
            }
            if category is not None:
                where_filter["$and"].append({"category": category})
            if visibility is not None:
                where_filter["$and"].append({"visibility": visibility})

            results = col.query(
                query_embeddings=[query_emb],
                n_results=top_k,
                where=where_filter,
                include=["documents", "metadatas", "distances"],
            )

            hits: list[ChromaQueryHit] = []
            if not results or not results.get("ids") or not results["ids"][0]:
                return hits

            res_ids = results["ids"][0]
            res_docs = results["documents"][0] if results.get("documents") else []
            res_metas = results["metadatas"][0] if results.get("metadatas") else []
            res_dists = results["distances"][0] if results.get("distances") else []

            for idx, chunk_id in enumerate(res_ids):
                dist = float(res_dists[idx]) if idx < len(res_dists) else 0.0
                if dist > max_distance:
                    continue
                meta_dict = res_metas[idx] if idx < len(res_metas) else {}
                raw_vis = str(meta_dict.get("visibility", "")).strip().lower()
                resolved_vis: KnowledgeVisibility = (
                    cast(KnowledgeVisibility, raw_vis)
                    if raw_vis in {"public", "internal"}
                    else ("internal" if str(meta_dict.get("category", "")) == "sop" else "public")
                )
                meta = ChunkMetadataRecord(
                    doc_id=str(meta_dict.get("doc_id", "")),
                    source=str(meta_dict.get("source", "")),
                    category=str(meta_dict.get("category", "")),
                    version=str(meta_dict.get("version", "")),
                    validated_at=str(meta_dict.get("validated_at", "")),
                    validation_status=str(meta_dict.get("validation_status", "")),
                    is_verified=bool(meta_dict.get("is_verified", False)),
                    visibility=resolved_vis,
                )
                doc_content = str(res_docs[idx]) if idx < len(res_docs) else ""
                hits.append(
                    ChromaQueryHit(
                        chunk_id=chunk_id,
                        content=doc_content,
                        distance=round(dist, 4),
                        metadata=meta,
                    )
                )

            return hits
        except (ChromaCollectionNotFoundError, ChromaUnavailableError):
            self._collection = None
            raise
        except Exception as exc:
            self._collection = None
            raise ChromaUnavailableError(f"ChromaDB query execution failed: {exc}") from exc


class ChromaKnowledgeService:
    """Service facade providing verified knowledge base indexing and semantic retrieval."""

    def __init__(
        self,
        *,
        adapter: VectorStoreAdapter,
        default_knowledge_dir: Path,
        default_max_distance: float = DEFAULT_LOCAL_HASH_MAX_DISTANCE,
    ) -> None:
        self._adapter = adapter
        self.default_knowledge_dir = default_knowledge_dir
        self.default_max_distance = default_max_distance

    @property
    def adapter(self) -> VectorStoreAdapter:
        return self._adapter

    def resolve_knowledge_dir(self, relative_dir: str | None = None) -> Path:
        """Resolve an optional relative directory strictly within default_knowledge_dir."""
        allowed_root = self.default_knowledge_dir.resolve()
        if relative_dir is None:
            return allowed_root
        trimmed = relative_dir.strip()
        if not trimmed:
            return allowed_root
        if ".." in trimmed or trimmed.startswith(("/", "\\")) or ":" in trimmed:
            raise ValueError("Path traversal or absolute directory path is not permitted.")

        candidate = (allowed_root / trimmed).resolve()
        if not candidate.is_relative_to(allowed_root):
            raise ValueError("Requested knowledge directory escapes the allowed root.")
        return candidate

    def ingest_directory(
        self,
        knowledge_dir: Path | None = None,
        *,
        reset: bool = False,
    ) -> ChromaIngestSummary:
        target_dir = knowledge_dir if knowledge_dir is not None else self.default_knowledge_dir
        if not target_dir.exists() or not target_dir.is_dir():
            raise FileNotFoundError(f"Knowledge directory not found: {target_dir}")

        if reset:
            reset_fn = getattr(self._adapter, "reset_collection", None)
            if callable(reset_fn):
                reset_fn()

        count_before = self._adapter.count() if self._adapter.collection_exists() else 0
        chunks = load_and_chunk_knowledge_dir(target_dir)
        files_processed = len({chunk.metadata.source for chunk in chunks})
        upserted = self._adapter.upsert_chunks(chunks)

        is_full_root_ingest = target_dir.resolve() == self.default_knowledge_dir.resolve()
        if is_full_root_ingest and chunks:
            prune_fn = getattr(self._adapter, "prune_stale_ids", None)
            if callable(prune_fn):
                prune_fn({chunk.chunk_id for chunk in chunks})

        total = self._adapter.count()
        coll_name = getattr(self._adapter, "collection_name", "catering_knowledge")
        is_idempotent = (total == upserted) if count_before == 0 else (total == count_before)

        return ChromaIngestSummary(
            collection_name=coll_name,
            files_processed=files_processed,
            chunks_upserted=upserted,
            total_chunks=total,
            idempotent=is_idempotent,
        )

    def check_readiness(self) -> tuple[bool, bool, int]:
        """Return (chroma_reachable, collection_exists, chunk_count) without raising."""
        try:
            exists = self._adapter.collection_exists()
            if not exists:
                return True, False, 0
            return True, True, max(0, int(self._adapter.count()))
        except Exception:
            return False, False, 0

    def has_visibility_metadata(self) -> bool:
        """Verify ingested chunks carry AI V2 visibility metadata without raising."""
        checker = getattr(self._adapter, "has_visibility_metadata", None)
        if not callable(checker):
            return True
        try:
            return bool(checker())
        except Exception:
            return False

    def query(
        self,
        query_text: str,
        *,
        top_k: int = 3,
        category: str | None = None,
        visibility: KnowledgeVisibility | None = None,
        max_distance: float | None = None,
    ) -> list[ChromaQueryHit]:
        stripped = query_text.strip()
        if not stripped:
            raise ValueError("Query text cannot be blank.")

        dist_threshold = max_distance if max_distance is not None else self.default_max_distance
        if visibility is not None:
            return self._adapter.query(
                stripped,
                top_k=top_k,
                category=category,
                visibility=visibility,
                max_distance=dist_threshold,
            )
        return self._adapter.query(
            stripped,
            top_k=top_k,
            category=category,
            max_distance=dist_threshold,
        )

    async def search(
        self,
        query: str,
        *,
        top_k: int = 3,
        category: str | None = None,
        visibility: KnowledgeVisibility | None = None,
    ) -> list[KnowledgeChunk]:
        try:
            hits = await asyncio.to_thread(
                self.query,
                query,
                top_k=top_k,
                category=category,
                visibility=visibility,
            )
        except ChromaCollectionNotFoundError:
            return []
        except ChromaUnavailableError as exc:
            raise RagUpstreamError(
                "ChromaDB knowledge base is temporarily unavailable.",
                retryable=True,
            ) from exc

        return [
            KnowledgeChunk(
                chunk_id=hit.chunk_id,
                content=hit.content,
                distance=hit.distance,
                source=hit.metadata.source,
                category=hit.metadata.category,
                version=hit.metadata.version,
                validated_at=hit.metadata.validated_at,
                validation_status="verified",
                is_verified=hit.metadata.is_verified,
                visibility=hit.metadata.visibility,
            )
            for hit in hits
        ]


def resolve_default_knowledge_dir() -> Path:
    """Locate curated data/knowledge directory in both monorepo and Docker container layouts."""
    current = Path(__file__).resolve()
    for parent in current.parents:
        candidate = parent / "data" / "knowledge"
        if candidate.is_dir():
            return candidate
    parents = current.parents
    fallback_root = parents[min(4, len(parents) - 1)]
    return fallback_root / "data" / "knowledge"


def build_default_chroma_service(settings: AppSettings) -> ChromaKnowledgeService:
    """Factory creating production ChromaKnowledgeService using AppSettings configuration.

    Selects the configured embedding provider from ``EMBEDDING_MODEL`` (falling back to
    deterministic ``LocalHashEmbeddingFunction`` when unset) and applies the calibrated
    ``CHROMA_MAX_DISTANCE`` cosine similarity threshold.
    """
    default_dir = resolve_default_knowledge_dir()
    embedding_fn = build_embedding_function(settings)
    max_distance = resolve_default_max_distance(settings)
    adapter = ChromaHttpVectorStoreAdapter(
        chroma_url=settings.chroma_url,
        collection_name=settings.chroma_collection_name,
        embedding_function=embedding_fn,
        timeout_seconds=settings.rag_timeout_seconds,
    )
    return ChromaKnowledgeService(
        adapter=adapter,
        default_knowledge_dir=default_dir,
        default_max_distance=max_distance,
    )
