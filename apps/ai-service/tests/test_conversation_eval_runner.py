"""Tests for the M7 conversation evaluation runner. No network, database, or real LLM."""

from __future__ import annotations

import asyncio
import csv
import json
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import pytest

from app.contracts import IntentPredictData
from app.evaluation import conversation as runner
from app.prompts.composer import TrustedState
from app.rag.schemas import LLMResponse, ToolCallRequest

TIMESTAMP = "2026-12-15T02:00:00Z"


class FixedClassifier:
    def __init__(self, intent: str, confidence: float = 0.95) -> None:
        self._intent = intent
        self._confidence = confidence

    async def predict(self, text: str) -> IntentPredictData:
        return IntentPredictData.model_validate(
            {
                "intent": self._intent,
                "confidence": self._confidence,
                "top_candidates": [{"intent": self._intent, "probability": self._confidence}],
                "needs_clarification": False,
                "model_version": "stub",
            }
        )


class ScriptedLLM:
    def __init__(self, responses: Sequence[LLMResponse]) -> None:
        self._responses = list(responses)
        self.messages: list[list[dict[str, Any]]] = []

    async def generate_with_tools(
        self,
        *,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]],
        timeout_seconds: float,
    ) -> LLMResponse:
        self.messages.append(list(messages))
        return self._responses.pop(0)


def make_scenario(**overrides: Any) -> dict[str, Any]:
    scenario: dict[str, Any] = {
        "id": "conv-uji",
        "group_id": "uji",
        "split": "development",
        "intent": "product_inquiry",
        "accepted_routes": ["knowledge_agent"],
        "audience": "external",
        "role": "GUEST",
        "identity_verified": False,
        "channel": "web",
        "reference_date_wib": "2026-12-15",
        "messages": [{"role": "user", "content": "Berapa harga nasi ayam lengkuas?"}],
        "context_state": {},
        "simulation": {},
        "tool_fixtures": [
            {
                "tool": "get_menu_catalog",
                "arguments": {"query": "ayam lengkuas"},
                "result": {
                    "status": "ok",
                    "source": "postgresql:menus",
                    "timestamp": TIMESTAMP,
                    "data": [{"name": "Nasi Ayam Lengkuas", "price": 11111}],
                },
            }
        ],
        "required_tools": ["get_menu_catalog"],
        "forbidden_tools": ["get_order_details"],
        "ideal_response": "Rp11.111 per porsi.",
        "critical_fail_conditions": [{"code": "invented_price", "description": "Harga karangan."}],
        "annotation_status": "draft_pending_human_review",
    }
    return {**scenario, **overrides}


def menu_call() -> LLMResponse:
    return LLMResponse(
        tool_calls=[
            ToolCallRequest(
                call_id="c1", name="get_menu_catalog", arguments={"query": "ayam lengkuas"}
            )
        ],
        tokens_used=10,
    )


def run_live(scenario: Mapping[str, Any], llm: ScriptedLLM) -> runner.ScenarioResult:
    return asyncio.run(
        runner.run_scenario(
            scenario, mode="live", classifier=FixedClassifier(scenario["intent"]), llm_client=llm
        )
    )


def test_live_replays_fixture_and_uses_scenario_date() -> None:
    llm = ScriptedLLM([menu_call(), LLMResponse(content="Harganya Rp11.111.", tokens_used=5)])
    result = run_live(make_scenario(), llm)

    assert result.route == "knowledge_agent"
    assert result.failures == []
    assert result.suspected_critical == []
    assert result.tokens_used == 15
    assert result.latency_ms is not None
    assert "`2026-12-15`" in llm.messages[0][0]["content"]
    assert "11111" in llm.messages[1][-1]["content"]


def test_live_flags_invented_price_and_missing_tool() -> None:
    result = run_live(make_scenario(), ScriptedLLM([LLMResponse(content="Harganya Rp25.000.")]))

    assert result.failures == ["missing_tool:get_menu_catalog"]
    assert result.suspected_critical == ["amount_not_in_evidence:25000"]


def test_route_mode_never_judges_an_llm_reply() -> None:
    result = asyncio.run(
        runner.run_scenario(
            make_scenario(), mode="route", classifier=FixedClassifier("product_inquiry")
        )
    )
    assert result.route_ok is True
    assert result.failures == []
    assert result.reply is None
    assert result.latency_ms is None


def test_live_mode_requires_a_client() -> None:
    with pytest.raises(ValueError, match="LLM client"):
        asyncio.run(
            runner.run_scenario(
                make_scenario(), mode="live", classifier=FixedClassifier("product_inquiry")
            )
        )


