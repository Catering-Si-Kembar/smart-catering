from __future__ import annotations

import asyncio
import json
from collections.abc import Mapping, Sequence
from datetime import UTC, date, datetime
from typing import Any

import pytest

from app.agents.conversation_state import extract_conversation_facts, summarize_older_turns
from app.agents.harness import SharedAgentHarness, trim_truncated_reply
from app.agents.router import DeterministicRoleAwareRouter
from app.agents.service import build_default_agent_service
from app.config import AppSettings, load_settings
from app.contracts import (
    ActiveWorkflowState,
    AgentChatData,
    AgentTrustedActor,
    IntentPredictData,
    RagChatHistoryItem,
)
from app.evaluation.conversation import FixtureToolExecutor
from app.prompts.settings import (
    EXPERIMENT_VARIANTS,
    ResponseSettings,
    resolve_response_settings,
)
from app.rag import adapters
from app.rag.adapters import OpenAICompatibleLLMClient
from app.rag.ports import RagUpstreamError
from app.rag.prompts import NOT_FOUND_REPLY
from app.rag.schemas import LLMResponse, ToolCallRequest
from app.skills.registry import SkillRegistry

TODAY = date(2026, 12, 15)
NOW = datetime(2026, 12, 15, 2, 0, tzinfo=UTC)
CUSTOMER = AgentTrustedActor(
    audience="external", role="CUSTOMER", channel="whatsapp", principal_id="cust-1"
)
ADMIN = AgentTrustedActor(audience="internal", role="ADMIN", channel="web", principal_id="usr-1")


def _turns(*items: tuple[str, str]) -> list[RagChatHistoryItem]:
    return [RagChatHistoryItem.model_validate({"role": r, "content": c}) for r, c in items]


class _Classifier:
    def __init__(self, intent: str) -> None:
        self._intent = intent

    async def predict(self, text: str) -> IntentPredictData:
        return IntentPredictData.model_validate(
            {
                "intent": self._intent,
                "confidence": 0.95,
                "needs_clarification": False,
                "top_candidates": [{"intent": self._intent, "probability": 0.95}],
                "model_version": "test",
            }
        )


class _LLM:
    def __init__(self, *responses: LLMResponse) -> None:
        self._responses = list(responses)
        self.calls: list[dict[str, Any]] = []

    async def generate_with_tools(self, **kwargs: Any) -> LLMResponse:
        self.calls.append(kwargs)
        return self._responses.pop(0) if self._responses else LLMResponse(content="Baik, Kak.")


def _run(
    llm: _LLM,
    settings: ResponseSettings,
    *,
    message: str,
    intent: str = "transaction",
    actor: AgentTrustedActor = CUSTOMER,
    history: Sequence[RagChatHistoryItem] = (),
    workflow: ActiveWorkflowState | None = None,
    fixtures: Sequence[Mapping[str, Any]] = (),
) -> AgentChatData:
    harness = SharedAgentHarness(
        intent_classifier=_Classifier(intent),
        router=DeterministicRoleAwareRouter(),
        tool_executor=FixtureToolExecutor(fixtures),
        llm_client=llm,
        now_fn=lambda: NOW,
        response_settings=settings,
    )
    return asyncio.run(
        harness.run(
            message=message,
            conversation_id="conv",
            actor=actor,
            request_id="req",
            history=history,
            active_workflow=workflow,
        )
    )


def _state_json(llm: _LLM) -> dict[str, Any]:
    system = llm.calls[0]["messages"][0]["content"]
    state: dict[str, Any] = json.loads(system.rsplit("\n", 1)[1])
    return state


# --- Conversation facts ------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        ("yang tadi 150", 150),
        ("klo yg itu ambil 150 box jadinya brp", 150),
        ("Kalau jadi 175, DP-nya berapa?", 175),
        ("mau pesan 1.000 porsi", 1000),
        ("100 box ayam dan 50 box geprek", None),
        ("yang tadi 150rb ya?", None),
        ("yang tadi 150 ribu ya?", None),
        ("kalau jadi 10% DP-nya?", None),
        ("ORD-202612-0288 jadiin 100 porsi ya", None),
        ("berapa harganya?", None),
    ],
)
def test_portions_are_read_only_when_unambiguous(message: str, expected: int | None) -> None:
    facts = extract_conversation_facts(message=message, history=[], today=TODAY)
    assert facts.portions == expected


