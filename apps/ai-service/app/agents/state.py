from __future__ import annotations

from typing import Any, Protocol, TypedDict

from pydantic import BaseModel, ConfigDict, Field

from app.contracts import (
    ActiveWorkflowState,
    AgentAudience,
    AgentChannel,
    AgentRoute,
    AgentStatus,
    AgentTrustedActor,
    EntityScalar,
    IntentPredictData,
    RagChatHistoryItem,
    RagSourceItem,
    SpecializedAgentId,
)
from app.rag.schemas import ToolCallRequest


class ToolResultRecord(BaseModel):
    """Compact non-PII record of one scoped tool invocation inside the V2 harness."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    tool_name: str
    status: str
    source: str | None = None
    reference_id: str | None = None
    forbidden: bool = False
    not_found: bool = False


class RouteDecision(BaseModel):
    """Deterministic output produced by the role-aware router before execution."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    route: AgentRoute
    agent_id: SpecializedAgentId | None = None
    reason: str
    override_reason: str | None = None
    selected_skills: list[str] = Field(default_factory=list)
    allowed_tools: list[str] = Field(default_factory=list)
    status: AgentStatus = "completed"


class IntentClassifierPort(Protocol):
    """Port for the AI-10 six-class intent classifier consumed by the V2 router."""

    async def predict(self, text: str) -> IntentPredictData: ...


class AgentState(TypedDict, total=False):
    """Typed LangGraph / state-machine state flowing through the AI V2 shared harness."""

    request_id: str
    trace_id: str
    session_id: str
    channel: AgentChannel
    actor: AgentTrustedActor
    audience: AgentAudience
    permissions: list[str]
    message: str
    history: list[RagChatHistoryItem]
    active_workflow: ActiveWorkflowState | None
    verified_entities: dict[str, EntityScalar]
    resolved_text: str
    context_summary: str
    intent_prediction: IntentPredictData | None
    route: AgentRoute
    route_reason: str
    override_reason: str | None
    agent_id: SpecializedAgentId | None
    selected_skills: list[str]
    allowed_tools: list[str]
    messages: list[dict[str, Any]]
    prompt_hash: str | None
    reply_profile: str | None
    reply_truncated: bool
    pending_tool_calls: list[ToolCallRequest]
    tools_called: list[str]
    tool_results: list[ToolResultRecord]
    sources: list[RagSourceItem]
    tokens_used: int
    iteration_count: int
    max_iterations: int
    pending_confirmation: dict[str, EntityScalar] | None
    status: AgentStatus
    is_fallback: bool
    security_blocked: bool
    any_forbidden: bool
    any_found: bool
    any_not_found: bool
    final_reply: str | None
    started_at: float
    deadline: float
