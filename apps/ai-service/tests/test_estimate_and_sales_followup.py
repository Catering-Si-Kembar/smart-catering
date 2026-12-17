from __future__ import annotations

import pytest

from app.agents.configs import AGENT_CONFIGS
from app.agents.router import resolve_context
from app.contracts import SpecializedAgentId
from app.ml.intent.inference import IntentClassifierService
from app.rag.schemas import RagChatHistoryItem
from app.skills.registry import SkillRegistry


def _skills(
    agent_id: SpecializedAgentId, message: str, *, resolved_text: str | None = None
) -> list[str]:
    selected = SkillRegistry().select_skills_for_turn(
        agent_id=agent_id,
        message=message,
        allowed_tools=list(AGENT_CONFIGS[agent_id].tool_ids),
        resolved_text=resolved_text,
    )
    return [manifest.name for manifest in selected]


def _resolve(message: str, *user_turns: str) -> str:
    history: list[RagChatHistoryItem] = []
    for turn in user_turns:
        history.append(RagChatHistoryItem(role="user", content=turn))
        history.append(RagChatHistoryItem(role="assistant", content="Baik."))
    resolved, _ = resolve_context(message=message, history=history, active_workflow=None)
    return resolved


@pytest.mark.parametrize(
    "message",
    [
        "itungin dong 40 rendang sama 40 es buah",
        "tolong itung 60 geprek",
        "totalin ayam bakar 70 kak",
        "geprek 90 jadinya brp",
        "Tolong hitungkan 30 ayam bakar",
    ],
)
def test_informal_calculation_requests_select_price_estimation(message: str) -> None:
    assert "price-estimation" in _skills("transaction_agent", message)


def test_delivery_question_with_informal_calculation_is_not_tracking() -> None:
    assert "order-tracking" not in _skills(
        "transaction_agent", "itungin 50 geprek dikirim ke Sleman"
    )


@pytest.mark.parametrize(
    "message",
    ["dibanding okt naik ga", "kalau bulan lalu?", "naik apa turun?", "September gimana"],
)
def test_period_comparison_joins_the_sales_question(message: str) -> None:
    assert _resolve(message, "omzet nov brp") == f"omzet nov brp | {message}"


def test_chained_comparisons_keep_the_original_sales_question() -> None:
    resolved = _resolve("kalau sept?", "omzet nov brp", "dibanding okt naik ga")

    assert resolved == "omzet nov brp | kalau sept?"


@pytest.mark.parametrize(
    ("message", "previous"),
    [
        ("dibanding okt naik ga", "menu nasi box apa aja"),
        ("acara 20 Des bisa?", "ada paket prasmanan?"),
        ("jadwal masak besok apa", "omzet nov brp"),
        ("dibanding minggu lalu ayamnya basi", "omzet nov brp"),
    ],
)
def test_unrelated_messages_are_not_joined(message: str, previous: str) -> None:
    assert _resolve(message, previous) == message


def test_comparison_without_history_is_unchanged() -> None:
    assert _resolve("dibanding okt naik ga") == "dibanding okt naik ga"


def test_topic_change_after_the_sales_question_stops_the_lookup() -> None:
    message = "dibanding okt naik ga"

    assert _resolve(message, "omzet nov brp", "jadwal masak besok apa") == message


def test_sales_followup_is_classified_and_uses_the_sales_skill() -> None:
    message = "dibanding okt naik ga"
    resolved = _resolve(message, "omzet nov brp")

    assert IntentClassifierService().predict(resolved).intent == "business_operations"
    assert _skills("operations_agent", message, resolved_text=resolved) == ["sales-analysis"]


def test_explicit_message_wins_over_the_referenced_turn() -> None:
    selected = _skills(
        "operations_agent",
        "jadwal produksi besok",
        resolved_text="omzet nov brp | jadwal produksi besok",
    )

    assert selected == ["production-planning"]
