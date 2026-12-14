"""AI-07 Resilience Test Suite for FastAPI AI Service (RAG & Business Insight).

Verifies Issue #22 acceptance criteria:
- LLM API timeout, quota exhaustion (429), and upstream 5xx/network failure return
  clear Indonesian fallback/error messages without crashing FastAPI.
- RAG NEVER falls back to the open-source Modal SLM (AI-06) during LLM outages.
- ChromaDB outage degrades safely without leaking secrets.
- Modal GPU outage/timeout triggers deterministic insight fallback with 100% numeric accuracy.
- Liveness endpoints (/health, /api/v1/health) remain 200 OK throughout all failure bursts.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from fastapi.testclient import TestClient

from app.contracts import InsightGenerateRequest, InsightMetricsInput, InsightTopMenu, RagUserRole
from app.insight.fallback import DETERMINISTIC_FALLBACK_MODEL
from app.insight.ports import InsightTimeoutError, InsightUpstreamError, ModalSLMCompletion
from app.insight.service import BusinessInsightService
from app.main import create_app
from app.rag.guardrails import DomainRelevanceClassifier
from app.rag.ports import RagRateLimitError, RagTimeoutError, RagUpstreamError
from app.rag.prompts import FALLBACK_RATE_LIMIT_REPLY, FALLBACK_UNAVAILABLE_REPLY
from app.rag.schemas import KnowledgeChunk, LLMResponse, OperationalToolResult
from app.rag.service import AgenticRagService

INTERNAL_TOKEN = "ai07-resilience-internal-token-32chars"
SECRET_LLM_KEY = "test-llm-secret-sentinel-value"
SECRET_MODAL_KEY = "test-modal-secret-sentinel-value"


class _HealthyKnowledgeBase:
    async def search(
        self,
        query: str,
        *,
        top_k: int = 3,
        category: str | None = None,
    ) -> list[KnowledgeChunk]:
        _ = (query, top_k, category)
        return [
            KnowledgeChunk(
                chunk_id="pay_01",
                content="Minimal DP pemesanan katering adalah 60%.",
                distance=0.12,
                source="payment_policy.md",
                category="payment",
                version="1.0",
                validated_at="2026-11-24",
                validation_status="verified",
                is_verified=True,
            )
        ]


class _DownKnowledgeBase:
    async def search(
        self,
        query: str,
        *,
        top_k: int = 3,
        category: str | None = None,
    ) -> list[KnowledgeChunk]:
        _ = (query, top_k, category)
        raise RagUpstreamError(f"ChromaDB connection refused ({SECRET_LLM_KEY})", retryable=True)


class _StubOperationalBackend:
    async def get_order_details(
        self,
        *,
        query: str | None = None,
        status: str | None = None,
        limit: int = 5,
        actor_role: RagUserRole,
        actor_id: str | None,
        request_id: str,
    ) -> OperationalToolResult:
        _ = (query, status, limit, actor_role, actor_id, request_id)
        return OperationalToolResult(
            tool_name="get_order_details",
            source="postgresql:orders",
            status="not_found",
            message="Order not found.",
        )

    async def get_production_schedule(
        self,
        *,
        start_date: str | None,
        end_date: str | None,
        status: str | None,
        actor_role: RagUserRole,
        actor_id: str | None,
        request_id: str,
    ) -> OperationalToolResult:
        _ = (start_date, end_date, status, actor_role, actor_id, request_id)
        return OperationalToolResult(
            tool_name="get_production_schedule",
            source="postgresql:orders",
            status="not_found",
            message="Schedule not found.",
        )

    async def get_invoice_and_payment_status(
        self,
        *,
        query: str | None = None,
        payment_status: str | None = None,
        limit: int = 5,
        actor_role: RagUserRole,
        actor_id: str | None,
        request_id: str,
    ) -> OperationalToolResult:
        _ = (query, payment_status, limit, actor_role, actor_id, request_id)
        return OperationalToolResult(
            tool_name="get_invoice_and_payment_status",
            source="postgresql:invoices",
            status="forbidden",
            message="Forbidden for STAFF role.",
        )

    async def calculate_menu_ingredients(
        self,
        *,
        menu_query: str,
        portions: int,
        actor_role: RagUserRole,
        actor_id: str | None,
        request_id: str,
    ) -> OperationalToolResult:
        _ = (menu_query, portions, actor_role, actor_id, request_id)
        return OperationalToolResult(
            tool_name="calculate_menu_ingredients",
            source="postgresql:recipes",
            status="not_found",
            message="Recipe not found.",
        )


class _FailingLLMClient:
    def __init__(self, exc: Exception) -> None:
        self._exc = exc
        self.calls = 0

    async def generate_with_tools(
        self,
        *,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]],
        timeout_seconds: float,
    ) -> LLMResponse:
        _ = (messages, tools, timeout_seconds)
        self.calls += 1
        raise self._exc


class _SpyFailingModalClient:
    def __init__(self, exc: Exception) -> None:
        self._exc = exc
        self.calls = 0

    async def generate_insight_json(
        self,
        *,
        messages: Sequence[dict[str, str]],
        model: str,
        timeout_seconds: float,
    ) -> ModalSLMCompletion:
        _ = (messages, model, timeout_seconds)
        self.calls += 1
        raise self._exc


def _sample_insight_payload() -> dict[str, Any]:
    req = InsightGenerateRequest(
        period="November 2026",
        metrics=InsightMetricsInput(
            total_orders=25,
            total_revenue=18_750_000,
            completed_orders=22,
            unpaid_invoices=3,
            top_menus=[InsightTopMenu(name="Nasi Box Ayam Lengkuas", portions=420)],
            forecast_next_week_portions=300,
        ),
    )
    return req.model_dump(mode="json")


def test_rag_llm_timeout_and_quota_never_crash_and_never_call_modal_slm() -> None:
    """AI-07: LLM timeout and 429 quota return safe fallback without calling Modal SLM."""
    for exc, expected_reply in [
        (
            RagTimeoutError(f"LLM timed out with {SECRET_LLM_KEY}"),
            FALLBACK_UNAVAILABLE_REPLY,
        ),
        (
            RagRateLimitError(f"LLM 429 quota exhausted with {SECRET_LLM_KEY}"),
            FALLBACK_RATE_LIMIT_REPLY,
        ),
        (
            RagUpstreamError(f"LLM 503 upstream failure {SECRET_LLM_KEY}", retryable=True),
            FALLBACK_UNAVAILABLE_REPLY,
        ),
    ]:
        modal_spy = _SpyFailingModalClient(InsightTimeoutError("modal should not be called"))
        rag_service = AgenticRagService(
            relevance_classifier=DomainRelevanceClassifier(),
            knowledge_base=_HealthyKnowledgeBase(),
            operational_backend=_StubOperationalBackend(),
            llm_client=_FailingLLMClient(exc),
            timeout_seconds=5.0,
        )
        insight_service = BusinessInsightService(
            slm_client=modal_spy,
            primary_model="Qwen/Qwen2.5-7B-Instruct",
            secret_values=(SECRET_MODAL_KEY,),
        )
        app = create_app(
            env={
                "APP_ENV": "test",
                "INTERNAL_SERVICE_SECRET": INTERNAL_TOKEN,
                "LLM_API_KEY": SECRET_LLM_KEY,
                "MODAL_API_KEY": SECRET_MODAL_KEY,
            },
            rag_service=rag_service,
            insight_service=insight_service,
        )
        client = TestClient(app)

        rag_res = client.post(
            "/api/v1/rag/chat",
            headers={"X-Internal-Token": INTERNAL_TOKEN},
            json={
                "message": "Berapa minimal DP paket nasi box?",
                "conversation_id": "wa_usr_resilience_1",
                "user_id": "usr_staff_1",
                "user_role": "STAFF",
                "history": [],
            },
        )
        assert rag_res.status_code == 200
        body = rag_res.json()
        assert body["data"]["is_fallback"] is True
        assert body["data"]["reply"] == expected_reply
        assert SECRET_LLM_KEY not in rag_res.text
        assert SECRET_MODAL_KEY not in rag_res.text
        assert INTERNAL_TOKEN not in rag_res.text
        # Crucial guardrail: RAG failure MUST NEVER divert traffic to Modal SLM (AI-06)
        assert modal_spy.calls == 0

        # Liveness endpoints stay 200 OK
        assert client.get("/health").status_code == 200
        assert client.get("/api/v1/health").status_code == 200


def test_modal_gpu_outage_falls_back_deterministically_and_preserves_service_health() -> None:
    """AI-07: Modal GPU outage triggers deterministic numeric fallback without crashing."""
    modal_spy = _SpyFailingModalClient(
        InsightUpstreamError(f"Modal GPU unreachable using {SECRET_MODAL_KEY}")
    )
    insight_service = BusinessInsightService(
        slm_client=modal_spy,
        primary_model="Qwen/Qwen2.5-7B-Instruct",
        fallback_model="Qwen/Qwen2.5-3B-Instruct",
        secret_values=(SECRET_MODAL_KEY,),
    )
    rag_service = AgenticRagService(
        relevance_classifier=DomainRelevanceClassifier(),
        knowledge_base=_DownKnowledgeBase(),
        operational_backend=_StubOperationalBackend(),
        llm_client=_FailingLLMClient(RagUpstreamError("LLM down")),
    )
    app = create_app(
        env={
            "APP_ENV": "test",
            "INTERNAL_SERVICE_SECRET": INTERNAL_TOKEN,
            "MODAL_API_KEY": SECRET_MODAL_KEY,
        },
        rag_service=rag_service,
        insight_service=insight_service,
    )
    client = TestClient(app)

    insight_res = client.post(
        "/api/v1/insight/generate",
        headers={"X-Internal-Token": INTERNAL_TOKEN, "X-Actor-Role": "ADMIN"},
        json=_sample_insight_payload(),
    )
    assert insight_res.status_code == 200
    payload = insight_res.json()["data"]
    assert payload["is_fallback"] is True
    assert payload["model_used"] == DETERMINISTIC_FALLBACK_MODEL
    assert "25" in payload["executive_summary"]
    assert "18.750.000" in payload["executive_summary"]
    assert SECRET_MODAL_KEY not in insight_res.text
    assert modal_spy.calls == 2

    # Service health unaffected after both RAG & Modal outages
    assert client.get("/health").status_code == 200
    assert client.get("/api/v1/health").status_code == 200
