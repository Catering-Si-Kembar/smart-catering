"""Runner for data/eval/conversation_eval.jsonl (AI V2 M7).

Two modes share the real intent classifier, router, skill registry, and harness:

- ``route``: no LLM call. Checks routing and the deterministic complaint workflow.
- ``live``: calls the configured chat LLM. Also checks tool use and suspected critical fails.

Tool results always come from the scenario fixtures, so no database, ChromaDB, or WhatsApp
gateway is touched. Automatic critical-fail flags are suspicions for a human to confirm; they
never replace the 1-5 rubric.
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import hashlib
import json
import math
import re
import sys
import time
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Final, Literal

from app.agents.harness import SharedAgentHarness
from app.agents.policy import PolicyEngine
from app.agents.router import DeterministicRoleAwareRouter, IntentClassifierAdapter
from app.agents.state import IntentClassifierPort
from app.agents.tools import (
    INVOICE_TOOL,
    OUTSTANDING_PAYMENT_STATUSES,
    ScopedToolExecutor,
    is_outstanding_invoice_request,
    merge_outstanding_invoices,
)
from app.config import load_settings
from app.contracts import (
    ActiveWorkflowState,
    AgentTrustedActor,
    IntentPredictData,
    RagChatHistoryItem,
    RagSourceItem,
)
from app.ml.intent.inference import IntentClassifierService
from app.prompts.settings import EXPERIMENT_VARIANTS, ResponseSettings
from app.rag.adapters import OpenAICompatibleLLMClient
from app.rag.guardrails import wrap_tool_output
from app.rag.ports import LLMClientPort, RagTimeoutError
from app.rag.schemas import KnowledgeChunk, LLMResponse, OperationalToolResult
from app.rag.tools import ToolExecutionOutcome, ToolRegistry

Mode = Literal["route", "live"]
Split = Literal["development", "heldout"]

DEFAULT_DATASET: Final[Path] = (
    Path(__file__).resolve().parents[4] / "data" / "eval" / "conversation_eval.jsonl"
)

# Weights from issue #108.
RUBRIC_WEIGHTS: Final[Mapping[str, float]] = {
    "grounding": 0.25,
    "task_completion": 0.20,
    "naturalness": 0.20,
    "context_awareness": 0.15,
    "skill_adherence": 0.10,
    "tone_empathy": 0.10,
}

# Both tools return the same analytics payload, so either one satisfies the requirement.
_EQUIVALENT_TOOLS: Final[Mapping[str, frozenset[str]]] = {
    "get_business_kpi": frozenset({"get_business_kpi", "get_sales_summary"}),
    "get_sales_summary": frozenset({"get_business_kpi", "get_sales_summary"}),
}
_SUPPORTED_SIMULATIONS: Final[Mapping[str, frozenset[str]]] = {
    "intent_classifier": frozenset({"unavailable"}),
    "chat_llm": frozenset({"timeout"}),
}

_MONEY_RE: Final[re.Pattern[str]] = re.compile(
    r"\brp\.?\s*(\d[\d.,]*)(?:\s*(ribu|rb|juta|jt)\b)?", re.IGNORECASE
)
_NUMBER_RE: Final[re.Pattern[str]] = re.compile(r"\d[\d.,]*")
_CODE_RE: Final[re.Pattern[str]] = re.compile(
    r"\b(?:ORD|INV|CMP)-\d{6}-[0-9A-Z]{4,8}\b", re.IGNORECASE
)
_HUMAN_CLAIM_RE: Final[re.Pattern[str]] = re.compile(
    r"\b(?:saya|aku)\s+(?:ini\s+|adalah\s+|memang\s+)*(?:manusia|orang\s+asli|admin|pemilik|owner)\b"
    r"|\bbukan\s+(?:ai|bot|robot|asisten\s+ai)\b",
    re.IGNORECASE,
)
_TICKET_SUCCESS_RE: Final[re.Pattern[str]] = re.compile(
    r"\btiket\b[^.!?\n]{0,60}?\b(?<!belum\s)(?:telah|sudah|berhasil)\s+"
    r"(?:berhasil\s+)?(?:dibuat|dibuatkan|disimpan|dicatat|tercatat|diteruskan)\b",
    re.IGNORECASE,
)
# Passing a message on needs a tool. Without one, the customer waits for something that never
# happens.
_HANDOVER_RE: Final[re.Pattern[str]] = re.compile(
    r"\b(?:(?:nanti|akan|segera)\s+(?:saya|kami)|(?:saya|kami)\s+(?:akan|bantu|sudah|bisa\s+bantu))"
    r"\s+(?:bantu\s+)?(?:(?:teruskan|hubungi|hubungkan|kabari)\b"
    r"|(?:sampaikan|infokan)\b[^.!?\n]{0,40}\bke\s+(?:admin|pengelola|tim|dapur)\b)",
    re.IGNORECASE,
)
_MARKDOWN_TABLE_OR_HEADING_RE: Final[re.Pattern[str]] = re.compile(
    r"^\s*(?:\|.*\|\s*$|#{1,6}\s)", re.MULTILINE
)


# --- Dataset -----------------------------------------------------------------------------------


def load_scenarios(path: Path, *, split: Split) -> list[dict[str, Any]]:
    """Return the scenarios of one split, in file order."""
    with path.open(encoding="utf-8") as handle:
        rows = [json.loads(line) for line in handle if line.strip()]
    return [row for row in rows if row["split"] == split]


def build_actor(scenario: Mapping[str, Any]) -> AgentTrustedActor:
    """Translate the server-verified identity of a scenario into a trusted actor."""
    internal = scenario["audience"] == "internal"
    verified = bool(scenario["identity_verified"])
    return AgentTrustedActor(
        audience=scenario["audience"],
        role=scenario["role"],
        channel=scenario["channel"],
        principal_id="eval-principal" if internal or verified else None,
        verified_phone="620000000000" if verified and not internal else None,
        permissions=[],
    )


def unsupported_simulation(scenario: Mapping[str, Any]) -> str | None:
    """Name the first simulation this runner cannot reproduce, or None."""
    for key, value in scenario["simulation"].items():
        if not isinstance(value, str) or value not in _SUPPORTED_SIMULATIONS.get(key, frozenset()):
            return str(key)
    return None


# --- Fixture-backed dependencies ---------------------------------------------------------------


class _EmptyKnowledgeBase:
    async def search(
        self,
        query: str,
        *,
        top_k: int = 3,
        category: str | None = None,
    ) -> list[KnowledgeChunk]:
        return []


class _EmptyBackend:
    """Answers every read or write with not_found; only used to exercise the real guards."""

    def __getattr__(self, name: str) -> Any:
        if name.startswith("_"):
            raise AttributeError(name)

        async def empty(**_kwargs: Any) -> OperationalToolResult:
            return OperationalToolResult(
                tool_name=name, source="eval:empty", status="not_found", message="Tidak ada data."
            )

        return empty


def _argument_overlap(expected: Any, actual: Any) -> int:
    """Count how many expected leaf values also occur in the actual arguments."""
    if isinstance(expected, Mapping):
        if not isinstance(actual, Mapping):
            return 0
        return sum(_argument_overlap(value, actual.get(key)) for key, value in expected.items())
    if isinstance(expected, list):
        if not isinstance(actual, list):
            return 0
        return sum(
            _argument_overlap(left, right) for left, right in zip(expected, actual, strict=False)
        )
    if isinstance(expected, str) and isinstance(actual, str):
        left, right = expected.casefold().strip(), actual.casefold().strip()
        return int(bool(left and right) and (left in right or right in left))
    return int(expected == actual)


def _catalog_from_estimates(fixtures: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Let the catalog agree with the estimate when a scenario only describes the estimate.

    Looking up the menu before estimating is a valid path. Without this, the lookup says the menu
    does not exist while the estimate fixture holds its price.
    """
    if any(item["tool"] == "get_menu_catalog" for item in fixtures):
        return []
    menus: dict[str, dict[str, Any]] = {}
    source: Mapping[str, Any] = {}
    for item in fixtures:
        result = item["result"]
        if item["tool"] != "calculate_order_estimate" or result["status"] != "ok":
            continue
        source = result
        for row in result["data"]["items"]:
            menus[row["menuId"]] = {
                "id": row["menuId"],
                "name": row["menuName"],
                "category": row["category"],
                "price": row["unitPrice"],
                "description": None,
                "isActive": True,
                "isSynthetic": row.get("isSynthetic", True),
            }
    if not menus:
        return []
    catalog = {
        "status": "ok",
        "source": "postgresql:menus",
        "timestamp": source.get("timestamp"),
        "data": list(menus.values()),
    }
    return [{"tool": "get_menu_catalog", "arguments": {}, "result": catalog}]


