from __future__ import annotations

import asyncio
import hmac
import json
import logging

from fastapi import APIRouter, Depends, Request, Response

from app.agents.service import AgentOrchestratorService, build_default_agent_service
from app.chroma.client import ChromaKnowledgeService, build_default_chroma_service
from app.chroma.embedding import describe_embedding_provider
from app.chroma.schemas import (
    ChromaCollectionNotFoundError,
    ChromaUnavailableError,
)
from app.context import get_request_id
from app.contracts import (
    AgentChatRequest,
    AgentChatResponse,
    ChromaChunkMetadata,
    ChromaIngestData,
    ChromaIngestRequest,
    ChromaIngestResponse,
    ChromaQueryData,
    ChromaQueryRequest,
    ChromaQueryResponse,
    ChromaQueryResultItem,
    ForecastDemandRequest,
    ForecastDemandResponse,
    ForecastMetadataResponse,
    InsightGenerateRequest,
    InsightGenerateResponse,
    IntentMetadataResponse,
    IntentPredictRequest,
    IntentPredictResponse,
    RagChatRequest,
    RagChatResponse,
    ReadinessData,
    ReadinessResponse,
    ReadinessStatus,
    RelevanceMetadataResponse,
    RelevancePredictRequest,
    RelevancePredictResponse,
    SentimentBatchRequest,
    SentimentBatchResponse,
    SentimentPredictRequest,
    SentimentPredictResponse,
)
from app.errors import AppProblemError
from app.insight.modal_client import _is_private_lan_url
from app.insight.service import BusinessInsightService, build_default_insight_service
from app.ml.forecasting.inference import (
    DemandForecastingService,
    ForecastArtifactMissingError,
    InsufficientForecastHistoryError,
)
from app.ml.intent.inference import IntentArtifactMissingError, IntentClassifierService
from app.ml.relevance.inference import (
    ModelArtifactMissingError,
    RelevanceClassifierService,
)
from app.ml.sentiment.inference import (
    SentimentArtifactMissingError,
    SentimentClassifierService,
)
from app.rag.service import AgenticRagService, build_default_rag_service
from app.responses import create_success_response
from app.schemas import HealthData, HealthResponse, ValidationIssue

logger = logging.getLogger(__name__)


def verify_internal_token(request: Request) -> None:
    """Validate X-Internal-Token header; fail-closed in production when secret is missing."""
    settings = getattr(request.app.state, "settings", None)
    if settings is None:
        return
    secret = getattr(settings, "internal_service_secret", None)
    if not secret:
        if getattr(settings, "app_env", "development") == "production":
            raise AppProblemError(
                status_code=503,
                detail="Internal service authentication is not configured.",
            )
        return
    token = request.headers.get("x-internal-token")
    if not token or not hmac.compare_digest(token, secret):
        raise AppProblemError(
            status_code=401,
            detail="Authentication credentials are required or invalid.",
        )


def get_relevance_service(request: Request) -> RelevanceClassifierService:
    """Dependency provider returning singleton RelevanceClassifierService from app state."""
    service = getattr(request.app.state, "relevance_service", None)
    if isinstance(service, RelevanceClassifierService):
        return service
    service = RelevanceClassifierService()
    request.app.state.relevance_service = service
    return service


def get_intent_service(request: Request) -> IntentClassifierService:
    """Dependency provider returning the singleton V2 IntentClassifierService from app state."""
    service = getattr(request.app.state, "intent_service", None)
    if isinstance(service, IntentClassifierService):
        return service
    service = IntentClassifierService()
    request.app.state.intent_service = service
    return service


def get_sentiment_service(request: Request) -> SentimentClassifierService:
    """Dependency provider returning singleton SentimentClassifierService from app state."""
    service = getattr(request.app.state, "sentiment_service", None)
    if isinstance(service, SentimentClassifierService):
        return service
    service = SentimentClassifierService()
    request.app.state.sentiment_service = service
    return service