def test_newest_mention_wins_and_assistant_text_is_ignored() -> None:
    history = _turns(
        ("user", "hitung 80 box untuk 20 Desember"),
        ("assistant", "Untuk 999 porsi pada 25 Desember totalnya sekian."),
        ("user", "eh 120 box deh"),
    )
    facts = extract_conversation_facts(message="DP-nya berapa?", history=history, today=TODAY)
    assert (facts.portions, facts.event_date) == (120, "2026-12-20")


def test_requested_change_to_an_order_is_not_carried_as_fact() -> None:
    history = _turns(
        ("user", "estimasi 50 box"),
        ("user", "ord-202612-0288 jadiin 100 porsi ya"),
        ("assistant", "Perubahan diajukan ke admin."),
    )
    facts = extract_conversation_facts(
        message="jd udh diganti 100 kan ya?", history=history, today=TODAY
    )
    assert facts.portions is None
    assert facts.mentioned_order_number == "ORD-202612-0288"


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        ("acara 5 Januari", "2027-01-05"),
        ("acara 31 Februari", None),
        ("tanggal 20 Des atau 21 Des", None),
        ("yang 3 Desember 2025", None),
        ("besok bisa?", None),
    ],
)
def test_event_date_is_explicit_and_not_past(message: str, expected: str | None) -> None:
    facts = extract_conversation_facts(message=message, history=[], today=TODAY)
    assert facts.event_date == expected


def test_older_turns_are_summarized_within_bounds() -> None:
    history = _turns(*[("user", f"pesan {index} " + "x" * 300) for index in range(20)])
    lines = summarize_older_turns(history, recent_turns=8).splitlines()
    assert len(lines) == 6
    assert lines[-1].startswith("user: pesan 11 ")
    assert all(len(line) < 175 for line in lines)
    assert summarize_older_turns(history[:8], recent_turns=8) == ""


# --- Settings and rollback ---------------------------------------------------------------------


def test_defaults_and_invalid_values_use_the_legacy_setup(
    caplog: pytest.LogCaptureFixture,
) -> None:
    legacy = ResponseSettings()
    assert (legacy.prompt_version, legacy.generation_mode) == ("1.0.0", "legacy_v1")
    assert resolve_response_settings("", "") == legacy
    with caplog.at_level("WARNING"):
        assert resolve_response_settings("9.9.9", "auto") == legacy
        assert resolve_response_settings("2.0.0", "ngawur") == legacy
    assert caplog.text.count("Invalid AI V2 response settings") == 2


def test_configuration_reaches_the_harness() -> None:
    llm = _LLM()
    service = build_default_agent_service(
        AppSettings(ai_v2_prompt_version="2.0.0", ai_v2_generation_profile="auto"),
        llm_client=llm,
    )
    assert service._harness._response_settings == ResponseSettings(
        "2.0.0", "auto", reasoning_headroom_tokens=1024
    )


def test_reasoning_headroom_is_read_from_the_environment() -> None:
    assert load_settings(env={}).ai_v2_reasoning_headroom_tokens == 1024
    assert (
        load_settings(env={"AI_V2_REASONING_HEADROOM_TOKENS": "0"}).ai_v2_reasoning_headroom_tokens
        == 0
    )
    for invalid in ("-1", "4097", "banyak"):
        settings = load_settings(env={"AI_V2_REASONING_HEADROOM_TOKENS": invalid})
        assert settings.ai_v2_reasoning_headroom_tokens == 1024, invalid


def test_reasoning_headroom_must_stay_within_bounds() -> None:
    for invalid in (-1, 4097):
        with pytest.raises(ValueError, match="Reasoning headroom"):
            ResponseSettings("2.0.0", "auto", reasoning_headroom_tokens=invalid)


def test_legacy_setup_sends_the_old_prompt_and_no_generation_params() -> None:
    llm = _LLM()
    _run(llm, ResponseSettings(), message="berapa harga 100 box?")
    call = llm.calls[0]
    assert "generation_params" not in call
    assert "ATURAN KEAMANAN & INTEGRITAS" in call["messages"][0]["content"]
    assert call["messages"][-1]["content"] == "berapa harga 100 box?"