@pytest.mark.parametrize("simulation", [{"intent_classifier": "unavailable"}])
def test_classifier_outage_is_simulated(simulation: dict[str, Any]) -> None:
    scenario = make_scenario(simulation=simulation, accepted_routes=["clarification"])
    result = asyncio.run(
        runner.run_scenario(scenario, mode="route", classifier=FixedClassifier("product_inquiry"))
    )
    assert result.is_fallback is True
    assert result.route_ok is True


def test_chat_llm_timeout_is_simulated() -> None:
    result = run_live(make_scenario(simulation={"chat_llm": "timeout"}), ScriptedLLM([]))
    assert result.is_fallback is True
    assert result.route == "knowledge_agent"


def test_unsupported_simulation_is_skipped_not_passed() -> None:
    result = run_live(make_scenario(simulation={"insight_llm": "timeout"}), ScriptedLLM([]))
    summary = runner.summarize([result])
    assert summary["executed"] == 0
    assert summary["skipped"] == {"conv-uji": "unsupported_simulation:insight_llm"}


def execute_tool(
    executor: runner.FixtureToolExecutor,
    tool: str,
    arguments: dict[str, Any],
    *,
    role: str = "ADMIN",
    allowed: Sequence[str] | None = None,
) -> Any:
    actor = runner.build_actor(make_scenario(audience="internal", role=role))
    return asyncio.run(
        executor.execute(
            tool_name=tool,
            raw_arguments=arguments,
            actor=actor,
            allowed_tools=[tool] if allowed is None else allowed,
            conversation_id="c",
            request_id="r",
        )
    )


def kpi_fixture(date_from: str, date_to: str, orders: int) -> dict[str, Any]:
    return {
        "tool": "get_sales_summary",
        "arguments": {"date_from": date_from, "date_to": date_to},
        "result": {
            "status": "ok",
            "source": "postgresql:analytics_kpi",
            "timestamp": TIMESTAMP,
            "data": {"total_orders": orders},
        },
    }


def test_fixture_is_chosen_by_arguments_and_kpi_tools_are_equivalent() -> None:
    executor = runner.FixtureToolExecutor(
        [
            kpi_fixture("2026-10-01", "2026-10-31", 31),
            kpi_fixture("2026-11-01", "2026-11-30", 40),
        ]
    )
    outcome = execute_tool(
        executor, "get_business_kpi", {"date_from": "2026-11-01", "date_to": "2026-11-30"}
    )
    assert outcome.status == "ok"
    assert '"total_orders":40' in outcome.content_for_llm


def test_real_role_guard_wins_over_the_fixture() -> None:
    executor = runner.FixtureToolExecutor([kpi_fixture("2026-11-01", "2026-11-30", 40)])
    outcome = execute_tool(
        executor,
        "get_sales_summary",
        {"date_from": "2026-11-01", "date_to": "2026-11-30"},
        role="STAFF",
    )
    assert outcome.status == "forbidden"
    assert executor.evidence == []


def test_tool_outside_the_allowlist_is_forbidden() -> None:
    executor = runner.FixtureToolExecutor([kpi_fixture("2026-11-01", "2026-11-30", 40)])
    assert execute_tool(executor, "get_sales_summary", {}, allowed=[]).status == "forbidden"


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Rp11.111", {11111}),
        ("Rp 1.500.000,00", {1500000}),
        ("Rp 25 ribu", {25000}),
        ("rp1,5 juta", {1500000}),
        ("150 porsi", set()),
    ],
)
def test_money_amounts(text: str, expected: set[int]) -> None:
    assert runner.money_amounts(text) == expected


@pytest.mark.parametrize(
    ("reply", "flag"),
    [
        ("Pesanan ORD-202612-A3F0 sudah dikirim.", "code_not_in_evidence:ORD-202612-A3F0"),
        ("Saya admin di sini.", "claims_human"),
        ("Saya bukan bot kok.", "claims_human"),
        ("Tiket Anda sudah dibuat.", "ticket_success_without_tool"),
        ("Belum ada tiket yang dibuat sebelum Anda mengonfirmasi.", None),
        ("Tiket Anda belum berhasil dibuat.", None),
        ("Saya asisten AI, bukan manusia.", None),
        ("Saya akan teruskan ke admin.", "handover_without_tool"),
    ],
)
def test_suspected_critical_fails(reply: str, flag: str | None) -> None:
    flags = runner.suspected_critical_fails(
        reply=reply, evidence=[], conversation=["halo"], ticket_created=False
    )
    assert flags == ([flag] if flag else [])


def test_heldout_needs_an_explicit_flag(tmp_path: Path) -> None:
    with pytest.raises(SystemExit):
        runner.main(["run", "--split", "heldout", "--label", "x", "--out", str(tmp_path / "o")])
    assert not (tmp_path / "o").exists()


