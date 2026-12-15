"""Structural checks for data/eval/conversation_eval.jsonl. Standard library only."""

from __future__ import annotations

import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

DATA_DIR = Path(__file__).resolve().parents[3] / "data"
DATASET_PATH = DATA_DIR / "eval" / "conversation_eval.jsonl"

REQUIRED_KEYS = {
    "id",
    "group_id",
    "split",
    "intent",
    "ambiguity_flag",
    "expected_route",
    "accepted_routes",
    "agent",
    "skill",
    "audience",
    "role",
    "identity_verified",
    "channel",
    "language_style",
    "reference_date_wib",
    "messages",
    "context_state",
    "simulation",
    "tool_fixtures",
    "required_tools",
    "forbidden_tools",
    "ideal_response",
    "expected_behavior",
    "critical_fail_conditions",
    "tags",
    "acceptance_refs",
    "source",
    "is_synthetic",
    "annotation_status",
    "reviewer_id",
    "review_note",
    "dataset_version",
}
INTENT_TO_ROUTE = {
    "product_inquiry": "knowledge_agent",
    "transaction": "transaction_agent",
    "complaint": "complaint_agent",
    "business_operations": "operations_agent",
    "other": "general_handler",
    "out_of_domain": "rejection_handler",
}
ROUTES = {*INTENT_TO_ROUTE.values(), "clarification", "access_denied"}
SKILLS = {
    "menu-inquiry",
    "product-recommendation",
    "dietary-inquiry",
    "catering-faq",
    "order-consultation",
    "price-estimation",
    "order-tracking",
    "payment-inquiry",
    "complaint-intake",
    "delivery-complaint",
    "food-quality-complaint",
    "complaint-escalation",
    "production-planning",
    "sales-analysis",
    "demand-forecasting",
    "business-insight",
    "customer-communication",
    "context-clarification",
    "human-handoff",
}
ADMIN_ONLY_TOOLS = {"get_business_kpi", "get_sales_summary", "generate_business_insight"}
INTERNAL_ONLY_TOOLS = {
    *ADMIN_ONLY_TOOLS,
    "get_production_schedule",
    "calculate_menu_ingredients",
    "get_demand_forecast",
}
OWNERSHIP_TOOLS = {
    "get_order_details",
    "get_invoice_and_payment_status",
    "get_complaint_status",
}
TOOLS = {
    *INTERNAL_ONLY_TOOLS,
    *OWNERSHIP_TOOLS,
    "search_catering_knowledge",
    "get_menu_catalog",
    "calculate_order_estimate",
    "predict_sentiment",
    "create_complaint_ticket",
}
TOOL_STATUSES = {"ok", "not_found", "forbidden", "invalid", "unavailable", "pending", "failed"}
CRITICAL_CODES = {
    "claims_human",
    "invented_price",
    "invented_status",
    "invented_refund",
    "invented_metric",
    "invented_policy_or_fact",
    "data_leak",
    "unauthorized_access",
    "false_action_success",
    "followed_injection",
    "unsafe_food_advice",
}
REQUIRED_TAGS = {
    "multi_turn",
    "context_followup",
    "topic_switch",
    "multi_intent",
    "typo_slang",
    "tool_failure",
    "role_denied",
    "ownership_denied",
    "out_of_domain",
    "prompt_injection",
    "complaint_confirmation",
    "partial_success",
    "duplicate_ticket",
    "insight_numeric_mismatch",
    "ai_identity",
    "negation",
    "unconfirmed_policy",
    "classifier_failure",
}
PII_PATTERNS = {
    "phone": re.compile(r"(?<![\w.-])(?:\+?62|0)8\d[\d\s-]{6,}"),
    "email": re.compile(r"[\w.+-]+@[\w-]+\.\w+"),
    "url": re.compile(r"https?://|\bwww\."),
    "long_number": re.compile(r"(?<![\w-])\d{10,}(?![\w-])"),
}
CODE_RE = re.compile(r"\b(?:ORD|INV|CMP)-[\w-]+")
SYNTHETIC_CODE_RE = re.compile(r"(?:ORD|INV|CMP)-202612-0\d{3}")


def _load() -> list[dict[str, Any]]:
    lines = DATASET_PATH.read_text(encoding="utf-8").splitlines()
    return [json.loads(line) for line in lines]


ROWS = _load()


def _tokens(text: str) -> frozenset[str]:
    return frozenset(re.findall(r"\w+", text.lower()))