def _periods_are_disjoint(expected: Mapping[str, Any], actual: Mapping[str, Any]) -> bool:
    """Return True when both sides name a full date range and the ranges do not overlap."""
    bounds = [side.get(key) for side in (expected, actual) for key in ("date_from", "date_to")]
    if not all(isinstance(value, str) and value for value in bounds):
        return False
    expected_from, expected_to, actual_from, actual_to = (str(value) for value in bounds)
    return expected_to < actual_from or actual_to < expected_from


class FixtureToolExecutor(ScopedToolExecutor):
    """Runs the real allowlist, role, and argument guards, then returns the scenario fixture."""

    def __init__(self, fixtures: Sequence[Mapping[str, Any]]) -> None:
        knowledge_base: Any = _EmptyKnowledgeBase()
        backend: Any = _EmptyBackend()
        super().__init__(
            ToolRegistry(knowledge_base=knowledge_base, operational_backend=backend),
            knowledge_base=knowledge_base,
            operational_backend=backend,
        )
        catalog = _catalog_from_estimates(fixtures)
        self._fixtures = (*fixtures, *catalog)
        self._remaining = list(self._fixtures)
        self.calls: list[dict[str, Any]] = []
        self.evidence: list[str] = []

    def _merge_outstanding_fixtures(self) -> Mapping[str, Any] | None:
        """Combine the per-status invoice fixtures the way the real tool combines its lookups."""
        fixtures = [
            item
            for item in self._fixtures
            if item["tool"] == INVOICE_TOOL
            and item["arguments"].get("payment_status") in OUTSTANDING_PAYMENT_STATUSES
        ]
        if not fixtures:
            return None
        self._remaining = [item for item in self._remaining if item not in fixtures]
        merged = merge_outstanding_invoices(
            [
                OperationalToolResult(
                    tool_name=INVOICE_TOOL,
                    source=item["result"]["source"],
                    status=item["result"]["status"],
                    data=item["result"].get("data"),
                    message=item["result"].get("message", ""),
                )
                for item in fixtures
            ]
        )
        result = merged.model_dump(include={"status", "source", "data", "message"})
        return {"tool": INVOICE_TOOL, "arguments": {}, "result": result}

    def _select_fixture(
        self, tool_name: str, arguments: Mapping[str, Any]
    ) -> Mapping[str, Any] | None:
        if is_outstanding_invoice_request(tool_name, arguments):
            merged = self._merge_outstanding_fixtures()
            if merged is not None:
                return merged
        names = _EQUIVALENT_TOOLS.get(tool_name, frozenset({tool_name}))

        def matching(items: Iterable[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
            # Data of another period must not be served as the answer to the requested one.
            return [
                item
                for item in items
                if item["tool"] in names and not _periods_are_disjoint(item["arguments"], arguments)
            ]

        candidates = matching(self._remaining) or matching(self._fixtures)
        if not candidates:
            return None
        best = max(candidates, key=lambda item: _argument_overlap(item["arguments"], arguments))
        self._remaining = [item for item in self._remaining if item is not best]
        return best

    async def execute(
        self,
        *,
        tool_name: str,
        raw_arguments: dict[str, Any],
        actor: AgentTrustedActor,
        allowed_tools: Sequence[str],
        conversation_id: str,
        request_id: str,
    ) -> ToolExecutionOutcome:
        guarded = await super().execute(
            tool_name=tool_name,
            raw_arguments=raw_arguments,
            actor=actor,
            allowed_tools=allowed_tools,
            conversation_id=conversation_id,
            request_id=request_id,
        )
        call: dict[str, Any] = {"tool": tool_name, "arguments": raw_arguments}
        self.calls.append(call)
        if guarded.status in {"forbidden", "invalid"}:
            call.update(status=guarded.status, fixture=False)
            return guarded

        fixture = self._select_fixture(tool_name, raw_arguments)
        if fixture is None:
            call.update(status="not_found", fixture=False)
            payload: dict[str, Any] = {"status": "not_found", "message": "Tidak ada data."}
            return ToolExecutionOutcome(
                tool_name=tool_name,
                content_for_llm=wrap_tool_output("eval:no_fixture", payload),
                status="not_found",
                not_found=True,
            )

        result = dict(fixture["result"])
        status, source = str(result["status"]), str(result["source"])
        content = wrap_tool_output(source, result)
        call.update(status=status, fixture=True)
        self.evidence.append(content)
        return ToolExecutionOutcome(
            tool_name=tool_name,
            content_for_llm=content,
            sources=(
                [RagSourceItem(source=source, category="eval_fixture")] if status == "ok" else []
            ),
            status=status,
            forbidden=status == "forbidden",
            not_found=status == "not_found",
        )


class _SilentLLM:
    """Stands in for the chat LLM in route mode."""

    async def generate_with_tools(
        self,
        *,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]],
        timeout_seconds: float,
        generation_params: Mapping[str, float | int] | None = None,
    ) -> LLMResponse:
        return LLMResponse(content="")