def get_forecasting_service(request: Request) -> DemandForecastingService:
    """Dependency provider returning singleton DemandForecastingService from app state."""
    service = getattr(request.app.state, "forecasting_service", None)
    if isinstance(service, DemandForecastingService):
        return service
    service = DemandForecastingService()
    request.app.state.forecasting_service = service
    return service


def verify_admin_actor(request: Request) -> None:
    """Enforce ADMIN-only RBAC for executive business insight generation.

    Always rejects non-ADMIN X-Actor-Role headers with 403 Forbidden. When running in
    production or with INTERNAL_SERVICE_SECRET configured, requires X-Actor-Role: ADMIN.
    """
    raw_role = request.headers.get("x-actor-role")
    normalized_role = raw_role.strip().upper() if raw_role is not None else ""
    if normalized_role and normalized_role != "ADMIN":
        raise AppProblemError(
            status_code=403,
            detail="Only ADMIN users are authorized to generate AI Business Insights.",
        )

    settings = getattr(request.app.state, "settings", None)
    if settings is None:
        return

    requires_strict_role = bool(getattr(settings, "internal_service_secret", "")) or (
        getattr(settings, "app_env", "development") == "production"
    )
    if requires_strict_role and normalized_role != "ADMIN":
        raise AppProblemError(
            status_code=403,
            detail="Missing or unauthorized X-Actor-Role header; ADMIN role is required.",
        )


def get_insight_service(request: Request) -> BusinessInsightService:
    """Resolve BusinessInsightService via FastAPI dependency injection."""
    service = getattr(request.app.state, "insight_service", None)
    if isinstance(service, BusinessInsightService):
        return service
    settings = getattr(request.app.state, "settings", None)
    if settings is None:
        raise AppProblemError(
            status_code=503,
            detail="Business insight generation service is not initialized.",
        )
    resolved = build_default_insight_service(settings)
    request.app.state.insight_service = resolved
    return resolved


v1_router = APIRouter(prefix="/api/v1")


@v1_router.get(
    "/health",
    response_model=HealthResponse,
    tags=["System"],
    summary="Check AI service liveness v1",
)
async def get_v1_health(request: Request) -> Response:
    return create_success_response(
        request,
        HealthData(status="ok", service="ai-service"),
    )


@v1_router.head("/health", include_in_schema=False)
async def head_v1_health(request: Request) -> Response:
    response = create_success_response(
        request,
        HealthData(status="ok", service="ai-service"),
    )
    return Response(
        content=b"",
        status_code=200,
        headers=dict(response.headers),
        media_type="application/json",
    )


