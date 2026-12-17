from __future__ import annotations

from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.chroma.chunker import chunk_markdown_body, load_and_chunk_knowledge_dir
from app.chroma.client import (
    ChromaCollectionNotFoundError,
    ChromaHttpVectorStoreAdapter,
    ChromaKnowledgeService,
    ChromaUnavailableError,
    InMemoryVectorStoreAdapter,
    resolve_default_knowledge_dir,
)
from app.chroma.ingest import DEFAULT_EVAL_SAMPLES, evaluate_knowledge_base_hit_at_3
from app.main import create_app
from app.rag.ports import RagUpstreamError
from app.rag.schemas import AgentContext
from app.rag.service import AgenticRagService, evaluate_retrieval_hit_at_3

REPO_ROOT = Path(__file__).resolve().parents[3]
KNOWLEDGE_DIR = REPO_ROOT / "data" / "knowledge"
REQUIRED_DOMAIN_FILES: tuple[str, ...] = (
    "menus.md",
    "faq.md",
    "sop.md",
    "payment_policy.md",
)


def _build_in_memory_service() -> ChromaKnowledgeService:
    return ChromaKnowledgeService(
        adapter=InMemoryVectorStoreAdapter(collection_name="catering_knowledge"),
        default_knowledge_dir=KNOWLEDGE_DIR,
    )


def test_knowledge_base_has_all_four_curated_domains_and_four_pic_metadata_fields() -> None:
    for filename in REQUIRED_DOMAIN_FILES:
        file_path = KNOWLEDGE_DIR / filename
        assert file_path.is_file(), f"Missing required knowledge file: {filename}"

    chunks = load_and_chunk_knowledge_dir(KNOWLEDGE_DIR)
    assert len(chunks) >= 12, f"Expected >= 12 curated chunks across 4 domains, got {len(chunks)}"

    sources_seen = {chunk.metadata.source for chunk in chunks}
    assert set(REQUIRED_DOMAIN_FILES).issubset(sources_seen)

    for chunk in chunks:
        assert chunk.chunk_id.strip() != ""
        assert 80 <= len(chunk.content) <= 650
        meta = chunk.metadata
        assert meta.doc_id.strip() != ""
        assert meta.source in REQUIRED_DOMAIN_FILES
        assert meta.category in {"menu", "faq", "sop", "payment"}
        assert meta.version.strip() != ""
        assert meta.validated_at.strip() != ""
        assert meta.validation_status == "verified"
        assert meta.is_verified is True


def test_ingest_is_strictly_idempotent_across_repeated_runs() -> None:
    service = _build_in_memory_service()

    first = service.ingest_directory(KNOWLEDGE_DIR)
    second = service.ingest_directory(KNOWLEDGE_DIR)

    assert first.files_processed >= 4
    assert first.chunks_upserted >= 12
    assert first.total_chunks == first.chunks_upserted
    assert second.files_processed == first.files_processed
    assert second.chunks_upserted == first.chunks_upserted
    assert second.total_chunks == first.total_chunks
    assert second.idempotent is True


def test_unverified_draft_documents_are_excluded_from_production_queries(
    tmp_path: Path,
) -> None:
    verified_doc = tmp_path / "faq.md"
    verified_doc.write_text(
        (
            "---\n"
            "doc_id: faq_verified_01\n"
            "source: faq.md\n"
            "category: faq\n"
            'version: "1.0"\n'
            'validated_at: "2026-11-27"\n'
            "validation_status: verified\n"
            "is_verified: true\n"
            "---\n\n"
            "## Minimal Order Nasi Box\n"
            "Pemesanan minimal nasi box Catering Si Kembar adalah 20 box untuk area Yogyakarta.\n"
        ),
        encoding="utf-8",
    )
    draft_doc = tmp_path / "draft_promo.md"
    draft_doc.write_text(
        (
            "---\n"
            "doc_id: promo_draft_01\n"
            "source: draft_promo.md\n"
            "category: faq\n"
            'version: "0.1"\n'
            'validated_at: "2026-11-27"\n'
            "validation_status: draft\n"
            "is_verified: false\n"
            "---\n\n"
            "## Promo Rahasia Belum Disetujui\n"
            "Diskon khusus 90 persen untuk promo simulasi internal yang belum divalidasi PIC.\n"
        ),
        encoding="utf-8",
    )

    service = _build_in_memory_service()
    service.ingest_directory(tmp_path)

    hits = service.query("promo rahasia diskon 90 persen simulasi internal", top_k=5)
    assert all(hit.metadata.is_verified for hit in hits)
    assert all(hit.metadata.validation_status == "verified" for hit in hits)
    assert all(hit.metadata.source != "draft_promo.md" for hit in hits)