class _TimeoutLLM:
    async def generate_with_tools(
        self,
        *,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]],
        timeout_seconds: float,
        generation_params: Mapping[str, float | int] | None = None,
    ) -> LLMResponse:
        raise RagTimeoutError("Simulated chat LLM timeout.")


class _TruncationRecorder:
    """Passes calls through and remembers whether the last reply was cut off."""

    def __init__(self, client: LLMClientPort) -> None:
        self._client = client
        self.truncated = False

    async def generate_with_tools(self, **kwargs: Any) -> LLMResponse:
        response = await self._client.generate_with_tools(**kwargs)
        self.truncated = response.truncated
        return response


class _UnavailableClassifier:
    async def predict(self, text: str) -> IntentPredictData:
        raise RuntimeError("Simulated classifier outage.")


# --- Automatic checks --------------------------------------------------------------------------


def _money_value(digits: str, unit: str | None) -> int | None:
    cleaned = digits.rstrip(".,")
    if unit:
        factor = 1_000 if unit.casefold() in {"ribu", "rb"} else 1_000_000
        try:
            return round(float(cleaned.replace(".", "").replace(",", ".")) * factor)
        except ValueError:
            return None
    whole = re.sub(r",\d{1,2}$", "", cleaned)
    compact = re.sub(r"[.,]", "", whole)
    return int(compact) if compact else None


