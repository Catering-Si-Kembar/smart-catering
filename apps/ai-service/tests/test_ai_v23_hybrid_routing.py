"""AI V2.3 Hybrid Routing, Intent V2.3, Tool Allocation, & RBAC Regression Suite.

Locks in every QA finding (Q-05, Q-08, Q-18) and WhatsApp screenshot routing failure
so regressions cannot re-enter the codebase.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

import pytest

from app.agents.harness import SharedAgentHarness
from app.agents.llm_router import HYBRID_LLM_MODEL_VERSION, LLMIntentDisambiguator
from app.agents.policy import PolicyEngine
from app.agents.router import DeterministicRoleAwareRouter, IntentClassifierAdapter, resolve_context
from app.agents.tools import V2_REGISTERED_TOOLS, ScopedToolExecutor
from app.contracts import (
    AgentTrustedActor,
    IntentCandidate,
    IntentPredictData,
    RagChatHistoryItem,
)
from app.ml.intent.inference import IntentClassifierService
from app.rag.ports import RagTimeoutError
from app.rag.schemas import KnowledgeChunk, LLMResponse, OperationalToolResult
from app.rag.tools import ToolRegistry
from app.skills.registry import SkillRegistry

ADMIN = AgentTrustedActor(
    audience="internal", role="ADMIN", channel="web", principal_id="qa-admin"
)
STAFF = AgentTrustedActor(
    audience="internal", role="STAFF", channel="web", principal_id="qa-staff"
)
CUSTOMER = AgentTrustedActor(
    audience="external",
    role="CUSTOMER",
    channel="web",
    principal_id="cust-01",
    verified_phone="6281234567890",
    verified_order_number="ORD-202612-8F9A",
)
GUEST = AgentTrustedActor(audience="external", role="GUEST", channel="whatsapp")


@pytest.fixture(scope="module")
def real_classifier() -> IntentClassifierService:
    return IntentClassifierService(prefer_joblib=False)


class _DummyKB:
    async def search(
        self,
        query: str,
        *,
        top_k: int = 3,
        category: str | None = None,
        visibility: str | None = None,
    ) -> list[KnowledgeChunk]:
        _ = (query, top_k, category, visibility)
        return []


class _DummyBackend:
    async def get_order_details(self, **kwargs: Any) -> OperationalToolResult:
        _ = kwargs
        return OperationalToolResult(
            tool_name="get_order_details",
            source="postgresql:orders",
            status="ok",
            data=[],
            message="ok",
        )

    async def get_production_schedule(self, **kwargs: Any) -> OperationalToolResult:
        _ = kwargs
        return OperationalToolResult(
            tool_name="get_production_schedule",
            source="postgresql:schedule",
            status="ok",
            data=[],
            message="ok",
        )

    async def get_invoice_and_payment_status(self, **kwargs: Any) -> OperationalToolResult:
        _ = kwargs
        return OperationalToolResult(
            tool_name="get_invoice_and_payment_status",
            source="postgresql:invoices",
            status="ok",
            data=[],
            message="ok",
        )

    async def calculate_menu_ingredients(self, **kwargs: Any) -> OperationalToolResult:
        _ = kwargs
        return OperationalToolResult(
            tool_name="calculate_menu_ingredients",
            source="postgresql:recipes",
            status="ok",
            data=[],
            message="ok",
        )


class _ScriptedLLM:
    def __init__(self, responses: list[LLMResponse | Exception]) -> None:
        self._responses = list(responses)
        self.calls: list[dict[str, Any]] = []

    async def generate_with_tools(
        self,
        *,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]],
        timeout_seconds: float,
        generation_params: Mapping[str, float | int] | None = None,
    ) -> LLMResponse:
        self.calls.append(
            {
                "messages": list(messages),
                "tools": list(tools),
                "timeout_seconds": timeout_seconds,
                "generation_params": dict(generation_params or {}),
            }
        )
        if not self._responses:
            return LLMResponse(content="Jawaban uji.", tool_calls=[], tokens_used=12)
        nxt = self._responses.pop(0)
        if isinstance(nxt, Exception):
            raise nxt
        return nxt


class _FixedIntentClassifier:
    def __init__(self, prediction: IntentPredictData) -> None:
        self._prediction = prediction

    async def predict(self, text: str) -> IntentPredictData:
        _ = text
        return self._prediction


# ------------------------------------------------------------------ QA Q-05 & WA Golden Matrix


@pytest.mark.parametrize(
    ("actor", "message", "expected_route", "required_tool"),
    [
        # QA Q-05 dashboard suggestions & internal queries
        (ADMIN, "Cek pesanan terbaru ada apa saja?", "operations_agent", "get_order_details"),
        (ADMIN, "Apakah ada pesanan terbaru", "operations_agent", "get_order_details"),
        (
            ADMIN,
            "Berapa bahan untuk 100 box Ayam Goreng Lengkuas?",
            "operations_agent",
            "calculate_menu_ingredients",
        ),
        (
            STAFF,
            "Berapa bahan untuk 100 box Ayam Goreng Lengkuas?",
            "operations_agent",
            "calculate_menu_ingredients",
        ),
        (
            ADMIN,
            "Siapa saja yang punya piutang?",
            "operations_agent",
            "get_invoice_and_payment_status",
        ),
        (
            ADMIN,
            "Berapa total piutang pelanggan saat ini?",
            "operations_agent",
            "get_invoice_and_payment_status",
        ),
        (
            STAFF,
            "Apakah ada pesanan yang sudah lewat tanggal acara tapi belum dikirim?",
            "operations_agent",
            "get_order_details",
        ),
        # WA screenshot queries when actor is recognized as INTERNAL ADMIN
        (
            ADMIN,
            "Coba cek apakah ada komflain dari customer",
            "operations_agent",
            "get_complaint_status",
        ),
        (
            ADMIN,
            "Cek apakah ada komplain dari customer",
            "operations_agent",
            "get_complaint_status",
        ),
        (
            ADMIN,
            "Daftar keluhan pelanggan bulan ini",
            "operations_agent",
            "get_complaint_status",
        ),
        (ADMIN, "Cek kenapah ada pesanan terbaru", "operations_agent", "get_order_details"),
        # External flows remain accurate
        (
            GUEST,
            "Hitung estimasi 50 porsi paket A 16rb",
            "transaction_agent",
            "calculate_order_estimate",
        ),
        (GUEST, "Daftar harga nasi box terbaru apa saja?", "knowledge_agent", "get_menu_catalog"),
        (CUSTOMER, "status pesanan saya?", "transaction_agent", "get_order_details"),
    ],
)
def test_golden_routing_matrix_with_real_v23_classifier(
    real_classifier: IntentClassifierService,
    actor: AgentTrustedActor,
    message: str,
    expected_route: str,
    required_tool: str,
) -> None:
    router = DeterministicRoleAwareRouter()
    pred = real_classifier.predict(message)
    decision = router.decide(
        message=message,
        actor=actor,
        prediction=pred,
        active_workflow=None,
        available_tools=V2_REGISTERED_TOOLS,
    )
    assert decision.route == expected_route, (
        f"message={message!r} role={actor.role} ml={pred.intent}({pred.confidence:.2f}) "
        f"got={decision.route} reason={decision.reason}"
    )
    assert required_tool in decision.allowed_tools


def test_staff_rbac_denies_calculate_order_estimate_q18() -> None:
    policy = PolicyEngine()
    from app.agents.configs import get_agent_config

    tools = policy.resolve_allowed_tools(
        actor=STAFF,
        config=get_agent_config("transaction_agent"),
        available_tools=V2_REGISTERED_TOOLS,
    )
    assert "calculate_order_estimate" not in tools
    assert "get_order_details" in tools


@pytest.mark.anyio
async def test_staff_remains_blocked_from_admin_financial_operations() -> None:
    """Adding baseline read-only tools to operations_agent must NOT bypass STAFF financial RBAC."""
    real_clf = IntentClassifierService(prefer_joblib=False)
    llm = _ScriptedLLM([LLMResponse(content="should not run", tool_calls=[], tokens_used=1)])
    registry = ToolRegistry(knowledge_base=_DummyKB(), operational_backend=_DummyBackend())
    harness = SharedAgentHarness(
        intent_classifier=IntentClassifierAdapter(real_clf),
        router=DeterministicRoleAwareRouter(),
        tool_executor=ScopedToolExecutor(
            registry, knowledge_base=_DummyKB(), operational_backend=_DummyBackend()
        ),
        llm_client=llm,
        skill_registry=SkillRegistry(),
    )
    res = await harness.run(
        message="Ringkasan penjualan dan omzet bulan ini",
        conversation_id="conv-staff-fin",
        actor=STAFF,
        request_id="req-staff-fin",
    )
    assert res.route == "access_denied"
    assert res.status == "access_denied"
    assert llm.calls == []


def test_conversational_followup_preserves_prior_turn_context() -> None:
    history = [
        RagChatHistoryItem(role="user", content="Apakah ada pesanan terbaru"),
        RagChatHistoryItem(
            role="assistant",
            content="Maaf Kak, saya tidak bisa mengecek daftar pesanan terbaru.",
        ),
    ]
    resolved, _summary = resolve_context(
        message="loh kenapa gabisa",
        history=history,
        active_workflow=None,
    )
    assert "Apakah ada pesanan terbaru" in resolved
    assert "loh kenapa gabisa" in resolved


def test_verified_order_number_is_injected_into_trusted_state_q08() -> None:
    from datetime import UTC, datetime

    from app.agents.configs import get_agent_config
    from app.agents.prompts import build_layered_prompt

    composed = build_layered_prompt(
        config=get_agent_config("transaction_agent"),
        actor=CUSTOMER,
        message="status pesanan saya?",
        history=[],
        skills=[],
        prompt_version="2.0.0",
        now=datetime(2026, 12, 18, 12, 0, tzinfo=UTC),
        active_intent="transaction",
    )
    system_blob = "\n".join(m["content"] for m in composed.messages if m["role"] == "system")
    assert "ORD-202612-8F9A" in system_blob


# ------------------------------------------------------------------ Hybrid LLM Disambiguator


def _build_hybrid_harness(
    *,
    prediction: IntentPredictData,
    llm: _ScriptedLLM,
) -> SharedAgentHarness:
    registry = ToolRegistry(knowledge_base=_DummyKB(), operational_backend=_DummyBackend())
    return SharedAgentHarness(
        intent_classifier=_FixedIntentClassifier(prediction),
        router=DeterministicRoleAwareRouter(),
        tool_executor=ScopedToolExecutor(
            registry, knowledge_base=_DummyKB(), operational_backend=_DummyBackend()
        ),
        llm_client=llm,
        skill_registry=SkillRegistry(),
        llm_disambiguator=LLMIntentDisambiguator(llm, timeout_seconds=2.5),
    )


@pytest.mark.anyio
async def test_llm_disambiguator_resolves_uncertain_turn_to_specialized_agent() -> None:
    uncertain = IntentPredictData(
        intent="product_inquiry",
        confidence=0.39,
        top_candidates=[
            IntentCandidate(intent="product_inquiry", probability=0.39),
            IntentCandidate(intent="transaction", probability=0.35),
            IntentCandidate(intent="other", probability=0.26),
        ],
        needs_clarification=True,
        model_version="intent_v2.3.0",
    )
    llm = _ScriptedLLM(
        [
            LLMResponse(
                content=(
                    '{"intent":"transaction","confidence":0.88,'
                    '"needs_clarification":false,"reason":"asks estimate"}'
                ),
                tool_calls=[],
                tokens_used=25,
            ),
            LLMResponse(
                content="Baik Kak, saya bantu hitung estimasinya.",
                tool_calls=[],
                tokens_used=20,
            ),
        ]
    )
    harness = _build_hybrid_harness(prediction=uncertain, llm=llm)
    result = await harness.run(
        message="kira-kira buat acara kantor jumat depan habis brp ya",
        conversation_id="conv-hybrid-1",
        actor=GUEST,
        request_id="req-hybrid-1",
    )
    assert result.route == "transaction_agent"
    assert result.override_reason == "llm_disambiguated:transaction"
    assert result.intent_prediction is not None
    assert result.intent_prediction.model_version == HYBRID_LLM_MODEL_VERSION
    assert len(llm.calls) == 2


@pytest.mark.anyio
async def test_llm_disambiguator_cannot_bypass_rbac_for_guest() -> None:
    """Even if LLM disambiguator picks business_operations for GUEST, PolicyEngine denies it."""
    uncertain = IntentPredictData(
        intent="other",
        confidence=0.40,
        top_candidates=[
            IntentCandidate(intent="other", probability=0.40),
            IntentCandidate(intent="business_operations", probability=0.36),
            IntentCandidate(intent="product_inquiry", probability=0.24),
        ],
        needs_clarification=True,
        model_version="intent_v2.3.0",
    )
    llm = _ScriptedLLM(
        [
            LLMResponse(
                content=(
                    '{"intent":"business_operations","confidence":0.91,'
                    '"needs_clarification":false,"reason":"internal ops"}'
                ),
                tool_calls=[],
                tokens_used=20,
            )
        ]
    )
    harness = _build_hybrid_harness(prediction=uncertain, llm=llm)
    result = await harness.run(
        message="tolong buka rekap internal hari ini",
        conversation_id="conv-hybrid-rbac",
        actor=GUEST,
        request_id="req-hybrid-rbac",
    )
    assert result.route == "access_denied"
    assert result.status == "access_denied"
    assert result.allowed_tools == []


@pytest.mark.anyio
async def test_llm_disambiguator_falls_back_gracefully_on_timeout_or_bad_json() -> None:
    uncertain = IntentPredictData(
        intent="other",
        confidence=0.38,
        top_candidates=[
            IntentCandidate(intent="other", probability=0.38),
            IntentCandidate(intent="product_inquiry", probability=0.35),
            IntentCandidate(intent="transaction", probability=0.27),
        ],
        needs_clarification=True,
        model_version="intent_v2.3.0",
    )
    for bad_outcome in (
        RagTimeoutError("timeout"),
        LLMResponse(content="bukan json valid", tool_calls=[], tokens_used=5),
    ):
        llm = _ScriptedLLM([bad_outcome])
        harness = _build_hybrid_harness(prediction=uncertain, llm=llm)
        result = await harness.run(
            message="hmm gimana ya",
            conversation_id="conv-hybrid-fallback",
            actor=GUEST,
            request_id="req-hybrid-fallback",
        )
        assert result.route == "clarification"
        assert result.status == "clarification"
        assert result.is_fallback is False
