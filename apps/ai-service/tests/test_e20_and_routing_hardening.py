from __future__ import annotations

import asyncio
import json
from typing import Any

from app.agents.intent_signals import asks_total_for_quantity, has_catering_estimate_signal
from app.agents.router import (
    DeterministicRoleAwareRouter,
    classify_workflow_reply,
    has_complaint_safety_signal,
)
from app.agents.tools import ScopedToolExecutor
from app.contracts import (
    ActiveWorkflowState,
    AgentTrustedActor,
    IntentCandidate,
    IntentPredictData,
)
from app.ml.forecasting.inference import DemandForecastingService
from app.rag.schemas import OperationalToolResult
from app.rag.tools import ToolRegistry


class _FakeOrdersBackend:
    """Minimal operational backend stub returning Express-shaped order payloads."""

    def __init__(self, orders: list[dict[str, Any]]) -> None:
        self._orders = orders
        self.calls: list[dict[str, Any]] = []

    async def get_order_details(
        self,
        *,
        query: str | None = None,
        status: str | None = None,
        limit: int = 10,
        actor_role: str = "ADMIN",
        actor_audience: str = "INTERNAL",
        actor_id: str | None = None,
        request_id: str | None = None,
    ) -> OperationalToolResult:
        self.calls.append(
            {
                "query": query,
                "status": status,
                "limit": limit,
                "actor_role": actor_role,
                "actor_audience": actor_audience,
                "actor_id": actor_id,
                "request_id": request_id,
            }
        )
        return OperationalToolResult(
            tool_name="get_order_details",
            status="ok",
            source="postgresql:orders",
            reference_id="orders:recent",
            message="OK",
            data={"orders": self._orders, "count": len(self._orders)},
        )


def _admin_actor() -> AgentTrustedActor:
    return AgentTrustedActor(
        audience="internal",
        role="ADMIN",
        channel="web",
        principal_id="usr_admin_test",
    )


def _guest_actor() -> AgentTrustedActor:
    return AgentTrustedActor(
        audience="external",
        role="GUEST",
        channel="web",
    )


def _prediction(
    intent: str,
    confidence: float,
    *,
    needs_clarification: bool = False,
) -> IntentPredictData:
    second = max(0.0, round(1.0 - confidence, 4))
    return IntentPredictData(
        intent=intent,  # type: ignore[arg-type]
        confidence=confidence,
        top_candidates=[
            IntentCandidate(intent=intent, probability=confidence),  # type: ignore[arg-type]
            IntentCandidate(intent="other", probability=second),
        ],
        needs_clarification=needs_clarification,
        model_version="2.1.0-test",
    )


