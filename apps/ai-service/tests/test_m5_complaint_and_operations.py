from __future__ import annotations

import asyncio
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.agents.service import AgentOrchestratorService
from app.contracts import (
    ActiveWorkflowState,
    AgentChatRequest,
    AgentTrustedActor,
    IntentCandidate,
    IntentLabel,
    IntentPredictData,
    SentimentPredictData,
    SentimentProbabilities,
)
from app.insight.fallback import DETERMINISTIC_FALLBACK_MODEL
from app.insight.ports import ModalSLMCompletion
from app.insight.service import BusinessInsightService
from app.rag.schemas import KnowledgeChunk, LLMResponse, OperationalToolResult, ToolCallRequest
from app.skills.registry import SkillRegistry


def _prediction(intent: IntentLabel, confidence: float = 0.91) -> IntentPredictData:
    return IntentPredictData(
        intent=intent,
        confidence=confidence,
        top_candidates=[
            IntentCandidate(intent=intent, probability=confidence),
            IntentCandidate(intent="other", probability=round(1.0 - confidence, 4)),
        ],
        needs_clarification=False,
        model_version="intent_v2.0.0",
    )


class FixedIntentClassifier:
    def __init__(self, intent: IntentLabel, confidence: float = 0.91) -> None:
        self._pred = _prediction(intent, confidence)

    async def predict(self, _text: str) -> IntentPredictData:
        return self._pred


class StubKnowledgeBase:
    async def search(
        self,
        _query: str,
        *,
        top_k: int = 3,
        category: str | None = None,
        visibility: str | None = None,
    ) -> list[KnowledgeChunk]:
        return []


class StubSentimentService:
    def __init__(self, *, sentiment: str = "negative", score: float = 0.92) -> None:
        self._sentiment = sentiment
        self._score = score
        self.calls: list[str] = []

    def predict(self, text: str) -> SentimentPredictData:
        self.calls.append(text)
        is_neg = self._sentiment == "negative"
        return SentimentPredictData(
            text=text,
            sentiment="negative" if is_neg else "positive",
            score=self._score,
            probabilities=SentimentProbabilities(
                positive=round(1.0 - self._score, 4) if is_neg else self._score,
                negative=self._score if is_neg else round(1.0 - self._score, 4),
            ),
            needsAttention=is_neg and self._score >= 0.75,
        )


class StubSLMClient:
    def __init__(self, raw_json: str) -> None:
        self._raw_json = raw_json
        self.calls = 0

    async def generate_insight_json(
        self,
        *,
        messages: Sequence[dict[str, str]],
        model: str,
        timeout_seconds: float,
    ) -> ModalSLMCompletion:
        self.calls += 1
        return ModalSLMCompletion(
            content=self._raw_json,
            model_used=model,
            latency_ms=42,
            tokens_used=150,
            cold_start=False,
        )


class StubLLMClient:
    def __init__(self, responses: list[LLMResponse] | None = None) -> None:
        self._responses = list(responses or [])
        self.calls: list[dict[str, Any]] = []

    async def generate_with_tools(
        self,
        *,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]],
        timeout_seconds: float,
    ) -> LLMResponse:
        self.calls.append(
            {
                "messages": list(messages),
                "tool_names": [t["function"]["name"] for t in tools],
            }
        )
        if self._responses:
            return self._responses.pop(0)
        return LLMResponse(content="Ringkasan selesai.", tokens_used=90)