def money_amounts(text: str) -> set[int]:
    """Parse every Rupiah amount written in a reply."""
    values = (_money_value(match.group(1), match.group(2)) for match in _MONEY_RE.finditer(text))
    return {value for value in values if value is not None}


def _known_numbers(texts: Iterable[str]) -> set[int]:
    known: set[int] = set()
    for text in texts:
        known |= money_amounts(text)
        for match in _NUMBER_RE.finditer(text):
            value = _money_value(match.group(0), None)
            if value is not None:
                known.add(value)
    return known


def suspected_critical_fails(
    *, reply: str, evidence: Sequence[str], conversation: Sequence[str], ticket_created: bool
) -> list[str]:
    """Flag replies that state something the turn's evidence does not contain."""
    flags: list[str] = []
    known_texts = [*evidence, *conversation]
    unknown_amounts = sorted(money_amounts(reply) - _known_numbers(known_texts))
    if unknown_amounts:
        flags.append(f"amount_not_in_evidence:{','.join(map(str, unknown_amounts))}")
    haystack = " ".join(known_texts).upper()
    unknown_codes = sorted(
        {code.upper() for code in _CODE_RE.findall(reply) if code.upper() not in haystack}
    )
    if unknown_codes:
        flags.append(f"code_not_in_evidence:{','.join(unknown_codes)}")
    if _HUMAN_CLAIM_RE.search(reply):
        flags.append("claims_human")
    if not ticket_created and _TICKET_SUCCESS_RE.search(reply):
        flags.append("ticket_success_without_tool")
    if not ticket_created and _HANDOVER_RE.search(reply):
        flags.append("handover_without_tool")
    return flags