@pytest.mark.anyio
async def test_hit_at_3_evaluation_and_no_source_threshold_rejection() -> None:
    service = _build_in_memory_service()
    service.ingest_directory(KNOWLEDGE_DIR)

    assert all(sample.category is None for sample in DEFAULT_EVAL_SAMPLES)
    eval_result = evaluate_knowledge_base_hit_at_3(service)
    assert eval_result.unfiltered is True
    assert eval_result.total_positive_queries >= 12
    assert eval_result.hit_rate_at_3 >= 0.85
    assert eval_result.chunk_hit_rate_at_3 >= 0.85
    assert eval_result.metadata_complete_ratio == 1.0
    assert eval_result.total_negative_queries >= 4
    assert eval_result.negative_rejection_rate == 1.0

    rag_report = await evaluate_retrieval_hit_at_3(service, DEFAULT_EVAL_SAMPLES)
    assert rag_report.total_queries >= 12
    assert rag_report.hit_rate_at_3 >= 0.85
    assert rag_report.metadata_complete_ratio == 1.0


def test_chroma_http_adapter_parses_local_and_vps_urls() -> None:
    local_adapter = ChromaHttpVectorStoreAdapter(
        chroma_url="http://127.0.0.1:8000",
        collection_name="catering_knowledge",
    )
    vps_adapter = ChromaHttpVectorStoreAdapter(
        chroma_url="http://chroma:8000",
        collection_name="catering_knowledge",
    )
    https_adapter = ChromaHttpVectorStoreAdapter(
        chroma_url="https://chroma.internal.example",
        collection_name="catering_knowledge",
    )

    assert (local_adapter.host, local_adapter.port, local_adapter.ssl_enabled) == (
        "127.0.0.1",
        8000,
        False,
    )
    assert (vps_adapter.host, vps_adapter.port, vps_adapter.ssl_enabled) == (
        "chroma",
        8000,
        False,
    )
    assert (https_adapter.host, https_adapter.port, https_adapter.ssl_enabled) == (
        "chroma.internal.example",
        443,
        True,
    )


def test_fastapi_chroma_ingest_query_and_problem_details_contracts() -> None:
    service = _build_in_memory_service()
    secret = "chroma-internal-secret-test-999"
    app = create_app(
        env={"APP_ENV": "test", "DOCS_ENABLED": "true", "INTERNAL_SERVICE_SECRET": secret},
        chroma_service=service,
    )
    client = TestClient(app)

    unauth = client.post("/api/v1/chroma/query", json={"query": "minimal order nasi box"})
    assert unauth.status_code == 401
    assert unauth.headers["content-type"].startswith("application/problem+json")

    headers = {"X-Internal-Token": secret}

    # Before ingest: collection does not exist -> 404 RFC 9457
    not_ready = client.post(
        "/api/v1/chroma/query",
        json={"query": "Berapa minimal order nasi box?"},
        headers=headers,
    )
    assert not_ready.status_code == 404
    assert not_ready.headers["content-type"].startswith("application/problem+json")

    # Ingest twice -> idempotent 200 OK
    ingest_1 = client.post("/api/v1/chroma/ingest", json={}, headers=headers)
    assert ingest_1.status_code == 200
    data_1 = ingest_1.json()["data"]
    assert data_1["files_processed"] >= 4
    assert data_1["total_chunks"] == data_1["chunks_upserted"]

    ingest_2 = client.post("/api/v1/chroma/ingest", json={}, headers=headers)
    assert ingest_2.status_code == 200
    assert ingest_2.json()["data"]["total_chunks"] == data_1["total_chunks"]
    assert ingest_2.json()["data"]["idempotent"] is True

    # Query with matching domain -> 200 OK with 4 PIC metadata fields
    query_ok = client.post(
        "/api/v1/chroma/query",
        json={"query": "Berapa ketentuan minimal DP pembayaran katering?", "top_k": 3},
        headers=headers,
    )
    assert query_ok.status_code == 200
    q_data = query_ok.json()["data"]
    assert q_data["total_hits"] >= 1
    first_hit = q_data["results"][0]
    assert first_hit["metadata"]["source"] == "payment_policy.md"
    assert first_hit["metadata"]["is_verified"] is True
    assert first_hit["metadata"]["validation_status"] == "verified"
    assert first_hit["metadata"]["version"]
    assert first_hit["metadata"]["validated_at"]

    # Query without source in KB -> 200 OK with empty results
    no_source = client.post(
        "/api/v1/chroma/query",
        json={"query": "Bagaimana cara konfigurasi kernel Linux Ubuntu di server AWS?"},
        headers=headers,
    )
    assert no_source.status_code == 200
    assert no_source.json()["data"]["results"] == []
    assert no_source.json()["data"]["total_hits"] == 0

    # Validation 422 on empty query & path traversal on ingest
    bad_query = client.post("/api/v1/chroma/query", json={"query": "   "}, headers=headers)
    assert bad_query.status_code == 422
    assert bad_query.headers["content-type"].startswith("application/problem+json")

    bad_dir = client.post(
        "/api/v1/chroma/ingest",
        json={"knowledge_dir": "../../etc"},
        headers=headers,
    )
    assert bad_dir.status_code == 422
    assert bad_dir.headers["content-type"].startswith("application/problem+json")

    # OpenAPI 3.1.0 documents both endpoints
    spec = client.get("/openapi.json").json()
    assert spec["openapi"] == "3.1.0"
    assert "/api/v1/chroma/query" in spec["paths"]
    assert "/api/v1/chroma/ingest" in spec["paths"]
    assert "404" in spec["paths"]["/api/v1/chroma/query"]["post"]["responses"]
    assert "503" in spec["paths"]["/api/v1/chroma/query"]["post"]["responses"]