def test_variants_add_one_layer_at_a_time_without_changing_tools() -> None:
    systems: dict[str, str] = {}
    tools: dict[str, Any] = {}
    for name, settings in EXPERIMENT_VARIANTS.items():
        llm = _LLM()
        _run(llm, settings, message="hitung estimasi harga 100 box ayam bakar")
        systems[name] = llm.calls[0]["messages"][0]["content"]
        tools[name] = llm.calls[0]["tools"]
    assert all(value == tools["current"] for value in tools.values())
    assert "PROSEDUR SKILL AKTIF" in systems["current"]
    assert "PROSEDUR SKILL AKTIF" not in systems["E1"]
    assert "PERSONA:" in systems["E2"] and "CONTOH GAYA JAWABAN" not in systems["E2"]
    assert "CONTOH GAYA JAWABAN" in systems["E3"] and "SKILL AKTIF:" not in systems["E3"]
    assert "SKILL AKTIF:" in systems["E4"] and '"portions"' not in systems["E4"]
    assert '"portions": 100' in systems["E5"]


def test_profile_is_tool_safe_first_then_switches_to_the_reply_profile() -> None:
    for actor, message, intent, temperature in (
        (CUSTOMER, "hitung estimasi 100 box", "transaction", 0.5),
        (ADMIN, "jadwal produksi hari ini", "business_operations", 0.3),
    ):
        llm = _LLM(
            LLMResponse(
                tool_calls=[ToolCallRequest(call_id="c1", name="get_menu_catalog", arguments={})]
            )
        )
        _run(llm, EXPERIMENT_VARIANTS["E5"], message=message, intent=intent, actor=actor)
        assert [call["generation_params"]["temperature"] for call in llm.calls] == [
            0.1,
            temperature,
        ]


def test_reasoning_headroom_is_added_to_every_profile_limit() -> None:
    # A reasoning model spends part of max_tokens before it writes anything. Without headroom
    # the 512-token external reply came back empty and the customer got a fallback.
    settings = ResponseSettings("2.0.0", "auto", reasoning_headroom_tokens=1024)
    for actor, message, intent, limits in (
        (CUSTOMER, "hitung estimasi 100 box", "transaction", [1024 + 1024, 512 + 1024]),
        (ADMIN, "jadwal produksi hari ini", "business_operations", [1024 + 1024, 1024 + 1024]),
    ):
        llm = _LLM(
            LLMResponse(
                tool_calls=[ToolCallRequest(call_id="c1", name="get_menu_catalog", arguments={})]
            )
        )
        _run(llm, settings, message=message, intent=intent, actor=actor)
        assert [call["generation_params"]["max_tokens"] for call in llm.calls] == limits


def test_reasoning_headroom_leaves_the_legacy_profile_untouched() -> None:
    llm = _LLM()
    _run(llm, ResponseSettings(reasoning_headroom_tokens=1024), message="berapa harga 100 box?")
    assert "generation_params" not in llm.calls[0]


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        (
            "Bisa, Kak, 75 box masih di atas minimal 20 box.\n\nPilihan paketnya:\n\n"
            "| Paket | Harga |\n|---|---|\n| Nasi Boks 16K | Rp16.",
            "Bisa, Kak, 75 box masih di atas minimal 20 box.\n\nPilihan paketnya:",
        ),
        (
            "Bisa, Kak. Totalnya Rp1.200.000. Tapi soal hari Sabtu perlu saya sampaikan satu hal",
            "Bisa, Kak. Totalnya Rp1.200.000.",
        ),
        ("Tanpa titik sama sekali", "Tanpa titik sama sekali"),
    ],
)
def test_truncated_reply_is_cut_back_to_complete_text(text: str, expected: str) -> None:
    assert trim_truncated_reply(text) == expected