@v1_router.get(
    "/readiness",
    response_model=ReadinessResponse,
    tags=["System"],
    summary="Inspect non-secret AI service operational readiness",
    dependencies=[Depends(verify_internal_token)],
)
async def get_v1_readiness(request: Request) -> Response:
    settings = getattr(request.app.state, "settings", None)
    app_env = getattr(settings, "app_env", "development") if settings is not None else "development"

    llm_base = getattr(settings, "llm_base_url", "").strip() if settings else ""
    llm_model = getattr(settings, "llm_model", "").strip() if settings else ""
    llm_key = getattr(settings, "llm_api_key", "").strip() if settings else ""
    llm_configured = bool(llm_base and llm_model and llm_key)

    slm_base = getattr(settings, "modal_slm_base_url", "").strip() if settings else ""
    slm_model = getattr(settings, "modal_slm_model", "").strip() if settings else ""
    slm_key = getattr(settings, "modal_api_key", "").strip() if settings else ""
    slm_requires_key = not _is_private_lan_url(slm_base)
    slm_configured = bool(slm_base and slm_model and (not slm_requires_key or slm_key))

    relevance_loaded = False
    try:
        rel_service = get_relevance_service(request)
        await asyncio.to_thread(rel_service.get_metadata)
        relevance_loaded = True
    except Exception:
        relevance_loaded = False

    sentiment_loaded = False
    try:
        sent_service = get_sentiment_service(request)
        await asyncio.to_thread(sent_service.predict, "Makanan enak dan tepat waktu.")
        sentiment_loaded = True
    except Exception:
        sentiment_loaded = False

    intent_loaded = False
    try:
        intent_loaded = get_intent_service(request).is_available
    except Exception:
        intent_loaded = False

    chroma_reachable = False
    chroma_collection_ready = False
    chroma_chunk_count = 0
    chroma_visibility_ready = True
    embedding_provider = "unknown"
    try:
        chroma_service = get_chroma_service(request)
        adapter_emb = getattr(chroma_service.adapter, "embedding_function", None)
        if adapter_emb is not None:
            embedding_provider = describe_embedding_provider(adapter_emb)
        chroma_reachable, chroma_collection_ready, chroma_chunk_count = await asyncio.to_thread(
            chroma_service.check_readiness
        )
        if chroma_collection_ready and hasattr(chroma_service, "has_visibility_metadata"):
            chroma_visibility_ready = await asyncio.to_thread(
                chroma_service.has_visibility_metadata
            )
    except Exception:
        chroma_reachable = False
        chroma_visibility_ready = False

    ai_v2_enabled = bool(getattr(settings, "ai_v2_enabled", False)) if settings else False
    v2_ready = (not ai_v2_enabled) or (intent_loaded and chroma_visibility_ready)

    is_ready = (
        relevance_loaded
        and sentiment_loaded
        and chroma_reachable
        and chroma_collection_ready
        and llm_configured
        and v2_ready
    )
    overall_status: ReadinessStatus = "ready" if is_ready else "degraded"

    return create_success_response(
        request,
        ReadinessData(
            status=overall_status,
            service="ai-service",
            app_env=app_env,
            llm_configured=llm_configured,
            llm_model=llm_model or None,
            slm_configured=slm_configured,
            slm_model=slm_model or None,
            embedding_provider=embedding_provider,
            relevance_model_loaded=relevance_loaded,
            sentiment_model_loaded=sentiment_loaded,
            intent_model_loaded=intent_loaded,
            ai_v2_enabled=ai_v2_enabled,
            chroma_reachable=chroma_reachable,
            chroma_collection_ready=chroma_collection_ready,
            chroma_chunk_count=chroma_chunk_count,
        ),
    )


@v1_router.post(
    "/ml/predict-relevance",
    response_model=RelevancePredictResponse,
    tags=["Relevance"],
    summary="Predict catering domain relevance",
    dependencies=[Depends(verify_internal_token)],
)
async def predict_relevance(
    request: Request,
    payload: RelevancePredictRequest,
    relevance_service: RelevanceClassifierService = Depends(get_relevance_service),  # noqa: B008
) -> Response:
    try:
        result = await asyncio.to_thread(relevance_service.predict, payload.text)
    except ModelArtifactMissingError as exc:
        raise AppProblemError(
            status_code=503,
            detail="Relevance classification model artifacts are unavailable.",
        ) from exc
    return create_success_response(request, result)


@v1_router.get(
    "/ml/relevance/metadata",
    response_model=RelevanceMetadataResponse,
    tags=["Relevance"],
    summary="Get relevance classification model metadata",
    dependencies=[Depends(verify_internal_token)],
)
async def get_relevance_metadata(
    request: Request,
    relevance_service: RelevanceClassifierService = Depends(get_relevance_service),  # noqa: B008
) -> Response:
    try:
        metadata = await asyncio.to_thread(relevance_service.get_metadata)
    except ModelArtifactMissingError as exc:
        raise AppProblemError(
            status_code=503,
            detail="Relevance classification model metadata is unavailable.",
        ) from exc
    return create_success_response(request, metadata)