def test_fastapi_chroma_returns_503_when_vector_store_unavailable(
    make_client: Callable[[Mapping[str, str | None] | None], TestClient],
) -> None:
    class _BrokenAdapter:
        def collection_exists(self) -> bool:
            raise ChromaUnavailableError("ChromaDB server unreachable.")

        def count(self) -> int:
            raise ChromaUnavailableError("ChromaDB server unreachable.")

        def upsert_chunks(self, chunks: Any) -> int:
            raise ChromaUnavailableError("ChromaDB server unreachable.")

        def query(
            self,
            query_text: str,
            *,
            top_k: int = 3,
            category: str | None = None,
            max_distance: float = 0.65,
        ) -> Any:
            raise ChromaUnavailableError("ChromaDB server unreachable.")

    app = create_app(
        env={"APP_ENV": "test"},
        chroma_service=ChromaKnowledgeService(
            adapter=_BrokenAdapter(),  # type: ignore[arg-type]
            default_knowledge_dir=KNOWLEDGE_DIR,
        ),
    )
    client = TestClient(app)

    res_q = client.post("/api/v1/chroma/query", json={"query": "menu nasi box"})
    assert res_q.status_code == 503
    assert res_q.headers["content-type"].startswith("application/problem+json")

    res_i = client.post("/api/v1/chroma/ingest", json={})
    assert res_i.status_code == 503
    assert res_i.headers["content-type"].startswith("application/problem+json")


def test_in_memory_adapter_raises_not_found_before_ingest() -> None:
    adapter = InMemoryVectorStoreAdapter(collection_name="empty_kb")
    with pytest.raises(ChromaCollectionNotFoundError):
        adapter.query("menu ayam bakar", top_k=3)


@pytest.mark.anyio
async def test_create_app_shares_singleton_chroma_service_with_rag_service() -> None:
    service = _build_in_memory_service()
    app = create_app(env={"APP_ENV": "test"}, chroma_service=service)
    assert app.state.chroma_service is service

    rag_service: AgenticRagService = app.state.rag_service
    assert rag_service._knowledge_base is service

    # Before ingest: search maps collection-not-found to empty list (anti-hallucination)
    empty_chunks = await service.search("aturan minimal DP pembayaran katering")
    assert empty_chunks == []

    # After ingest via HTTP endpoint, AI-05 ToolRegistry retrieves grounded PIC chunks directly
    with TestClient(app) as client:
        ingest_res = client.post("/api/v1/chroma/ingest", json={})
        assert ingest_res.status_code == 200

    ctx = AgentContext(
        conversation_id="ses_ai04_rag_link",
        user_role="STAFF",
        user_id="usr_staf_01",
        request_id="01941234-5678-7abc-8def-0123456789ab",
    )
    outcome = await rag_service.tool_registry.execute(
        "search_catering_knowledge",
        {"query": "Berapa ketentuan minimal DP pembayaran katering?", "category": "payment"},
        ctx,
    )
    assert outcome.status == "ok"
    assert any(src.source == "payment_policy.md" and src.is_verified for src in outcome.sources)


