from __future__ import annotations

import re
from datetime import date as _date
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.schemas import ApiMeta

_NON_ALNUM_PATTERN = re.compile(r"[^0-9a-zA-Z]")


def _validate_meaningful_sentiment_text(value: str) -> str:
    """Require at least 3 meaningful alphanumeric characters for sentiment input."""
    meaningful = _NON_ALNUM_PATTERN.sub("", value)
    if len(meaningful) < 3:
        raise ValueError("Input review text must contain at least 3 meaningful characters.")
    return value


NonEmptyText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)
]
SentimentText = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=3, max_length=2000),
    AfterValidator(_validate_meaningful_sentiment_text),
]
NonEmptyShortText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
]

# AI-02: Relevance
RelevanceLabel = Literal["relevant", "out_of_domain"]


class RelevancePredictRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    text: NonEmptyText = Field(
        description="Customer input text to evaluate for food/catering relevance.",
    )


class RelevancePredictData(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    text: str = Field(
        description="Customer input text evaluated for relevance.",
    )
    label: RelevanceLabel = Field(
        description="Classification label for relevance.",
    )
    is_relevant: bool = Field(
        description="Convenience boolean flag indicating relevance.",
    )
    confidence: float = Field(
        ge=0.0,
        le=1.0,
        description="Model confidence score between 0 and 1.",
    )
    model_version: str = Field(
        description="Identifier or version of the relevance model.",
    )


class RelevancePredictResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: RelevancePredictData
    meta: ApiMeta


class RelevanceModelMetrics(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    f1Score: float = Field(
        ge=0.0,
        le=1.0,
        description="F1-score of the relevance model evaluation.",
    )
    accuracy: float = Field(
        ge=0.0,
        le=1.0,
        description="Accuracy score of the relevance model evaluation.",
    )


class RelevanceMetadataData(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    modelName: str = Field(
        description="Name of the relevance classification model.",
    )
    version: str = Field(
        description="Semantic version string of the model.",
    )
    algorithm: str = Field(
        description="Core machine learning algorithm name.",
    )
    classes: list[str] = Field(
        description="List of target relevance classification classes.",
    )
    metrics: RelevanceModelMetrics = Field(
        description="Holdout evaluation metrics summary.",
    )
    isSynthetic: bool = Field(
        default=True,
        description="Whether the training dataset includes synthetic samples (is_synthetic=true).",
    )


class RelevanceMetadataResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: RelevanceMetadataData
    meta: ApiMeta


# AI-10: V2 intent classifier (6 classes)
IntentLabel = Literal[
    "product_inquiry",
    "transaction",
    "complaint",
    "business_operations",
    "other",
    "out_of_domain",
]


class IntentPredictRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    text: NonEmptyText = Field(
        description="User message to classify into one of the six V2 intents.",
    )


class IntentCandidate(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    intent: IntentLabel = Field(description="Candidate intent label.")
    probability: float = Field(ge=0.0, le=1.0, description="Model probability for the label.")


class IntentPredictData(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    intent: IntentLabel = Field(description="Top-1 predicted intent.")
    confidence: float = Field(
        ge=0.0,
        le=1.0,
        description="Top-1 probability. A model score, not a calibrated guarantee of correctness.",
    )
    top_candidates: list[IntentCandidate] = Field(
        description="Top-3 intents ordered by probability.",
    )
    needs_clarification: bool = Field(
        description=(
            "True when confidence is below the validation-selected threshold or the top-1/top-2 "
            "margin is too small; the router should ask a clarifying question."
        ),
    )
    model_version: str = Field(description="Identifier of the intent model artifact.")


class IntentPredictResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: IntentPredictData
    meta: ApiMeta


class IntentEvaluationSummary(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    status: str = Field(
        description="Evaluation stage, e.g. 'validation_only_pending_frozen_challenge' or 'final'.",
    )
    cvMacroF1: float | None = Field(default=None, ge=0.0, le=1.0)
    validationMacroF1: float | None = Field(default=None, ge=0.0, le=1.0)
    validationAccuracy: float | None = Field(default=None, ge=0.0, le=1.0)
    testMacroF1: float | None = Field(default=None, ge=0.0, le=1.0)
    challengeMacroF1: float | None = Field(default=None, ge=0.0, le=1.0)


class IntentModelComparison(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    name: str = Field(description="Experiment identifier (B1-B4).")
    description: str = Field(description="Feature set and classifier.")
    cvMacroF1: float = Field(ge=0.0, le=1.0, description="Mean group-aware 5-fold CV macro F1.")
    cvMacroF1Std: float = Field(ge=0.0, description="Std of CV macro F1 across folds.")
    validationMacroF1: float = Field(ge=0.0, le=1.0, description="Macro F1 on validation.csv.")
    selected: bool = Field(description="Whether this configuration was exported.")


class IntentMetadataData(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    modelName: str
    version: str
    modelVersion: str
    algorithm: str
    classes: list[IntentLabel]
    confidenceThreshold: float = Field(ge=0.0, le=1.0)
    marginThreshold: float = Field(ge=0.0, le=1.0)
    datasetVersion: str
    isSynthetic: bool = Field(
        description="Whether training data is predominantly synthetic (see data/intent/README.md).",
    )
    backend: str = Field(description="Loaded inference backend: 'joblib' or 'portable_json'.")
    evaluation: IntentEvaluationSummary
    comparison: list[IntentModelComparison]


class IntentMetadataResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: IntentMetadataData
    meta: ApiMeta


# AI-03: Sentiment
SentimentLabel = Literal["positive", "negative"]


class SentimentProbabilities(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    positive: float = Field(
        ge=0.0,
        le=1.0,
        description="Probability score for positive sentiment.",
    )
    negative: float = Field(
        ge=0.0,
        le=1.0,
        description="Probability score for negative sentiment.",
    )


class SentimentPredictRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    text: SentimentText = Field(
        description="Customer feedback review text to analyze.",
    )


class SentimentPredictData(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    text: str = Field(
        description="Customer review text analyzed.",
    )
    sentiment: SentimentLabel = Field(
        description="Classified sentiment label.",
    )
    score: float = Field(
        ge=0.0,
        le=1.0,
        description="Confidence score for the predicted sentiment.",
    )
    probabilities: SentimentProbabilities = Field(
        description="Probability breakdown per sentiment class.",
    )
    needsAttention: bool = Field(
        default=False,
        description=(
            "Priority complaint indicator, true when sentiment is negative with score >= 0.75."
        ),
    )


class SentimentPredictResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: SentimentPredictData
    meta: ApiMeta


class SentimentBatchItemRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    id: NonEmptyShortText = Field(
        description="Identifier of the feedback review item.",
    )
    text: SentimentText = Field(
        description="Customer review text to analyze.",
    )


class SentimentBatchRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    items: list[SentimentBatchItemRequest] = Field(
        min_length=1,
        max_length=100,
        description="Batch collection of review items to analyze.",
    )


class SentimentBatchItemResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    id: NonEmptyShortText = Field(
        description="Identifier of the analyzed review item.",
    )
    sentiment: SentimentLabel = Field(
        description="Classified sentiment label.",
    )
    score: float = Field(
        ge=0.0,
        le=1.0,
        description="Confidence score for the predicted sentiment.",
    )
    needsAttention: bool = Field(
        default=False,
        description=(
            "Priority complaint indicator, true when sentiment is negative with score >= 0.75."
        ),
    )


class SentimentBatchResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: list[SentimentBatchItemResult] = Field(
        description="List of sentiment analysis batch item results.",
    )
    meta: ApiMeta


# AI-05: RAG Chat
RagUserRole = Literal["ADMIN", "STAFF"]
RagHistoryRole = Literal["user", "assistant"]
RagValidationStatus = Literal["verified", "draft"]


class RagChatHistoryItem(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    role: RagHistoryRole = Field(
        description="Speaker role for a prior conversation turn.",
    )
    content: NonEmptyText = Field(
        description="Message content of the prior conversation turn.",
    )


class RagChatRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    message: NonEmptyText = Field(
        description="User operational or domain inquiry message.",
    )
    conversation_id: NonEmptyShortText = Field(
        description="Unique conversation session identifier.",
    )
    user_role: RagUserRole = Field(
        description="Backend-verified role of the user interacting with the chat assistant.",
    )
    user_id: NonEmptyShortText | None = Field(
        default=None,
        description=(
            "Optional backend-verified user identifier for audit and scoped read-only tools."
        ),
    )
    history: list[RagChatHistoryItem] = Field(
        default_factory=list,
        max_length=20,
        description="Optional recent conversation turns forwarded from Express ChatLog.",
    )


class RagSourceItem(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    source: str = Field(
        description="Knowledge base document name or backend operational source identifier.",
    )
    category: str = Field(
        description="Category classification of the knowledge chunk or operational data.",
    )
    chunk_id: str | None = Field(
        default=None,
        description=(
            "Unique identifier of the retrieved ChromaDB context chunk, if sourced from KB."
        ),
    )
    version: str | None = Field(
        default=None,
        description="Document version metadata for PIC-validated knowledge base entries.",
    )
    validated_at: str | None = Field(
        default=None,
        description="Validation or last-updated date (YYYY-MM-DD) of the knowledge base document.",
    )
    validation_status: RagValidationStatus | None = Field(
        default=None,
        description="PIC validation status of the knowledge base document.",
    )
    is_verified: bool | None = Field(
        default=None,
        description="Boolean flag indicating whether the knowledge source is PIC-verified.",
    )
    reference_id: str | None = Field(
        default=None,
        description=(
            "Operational record reference (e.g., orderNumber/invoiceNumber) from read-only tools."
        ),
    )


class RagChatData(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    reply: str = Field(
        description="Grounded assistant reply or safe fallback guidance.",
    )
    is_relevant: bool = Field(
        description="Whether the inquiry belongs to the catering domain.",
    )
    tools_called: list[str] = Field(
        default_factory=list,
        description="List of tool or retrieval functions invoked.",
    )
    sources: list[RagSourceItem] = Field(
        default_factory=list,
        description="Retrieved grounding knowledge chunks.",
    )
    tokens_used: int | None = Field(
        default=None,
        description="Total tokens consumed during the assistant generation.",
    )
    is_fallback: bool = Field(
        default=False,
        description="Whether a fallback answer was returned due to upstream outage.",
    )


class RagChatResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: RagChatData
    meta: ApiMeta


# AI-06: Business Insight
class InsightTopMenu(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    name: NonEmptyShortText = Field(
        description="Menu item name.",
    )
    portions: int = Field(
        ge=0,
        description="Portions produced or ordered.",
    )


class InsightMetricsInput(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    total_orders: int = Field(
        ge=0,
        description="Total catering orders in the reporting period.",
    )
    total_revenue: int = Field(
        ge=0,
        description="Total revenue generated in IDR.",
    )
    completed_orders: int = Field(
        ge=0,
        description="Number of completed catering orders.",
    )
    unpaid_invoices: int = Field(
        ge=0,
        description="Number of unpaid or outstanding invoices.",
    )
    top_menus: list[InsightTopMenu] = Field(
        default_factory=list,
        max_length=20,
        description="Top selling menu items in the period.",
    )
    forecast_next_week_portions: int | None = Field(
        default=None,
        ge=0,
        description="Forecasted production portions for the upcoming week.",
    )

    @model_validator(mode="after")
    def _validate_order_bounds(self) -> InsightMetricsInput:
        if self.completed_orders > self.total_orders:
            raise ValueError("completed_orders cannot exceed total_orders.")
        return self


class InsightGenerateRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    period: NonEmptyShortText = Field(
        description="Reporting period identifier (e.g., 'November 2026').",
    )
    metrics: InsightMetricsInput = Field(
        description="Aggregated operational and financial metrics input.",
    )


class InsightGenerateData(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    period: str = Field(
        description="Reporting period string.",
    )
    executive_summary: str = Field(
        description="Synthesized executive summary of operational performance.",
    )
    key_highlights: list[str] = Field(
        description="List of key operational and financial highlights.",
    )
    operational_recommendations: list[str] = Field(
        description="Actionable business and operational recommendations.",
    )
    model_used: str = Field(
        description="Name and provider of the language model producing insights.",
    )
    latency_ms: int = Field(
        ge=0,
        description="Total generation latency in milliseconds.",
    )
    is_fallback: bool = Field(
        default=False,
        description="Whether deterministic template fallback was returned.",
    )


class InsightGenerateResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: InsightGenerateData
    meta: ApiMeta


# AI-04: Chroma Knowledge Base Contracts
ChromaCategory = Literal["menu", "faq", "sop", "payment"]


class ChromaChunkMetadata(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    doc_id: str = Field(
        description="Canonical knowledge document identifier.",
    )
    source: str = Field(
        description="Source markdown file name.",
    )
    category: str = Field(
        description="Curated knowledge domain category.",
    )
    version: str = Field(
        description="Document version identifier.",
    )
    validated_at: str = Field(
        description="Date of PIC validation.",
    )
    validation_status: Literal["verified", "draft"] = Field(
        description="PIC verification status string.",
    )
    is_verified: bool = Field(
        description="Boolean indicating whether chunk is verified by PIC.",
    )
    visibility: Literal["public", "internal"] = Field(
        default="public",
        description="Access visibility scope ('public' or 'internal').",
    )


class ChromaQueryRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    query: NonEmptyText = Field(
        description="Search query across curated catering knowledge base.",
    )
    top_k: int = Field(
        default=3,
        ge=1,
        le=20,
        description="Number of top matching chunks to retrieve.",
    )
    category: ChromaCategory | None = Field(
        default=None,
        description="Optional domain category filter.",
    )
    visibility: Literal["public", "internal"] | None = Field(
        default=None,
        description="Optional visibility scope filter ('public' or 'internal').",
    )


class ChromaQueryResultItem(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    chunk_id: str = Field(
        description="Unique identifier for the knowledge chunk.",
    )
    content: str = Field(
        description="Chunk text content.",
    )
    distance: float = Field(
        ge=0.0,
        description="Cosine distance from query vector (lower is more relevant).",
    )
    metadata: ChromaChunkMetadata = Field(
        description="4-field PIC validation metadata.",
    )


class ChromaQueryData(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    query: str = Field(
        description="Echoed normalized query string.",
    )
    total_hits: int = Field(
        ge=0,
        description="Total number of hits meeting similarity threshold.",
    )
    results: list[ChromaQueryResultItem] = Field(
        description="List of matching knowledge chunks ordered by similarity.",
    )


class ChromaQueryResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: ChromaQueryData
    meta: ApiMeta


class ChromaIngestRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    knowledge_dir: str | None = Field(
        default=None,
        description="Optional directory path containing curated markdown files.",
    )
    reset: bool = Field(
        default=False,
        description=(
            "When true, delete and recreate the ChromaDB collection before ingesting "
            "(required when switching embedding models with different vector dimensions)."
        ),
    )

    @field_validator("knowledge_dir")
    @classmethod
    def _validate_knowledge_dir(cls, value: str | None) -> str | None:
        if value is None:
            return None
        trimmed = value.strip()
        if not trimmed:
            return None
        if ".." in trimmed or trimmed.startswith(("/", "\\")) or ":" in trimmed:
            raise ValueError("Path traversal or absolute directory path is not permitted.")
        return trimmed


class ChromaIngestData(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    collection_name: str = Field(
        description="Name of the ChromaDB collection.",
    )
    files_processed: int = Field(
        ge=0,
        description="Number of knowledge markdown files parsed.",
    )
    chunks_upserted: int = Field(
        ge=0,
        description="Number of chunks upserted in this ingest run.",
    )
    total_chunks: int = Field(
        ge=0,
        description="Total chunks currently stored in the collection.",
    )
    idempotent: bool = Field(
        default=True,
        description="Indicates whether repeated ingest runs yield identical collection state.",
    )


class ChromaIngestResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: ChromaIngestData
    meta: ApiMeta


# Operational Readiness Diagnostic Contract (Internal)
ReadinessStatus = Literal["ready", "degraded"]


class ReadinessData(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    status: ReadinessStatus = Field(
        description="Overall readiness state ('ready' or 'degraded').",
    )
    service: Literal["ai-service"] = "ai-service"
    app_env: str = Field(
        description="Active runtime environment name (development, test, or production).",
    )
    llm_configured: bool = Field(
        description="Whether RAG LLM API key, base URL, and model are configured.",
    )
    llm_model: str | None = Field(
        default=None,
        description="Configured non-secret RAG LLM model identifier, if set.",
    )
    slm_configured: bool = Field(
        description="Whether Business Insight SLM (Modal or LAN llama.cpp) is configured.",
    )
    slm_model: str | None = Field(
        default=None,
        description="Configured non-secret Business Insight SLM model identifier, if set.",
    )
    embedding_provider: str = Field(
        description="Active non-secret embedding provider identifier.",
    )
    relevance_model_loaded: bool = Field(
        description="Whether AI-02 relevance model artifacts are available.",
    )
    sentiment_model_loaded: bool = Field(
        description="Whether AI-03 sentiment model artifacts are available.",
    )
    intent_model_loaded: bool = Field(
        default=False,
        description=(
            "Whether AI-10 V2 intent model artifacts are available. Informational only until "
            "the V2 router is enabled; it does not change the overall readiness status."
        ),
    )
    ai_v2_enabled: bool = Field(
        default=False,
        description="Whether AI V2 agent orchestrator (/api/v1/agents/chat) is enabled.",
    )
    chroma_reachable: bool = Field(
        description="Whether ChromaDB responded to a collection check.",
    )
    chroma_collection_ready: bool = Field(
        description="Whether the configured knowledge base collection exists in ChromaDB.",
    )
    chroma_chunk_count: int = Field(
        ge=0,
        description="Number of indexed chunks currently stored in the knowledge base collection.",
    )


class ReadinessResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: ReadinessData
    meta: ApiMeta


# AI-11: V2 Shared LangGraph Harness & Role-Aware Multi-Agent Chat
AgentAudience = Literal["internal", "external"]
AgentActorRole = Literal["ADMIN", "STAFF", "CUSTOMER", "GUEST"]
AgentChannel = Literal["web", "whatsapp"]
SpecializedAgentId = Literal[
    "knowledge_agent",
    "transaction_agent",
    "complaint_agent",
    "operations_agent",
]
AgentRoute = Literal[
    "knowledge_agent",
    "transaction_agent",
    "complaint_agent",
    "operations_agent",
    "general_handler",
    "rejection_handler",
    "clarification",
    "access_denied",
]
AgentStatus = Literal[
    "completed",
    "clarification",
    "rejected",
    "access_denied",
    "fallback",
]
EntityScalar = str | int | float | bool


class AgentTrustedActor(BaseModel):
    """Server-verified caller identity forwarded by Express (never authored by the LLM)."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    audience: AgentAudience = Field(
        description="Caller profile scope: 'internal' (owner/staff) or 'external' (customer/guest)."
    )
    role: AgentActorRole = Field(description="Server-verified role aligned with audience.")
    channel: AgentChannel = Field(
        default="web",
        description="Originating messaging channel ('web' or 'whatsapp').",
    )
    principal_id: str | None = Field(
        default=None,
        max_length=128,
        description="Authenticated user/customer identifier resolved by Express, if available.",
    )
    verified_phone: str | None = Field(
        default=None,
        max_length=32,
        description="Server-verified customer phone number for ownership scoping, never logged.",
    )
    verified_order_number: str | None = Field(
        default=None,
        max_length=64,
        description=(
            "Server-verified order number bound to this customer session "
            "(optional, never authored by the LLM)."
        ),
    )
    permissions: list[NonEmptyShortText] = Field(
        default_factory=list,
        max_length=32,
        description=(
            "Explicit server-granted permission scopes (empty falls back to role defaults)."
        ),
    )

    @model_validator(mode="after")
    def validate_audience_role_alignment(self) -> AgentTrustedActor:
        if self.audience == "internal" and self.role not in {"ADMIN", "STAFF"}:
            raise ValueError("Internal audience requires role ADMIN or STAFF.")
        if self.audience == "external" and self.role not in {"CUSTOMER", "GUEST"}:
            raise ValueError("External audience requires role CUSTOMER or GUEST.")
        return self


class ActiveWorkflowState(BaseModel):
    """Verified pending workflow metadata carried across turns for safe follow-up routing."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    workflow_type: NonEmptyShortText = Field(
        description="Identifier of the active multi-turn workflow (e.g. 'order_consultation').",
    )
    agent_id: SpecializedAgentId = Field(
        description="Specialized agent owning the active workflow.",
    )
    step: NonEmptyShortText = Field(
        description="Current step in the pending workflow.",
    )
    pending_confirmation: bool = Field(
        default=False,
        description="True when the workflow is waiting for explicit user confirmation.",
    )
    verified_entities: dict[str, EntityScalar] = Field(
        default_factory=dict,
        description="Server-verified structured entities bound to the current session.",
    )


class AgentChatRequest(BaseModel):
    """Request contract for POST /api/v1/agents/chat (AI-11)."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    message: NonEmptyText = Field(
        description="Latest message from the user.",
    )
    conversation_id: NonEmptyShortText = Field(
        description="Session/conversation identifier scoped by Express.",
    )
    actor: AgentTrustedActor = Field(
        description="Server-verified identity and RBAC context.",
    )
    history: list[RagChatHistoryItem] = Field(
        default_factory=list,
        max_length=20,
        description="Bounded recent conversation turns treated strictly as DATA.",
    )
    active_workflow: ActiveWorkflowState | None = Field(
        default=None,
        description="Optional verified pending workflow state from the prior turn.",
    )


class AgentChatData(BaseModel):
    """Structured response contract returned by the AI V2 shared harness."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    reply: str = Field(description="Grounded Indonesian response or deterministic handler message.")
    route: AgentRoute = Field(
        description="Final deterministic route selected by the role-aware router."
    )
    agent_id: SpecializedAgentId | None = Field(
        default=None,
        description="Specialized agent executed, or null when handled deterministically.",
    )
    status: AgentStatus = Field(
        description=(
            "Outcome status ('completed', 'clarification', 'rejected', "
            "'access_denied', 'fallback')."
        )
    )
    intent_prediction: IntentPredictData | None = Field(
        default=None,
        description="Raw 6-class ML intent prediction from AI-10, if executed.",
    )
    override_reason: str | None = Field(
        default=None,
        description=(
            "Audit reason when router overrode raw ML label "
            "(e.g. followup, topic switch, safety net)."
        ),
    )
    selected_skills: list[str] = Field(
        default_factory=list,
        description="Skill IDs selected for this turn (populated dynamically in M4).",
    )
    allowed_tools: list[str] = Field(
        default_factory=list,
        description="Authorized tool allowlist computed from agent config, role, and permissions.",
    )
    tools_called: list[str] = Field(
        default_factory=list,
        description="Deduplicated list of tools actually invoked during this turn.",
    )
    sources: list[RagSourceItem] = Field(
        default_factory=list,
        description="Verified evidence sources from ChromaDB or Express backend tools.",
    )
    pending_confirmation: dict[str, EntityScalar] | None = Field(
        default=None,
        description="Optional pending confirmation state for multi-turn workflows.",
    )
    tokens_used: int | None = Field(
        default=None,
        ge=0,
        description="Total LLM tokens consumed, or null for deterministic handlers.",
    )
    is_fallback: bool = Field(
        default=False,
        description="True when a safe fallback occurred due to classifier/LLM/tool failure.",
    )
    trace_id: str = Field(
        description="Correlation trace identifier for non-PII observability logs.",
    )


class AgentChatResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: AgentChatData
    meta: ApiMeta


# DS-05: Weekly Demand Forecasting
ForecastStrategy = Literal["top_down", "direct_weekly"]


class ForecastOrderItemRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    date: NonEmptyShortText = Field(
        description="ISO-8601 calendar date (YYYY-MM-DD) of the historical order.",
    )
    menuId: NonEmptyShortText = Field(
        description="Menu identifier from the catering catalog.",
    )
    portions: int = Field(
        ge=0,
        description="Non-negative portion count ordered for the menu on that date.",
    )

    @field_validator("date")
    @classmethod
    def _validate_iso_date(cls, value: str) -> str:
        try:
            _date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("date must be a valid YYYY-MM-DD ISO calendar date.") from exc
        if len(value) != 10:
            raise ValueError("date must follow strict YYYY-MM-DD format.")
        return value


class ForecastDemandRequest(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    horizonDays: int = Field(
        default=7,
        ge=1,
        le=30,
        description="Forecast horizon in calendar days (1..30), mapped to 1..4 weekly buckets.",
    )
    recentMenuOrders: list[ForecastOrderItemRequest] = Field(
        min_length=1,
        description="Recent historical menu order items covering at least 4 unique weeks.",
    )


class ForecastMenuTotal(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    menuId: str = Field(description="Menu identifier.")
    totalPredictedPortions: int = Field(
        ge=0,
        description="Total integer portions predicted across the requested horizonWeeks.",
    )


class ForecastWeeklyItem(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    weekStart: str = Field(description="Monday start date (YYYY-MM-DD) of the W-MON bucket.")
    weekEnd: str = Field(description="Sunday end date (YYYY-MM-DD) of the W-MON bucket.")
    menuId: str = Field(description="Menu identifier.")
    predictedPortions: int = Field(
        ge=0,
        description="Predicted integer portions for the menu in this weekly bucket.",
    )


class ForecastDemandData(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    modelName: str = Field(description="Selected DS-04 forecasting model name.")
    modelVersion: str = Field(description="Semantic version of the forecasting artifact.")
    granularity: Literal["weekly"] = Field(
        default="weekly",
        description="Forecasting time-series aggregation granularity.",
    )
    strategy: ForecastStrategy = Field(
        description="Granularity strategy used ('top_down' or 'direct_weekly').",
    )
    horizonDays: int = Field(ge=1, le=30, description="Requested horizon in days.")
    horizonWeeks: int = Field(ge=1, le=4, description="Mapped weekly forecast horizon (1..4).")
    isSyntheticTrained: bool = Field(
        description="Whether the underlying DS-04 model was trained on synthetic data.",
    )
    dataDisclaimer: str = Field(
        description="Explicit planning disclaimer and data coverage warning.",
    )
    menuTotals: list[ForecastMenuTotal] = Field(
        description="Aggregated predicted portions per menu across all horizonWeeks.",
    )
    weeklyForecast: list[ForecastWeeklyItem] = Field(
        description="Weekly breakdown per W-MON bucket and menuId.",
    )


class ForecastDemandResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: ForecastDemandData
    meta: ApiMeta


class ForecastModelEvaluationItem(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    model: str = Field(description="Evaluated model label.")
    strategy: str = Field(description="Evaluation granularity strategy.")
    artifactCandidate: bool = Field(
        description="Whether model was eligible for artifact selection.",
    )
    mae: float = Field(ge=0.0, description="Walk-forward Mean Absolute Error.")
    rmse: float = Field(ge=0.0, description="Walk-forward Root Mean Squared Error.")
    wape: float = Field(ge=0.0, description="Walk-forward Weighted Absolute Percentage Error.")
    wapeByHorizon: dict[str, float] = Field(
        default_factory=dict,
        description="WAPE broken down by weekly horizon step (1..4).",
    )


class ForecastMetadataData(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    modelName: str = Field(description="Selected DS-04 forecasting model name.")
    modelVersion: str = Field(description="Semantic version of the forecasting artifact.")
    granularity: Literal["weekly"] = Field(
        default="weekly",
        description="Forecasting granularity ('weekly').",
    )
    strategy: ForecastStrategy = Field(
        description="Selected granularity strategy ('top_down' or 'direct_weekly').",
    )
    metrics: list[ForecastModelEvaluationItem] = Field(
        description="Comparative walk-forward evaluation metrics across DS-04 scenarios.",
    )
    isSyntheticTrained: bool = Field(
        description="Whether the model was trained on synthetic data.",
    )
    mitigatedAnomalies: list[str] = Field(
        default_factory=list,
        description="Order reference IDs mitigated during DS-04 training preprocessing.",
    )
    dataLimitations: list[str] = Field(
        default_factory=list,
        description="Documented dataset limitations from DS-04 evaluation.",
    )
    dataDisclaimer: str = Field(
        description="Explicit planning disclaimer.",
    )


class ForecastMetadataResponse(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    data: ForecastMetadataData
    meta: ApiMeta
