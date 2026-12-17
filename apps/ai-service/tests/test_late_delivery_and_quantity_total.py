from __future__ import annotations

import asyncio

import pytest

from app.agents.intent_signals import asks_total_for_quantity, has_reported_incident
from app.agents.router import DeterministicRoleAwareRouter, IntentClassifierAdapter, resolve_context
from app.agents.service import AgentOrchestratorService
from app.agents.tools import V2_REGISTERED_TOOLS
from app.contracts import (
    ActiveWorkflowState,
    AgentChatRequest,
    AgentTrustedActor,
    RagChatHistoryItem,
)
from app.ml.intent.inference import IntentClassifierService
from app.rag.schemas import LLMResponse
from tests.test_m5_complaint_and_operations import (
    InMemoryM5Backend,
    StubKnowledgeBase,
    StubLLMClient,
    StubSentimentService,
)

GUEST = AgentTrustedActor(audience="external", role="GUEST", channel="web")
CUSTOMER = AgentTrustedActor(
    audience="external",
    role="CUSTOMER",
    channel="whatsapp",
    principal_id="cust_1",
    verified_phone="6281234567890",
)
PRICE_QUESTION = [
    RagChatHistoryItem(role="user", content="Nasi box rendang harganya berapa?"),
    RagChatHistoryItem(role="assistant", content="Nasi Box Rendang Rp30.000 per box, Kak."),
]


@pytest.fixture(scope="module")
def classifier() -> IntentClassifierService:
    return IntentClassifierService()


def _service(
    classifier: IntentClassifierService, backend: InMemoryM5Backend
) -> AgentOrchestratorService:
    return AgentOrchestratorService(
        intent_classifier=IntentClassifierAdapter(classifier),
        knowledge_base=StubKnowledgeBase(),
        operational_backend=backend,
        llm_client=StubLLMClient(responses=[LLMResponse(content="Baik, Kak.", tokens_used=1)]),
        sentiment_service=StubSentimentService(),
    )


@pytest.mark.parametrize(
    "message",
    [
        "Tadi hujan dan pesanan ORD-202612-0009 telat dua jam tanpa kabar",
        "Pesanan ORD-202612-0009 sudah lewat satu jam dari jadwal tapi belum datang juga",
        "kurirnya ngaret 2 jam kak",
        "cateringnya telat 1,5 jam pas acara kantor",
        "makanan buat rapat terlambat 20 menit dan sudah dingin",
    ],
)
def test_late_delivery_creates_one_ticket_after_confirmation(
    classifier: IntentClassifierService, message: str
) -> None:
    backend = InMemoryM5Backend()
    service = _service(classifier, backend)
    draft = asyncio.run(
        service.chat(
            AgentChatRequest(message=message, conversation_id="conv_late", actor=CUSTOMER),
            request_id="01941234-5678-7abc-8def-012345679201",
        )
    )
    assert draft.route == "complaint_agent"
    assert draft.pending_confirmation is not None
    assert not backend.created_tickets

    confirmed = asyncio.run(
        service.chat(
            AgentChatRequest(
                message="Ya, konfirmasi",
                conversation_id="conv_late",
                actor=CUSTOMER,
                active_workflow=ActiveWorkflowState(
                    workflow_type="complaint_escalation",
                    agent_id="complaint_agent",
                    step="awaiting_confirmation",
                    pending_confirmation=True,
                    verified_entities=draft.pending_confirmation,
                ),
            ),
            request_id="01941234-5678-7abc-8def-012345679202",
        )
    )
    assert confirmed.route == "complaint_agent"
    assert len(backend.created_tickets) == 1


@pytest.mark.parametrize(
    "message",
    [
        "kalau pesanan telat 2 jam ada kompensasi ga?",
        "Maaf saya telat bayar dp pesanan 2 hari, masih bisa?",
        "pesanan saya tolong dikirim telat 1 jam aja ya, acaranya mundur",
        "pesan 50 box, jangan sampai telat ya",
        "paling telat pesan 2 hari sebelum acara ya?",
        "pesanan mana saja yang telat 2 hari?",
        "bisa antar lewat jam 12 malam?",
        "Motor saya terlambat diservis",
    ],
)
def test_lateness_wording_without_a_report_is_not_an_incident(message: str) -> None:
    assert has_reported_incident(message) is False


@pytest.mark.parametrize(
    "message",
    [
        "kalau yang tadi 150 box jadi berapa?",
        "yang tadi 200 porsi totalnya berapa kak",
        "kalo 120 box kena berapa ya",
        "kalau pesan 90 totalnya berapa?",
        "kalau 150 box?",
        "terus kalau 250?",
    ],
)
def test_total_for_a_quantity_gets_the_price_calculator(
    classifier: IntentClassifierService, message: str
) -> None:
    data = asyncio.run(
        _service(classifier, InMemoryM5Backend()).chat(
            AgentChatRequest(
                message=message,
                conversation_id="conv_total",
                actor=GUEST,
                history=PRICE_QUESTION,
            ),
            request_id="01941234-5678-7abc-8def-012345679203",
        )
    )
    assert data.route == "transaction_agent"
    assert "calculate_order_estimate" in data.allowed_tools


@pytest.mark.parametrize(
    "message",
    [
        "kalau yang ayam harganya berapa?",
        "tumpeng 30 porsi isinya apa saja?",
        "menu untuk 100 orang yang cocok apa?",
        "paket 50 orang isinya apa aja",
        "minimal order berapa box?",
    ],
)
def test_product_questions_with_a_number_stay_with_knowledge(
    classifier: IntentClassifierService, message: str
) -> None:
    assert asks_total_for_quantity(message) is False
    resolved, _ = resolve_context(message=message, history=PRICE_QUESTION, active_workflow=None)
    decision = DeterministicRoleAwareRouter().decide(
        message=message,
        actor=GUEST,
        prediction=classifier.predict(resolved),
        active_workflow=None,
        available_tools=V2_REGISTERED_TOOLS,
    )
    assert decision.route == "knowledge_agent"