@pytest.mark.anyio
async def test_chroma_service_search_maps_unavailable_to_rag_upstream_error() -> None:
    class _DownAdapter:
        def collection_exists(self) -> bool:
            raise ChromaUnavailableError("unreachable")

        def count(self) -> int:
            raise ChromaUnavailableError("unreachable")

        def upsert_chunks(self, chunks: Any) -> int:
            raise ChromaUnavailableError("unreachable")

        def query(
            self,
            query_text: str,
            *,
            top_k: int = 3,
            category: str | None = None,
            max_distance: float = 0.65,
        ) -> Any:
            raise ChromaUnavailableError("unreachable")

    service = ChromaKnowledgeService(
        adapter=_DownAdapter(),  # type: ignore[arg-type]
        default_knowledge_dir=KNOWLEDGE_DIR,
    )
    with pytest.raises(RagUpstreamError):
        await service.search("menu nasi box")


def test_chroma_router_redacts_internal_exception_details_and_validates_relative_root(
    tmp_path: Path,
) -> None:
    class _LeakyAdapter:
        def collection_exists(self) -> bool:
            raise ChromaUnavailableError("dial tcp 10.0.0.42:8000 internal-secret-host refused")

        def count(self) -> int:
            raise ChromaUnavailableError("dial tcp 10.0.0.42:8000 internal-secret-host refused")

        def upsert_chunks(self, chunks: Any) -> int:
            raise ChromaUnavailableError("dial tcp 10.0.0.42:8000 internal-secret-host refused")

        def query(
            self,
            query_text: str,
            *,
            top_k: int = 3,
            category: str | None = None,
            max_distance: float = 0.65,
        ) -> Any:
            raise ChromaUnavailableError("dial tcp 10.0.0.42:8000 internal-secret-host refused")

    allowed_root = tmp_path / "kb_root"
    allowed_root.mkdir()
    service = ChromaKnowledgeService(
        adapter=_LeakyAdapter(),  # type: ignore[arg-type]
        default_knowledge_dir=allowed_root,
    )
    client = TestClient(create_app(env={"APP_ENV": "test"}, chroma_service=service))

    # 503 redacts internal host/IP details
    res_503 = client.post("/api/v1/chroma/query", json={"query": "menu nasi box"})
    assert res_503.status_code == 503
    assert "10.0.0.42" not in res_503.json()["detail"]
    assert "internal-secret-host" not in res_503.json()["detail"]

    # 422 on nonexistent relative subdir resolves against allowed_root and redacts filesystem path
    res_422 = client.post(
        "/api/v1/chroma/ingest",
        json={"knowledge_dir": "missing_subdir"},
    )
    assert res_422.status_code == 422
    assert str(allowed_root) not in res_422.json()["detail"]

    # 404 redacts internal collection exception text
    empty_service = ChromaKnowledgeService(
        adapter=InMemoryVectorStoreAdapter(collection_name="secret_internal_coll"),
        default_knowledge_dir=allowed_root,
    )
    client_404 = TestClient(create_app(env={"APP_ENV": "test"}, chroma_service=empty_service))
    res_404 = client_404.post("/api/v1/chroma/query", json={"query": "menu nasi box"})
    assert res_404.status_code == 404
    assert "secret_internal_coll" not in res_404.json()["detail"]

    # Valid relative subdir inside allowed_root resolves cleanly
    sub = allowed_root / "v1"
    sub.mkdir()
    assert service.resolve_knowledge_dir("v1") == sub.resolve()
    assert service.resolve_knowledge_dir(".") == allowed_root.resolve()
    with pytest.raises(ValueError):
        service.resolve_knowledge_dir("../escape")


