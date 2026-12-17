from __future__ import annotations

import asyncio
import inspect
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Any, Final, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from app.contracts import (
    AgentTrustedActor,
    ForecastOrderItemRequest,
    InsightGenerateData,
    InsightGenerateRequest,
    RagSourceItem,
    RagUserRole,
)
from app.ml.sentiment.inference import SentimentArtifactMissingError
from app.rag.guardrails import (
    detect_input_guardrail,
    log_security_event,
    sanitize_untrusted_text,
    wrap_tool_output,
)
from app.rag.schemas import AgentContext, KnowledgeChunk, OperationalToolResult
from app.rag.tools import (
    ALLOWED_TOOL_NAMES,
    InvoiceLookupArgs,
    OrderLookupArgs,
    SearchKnowledgeArgs,
    ToolExecutionOutcome,
    ToolRegistry,
)

V2_REGISTERED_TOOLS: Final[frozenset[str]] = ALLOWED_TOOL_NAMES | frozenset(
    {
        "get_menu_catalog",
        "calculate_order_estimate",
        "predict_sentiment",
        "create_complaint_ticket",
        "get_complaint_status",
        "get_business_kpi",
        "get_sales_summary",
        "generate_business_insight",
        "get_demand_forecast",
    }
)

INVOICE_TOOL: Final[str] = "get_invoice_and_payment_status"
OUTSTANDING_STATUS: Final[str] = "OUTSTANDING"
OUTSTANDING_PAYMENT_STATUSES: Final[tuple[str, ...]] = ("UNPAID", "PARTIALLY_PAID")
# Backend page size; a full page means there may be more rows, so no total may be stated.
_OUTSTANDING_PAGE_LIMIT: Final[int] = 20
_INVOICE_DESCRIPTION: Final[str] = (
    "Ambil data invoice, status DP, nominal terbayar, dan sisa tagihan secara baca-saja (dibatasi "
    "RBAC backend). Untuk semua tagihan yang belum lunas, pakai `payment_status` OUTSTANDING: "
    "hasilnya mencakup yang belum dibayar dan yang baru dibayar sebagian, beserta total sisanya. "
    "Filter lain: UNPAID, PARTIALLY_PAID, PAID. Kosongkan `query` untuk tagihan terbaru."
)


def _iter_string_values(value: Any, *, max_depth: int = 6) -> list[str]:
    """Recursively collect string leaf values from nested tool args for guardrail checks."""
    if max_depth <= 0:
        return []
    if isinstance(value, str):
        return [value]
    if isinstance(value, Mapping):
        collected: list[str] = []
        for nested in value.values():
            collected.extend(_iter_string_values(nested, max_depth=max_depth - 1))
        return collected
    if isinstance(value, (list, tuple)):
        collected = []
        for item in value:
            collected.extend(_iter_string_values(item, max_depth=max_depth - 1))
        return collected
    return []


def is_outstanding_invoice_request(tool_name: str, raw_arguments: Mapping[str, Any]) -> bool:
    """Return True when the invoice tool is asked for every invoice that is not fully paid."""
    status = raw_arguments.get("payment_status")
    return (
        tool_name == INVOICE_TOOL
        and isinstance(status, str)
        and status.strip().upper() == OUTSTANDING_STATUS
    )


def merge_outstanding_invoices(results: Sequence[OperationalToolResult]) -> OperationalToolResult:
    """Merge the unpaid and partially paid lists and add a total computed in code.

    Invoices of cancelled orders are left out, as in the weekly receivables reminder. The total is
    omitted when a list may be cut off or a row has no amount, and any failed lookup fails the
    whole request, so a partial sum is never presented as the total.
    """
    for result in results:
        if result.status not in {"ok", "not_found"}:
            return result

    invoices: dict[str, dict[str, object]] = {}
    complete = True
    for result in results:
        data = result.data if result.status == "ok" else None
        rows = data if isinstance(data, list) else [data] if data else []
        complete = complete and len(rows) < _OUTSTANDING_PAGE_LIMIT
        for row in rows:
            invoices[str(row.get("invoiceNumber") or row.get("id"))] = row
    active = [row for row in invoices.values() if row.get("orderStatus") != "CANCELLED"]
    active.sort(key=lambda row: str(row.get("dueDate") or "9999"))
    source = results[0].source if results else "postgresql:invoices"
    if not active:
        return OperationalToolResult(
            tool_name=INVOICE_TOOL,
            source=source,
            status="not_found",
            message="Tidak ada tagihan yang belum lunas.",
        )

    amounts = [row.get("remainingAmount") for row in active]
    valid_amounts = [amount for amount in amounts if isinstance(amount, int)]
    complete = complete and len(valid_amounts) == len(active)
    summary: dict[str, object] = {"invoiceCount": len(active), "isComplete": complete}
    if complete:
        summary["totalRemainingAmount"] = sum(valid_amounts)
    else:
        summary["note"] = (
            "Daftar ini belum tentu lengkap, jadi total sisa tagihan tidak tersedia. "
            "Arahkan ke halaman tagihan untuk totalnya."
        )
    return OperationalToolResult(
        tool_name=INVOICE_TOOL,
        source=source,
        status="ok",
        reference_id="invoices:outstanding",
        data={"summary": summary, "invoices": active},
        message="Daftar tagihan yang belum lunas berhasil diambil.",
    )


