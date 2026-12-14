from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.chroma.client import ChromaKnowledgeService, InMemoryVectorStoreAdapter
from app.http_pool import close_pooled_async_httpx_client, get_pooled_async_httpx_client
from app.main import create_app
from app.rag.adapters import OpenAICompatibleLLMClient, _strip_think_blocks
from app.rag.graph import AgenticRagGraph
from app.rag.ports import (
    RagConfigurationError,
    RagRateLimitError,
    RagUpstreamError,
)
from app.rag.prompts import (
    FALLBACK_RATE_LIMIT_REPLY,
    FALLBACK_UNAVAILABLE_REPLY,
    FEW_SHOT_MESSAGES,
    SYSTEM_PROMPT_TEMPLATE,
)
from app.rag.schemas import (
    AgentContext,
    KnowledgeChunk,
    LLMResponse,
    OperationalToolResult,
    RelevanceDecision,
    ToolCallRequest,
)
from app.rag.tools import ToolRegistry


class _AlwaysRelevantGate:
    async def classify(self, text: str) -> RelevanceDecision:
        return RelevanceDecision(
            label="relevant",
            is_relevant=True,
            confidence=0.99,
            model_version="test_v1",
        )


class _EmptyKnowledgeBase:
    async def search(
        self,
        query: str,
        *,
        top_k: int = 3,
        category: str | None = None,
    ) -> list[KnowledgeChunk]:
        return []


class _FailingKnowledgeBase:
    async def search(
        self,
        query: str,
        *,
        top_k: int = 3,
        category: str | None = None,
    ) -> list[KnowledgeChunk]:
        raise RagUpstreamError("ChromaDB temporarily down.", retryable=True)


class _NoopOperationalBackend:
    async def get_order_details(self, **kwargs: Any) -> OperationalToolResult:
        return OperationalToolResult(
            tool_name="get_order_details",
            source="postgresql:orders",
            status="not_found",
            message="Not found",
        )

    async def get_production_schedule(self, **kwargs: Any) -> OperationalToolResult:
        return OperationalToolResult(
            tool_name="get_production_schedule",
            source="postgresql:schedule",
            status="not_found",
            message="Not found",
        )

    async def get_invoice_and_payment_status(self, **kwargs: Any) -> OperationalToolResult:
        return OperationalToolResult(
            tool_name="get_invoice_and_payment_status",
            source="postgresql:invoices",
            status="not_found",
            message="Not found",
        )

    async def calculate_menu_ingredients(self, **kwargs: Any) -> OperationalToolResult:
        return OperationalToolResult(
            tool_name="calculate_menu_ingredients",
            source="postgresql:recipes",
            status="not_found",
            message="Not found",
        )


class _ErrorLLMClient:
    def __init__(self, exc: Exception) -> None:
        self._exc = exc

    async def generate_with_tools(
        self,
        *,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]],
        timeout_seconds: float,
    ) -> LLMResponse:
        raise self._exc


class _SlowToolCallingLLM:
    def __init__(self, sleep_seconds: float = 0.2) -> None:
        self.calls = 0
        self._sleep_seconds = sleep_seconds

    async def generate_with_tools(
        self,
        *,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]],
        timeout_seconds: float,
    ) -> LLMResponse:
        self.calls += 1
        await asyncio.sleep(self._sleep_seconds)
        return LLMResponse(
            content="",
            tool_calls=[
                ToolCallRequest(
                    call_id=f"call_{self.calls}",
                    name="search_catering_knowledge",
                    arguments={"query": "minimal dp"},
                )
            ],
            tokens_used=10,
        )