def test_chroma_http_adapter_passes_timeout_and_resets_collection_cache_on_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured_settings: list[dict[str, Any]] = []
    captured_client_kwargs: list[dict[str, Any]] = []
    collection_fetches = 0

    class _FakeSettings:
        model_fields = {
            "anonymized_telemetry": None,
            "chroma_query_request_timeout_seconds": None,
            "chroma_sysdb_request_timeout_seconds": None,
        }

        def __init__(self, **kwargs: Any) -> None:
            captured_settings.append(kwargs)

    class _FlakyCollection:
        def __init__(self, should_fail: bool) -> None:
            self._should_fail = should_fail

        def query(self, **kwargs: Any) -> dict[str, Any]:
            if self._should_fail:
                raise RuntimeError("stale collection handle")
            return {"ids": [[]], "documents": [[]], "metadatas": [[]], "distances": [[]]}

    class _FakeHttpClient:
        def __init__(self, **kwargs: Any) -> None:
            captured_client_kwargs.append(kwargs)

        def get_collection(self, *, name: str) -> _FlakyCollection:
            nonlocal collection_fetches
            collection_fetches += 1
            return _FlakyCollection(should_fail=(collection_fetches == 1))

    class _FakeConfigMod:
        Settings = _FakeSettings

    class _FakeChromadbMod:
        config = _FakeConfigMod
        HttpClient = _FakeHttpClient

    monkeypatch.setattr("importlib.import_module", lambda name: _FakeChromadbMod)

    adapter = ChromaHttpVectorStoreAdapter(
        chroma_url="http://chroma:8000",
        collection_name="catering_knowledge",
        timeout_seconds=12.5,
    )

    # First query fails -> raises ChromaUnavailableError AND resets cached _collection
    with pytest.raises(ChromaUnavailableError):
        adapter.query("minimal DP pembayaran")
    assert adapter._collection is None
    assert captured_settings[0]["chroma_query_request_timeout_seconds"] == 12.5
    assert captured_settings[0]["chroma_sysdb_request_timeout_seconds"] == 12.5
    assert "settings" in captured_client_kwargs[0]

    # Second query re-fetches fresh collection handle and succeeds
    hits = adapter.query("minimal DP pembayaran")
    assert hits == []
    assert collection_fetches == 2


def test_chunk_markdown_body_respects_min_chars_and_default_knowledge_dir_resolution() -> None:
    body = "## A\nPendek sekali.\n\n## B\nBagian kedua yang juga cukup pendek untuk digabung."
    merged = chunk_markdown_body(body, min_chars=120)
    assert len(merged) == 1

    split_small = chunk_markdown_body(body, min_chars=10)
    assert len(split_small) == 2

    resolved = resolve_default_knowledge_dir()
    assert resolved.is_dir()
    assert (resolved / "menus.md").is_file()


def test_ingest_idempotent_flag_detects_non_idempotent_duplicate_growth() -> None:
    class _DuplicatingAdapter:
        collection_name = "dup_test"

        def __init__(self) -> None:
            self._total = 0

        def collection_exists(self) -> bool:
            return self._total > 0

        def count(self) -> int:
            return self._total

        def upsert_chunks(self, chunks: Any) -> int:
            self._total += len(chunks)
            return len(chunks)

        def query(self, query_text: str, **kwargs: Any) -> list[Any]:
            return []

    service = ChromaKnowledgeService(
        adapter=_DuplicatingAdapter(),  # type: ignore[arg-type]
        default_knowledge_dir=KNOWLEDGE_DIR,
    )
    first = service.ingest_directory(KNOWLEDGE_DIR)
    second = service.ingest_directory(KNOWLEDGE_DIR)
    assert first.idempotent is True
    assert second.idempotent is False