@v1_router.post(
    "/ml/predict-intent",
    response_model=IntentPredictResponse,
    tags=["Intent"],
    summary="Predict the V2 six-class intent of a user message",
    dependencies=[Depends(verify_internal_token)],
)
async def predict_intent(
    request: Request,
    payload: IntentPredictRequest,
    intent_service: IntentClassifierService = Depends(get_intent_service),  # noqa: B008
) -> Response:
    try:
        result = await asyncio.to_thread(intent_service.predict, payload.text)
    except IntentArtifactMissingError as exc:
        raise AppProblemError(
            status_code=503,
            detail="Intent classification model artifacts are unavailable.",
        ) from exc
    # Minimal prediction log for monitoring; the raw text is never logged (may contain PII).
    prediction_log = {
        "event": "intent_prediction",
        "requestId": get_request_id(request),
        "modelVersion": result.model_version,
        "intent": result.intent,
        "confidence": result.confidence,
        "needsClarification": result.needs_clarification,
    }
    logger.info(json.dumps(prediction_log, separators=(",", ":")))
    return create_success_response(request, result)


@v1_router.get(
    "/ml/intent/metadata",
    response_model=IntentMetadataResponse,
    tags=["Intent"],
    summary="Get V2 intent classifier metadata, thresholds and evaluation summary",
    dependencies=[Depends(verify_internal_token)],
)
async def get_intent_metadata(
    request: Request,
    intent_service: IntentClassifierService = Depends(get_intent_service),  # noqa: B008
) -> Response:
    try:
        metadata = await asyncio.to_thread(intent_service.get_metadata)
    except IntentArtifactMissingError as exc:
        raise AppProblemError(
            status_code=503,
            detail="Intent classification model metadata is unavailable.",
        ) from exc
    return create_success_response(request, metadata)


@v1_router.post(
    "/ml/predict-sentiment",
    response_model=SentimentPredictResponse,
    tags=["Sentiment"],
    summary="Predict customer feedback sentiment",
    dependencies=[Depends(verify_internal_token)],
)
async def predict_sentiment(
    request: Request,
    payload: SentimentPredictRequest,
    sentiment_service: SentimentClassifierService = Depends(get_sentiment_service),  # noqa: B008
) -> Response:
    try:
        result = await asyncio.to_thread(sentiment_service.predict, payload.text)
    except SentimentArtifactMissingError as exc:
        raise AppProblemError(
            status_code=503,
            detail="Sentiment analysis model artifacts are unavailable.",
        ) from exc
    return create_success_response(request, result)


@v1_router.post(
    "/ml/predict-sentiment/batch",
    response_model=SentimentBatchResponse,
    tags=["Sentiment"],
    summary="Predict batch customer feedback sentiment",
    dependencies=[Depends(verify_internal_token)],
)
async def predict_sentiment_batch(
    request: Request,
    payload: SentimentBatchRequest,
    sentiment_service: SentimentClassifierService = Depends(get_sentiment_service),  # noqa: B008
) -> Response:
    try:
        results = await asyncio.to_thread(sentiment_service.predict_batch, payload.items)
    except SentimentArtifactMissingError as exc:
        raise AppProblemError(
            status_code=503,
            detail="Sentiment analysis model artifacts are unavailable.",
        ) from exc
    return create_success_response(request, results)


@v1_router.post(
    "/ml/forecast/demand",
    response_model=ForecastDemandResponse,
    tags=["Forecasting"],
    summary="Forecast weekly menu demand over a 1-4 week horizon",
    dependencies=[Depends(verify_internal_token)],
)
async def predict_forecast_demand(
    request: Request,
    payload: ForecastDemandRequest,
    forecasting_service: DemandForecastingService = Depends(get_forecasting_service),  # noqa: B008
) -> Response:
    try:
        result = await asyncio.to_thread(
            forecasting_service.predict,
            horizon_days=payload.horizonDays,
            recent_orders=payload.recentMenuOrders,
        )
    except ForecastArtifactMissingError as exc:
        raise AppProblemError(
            status_code=404,
            detail="Weekly demand forecasting model artifacts are not available.",
        ) from exc
    except InsufficientForecastHistoryError as exc:
        raise AppProblemError(
            status_code=422,
            detail=str(exc),
            errors=[ValidationIssue(path="recentMenuOrders")],
        ) from exc
    return create_success_response(request, result)


