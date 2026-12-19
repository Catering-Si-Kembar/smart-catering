from __future__ import annotations

import importlib
import json
import logging
import re
import time
from collections.abc import Callable, Mapping, Sequence
from datetime import datetime, timedelta, timezone
from typing import Any, Final

from app.agents.configs import get_agent_config
from app.agents.handlers import (
    EXTERNAL_TOOL_FORBIDDEN_REPLY,
    build_access_denied_reply,
    build_clarification_reply,
    build_general_reply,
    build_rejection_reply,
)
from app.agents.llm_router import LLMIntentDisambiguator
from app.agents.policy import PolicyEngine
from app.agents.prompts import build_layered_prompt, build_specialized_agent_messages
from app.agents.router import (
    COMPLAINT_DRAFT_PAUSED_KEY,
    DeterministicRoleAwareRouter,
    is_workflow_expired,
    resolve_context,
)
from app.agents.state import AgentState, IntentClassifierPort, ToolResultRecord
from app.agents.tools import ScopedToolExecutor
from app.agents.workflows import COMPLAINT_WORKFLOW_TYPE, ComplaintEscalationWorkflow
from app.contracts import (
    ActiveWorkflowState,
    AgentChatData,
    AgentTrustedActor,
    RagChatHistoryItem,
    RagSourceItem,
)
from app.ml.intent.inference import IntentArtifactMissingError
from app.prompts import ResponseSettings, SkillLayer
from app.rag.guardrails import detect_input_guardrail, log_security_event
from app.rag.ports import (
    LLMClientPort,
    RagConfigurationError,
    RagRateLimitError,
    RagTimeoutError,
    RagUpstreamError,
)
from app.rag.prompts import (
    FALLBACK_RATE_LIMIT_REPLY,
    FALLBACK_UNAVAILABLE_REPLY,
    FORBIDDEN_DATA_REPLY,
    NOT_FOUND_REPLY,
)
from app.rag.schemas import LLMResponse
from app.skills.registry import SkillRegistry

agents_logger = logging.getLogger("smart_catering.ai_service.agents")
_WIB_TZ: Final[timezone] = timezone(timedelta(hours=7))

_BASELINE_AGENT_TOOLS: Final[Mapping[str, tuple[str, ...]]] = {
    "knowledge_agent": ("search_catering_knowledge", "get_menu_catalog"),
    "transaction_agent": ("get_order_details", "get_menu_catalog", "calculate_order_estimate"),
    "operations_agent": (
        "get_order_details",
        "get_production_schedule",
        "calculate_menu_ingredients",
        "get_complaint_status",
        "search_catering_knowledge",
    ),
}

_HONEST_ABSENCE_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b("
    r"tidak\s+ditemukan|belum\s+tersedia|belum\s+ada|tidak\s+ada|kosong|"
    r"tidak\s+tercatat|belum\s+tercatat|tidak\s+tersedia|tidak\s+terdaftar|"
    r"belum\s+terdaftar|tidak\s+memiliki|tidak\s+terdapat|nihil|"
    r"0\s+(?:pesanan|jadwal|tagihan|invoice|data|hasil)"
    r")\b",
    re.IGNORECASE,
)
_CURRENCY_AMOUNT_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\bRp\.?\s*\d[\d.,]*\b",
    re.IGNORECASE,
)
_CATERING_CODE_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(ord|inv)-[0-9a-z]{4,8}-[0-9a-z]{1,6}\b",
    re.IGNORECASE,
)
_ADMIN_ONLY_OPERATIONS_SKILLS: Final[frozenset[str]] = frozenset(
    {
        "sales-analysis",
        "business-insight",
    }
)


def uses_langgraph_runtime() -> bool:
    """Return True when optional extra `rag` (langgraph) is installed."""
    try:
        importlib.import_module("langgraph.graph")
    except ImportError:
        return False
    return True


def _is_honest_not_found_reply(
    reply: str,
    *,
    user_message: str,
    history_texts: Sequence[str],
) -> bool:
    stripped = reply.strip()
    if not stripped or not _HONEST_ABSENCE_PATTERN.search(stripped):
        return False
    known_context = " ".join([user_message, *history_texts]).lower()
    normalized_context = re.sub(r"\s+", "", known_context)
    for amount_match in _CURRENCY_AMOUNT_PATTERN.finditer(stripped):
        normalized_amount = re.sub(r"\s+", "", amount_match.group(0).lower())
        if normalized_amount not in normalized_context:
            return False
    for code_match in _CATERING_CODE_PATTERN.finditer(stripped):
        if code_match.group(0).lower() not in known_context:
            return False
    return True


# Below this many seconds left, a retry would only end in the timeout fallback.
FINAL_ANSWER_RETRY_MIN_SECONDS: Final[float] = 3.0
FINAL_ANSWER_INSTRUCTION: Final[str] = (
    "Batas pemanggilan alat sudah tercapai. Jangan memanggil alat lagi. Tulis sekarang jawaban "
    "akhir untuk pengguna dalam bahasa Indonesia, hanya berdasarkan hasil alat di atas. Bila "
    "datanya belum cukup, sebutkan apa yang sudah diketahui dan tanyakan satu hal yang kurang."
)
_SENTENCE_END_RE: Final[re.Pattern[str]] = re.compile(r"[.!?](?=\s|$)")