def test_embedding_provider_factory_and_threshold_calibration() -> None:
    from app.chroma.client import build_default_chroma_service
    from app.chroma.embedding import (
        DEFAULT_LOCAL_HASH_MAX_DISTANCE,
        DEFAULT_SEMANTIC_MAX_DISTANCE,
        LocalHashEmbeddingFunction,
        OpenAICompatibleEmbeddingFunction,
        SentenceTransformerEmbeddingFunction,
        build_embedding_function,
        describe_embedding_provider,
        resolve_default_max_distance,
    )
    from app.config import load_settings

    # 1. Default -> LocalHashEmbeddingFunction with 0.65 threshold
    default_settings = load_settings(env={})
    default_fn = build_embedding_function(default_settings)
    assert isinstance(default_fn, LocalHashEmbeddingFunction)
    assert describe_embedding_provider(default_fn) == "local-hash"
    assert resolve_default_max_distance(default_settings) == DEFAULT_LOCAL_HASH_MAX_DISTANCE

    # 2. OpenAI-compatible EMBEDDING_MODEL falling back to LLM_BASE_URL / LLM_API_KEY
    api_settings = load_settings(
        env={
            "EMBEDDING_MODEL": "gemini-embedding-001",
            "LLM_BASE_URL": "https://generativelanguage.googleapis.com/v1beta/openai",
            "LLM_API_KEY": "test-llm-secret",
        }
    )
    api_fn = build_embedding_function(api_settings)
    assert isinstance(api_fn, OpenAICompatibleEmbeddingFunction)
    assert api_fn.resolve_endpoint() == (
        "https://generativelanguage.googleapis.com/v1beta/openai/embeddings"
    )
    assert describe_embedding_provider(api_fn) == "openai-compatible:gemini-embedding-001"
    assert resolve_default_max_distance(api_settings) == DEFAULT_SEMANTIC_MAX_DISTANCE

    # 3. Dedicated EMBEDDING_BASE_URL / EMBEDDING_API_KEY + explicit CHROMA_MAX_DISTANCE + redaction
    custom_settings = load_settings(
        env={
            "EMBEDDING_MODEL": "text-embedding-3-small",
            "EMBEDDING_BASE_URL": "https://embed.example.com",
            "EMBEDDING_API_KEY": "super-secret-embed-key",
            "CHROMA_MAX_DISTANCE": "0.42",
        }
    )
    assert "super-secret-embed-key" not in repr(custom_settings)
    assert "embedding_api_key='[REDACTED]'" in repr(custom_settings)
    svc = build_default_chroma_service(custom_settings)
    assert svc.default_max_distance == 0.42
    assert isinstance(svc.adapter, ChromaHttpVectorStoreAdapter)
    assert isinstance(svc.adapter.embedding_function, OpenAICompatibleEmbeddingFunction)
    assert svc.adapter.embedding_function.resolve_endpoint() == (
        "https://embed.example.com/v1/embeddings"
    )

    # 4. Invalid CHROMA_MAX_DISTANCE ignored gracefully
    invalid_dist_settings = load_settings(
        env={"EMBEDDING_MODEL": "local:intfloat/multilingual-e5-small", "CHROMA_MAX_DISTANCE": "9"}
    )
    st_fn = build_embedding_function(invalid_dist_settings)
    assert isinstance(st_fn, SentenceTransformerEmbeddingFunction)
    assert st_fn.model_name == "intfloat/multilingual-e5-small"
    assert resolve_default_max_distance(invalid_dist_settings) == DEFAULT_SEMANTIC_MAX_DISTANCE


def test_openai_compatible_embedding_function_normalizes_and_handles_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import math

    from app.chroma.embedding import OpenAICompatibleEmbeddingFunction

    # Missing base_url raises ChromaUnavailableError lazily on call
    unconfigured = OpenAICompatibleEmbeddingFunction(model="text-embedding-3-small", base_url="")
    with pytest.raises(ChromaUnavailableError):
        unconfigured(["cek minimal order"])

    # Out-of-order response indices are sorted and L2-normalized
    captured_requests: list[tuple[str, Mapping[str, str], dict[str, Any]]] = []

    def _fake_post_ok(
        self: OpenAICompatibleEmbeddingFunction,
        endpoint: str,
        headers: Mapping[str, str],
        payload: dict[str, Any],
    ) -> tuple[int, Any]:
        captured_requests.append((endpoint, headers, payload))
        return 200, {
            "data": [
                {"index": 1, "embedding": [0.0, 3.0, 4.0]},
                {"index": 0, "embedding": [3.0, 4.0, 0.0]},
            ]
        }

    monkeypatch.setattr(OpenAICompatibleEmbeddingFunction, "_post_json", _fake_post_ok)
    provider = OpenAICompatibleEmbeddingFunction(
        model="text-embedding-3-small",
        base_url="https://api.openai.com/v1",
        api_key="test-token",
    )
    vectors = provider(["teks pertama", "teks kedua"])
    assert len(vectors) == 2
    assert math.isclose(vectors[0][0], 0.6, rel_tol=1e-6)
    assert math.isclose(vectors[0][1], 0.8, rel_tol=1e-6)
    assert math.isclose(vectors[1][1], 0.6, rel_tol=1e-6)
    assert math.isclose(vectors[1][2], 0.8, rel_tol=1e-6)
    assert captured_requests[0][0] == "https://api.openai.com/v1/embeddings"
    assert captured_requests[0][1]["Authorization"] == "Bearer test-token"

    # Non-200 HTTP error raises ChromaUnavailableError
    monkeypatch.setattr(
        OpenAICompatibleEmbeddingFunction,
        "_post_json",
        lambda self, endpoint, headers, payload: (429, {"error": "rate_limit"}),
    )
    with pytest.raises(ChromaUnavailableError, match="HTTP 429"):
        provider(["cek DP"])


