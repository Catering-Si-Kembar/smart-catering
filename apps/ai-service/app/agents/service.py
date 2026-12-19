from __future__ import annotations

from typing import Any

from app.agents.harness import SharedAgentHarness
from app.agents.llm_router import LLMIntentDisambiguator
from app.agents.policy import PolicyEngine
from app.agents.router import DeterministicRoleAwareRouter, IntentClassifierAdapter
from app.agents.state import IntentClassifierPort
from app.agents.tools import ScopedToolExecutor
from app.config import AppSettings
from app.contracts import AgentChatData, AgentChatRequest
from app.insight.service import BusinessInsightService, build_default_insight_service
from app.ml.intent.inference import IntentClassifierService
from app.ml.sentiment.inference import SentimentClassifierService
from app.prompts import ResponseSettings, resolve_response_settings
from app.rag.adapters import ExpressReadOnlyToolsAdapter, OpenAICompatibleLLMClient
from app.rag.ports import KnowledgeBasePort, LLMClientPort, OperationalBackendPort
from app.rag.tools import ToolRegistry
from app.skills.registry import SkillRegistry


class AgentOrchestratorService:
    """Application service facade for AI V2 role-aware routing & shared agent harness."""

    def __init__(
        self,
        *,
        intent_classifier: IntentClassifierPort,
        knowledge_base: KnowledgeBasePort,
        operational_backend: OperationalBackendPort,
        llm_client: LLMClientPort,
        skill_registry: SkillRegistry | None = None,
        sentiment_service: Any | None = None,
        insight_service: Any | None = None,
        forecasting_service: Any | None = None,
        timeout_seconds: float = 15.0,
        max_tool_iterations: int = 3,
        router: DeterministicRoleAwareRouter | None = None,
        response_settings: ResponseSettings | None = None,
        hybrid_llm_router_enabled: bool = False,
        hybrid_llm_router_timeout_seconds: float = 2.5,
    ) -> None:
        self._tool_registry = ToolRegistry(
            knowledge_base=knowledge_base,
            operational_backend=operational_backend,
        )
        self._tool_executor = ScopedToolExecutor(
            self._tool_registry,
            knowledge_base=knowledge_base,
            operational_backend=operational_backend,
            sentiment_service=sentiment_service,
            insight_service=insight_service,
            forecasting_service=forecasting_service,
        )
        policy_engine = PolicyEngine()
        self._router = router or DeterministicRoleAwareRouter(policy_engine=policy_engine)
        self._skill_registry = skill_registry if skill_registry is not None else SkillRegistry()
        disambiguator = (
            LLMIntentDisambiguator(
                llm_client,
                timeout_seconds=hybrid_llm_router_timeout_seconds,
            )
            if hybrid_llm_router_enabled
            else None
        )
        self._harness = SharedAgentHarness(
            intent_classifier=intent_classifier,
            router=self._router,
            tool_executor=self._tool_executor,
            llm_client=llm_client,
            skill_registry=self._skill_registry,
            policy_engine=policy_engine,
            llm_disambiguator=disambiguator,
            timeout_seconds=timeout_seconds,
            max_tool_iterations=max_tool_iterations,
            response_settings=response_settings,
        )

    @property
    def router(self) -> DeterministicRoleAwareRouter:
        return self._router

    @property
    def tool_executor(self) -> ScopedToolExecutor:
        return self._tool_executor

    @property
    def skill_registry(self) -> SkillRegistry:
        return self._skill_registry

    async def chat(self, payload: AgentChatRequest, *, request_id: str) -> AgentChatData:
        return await self._harness.run(
            message=payload.message,
            conversation_id=payload.conversation_id,
            actor=payload.actor,
            request_id=request_id,
            history=payload.history,
            active_workflow=payload.active_workflow,
        )


def build_default_agent_service(
    settings: AppSettings,
    *,
    intent_service: IntentClassifierService | None = None,
    knowledge_base: KnowledgeBasePort | None = None,
    operational_backend: OperationalBackendPort | None = None,
    llm_client: LLMClientPort | None = None,
    skill_registry: SkillRegistry | None = None,
    sentiment_service: SentimentClassifierService | None = None,
    insight_service: BusinessInsightService | None = None,
    forecasting_service: Any | None = None,
) -> AgentOrchestratorService:
    """Assemble default AgentOrchestratorService from isolated AppSettings & shared singletons."""
    resolved_intent = intent_service if intent_service is not None else IntentClassifierService()
    resolved_sentiment = (
        sentiment_service if sentiment_service is not None else SentimentClassifierService()
    )
    resolved_insight = (
        insight_service if insight_service is not None else build_default_insight_service(settings)
    )
    if knowledge_base is not None:
        resolved_kb: KnowledgeBasePort = knowledge_base
    else:
        from app.chroma.client import build_default_chroma_service

        resolved_kb = build_default_chroma_service(settings)

    resolved_backend: OperationalBackendPort = (
        operational_backend
        if operational_backend is not None
        else ExpressReadOnlyToolsAdapter(
            backend_api_url=settings.backend_api_url,
            internal_service_secret=settings.internal_service_secret,
            timeout_seconds=settings.rag_timeout_seconds,
        )
    )
    resolved_llm: LLMClientPort = (
        llm_client
        if llm_client is not None
        else OpenAICompatibleLLMClient(
            api_key=settings.llm_api_key,
            base_url=settings.llm_base_url,
            model=settings.llm_model,
        )
    )
    return AgentOrchestratorService(
        intent_classifier=IntentClassifierAdapter(resolved_intent),
        knowledge_base=resolved_kb,
        operational_backend=resolved_backend,
        llm_client=resolved_llm,
        skill_registry=skill_registry,
        sentiment_service=resolved_sentiment,
        insight_service=resolved_insight,
        forecasting_service=forecasting_service,
        timeout_seconds=settings.rag_timeout_seconds,
        response_settings=resolve_response_settings(
            settings.ai_v2_prompt_version,
            settings.ai_v2_generation_profile,
            settings.ai_v2_reasoning_headroom_tokens,
        ),
        hybrid_llm_router_enabled=settings.ai_hybrid_llm_router_enabled,
        hybrid_llm_router_timeout_seconds=settings.ai_hybrid_llm_router_timeout_seconds,
    )