class MenuCatalogArgs(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    query: str | None = Field(default=None, max_length=120)
    category: str | None = Field(default=None, max_length=60)
    is_active: bool = True
    limit: int = Field(default=10, ge=1, le=30)


class OrderEstimateItemArgs(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    menu_id: str | None = Field(default=None, max_length=64)
    menu_query: str | None = Field(default=None, max_length=120)
    portions: int = Field(ge=1, le=100_000)

    @model_validator(mode="after")
    def require_menu_identifier(self) -> OrderEstimateItemArgs:
        if not (self.menu_id and self.menu_id.strip()) and not (
            self.menu_query and self.menu_query.strip()
        ):
            raise ValueError("Either menu_id or menu_query must be provided.")
        return self


class OrderEstimateArgs(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    items: list[OrderEstimateItemArgs] = Field(min_length=1, max_length=20)


class PredictSentimentArgs(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    text: str = Field(min_length=3, max_length=2000)


class CreateComplaintTicketArgs(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    idempotency_key: str = Field(min_length=8, max_length=120)
    customer_name: str = Field(min_length=1, max_length=120)
    summary: str = Field(min_length=5, max_length=1000)
    channel: Literal["WEB", "WHATSAPP", "INTERNAL"] = "WEB"
    category: Literal["DELIVERY", "FOOD_QUALITY", "PAYMENT", "GENERAL"] = "GENERAL"
    sentiment: Literal["POSITIVE", "NEGATIVE"] | None = None
    needs_attention: bool = False
    order_id: str | None = Field(default=None, max_length=64)
    order_number: str | None = Field(default=None, max_length=40)
    customer_phone: str | None = Field(default=None, max_length=32)
    is_synthetic: bool = False


class GetComplaintStatusArgs(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    ticket_number: str | None = Field(default=None, max_length=40)
    status: Literal["OPEN", "IN_REVIEW", "RESOLVED", "CLOSED"] | None = None
    category: Literal["DELIVERY", "FOOD_QUALITY", "PAYMENT", "GENERAL"] | None = None
    limit: int = Field(default=10, ge=1, le=20)


class BusinessKpiArgs(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    date_from: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    date_to: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    include_synthetic: bool = False


class DemandForecastArgs(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    horizon_days: int = Field(default=7, ge=1, le=90)
    menu_name: str | None = Field(default=None, max_length=120)


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


def _normalize_tool_status(raw_status: str) -> str:
    mapping = {
        "ok": "ok",
        "not_found": "not_found",
        "forbidden": "forbidden",
        "invalid_input": "invalid",
        "invalid": "invalid",
        "timeout": "unavailable",
        "unavailable": "unavailable",
        "pending": "pending",
        "failed": "failed",
    }
    return mapping.get(raw_status, "failed")


class ScopedToolExecutor:
    """Defense-in-depth V2 tool executor enforcing allowlists, KB visibility, and ownership."""

    def __init__(
        self,
        tool_registry: ToolRegistry,
        *,
        knowledge_base: Any | None = None,
        operational_backend: Any | None = None,
        sentiment_service: Any | None = None,
        insight_service: Any | None = None,
        forecasting_service: Any | None = None,
    ) -> None:
        self._registry = tool_registry
        self._knowledge_base = (
            knowledge_base
            if knowledge_base is not None
            else getattr(tool_registry, "_knowledge_base", None)
        )
        self._operational_backend = (
            operational_backend
            if operational_backend is not None
            else getattr(tool_registry, "_operational_backend", None)
        )
        self._sentiment_service = sentiment_service
        self._insight_service = insight_service
        self._forecasting_service = forecasting_service

    @property
    def registered_tools(self) -> frozenset[str]:
        return V2_REGISTERED_TOOLS

    def openai_tool_schemas(self, allowed_tools: Sequence[str]) -> list[dict[str, Any]]:
        """Export OpenAI tool schemas strictly filtered to the caller's allowed_tools."""
        allowed_set = frozenset(allowed_tools)
        if not allowed_set:
            return []
        all_schemas: list[dict[str, Any]] = [
            *self._registry.openai_tool_schemas(),
            {
                "type": "function",
                "function": {
                    "name": "get_menu_catalog",
                    "description": (
                        "Ambil katalog menu aktif beserta harga satuan resmi (Rupiah) dari "
                        "database PostgreSQL Catering Si Kembar secara baca-saja."
                    ),
                    "parameters": MenuCatalogArgs.model_json_schema(),
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "calculate_order_estimate",
                    "description": (
                        "Hitung estimasi total harga pesanan dan uang muka DP minimal 60% "
                        "secara deterministik dan baca-saja dari harga menu resmi server "
                        "(tidak membuat atau mengonfirmasi pesanan)."
                    ),
                    "parameters": OrderEstimateArgs.model_json_schema(),
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "predict_sentiment",
                    "description": (
                        "Evaluasi sentimen teks keluhan/feedback menggunakan model AI-03 "
                        "untuk menentukan skor sentimen dan bendera prioritas needsAttention."
                    ),
                    "parameters": PredictSentimentArgs.model_json_schema(),
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "create_complaint_ticket",
                    "description": (
                        "Catat tiket keluhan terkonfirmasi secara idempoten ke backend Express "
                        "dan masukkan notifikasi eskalasi COMPLAINT_ESCALATION ke outbox ADMIN."
                    ),
                    "parameters": CreateComplaintTicketArgs.model_json_schema(),
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "get_complaint_status",
                    "description": (
                        "Ambil status tiket keluhan (CMP-...) sesuai cakupan peran dan "
                        "kepemilikan pemanggil."
                    ),
                    "parameters": GetComplaintStatusArgs.model_json_schema(),
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "get_business_kpi",
                    "description": (
                        "Khusus INTERNAL ADMIN: ambil KPI bisnis deterministik dari "
                        "AnalyticsService yang selaras dengan dashboard /analitik dan PDF."
                    ),
                    "parameters": BusinessKpiArgs.model_json_schema(),
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "get_sales_summary",
                    "description": (
                        "Khusus INTERNAL ADMIN: ambil ringkasan penjualan, omzet, top menu, "
                        "dan status piutang deterministik dari AnalyticsService."
                    ),
                    "parameters": BusinessKpiArgs.model_json_schema(),
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "generate_business_insight",
                    "description": (
                        "Khusus INTERNAL ADMIN: hasilkan ringkasan eksekutif dan rekomendasi "
                        "operasional bisnis berbasis KPI deterministik + guardrail numerik AI-06."
                    ),
                    "parameters": BusinessKpiArgs.model_json_schema(),
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "get_demand_forecast",
                    "description": (
                        "Khusus INTERNAL (ADMIN/STAFF): ambil proyeksi permintaan porsi dari "
                        "layanan forecasting DS-05 atau laporkan unavailable secara jujur."
                    ),
                    "parameters": DemandForecastArgs.model_json_schema(),
                },
            },
        ]
        return [
            {**schema, "function": {**schema["function"], "description": _INVOICE_DESCRIPTION}}
            if schema["function"]["name"] == INVOICE_TOOL
            else schema
            for schema in all_schemas
            if schema.get("function", {}).get("name") in allowed_set
        ]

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
        """Execute a tool only when authorized by route allowlist, visibility, and ownership."""
        audit_role = actor.role

        if raw_arguments.get("__malformed_tool_args__") is True:
            return ToolExecutionOutcome(
                tool_name=tool_name,
                content_for_llm=wrap_tool_output(
                    "validation_error",
                    {
                        "status": "invalid",
                        "timestamp": _utc_now_iso(),
                        "message": "Argumen JSON tool tidak valid.",
                    },
                ),
                status="invalid",
            )

        if tool_name not in frozenset(allowed_tools) or tool_name not in self.registered_tools:
            log_security_event(
                category="prompt_injection",
                user_role=audit_role,
                conversation_id=conversation_id,
                request_id=request_id,
                tool_name=tool_name,
                detail="Blocked V2 tool invocation outside route/role allowed_tools.",
            )
            return ToolExecutionOutcome(
                tool_name=tool_name,
                content_for_llm=wrap_tool_output(
                    "security_policy",
                    {
                        "status": "forbidden",
                        "timestamp": _utc_now_iso(),
                        "message": "Tool tidak diizinkan untuk agen atau peran ini.",
                    },
                ),
                status="forbidden",
                forbidden=True,
            )

        for text_value in _iter_string_values(raw_arguments):
            verdict = detect_input_guardrail(text_value)
            if verdict.blocked:
                log_security_event(
                    category=verdict.category,
                    user_role=audit_role,
                    conversation_id=conversation_id,
                    request_id=request_id,
                    tool_name=tool_name,
                    detail="Blocked unsafe V2 tool argument.",
                )
                return ToolExecutionOutcome(
                    tool_name=tool_name,
                    content_for_llm=wrap_tool_output(
                        "security_policy",
                        {
                            "status": "forbidden",
                            "timestamp": _utc_now_iso(),
                            "message": "Argumen tool tidak aman.",
                        },
                    ),
                    status="forbidden",
                    forbidden=True,
                )

        if tool_name == "search_catering_knowledge":
            return await self._exec_scoped_knowledge_search(
                raw_arguments=raw_arguments,
                actor=actor,
                conversation_id=conversation_id,
                request_id=request_id,
            )

        if tool_name == "get_menu_catalog":
            return await self._exec_menu_catalog(
                raw_arguments=raw_arguments,
                actor=actor,
                request_id=request_id,
            )

        if tool_name == "calculate_order_estimate":
            return await self._exec_order_estimate(
                raw_arguments=raw_arguments,
                actor=actor,
                request_id=request_id,
            )

        if tool_name == "predict_sentiment":
            return await self._exec_predict_sentiment(raw_arguments=raw_arguments)

        if tool_name == "create_complaint_ticket":
            return await self._exec_create_complaint_ticket(
                raw_arguments=raw_arguments,
                actor=actor,
                request_id=request_id,
            )

        if tool_name == "get_complaint_status":
            return await self._exec_get_complaint_status(
                raw_arguments=raw_arguments,
                actor=actor,
                conversation_id=conversation_id,
                request_id=request_id,
            )

        if tool_name in {"get_business_kpi", "get_sales_summary"}:
            return await self._exec_business_kpi(
                tool_name=tool_name,
                raw_arguments=raw_arguments,
                actor=actor,
                conversation_id=conversation_id,
                request_id=request_id,
            )

        if tool_name == "generate_business_insight":
            return await self._exec_generate_business_insight(
                raw_arguments=raw_arguments,
                actor=actor,
                conversation_id=conversation_id,
                request_id=request_id,
            )

        if tool_name == "get_demand_forecast":
            return await self._exec_demand_forecast(
                raw_arguments=raw_arguments,
                actor=actor,
                conversation_id=conversation_id,
                request_id=request_id,
            )

        if actor.audience == "external":
            return await self._exec_external_ownership_tool(
                tool_name=tool_name,
                raw_arguments=raw_arguments,
                actor=actor,
                conversation_id=conversation_id,
                request_id=request_id,
            )

        if is_outstanding_invoice_request(tool_name, raw_arguments):
            return await self._exec_outstanding_invoices(
                raw_arguments=raw_arguments,
                actor=actor,
                conversation_id=conversation_id,
                request_id=request_id,
            )

        rag_role: RagUserRole = "ADMIN" if actor.role == "ADMIN" else "STAFF"
        context = AgentContext(
            conversation_id=conversation_id,
            user_role=rag_role,
            user_id=actor.principal_id,
            request_id=request_id,
            history=[],
        )
        outcome = await self._registry.execute(tool_name, raw_arguments, context)
        normalized = _normalize_tool_status(outcome.status)
        if normalized == outcome.status:
            return outcome
        return outcome.model_copy(update={"status": normalized})

    async def _exec_scoped_knowledge_search(
        self,
        *,
        raw_arguments: dict[str, Any],
        actor: AgentTrustedActor,
        conversation_id: str,
        request_id: str,
    ) -> ToolExecutionOutcome:
        if actor.audience == "external":
            requested_category = str(raw_arguments.get("category") or "").strip().lower()
            if requested_category == "sop":
                log_security_event(
                    category="data_exfiltration",
                    user_role="STAFF",
                    conversation_id=conversation_id,
                    request_id=request_id,
                    tool_name="search_catering_knowledge",
                    detail="Blocked external actor from querying internal SOP category.",
                )
                return ToolExecutionOutcome(
                    tool_name="search_catering_knowledge",
                    content_for_llm=wrap_tool_output(
                        "security_policy",
                        {
                            "status": "forbidden",
                            "timestamp": _utc_now_iso(),
                            "message": "Dokumen SOP internal tidak tersedia untuk pelanggan.",
                        },
                    ),
                    status="forbidden",
                    forbidden=True,
                )

        try:
            args = SearchKnowledgeArgs.model_validate(raw_arguments)
        except ValidationError:
            return ToolExecutionOutcome(
                tool_name="search_catering_knowledge",
                content_for_llm=wrap_tool_output(
                    "chromadb",
                    {
                        "status": "invalid",
                        "timestamp": _utc_now_iso(),
                        "message": "Parameter pencarian KB tidak valid.",
                    },
                ),
                status="invalid",
            )

        if self._knowledge_base is None:
            return ToolExecutionOutcome(
                tool_name="search_catering_knowledge",
                content_for_llm=wrap_tool_output(
                    "chromadb",
                    {
                        "status": "unavailable",
                        "timestamp": _utc_now_iso(),
                        "message": "Layanan knowledge base sementara tidak tersedia.",
                    },
                ),
                status="unavailable",
            )

        search_kwargs: dict[str, Any] = {"top_k": args.top_k, "category": args.category}
        if actor.audience == "external":
            try:
                sig = inspect.signature(self._knowledge_base.search)
                if "visibility" in sig.parameters:
                    search_kwargs["visibility"] = "public"
            except (TypeError, ValueError):
                pass

        chunks: list[KnowledgeChunk] = await self._knowledge_base.search(
            args.query,
            **search_kwargs,
        )
        verified_chunks = [
            chunk
            for chunk in chunks
            if chunk.is_verified
            and chunk.validation_status == "verified"
            and (
                actor.audience == "internal"
                or (chunk.visibility == "public" and chunk.category.lower() != "sop")
            )
        ]

        if not verified_chunks:
            return ToolExecutionOutcome(
                tool_name="search_catering_knowledge",
                content_for_llm=wrap_tool_output(
                    "chromadb",
                    {
                        "status": "not_found",
                        "timestamp": _utc_now_iso(),
                        "checked_query": args.query,
                        "checked_category": args.category,
                        "message": "Tidak ada dokumen tervalidasi PIC yang relevan ditemukan.",
                        "results": [],
                    },
                ),
                status="not_found",
                not_found=True,
            )

        sources: list[RagSourceItem] = []
        serialized_results: list[dict[str, Any]] = []
        for chunk in verified_chunks:
            sources.append(
                RagSourceItem(
                    source=chunk.source,
                    category=chunk.category,
                    chunk_id=chunk.chunk_id,
                    version=chunk.version,
                    validated_at=chunk.validated_at,
                    validation_status="verified",
                    is_verified=chunk.is_verified,
                )
            )
            serialized_results.append(
                {
                    "chunk_id": chunk.chunk_id,
                    "source": chunk.source,
                    "category": chunk.category,
                    "visibility": chunk.visibility,
                    "version": chunk.version,
                    "validated_at": chunk.validated_at,
                    "content": sanitize_untrusted_text(chunk.content),
                }
            )

        return ToolExecutionOutcome(
            tool_name="search_catering_knowledge",
            content_for_llm=wrap_tool_output(
                "chromadb",
                {
                    "status": "ok",
                    "timestamp": _utc_now_iso(),
                    "results": serialized_results,
                },
            ),
            sources=sources,
            status="ok",
        )

    async def _exec_menu_catalog(
        self,
        *,
        raw_arguments: dict[str, Any],
        actor: AgentTrustedActor,
        request_id: str,
    ) -> ToolExecutionOutcome:
        try:
            args = MenuCatalogArgs.model_validate(raw_arguments)
        except ValidationError:
            return ToolExecutionOutcome(
                tool_name="get_menu_catalog",
                content_for_llm=wrap_tool_output(
                    "postgresql:menus",
                    {
                        "status": "invalid",
                        "timestamp": _utc_now_iso(),
                        "message": "Parameter pencarian katalog menu tidak valid.",
                    },
                ),
                status="invalid",
            )

        method = getattr(self._operational_backend, "get_menu_catalog", None)
        if not callable(method):
            return ToolExecutionOutcome(
                tool_name="get_menu_catalog",
                content_for_llm=wrap_tool_output(
                    "postgresql:menus",
                    {
                        "status": "unavailable",
                        "timestamp": _utc_now_iso(),
                        "message": "Tool katalog menu belum tersedia pada adapter backend.",
                    },
                ),
                status="unavailable",
            )

        result: OperationalToolResult = await method(
            query=args.query,
            category=args.category,
            is_active=True if actor.audience == "external" else args.is_active,
            limit=args.limit,
            actor_role=actor.role,
            actor_audience=actor.audience.upper(),
            actor_id=actor.principal_id,
            request_id=request_id,
        )
        return self._format_operational_outcome("get_menu_catalog", result)

    async def _exec_order_estimate(
        self,
        *,
        raw_arguments: dict[str, Any],
        actor: AgentTrustedActor,
        request_id: str,
    ) -> ToolExecutionOutcome:
        try:
            args = OrderEstimateArgs.model_validate(raw_arguments)
        except ValidationError:
            return ToolExecutionOutcome(
                tool_name="calculate_order_estimate",
                content_for_llm=wrap_tool_output(
                    "postgresql:order_estimate",
                    {
                        "status": "invalid",
                        "timestamp": _utc_now_iso(),
                        "message": "Parameter estimasi harga tidak valid.",
                    },
                ),
                status="invalid",
            )

        method = getattr(self._operational_backend, "calculate_order_estimate", None)
        if not callable(method):
            return ToolExecutionOutcome(
                tool_name="calculate_order_estimate",
                content_for_llm=wrap_tool_output(
                    "postgresql:order_estimate",
                    {
                        "status": "unavailable",
                        "timestamp": _utc_now_iso(),
                        "message": "Tool estimasi harga belum tersedia pada adapter backend.",
                    },
                ),
                status="unavailable",
            )

        wire_items: list[dict[str, Any]] = []
        for item in args.items:
            entry: dict[str, Any] = {"portions": item.portions}
            if item.menu_id:
                entry["menuId"] = item.menu_id.strip()
            if item.menu_query:
                entry["menuQuery"] = item.menu_query.strip()
            wire_items.append(entry)

        result: OperationalToolResult = await method(
            items=wire_items,
            actor_role=actor.role,
            actor_audience=actor.audience.upper(),
            actor_id=actor.principal_id,
            request_id=request_id,
        )
        return self._format_operational_outcome("calculate_order_estimate", result)

    async def _exec_predict_sentiment(
        self,
        *,
        raw_arguments: dict[str, Any],
    ) -> ToolExecutionOutcome:
        try:
            args = PredictSentimentArgs.model_validate(raw_arguments)
        except ValidationError:
            return ToolExecutionOutcome(
                tool_name="predict_sentiment",
                content_for_llm=wrap_tool_output(
                    "ml:sentiment_classifier",
                    {
                        "status": "invalid",
                        "timestamp": _utc_now_iso(),
                        "message": "Teks sentimen tidak valid.",
                    },
                ),
                status="invalid",
            )

        if self._sentiment_service is None:
            return ToolExecutionOutcome(
                tool_name="predict_sentiment",
                content_for_llm=wrap_tool_output(
                    "ml:sentiment_classifier",
                    {
                        "status": "unavailable",
                        "timestamp": _utc_now_iso(),
                        "message": "Layanan analisis sentimen AI-03 tidak tersedia.",
                    },
                ),
                status="unavailable",
            )

        try:
            prediction = await asyncio.to_thread(self._sentiment_service.predict, args.text)
        except (SentimentArtifactMissingError, RuntimeError, ValueError):
            return ToolExecutionOutcome(
                tool_name="predict_sentiment",
                content_for_llm=wrap_tool_output(
                    "ml:sentiment_classifier",
                    {
                        "status": "unavailable",
                        "timestamp": _utc_now_iso(),
                        "message": "Model analisis sentimen AI-03 sedang tidak tersedia.",
                    },
                ),
                status="unavailable",
            )

        sentiment_label = str(getattr(prediction, "sentiment", "negative")).lower()
        score = float(getattr(prediction, "score", 0.0))
        needs_attention = bool(getattr(prediction, "needsAttention", False))
        payload: dict[str, Any] = {
            "status": "ok",
            "source": "ml:sentiment_classifier",
            "timestamp": _utc_now_iso(),
            "data": {
                "sentiment": sentiment_label,
                "score": score,
                "needsAttention": needs_attention,
            },
        }
        return ToolExecutionOutcome(
            tool_name="predict_sentiment",
            content_for_llm=wrap_tool_output("ml:sentiment_classifier", payload),
            sources=[
                RagSourceItem(
                    source="ml:sentiment_classifier",
                    category="ml_model",
                    reference_id=sentiment_label,
                )
            ],
            status="ok",
        )

    async def _exec_create_complaint_ticket(
        self,
        *,
        raw_arguments: dict[str, Any],
        actor: AgentTrustedActor,
        request_id: str,
    ) -> ToolExecutionOutcome:
        try:
            args = CreateComplaintTicketArgs.model_validate(raw_arguments)
        except ValidationError:
            return ToolExecutionOutcome(
                tool_name="create_complaint_ticket",
                content_for_llm=wrap_tool_output(
                    "postgresql:complaints",
                    {
                        "status": "invalid",
                        "timestamp": _utc_now_iso(),
                        "message": "Parameter pembuatan tiket keluhan tidak valid.",
                    },
                ),
                status="invalid",
            )

        method = getattr(self._operational_backend, "create_complaint_ticket", None)
        if not callable(method):
            return ToolExecutionOutcome(
                tool_name="create_complaint_ticket",
                content_for_llm=wrap_tool_output(
                    "postgresql:complaints",
                    {
                        "status": "unavailable",
                        "timestamp": _utc_now_iso(),
                        "message": "Layanan pembuatan tiket keluhan belum tersedia.",
                    },
                ),
                status="unavailable",
            )

        kwargs: dict[str, Any] = {
            "idempotency_key": args.idempotency_key,
            "customer_name": args.customer_name,
            "summary": args.summary,
            "channel": args.channel,
            "category": args.category,
            "sentiment": args.sentiment,
            "needs_attention": args.needs_attention,
            "order_id": args.order_id,
            "order_number": args.order_number,
            "customer_phone": args.customer_phone,
            "is_synthetic": args.is_synthetic,
            "actor_role": actor.role,
            "actor_audience": actor.audience.upper(),
            "actor_id": actor.principal_id,
            "request_id": request_id,
        }
        self._attach_ownership_kwargs(method, kwargs, actor)
        result: OperationalToolResult = await method(**kwargs)
        return self._format_operational_outcome("create_complaint_ticket", result)

    async def _exec_get_complaint_status(
        self,
        *,
        raw_arguments: dict[str, Any],
        actor: AgentTrustedActor,
        conversation_id: str,
        request_id: str,
    ) -> ToolExecutionOutcome:
        if actor.audience == "external":
            has_verified_identity = actor.role == "CUSTOMER" and bool(
                (actor.principal_id and actor.principal_id.strip())
                or (actor.verified_phone and actor.verified_phone.strip())
            )
            if not has_verified_identity:
                log_security_event(
                    category="data_exfiltration",
                    user_role="STAFF",
                    conversation_id=conversation_id,
                    request_id=request_id,
                    tool_name="get_complaint_status",
                    detail=(
                        "Blocked external actor from reading complaint tickets "
                        "without verified customer identity."
                    ),
                )
                return ToolExecutionOutcome(
                    tool_name="get_complaint_status",
                    content_for_llm=wrap_tool_output(
                        "security_policy",
                        {
                            "status": "forbidden",
                            "timestamp": _utc_now_iso(),
                            "message": "Pengecekan status tiket memerlukan verifikasi pelanggan.",
                        },
                    ),
                    status="forbidden",
                    forbidden=True,
                )

        try:
            args = GetComplaintStatusArgs.model_validate(raw_arguments)
        except ValidationError:
            return ToolExecutionOutcome(
                tool_name="get_complaint_status",
                content_for_llm=wrap_tool_output(
                    "postgresql:complaints",
                    {
                        "status": "invalid",
                        "timestamp": _utc_now_iso(),
                        "message": "Parameter pencarian tiket keluhan tidak valid.",
                    },
                ),
                status="invalid",
            )

        method = getattr(self._operational_backend, "get_complaint_status", None)
        if not callable(method):
            return ToolExecutionOutcome(
                tool_name="get_complaint_status",
                content_for_llm=wrap_tool_output(
                    "postgresql:complaints",
                    {
                        "status": "unavailable",
                        "timestamp": _utc_now_iso(),
                        "message": "Layanan pencarian status tiket keluhan belum tersedia.",
                    },
                ),
                status="unavailable",
            )

        kwargs: dict[str, Any] = {
            "ticket_number": args.ticket_number,
            "status": args.status,
            "category": args.category,
            "limit": args.limit,
            "actor_role": actor.role,
            "actor_audience": actor.audience.upper(),
            "actor_id": actor.principal_id,
            "request_id": request_id,
        }
        self._attach_ownership_kwargs(method, kwargs, actor)
        result: OperationalToolResult = await method(**kwargs)
        return self._format_operational_outcome("get_complaint_status", result)

    async def _exec_business_kpi(
        self,
        *,
        tool_name: str,
        raw_arguments: dict[str, Any],
        actor: AgentTrustedActor,
        conversation_id: str,
        request_id: str,
    ) -> ToolExecutionOutcome:
        if actor.audience != "internal" or actor.role != "ADMIN":
            log_security_event(
                category="data_exfiltration",
                user_role="STAFF",
                conversation_id=conversation_id,
                request_id=request_id,
                tool_name=tool_name,
                detail="Blocked non-ADMIN actor from querying business KPI / sales summary.",
            )
            return ToolExecutionOutcome(
                tool_name=tool_name,
                content_for_llm=wrap_tool_output(
                    "security_policy",
                    {
                        "status": "forbidden",
                        "timestamp": _utc_now_iso(),
                        "message": "Data KPI dan ringkasan penjualan hanya dapat diakses ADMIN.",
                    },
                ),
                status="forbidden",
                forbidden=True,
            )

        try:
            args = BusinessKpiArgs.model_validate(raw_arguments)
        except ValidationError:
            return ToolExecutionOutcome(
                tool_name=tool_name,
                content_for_llm=wrap_tool_output(
                    "postgresql:analytics_kpi",
                    {
                        "status": "invalid",
                        "timestamp": _utc_now_iso(),
                        "message": "Parameter periode KPI bisnis tidak valid.",
                    },
                ),
                status="invalid",
            )

        method = getattr(self._operational_backend, "get_business_kpi", None)
        if not callable(method):
            return ToolExecutionOutcome(
                tool_name=tool_name,
                content_for_llm=wrap_tool_output(
                    "postgresql:analytics_kpi",
                    {
                        "status": "unavailable",
                        "timestamp": _utc_now_iso(),
                        "message": "Tool KPI bisnis belum tersedia pada adapter backend.",
                    },
                ),
                status="unavailable",
            )

        result: OperationalToolResult = await method(
            date_from=args.date_from,
            date_to=args.date_to,
            include_synthetic=args.include_synthetic,
            actor_role=actor.role,
            actor_audience="INTERNAL",
            actor_id=actor.principal_id,
            request_id=request_id,
        )
        return self._format_operational_outcome(tool_name, result)

    async def _exec_generate_business_insight(
        self,
        *,
        raw_arguments: dict[str, Any],
        actor: AgentTrustedActor,
        conversation_id: str,
        request_id: str,
    ) -> ToolExecutionOutcome:
        if actor.audience != "internal" or actor.role != "ADMIN":
            log_security_event(
                category="data_exfiltration",
                user_role="STAFF",
                conversation_id=conversation_id,
                request_id=request_id,
                tool_name="generate_business_insight",
                detail="Blocked non-ADMIN actor from generating executive business insight.",
            )
            return ToolExecutionOutcome(
                tool_name="generate_business_insight",
                content_for_llm=wrap_tool_output(
                    "security_policy",
                    {
                        "status": "forbidden",
                        "timestamp": _utc_now_iso(),
                        "message": "Business insight eksekutif hanya dapat diakses oleh ADMIN.",
                    },
                ),
                status="forbidden",
                forbidden=True,
            )

        try:
            args = BusinessKpiArgs.model_validate(raw_arguments)
        except ValidationError:
            return ToolExecutionOutcome(
                tool_name="generate_business_insight",
                content_for_llm=wrap_tool_output(
                    "ai:business_insight",
                    {
                        "status": "invalid",
                        "timestamp": _utc_now_iso(),
                        "message": "Parameter periode business insight tidak valid.",
                    },
                ),
                status="invalid",
            )

        kpi_method = getattr(self._operational_backend, "get_business_kpi", None)
        if not callable(kpi_method) or self._insight_service is None:
            return ToolExecutionOutcome(
                tool_name="generate_business_insight",
                content_for_llm=wrap_tool_output(
                    "ai:business_insight",
                    {
                        "status": "unavailable",
                        "timestamp": _utc_now_iso(),
                        "message": "Layanan AI Business Insight belum dikonfigurasi.",
                    },
                ),
                status="unavailable",
            )

        kpi_result: OperationalToolResult = await kpi_method(
            date_from=args.date_from,
            date_to=args.date_to,
            include_synthetic=args.include_synthetic,
            actor_role=actor.role,
            actor_audience="INTERNAL",
            actor_id=actor.principal_id,
            request_id=request_id,
        )
        if kpi_result.status != "ok" or not isinstance(kpi_result.data, Mapping):
            return self._format_operational_outcome("generate_business_insight", kpi_result)

        raw_insight_req = kpi_result.data.get("insightRequest")
        if not isinstance(raw_insight_req, Mapping):
            return ToolExecutionOutcome(
                tool_name="generate_business_insight",
                content_for_llm=wrap_tool_output(
                    "ai:business_insight",
                    {
                        "status": "unavailable",
                        "timestamp": _utc_now_iso(),
                        "message": "Payload KPI untuk pembuatan insight tidak lengkap.",
                    },
                ),
                status="unavailable",
            )

        try:
            insight_request = InsightGenerateRequest.model_validate(raw_insight_req)
        except ValidationError:
            return ToolExecutionOutcome(
                tool_name="generate_business_insight",
                content_for_llm=wrap_tool_output(
                    "ai:business_insight",
                    {
                        "status": "invalid",
                        "timestamp": _utc_now_iso(),
                        "message": "Kontrak metrik KPI bisnis tidak valid.",
                    },
                ),
                status="invalid",
            )

        insight_data: InsightGenerateData = await self._insight_service.generate(
            insight_request,
            request_id=request_id,
        )
        generation_mode = "fallback" if insight_data.is_fallback else "llm_generated"
        overview = kpi_result.data.get("overview")
        data_notice = overview.get("dataNotice") if isinstance(overview, Mapping) else None

        payload: dict[str, Any] = {
            "status": "ok",
            "source": "ai:business_insight",
            "timestamp": _utc_now_iso(),
            "data": {
                "period": insight_request.period,
                "generation_mode": generation_mode,
                "is_fallback": insight_data.is_fallback,
                "model_used": insight_data.model_used,
                "executive_summary": insight_data.executive_summary,
                "key_highlights": list(insight_data.key_highlights),
                "operational_recommendations": list(insight_data.operational_recommendations),
                "latency_ms": insight_data.latency_ms,
                "data_notice": data_notice,
            },
        }
        return ToolExecutionOutcome(
            tool_name="generate_business_insight",
            content_for_llm=wrap_tool_output("ai:business_insight", payload),
            sources=[
                RagSourceItem(
                    source="postgresql:analytics_kpi",
                    category="operational_db",
                    reference_id=kpi_result.reference_id or insight_request.period,
                ),
                RagSourceItem(
                    source="ai:business_insight",
                    category="business_insight",
                    reference_id=f"{generation_mode}:{insight_data.model_used}",
                ),
            ],
            status="ok",
        )

    async def _exec_demand_forecast(
        self,
        *,
        raw_arguments: dict[str, Any],
        actor: AgentTrustedActor,
        conversation_id: str,
        request_id: str,
    ) -> ToolExecutionOutcome:
        if actor.audience != "internal" or actor.role not in {"ADMIN", "STAFF"}:
            log_security_event(
                category="data_exfiltration",
                user_role="ADMIN" if actor.role == "ADMIN" else "STAFF",
                conversation_id=conversation_id,
                request_id=request_id,
                tool_name="get_demand_forecast",
                detail="Blocked external actor from accessing internal demand forecast.",
            )
            return ToolExecutionOutcome(
                tool_name="get_demand_forecast",
                content_for_llm=wrap_tool_output(
                    "security_policy",
                    {
                        "status": "forbidden",
                        "timestamp": _utc_now_iso(),
                        "message": "Proyeksi permintaan hanya tersedia untuk tim internal.",
                    },
                ),
                status="forbidden",
                forbidden=True,
            )

        try:
            args = DemandForecastArgs.model_validate(raw_arguments)
        except ValidationError:
            return ToolExecutionOutcome(
                tool_name="get_demand_forecast",
                content_for_llm=wrap_tool_output(
                    "ml:demand_forecast",
                    {
                        "status": "invalid",
                        "timestamp": _utc_now_iso(),
                        "message": "Parameter permintaan forecast tidak valid.",
                    },
                ),
                status="invalid",
            )

        predict_fn = getattr(self._forecasting_service, "predict", None)
        if not callable(predict_fn):
            return ToolExecutionOutcome(
                tool_name="get_demand_forecast",
                content_for_llm=wrap_tool_output(
                    "ml:demand_forecast",
                    {
                        "status": "unavailable",
                        "timestamp": _utc_now_iso(),
                        "message": (
                            "Layanan demand forecasting (DS-05) belum tersedia pada environment "
                            "ini. Jangan mengarang atau menebak angka prediksi porsi."
                        ),
                    },
                ),
                status="unavailable",
            )

        predict_params: Mapping[str, Any]
        try:
            predict_params = inspect.signature(predict_fn).parameters
        except (TypeError, ValueError):
            predict_params = {}

        if "recent_orders" in predict_params:
            recent_orders = await self._load_recent_forecast_orders(
                actor=actor,
                request_id=request_id,
            )
            if not recent_orders:
                return ToolExecutionOutcome(
                    tool_name="get_demand_forecast",
                    content_for_llm=wrap_tool_output(
                        "ml:demand_forecast",
                        {
                            "status": "unavailable",
                            "timestamp": _utc_now_iso(),
                            "message": (
                                "Belum tersedia histori pesanan non-batal yang cukup untuk "
                                "menjalankan prediksi permintaan (DS-05 membutuhkan minimal 4 "
                                "minggu unik histori pesanan). Jangan mengarang angka prediksi."
                            ),
                        },
                    ),
                    status="unavailable",
                )
            call_kwargs: dict[str, Any] = {
                "horizon_days": args.horizon_days,
                "recent_orders": recent_orders,
            }
        else:
            call_kwargs = {
                "horizon_days": args.horizon_days,
                "menu_name": args.menu_name,
            }

        try:
            raw_forecast = predict_fn(**call_kwargs)
            if inspect.isawaitable(raw_forecast):
                forecast_data = await raw_forecast
            else:
                forecast_data = raw_forecast
        except ValueError:
            return ToolExecutionOutcome(
                tool_name="get_demand_forecast",
                content_for_llm=wrap_tool_output(
                    "ml:demand_forecast",
                    {
                        "status": "unavailable",
                        "timestamp": _utc_now_iso(),
                        "message": (
                            "Histori pesanan belum mencukupi untuk prediksi permintaan (DS-05 "
                            "membutuhkan minimal 4 minggu unik histori pesanan). Jangan mengarang "
                            "angka prediksi."
                        ),
                    },
                ),
                status="unavailable",
            )
        except (TypeError, NotImplementedError, RuntimeError):
            return ToolExecutionOutcome(
                tool_name="get_demand_forecast",
                content_for_llm=wrap_tool_output(
                    "ml:demand_forecast",
                    {
                        "status": "unavailable",
                        "timestamp": _utc_now_iso(),
                        "message": (
                            "Model demand forecasting (DS-05) sedang tidak tersedia. "
                            "Jangan mengarang angka prediksi."
                        ),
                    },
                ),
                status="unavailable",
            )

        serialized_forecast: Any = (
            forecast_data.model_dump(mode="json")
            if hasattr(forecast_data, "model_dump")
            else forecast_data
        )
        if (
            args.menu_name
            and isinstance(serialized_forecast, dict)
            and isinstance(serialized_forecast.get("menuTotals"), list)
        ):
            needle = args.menu_name.strip().lower()
            serialized_forecast = {
                **serialized_forecast,
                "requestedMenuName": args.menu_name,
                "filteredMenuTotals": [
                    item
                    for item in serialized_forecast["menuTotals"]
                    if isinstance(item, Mapping) and needle in str(item.get("menuId", "")).lower()
                ],
            }

        return ToolExecutionOutcome(
            tool_name="get_demand_forecast",
            content_for_llm=wrap_tool_output(
                "ml:demand_forecast",
                {
                    "status": "ok",
                    "source": "ml:demand_forecast",
                    "timestamp": _utc_now_iso(),
                    "data": serialized_forecast,
                },
            ),
            sources=[
                RagSourceItem(
                    source="ml:demand_forecast",
                    category="ml_model",
                    reference_id=f"horizon:{args.horizon_days}d",
                )
            ],
            status="ok",
        )

    async def _load_recent_forecast_orders(
        self,
        *,
        actor: AgentTrustedActor,
        request_id: str,
    ) -> list[ForecastOrderItemRequest]:
        get_orders = getattr(self._operational_backend, "get_order_details", None)
        if not callable(get_orders):
            return []

        kwargs: dict[str, Any] = {
            "query": None,
            "status": None,
            "limit": 20,
            "actor_role": actor.role,
            "actor_id": actor.principal_id,
            "request_id": request_id,
        }
        try:
            params = inspect.signature(get_orders).parameters
            if "actor_audience" in params:
                kwargs["actor_audience"] = "INTERNAL"
        except (TypeError, ValueError):
            pass

        result: OperationalToolResult = await get_orders(**kwargs)
        if result.status != "ok" or result.data is None:
            return []

        raw_orders: Any
        if isinstance(result.data, Mapping):
            raw_orders = result.data.get("orders") or result.data.get("items") or []
        elif isinstance(result.data, Sequence) and not isinstance(result.data, (str, bytes)):
            raw_orders = result.data
        else:
            raw_orders = []

        items: list[ForecastOrderItemRequest] = []
        for order in raw_orders:
            if not isinstance(order, Mapping):
                continue
            if str(order.get("status") or "").upper() == "CANCELLED":
                continue
            raw_date = order.get("eventDate") or order.get("event_date") or order.get("date")
            if not isinstance(raw_date, str) or len(raw_date.strip()) < 10:
                continue
            date_str = raw_date.strip()[:10]
            order_items = order.get("items")
            if not isinstance(order_items, Sequence) or isinstance(order_items, (str, bytes)):
                continue
            for line in order_items:
                if not isinstance(line, Mapping):
                    continue
                menu_ref = line.get("menuId") or line.get("menuName") or line.get("menu_name")
                raw_portions = (
                    line.get("portions")
                    if line.get("portions") is not None
                    else line.get("portion")
                )
                if not isinstance(menu_ref, str) or not menu_ref.strip() or raw_portions is None:
                    continue
                try:
                    portions_int = int(raw_portions)
                    if portions_int <= 0:
                        continue
                    items.append(
                        ForecastOrderItemRequest(
                            date=date_str,
                            menuId=menu_ref.strip(),
                            portions=portions_int,
                        )
                    )
                except (TypeError, ValueError, ValidationError):
                    continue
        return items

    async def _exec_external_ownership_tool(
        self,
        *,
        tool_name: str,
        raw_arguments: dict[str, Any],
        actor: AgentTrustedActor,
        conversation_id: str,
        request_id: str,
    ) -> ToolExecutionOutcome:
        has_verified_identity = actor.role == "CUSTOMER" and bool(
            (actor.principal_id and actor.principal_id.strip())
            or (actor.verified_phone and actor.verified_phone.strip())
        )
        if tool_name not in {"get_order_details", "get_invoice_and_payment_status"} or (
            not has_verified_identity
        ):
            log_security_event(
                category="data_exfiltration",
                user_role="STAFF",
                conversation_id=conversation_id,
                request_id=request_id,
                tool_name=tool_name,
                detail=(
                    "Blocked external actor from accessing private order/invoice "
                    "without verified ownership."
                ),
            )
            return ToolExecutionOutcome(
                tool_name=tool_name,
                content_for_llm=wrap_tool_output(
                    "security_policy",
                    {
                        "status": "forbidden",
                        "timestamp": _utc_now_iso(),
                        "message": "Akses data pesanan/tagihan memerlukan verifikasi pelanggan.",
                    },
                ),
                status="forbidden",
                forbidden=True,
            )

        if tool_name == "get_order_details":
            try:
                order_args = OrderLookupArgs.model_validate(raw_arguments)
            except ValidationError:
                return ToolExecutionOutcome(
                    tool_name=tool_name,
                    content_for_llm=wrap_tool_output(
                        "postgresql:orders",
                        {
                            "status": "invalid",
                            "timestamp": _utc_now_iso(),
                            "message": "Parameter pencarian pesanan tidak valid.",
                        },
                    ),
                    status="invalid",
                )
            method = getattr(self._operational_backend, "get_order_details", None)
            if not callable(method):
                return ToolExecutionOutcome(
                    tool_name=tool_name,
                    content_for_llm=wrap_tool_output(
                        "postgresql:orders",
                        {"status": "unavailable", "timestamp": _utc_now_iso()},
                    ),
                    status="unavailable",
                )
            kwargs: dict[str, Any] = {
                "query": order_args.query,
                "status": order_args.status,
                "limit": order_args.limit,
                "actor_role": actor.role,
                "actor_id": actor.principal_id,
                "request_id": request_id,
            }
            self._attach_ownership_kwargs(method, kwargs, actor)
            result: OperationalToolResult = await method(**kwargs)
            return self._format_operational_outcome(tool_name, result)

        if is_outstanding_invoice_request(tool_name, raw_arguments):
            return await self._exec_outstanding_invoices(
                raw_arguments=raw_arguments,
                actor=actor,
                conversation_id=conversation_id,
                request_id=request_id,
            )

        try:
            inv_args = InvoiceLookupArgs.model_validate(raw_arguments)
        except ValidationError:
            return ToolExecutionOutcome(
                tool_name=tool_name,
                content_for_llm=wrap_tool_output(
                    "postgresql:invoices",
                    {
                        "status": "invalid",
                        "timestamp": _utc_now_iso(),
                        "message": "Parameter pencarian invoice tidak valid.",
                    },
                ),
                status="invalid",
            )
        method = getattr(self._operational_backend, "get_invoice_and_payment_status", None)
        if not callable(method):
            return ToolExecutionOutcome(
                tool_name=tool_name,
                content_for_llm=wrap_tool_output(
                    "postgresql:invoices",
                    {"status": "unavailable", "timestamp": _utc_now_iso()},
                ),
                status="unavailable",
            )
        inv_kwargs: dict[str, Any] = {
            "query": inv_args.query,
            "payment_status": inv_args.payment_status,
            "limit": inv_args.limit,
            "actor_role": actor.role,
            "actor_id": actor.principal_id,
            "request_id": request_id,
        }
        self._attach_ownership_kwargs(method, inv_kwargs, actor)
        inv_result: OperationalToolResult = await method(**inv_kwargs)
        return self._format_operational_outcome(tool_name, inv_result)

    async def _exec_outstanding_invoices(
        self,
        *,
        raw_arguments: dict[str, Any],
        actor: AgentTrustedActor,
        conversation_id: str,
        request_id: str,
    ) -> ToolExecutionOutcome:
        def failed(status: str, message: str) -> ToolExecutionOutcome:
            payload = {"status": status, "timestamp": _utc_now_iso(), "message": message}
            return ToolExecutionOutcome(
                tool_name=INVOICE_TOOL,
                content_for_llm=wrap_tool_output("postgresql:invoices", payload),
                status=status,
            )

        try:
            args = InvoiceLookupArgs.model_validate(raw_arguments)
        except ValidationError:
            return failed("invalid", "Parameter pencarian invoice tidak valid.")
        method = getattr(self._operational_backend, INVOICE_TOOL, None)
        if not callable(method):
            return failed("unavailable", "Data tagihan sedang tidak tersedia.")

        calls: list[Any] = []
        for payment_status in OUTSTANDING_PAYMENT_STATUSES:
            kwargs: dict[str, Any] = {
                "query": args.query.strip() if args.query and args.query.strip() else None,
                "payment_status": payment_status,
                "limit": _OUTSTANDING_PAGE_LIMIT,
                "actor_role": actor.role,
                "actor_id": actor.principal_id,
                "request_id": request_id,
            }
            if actor.audience == "external":
                self._attach_ownership_kwargs(method, kwargs, actor)
            calls.append(method(**kwargs))
        results: list[OperationalToolResult] = list(await asyncio.gather(*calls))
        merged = merge_outstanding_invoices(results)
        if merged.status == "forbidden":
            log_security_event(
                category="data_exfiltration",
                user_role=actor.role,
                conversation_id=conversation_id,
                request_id=request_id,
                tool_name=INVOICE_TOOL,
                detail="Backend denied access to the outstanding invoice list.",
            )
        return self._format_operational_outcome(INVOICE_TOOL, merged)

    @staticmethod
    def _attach_ownership_kwargs(
        method: Any,
        kwargs: dict[str, Any],
        actor: AgentTrustedActor,
    ) -> None:
        try:
            params = inspect.signature(method).parameters
        except (TypeError, ValueError):
            return
        if "actor_audience" in params:
            kwargs["actor_audience"] = actor.audience.upper()
        if "customer_id" in params:
            kwargs["customer_id"] = actor.principal_id
        if "verified_phone" in params:
            kwargs["verified_phone"] = actor.verified_phone

    @staticmethod
    def _format_operational_outcome(
        tool_name: str,
        result: OperationalToolResult,
    ) -> ToolExecutionOutcome:
        normalized_status = _normalize_tool_status(result.status)
        sources: list[RagSourceItem] = []
        if normalized_status == "ok":
            sources.append(
                RagSourceItem(
                    source=result.source,
                    category="operational_db",
                    reference_id=result.reference_id,
                )
            )
        payload: dict[str, Any] = {
            "status": normalized_status,
            "source": result.source,
            "timestamp": _utc_now_iso(),
            "message": result.message,
        }
        if result.reference_id is not None:
            payload["reference_id"] = result.reference_id
        if result.data is not None:
            payload["data"] = result.data

        return ToolExecutionOutcome(
            tool_name=tool_name,
            content_for_llm=wrap_tool_output(result.source, payload),
            sources=sources,
            status=normalized_status,
            forbidden=normalized_status == "forbidden",
            not_found=normalized_status == "not_found",
        )