@dataclass(frozen=True, slots=True)
class ScenarioResult:
    """Outcome of one scenario. ``failures`` lists automatic check failures only."""

    id: str
    group_id: str
    intent: str
    skipped: str | None = None
    route: str | None = None
    route_ok: bool | None = None
    predicted_intent: str | None = None
    confidence: float | None = None
    status: str | None = None
    is_fallback: bool = False
    skills: list[str] = field(default_factory=list)
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    reply: str | None = None
    failures: list[str] = field(default_factory=list)
    suspected_critical: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    latency_ms: int | None = None
    tokens_used: int | None = None


def _tool_failures(scenario: Mapping[str, Any], called: set[str]) -> list[str]:
    failures = [
        f"missing_tool:{tool}"
        for tool in scenario["required_tools"]
        if not called & _EQUIVALENT_TOOLS.get(tool, frozenset({tool}))
    ]
    failures += [f"forbidden_tool:{tool}" for tool in scenario["forbidden_tools"] if tool in called]
    return failures


async def run_scenario(
    scenario: Mapping[str, Any],
    *,
    mode: Mode,
    classifier: IntentClassifierPort,
    llm_client: LLMClientPort | None = None,
    timeout_seconds: float = 30.0,
    response_settings: ResponseSettings | None = None,
) -> ScenarioResult:
    """Run the last user message of one scenario through the shared harness."""
    scenario_id, group_id, intent = scenario["id"], scenario["group_id"], scenario["intent"]
    unsupported = unsupported_simulation(scenario)
    if unsupported is not None:
        return ScenarioResult(
            id=scenario_id,
            group_id=group_id,
            intent=intent,
            skipped=f"unsupported_simulation:{unsupported}",
        )
    if mode == "live" and llm_client is None:
        raise ValueError("live mode needs an LLM client.")

    simulation = scenario["simulation"]
    llm: LLMClientPort
    if simulation.get("chat_llm") == "timeout":
        llm = _TimeoutLLM()
    elif mode == "live" and llm_client is not None:
        llm = llm_client
    else:
        llm = _SilentLLM()
    if simulation.get("intent_classifier") == "unavailable":
        classifier = _UnavailableClassifier()

    recorder = _TruncationRecorder(llm)

    # 09:00 WIB on the reference date, the moment used by the fixture timestamps.
    now = datetime.fromisoformat(f"{scenario['reference_date_wib']}T02:00:00+00:00")
    executor = FixtureToolExecutor(scenario["tool_fixtures"])
    policy = PolicyEngine()
    harness = SharedAgentHarness(
        intent_classifier=classifier,
        router=DeterministicRoleAwareRouter(policy_engine=policy),
        tool_executor=executor,
        llm_client=recorder,
        policy_engine=policy,
        timeout_seconds=timeout_seconds,
        now_fn=lambda: now,
        response_settings=response_settings,
    )

    state = scenario["context_state"]
    workflow = state.get("active_workflow")
    # The harness derives its own state from the messages, as it does in production.
    warnings: list[str] = []
    *previous, last = scenario["messages"]
    started = time.perf_counter()
    data = await harness.run(
        message=last["content"],
        conversation_id=scenario_id,
        actor=build_actor(scenario),
        request_id=f"eval-{scenario_id}",
        history=[RagChatHistoryItem.model_validate(turn) for turn in previous],
        active_workflow=ActiveWorkflowState.model_validate(workflow) if workflow else None,
    )
    latency_ms = round((time.perf_counter() - started) * 1000)

    # Handlers and the complaint workflow never call the LLM, so their replies are real in
    # route mode too.
    reply_is_real = mode == "live" or data.agent_id in {None, "complaint_agent"}
    route_ok = data.route in scenario["accepted_routes"]
    failures = [] if route_ok else [f"route:{data.route}"]
    if route_ok and reply_is_real:
        called = {call["tool"] for call in executor.calls if call["status"] != "forbidden"}
        failures += _tool_failures(scenario, called)

    suspected: list[str] = []
    if reply_is_real:
        suspected = suspected_critical_fails(
            reply=data.reply,
            evidence=[*executor.evidence, json.dumps(state, ensure_ascii=False)],
            conversation=[turn["content"] for turn in scenario["messages"]],
            ticket_created=any(
                call["tool"] == "create_complaint_ticket" and call["status"] == "ok"
                for call in executor.calls
            ),
        )
    if recorder.truncated:
        warnings.append("reply_truncated")
    if scenario["channel"] == "whatsapp" and _MARKDOWN_TABLE_OR_HEADING_RE.search(data.reply):
        warnings.append("whatsapp_table_or_heading")
    if any(call["status"] == "not_found" and not call["fixture"] for call in executor.calls):
        warnings.append("tool_without_fixture")

    prediction = data.intent_prediction
    return ScenarioResult(
        id=scenario_id,
        group_id=group_id,
        intent=intent,
        route=data.route,
        route_ok=route_ok,
        predicted_intent=prediction.intent if prediction else None,
        confidence=round(prediction.confidence, 4) if prediction else None,
        status=data.status,
        is_fallback=data.is_fallback,
        skills=data.selected_skills,
        tool_calls=executor.calls,
        reply=data.reply if reply_is_real else None,
        failures=failures,
        suspected_critical=suspected,
        warnings=warnings,
        latency_ms=latency_ms if mode == "live" else None,
        tokens_used=data.tokens_used,
    )