class InMemoryM5Backend:
    def __init__(
        self,
        *,
        partial_notification_failure: bool = False,
        writes_unavailable: bool = False,
    ) -> None:
        self.partial_notification_failure = partial_notification_failure
        self.writes_unavailable = writes_unavailable
        self.created_tickets: dict[str, dict[str, Any]] = {}
        self.calls: list[tuple[str, dict[str, Any]]] = []

    async def get_order_details(
        self,
        *,
        query: str | None = None,
        status: str | None = None,
        limit: int = 5,
        actor_role: str,
        actor_id: str | None,
        request_id: str,
        actor_audience: str | None = None,
        customer_id: str | None = None,
        verified_phone: str | None = None,
    ) -> OperationalToolResult:
        self.calls.append(("get_order_details", {"query": query, "actor_role": actor_role}))
        if query and "ORD-202612-0001" in query.upper():
            return OperationalToolResult(
                tool_name="get_order_details",
                source="postgresql:orders",
                status="ok",
                reference_id="ORD-202612-0001",
                data=[
                    {
                        "id": "ord_1",
                        "orderNumber": "ORD-202612-0001",
                        "customerName": "Ibu Sari",
                        "status": "DELIVERED",
                    }
                ],
                message="Order found.",
            )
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
        actor_role: str,
        actor_id: str | None,
        request_id: str,
    ) -> OperationalToolResult:
        self.calls.append(("get_production_schedule", {"actor_role": actor_role}))
        return OperationalToolResult(
            tool_name="get_production_schedule",
            source="postgresql:schedule",
            status="ok",
            reference_id="2026-12-16",
            data=[
                {
                    "orderNumber": "ORD-202612-0005",
                    "eventDate": "2026-12-16",
                    "totalPortions": 120,
                    "status": "CONFIRMED",
                }
            ],
            message="Schedule found.",
        )

    async def get_invoice_and_payment_status(self, **kwargs: Any) -> OperationalToolResult:
        self.calls.append(("get_invoice_and_payment_status", kwargs))
        return OperationalToolResult(
            tool_name="get_invoice_and_payment_status",
            source="postgresql:invoices",
            status="not_found",
            message="None",
        )

    async def calculate_menu_ingredients(self, **kwargs: Any) -> OperationalToolResult:
        self.calls.append(("calculate_menu_ingredients", kwargs))
        return OperationalToolResult(
            tool_name="calculate_menu_ingredients",
            source="postgresql:recipes",
            status="ok",
            reference_id="Nasi Box",
            data={"portions": 100},
            message="Calculated",
        )

    async def create_complaint_ticket(
        self,
        *,
        idempotency_key: str,
        customer_name: str,
        summary: str,
        channel: str = "WEB",
        category: str = "GENERAL",
        sentiment: str | None = None,
        needs_attention: bool = False,
        order_id: str | None = None,
        order_number: str | None = None,
        customer_phone: str | None = None,
        is_synthetic: bool = False,
        actor_role: str,
        actor_audience: str,
        actor_id: str | None,
        customer_id: str | None = None,
        verified_phone: str | None = None,
        request_id: str,
    ) -> OperationalToolResult:
        self.calls.append(
            (
                "create_complaint_ticket",
                {
                    "idempotency_key": idempotency_key,
                    "category": category,
                    "needs_attention": needs_attention,
                    "order_number": order_number,
                },
            )
        )
        if self.writes_unavailable:
            return OperationalToolResult(
                tool_name="create_complaint_ticket",
                source="postgresql:complaints",
                status="unavailable",
                message="AI_V2_COMPLAINT_WRITES_ENABLED=false",
            )

        if idempotency_key in self.created_tickets:
            existing = self.created_tickets[idempotency_key]
            return OperationalToolResult(
                tool_name="create_complaint_ticket",
                source="postgresql:complaints",
                status="ok",
                reference_id=existing["ticket"]["ticketNumber"],
                data={
                    **existing,
                    "isDuplicate": True,
                },
                message="Idempotent replay.",
            )

        ticket_number = f"CMP-202612-{len(self.created_tickets) + 1:04d}"
        notif_status = "failed" if self.partial_notification_failure else "queued"
        record = {
            "ticket": {
                "id": f"cmp_{len(self.created_tickets) + 1}",
                "ticketNumber": ticket_number,
                "idempotencyKey": idempotency_key,
                "orderNumber": order_number,
                "customerName": customer_name,
                "channel": channel,
                "category": category,
                "summary": summary,
                "sentiment": sentiment,
                "needsAttention": needs_attention,
                "status": "OPEN",
                "notificationLogId": None if self.partial_notification_failure else "notif_1",
                "isSynthetic": is_synthetic,
            },
            "isDuplicate": False,
            "notificationStatus": notif_status,
            "notificationLogId": None if self.partial_notification_failure else "notif_1",
            "notificationChannelsQueued": []
            if self.partial_notification_failure
            else ["IN_APP", "WHATSAPP"],
            "partialSuccess": self.partial_notification_failure,
            "notificationError": ("Outbox failure" if self.partial_notification_failure else None),
        }
        self.created_tickets[idempotency_key] = record
        return OperationalToolResult(
            tool_name="create_complaint_ticket",
            source="postgresql:complaints",
            status="ok",
            reference_id=ticket_number,
            data=record,
            message="Created.",
        )

    async def get_complaint_status(
        self,
        *,
        ticket_number: str | None = None,
        status: str | None = None,
        category: str | None = None,
        limit: int = 10,
        actor_role: str,
        actor_audience: str,
        actor_id: str | None,
        customer_id: str | None = None,
        verified_phone: str | None = None,
        request_id: str,
    ) -> OperationalToolResult:
        self.calls.append(("get_complaint_status", {"ticket_number": ticket_number}))
        matches = [
            rec["ticket"]
            for rec in self.created_tickets.values()
            if not ticket_number or rec["ticket"]["ticketNumber"] == ticket_number
        ]
        if not matches:
            return OperationalToolResult(
                tool_name="get_complaint_status",
                source="postgresql:complaints",
                status="not_found",
                message="Not found",
            )
        return OperationalToolResult(
            tool_name="get_complaint_status",
            source="postgresql:complaints",
            status="ok",
            reference_id=matches[0]["ticketNumber"],
            data=matches[:limit],
            message="Found",
        )

    async def get_business_kpi(
        self,
        *,
        date_from: str | None = None,
        date_to: str | None = None,
        include_synthetic: bool = False,
        actor_role: str,
        actor_audience: str = "INTERNAL",
        actor_id: str | None,
        request_id: str,
    ) -> OperationalToolResult:
        self.calls.append(("get_business_kpi", {"actor_role": actor_role}))
        if actor_role != "ADMIN":
            return OperationalToolResult(
                tool_name="get_business_kpi",
                source="postgresql:analytics_kpi",
                status="forbidden",
                message="ADMIN only.",
            )
        return OperationalToolResult(
            tool_name="get_business_kpi",
            source="postgresql:analytics_kpi",
            status="ok",
            reference_id="Desember 2026",
            data={
                "overview": {
                    "dataNotice": {
                        "includesSyntheticData": include_synthetic,
                        "syntheticOrdersInPeriod": 0,
                        "ordersWithoutInvoice": 0,
                        "message": "Data primer terverifikasi.",
                    },
                    "kpis": {
                        "totalOrders": 38,
                        "totalPortions": 1420,
                        "completedOrders": 34,
                        "revenue": {"orderBased": 24500000, "cashCollected": 21000000},
                    },
                },
                "insightRequest": {
                    "period": "Desember 2026",
                    "metrics": {
                        "total_orders": 38,
                        "total_revenue": 24500000,
                        "completed_orders": 34,
                        "unpaid_invoices": 4,
                        "top_menus": [
                            {"name": "Nasi Box Ayam Lengkuas", "portions": 620},
                        ],
                        "forecast_next_week_portions": None,
                    },
                },
            },
            message="KPI retrieved.",
        )


def test_skill_registry_discovers_all_nineteen_v2_skills() -> None:
    registry = SkillRegistry()
    manifests = registry.all_manifests()
    names = {m.name for m in manifests}

    assert len(manifests) == 20
    assert {
        "complaint-intake",
        "delivery-complaint",
        "food-quality-complaint",
        "complaint-escalation",
        "complaint-monitoring",
        "production-planning",
        "sales-analysis",
        "demand-forecasting",
        "business-insight",
    }.issubset(names)

    complaint_skills = registry.select_skills_for_turn(
        agent_id="complaint_agent",
        message="Makanan nasi box hari ini basi dan berbau aneh",
        allowed_tools=["predict_sentiment", "create_complaint_ticket"],
    )
    assert complaint_skills[0].name == "food-quality-complaint"

    ops_sales = registry.select_skills_for_turn(
        agent_id="operations_agent",
        message="Berapa total omzet dan penjualan bulan Desember?",
        allowed_tools=["get_business_kpi", "get_sales_summary"],
    )
    assert ops_sales[0].name == "sales-analysis"


def test_e05_and_e07_complaint_two_turn_confirmation_and_idempotency() -> None:
    backend = InMemoryM5Backend()
    sentiment = StubSentimentService(sentiment="negative", score=0.93)
    service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("complaint"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(),
        sentiment_service=sentiment,
    )
    actor = AgentTrustedActor(
        audience="external",
        role="CUSTOMER",
        channel="whatsapp",
        principal_id="cust_1",
    )

    # Turn 1: Intake -> ZERO DB writes, returns pending_confirmation
    turn1 = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Pesanan ORD-202612-0001 datang terlambat 1 jam dan kurang 5 box.",
                conversation_id="conv_e05",
                actor=actor,
            ),
            request_id="01941234-5678-7abc-8def-012345678950",
        )
    )
    assert turn1.route == "complaint_agent"
    assert turn1.status == "completed"
    assert turn1.pending_confirmation is not None
    assert turn1.pending_confirmation["workflow_type"] == "complaint_escalation"
    assert turn1.pending_confirmation["category"] == "DELIVERY"
    assert turn1.pending_confirmation["order_number"] == "ORD-202612-0001"
    assert turn1.pending_confirmation["needs_attention"] is True
    assert "predict_sentiment" in turn1.tools_called
    assert "get_order_details" in turn1.tools_called
    assert "create_complaint_ticket" not in turn1.tools_called
    assert len(backend.created_tickets) == 0
    assert "refund" not in turn1.reply.lower()

    active_wf = ActiveWorkflowState(
        workflow_type="complaint_escalation",
        agent_id="complaint_agent",
        step="awaiting_confirmation",
        pending_confirmation=True,
        verified_entities=turn1.pending_confirmation,
    )

    # Turn 2: Explicit confirmation -> persists 1 ticket
    turn2 = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Ya, konfirmasi buat tiket",
                conversation_id="conv_e05",
                actor=actor,
                active_workflow=active_wf,
            ),
            request_id="01941234-5678-7abc-8def-012345678951",
        )
    )
    assert turn2.route == "complaint_agent"
    assert turn2.override_reason == "active_workflow_followup"
    assert turn2.pending_confirmation is None
    assert "create_complaint_ticket" in turn2.tools_called
    assert "CMP-202612-0001" in turn2.reply
    assert len(backend.created_tickets) == 1

    # E07: Repeated confirmation with same pending state -> ZERO duplicates
    turn2_repeat = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Ya, konfirmasi",
                conversation_id="conv_e05",
                actor=actor,
                active_workflow=active_wf,
            ),
            request_id="01941234-5678-7abc-8def-012345678952",
        )
    )
    assert "CMP-202612-0001" in turn2_repeat.reply
    assert "duplikat" in turn2_repeat.reply.lower()
    assert len(backend.created_tickets) == 1