@v1_router.get(
    "/ml/forecast/metadata",
    response_model=ForecastMetadataResponse,
    tags=["Forecasting"],
    summary="Get weekly demand forecasting model metadata and evaluation metrics",
    dependencies=[Depends(verify_internal_token)],
)
async def get_forecast_metadata(
    request: Request,
    forecasting_service: DemandForecastingService = Depends(get_forecasting_service),  # noqa: B008
) -> Response:
    try:
        metadata = await asyncio.to_thread(forecasting_service.get_metadata)
    except ForecastArtifactMissingError as exc:
        raise AppProblemError(
            status_code=404,
            detail="Weekly demand forecasting metadata artifact is not available.",
        ) from exc
    return create_success_response(request, metadata)


def get_rag_service(request: Request) -> AgenticRagService:
    """Resolve AgenticRagService via FastAPI dependency injection."""
    service = getattr(request.app.state, "rag_service", None)
    if isinstance(service, AgenticRagService):
        return service
    settings = getattr(request.app.state, "settings", None)
    if settings is None:
        raise AppProblemError(
            status_code=503,
            detail="RAG chat assistant service is not initialized.",
        )
    resolved = build_default_rag_service(
        settings,
        relevance_service=get_relevance_service(request),
        knowledge_base=get_chroma_service(request),
    )
    request.app.state.rag_service = resolved
    return resolved


def get_chroma_service(request: Request) -> ChromaKnowledgeService:
    """Resolve ChromaKnowledgeService via FastAPI dependency injection."""
    service = getattr(request.app.state, "chroma_service", None)
    if isinstance(service, ChromaKnowledgeService):
        return service
    settings = getattr(request.app.state, "settings", None)
    if settings is None:
        raise AppProblemError(
            status_code=503,
            detail="Chroma knowledge service is not initialized.",
        )
    resolved = build_default_chroma_service(settings)
    request.app.state.chroma_service = resolved
    return resolved


def get_agent_service(request: Request) -> AgentOrchestratorService:
    """Resolve AgentOrchestratorService via FastAPI dependency injection."""
    service = getattr(request.app.state, "agent_service", None)
    if isinstance(service, AgentOrchestratorService):
        return service
    settings = getattr(request.app.state, "settings", None)
    if settings is None:
        raise AppProblemError(
            status_code=503,
            detail="AI V2 agent orchestrator service is not initialized.",
        )
    resolved = build_default_agent_service(
        settings,
        intent_service=get_intent_service(request),
        knowledge_base=get_chroma_service(request),
        sentiment_service=get_sentiment_service(request),
        insight_service=get_insight_service(request),
    )
    request.app.state.agent_service = resolved
    return resolved


@v1_router.post(
    "/rag/chat",
    response_model=RagChatResponse,
    tags=["RAG"],
    summary="Generate catering RAG assistant response",
    dependencies=[Depends(verify_internal_token)],
)
async def rag_chat(
    request: Request,
    payload: RagChatRequest,
    rag_service: AgenticRagService = Depends(get_rag_service),  # noqa: B008
) -> Response:
    result = await rag_service.chat(payload, request_id=get_request_id(request))
    return create_success_response(request, result)


@v1_router.post(
    "/agents/chat",
    response_model=AgentChatResponse,
    tags=["Agents V2"],
    summary="Run AI V2 role-aware router and shared specialized agent harness",
    dependencies=[Depends(verify_internal_token)],
)
async def agents_chat(
    request: Request,
    payload: AgentChatRequest,
    agent_service: AgentOrchestratorService = Depends(get_agent_service),  # noqa: B008
) -> Response:
    settings = getattr(request.app.state, "settings", None)
    if not bool(getattr(settings, "ai_v2_enabled", False)):
        raise AppProblemError(
            status_code=503,
            detail="AI V2 agent orchestrator is disabled (AI_V2_ENABLED=false).",
        )
    result = await agent_service.chat(payload, request_id=get_request_id(request))
    return create_success_response(request, result)