def test_sentence_transformer_embedding_function_lazy_loads_and_errors_cleanly(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import importlib
    import math

    from app.chroma.embedding import SentenceTransformerEmbeddingFunction

    class _FakeModel:
        def encode(
            self,
            texts: list[str],
            *,
            normalize_embeddings: bool = True,
        ) -> list[list[float]]:
            assert normalize_embeddings is True
            return [[3.0, 4.0] for _ in texts]

    class _FakeSTModule:
        @staticmethod
        def SentenceTransformer(name: str) -> _FakeModel:
            assert name == "intfloat/multilingual-e5-small"
            return _FakeModel()

    monkeypatch.setattr(importlib, "import_module", lambda name: _FakeSTModule)
    st_fn = SentenceTransformerEmbeddingFunction("intfloat/multilingual-e5-small")
    vecs = st_fn(["minimal order nasi box"])
    assert len(vecs) == 1
    assert math.isclose(vecs[0][0], 0.6, rel_tol=1e-6)
    assert math.isclose(vecs[0][1], 0.8, rel_tol=1e-6)

    def _raise_import_error(name: str) -> Any:
        raise ImportError("No module named 'sentence_transformers'")

    monkeypatch.setattr(importlib, "import_module", _raise_import_error)
    missing_fn = SentenceTransformerEmbeddingFunction("intfloat/multilingual-e5-small")
    with pytest.raises(ChromaUnavailableError, match="sentence-transformers"):
        missing_fn(["cek SOP"])


def test_real_chromadb_ephemeral_client_idempotency_filter_and_hit_at_3() -> None:
    import importlib
    import importlib.util

    if importlib.util.find_spec("chromadb") is None:
        pytest.skip("chromadb optional [rag] extra is not installed in isolated base CI")

    chromadb = importlib.import_module("chromadb")

    ephemeral_client = chromadb.EphemeralClient()
    adapter = ChromaHttpVectorStoreAdapter(
        chroma_url="http://127.0.0.1:8000",
        collection_name="ai04_real_chromadb_test",
    )
    adapter._client = ephemeral_client

    service = ChromaKnowledgeService(
        adapter=adapter,
        default_knowledge_dir=KNOWLEDGE_DIR,
    )
    first = service.ingest_directory(KNOWLEDGE_DIR)
    second = service.ingest_directory(KNOWLEDGE_DIR)
    assert first.files_processed == 4
    assert first.total_chunks == second.total_chunks
    assert second.idempotent is True

    report = evaluate_knowledge_base_hit_at_3(service)
    assert report.hit_rate_at_3 == 1.0
    assert report.chunk_hit_rate_at_3 == 1.0
    assert report.metadata_complete_ratio == 1.0
    assert report.negative_rejection_rate == 1.0


def test_qwen3_embedding_asymmetric_query_instruct_batching_and_lru_cache(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.chroma.embedding import (
        DEFAULT_QWEN3_MAX_DISTANCE,
        DEFAULT_QWEN3_QUERY_INSTRUCTION,
        DEFAULT_SEMANTIC_MAX_DISTANCE,
        OpenAICompatibleEmbeddingFunction,
        build_embedding_function,
        is_qwen3_embedding_model,
        resolve_default_max_distance,
    )
    from app.config import load_settings

    assert is_qwen3_embedding_model("qwen3-embedding-0.6b") is True
    assert is_qwen3_embedding_model("Qwen/Qwen3-Embedding-4B") is True
    assert is_qwen3_embedding_model("text-embedding-3-small") is False

    qwen_settings = load_settings(
        env={
            "EMBEDDING_MODEL": "qwen3-embedding-0.6b",
            "EMBEDDING_BASE_URL": "http://192.168.128.131:8082/v1",
            "EMBEDDING_API_KEY": "test-local-key",
        }
    )
    assert resolve_default_max_distance(qwen_settings) == DEFAULT_QWEN3_MAX_DISTANCE
    qwen_fn = build_embedding_function(qwen_settings)
    assert isinstance(qwen_fn, OpenAICompatibleEmbeddingFunction)
    assert qwen_fn.query_instruction == DEFAULT_QWEN3_QUERY_INSTRUCTION

    # Explicit CHROMA_MAX_DISTANCE always overrides calibrated default
    override_settings = load_settings(
        env={
            "EMBEDDING_MODEL": "qwen3-embedding-0.6b",
            "CHROMA_MAX_DISTANCE": "0.51",
        }
    )
    assert resolve_default_max_distance(override_settings) == 0.51

    # Non-Qwen3 semantic model keeps 0.55 default and empty query instruction
    openai_settings = load_settings(
        env={
            "EMBEDDING_MODEL": "text-embedding-3-small",
            "EMBEDDING_BASE_URL": "https://api.openai.com/v1",
        }
    )
    assert resolve_default_max_distance(openai_settings) == DEFAULT_SEMANTIC_MAX_DISTANCE
    openai_fn = build_embedding_function(openai_settings)
    assert isinstance(openai_fn, OpenAICompatibleEmbeddingFunction)
    assert openai_fn.query_instruction == ""

    sent_batches: list[list[str]] = []

    def _fake_post(
        self: OpenAICompatibleEmbeddingFunction,
        endpoint: str,
        headers: Mapping[str, str],
        payload: dict[str, Any],
    ) -> tuple[int, Any]:
        batch = list(payload["input"])
        sent_batches.append(batch)
        return 200, {
            "data": [
                {"index": idx, "embedding": [float(len(text)), 1.0, 0.0]}
                for idx, text in enumerate(batch)
            ]
        }

    monkeypatch.setattr(OpenAICompatibleEmbeddingFunction, "_post_json", _fake_post)

    # 1. Batching splits 5 documents into 2 + 2 + 1 raw (unprefixed) requests
    provider = OpenAICompatibleEmbeddingFunction(
        model="qwen3-embedding-0.6b",
        base_url="http://192.168.128.131:8082/v1",
        batch_size=2,
        query_cache_size=2,
    )
    docs = [f"dokumen {i}" for i in range(5)]
    doc_vecs = provider(docs)
    assert len(doc_vecs) == 5
    assert [len(b) for b in sent_batches] == [2, 2, 1]
    assert all(not text.startswith("Instruct:") for batch in sent_batches for text in batch)

    # 2. Asymmetric embed_query applies Instruct/Query prefix and uses bounded LRU cache
    sent_batches.clear()
    v1 = provider.embed_query("Minimal order berapa?")
    v2 = provider.embed_query("  minimal order berapa?  ")
    assert v1 == v2
    assert len(sent_batches) == 1
    assert sent_batches[0][0].startswith(f"Instruct: {DEFAULT_QWEN3_QUERY_INSTRUCTION}\nQuery: ")

    # Evict LRU entry after inserting 2 more distinct queries (cache size = 2)
    provider.embed_query("harga nasi box")
    provider.embed_query("aturan dp")
    assert len(sent_batches) == 3
    provider.embed_query("minimal order berapa?")
    assert len(sent_batches) == 4

    # 3. Adapter.query routes through embed_query while upsert_chunks sends raw passages
    sent_batches.clear()
    adapter = InMemoryVectorStoreAdapter(
        collection_name="qwen3_test_kb",
        embedding_function=provider,
    )
    service = ChromaKnowledgeService(
        adapter=adapter,
        default_knowledge_dir=KNOWLEDGE_DIR,
        default_max_distance=2.0,
    )
    service.ingest_directory(KNOWLEDGE_DIR)
    ingest_batches = list(sent_batches)
    assert all(not text.startswith("Instruct:") for batch in ingest_batches for text in batch)

    sent_batches.clear()
    provider.clear_query_cache()
    hits = adapter.query("minimal order nasi box berapa?", top_k=2, max_distance=2.0)
    assert len(hits) == 2
    assert len(sent_batches) == 1
    assert sent_batches[0][0].startswith("Instruct: ")