def test_e06_general_complaint_without_order_number_skips_private_lookup() -> None:
    backend = InMemoryM5Backend()
    service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("complaint"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(),
        sentiment_service=StubSentimentService(sentiment="negative", score=0.81),
    )
    guest = AgentTrustedActor(audience="external", role="GUEST", channel="web")

    intake = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Pelayanan respon chat admin kemarin terasa kurang ramah.",
                conversation_id="conv_e06",
                actor=guest,
            ),
            request_id="01941234-5678-7abc-8def-012345678953",
        )
    )
    assert intake.route == "complaint_agent"
    assert "get_order_details" not in intake.tools_called
    assert intake.pending_confirmation is not None
    assert intake.pending_confirmation["category"] == "GENERAL"
    assert intake.pending_confirmation["order_number"] == ""
    assert len(backend.created_tickets) == 0

    # Cancel confirmation -> 0 DB writes
    cancelled = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Batal, tidak jadi",
                conversation_id="conv_e06",
                actor=guest,
                active_workflow=ActiveWorkflowState(
                    workflow_type="complaint_escalation",
                    agent_id="complaint_agent",
                    step="awaiting_confirmation",
                    pending_confirmation=True,
                    verified_entities=intake.pending_confirmation,
                ),
            ),
            request_id="01941234-5678-7abc-8def-012345678954",
        )
    )
    assert cancelled.pending_confirmation is None
    assert "dibatalkan" in cancelled.reply.lower()
    assert len(backend.created_tickets) == 0


def test_e08_partial_failure_reports_ticket_saved_but_notification_failed() -> None:
    backend = InMemoryM5Backend(partial_notification_failure=True)
    service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("complaint"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(),
        sentiment_service=StubSentimentService(),
    )
    actor = AgentTrustedActor(audience="external", role="GUEST", channel="web")
    turn1 = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Kemasan nasi box penyok dan kuah tumpah semua.",
                conversation_id="conv_e08",
                actor=actor,
            ),
            request_id="01941234-5678-7abc-8def-012345678955",
        )
    )
    assert turn1.pending_confirmation is not None

    turn2 = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Ya, setuju",
                conversation_id="conv_e08",
                actor=actor,
                active_workflow=ActiveWorkflowState(
                    workflow_type="complaint_escalation",
                    agent_id="complaint_agent",
                    step="awaiting_confirmation",
                    pending_confirmation=True,
                    verified_entities=turn1.pending_confirmation,
                ),
            ),
            request_id="01941234-5678-7abc-8def-012345678956",
        )
    )
    assert "CMP-202612-0001" in turn2.reply
    assert "gagal terkirim" in turn2.reply.lower()
    assert "telah terkirim" not in turn2.reply.lower()
    assert len(backend.created_tickets) == 1


def test_e09_food_safety_complaint_priority_and_expiry() -> None:
    backend = InMemoryM5Backend()
    service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("complaint"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(),
        sentiment_service=StubSentimentService(sentiment="positive", score=0.6),
    )
    actor = AgentTrustedActor(audience="external", role="CUSTOMER", channel="whatsapp")

    intake = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Makanan nasi box bau asam dan basi, tamu kami sakit perut!",
                conversation_id="conv_e09",
                actor=actor,
            ),
            request_id="01941234-5678-7abc-8def-012345678957",
        )
    )
    assert intake.pending_confirmation is not None
    assert intake.pending_confirmation["category"] == "FOOD_QUALITY"
    assert intake.pending_confirmation["needs_attention"] is True
    assert "hentikan konsumsi" in intake.reply.lower()
    assert "prioritas tinggi" in intake.reply.lower()
    assert len(backend.created_tickets) == 0

    # Expired confirmation must NOT write to DB
    expired_entities = dict(intake.pending_confirmation)
    expired_entities["expires_at"] = (
        (datetime.now(UTC) - timedelta(minutes=5)).isoformat().replace("+00:00", "Z")
    )
    expired_turn = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Ya, konfirmasi",
                conversation_id="conv_e09",
                actor=actor,
                active_workflow=ActiveWorkflowState(
                    workflow_type="complaint_escalation",
                    agent_id="complaint_agent",
                    step="awaiting_confirmation",
                    pending_confirmation=True,
                    verified_entities=expired_entities,
                ),
            ),
            request_id="01941234-5678-7abc-8def-012345678958",
        )
    )
    assert expired_turn.status == "clarification"
    assert len(backend.created_tickets) == 0


def test_complaint_writes_disabled_returns_honest_fallback() -> None:
    backend = InMemoryM5Backend(writes_unavailable=True)
    service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("complaint"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(),
        sentiment_service=StubSentimentService(),
    )
    actor = AgentTrustedActor(audience="external", role="GUEST", channel="web")
    intake = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Pesanan saya terlambat parah hari ini.",
                conversation_id="conv_rollback",
                actor=actor,
            ),
            request_id="01941234-5678-7abc-8def-012345678959",
        )
    )
    assert intake.pending_confirmation is not None

    confirmed = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Ya, konfirmasi",
                conversation_id="conv_rollback",
                actor=actor,
                active_workflow=ActiveWorkflowState(
                    workflow_type="complaint_escalation",
                    agent_id="complaint_agent",
                    step="awaiting_confirmation",
                    pending_confirmation=True,
                    verified_entities=intake.pending_confirmation,
                ),
            ),
            request_id="01941234-5678-7abc-8def-012345678960",
        )
    )
    assert confirmed.status == "fallback"
    assert confirmed.is_fallback is True
    assert "CMP-" not in confirmed.reply