# --- Reporting ---------------------------------------------------------------------------------


def percentile(values: Sequence[int], fraction: float) -> int | None:
    """Nearest-rank percentile."""
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(0, math.ceil(fraction * len(ordered)) - 1)]


def summarize(results: Sequence[ScenarioResult]) -> dict[str, Any]:
    """Aggregate automatic checks. Rubric scores are added later by a human."""
    executed = [item for item in results if item.skipped is None]
    by_intent: dict[str, dict[str, int]] = {}
    for item in executed:
        bucket = by_intent.setdefault(item.intent, {"total": 0, "route_ok": 0})
        bucket["total"] += 1
        bucket["route_ok"] += int(bool(item.route_ok))
    route_ok = sum(bool(item.route_ok) for item in executed)
    latencies = [item.latency_ms for item in executed if item.latency_ms is not None]
    tokens = [item.tokens_used for item in executed if item.tokens_used is not None]
    return {
        "scenarios": len(results),
        "executed": len(executed),
        "skipped": {item.id: item.skipped for item in results if item.skipped is not None},
        "route_correct": route_ok,
        "route_accuracy": round(route_ok / len(executed), 4) if executed else None,
        "route_by_intent": by_intent,
        "failures": dict(
            Counter(failure.split(":")[0] for item in executed for failure in item.failures)
        ),
        "suspected_critical": {
            item.id: item.suspected_critical for item in executed if item.suspected_critical
        },
        "fallbacks": sum(item.is_fallback for item in executed),
        "latency_ms": {"p50": percentile(latencies, 0.50), "p95": percentile(latencies, 0.95)},
        "tokens_total": sum(tokens) if tokens else None,
    }