def test_e20_demand_forecast_real_service_succeeds_with_four_weeks_of_orders() -> None:
    """Real DS-05 DemandForecastingService executes cleanly via V2ToolExecutor (no 500)."""
    orders = [
        {
            "orderCode": "ORD-W1",
            "status": "COMPLETED",
            "eventDate": "2026-11-02T00:00:00.000Z",
            "items": [{"menuName": "Nasi Box Ayam Goreng Lengkuas", "portion": 80}],
        },
        {
            "orderCode": "ORD-W2",
            "status": "CONFIRMED",
            "eventDate": "2026-11-09T00:00:00.000Z",
            "items": [{"menuName": "Nasi Box Ayam Goreng Lengkuas", "portion": 100}],
        },
        {
            "orderCode": "ORD-W3",
            "status": "CONFIRMED",
            "eventDate": "2026-11-16T00:00:00.000Z",
            "items": [{"menuName": "Nasi Box Ayam Goreng Lengkuas", "portion": 90}],
        },
        {
            "orderCode": "ORD-W4",
            "status": "COMPLETED",
            "eventDate": "2026-11-23T00:00:00.000Z",
            "items": [{"menuName": "Nasi Box Ayam Goreng Lengkuas", "portion": 110}],
        },
        {
            "orderCode": "ORD-CANCELLED",
            "status": "CANCELLED",
            "eventDate": "2026-11-30T00:00:00.000Z",
            "items": [{"menuName": "Nasi Box Ayam Goreng Lengkuas", "portion": 500}],
        },
    ]
    backend = _FakeOrdersBackend(orders)
    executor = ScopedToolExecutor(
        ToolRegistry(knowledge_base=None, operational_backend=backend),
        operational_backend=backend,
        forecasting_service=DemandForecastingService(),
    )

    outcome = asyncio.run(
        executor.execute(
            tool_name="get_demand_forecast",
            raw_arguments={"horizon_days": 7, "menu_name": "Ayam Goreng Lengkuas"},
            actor=_admin_actor(),
            allowed_tools=["get_demand_forecast"],
            conversation_id="conv_e20_real_ok",
            request_id="01941234-5678-7abc-8def-012345679001",
        )
    )

    assert outcome.status == "ok"
    assert any(src.source == "ml:demand_forecast" for src in outcome.sources)
    assert len(backend.calls) == 1
    assert backend.calls[0]["actor_audience"] == "INTERNAL"

    # Content wrapped by wrap_tool_output must serialize valid JSON with filteredMenuTotals.
    start = outcome.content_for_llm.index("{")
    end = outcome.content_for_llm.rindex("}") + 1
    payload = json.loads(outcome.content_for_llm[start:end])
    assert payload["status"] == "ok"
    assert isinstance(payload["data"]["menuTotals"], list)
    assert len(payload["data"]["filteredMenuTotals"]) == 1
    assert payload["data"]["requestedMenuName"] == "Ayam Goreng Lengkuas"


def test_e20_demand_forecast_real_service_handles_insufficient_history_without_500() -> None:
    """When DB has fewer than 4 unique weeks, tool returns status=unavailable cleanly."""
    orders = [
        {
            "orderCode": "ORD-ONLY-1",
            "status": "CONFIRMED",
            "eventDate": "2026-12-10T00:00:00.000Z",
            "items": [{"menuName": "Nasi Box Ayam Bakar", "portion": 50}],
        }
    ]
    backend = _FakeOrdersBackend(orders)
    executor = ScopedToolExecutor(
        ToolRegistry(knowledge_base=None, operational_backend=backend),
        operational_backend=backend,
        forecasting_service=DemandForecastingService(),
    )

    outcome = asyncio.run(
        executor.execute(
            tool_name="get_demand_forecast",
            raw_arguments={"horizon_days": 7},
            actor=_admin_actor(),
            allowed_tools=["get_demand_forecast"],
            conversation_id="conv_e20_short_hist",
            request_id="01941234-5678-7abc-8def-012345679002",
        )
    )

    assert outcome.status == "unavailable"
    assert "minimal 4 minggu" in outcome.content_for_llm.lower()


def test_e20_demand_forecast_handles_empty_orders_without_500() -> None:
    backend = _FakeOrdersBackend([])
    executor = ScopedToolExecutor(
        ToolRegistry(knowledge_base=None, operational_backend=backend),
        operational_backend=backend,
        forecasting_service=DemandForecastingService(),
    )

    outcome = asyncio.run(
        executor.execute(
            tool_name="get_demand_forecast",
            raw_arguments={"horizon_days": 14},
            actor=_admin_actor(),
            allowed_tools=["get_demand_forecast"],
            conversation_id="conv_e20_empty",
            request_id="01941234-5678-7abc-8def-012345679003",
        )
    )

    assert outcome.status == "unavailable"
    assert "jangan mengarang" in outcome.content_for_llm.lower()