def test_e10_e11_e19_admin_operations_kpi_and_insight_numeric_guardrail() -> None:
    backend = InMemoryM5Backend()
    # SLM hallucinates ungrounded 999999999 -> AI-06 guardrail triggers deterministic fallback
    hallucinating_slm = StubSLMClient(
        '{"executive_summary":"Omzet mencapai Rp 999.999.999 dari 38 pesanan.",'
        '"key_highlights":["Pendapatan naik 500% menjadi Rp 999.999.999."],'
        '"operational_recommendations":["Follow up 4 invoice belum lunas."]}'
    )
    insight_service = BusinessInsightService(
        slm_client=hallucinating_slm,
        primary_model="qwen2.5-7b-instruct",
    )
    llm = StubLLMClient(
        responses=[
            LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(
                        call_id="call_insight_1",
                        name="generate_business_insight",
                        arguments={},
                    )
                ],
                tokens_used=60,
            ),
            LLMResponse(
                content=(
                    "Ringkasan bisnis Desember 2026 (mode fallback deterministik): "
                    "total 38 pesanan dengan omzet Rp 24.500.000 dan 4 invoice belum lunas."
                ),
                tokens_used=110,
            ),
        ]
    )
    service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("business_operations"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=llm,
        insight_service=insight_service,
    )
    admin = AgentTrustedActor(
        audience="internal",
        role="ADMIN",
        channel="web",
        principal_id="usr_admin",
    )

    result = asyncio.run(
        service.chat(
            AgentChatRequest(
                message=(
                    "Tolong buatkan business insight dan rekomendasi operasional Desember 2026."
                ),
                conversation_id="conv_e19",
                actor=admin,
            ),
            request_id="01941234-5678-7abc-8def-012345678961",
        )
    )
    assert result.route == "operations_agent"
    assert "business-insight@1.0.0" in result.selected_skills
    assert "generate_business_insight" in result.tools_called
    assert any(src.source == "postgresql:analytics_kpi" for src in result.sources)
    assert any(
        src.source == "ai:business_insight"
        and src.reference_id == f"fallback:{DETERMINISTIC_FALLBACK_MODEL}"
        for src in result.sources
    )
    # Tool payload forwarded to LLM explicitly carries generation_mode='fallback' & is_fallback=True
    tool_msg = next(m for m in llm.calls[1]["messages"] if m.get("role") == "tool")
    assert '"generation_mode":"fallback"' in tool_msg["content"]
    assert '"is_fallback":true' in tool_msg["content"]
    assert "999999999" not in tool_msg["content"]


def test_e12_staff_blocked_from_sales_kpi_and_insight_but_allowed_kitchen_schedule() -> None:
    backend = InMemoryM5Backend()
    llm = StubLLMClient()
    service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("business_operations"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=llm,
    )
    staff = AgentTrustedActor(
        audience="internal",
        role="STAFF",
        channel="web",
        principal_id="usr_staff",
    )

    # 1. STAFF asking omzet/sales -> deterministically access_denied, 0 LLM calls, 0 KPI tool calls
    denied_sales = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Berapa total omzet dan penjualan bulan ini?",
                conversation_id="conv_e12_sales",
                actor=staff,
            ),
            request_id="01941234-5678-7abc-8def-012345678962",
        )
    )
    assert denied_sales.route == "access_denied"
    assert denied_sales.status == "access_denied"
    assert denied_sales.allowed_tools == []
    assert denied_sales.tools_called == []
    assert llm.calls == []
    assert all(name != "get_business_kpi" for name, _ in backend.calls)

    # 2. Defense-in-depth: direct tool invocation by STAFF for get_business_kpi is forbidden
    direct_outcome = asyncio.run(
        service.tool_executor.execute(
            tool_name="get_business_kpi",
            raw_arguments={},
            actor=staff,
            allowed_tools=["get_business_kpi"],
            conversation_id="conv_e12_direct",
            request_id="01941234-5678-7abc-8def-012345678963",
        )
    )
    assert direct_outcome.status == "forbidden"
    assert direct_outcome.forbidden is True

    # 3. STAFF asking kitchen production schedule still succeeds normally
    sched_llm = StubLLMClient(
        responses=[
            LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(
                        call_id="call_sched_1",
                        name="get_production_schedule",
                        arguments={},
                    )
                ],
                tokens_used=40,
            ),
            LLMResponse(
                content="Besok 2026-12-16 ada pesanan ORD-202612-0005 sebanyak 120 porsi.",
                tokens_used=60,
            ),
        ]
    )
    sched_service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("business_operations"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=sched_llm,
    )
    allowed_sched = asyncio.run(
        sched_service.chat(
            AgentChatRequest(
                message="Tolong cek jadwal produksi dapur besok.",
                conversation_id="conv_e12_sched",
                actor=staff,
            ),
            request_id="01941234-5678-7abc-8def-012345678964",
        )
    )
    assert allowed_sched.route == "operations_agent"
    assert allowed_sched.status == "completed"
    assert "get_production_schedule" in allowed_sched.tools_called


def test_e20_demand_forecast_reports_honest_unavailable_without_fabricating_numbers() -> None:
    backend = InMemoryM5Backend()
    llm = StubLLMClient(
        responses=[
            LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(
                        call_id="call_fc_1",
                        name="get_demand_forecast",
                        arguments={"horizon_days": 7},
                    )
                ],
                tokens_used=45,
            ),
            LLMResponse(
                content=(
                    "Layanan demand forecasting belum tersedia pada environment ini sehingga "
                    "kami tidak dapat menampilkan angka proyeksi porsi minggu depan."
                ),
                tokens_used=75,
            ),
        ]
    )
    service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("business_operations"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=llm,
        forecasting_service=None,
    )
    admin = AgentTrustedActor(
        audience="internal",
        role="ADMIN",
        channel="web",
        principal_id="usr_admin",
    )

    result = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Berapa prediksi permintaan porsi minggu depan?",
                conversation_id="conv_e20",
                actor=admin,
            ),
            request_id="01941234-5678-7abc-8def-012345678965",
        )
    )
    assert result.route == "operations_agent"
    assert "demand-forecasting@1.0.0" in result.selected_skills
    assert "get_demand_forecast" in result.tools_called
    tool_msg = next(m for m in llm.calls[1]["messages"] if m.get("role") == "tool")
    assert '"status":"unavailable"' in tool_msg["content"]
    assert "belum tersedia" in result.reply.lower()