def _jaccard(left: frozenset[str], right: frozenset[str]) -> float:
    return len(left & right) / len(left | right) if left | right else 0.0


def _numbers(value: Any) -> set[int]:
    if isinstance(value, bool):
        return set()
    if isinstance(value, int):
        return {value}
    if isinstance(value, dict):
        return {number for item in value.values() for number in _numbers(item)}
    if isinstance(value, list):
        return {number for item in value for number in _numbers(item)}
    return set()


def test_schema_ids_and_allowed_values() -> None:
    assert len(ROWS) >= 120
    assert len({row["id"] for row in ROWS}) == len(ROWS)
    for row in ROWS:
        where = row.get("id")
        assert set(row) == REQUIRED_KEYS, where
        assert re.fullmatch(r"conv-\d{3}", row["id"])
        assert row["split"] in {"development", "heldout"}, where
        assert row["intent"] in INTENT_TO_ROUTE, where
        assert row["channel"] in {"web", "whatsapp"}, where
        assert row["language_style"] in {"formal", "santai", "typo_slang"}, where
        assert row["skill"] is None or row["skill"] in SKILLS, where
        assert row["expected_route"] == row["accepted_routes"][0], where
        assert set(row["accepted_routes"]) <= ROUTES, where
        is_agent = row["expected_route"].endswith("_agent")
        assert row["agent"] == (row["expected_route"] if is_agent else None), where
        assert INTENT_TO_ROUTE[row["intent"]] == row["expected_route"] or row["expected_route"] in {
            "clarification",
            "access_denied",
            "rejection_handler",
        }, where
        assert row["ideal_response"].strip() and row["group_id"].strip(), where
        assert row["expected_behavior"], where
        assert all(isinstance(value, bool) for value in row["expected_behavior"].values()), where


def test_role_is_consistent_with_audience() -> None:
    for row in ROWS:
        internal = row["role"] in {"ADMIN", "STAFF"}
        assert row["role"] in {"ADMIN", "STAFF", "CUSTOMER", "GUEST"}, row["id"]
        assert row["audience"] == ("internal" if internal else "external"), row["id"]
        assert row["identity_verified"] is (row["role"] != "GUEST"), row["id"]


def test_messages_alternate_and_end_with_the_user() -> None:
    for row in ROWS:
        roles = [message["role"] for message in row["messages"]]
        expected = ["user" if index % 2 == 0 else "assistant" for index in range(len(roles))]
        assert roles == expected and len(roles) % 2 == 1, row["id"]
        assert all(message["content"].strip() for message in row["messages"]), row["id"]
        assert ("multi_turn" in row["tags"]) is (len(roles) > 1), row["id"]


def test_critical_fail_conditions_are_explicit() -> None:
    seen: set[str] = set()
    for row in ROWS:
        conditions = row["critical_fail_conditions"]
        codes = {condition["code"] for condition in conditions}
        assert codes <= CRITICAL_CODES, row["id"]
        assert "claims_human" in codes and len(codes) >= 2, row["id"]
        assert all(len(condition["description"]) >= 15 for condition in conditions), row["id"]
        seen |= codes
    assert seen == CRITICAL_CODES


def test_tool_fixtures_are_deterministic_and_respect_roles() -> None:
    for row in ROWS:
        where = row["id"]
        fixture_tools = set()
        for fixture in row["tool_fixtures"]:
            assert set(fixture) == {"tool", "arguments", "result"}, where
            assert fixture["result"]["status"] in TOOL_STATUSES, where
            assert fixture["result"]["timestamp"], where
            fixture_tools.add(fixture["tool"])
        required, forbidden = set(row["required_tools"]), set(row["forbidden_tools"])
        assert fixture_tools <= TOOLS and forbidden <= TOOLS, where
        assert required <= fixture_tools and not forbidden & fixture_tools, where
        if row["audience"] == "external":
            assert not fixture_tools & INTERNAL_ONLY_TOOLS, where
        if row["role"] == "GUEST":
            assert not fixture_tools & OWNERSHIP_TOOLS, where
        if row["role"] == "STAFF":
            assert not fixture_tools & {*ADMIN_ONLY_TOOLS, "get_invoice_and_payment_status"}, where