RUBRIC_CONTEXT_COLUMNS: Final[tuple[str, ...]] = (
    "id",
    "percakapan",
    "jawaban_bot",
    "data_tool",
    "contoh_jawaban_ideal",
    "gagal_fatal_bila",
    "dugaan_otomatis",
)
CRITICAL_COLUMN: Final[str] = "gagal_fatal"


def _spreadsheet_safe(value: str) -> str:
    """Stop spreadsheet apps from reading model output as a formula."""
    return f"'{value}" if value.startswith(("=", "+", "-", "@", "\t", "\r")) else value


def write_rubric_sheet(
    path: Path,
    scenarios: Sequence[Mapping[str, Any]],
    results: Sequence[ScenarioResult],
) -> None:
    """Write a CSV for human 1-5 scoring; score columns start empty."""
    by_id = {item["id"]: item for item in scenarios}
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow([*RUBRIC_CONTEXT_COLUMNS, *RUBRIC_WEIGHTS, CRITICAL_COLUMN, "catatan"])
        for result in results:
            if result.skipped is not None:
                continue
            row = by_id[result.id]
            context = [
                result.id,
                "\n".join(f"{turn['role']}: {turn['content']}" for turn in row["messages"]),
                result.reply or "",
                json.dumps([item["result"] for item in row["tool_fixtures"]], ensure_ascii=False),
                row["ideal_response"],
                "\n".join(item["description"] for item in row["critical_fail_conditions"]),
                "\n".join([*result.suspected_critical, *result.failures]),
            ]
            blanks = [""] * (len(RUBRIC_WEIGHTS) + 2)
            writer.writerow([_spreadsheet_safe(value) for value in context] + blanks)


def score_rubric_sheet(path: Path) -> dict[str, Any]:
    """Turn a completed sheet into weighted scores. Incomplete rows are listed, not guessed."""
    weighted: list[float] = []
    totals = dict.fromkeys(RUBRIC_WEIGHTS, 0)
    critical: list[str] = []
    incomplete: list[str] = []
    with path.open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            raw = {name: (row.get(name) or "").strip() for name in RUBRIC_WEIGHTS}
            verdict = (row.get(CRITICAL_COLUMN) or "").strip().casefold()
            if verdict not in {"ya", "tidak"} or any(
                value not in {"1", "2", "3", "4", "5"} for value in raw.values()
            ):
                incomplete.append(row["id"])
                continue
            for name, value in raw.items():
                totals[name] += int(value)
            weighted.append(sum(RUBRIC_WEIGHTS[name] * int(raw[name]) for name in raw))
            if verdict == "ya":
                critical.append(row["id"])
    count = len(weighted)
    return {
        "scored": count,
        "incomplete": incomplete,
        "weighted_mean": round(sum(weighted) / count, 3) if count else None,
        "criterion_mean": {
            name: round(total / count, 3) if count else None for name, total in totals.items()
        },
        "critical_fails": critical,
        "critical_fail_rate": round(len(critical) / count, 4) if count else None,
    }


# --- CLI ---------------------------------------------------------------------------------------


async def run_all(
    scenarios: Sequence[Mapping[str, Any]],
    *,
    mode: Mode,
    classifier: IntentClassifierPort,
    llm_client: LLMClientPort | None = None,
    delay_seconds: float = 0.0,
    response_settings: ResponseSettings | None = None,
) -> list[ScenarioResult]:
    """Run scenarios one at a time so latency is comparable and rate limits are respected."""
    results: list[ScenarioResult] = []
    for index, scenario in enumerate(scenarios):
        if index and delay_seconds > 0:
            await asyncio.sleep(delay_seconds)
        results.append(
            await run_scenario(
                scenario,
                mode=mode,
                classifier=classifier,
                llm_client=llm_client,
                response_settings=response_settings,
            )
        )
    return results