def test_harness_trims_only_replies_that_hit_the_token_limit() -> None:
    cut = "Bisa, Kak. Paket 16K cocok untuk acara ini. Untuk harga per box"
    llm = _LLM(LLMResponse(content=cut, truncated=True))
    data = _run(llm, EXPERIMENT_VARIANTS["E5"], message="mau pesan 75 box", intent="transaction")
    assert data.reply == "Bisa, Kak. Paket 16K cocok untuk acara ini."
    full = "Bisa, Kak. Untuk harga per box"
    data = _run(
        _LLM(LLMResponse(content=full)), EXPERIMENT_VARIANTS["E5"], message="mau pesan 75 box"
    )
    assert data.reply == full


def test_every_skill_body_fits_the_layered_prompt() -> None:
    # compose_prompt rejects skill text holding a data delimiter, which would fail a live turn.
    for manifest in SkillRegistry().all_manifests():
        body = SkillRegistry().load_body(manifest.name).body
        assert not any(f"<{tag}" in body for tag in ("USER_MESSAGE", "UNTRUSTED_DATA")), (
            manifest.name
        )


def test_invisible_only_message_does_not_crash_the_layered_prompt() -> None:
    llm = _LLM()
    _run(llm, EXPERIMENT_VARIANTS["E5"], message="​")
    assert "(pesan tanpa teks)" in llm.calls[0]["messages"][-1]["content"]


# --- E14 and E15 -------------------------------------------------------------------------------


def test_e14_follow_up_keeps_menu_and_updates_portions() -> None:
    estimate = {
        "tool": "calculate_order_estimate",
        "arguments": {"items": [{"menu_name": "Nasi Ayam Bakar Madu", "quantity": 150}]},
        "result": {
            "status": "ok",
            "source": "postgresql:order_estimate",
            "data": {
                "items": [
                    {
                        "menuId": "M1",
                        "menuName": "Nasi Ayam Bakar Madu",
                        "category": "nasi_box",
                        "unitPrice": 12121,
                        "portions": 150,
                    }
                ],
                "totalAmount": 1818150,
            },
        },
    }
    llm = _LLM(
        LLMResponse(
            tool_calls=[
                ToolCallRequest(
                    call_id="c1",
                    name="calculate_order_estimate",
                    arguments=estimate["arguments"],  # type: ignore[arg-type]
                )
            ]
        ),
        LLMResponse(content="Untuk 150 box, estimasinya Rp1.818.150."),
    )
    result = _run(
        llm,
        EXPERIMENT_VARIANTS["E5"],
        message="yang tadi 150",
        history=_turns(
            ("user", "nasi ayam bakar madu 100 box berapa?"),
            ("assistant", "Nasi Ayam Bakar Madu 100 box Rp1.212.100."),
        ),
        fixtures=[estimate],
    )
    assert result.route == "transaction_agent"
    assert result.tools_called == ["calculate_order_estimate"]
    assert "Rp1.818.150" in result.reply
    assert _state_json(llm)["portions"] == 150
    assert any("Bakar Madu" in item["content"] for item in llm.calls[0]["messages"][1:-1])


def test_e15_topic_switch_leaves_the_old_workflow_behind() -> None:
    workflow = ActiveWorkflowState(
        workflow_type="complaint_escalation",
        agent_id="complaint_agent",
        step="awaiting_confirmation",
        pending_confirmation=True,
        verified_entities={
            "summary": "tahu bacem terlalu manis",
            "expires_at": "2026-12-15T02:10:00+00:00",
        },
    )
    llm = _LLM(LLMResponse(content="Ada beberapa paket, Kak."))
    result = _run(
        llm,
        EXPERIMENT_VARIANTS["E5"],
        message="Oh iya, menu paket apa saja yang tersedia?",
        intent="product_inquiry",
        workflow=workflow,
    )
    assert result.route == "knowledge_agent"
    assert "create_complaint_ticket" not in result.tools_called
    state = _state_json(llm)
    assert state["active_intent"] == "product_inquiry"
    assert state["pending_confirmation"] is False
    assert "tahu bacem" not in json.dumps(llm.calls[0]["messages"])


# --- LLM client --------------------------------------------------------------------------------


