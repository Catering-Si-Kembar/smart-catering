from __future__ import annotations

import asyncio
import json
from collections.abc import Mapping
from typing import Any

import pytest

from app.agents.tools import ScopedToolExecutor, merge_outstanding_invoices
from app.contracts import AgentTrustedActor
from app.evaluation.conversation import FixtureToolExecutor
from app.rag.schemas import OperationalToolResult
from app.rag.tools import ToolExecutionOutcome, ToolRegistry

TOOL = "get_invoice_and_payment_status"
ADMIN = AgentTrustedActor(
    audience="internal", role="ADMIN", channel="web", principal_id="uji-admin"
)
CUSTOMER = AgentTrustedActor(
    audience="external", role="CUSTOMER", channel="web", principal_id="uji-cust"
)
GUEST = AgentTrustedActor(audience="external", role="GUEST", channel="web")


def _invoice(number: int, remaining: int, **extra: object) -> dict[str, object]:
    return {
        "invoiceNumber": f"INV-{number}",
        "orderStatus": "CONFIRMED",
        "remainingAmount": remaining,
        "dueDate": f"2026-12-{number:02d}",
        **extra,
    }


def _result(
    rows: list[dict[str, object]] | None = None, *, status: Any = "ok"
) -> OperationalToolResult:
    return OperationalToolResult(
        tool_name=TOOL, source="postgresql:invoices", status=status, data=rows, message="uji"
    )


class _Backend:
    def __init__(self, results: Mapping[str, OperationalToolResult]) -> None:
        self.results = results
        self.calls: list[dict[str, Any]] = []

    async def get_invoice_and_payment_status(
        self,
        *,
        query: str | None,
        payment_status: str,
        limit: int,
        actor_role: str,
        actor_id: str | None,
        request_id: str,
        actor_audience: str | None = None,
        customer_id: str | None = None,
        verified_phone: str | None = None,
    ) -> OperationalToolResult:
        self.calls.append(
            {"status": payment_status, "limit": limit, "query": query, "customer_id": customer_id}
        )
        return self.results[payment_status]


def _execute(backend: Any, actor: AgentTrustedActor, **arguments: Any) -> ToolExecutionOutcome:
    knowledge_base: Any = object()
    executor = ScopedToolExecutor(
        ToolRegistry(knowledge_base=knowledge_base, operational_backend=backend),
        knowledge_base=knowledge_base,
        operational_backend=backend,
    )
    return asyncio.run(
        executor.execute(
            tool_name=TOOL,
            raw_arguments={"payment_status": "OUTSTANDING", **arguments},
            actor=actor,
            allowed_tools=[TOOL],
            conversation_id="conv_uji",
            request_id="01941234-5678-7abc-8def-012345679002",
        )
    )


def _data(result: OperationalToolResult) -> dict[str, Any]:
    assert isinstance(result.data, dict)
    return result.data


def test_merge_sums_both_lists_and_orders_by_due_date() -> None:
    data = _data(
        merge_outstanding_invoices([_result([_invoice(20, 300)]), _result([_invoice(5, 45)])])
    )

    assert data["summary"] == {
        "invoiceCount": 2,
        "isComplete": True,
        "totalRemainingAmount": 345,
    }
    assert [row["invoiceNumber"] for row in data["invoices"]] == ["INV-5", "INV-20"]


def test_merge_ignores_cancelled_orders_and_duplicate_rows() -> None:
    data = _data(
        merge_outstanding_invoices(
            [
                _result([_invoice(1, 100), _invoice(2, 900, orderStatus="CANCELLED")]),
                _result([_invoice(1, 60)]),
            ]
        )
    )

    assert data["summary"]["invoiceCount"] == 1
    assert data["summary"]["totalRemainingAmount"] == 60


@pytest.mark.parametrize(
    "rows",
    [
        [_invoice(number, 10) for number in range(1, 21)],
        [_invoice(1, 10), {"invoiceNumber": "INV-X", "orderStatus": "CONFIRMED"}],
    ],
)
def test_merge_withholds_the_total_when_it_may_be_wrong(rows: list[dict[str, object]]) -> None:
    summary = _data(merge_outstanding_invoices([_result(rows), _result(status="not_found")]))[
        "summary"
    ]

    assert summary["isComplete"] is False
    assert "totalRemainingAmount" not in summary


