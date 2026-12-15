from __future__ import annotations

import inspect
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any, Final

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from app.contracts import AgentTrustedActor, RagSourceItem, RagUserRole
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
    }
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
    min_dp_percentage: int = Field(default=60, ge=1, le=100)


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
        ]
        return [
            schema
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
        audit_role: RagUserRole = "ADMIN" if actor.role == "ADMIN" else "STAFF"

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

        for value in raw_arguments.values():
            if isinstance(value, str):
                verdict = detect_input_guardrail(value)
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

        if actor.audience == "external":
            return await self._exec_external_ownership_tool(
                tool_name=tool_name,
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
            min_dp_percentage=args.min_dp_percentage,
            actor_role=actor.role,
            actor_audience=actor.audience.upper(),
            actor_id=actor.principal_id,
            request_id=request_id,
        )
        return self._format_operational_outcome("calculate_order_estimate", result)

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