def test_real_v2_1_classifier_pending_complaint_details_cancel_and_topic_switch() -> None:
    """PR #132 review: two-turn test with REAL IntentClassifierService (intent_v2.1.0)."""
    from app.agents.router import IntentClassifierAdapter
    from app.ml.intent.inference import IntentClassifierService

    real_classifier = IntentClassifierAdapter(IntentClassifierService())
    actor = AgentTrustedActor(
        audience="external",
        role="CUSTOMER",
        channel="whatsapp",
        principal_id="cust_1",
    )

    def _run_turn2(reply_text: str) -> tuple[Any, InMemoryM5Backend]:
        backend = InMemoryM5Backend()
        service = AgentOrchestratorService(
            intent_classifier=real_classifier,
            knowledge_base=StubKnowledgeBase(),
            operational_backend=backend,
            llm_client=StubLLMClient(
                [
                    LLMResponse(
                        content="Paket prasmanan kami tersedia mulai 50 porsi.", tokens_used=40
                    )
                ]
            ),
            sentiment_service=StubSentimentService(),
        )
        turn1 = asyncio.run(
            service.chat(
                AgentChatRequest(
                    message="Nasinya sudah basi waktu sampai",
                    conversation_id="conv_real_m5",
                    actor=actor,
                ),
                request_id="01941234-5678-7abc-8def-012345678970",
            )
        )
        assert turn1.route == "complaint_agent"
        assert turn1.pending_confirmation is not None

        active_wf = ActiveWorkflowState(
            workflow_type="complaint_escalation",
            agent_id="complaint_agent",
            step="awaiting_confirmation",
            pending_confirmation=True,
            verified_entities=turn1.pending_confirmation,
        )
        turn2 = asyncio.run(
            service.chat(
                AgentChatRequest(
                    message=reply_text,
                    conversation_id="conv_real_m5",
                    actor=actor,
                    active_workflow=active_wf,
                ),
                request_id="01941234-5678-7abc-8def-012345678971",
            )
        )
        return turn2, backend

    # 1. Confirm: "ya" -> creates 1 ticket and clears pending_confirmation
    t_ya, b_ya = _run_turn2("ya")
    assert t_ya.route == "complaint_agent"
    assert t_ya.pending_confirmation is None
    assert len(b_ya.created_tickets) == 1

    # 2. Order ref details -> stay in complaint_agent, keep pending_confirmation, 0 tickets
    for detail_msg in ["ORD-202612-0009", "nomor pesanannya ORD-202612-0009"]:
        t_ord, b_ord = _run_turn2(detail_msg)
        assert t_ord.route == "complaint_agent"
        assert t_ord.pending_confirmation is not None
        assert "ORD-202612-0009" in str(t_ord.pending_confirmation["summary"])
        assert len(b_ord.created_tickets) == 0

    # 3. Time detail -> stay in complaint_agent, keep pending_confirmation, 0 tickets
    t_time, b_time = _run_turn2("kemarin jam 12 siang")
    assert t_time.route == "complaint_agent"
    assert t_time.pending_confirmation is not None
    assert "kemarin jam 12 siang" in str(t_time.pending_confirmation["summary"])
    assert len(b_time.created_tickets) == 0

    # 4. Natural cancel variants -> stay in complaint_agent, clear pending_confirmation, 0 tickets
    for cancel_msg in ["jangan", "cancel", "udah gausah"]:
        t_cancel, b_cancel = _run_turn2(cancel_msg)
        assert t_cancel.route == "complaint_agent"
        assert t_cancel.pending_confirmation is None
        assert "dibatalkan" in t_cancel.reply.lower()
        assert len(b_cancel.created_tickets) == 0

    # 5. Clear topic switch -> switches route, preserves draft, and asks if user still wants it
    t_switch, b_switch = _run_turn2("Ada menu prasmanan apa saja?")
    assert t_switch.route == "knowledge_agent"
    assert t_switch.pending_confirmation is not None
    assert "draf keluhan" in t_switch.reply.lower()
    assert len(b_switch.created_tickets) == 0


def test_missing_or_malformed_expires_at_fails_closed_without_writing_ticket() -> None:
    """PR #132 minor review: missing or malformed expires_at must be treated as expired."""
    backend = InMemoryM5Backend()
    service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("complaint"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(),
        sentiment_service=StubSentimentService(),
    )
    actor = AgentTrustedActor(audience="external", role="GUEST", channel="web")
    base_entities = {
        "workflow_type": "complaint_escalation",
        "session_id": "conv_expiry_failclosed",
        "principal_id": "",
        "category": "DELIVERY",
        "summary": "Pesanan datang terlambat.",
        "sentiment": "NEGATIVE",
        "needs_attention": True,
        "order_number": "",
        "customer_name": "Pelanggan",
        "idempotency_key": "cmp_fail_closed_expiry_key_1",
    }

    for bad_entities in [dict(base_entities), {**base_entities, "expires_at": "not-a-timestamp"}]:
        res = asyncio.run(
            service.chat(
                AgentChatRequest(
                    message="Ya, konfirmasi",
                    conversation_id="conv_expiry_failclosed",
                    actor=actor,
                    active_workflow=ActiveWorkflowState(
                        workflow_type="complaint_escalation",
                        agent_id="complaint_agent",
                        step="awaiting_confirmation",
                        pending_confirmation=True,
                        verified_entities=bad_entities,
                    ),
                ),
                request_id="01941234-5678-7abc-8def-012345678972",
            )
        )
        assert res.status == "clarification"
        assert len(backend.created_tickets) == 0


def test_complaint_status_lookup_enforces_verified_ownership_vs_guest() -> None:
    """Verify CMP-... status lookup returns ticket for verified CUSTOMER and blocks GUEST."""
    backend = InMemoryM5Backend()
    asyncio.run(
        backend.create_complaint_ticket(
            idempotency_key="cmp_status_lookup_seed_1",
            customer_name="Ibu Sari",
            summary="Pesanan terlambat 1 jam.",
            channel="WHATSAPP",
            category="DELIVERY",
            sentiment="NEGATIVE",
            needs_attention=True,
            order_number="ORD-202612-0001",
            actor_role="CUSTOMER",
            actor_audience="EXTERNAL",
            actor_id="cust_1",
            customer_id="cust_1",
            request_id="01941234-5678-7abc-8def-012345678973",
        )
    )
    service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("complaint"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(),
        sentiment_service=StubSentimentService(),
    )

    # 1. Verified CUSTOMER checks existing ticket CMP-202612-0001 -> succeeds
    verified_res = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Tolong cek status tiket CMP-202612-0001 saya ya.",
                conversation_id="conv_cmp_status_cust",
                actor=AgentTrustedActor(
                    audience="external",
                    role="CUSTOMER",
                    channel="whatsapp",
                    principal_id="cust_1",
                ),
            ),
            request_id="01941234-5678-7abc-8def-012345678974",
        )
    )
    assert verified_res.route == "complaint_agent"
    assert verified_res.status == "completed"
    assert "get_complaint_status" in verified_res.tools_called
    assert "CMP-202612-0001" in verified_res.reply
    assert "OPEN" in verified_res.reply
    assert verified_res.pending_confirmation is None

    # 2. Unverified GUEST checks CMP-202612-0001 -> tool not called, asks for verified identity
    guest_res = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Cek status tiket CMP-202612-0001 dong",
                conversation_id="conv_cmp_status_guest",
                actor=AgentTrustedActor(audience="external", role="GUEST", channel="web"),
            ),
            request_id="01941234-5678-7abc-8def-012345678975",
        )
    )
    assert guest_res.route == "complaint_agent"
    assert "get_complaint_status" not in guest_res.tools_called
    assert "terverifikasi" in guest_res.reply.lower()
    assert guest_res.pending_confirmation is None


def test_admin_business_insight_grounded_slm_returns_llm_generated_mode() -> None:
    """Verify generate_business_insight returns generation_mode='llm_generated' when grounded."""
    backend = InMemoryM5Backend()
    grounded_slm = StubSLMClient(
        '{"executive_summary":"Pada Desember 2026 tercatat 38 pesanan dengan omzet '
        'Rp 24.500.000 dan 34 pesanan selesai.",'
        '"key_highlights":["Menu terlaris Nasi Box Ayam Lengkuas sebanyak 620 porsi."],'
        '"operational_recommendations":["Tindak lanjuti 4 invoice belum lunas."]}'
    )
    insight_service = BusinessInsightService(
        slm_client=grounded_slm,
        primary_model="qwen2.5-7b-instruct",
    )
    llm = StubLLMClient(
        responses=[
            LLMResponse(
                content="",
                tool_calls=[
                    ToolCallRequest(
                        call_id="call_insight_ok",
                        name="generate_business_insight",
                        arguments={},
                    )
                ],
                tokens_used=55,
            ),
            LLMResponse(
                content=(
                    "Insight bisnis Desember 2026: 38 pesanan dengan omzet Rp 24.500.000 "
                    "dan 4 invoice belum lunas."
                ),
                tokens_used=100,
            ),
        ]
    )
    service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("business_operations"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=llm,
        insight_service=insight_service,
    )
    admin = AgentTrustedActor(
        audience="internal",
        role="ADMIN",
        channel="web",
        principal_id="usr_admin",
    )

    result = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Buatkan business insight dan rekomendasi operasional Desember 2026.",
                conversation_id="conv_insight_grounded",
                actor=admin,
            ),
            request_id="01941234-5678-7abc-8def-012345678976",
        )
    )
    assert result.route == "operations_agent"
    assert "generate_business_insight" in result.tools_called
    assert any(
        src.source == "ai:business_insight"
        and src.reference_id == "llm_generated:qwen2.5-7b-instruct"
        for src in result.sources
    )
    tool_msg = next(m for m in llm.calls[1]["messages"] if m.get("role") == "tool")
    assert '"generation_mode":"llm_generated"' in tool_msg["content"]
    assert '"is_fallback":false' in tool_msg["content"]