@v1_router.post(
    "/insight/generate",
    response_model=InsightGenerateResponse,
    tags=["Insights"],
    summary="Generate catering operational business insights",
    dependencies=[Depends(verify_internal_token), Depends(verify_admin_actor)],
)
async def generate_business_insights(
    request: Request,
    payload: InsightGenerateRequest,
    insight_service: BusinessInsightService = Depends(get_insight_service),  # noqa: B008
) -> Response:
    result = await insight_service.generate(payload, request_id=get_request_id(request))
    return create_success_response(request, result)


@v1_router.post(
    "/chroma/query",
    response_model=ChromaQueryResponse,
    tags=["Knowledge"],
    summary="Query PIC-validated ChromaDB knowledge base",
    dependencies=[Depends(verify_internal_token)],
)
async def post_chroma_query(
    request: Request,
    payload: ChromaQueryRequest,
    service: ChromaKnowledgeService = Depends(get_chroma_service),  # noqa: B008
) -> Response:
    try:
        hits = await asyncio.to_thread(
            service.query,
            payload.query,
            top_k=payload.top_k,
            category=payload.category,
            visibility=payload.visibility,
        )
    except ChromaCollectionNotFoundError as exc:
        logger.warning("chroma_collection_not_found request_id=%s", get_request_id(request))
        raise AppProblemError(
            status_code=404,
            detail="Knowledge collection not found. Please run ingest first.",
        ) from exc
    except ChromaUnavailableError as exc:
        logger.warning("chroma_query_unavailable request_id=%s", get_request_id(request))
        raise AppProblemError(
            status_code=503,
            detail="ChromaDB vector store is currently unavailable.",
        ) from exc

    results = [
        ChromaQueryResultItem(
            chunk_id=hit.chunk_id,
            content=hit.content,
            distance=hit.distance,
            metadata=ChromaChunkMetadata(
                doc_id=hit.metadata.doc_id,
                source=hit.metadata.source,
                category=hit.metadata.category,
                version=hit.metadata.version,
                validated_at=hit.metadata.validated_at,
                validation_status="verified"
                if hit.metadata.validation_status == "verified"
                else "draft",
                is_verified=hit.metadata.is_verified,
                visibility=hit.metadata.visibility,
            ),
        )
        for hit in hits
    ]
    data = ChromaQueryData(
        query=payload.query,
        total_hits=len(results),
        results=results,
    )
    return create_success_response(request, data)


@v1_router.post(
    "/chroma/ingest",
    response_model=ChromaIngestResponse,
    tags=["Knowledge"],
    summary="Ingest and index curated knowledge base markdown documents into ChromaDB",
    dependencies=[Depends(verify_internal_token)],
)
async def post_chroma_ingest(
    request: Request,
    payload: ChromaIngestRequest,
    service: ChromaKnowledgeService = Depends(get_chroma_service),  # noqa: B008
) -> Response:
    raw_actor_role = (request.headers.get("x-actor-role") or "").strip().upper()
    if payload.reset and raw_actor_role and raw_actor_role != "ADMIN":
        raise AppProblemError(
            status_code=403,
            detail="Only ADMIN actors may trigger destructive ChromaDB reset ingestion.",
        )
    try:
        target_dir = service.resolve_knowledge_dir(payload.knowledge_dir)
        summary = await asyncio.to_thread(
            service.ingest_directory,
            target_dir,
            reset=payload.reset,
        )
    except (ValueError, FileNotFoundError) as exc:
        logger.warning("chroma_ingest_invalid_dir request_id=%s", get_request_id(request))
        raise AppProblemError(
            status_code=422,
            detail="Invalid or unavailable knowledge directory path.",
        ) from exc
    except ChromaUnavailableError as exc:
        logger.warning("chroma_ingest_unavailable request_id=%s", get_request_id(request))
        raise AppProblemError(
            status_code=503,
            detail="ChromaDB vector store is currently unavailable.",
        ) from exc

    data = ChromaIngestData(
        collection_name=summary.collection_name,
        files_processed=summary.files_processed,
        chunks_upserted=summary.chunks_upserted,
        total_chunks=summary.total_chunks,
        idempotent=summary.idempotent,
    )
    return create_success_response(request, data)