def test_production_internal_token_fails_closed_when_secret_missing() -> None:
    app = create_app(env={"APP_ENV": "production"})
    client = TestClient(app)

    # Public liveness routes remain accessible
    assert client.get("/health").status_code == 200
    assert client.get("/api/v1/health").status_code == 200

    # Protected internal endpoints fail closed (503) instead of fail-open
    for method, path, payload in (
        ("GET", "/api/v1/readiness", None),
        ("POST", "/api/v1/ml/predict-relevance", {"text": "paket nasi box ayam"}),
        (
            "POST",
            "/api/v1/rag/chat",
            {
                "message": "Berapa minimal DP?",
                "conversation_id": "conv_prod_01",
                "user_role": "ADMIN",
            },
        ),
        ("POST", "/api/v1/chroma/ingest", {}),
    ):
        resp = client.request(method, path, json=payload)
        assert resp.status_code == 503, f"Expected 503 fail-closed on {method} {path}"
        assert resp.headers["content-type"].startswith("application/problem+json")


def test_rag_fallback_emits_structured_warning_logs_without_secrets(
    caplog: pytest.LogCaptureFixture,
) -> None:
    registry = ToolRegistry(
        knowledge_base=_EmptyKnowledgeBase(),
        operational_backend=_NoopOperationalBackend(),
    )
    ctx = AgentContext(
        conversation_id="conv_log_01",
        user_role="ADMIN",
        user_id="usr_01",
        request_id="01941234-5678-7abc-8def-0123456789ab",
    )

    caplog.set_level(logging.INFO, logger="smart_catering.ai_service.rag")

    graph_cfg = AgenticRagGraph(
        relevance_classifier=_AlwaysRelevantGate(),
        tool_registry=registry,
        llm_client=_ErrorLLMClient(RagConfigurationError("LLM_API_KEY missing")),
    )
    res_cfg = asyncio.run(graph_cfg.run(message="Apa syarat DP?", context=ctx))
    assert res_cfg.is_fallback is True
    assert res_cfg.reply == FALLBACK_UNAVAILABLE_REPLY

    graph_429 = AgenticRagGraph(
        relevance_classifier=_AlwaysRelevantGate(),
        tool_registry=registry,
        llm_client=_ErrorLLMClient(RagRateLimitError("Rate limited")),
    )
    res_429 = asyncio.run(graph_429.run(message="Apa syarat DP?", context=ctx))
    assert res_429.is_fallback is True
    assert res_429.reply == FALLBACK_RATE_LIMIT_REPLY

    events = [json.loads(rec.message) for rec in caplog.records if rec.message.startswith("{")]
    fallback_events = [e for e in events if e.get("event") == "rag_fallback_triggered"]
    assert len(fallback_events) == 2
    assert fallback_events[0]["errorType"] == "RagConfigurationError"
    assert fallback_events[0]["stage"] == "agent_reason"
    assert fallback_events[0]["requestId"] == ctx.request_id
    assert fallback_events[1]["errorType"] == "RagRateLimitError"


def test_rag_tool_upstream_error_emits_structured_log(caplog: pytest.LogCaptureFixture) -> None:
    class _OneToolCallLLM:
        async def generate_with_tools(
            self,
            *,
            messages: Sequence[dict[str, Any]],
            tools: Sequence[dict[str, Any]],
            timeout_seconds: float,
        ) -> LLMResponse:
            return LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(
                        call_id="c1",
                        name="search_catering_knowledge",
                        arguments={"query": "minimal dp"},
                    )
                ],
                tokens_used=12,
            )

    registry = ToolRegistry(
        knowledge_base=_FailingKnowledgeBase(),
        operational_backend=_NoopOperationalBackend(),
    )
    graph = AgenticRagGraph(
        relevance_classifier=_AlwaysRelevantGate(),
        tool_registry=registry,
        llm_client=_OneToolCallLLM(),
    )
    ctx = AgentContext(
        conversation_id="conv_tool_err",
        user_role="STAFF",
        request_id="01941234-5678-7abc-8def-0123456789ac",
    )

    caplog.set_level(logging.WARNING, logger="smart_catering.ai_service.rag")
    result = asyncio.run(graph.run(message="Apa syarat DP?", context=ctx))
    assert result.is_fallback is True
    assert result.reply == FALLBACK_UNAVAILABLE_REPLY

    warnings = [json.loads(rec.message) for rec in caplog.records if rec.message.startswith("{")]
    assert any(
        w.get("event") == "rag_fallback_triggered"
        and w.get("stage") == "execute_tools"
        and w.get("toolName") == "search_catering_knowledge"
        for w in warnings
    )