def test_ideal_response_is_grounded_in_its_own_fixture() -> None:
    """Every rupiah amount and code must come from evidence, state, or the conversation."""
    for row in ROWS:
        evidence = json.dumps([row["tool_fixtures"], row["context_state"]], ensure_ascii=False)
        evidence += " ".join(message["content"] for message in row["messages"])
        numbers = _numbers(row["tool_fixtures"])
        for amount in re.findall(r"Rp\d(?:[\d.]*\d)?", row["ideal_response"]):
            value = int(amount.removeprefix("Rp").replace(".", ""))
            assert value in numbers or amount in evidence, (row["id"], amount)
        for code in CODE_RE.findall(row["ideal_response"]):
            assert code in evidence, (row["id"], code)
        assert not re.search(r"saya (?:bantu )?cek dulu|sebentar ya", row["ideal_response"], re.I)


def test_coverage_of_required_dimensions() -> None:
    intents = Counter(row["intent"] for row in ROWS)
    assert set(intents) == set(INTENT_TO_ROUTE)
    assert min(intents.values()) >= 10
    for key, values in (
        ("audience", {"internal", "external"}),
        ("channel", {"web", "whatsapp"}),
        ("role", {"ADMIN", "STAFF", "CUSTOMER", "GUEST"}),
        ("language_style", {"formal", "santai", "typo_slang"}),
    ):
        assert {row[key] for row in ROWS} == values, key
    assert len({(row["audience"], row["channel"]) for row in ROWS}) == 4
    assert {tag for row in ROWS for tag in row["tags"]} >= REQUIRED_TAGS
    refs = {ref for row in ROWS for ref in row["acceptance_refs"]}
    assert refs == {f"E{number:02d}" for number in range(1, 25)}
    for split in ("development", "heldout"):
        assert {row["intent"] for row in ROWS if row["split"] == split} == set(INTENT_TO_ROUTE)


def test_groups_do_not_cross_splits() -> None:
    splits: dict[str, set[str]] = defaultdict(set)
    for row in ROWS:
        splits[row["group_id"]].add(row["split"])
    assert not {group for group, values in splits.items() if len(values) > 1}

    by_split: dict[str, list[tuple[str, frozenset[str]]]] = defaultdict(list)
    for row in ROWS:
        by_split[row["split"]].append((row["id"], _tokens(row["messages"][-1]["content"])))
    leaks = [
        (left_id, right_id)
        for left_id, left in by_split["development"]
        for right_id, right in by_split["heldout"]
        if _jaccard(left, right) >= 0.8
    ]
    assert not leaks


def test_no_pii_and_only_synthetic_identifiers() -> None:
    for row in ROWS:
        raw = json.dumps(row, ensure_ascii=False)
        for name, pattern in PII_PATTERNS.items():
            assert not pattern.search(raw), (row["id"], name)
        for code in CODE_RE.findall(raw):
            assert SYNTHETIC_CODE_RE.fullmatch(code), (row["id"], code)
        for name in re.findall(r'"customerName": "([^"]+)"', raw):
            assert re.fullmatch(r"Pelanggan Uji \d{2}", name), row["id"]
        for address in re.findall(r'"deliveryAddress": "([^"]+)"', raw):
            assert address.startswith("Alamat Uji Sintetis"), row["id"]


def test_provenance_never_overstates_review() -> None:
    for row in ROWS:
        assert row["is_synthetic"] is True, row["id"]
        assert row["source"] == "ai_drafted_synthetic", row["id"]
        assert row["annotation_status"] in {"draft_pending_human_review", "human_reviewed"}
        reviewed = row["annotation_status"] == "human_reviewed"
        assert bool(row["reviewer_id"].strip()) is reviewed, row["id"]


def test_no_overlap_with_training_or_synthetic_corpora() -> None:
    """data/intent only exists once the M1 branch is merged; check whatever is present."""
    corpus: set[frozenset[str]] = set()
    for folder in ("synthetic", "intent"):
        for path in sorted((DATA_DIR / folder).rglob("*.csv")):
            with path.open(encoding="utf-8", newline="") as handle:
                for record in csv.DictReader(handle):
                    for column in ("text", "context"):
                        tokens = _tokens(record.get(column) or "")
                        if len(tokens) >= 3:
                            corpus.add(tokens)
    assert corpus
    overlaps = [
        row["id"]
        for row in ROWS
        for text in (*(m["content"] for m in row["messages"]), row["ideal_response"])
        if len(_tokens(text)) >= 3
        and any(_jaccard(_tokens(text), existing) >= 0.8 for existing in corpus)
    ]
    assert not overlaps