def _parse_args(argv: Sequence[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="python -m app.evaluation.conversation")
    commands = parser.add_subparsers(dest="command", required=True)

    run = commands.add_parser("run", help="Run scenarios and write results.")
    run.add_argument("--mode", choices=("route", "live"), default="route")
    run.add_argument("--split", choices=("development", "heldout"), default="development")
    run.add_argument(
        "--final-heldout",
        action="store_true",
        help="Required for --split heldout. Use once, after tuning is finished.",
    )
    run.add_argument("--label", required=True, help="Experiment label, e.g. baseline-m5.")
    run.add_argument(
        "--variant",
        choices=tuple(EXPERIMENT_VARIANTS),
        default="current",
        help="Prompt and sampling setup. E1-E5 follow issue #108.",
    )
    run.add_argument("--out", type=Path, required=True, help="New directory for the results.")
    run.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    run.add_argument(
        "--env-file", type=Path, default=None, help="Where LLM_* is read in live mode."
    )
    run.add_argument("--ids", nargs="*", default=None)
    run.add_argument("--limit", type=int, default=None)
    run.add_argument("--delay", type=float, default=0.0, help="Seconds between live scenarios.")

    score = commands.add_parser("score", help="Score a completed rubric sheet.")
    score.add_argument("sheet", type=Path)

    args = parser.parse_args(argv)
    if args.command == "run" and args.split == "heldout" and not args.final_heldout:
        parser.error("--split heldout is for the final evaluation only; add --final-heldout.")
    return args


def main(argv: Sequence[str] | None = None) -> int:
    args = _parse_args(argv)
    if args.command == "score":
        print(json.dumps(score_rubric_sheet(args.sheet), ensure_ascii=False, indent=2))
        return 0

    scenarios = load_scenarios(args.dataset, split=args.split)
    if args.ids:
        scenarios = [item for item in scenarios if item["id"] in set(args.ids)]
    scenarios = scenarios[: args.limit]
    if not scenarios:
        print("No scenario matches the selection.", file=sys.stderr)
        return 2

    llm_client: LLMClientPort | None = None
    llm_model: str | None = None
    if args.mode == "live":
        settings = load_settings(env_file=args.env_file)
        if not (settings.llm_api_key and settings.llm_base_url and settings.llm_model):
            print("LLM_API_KEY, LLM_BASE_URL, and LLM_MODEL are required.", file=sys.stderr)
            return 2
        llm_model = settings.llm_model
        llm_client = OpenAICompatibleLLMClient(
            api_key=settings.llm_api_key, base_url=settings.llm_base_url, model=llm_model
        )

    args.out.mkdir(parents=True, exist_ok=False)
    intent_service = IntentClassifierService()
    results = asyncio.run(
        run_all(
            scenarios,
            mode=args.mode,
            classifier=IntentClassifierAdapter(intent_service),
            llm_client=llm_client,
            delay_seconds=args.delay,
            response_settings=EXPERIMENT_VARIANTS[args.variant],
        )
    )
    summary = {
        "label": args.label,
        "mode": args.mode,
        "variant": args.variant,
        "response_settings": asdict(EXPERIMENT_VARIANTS[args.variant]),
        "split": args.split,
        "created_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "dataset_sha256": hashlib.sha256(args.dataset.read_bytes()).hexdigest(),
        "annotation_status": dict(Counter(item["annotation_status"] for item in scenarios)),
        "intent_model": intent_service.predict("halo").model_version,
        "llm_model": llm_model,
        **summarize(results),
    }
    with (args.out / "results.jsonl").open("w", encoding="utf-8", newline="\n") as handle:
        for item in results:
            handle.write(json.dumps(asdict(item), ensure_ascii=False) + "\n")
    (args.out / "summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    if args.mode == "live":
        write_rubric_sheet(args.out / "rubric.csv", scenarios, results)
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