def test_rag_overall_deadline_budget_stops_second_iteration(
    caplog: pytest.LogCaptureFixture,
) -> None:
    llm = _SlowToolCallingLLM(sleep_seconds=0.15)
    registry = ToolRegistry(
        knowledge_base=_EmptyKnowledgeBase(),
        operational_backend=_NoopOperationalBackend(),
    )
    graph = AgenticRagGraph(
        relevance_classifier=_AlwaysRelevantGate(),
        tool_registry=registry,
        llm_client=llm,
        timeout_seconds=0.55,
    )
    ctx = AgentContext(
        conversation_id="conv_budget",
        user_role="ADMIN",
        request_id="01941234-5678-7abc-8def-0123456789ad",
    )

    caplog.set_level(logging.WARNING, logger="smart_catering.ai_service.rag")
    result = asyncio.run(graph.run(message="Berapa minimal DP?", context=ctx))

    assert result.is_fallback is True
    assert result.reply == FALLBACK_UNAVAILABLE_REPLY
    assert llm.calls == 1
    warnings = [json.loads(rec.message) for rec in caplog.records if rec.message.startswith("{")]
    assert any(w.get("errorType") == "DeadlineBudgetExhausted" for w in warnings)


def test_rag_strips_think_blocks_and_few_shots_avoid_tool_narration() -> None:
    assert (
        _strip_think_blocks("<think>chain of thought</think>\nDP minimal 60%.") == "DP minimal 60%."
    )
    assert _strip_think_blocks("Jawaban singkat.<think>unclosed reasoning") == "Jawaban singkat."

    client = OpenAICompatibleLLMClient(
        api_key="test-key",
        base_url="https://api.example.com/v1",
        model="reasoning-model",
    )
    parsed = client._parse_completion_response(
        {
            "choices": [
                {
                    "message": {
                        "content": "<think>checking policy...</think>Sesuai SOP, DP minimal 60%.",
                    }
                }
            ],
            "usage": {"total_tokens": 42},
        }
    )
    assert parsed.content == "Sesuai SOP, DP minimal 60%."
    assert parsed.tokens_used == 42

    for msg in FEW_SHOT_MESSAGES:
        assert "search_catering_knowledge" not in msg["content"]
        assert "get_order_details" not in msg["content"]
        assert "get_invoice_and_payment_status" not in msg["content"]
    assert "Jangan pernah menjawab pengguna dengan kalimat janji" in SYSTEM_PROMPT_TEMPLATE


def _write_verified_doc(path: Path, doc_id: str, body: str) -> None:
    path.write_text(
        f"---\n"
        f"doc_id: {doc_id}\n"
        f"source: {path.name}\n"
        f"category: faq\n"
        f"version: '1.0'\n"
        f"validated_at: '2026-12-01'\n"
        f"validation_status: verified\n"
        f"is_verified: true\n"
        f"---\n\n"
        f"## Bagian {doc_id}\n\n"
        f"{body}\n",
        encoding="utf-8",
    )


def test_chroma_ingest_prunes_stale_chunks_and_supports_reset(tmp_path: Path) -> None:
    doc_a = tmp_path / "faq_a.md"
    doc_b = tmp_path / "faq_b.md"
    _write_verified_doc(doc_a, "kb_a", "Ketentuan minimal pemesanan nasi box 20 porsi.")
    _write_verified_doc(doc_b, "kb_b", "Ketentuan pengantaran area Kota Yogyakarta gratis.")

    adapter = InMemoryVectorStoreAdapter(collection_name="test_prune")
    service = ChromaKnowledgeService(adapter=adapter, default_knowledge_dir=tmp_path)

    first = service.ingest_directory()
    assert first.files_processed == 2
    assert first.total_chunks == 2

    # Remove doc_b and re-ingest: stale chunk from doc_b must be pruned
    doc_b.unlink()
    second = service.ingest_directory()
    assert second.files_processed == 1
    assert second.total_chunks == 1

    # Reset flag recreates collection cleanly via API route as well
    secret = "internal-secret-token-for-chroma-reset"
    app = create_app(
        env={"APP_ENV": "test", "INTERNAL_SERVICE_SECRET": secret},
        chroma_service=service,
    )
    client = TestClient(app)
    res = client.post(
        "/api/v1/chroma/ingest",
        json={"reset": True},
        headers={"X-Internal-Token": secret},
    )
    assert res.status_code == 200
    body = res.json()["data"]
    assert body["files_processed"] == 1
    assert body["total_chunks"] == 1


