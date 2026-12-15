from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from app.contracts import AgentTrustedActor, RagUserRole
from app.rag.guardrails import log_security_event, wrap_tool_output
from app.rag.schemas import AgentContext
from app.rag.tools import ALLOWED_TOOL_NAMES, ToolExecutionOutcome, ToolRegistry


class ScopedToolExecutor:
    """Defense-in-depth wrapper over ToolRegistry enforcing per-route tool allowlists & audience."""

    def __init__(self, tool_registry: ToolRegistry) -> None:
        self._registry = tool_registry

    @property
    def registered_tools(self) -> frozenset[str]:
        return ALLOWED_TOOL_NAMES

    def openai_tool_schemas(self, allowed_tools: Sequence[str]) -> list[dict[str, Any]]:
        """Export OpenAI tool schemas strictly filtered to the caller's allowed_tools."""
        allowed_set = frozenset(allowed_tools)
        if not allowed_set:
            return []
        return [
            schema
            for schema in self._registry.openai_tool_schemas()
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
        """Execute a tool only when authorized by route allowlist, audience, and backend RBAC."""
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
                        "message": "Tool tidak diizinkan untuk agen atau peran ini.",
                    },
                ),
                status="forbidden",
                forbidden=True,
            )

        if actor.audience == "external":
            if tool_name != "search_catering_knowledge":
                log_security_event(
                    category="data_exfiltration",
                    user_role="STAFF",
                    conversation_id=conversation_id,
                    request_id=request_id,
                    tool_name=tool_name,
                    detail="Blocked external actor from invoking internal backend tool.",
                )
                return ToolExecutionOutcome(
                    tool_name=tool_name,
                    content_for_llm=wrap_tool_output(
                        "security_policy",
                        {
                            "status": "forbidden",
                            "message": "Akses data internal tidak diizinkan untuk pelanggan.",
                        },
                    ),
                    status="forbidden",
                    forbidden=True,
                )

            requested_category = str(raw_arguments.get("category") or "").strip().lower()
            if requested_category == "sop":
                log_security_event(
                    category="data_exfiltration",
                    user_role="STAFF",
                    conversation_id=conversation_id,
                    request_id=request_id,
                    tool_name=tool_name,
                    detail="Blocked external actor from querying internal SOP category.",
                )
                return ToolExecutionOutcome(
                    tool_name=tool_name,
                    content_for_llm=wrap_tool_output(
                        "security_policy",
                        {
                            "status": "forbidden",
                            "message": "Dokumen SOP internal tidak tersedia untuk pelanggan.",
                        },
                    ),
                    status="forbidden",
                    forbidden=True,
                )

        rag_role: RagUserRole = "ADMIN" if actor.role == "ADMIN" else "STAFF"
        context = AgentContext(
            conversation_id=conversation_id,
            user_role=rag_role,
            user_id=actor.principal_id,
            request_id=request_id,
            history=[],
        )
        return await self._registry.execute(tool_name, raw_arguments, context)