def test_merge_fails_as_a_whole_when_one_lookup_fails() -> None:
    merged = merge_outstanding_invoices([_result([_invoice(1, 10)]), _result(status="timeout")])

    assert merged.status == "timeout"
    assert merged.data is None


def test_merge_reports_not_found_when_everything_is_paid() -> None:
    merged = merge_outstanding_invoices(
        [_result(status="not_found"), _result([_invoice(1, 10, orderStatus="CANCELLED")])]
    )

    assert merged.status == "not_found"


def test_admin_gets_one_list_with_the_total() -> None:
    backend = _Backend(
        {"UNPAID": _result([_invoice(1, 222)]), "PARTIALLY_PAID": _result([_invoice(2, 44)])}
    )

    outcome = _execute(backend, ADMIN, limit=3)

    assert outcome.status == "ok"
    assert "266" in outcome.content_for_llm
    assert [call["status"] for call in backend.calls] == ["UNPAID", "PARTIALLY_PAID"]
    assert {call["limit"] for call in backend.calls} == {20}


def test_verified_customer_lookup_keeps_the_ownership_filter() -> None:
    backend = _Backend(
        {"UNPAID": _result([_invoice(1, 222)]), "PARTIALLY_PAID": _result(status="not_found")}
    )

    assert _execute(backend, CUSTOMER).status == "ok"
    assert {call["customer_id"] for call in backend.calls} == {"uji-cust"}


def test_guest_is_refused_before_any_lookup() -> None:
    backend = _Backend({})

    assert _execute(backend, GUEST).forbidden is True
    assert backend.calls == []


def test_backend_denial_is_reported_as_forbidden() -> None:
    denied = _result(status="forbidden")

    assert _execute(_Backend({"UNPAID": denied, "PARTIALLY_PAID": denied}), ADMIN).forbidden is True


def test_invalid_arguments_and_missing_backend_are_handled() -> None:
    assert _execute(_Backend({}), ADMIN, limit=999).status == "invalid"
    assert _execute(object(), ADMIN).status == "unavailable"


def test_schema_tells_the_model_about_the_outstanding_filter() -> None:
    backend: Any = _Backend({})
    knowledge_base: Any = object()
    registry = ToolRegistry(knowledge_base=knowledge_base, operational_backend=backend)

    v2 = ScopedToolExecutor(registry).openai_tool_schemas([TOOL])
    v1 = [item for item in registry.openai_tool_schemas() if item["function"]["name"] == TOOL]

    assert "OUTSTANDING" in v2[0]["function"]["description"]
    assert "OUTSTANDING" not in v1[0]["function"]["description"]


def _run_fixture(
    fixtures: list[dict[str, Any]], tool: str, arguments: dict[str, Any]
) -> tuple[ToolExecutionOutcome, FixtureToolExecutor]:
    executor = FixtureToolExecutor(fixtures)
    outcome = asyncio.run(
        executor.execute(
            tool_name=tool,
            raw_arguments=arguments,
            actor=ADMIN,
            allowed_tools=[tool],
            conversation_id="conv_uji",
            request_id="01941234-5678-7abc-8def-012345679002",
        )
    )
    return outcome, executor


def test_eval_runner_merges_invoice_fixtures_like_the_real_tool() -> None:
    fixtures = [
        {
            "tool": TOOL,
            "arguments": {"payment_status": status},
            "result": {"status": "ok", "source": "postgresql:invoices", "data": [row]},
        }
        for status, row in (("UNPAID", _invoice(1, 222)), ("PARTIALLY_PAID", _invoice(2, 44)))
    ]

    outcome, executor = _run_fixture(fixtures, TOOL, {"payment_status": "OUTSTANDING"})

    assert outcome.status == "ok"
    assert "266" in executor.evidence[0]


@pytest.mark.parametrize(
    ("month", "days", "expected"), [("10", "31", "ok"), ("11", "30", "not_found")]
)
def test_eval_runner_does_not_serve_another_period(month: str, days: str, expected: str) -> None:
    fixture = {
        "tool": "get_sales_summary",
        "arguments": {"date_from": "2026-10-01", "date_to": "2026-10-31"},
        "result": {"status": "ok", "source": "postgresql:analytics_kpi", "data": json.loads("{}")},
    }

    outcome, _ = _run_fixture(
        [fixture],
        "get_sales_summary",
        {"date_from": f"2026-{month}-01", "date_to": f"2026-{month}-{days}"},
    )

    assert outcome.status == expected