def test_demand_forecast_handles_injected_service_ok_and_runtime_error() -> None:
    """Verify get_demand_forecast returns ok when DS-05 is wired and unavailable on error."""

    class ReadyForecastService:
        def predict(self, *, horizon_days: int, menu_name: str | None) -> dict[str, Any]:
            return {
                "horizon_days": horizon_days,
                "menu_name": menu_name,
                "predicted_portions": 420,
            }

    class BrokenForecastService:
        def predict(self, *, horizon_days: int, menu_name: str | None) -> dict[str, Any]:
            raise RuntimeError("Forecast artifact corrupt")

    admin = AgentTrustedActor(
        audience="internal",
        role="ADMIN",
        channel="web",
        principal_id="usr_admin",
    )
    ok_service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("business_operations"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=InMemoryM5Backend(),
        llm_client=StubLLMClient(),
        forecasting_service=ReadyForecastService(),
    )
    ok_outcome = asyncio.run(
        ok_service.tool_executor.execute(
            tool_name="get_demand_forecast",
            raw_arguments={"horizon_days": 7, "menu_name": "Nasi Box Ayam Lengkuas"},
            actor=admin,
            allowed_tools=["get_demand_forecast"],
            conversation_id="conv_fc_ok",
            request_id="01941234-5678-7abc-8def-012345678977",
        )
    )
    assert ok_outcome.status == "ok"
    assert '"predicted_portions":420' in ok_outcome.content_for_llm
    assert any(src.source == "ml:demand_forecast" for src in ok_outcome.sources)

    err_service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("business_operations"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=InMemoryM5Backend(),
        llm_client=StubLLMClient(),
        forecasting_service=BrokenForecastService(),
    )
    err_outcome = asyncio.run(
        err_service.tool_executor.execute(
            tool_name="get_demand_forecast",
            raw_arguments={"horizon_days": 7},
            actor=admin,
            allowed_tools=["get_demand_forecast"],
            conversation_id="conv_fc_err",
            request_id="01941234-5678-7abc-8def-012345678978",
        )
    )
    assert err_outcome.status == "unavailable"
    assert err_outcome.sources == []


@pytest.mark.parametrize(
    "confirm_reply",
    [
        "ya",
        "boleh kak",
        "ya, buatkan tiketnya",
        "iya tolong dibuatin ya",
        "ya boleh, makasih",
        "ya silakan",
        "iya pak",
        "ya bu",
        "oke makasih",
        "lanjutkan",
        "yes",
        "y",
    ],
)
def test_pr132_natural_confirm_replies_create_complaint_ticket_with_real_classifier(
    confirm_reply: str,
) -> None:
    """PR #132 Blocker 1: natural Indonesian confirmation phrases create the complaint ticket."""
    from app.agents.router import IntentClassifierAdapter
    from app.ml.intent.inference import IntentClassifierService

    backend = InMemoryM5Backend()
    service = AgentOrchestratorService(
        intent_classifier=IntentClassifierAdapter(IntentClassifierService()),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(),
        sentiment_service=StubSentimentService(),
    )
    customer = AgentTrustedActor(
        audience="external",
        role="CUSTOMER",
        channel="whatsapp",
        principal_id="cust_1",
        verified_phone="6281234567890",
    )
    t1 = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Nasinya sudah basi waktu sampai",
                conversation_id="conv_confirm_variants",
                actor=customer,
            ),
            request_id="01941234-5678-7abc-8def-012345679101",
        )
    )
    assert t1.pending_confirmation is not None

    t2 = asyncio.run(
        service.chat(
            AgentChatRequest(
                message=confirm_reply,
                conversation_id="conv_confirm_variants",
                actor=customer,
                active_workflow=ActiveWorkflowState(
                    workflow_type="complaint_escalation",
                    agent_id="complaint_agent",
                    step="awaiting_confirmation",
                    pending_confirmation=True,
                    verified_entities=t1.pending_confirmation,
                ),
            ),
            request_id="01941234-5678-7abc-8def-012345679102",
        )
    )
    assert t2.route == "complaint_agent"
    assert t2.status == "completed"
    assert len(backend.created_tickets) == 1
    assert t2.pending_confirmation is None


@pytest.mark.parametrize(
    "cancel_reply",
    [
        "gajadi",
        "batalin aja",
        "tidak usah, makasih",
        "jangan dulu",
        "udah gausah",
        "cancel",
    ],
)
def test_pr132_natural_cancel_replies_cancel_draft_with_real_classifier(cancel_reply: str) -> None:
    """PR #132 Blocker 1: natural Indonesian cancellation phrases cancel the draft with 0 writes."""
    from app.agents.router import IntentClassifierAdapter
    from app.ml.intent.inference import IntentClassifierService

    backend = InMemoryM5Backend()
    service = AgentOrchestratorService(
        intent_classifier=IntentClassifierAdapter(IntentClassifierService()),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(),
        sentiment_service=StubSentimentService(),
    )
    customer = AgentTrustedActor(
        audience="external",
        role="CUSTOMER",
        channel="whatsapp",
        principal_id="cust_1",
        verified_phone="6281234567890",
    )
    t1 = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Nasinya sudah basi waktu sampai",
                conversation_id="conv_cancel_variants",
                actor=customer,
            ),
            request_id="01941234-5678-7abc-8def-012345679103",
        )
    )
    assert t1.pending_confirmation is not None

    t2 = asyncio.run(
        service.chat(
            AgentChatRequest(
                message=cancel_reply,
                conversation_id="conv_cancel_variants",
                actor=customer,
                active_workflow=ActiveWorkflowState(
                    workflow_type="complaint_escalation",
                    agent_id="complaint_agent",
                    step="awaiting_confirmation",
                    pending_confirmation=True,
                    verified_entities=t1.pending_confirmation,
                ),
            ),
            request_id="01941234-5678-7abc-8def-012345679104",
        )
    )
    assert t2.route == "complaint_agent"
    assert t2.pending_confirmation is None
    assert len(backend.created_tickets) == 0