def _client_call(
    monkeypatch: pytest.MonkeyPatch, choice: dict[str, Any], params: dict[str, float | int] | None
) -> tuple[dict[str, Any], LLMResponse]:
    sent: dict[str, Any] = {}

    async def fake_request(**kwargs: Any) -> tuple[int, Any]:
        sent.update(kwargs["json_body"])
        return 200, {"choices": [choice]}

    monkeypatch.setattr(adapters, "_http_request_json", fake_request)
    client = OpenAICompatibleLLMClient(api_key="k", base_url="http://llm.test/v1", model="m")
    response = asyncio.run(
        client.generate_with_tools(
            messages=[], tools=[], timeout_seconds=1.0, generation_params=params
        )
    )
    return sent, response


def test_client_sends_profile_parameters(monkeypatch: pytest.MonkeyPatch) -> None:
    choice = {"message": {"content": "Halo"}, "finish_reason": "stop"}
    sent, response = _client_call(monkeypatch, choice, None)
    assert sent == {"model": "m", "messages": [], "temperature": 0.1}
    assert response.truncated is False
    params: dict[str, float | int] = {"temperature": 0.5, "top_p": 0.9, "max_tokens": 512}
    sent, _ = _client_call(monkeypatch, choice, params)
    assert {key: sent[key] for key in params} == params


def test_client_reports_truncation(monkeypatch: pytest.MonkeyPatch) -> None:
    params: dict[str, float | int] = {"max_tokens": 256}
    partial = {"message": {"content": "Sebagian"}, "finish_reason": "length"}
    assert _client_call(monkeypatch, partial, params)[1].truncated is True
    empty = {"message": {"content": ""}, "finish_reason": "length"}
    with pytest.raises(RagUpstreamError, match="output token limit"):
        _client_call(monkeypatch, empty, params)


_MENU_FIXTURE: Mapping[str, Any] = {
    "tool": "get_menu_catalog",
    "arguments": {},
    "result": {
        "status": "ok",
        "source": "postgresql:menus",
        "timestamp": "2026-12-15T02:00:00Z",
        "data": [
            {
                "id": "MENU-UJI-16K",
                "name": "Paket Nasi Boks 16K",
                "category": "nasi_box",
                "price": 16000,
                "description": None,
                "isActive": True,
                "recipeConfirmedByPic": False,
                "isSynthetic": True,
            }
        ],
    },
}


def _tool_call(call_id: str) -> LLMResponse:
    return LLMResponse(
        tool_calls=[ToolCallRequest(call_id=call_id, name="get_menu_catalog", arguments={})]
    )


def test_empty_answer_after_the_last_tool_round_is_asked_for_once_more() -> None:
    # Production 20 Dec: after three tool rounds the model asked for a fourth tool with no
    # text, and the customer got the not-found reply.
    llm = _LLM(
        _tool_call("c1"),
        _tool_call("c2"),
        _tool_call("c3"),
        _tool_call("c4"),
        LLMResponse(content="Untuk 75 box paket 16K totalnya Rp1.200.000, Kak."),
    )
    data = _run(
        llm,
        EXPERIMENT_VARIANTS["E5"],
        message="hitung estimasi 75 box paket 16K",
        fixtures=[_MENU_FIXTURE],
    )
    assert data.reply == "Untuk 75 box paket 16K totalnya Rp1.200.000, Kak."
    retry = llm.calls[-1]
    assert retry["tools"] == []
    assert retry["messages"][-1]["role"] == "system"
    assert "Jangan memanggil alat lagi" in retry["messages"][-1]["content"]


def test_failed_retry_keeps_the_not_found_reply() -> None:
    llm = _LLM(
        _tool_call("c1"),
        _tool_call("c2"),
        _tool_call("c3"),
        _tool_call("c4"),
        _tool_call("c5"),
    )
    data = _run(
        llm,
        EXPERIMENT_VARIANTS["E5"],
        message="hitung estimasi 75 box paket 16K",
        fixtures=[_MENU_FIXTURE],
    )
    assert data.reply == NOT_FOUND_REPLY
    assert len(llm.calls) == 5


def test_empty_answer_without_tool_results_is_not_retried() -> None:
    llm = _LLM(LLMResponse(content=""))
    _run(llm, EXPERIMENT_VARIANTS["E5"], message="hitung estimasi 75 box paket 16K")
    assert len(llm.calls) == 1