def test_readiness_endpoint_reports_non_secret_status_and_is_in_openapi(tmp_path: Path) -> None:
    doc = tmp_path / "faq.md"
    _write_verified_doc(doc, "kb_ready", "Ketentuan DP minimal 60 persen.")
    adapter = InMemoryVectorStoreAdapter(collection_name="test_ready")
    chroma_svc = ChromaKnowledgeService(adapter=adapter, default_knowledge_dir=tmp_path)

    internal_secret = "super-secret-internal-token-value-32ch"
    llm_secret = "dummy-llm-credential-value-never-leaked"
    slm_secret = "modal-secret-must-never-appear-67890"

    app = create_app(
        env={
            "APP_ENV": "test",
            "DOCS_ENABLED": "true",
            "INTERNAL_SERVICE_SECRET": internal_secret,
            "LLM_API_KEY": llm_secret,
            "LLM_BASE_URL": "https://api.openai.com/v1",
            "LLM_MODEL": "gpt-4o-mini",
            "MODAL_SLM_BASE_URL": "http://192.168.128.131:8081/v1",
            "MODAL_SLM_MODEL": "Qwen3.5-9B",
            "MODAL_API_KEY": slm_secret,
        },
        chroma_service=chroma_svc,
    )
    client = TestClient(app)

    # Unauthorized without internal token
    unauth = client.get("/api/v1/readiness")
    assert unauth.status_code == 401

    # Before chroma ingest -> degraded
    before = client.get("/api/v1/readiness", headers={"X-Internal-Token": internal_secret})
    assert before.status_code == 200
    assert internal_secret not in before.text
    assert llm_secret not in before.text
    assert slm_secret not in before.text
    before_data = before.json()["data"]
    assert before_data["status"] == "degraded"
    assert before_data["llm_configured"] is True
    assert before_data["slm_configured"] is True
    assert before_data["chroma_collection_ready"] is False
    assert before_data["chroma_chunk_count"] == 0

    # After chroma ingest -> ready
    chroma_svc.ingest_directory()
    after = client.get("/api/v1/readiness", headers={"X-Internal-Token": internal_secret})
    assert after.status_code == 200
    after_data = after.json()["data"]
    assert after_data["status"] == "ready"
    assert after_data["relevance_model_loaded"] is True
    assert after_data["sentiment_model_loaded"] is True
    assert after_data["chroma_reachable"] is True
    assert after_data["chroma_collection_ready"] is True
    assert after_data["chroma_chunk_count"] == 1
    assert after_data["embedding_provider"] == "local-hash"

    # Documented in OpenAPI 3.1.0
    spec = client.get("/openapi.json").json()
    assert "/api/v1/readiness" in spec["paths"]
    assert "ReadinessData" in spec["components"]["schemas"]
    assert "ReadinessResponse" in spec["components"]["schemas"]


def test_http_pool_reuses_and_closes_client_per_event_loop() -> None:
    async def _exercise() -> None:
        c1 = get_pooled_async_httpx_client()
        c2 = get_pooled_async_httpx_client()
        if c1 is None:
            pytest.skip("optional httpx not installed")
        assert c1 is c2
        assert not c1.is_closed
        await close_pooled_async_httpx_client()
        assert c1.is_closed
        c3 = get_pooled_async_httpx_client()
        assert c3 is not None and c3 is not c1
        await close_pooled_async_httpx_client()

    asyncio.run(_exercise())