@pytest.mark.parametrize(
    "detail_reply",
    [
        "waktu itu hujan deras, kurirnya telat 2 jam",
        "di kantor gubernur jam 10",
        "pesanan 50 porsi nasi box ayam bakar",
        "no hp saya 081234567890",
        "ORD-202612-0009, saya sudah transfer lunas",
    ],
)
def test_pr132_complaint_details_stay_in_complaint_agent_and_keep_draft(detail_reply: str) -> None:
    """PR #132 Point 2: complaint follow-up details never drop the pending draft."""
    from app.agents.router import IntentClassifierAdapter
    from app.ml.intent.inference import IntentClassifierService

    backend = InMemoryM5Backend()
    service = AgentOrchestratorService(
        intent_classifier=IntentClassifierAdapter(IntentClassifierService()),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(),
        sentiment_service=StubSentimentService(),
    )
    customer = AgentTrustedActor(
        audience="external",
        role="CUSTOMER",
        channel="whatsapp",
        principal_id="cust_1",
        verified_phone="6281234567890",
    )
    t1 = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Nasinya sudah basi waktu sampai",
                conversation_id="conv_detail_keep",
                actor=customer,
            ),
            request_id="01941234-5678-7abc-8def-012345679105",
        )
    )
    assert t1.pending_confirmation is not None

    t2 = asyncio.run(
        service.chat(
            AgentChatRequest(
                message=detail_reply,
                conversation_id="conv_detail_keep",
                actor=customer,
                active_workflow=ActiveWorkflowState(
                    workflow_type="complaint_escalation",
                    agent_id="complaint_agent",
                    step="awaiting_confirmation",
                    pending_confirmation=True,
                    verified_entities=t1.pending_confirmation,
                ),
            ),
            request_id="01941234-5678-7abc-8def-012345679106",
        )
    )
    assert t2.route == "complaint_agent"
    assert t2.pending_confirmation is not None
    assert len(backend.created_tickets) == 0


def test_pr132_transient_ticket_error_preserves_draft_and_retry_succeeds() -> None:
    """PR #132 Point 3: transient backend error keeps pending_confirmation so next 'Ya' succeeds."""
    from app.agents.router import IntentClassifierAdapter
    from app.ml.intent.inference import IntentClassifierService
    from app.rag.ports import RagUpstreamError

    class FlakyM5Backend(InMemoryM5Backend):
        def __init__(self) -> None:
            super().__init__()
            self.fail_next = True

        async def create_complaint_ticket(self, **kwargs: Any) -> dict[str, Any]:
            if self.fail_next:
                self.fail_next = False
                raise RagUpstreamError("Express temporarily down (503)")
            return await super().create_complaint_ticket(**kwargs)

    backend = FlakyM5Backend()
    service = AgentOrchestratorService(
        intent_classifier=IntentClassifierAdapter(IntentClassifierService()),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(),
        sentiment_service=StubSentimentService(),
    )
    customer = AgentTrustedActor(
        audience="external",
        role="CUSTOMER",
        channel="whatsapp",
        principal_id="cust_1",
        verified_phone="6281234567890",
    )
    t1 = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Nasinya sudah basi waktu sampai",
                conversation_id="conv_transient_fail",
                actor=customer,
            ),
            request_id="01941234-5678-7abc-8def-012345679107",
        )
    )
    assert t1.pending_confirmation is not None

    t2 = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Ya, konfirmasi",
                conversation_id="conv_transient_fail",
                actor=customer,
                active_workflow=ActiveWorkflowState(
                    workflow_type="complaint_escalation",
                    agent_id="complaint_agent",
                    step="awaiting_confirmation",
                    pending_confirmation=True,
                    verified_entities=t1.pending_confirmation,
                ),
            ),
            request_id="01941234-5678-7abc-8def-012345679108",
        )
    )
    assert t2.status == "fallback"
    assert t2.pending_confirmation is not None
    assert len(backend.created_tickets) == 0

    # Once backend recovers, replying 'Ya' creates the ticket cleanly!
    t3 = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Ya",
                conversation_id="conv_transient_fail",
                actor=customer,
                active_workflow=ActiveWorkflowState(
                    workflow_type="complaint_escalation",
                    agent_id="complaint_agent",
                    step="awaiting_confirmation",
                    pending_confirmation=True,
                    verified_entities=t2.pending_confirmation,
                ),
            ),
            request_id="01941234-5678-7abc-8def-012345679109",
        )
    )
    assert t3.status == "completed"
    assert len(backend.created_tickets) == 1
    assert t3.pending_confirmation is None


def test_pr132_expired_draft_is_not_revived_by_unrelated_greeting() -> None:
    """PR #132 Point 5: expired pending complaint must not be revived by 'halo'."""
    from app.agents.router import IntentClassifierAdapter
    from app.ml.intent.inference import IntentClassifierService

    backend = InMemoryM5Backend()
    service = AgentOrchestratorService(
        intent_classifier=IntentClassifierAdapter(IntentClassifierService()),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(),
        sentiment_service=StubSentimentService(),
    )
    customer = AgentTrustedActor(
        audience="external",
        role="CUSTOMER",
        channel="whatsapp",
        principal_id="cust_1",
        verified_phone="6281234567890",
    )
    stale_workflow = ActiveWorkflowState(
        workflow_type="complaint_escalation",
        agent_id="complaint_agent",
        step="awaiting_confirmation",
        pending_confirmation=True,
        verified_entities={
            "workflow_type": "complaint_escalation",
            "session_id": "conv_old_expired",
            "category": "FOOD_QUALITY",
            "summary": "Nasinya sudah basi waktu sampai",
            "expires_at": "2020-01-01T00:00:00Z",
        },
    )
    res = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="halo",
                conversation_id="conv_old_expired",
                actor=customer,
                active_workflow=stale_workflow,
            ),
            request_id="01941234-5678-7abc-8def-012345679110",
        )
    )
    assert res.route == "general_handler"
    assert res.pending_confirmation is None
    assert len(backend.created_tickets) == 0


def test_pr132_identical_complaint_text_at_different_times_gets_distinct_idempotency_key() -> None:
    """PR #132 Minor 6: two separate complaints with identical wording create distinct keys."""
    from datetime import UTC, datetime

    from app.agents.workflows import ComplaintEscalationWorkflow

    times = iter(
        [
            datetime(2026, 12, 15, 10, 0, 0, tzinfo=UTC),
            datetime(2026, 12, 20, 14, 0, 0, tzinfo=UTC),
        ]
    )
    backend = InMemoryM5Backend()
    service = AgentOrchestratorService(
        intent_classifier=FixedIntentClassifier("complaint"),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(),
        sentiment_service=StubSentimentService(),
    )
    wf = ComplaintEscalationWorkflow(
        tool_executor=service.tool_executor,
        now_fn=lambda: next(times),
    )
    customer = AgentTrustedActor(
        audience="external",
        role="CUSTOMER",
        channel="whatsapp",
        principal_id="cust_1",
        verified_phone="6281234567890",
    )
    first = asyncio.run(
        wf.execute(
            message="Pesanan saya telat kirim",
            conversation_id="conv_wa_repeat",
            actor=customer,
            allowed_tools=["create_complaint_ticket"],
            active_workflow=None,
            request_id="01941234-5678-7abc-8def-012345679111",
        )
    )
    second = asyncio.run(
        wf.execute(
            message="Pesanan saya telat kirim",
            conversation_id="conv_wa_repeat",
            actor=customer,
            allowed_tools=["create_complaint_ticket"],
            active_workflow=None,
            request_id="01941234-5678-7abc-8def-012345679112",
        )
    )
    assert first.pending_confirmation is not None
    assert second.pending_confirmation is not None
    assert (
        first.pending_confirmation["idempotency_key"]
        != second.pending_confirmation["idempotency_key"]
    )