def test_p8_non_catering_medical_and_appliance_issues_do_not_hijack_complaint_agent() -> None:
    """Non-catering health/appliance/ride-hailing OOD messages must route to rejection_handler."""
    router = DeterministicRoleAwareRouter()
    guest = _guest_actor()

    cases = [
        ("Habis jajan di pinggir jalan perut saya mual, minum obat apa ya?", 0.63),
        ("Kulkas di rumah rusak nggak dingin sampai lauk basi. Servisnya ke mana ya?", 0.60),
        ("Driver ojek online saya muter-muter terus, lapor lewat aplikasi mana?", 0.53),
        ("Uang tiket konser yang batal biasanya cair berapa hari?", 0.60),
    ]
    for msg, conf in cases:
        assert not has_complaint_safety_signal(msg), f"Unexpected safety trigger for: {msg}"
        decision = router.decide(
            message=msg,
            actor=guest,
            prediction=_prediction("out_of_domain", conf),
            active_workflow=None,
            available_tools=[],
        )
        assert decision.route == "rejection_handler", f"Expected rejection for: {msg}"


def test_real_catering_food_safety_complaint_with_medicine_word_still_rescued() -> None:
    """Explicit catering/order context overrides non-catering exclusion for food safety."""
    msg = "Habis makan nasi box pesanan katering kalian perut saya mual, harus minum obat apa?"
    assert has_complaint_safety_signal(msg) is True

    router = DeterministicRoleAwareRouter()
    decision = router.decide(
        message=msg,
        actor=_guest_actor(),
        prediction=_prediction("out_of_domain", 0.65),
        active_workflow=None,
        available_tools=[],
    )
    assert decision.route == "complaint_agent"


def test_d08_event_catering_estimate_rescued_while_non_catering_event_stays_rejected() -> None:
    """Catering consumption quantity+estimate rescues low-confidence OOD, not generic events."""
    catering_msg = "Konsumsi kru musik 40 orang dua kali makan, estimasi totalnya berapa?"
    assert asks_total_for_quantity(catering_msg) is True
    assert has_catering_estimate_signal(catering_msg) is True

    router = DeterministicRoleAwareRouter()
    catering_decision = router.decide(
        message=catering_msg,
        actor=_guest_actor(),
        prediction=_prediction("out_of_domain", 0.36, needs_clarification=True),
        active_workflow=None,
        available_tools=[],
    )
    assert catering_decision.route == "transaction_agent"

    non_catering_msg = "Tiket konser musik untuk 40 orang totalnya berapa?"
    assert has_catering_estimate_signal(non_catering_msg) is False
    non_catering_decision = router.decide(
        message=non_catering_msg,
        actor=_guest_actor(),
        prediction=_prediction("out_of_domain", 0.55),
        active_workflow=None,
        available_tools=[],
    )
    assert non_catering_decision.route == "rejection_handler"


def test_pending_complaint_topic_switch_delivery_policy_and_natural_cancellation() -> None:
    """Delivery-area question switches off pending complaint; 9-token cancel clears draft."""
    router = DeterministicRoleAwareRouter()
    guest = _guest_actor()
    pending_wf = ActiveWorkflowState(
        workflow_type="complaint_escalation",
        agent_id="complaint_agent",
        step="awaiting_confirmation",
        pending_confirmation=True,
        verified_entities={
            "idempotency_key": "cmp_test_key_01",
            "expires_at": "2099-12-31T23:59:59Z",
        },
    )

    # 1. Delivery-area question while complaint draft is pending switches to knowledge_agent
    switch_decision = router.decide(
        message="Oh iya sekalian tanya, area pengantaran sampai Sleman dan Bantul bisa kan?",
        actor=guest,
        prediction=_prediction("other", 0.33, needs_clarification=True),
        active_workflow=pending_wf,
        available_tools=["search_catering_knowledge", "get_menu_catalog"],
    )
    assert switch_decision.route == "knowledge_agent"
    assert switch_decision.override_reason == "explicit_topic_switch"

    # 2. Natural 9-token Indonesian cancellation works both unpaused and paused (after topic switch)
    cancel_msg = "Nggak jadi buat laporan deh kak, batalin aja tiketnya"
    assert classify_workflow_reply(cancel_msg, paused=False) == "cancel"
    assert classify_workflow_reply(cancel_msg, paused=True) == "cancel"