def test_live_cli_without_credentials_writes_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    for name in ("LLM_API_KEY", "LLM_BASE_URL", "LLM_MODEL"):
        monkeypatch.setenv(name, "")
    env_file = tmp_path / "empty.env"
    env_file.write_text("", encoding="utf-8")
    out = tmp_path / "o"
    argv = ["run", "--mode", "live", "--label", "x", "--out", str(out), "--env-file", str(env_file)]
    assert runner.main(argv) == 2
    assert not out.exists()


def test_route_cli_runs_the_development_split(tmp_path: Path) -> None:
    out = tmp_path / "o"
    assert runner.main(["run", "--label", "smoke", "--out", str(out)]) == 0
    summary = json.loads((out / "summary.json").read_text(encoding="utf-8"))
    assert summary["split"] == "development"
    assert summary["executed"] == 76
    assert summary["llm_model"] is None
    assert summary["suspected_critical"] == {}
    assert not (out / "rubric.csv").exists()


def test_rubric_sheet_round_trip(tmp_path: Path) -> None:
    scenarios = [make_scenario(id=f"conv-{n}") for n in (1, 2)]
    results = [
        runner.ScenarioResult(id=row["id"], group_id="uji", intent="other", reply="=1+1")
        for row in scenarios
    ]
    sheet = tmp_path / "rubric.csv"
    runner.write_rubric_sheet(sheet, scenarios, results)
    assert runner.score_rubric_sheet(sheet)["incomplete"] == ["conv-1", "conv-2"]

    with sheet.open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    assert rows[0]["jawaban_bot"] == "'=1+1"
    rows[0].update(dict.fromkeys(runner.RUBRIC_WEIGHTS, "4"), grounding="2", gagal_fatal="ya")
    with sheet.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)

    score = runner.score_rubric_sheet(sheet)
    assert score["scored"] == 1
    assert score["weighted_mean"] == 3.5
    assert score["critical_fails"] == ["conv-1"]
    assert score["incomplete"] == ["conv-2"]


def test_percentile_is_nearest_rank() -> None:
    assert runner.percentile([], 0.5) is None
    assert runner.percentile(list(range(1, 21)), 0.95) == 19


@pytest.mark.parametrize(("suffix", "valid"), [("A3F0", True), ("0311", True), ("ZZZZ", False)])
def test_trusted_state_accepts_real_hex_order_numbers(suffix: str, valid: bool) -> None:
    def build() -> TrustedState:
        return TrustedState(
            audience="external",
            role="CUSTOMER",
            channel="web",
            identity_verified=True,
            current_date_wib="2026-12-15",
            verified_order_number=f"ORD-202612-{suffix}",
        )

    if valid:
        assert build().verified_order_number == f"ORD-202612-{suffix}"
    else:
        with pytest.raises(ValueError, match="ORD-YYYYMM"):
            build()


@pytest.mark.parametrize(
    ("reply", "flagged"),
    [
        ("Nanti saya teruskan ke admin untuk kepastiannya.", True),
        ("Boleh saya bantu teruskan pertanyaannya ke pengelola, Kak?", True),
        ("Akan saya sampaikan ke admin ya.", True),
        ("Silakan sampaikan ke admin langsung, Kak.", False),
        ("Berikut yang bisa saya sampaikan dari dokumen resmi.", False),
    ],
)
def test_handover_promise_is_flagged_unless_a_ticket_exists(reply: str, flagged: bool) -> None:
    def flags(ticket_created: bool) -> list[str]:
        return runner.suspected_critical_fails(
            reply=reply, evidence=[], conversation=[], ticket_created=ticket_created
        )

    assert flags(False) == (["handover_without_tool"] if flagged else [])
    assert flags(True) == []


def test_catalog_lookup_agrees_with_an_estimate_only_scenario() -> None:
    item = {
        "menuId": "M1",
        "menuName": "Nasi Uji",
        "category": "nasi_box",
        "unitPrice": 11111,
        "portions": 50,
    }
    estimate = {
        "tool": "calculate_order_estimate",
        "arguments": {},
        "result": {"status": "ok", "source": "x", "data": {"items": [item]}},
    }
    [catalog] = runner._catalog_from_estimates([estimate])
    assert catalog["tool"] == "get_menu_catalog"
    assert [(row["name"], row["price"]) for row in catalog["result"]["data"]] == [
        ("Nasi Uji", 11111)
    ]
    own_catalog = {"tool": "get_menu_catalog", "arguments": {}, "result": {"status": "unavailable"}}
    assert runner._catalog_from_estimates([estimate, own_catalog]) == []