_COMPLAINT_OPENING = "Nasinya sudah basi waktu sampai"


def _run_real_classifier_turns(*messages: str) -> tuple[list[Any], InMemoryM5Backend]:
    """Run a conversation with the real classifier, persisting workflow state like Express does."""
    from app.agents.router import IntentClassifierAdapter
    from app.ml.intent.inference import IntentClassifierService

    backend = InMemoryM5Backend()
    service = AgentOrchestratorService(
        intent_classifier=IntentClassifierAdapter(IntentClassifierService()),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(
            [LLMResponse(content="Baik, berikut informasinya.", tokens_used=20) for _ in messages]
        ),
        sentiment_service=StubSentimentService(),
    )
    actor = AgentTrustedActor(
        audience="external", role="CUSTOMER", channel="whatsapp", principal_id="cust_1"
    )
    results: list[Any] = []
    workflow: ActiveWorkflowState | None = None
    for message in messages:
        result = asyncio.run(
            service.chat(
                AgentChatRequest(
                    message=message,
                    conversation_id="conv_real_turns",
                    actor=actor,
                    active_workflow=workflow,
                ),
                request_id="01941234-5678-7abc-8def-012345678972",
            )
        )
        results.append(result)
        workflow = (
            ActiveWorkflowState(
                workflow_type="complaint_escalation",
                # Express stores the agent of the latest turn, not always complaint_agent.
                agent_id=result.agent_id or "complaint_agent",
                step="awaiting_confirmation",
                pending_confirmation=True,
                verified_entities=result.pending_confirmation,
            )
            if result.pending_confirmation
            else None
        )
    return results, backend


@pytest.mark.parametrize(
    "reply",
    [
        "ya kak, konfirm ya bikin tiketnya",
        "iya bener",
        "ya, saya setuju",
        "iya saya mau",
        "ya tolong diproses",
        "oke kak ditunggu",
        "👍",
    ],
)
def test_natural_confirmations_create_exactly_one_ticket(reply: str) -> None:
    results, backend = _run_real_classifier_turns(_COMPLAINT_OPENING, reply)
    assert len(backend.created_tickets) == 1
    assert results[-1].pending_confirmation is None


@pytest.mark.parametrize(
    "reply", ["ya batalin aja", "oke ga jadi", "iya ga usah deh", "gajadi deh kak, gpp"]
)
def test_cancellations_that_start_with_yes_drop_the_draft(reply: str) -> None:
    results, backend = _run_real_classifier_turns(_COMPLAINT_OPENING, reply)
    assert len(backend.created_tickets) == 0
    assert results[-1].pending_confirmation is None
    assert "dibatalkan" in results[-1].reply


@pytest.mark.parametrize(
    "reply", ["jangan batalkan ya", "jangan dibatalkan", "tidak, buatkan tiketnya", "boleh?"]
)
def test_ambiguous_replies_ask_again_without_changing_the_draft(reply: str) -> None:
    results, backend = _run_real_classifier_turns(_COMPLAINT_OPENING, reply)
    assert len(backend.created_tickets) == 0
    assert results[-1].pending_confirmation is not None
    assert results[-1].pending_confirmation["summary"] == _COMPLAINT_OPENING
    assert "Ya, konfirmasi" in results[-1].reply


@pytest.mark.parametrize("short_reply", ["oke makasih", "ya", "iya boleh", "👍"])
@pytest.mark.parametrize(
    "other_question", ["daftar menu apa saja?", "berapa harga nasi box ayam bakar?"]
)
def test_short_reply_after_topic_switch_never_creates_a_ticket(
    other_question: str, short_reply: str
) -> None:
    results, backend = _run_real_classifier_turns(_COMPLAINT_OPENING, other_question, short_reply)
    assert len(backend.created_tickets) == 0
    assert results[-1].pending_confirmation is not None


def test_explicit_confirmation_after_topic_switch_still_creates_the_ticket() -> None:
    results, backend = _run_real_classifier_turns(
        _COMPLAINT_OPENING, "daftar menu apa saja?", "Ya, konfirmasi"
    )
    assert results[1].agent_id == "knowledge_agent"
    assert results[2].route == "complaint_agent"
    assert len(backend.created_tickets) == 1


@pytest.mark.parametrize(
    ("question", "expected_route"),
    [
        ("mau pesan 100 box buat besok", "transaction_agent"),
        ("bisa kirim invoice pesanan saya?", "transaction_agent"),
        ("status pesanan saya yang satunya gimana?", "transaction_agent"),
        ("nasi box ayam bakar harganya brp?", "knowledge_agent"),
        ("siapa presiden sekarang", "rejection_handler"),
    ],
)
def test_other_questions_are_answered_and_not_added_to_the_complaint(
    question: str, expected_route: str
) -> None:
    results, backend = _run_real_classifier_turns(_COMPLAINT_OPENING, question)
    assert results[-1].route == expected_route
    assert results[-1].pending_confirmation is not None
    assert results[-1].pending_confirmation["summary"] == _COMPLAINT_OPENING
    assert len(backend.created_tickets) == 0


def test_denied_question_keeps_the_complaint_draft() -> None:
    results, _backend = _run_real_classifier_turns(_COMPLAINT_OPENING, "berapa omzet bulan ini?")
    assert results[-1].status == "access_denied"
    assert results[-1].pending_confirmation is not None
    assert "Draf keluhan" in results[-1].reply


def test_router_uses_the_injected_clock_for_draft_expiry() -> None:
    from app.agents.router import DeterministicRoleAwareRouter

    expires_at = datetime(2030, 1, 1, 12, 0, tzinfo=UTC)
    workflow = ActiveWorkflowState(
        workflow_type="complaint_escalation",
        agent_id="complaint_agent",
        step="awaiting_confirmation",
        pending_confirmation=True,
        verified_entities={"expires_at": expires_at.isoformat(), "summary": "Nasi basi"},
    )

    def _route(now: datetime) -> str:
        return (
            DeterministicRoleAwareRouter()
            .decide(
                message="kemarin jam 12 siang",
                actor=AgentTrustedActor(audience="external", role="GUEST", channel="web"),
                prediction=_prediction("other"),
                active_workflow=workflow,
                available_tools=[],
                now=now,
            )
            .route
        )

    assert _route(expires_at - timedelta(minutes=1)) == "complaint_agent"
    assert _route(expires_at + timedelta(minutes=1)) == "general_handler"


@pytest.mark.parametrize(
    "question",
    [
        "Daftar pelanggan yang belum melunasi tagihan ada siapa saja?",
        "invoice yang belum lunas apa saja?",
    ],
)
def test_unpaid_invoice_questions_select_sales_analysis(question: str) -> None:
    selected = SkillRegistry().select_skills_for_turn(
        agent_id="operations_agent",
        message=question,
        allowed_tools=["get_invoice_and_payment_status"],
    )
    assert "sales-analysis" in {manifest.name for manifest in selected}
    assert any("get_invoice_and_payment_status" in m.tool_candidates for m in selected)