def trim_truncated_reply(text: str) -> str:
    """Cut a reply that hit the token limit back to its last complete paragraph or sentence.

    A half-written table row or sentence reads as broken to a customer. The text is returned
    unchanged when no complete part is left.
    """
    stripped = text.rstrip()
    paragraph_end = stripped.rfind("\n\n")
    if paragraph_end >= len(stripped) * 0.3:
        return stripped[:paragraph_end].rstrip()
    sentence_ends = list(_SENTENCE_END_RE.finditer(stripped))
    if sentence_ends:
        return stripped[: sentence_ends[-1].end()].rstrip()
    return stripped


class SharedAgentHarness:
    """Single reusable LangGraph harness backing all 4 specialized AI V2 agents."""

    def __init__(
        self,
        *,
        intent_classifier: IntentClassifierPort,
        router: DeterministicRoleAwareRouter,
        tool_executor: ScopedToolExecutor,
        llm_client: LLMClientPort,
        skill_registry: SkillRegistry | None = None,
        policy_engine: PolicyEngine | None = None,
        complaint_workflow: ComplaintEscalationWorkflow | None = None,
        llm_disambiguator: LLMIntentDisambiguator | None = None,
        timeout_seconds: float = 15.0,
        max_tool_iterations: int = 3,
        max_skill_budget_chars: int = 4800,
        now_fn: Callable[[], datetime] | None = None,
        response_settings: ResponseSettings | None = None,
    ) -> None:
        self._intent_classifier = intent_classifier
        self._router = router
        self._tool_executor = tool_executor
        self._llm_client = llm_client
        self._skill_registry = skill_registry if skill_registry is not None else SkillRegistry()
        self._policy_engine = policy_engine if policy_engine is not None else PolicyEngine()
        self._complaint_workflow = (
            complaint_workflow
            if complaint_workflow is not None
            else ComplaintEscalationWorkflow(tool_executor=tool_executor, now_fn=now_fn)
        )
        self._llm_disambiguator = llm_disambiguator
        self._timeout_seconds = timeout_seconds
        self._max_tool_iterations = max_tool_iterations
        self._max_skill_budget_chars = max_skill_budget_chars
        self._now_fn = now_fn
        self._response_settings = response_settings or ResponseSettings()
        self._compiled_graph: Any = self._build_langgraph()

    def _build_langgraph(self) -> Any:
        try:
            lg_graph = importlib.import_module("langgraph.graph")
        except ImportError:
            return None

        state_graph = lg_graph.StateGraph(AgentState)
        state_graph.add_node("guardrail_check", self._node_guardrail_check)
        state_graph.add_node("resolve_context", self._node_resolve_context)
        state_graph.add_node("classify_intent", self._node_classify_intent)
        state_graph.add_node("authorize_and_route", self._node_authorize_and_route)
        state_graph.add_node("deterministic_handler", self._node_deterministic_handler)
        state_graph.add_node("prepare_agent", self._node_prepare_agent)
        state_graph.add_node("complaint_workflow", self._node_complaint_workflow)
        state_graph.add_node("agent_reason", self._node_agent_reason)
        state_graph.add_node("execute_tools", self._node_execute_tools)
        state_graph.add_node("finalize", self._node_finalize)

        state_graph.add_edge(lg_graph.START, "guardrail_check")
        state_graph.add_conditional_edges(
            "guardrail_check",
            self._route_after_guardrail,
            {"blocked": "deterministic_handler", "continue": "resolve_context"},
        )
        state_graph.add_edge("resolve_context", "classify_intent")
        state_graph.add_conditional_edges(
            "classify_intent",
            self._route_after_classify,
            {"fallback": "deterministic_handler", "continue": "authorize_and_route"},
        )
        state_graph.add_conditional_edges(
            "authorize_and_route",
            self._route_after_authorize,
            {"specialized": "prepare_agent", "deterministic": "deterministic_handler"},
        )
        state_graph.add_edge("deterministic_handler", "finalize")
        state_graph.add_conditional_edges(
            "prepare_agent",
            self._route_after_prepare,
            {
                "done": "finalize",
                "complaint_workflow": "complaint_workflow",
                "reason": "agent_reason",
            },
        )
        state_graph.add_edge("complaint_workflow", "finalize")
        state_graph.add_conditional_edges(
            "agent_reason",
            self._route_after_reason,
            {"call_tools": "execute_tools", "done": "finalize"},
        )
        state_graph.add_conditional_edges(
            "execute_tools",
            self._route_after_tools,
            {"done": "finalize", "continue": "agent_reason"},
        )
        state_graph.add_edge("finalize", lg_graph.END)
        return state_graph.compile()

    async def run(
        self,
        *,
        message: str,
        conversation_id: str,
        actor: AgentTrustedActor,
        request_id: str,
        history: Sequence[RagChatHistoryItem] = (),
        active_workflow: ActiveWorkflowState | None = None,
    ) -> AgentChatData:
        """Execute the V2 routing & specialized agent pipeline end-to-end."""
        started_at = time.perf_counter()
        trace_id = request_id
        initial_state: AgentState = {
            "request_id": request_id,
            "trace_id": trace_id,
            "session_id": conversation_id,
            "channel": actor.channel,
            "actor": actor,
            "audience": actor.audience,
            "permissions": list(actor.permissions),
            "message": message,
            "history": list(history),
            "active_workflow": active_workflow,
            "verified_entities": (
                dict(active_workflow.verified_entities) if active_workflow is not None else {}
            ),
            "resolved_text": message,
            "context_summary": "",
            "intent_prediction": None,
            "route": "clarification",
            "route_reason": "",
            "override_reason": None,
            "agent_id": None,
            "selected_skills": [],
            "allowed_tools": [],
            "messages": [],
            "prompt_hash": None,
            "reply_profile": None,
            "reply_truncated": False,
            "pending_tool_calls": [],
            "tools_called": [],
            "tool_results": [],
            "sources": [],
            "tokens_used": 0,
            "iteration_count": 0,
            "max_iterations": self._max_tool_iterations,
            "pending_confirmation": None,
            "status": "completed",
            "is_fallback": False,
            "security_blocked": False,
            "any_forbidden": False,
            "any_found": False,
            "any_not_found": False,
            "final_reply": None,
            "started_at": started_at,
            "deadline": started_at + self._timeout_seconds,
        }

        if self._compiled_graph is not None:
            final_state: AgentState = await self._compiled_graph.ainvoke(initial_state)
        else:
            final_state = await self._run_fallback_state_machine(initial_state)

        deduped_tools = list(dict.fromkeys(final_state.get("tools_called", [])))
        deduped_sources = self._dedupe_sources(final_state.get("sources", []))
        tokens_total = final_state.get("tokens_used", 0)
        latency_ms = max(0, int(round((time.perf_counter() - started_at) * 1000.0)))
        prediction = final_state.get("intent_prediction")

        result = AgentChatData(
            reply=final_state.get("final_reply") or NOT_FOUND_REPLY,
            route=final_state.get("route", "clarification"),
            agent_id=final_state.get("agent_id"),
            status=final_state.get("status", "completed"),
            intent_prediction=prediction,
            override_reason=final_state.get("override_reason"),
            selected_skills=list(final_state.get("selected_skills", [])),
            allowed_tools=list(final_state.get("allowed_tools", [])),
            tools_called=deduped_tools,
            sources=deduped_sources,
            pending_confirmation=final_state.get("pending_confirmation"),
            tokens_used=tokens_total if tokens_total > 0 else None,
            is_fallback=bool(final_state.get("is_fallback", False)),
            trace_id=trace_id,
        )

        # Structured non-PII observability log (raw message is never logged).
        agents_logger.info(
            json.dumps(
                {
                    "event": "agent_v2_chat_completed",
                    "requestId": request_id,
                    "traceId": trace_id,
                    "audience": actor.audience,
                    "role": actor.role,
                    "channel": actor.channel,
                    "intent": prediction.intent if prediction is not None else None,
                    "confidence": prediction.confidence if prediction is not None else None,
                    "needsClarification": (
                        prediction.needs_clarification if prediction is not None else None
                    ),
                    "modelVersion": prediction.model_version if prediction is not None else None,
                    "route": result.route,
                    "agentId": result.agent_id,
                    "overrideReason": result.override_reason,
                    "status": result.status,
                    "selectedSkills": result.selected_skills,
                    "toolsCalledCount": len(result.tools_called),
                    "sourcesCount": len(result.sources),
                    "tokensUsed": result.tokens_used,
                    "isFallback": result.is_fallback,
                    "promptVersion": self._response_settings.prompt_version,
                    "promptHash": final_state.get("prompt_hash"),
                    "generationProfile": final_state.get("reply_profile"),
                    "replyTruncated": final_state.get("reply_truncated", False),
                    "latencyMs": latency_ms,
                },
                separators=(",", ":"),
            )
        )
        return result

    async def _run_fallback_state_machine(self, state: AgentState) -> AgentState:
        """Pure-Python deterministic state machine mirroring the exact LangGraph topology."""
        current: AgentState = {**state, **(await self._node_guardrail_check(state))}
        if self._route_after_guardrail(current) == "blocked":
            current = {**current, **(await self._node_deterministic_handler(current))}
            return {**current, **(await self._node_finalize(current))}

        current = {**current, **(await self._node_resolve_context(current))}
        current = {**current, **(await self._node_classify_intent(current))}
        if self._route_after_classify(current) == "fallback":
            current = {**current, **(await self._node_deterministic_handler(current))}
            return {**current, **(await self._node_finalize(current))}

        current = {**current, **(await self._node_authorize_and_route(current))}
        if self._route_after_authorize(current) == "deterministic":
            current = {**current, **(await self._node_deterministic_handler(current))}
            return {**current, **(await self._node_finalize(current))}

        current = {**current, **(await self._node_prepare_agent(current))}
        next_step = self._route_after_prepare(current)
        if next_step == "done":
            return {**current, **(await self._node_finalize(current))}
        if next_step == "complaint_workflow":
            current = {**current, **(await self._node_complaint_workflow(current))}
            return {**current, **(await self._node_finalize(current))}

        while True:
            current = {**current, **(await self._node_agent_reason(current))}
            if self._route_after_reason(current) == "done":
                break
            current = {**current, **(await self._node_execute_tools(current))}
            if self._route_after_tools(current) == "done":
                break

        return {**current, **(await self._node_finalize(current))}

    def _log_fallback(
        self,
        *,
        state: AgentState,
        stage: str,
        error_type: str,
        reason: str,
        tool_name: str | None = None,
    ) -> None:
        actor = state["actor"]
        started_at = state.get("started_at", time.perf_counter())
        latency_ms = max(0, int(round((time.perf_counter() - started_at) * 1000.0)))
        payload: dict[str, Any] = {
            "event": "agent_v2_fallback_triggered",
            "requestId": state["request_id"],
            "traceId": state["trace_id"],
            "audience": actor.audience,
            "role": actor.role,
            "agentId": state.get("agent_id"),
            "stage": stage,
            "errorType": error_type,
            "reason": reason[:200],
            "latencyMs": latency_ms,
        }
        if tool_name is not None:
            payload["toolName"] = tool_name
        agents_logger.warning(json.dumps(payload, separators=(",", ":")))

    async def _node_guardrail_check(self, state: AgentState) -> AgentState:
        verdict = detect_input_guardrail(state["message"])
        if verdict.blocked:
            actor = state["actor"]
            log_security_event(
                category=verdict.category,
                user_role=actor.role,
                conversation_id=state["session_id"],
                request_id=state["request_id"],
                detail=verdict.reason or "Blocked by input security guardrail.",
            )
            return {
                "route": "rejection_handler",
                "route_reason": f"security_guardrail:{verdict.category}",
                "override_reason": "input_guardrail_blocked",
                "agent_id": None,
                "allowed_tools": [],
                "status": "rejected",
                "security_blocked": True,
                "is_fallback": False,
            }
        return {}

    def _route_after_guardrail(self, state: AgentState) -> str:
        return "blocked" if state.get("security_blocked", False) else "continue"

    async def _node_resolve_context(self, state: AgentState) -> AgentState:
        resolved_text, context_summary = resolve_context(
            message=state["message"],
            history=state.get("history", []),
            active_workflow=state.get("active_workflow"),
        )
        return {
            "resolved_text": resolved_text,
            "context_summary": context_summary,
        }

    async def _node_classify_intent(self, state: AgentState) -> AgentState:
        text = state.get("resolved_text") or state["message"]
        try:
            prediction = await self._intent_classifier.predict(text)
        except (IntentArtifactMissingError, RuntimeError, ValueError) as exc:
            self._log_fallback(
                state=state,
                stage="classify_intent",
                error_type=type(exc).__name__,
                reason=str(exc) or "Intent classifier unavailable.",
            )
            return {
                "intent_prediction": None,
                "route": "clarification",
                "route_reason": "intent_classifier_unavailable",
                "override_reason": "intent_classifier_unavailable",
                "agent_id": None,
                "allowed_tools": [],
                "status": "fallback",
                "is_fallback": True,
            }
        return {"intent_prediction": prediction}

    def _route_after_classify(self, state: AgentState) -> str:
        return "fallback" if state.get("intent_prediction") is None else "continue"

    async def _node_authorize_and_route(self, state: AgentState) -> AgentState:
        prediction = state["intent_prediction"]
        assert prediction is not None
        active_workflow = state.get("active_workflow")
        decision = self._router.decide(
            message=state["message"],
            actor=state["actor"],
            prediction=prediction,
            active_workflow=active_workflow,
            available_tools=self._tool_executor.registered_tools,
            now=self._complaint_workflow.now(),
        )
        final_prediction = prediction
        final_override = decision.override_reason
        if (
            self._llm_disambiguator is not None
            and decision.route == "clarification"
            and active_workflow is None
        ):
            deadline = state.get("deadline")
            remaining = (deadline - time.perf_counter()) if deadline is not None else None
            upgraded, _llm_ms = await self._llm_disambiguator.disambiguate(
                message=state["message"],
                actor=state["actor"],
                ml_prediction=prediction,
                history=state.get("history", []),
                request_id=state["request_id"],
                remaining_budget_seconds=remaining,
            )
            if upgraded is not None:
                final_prediction = upgraded
                decision = self._router.decide(
                    message=state["message"],
                    actor=state["actor"],
                    prediction=upgraded,
                    active_workflow=active_workflow,
                    available_tools=self._tool_executor.registered_tools,
                    now=self._complaint_workflow.now(),
                )
                final_override = decision.override_reason or f"llm_disambiguated:{upgraded.intent}"

        update: AgentState = {
            "intent_prediction": final_prediction,
            "route": decision.route,
            "route_reason": decision.reason,
            "override_reason": final_override,
            "agent_id": decision.agent_id,
            "selected_skills": list(decision.selected_skills),
            "allowed_tools": list(decision.allowed_tools),
            "status": decision.status,
        }
        if decision.agent_id is not None:
            config = get_agent_config(decision.agent_id)
            update["max_iterations"] = min(config.max_iterations, self._max_tool_iterations)
        return update

    def _route_after_authorize(self, state: AgentState) -> str:
        return "specialized" if state.get("agent_id") is not None else "deterministic"

    async def _node_deterministic_handler(self, state: AgentState) -> AgentState:
        route = state.get("route", "clarification")
        actor = state["actor"]
        if route == "general_handler":
            return {
                "final_reply": build_general_reply(
                    actor,
                    state["message"],
                    history=state.get("history", []),
                )
            }
        if route == "rejection_handler":
            return {
                "final_reply": build_rejection_reply(
                    security_blocked=bool(state.get("security_blocked", False)),
                    actor=actor,
                )
            }
        if route == "access_denied":
            return {
                "final_reply": build_access_denied_reply(
                    actor,
                    attempted_route=route,
                )
            }
        return {
            "final_reply": build_clarification_reply(
                actor,
                state.get("intent_prediction"),
                reason=state.get("route_reason", "low_confidence_or_margin"),
            )
        }

    async def _node_prepare_agent(self, state: AgentState) -> AgentState:
        agent_id = state["agent_id"]
        assert agent_id is not None
        config = get_agent_config(agent_id)
        actor = state["actor"]
        base_allowed_tools = list(state.get("allowed_tools", []))
        active_workflow = state.get("active_workflow")

        selected_manifests = self._skill_registry.select_skills_for_turn(
            agent_id=agent_id,
            message=state["message"],
            allowed_tools=base_allowed_tools,
            resolved_text=state.get("resolved_text"),
        )
        if (
            agent_id == "complaint_agent"
            and active_workflow is not None
            and active_workflow.workflow_type == COMPLAINT_WORKFLOW_TYPE
            and active_workflow.pending_confirmation
            and all(m.name != "complaint-escalation" for m in selected_manifests)
        ):
            try:
                esc_manifest = self._skill_registry.get_manifest("complaint-escalation")
                selected_manifests = [esc_manifest, *selected_manifests[:1]]
            except KeyError:
                pass

        selected_skills: list[str] = []
        selected_skill_names: list[str] = []
        skill_layers: list[SkillLayer] = []
        skill_tool_union: list[str] = []
        remaining_budget = self._max_skill_budget_chars

        for manifest in selected_manifests:
            if remaining_budget <= 200:
                break
            loaded = self._skill_registry.load_body(
                manifest.name,
                allowed_agent=agent_id,
                max_chars=min(2400, remaining_budget),
            )
            selected_skills.append(loaded.manifest.versioned_id)
            selected_skill_names.append(loaded.manifest.name)
            skill_layers.append(
                SkillLayer(loaded.manifest.name, loaded.manifest.version, loaded.body)
            )
            remaining_budget -= len(loaded.body)
            for candidate in loaded.manifest.tool_candidates:
                if candidate not in skill_tool_union:
                    skill_tool_union.append(candidate)

        # Skill rules are keyword based, so an unusual phrasing must not remove the agent's core
        # read-only tools. PolicyEngine still intersects them with role and ownership rules.
        # Keep ADMIN-only financial skills empty for STAFF so the defense-in-depth RBAC guard below
        # still blocks non-ADMIN callers from sales-analysis / business-insight queries.
        is_staff_on_admin_only_ops_skill = (
            agent_id == "operations_agent"
            and actor.role != "ADMIN"
            and bool(selected_skill_names)
            and set(selected_skill_names).issubset(_ADMIN_ONLY_OPERATIONS_SKILLS)
        )
        if skill_tool_union and not is_staff_on_admin_only_ops_skill:
            for tool_name in _BASELINE_AGENT_TOOLS.get(agent_id, ()):
                if tool_name not in skill_tool_union:
                    skill_tool_union.append(tool_name)

        effective_allowed_tools = (
            self._policy_engine.resolve_allowed_tools(
                actor=actor,
                config=config,
                available_tools=self._tool_executor.registered_tools,
                skill_tool_candidates=skill_tool_union,
            )
            if skill_tool_union
            else base_allowed_tools
        )

        # Defense-in-depth RBAC guard (E12): STAFF cannot access ADMIN-only financial
        # operations skills (sales-analysis / business-insight).
        if (
            agent_id == "operations_agent"
            and actor.role != "ADMIN"
            and selected_skill_names
            and set(selected_skill_names).issubset(_ADMIN_ONLY_OPERATIONS_SKILLS)
            and not effective_allowed_tools
        ):
            log_security_event(
                category="data_exfiltration",
                user_role="STAFF",
                conversation_id=state["session_id"],
                request_id=state["request_id"],
                tool_name=selected_skill_names[0],
                detail="Blocked non-ADMIN internal actor from ADMIN-only financial operations.",
            )
            return {
                "route": "access_denied",
                "route_reason": "staff_forbidden_financial_operations",
                "agent_id": None,
                "selected_skills": selected_skills,
                "allowed_tools": [],
                "status": "access_denied",
                "final_reply": FORBIDDEN_DATA_REPLY,
            }

        settings = self._response_settings
        prompt_skills = skill_layers if settings.use_skills else []
        prompt_hash: str | None = None
        messages: list[dict[str, Any]]
        if settings.layered:
            prediction = state.get("intent_prediction")
            prompt = build_layered_prompt(
                config=config,
                actor=actor,
                message=state["message"],
                history=state.get("history", []),
                skills=prompt_skills,
                prompt_version=settings.prompt_version,
                now=self._now_fn() if self._now_fn is not None else datetime.now(_WIB_TZ),
                active_intent=prediction.intent if prediction is not None else None,
                use_state=settings.use_state,
            )
            messages = [dict(item) for item in prompt.messages]
            prompt_hash = prompt.prompt_hash
        else:
            messages = build_specialized_agent_messages(
                config=config,
                actor=actor,
                message=state["message"],
                history=state.get("history", []),
                context_summary=state.get("context_summary", "") if settings.use_state else "",
                selected_skill_bodies=[
                    f"### Skill: {skill.skill_id}@{skill.version}\n{skill.body}"
                    for skill in prompt_skills
                ],
                current_date_wib=(
                    self._now_fn().astimezone(_WIB_TZ).strftime("%Y-%m-%d")
                    if self._now_fn is not None
                    else None
                ),
            )
        return {
            "messages": messages,
            "prompt_hash": prompt_hash,
            "selected_skills": selected_skills,
            "allowed_tools": effective_allowed_tools,
        }

    def _route_after_prepare(self, state: AgentState) -> str:
        if state.get("status") == "access_denied" or state.get("agent_id") is None:
            return "done"
        if state.get("agent_id") == "complaint_agent":
            return "complaint_workflow"
        return "reason"

    async def _node_complaint_workflow(self, state: AgentState) -> AgentState:
        outcome = await self._complaint_workflow.execute(
            message=state["message"],
            conversation_id=state["session_id"],
            actor=state["actor"],
            allowed_tools=state.get("allowed_tools", []),
            active_workflow=state.get("active_workflow"),
            request_id=state["request_id"],
        )
        return {
            "final_reply": outcome.reply,
            "status": outcome.status,
            "is_fallback": outcome.is_fallback,
            "pending_confirmation": outcome.pending_confirmation,
            "tools_called": [*state.get("tools_called", []), *outcome.tools_called],
            "tool_results": [*state.get("tool_results", []), *outcome.tool_results],
            "sources": [*state.get("sources", []), *outcome.sources],
        }

    async def _node_agent_reason(self, state: AgentState) -> AgentState:
        iterations = state.get("iteration_count", 0)
        max_iterations = state.get("max_iterations", self._max_tool_iterations)
        allowed_tools = state.get("allowed_tools", [])
        tool_schemas = (
            self._tool_executor.openai_tool_schemas(allowed_tools)
            if iterations < max_iterations
            else []
        )

        deadline = state.get("deadline")
        if deadline is not None:
            remaining = deadline - time.perf_counter()
            if iterations > 0 and remaining < 0.5:
                self._log_fallback(
                    state=state,
                    stage="agent_reason",
                    error_type="DeadlineBudgetExhausted",
                    reason="Overall V2 agent timeout budget exhausted before next LLM iteration.",
                )
                return {
                    "pending_tool_calls": [],
                    "status": "fallback",
                    "is_fallback": True,
                    "final_reply": FALLBACK_UNAVAILABLE_REPLY,
                }
            attempt_timeout = max(0.5, min(self._timeout_seconds, remaining))
        else:
            attempt_timeout = self._timeout_seconds

        profile = self._response_settings.profile_for_call(
            audience=state["actor"].audience,
            can_call_tools=bool(tool_schemas),
            has_tool_results=bool(state.get("tool_results")),
        )
        # The legacy profile is the client's own default, so nothing extra is sent for it.
        generation: dict[str, Any] = (
            {}
            if profile.name == "legacy_v1"
            else {"generation_params": self._response_settings.request_params(profile)}
        )
        try:
            llm_response = await self._llm_client.generate_with_tools(
                messages=state["messages"],
                tools=tool_schemas,
                timeout_seconds=attempt_timeout,
                **generation,
            )
        except RagRateLimitError as exc:
            self._log_fallback(
                state=state,
                stage="agent_reason",
                error_type=type(exc).__name__,
                reason=str(exc) or "LLM provider rate limit exceeded.",
            )
            return {
                "pending_tool_calls": [],
                "status": "fallback",
                "is_fallback": True,
                "final_reply": FALLBACK_RATE_LIMIT_REPLY,
            }
        except (RagTimeoutError, RagConfigurationError, RagUpstreamError) as exc:
            self._log_fallback(
                state=state,
                stage="agent_reason",
                error_type=type(exc).__name__,
                reason=str(exc) or "LLM provider unavailable or misconfigured.",
            )
            return {
                "pending_tool_calls": [],
                "status": "fallback",
                "is_fallback": True,
                "final_reply": FALLBACK_UNAVAILABLE_REPLY,
            }

        tokens = state.get("tokens_used", 0) + (llm_response.tokens_used or 0)

        cannot_call_tools = not llm_response.tool_calls or iterations >= max_iterations
        if cannot_call_tools and not llm_response.content.strip() and state.get("tool_results"):
            retry = await self._retry_final_answer(state=state, generation=generation)
            if retry is not None:
                llm_response = retry
                tokens += retry.tokens_used or 0

        if llm_response.tool_calls and iterations < max_iterations:
            assistant_msg: dict[str, Any] = {
                "role": "assistant",
                "content": llm_response.content or None,
                "tool_calls": [
                    {
                        "id": call.call_id,
                        "type": "function",
                        "function": {
                            "name": call.name,
                            "arguments": json.dumps(call.arguments, ensure_ascii=False),
                        },
                    }
                    for call in llm_response.tool_calls
                ],
            }
            return {
                "messages": [*state["messages"], assistant_msg],
                "pending_tool_calls": llm_response.tool_calls,
                "tokens_used": tokens,
                "iteration_count": iterations + 1,
            }

        return {
            "pending_tool_calls": [],
            "tokens_used": tokens,
            "reply_profile": profile.name,
            "reply_truncated": llm_response.truncated,
            "final_reply": (
                trim_truncated_reply(llm_response.content)
                if llm_response.truncated
                else llm_response.content
            )
            or None,
        }

    async def _retry_final_answer(
        self, *, state: AgentState, generation: dict[str, Any]
    ) -> LLMResponse | None:
        """Ask once more for a written answer when the model returned no text after tool results.

        After the last tool round the model sometimes asks for yet another tool instead of
        answering. Without this retry the customer gets the not-found reply although the tool
        results hold the answer.
        """
        deadline = state.get("deadline")
        remaining = (deadline - time.perf_counter()) if deadline is not None else None
        if remaining is not None and remaining < FINAL_ANSWER_RETRY_MIN_SECONDS:
            return None
        timeout = (
            self._timeout_seconds if remaining is None else min(self._timeout_seconds, remaining)
        )
        try:
            response = await self._llm_client.generate_with_tools(
                messages=[
                    *state["messages"],
                    {"role": "system", "content": FINAL_ANSWER_INSTRUCTION},
                ],
                tools=[],
                timeout_seconds=timeout,
                **generation,
            )
        except (RagRateLimitError, RagTimeoutError, RagConfigurationError, RagUpstreamError) as exc:
            self._log_fallback(
                state=state,
                stage="final_answer_retry",
                error_type=type(exc).__name__,
                reason=str(exc) or "Final answer retry failed.",
            )
            return None
        if not response.content.strip():
            return None
        # Any tool call in the retry is ignored: only the written answer is used.
        return LLMResponse(
            content=response.content,
            tokens_used=response.tokens_used,
            truncated=response.truncated,
        )

    def _route_after_reason(self, state: AgentState) -> str:
        return "call_tools" if state.get("pending_tool_calls") else "done"

    def _route_after_tools(self, state: AgentState) -> str:
        return "done" if state.get("is_fallback", False) else "continue"

    async def _node_execute_tools(self, state: AgentState) -> AgentState:
        next_messages = list(state["messages"])
        tools_called = list(state.get("tools_called", []))
        tool_results = list(state.get("tool_results", []))
        sources = list(state.get("sources", []))
        any_forbidden = bool(state.get("any_forbidden", False))
        any_found = bool(state.get("any_found", False))
        any_not_found = bool(state.get("any_not_found", False))

        max_tool_calls_per_turn = 8
        deadline_at = state.get("deadline_at")

        for call in state.get("pending_tool_calls", []):
            if len(tool_results) >= max_tool_calls_per_turn:
                self._log_fallback(
                    state=state,
                    stage="execute_tools",
                    error_type="ToolCallBudgetExceeded",
                    reason=f"Exceeded per-turn tool call cap ({max_tool_calls_per_turn}).",
                    tool_name=call.name,
                )
                return {
                    "messages": next_messages,
                    "pending_tool_calls": [],
                    "tools_called": tools_called,
                    "tool_results": tool_results,
                    "sources": sources,
                    "any_forbidden": any_forbidden,
                    "any_found": any_found,
                    "any_not_found": any_not_found,
                    "status": "fallback",
                    "is_fallback": True,
                    "final_reply": FALLBACK_UNAVAILABLE_REPLY,
                }
            if isinstance(deadline_at, (int, float)) and (deadline_at - time.perf_counter()) <= 0.2:
                self._log_fallback(
                    state=state,
                    stage="execute_tools",
                    error_type="DeadlineBudgetExhausted",
                    reason="Overall V2 timeout budget exhausted before executing tool call.",
                    tool_name=call.name,
                )
                return {
                    "messages": next_messages,
                    "pending_tool_calls": [],
                    "tools_called": tools_called,
                    "tool_results": tool_results,
                    "sources": sources,
                    "any_forbidden": any_forbidden,
                    "any_found": any_found,
                    "any_not_found": any_not_found,
                    "status": "fallback",
                    "is_fallback": True,
                    "final_reply": FALLBACK_UNAVAILABLE_REPLY,
                }
            try:
                outcome = await self._tool_executor.execute(
                    tool_name=call.name,
                    raw_arguments=dict(call.arguments),
                    actor=state["actor"],
                    allowed_tools=state.get("allowed_tools", []),
                    conversation_id=state["session_id"],
                    request_id=state["request_id"],
                )
            except (RagTimeoutError, RagUpstreamError) as exc:
                self._log_fallback(
                    state=state,
                    stage="execute_tools",
                    error_type=type(exc).__name__,
                    reason=str(exc) or "Tool execution failed.",
                    tool_name=call.name,
                )
                return {
                    "pending_tool_calls": [],
                    "tools_called": [*tools_called, call.name],
                    "tool_results": [
                        *tool_results,
                        ToolResultRecord(tool_name=call.name, status="unavailable"),
                    ],
                    "sources": sources,
                    "status": "fallback",
                    "is_fallback": True,
                    "final_reply": FALLBACK_UNAVAILABLE_REPLY,
                }

            if outcome.status != "forbidden":
                tools_called.append(call.name)

            first_source = outcome.sources[0] if outcome.sources else None
            tool_results.append(
                ToolResultRecord(
                    tool_name=call.name,
                    status=outcome.status,
                    source=first_source.source if first_source is not None else None,
                    reference_id=first_source.reference_id if first_source is not None else None,
                    forbidden=outcome.forbidden,
                    not_found=outcome.not_found,
                )
            )
            sources.extend(outcome.sources)
            if outcome.forbidden:
                any_forbidden = True
            if outcome.status == "ok":
                any_found = True
            if outcome.not_found:
                any_not_found = True

            next_messages.append(
                {
                    "role": "tool",
                    "tool_call_id": call.call_id,
                    "name": call.name,
                    "content": outcome.content_for_llm,
                }
            )

        return {
            "messages": next_messages,
            "pending_tool_calls": [],
            "tools_called": tools_called,
            "tool_results": tool_results,
            "sources": sources,
            "any_forbidden": any_forbidden,
            "any_found": any_found,
            "any_not_found": any_not_found,
        }

    def _preserve_pending_complaint_on_topic_switch(
        self, state: AgentState, reply: str
    ) -> AgentState:
        """Keep an unconfirmed complaint draft, marked as paused, when another topic is answered."""
        active_workflow = state.get("active_workflow")
        if (
            active_workflow is None
            or active_workflow.workflow_type != COMPLAINT_WORKFLOW_TYPE
            or not active_workflow.pending_confirmation
            or is_workflow_expired(active_workflow, now=self._complaint_workflow.now())
            or state.get("route") == "complaint_agent"
            or state.get("security_blocked", False)
        ):
            return {"final_reply": reply} if reply != (state.get("final_reply") or "") else {}

        notice = (
            "_Catatan: Draf keluhan Anda sebelumnya masih tersimpan dan belum dibuat menjadi "
            "tiket. Balas **'Ya, konfirmasi'** jika tetap ingin mencatatnya atau **'Batal'**._"
        )
        updated_reply = f"{reply}\n\n{notice}" if reply else notice
        return {
            "final_reply": updated_reply,
            "pending_confirmation": {
                **active_workflow.verified_entities,
                COMPLAINT_DRAFT_PAUSED_KEY: True,
            },
        }

    async def _node_finalize(self, state: AgentState) -> AgentState:
        if state.get("is_fallback", False) or state.get("agent_id") is None:
            existing = (state.get("final_reply") or "").strip()
            return self._preserve_pending_complaint_on_topic_switch(state, existing)

        if state.get("any_forbidden", False) and not state.get("any_found", False):
            forbidden_reply = (
                EXTERNAL_TOOL_FORBIDDEN_REPLY
                if state["actor"].audience == "external"
                else FORBIDDEN_DATA_REPLY
            )
            return {
                "final_reply": forbidden_reply,
                **self._preserve_pending_complaint_on_topic_switch(state, forbidden_reply),
            }

        reply = (state.get("final_reply") or "").strip()
        if not reply:
            reply = NOT_FOUND_REPLY
        elif state.get("any_not_found", False) and not state.get("any_found", False):
            history_texts = [turn.content for turn in state.get("history", [])]
            if not _is_honest_not_found_reply(
                reply,
                user_message=state["message"],
                history_texts=history_texts,
            ):
                reply = NOT_FOUND_REPLY

        updates = self._preserve_pending_complaint_on_topic_switch(state, reply)
        if "final_reply" not in updates:
            updates["final_reply"] = reply
        return updates

    def _dedupe_sources(self, items: list[RagSourceItem]) -> list[RagSourceItem]:
        seen: set[tuple[str, str, str | None, str | None]] = set()
        unique: list[RagSourceItem] = []
        for item in items:
            key = (item.source, item.category, item.chunk_id, item.reference_id)
            if key not in seen:
                seen.add(key)
                unique.append(item)
        return unique
