import type { ApiSuccess } from './index.js';

// AI-02: Domain Relevance Classification
export type RelevanceLabel = 'relevant' | 'out_of_domain';

export type RelevancePredictRequest = Readonly<{
  text: string;
}>;

export type RelevancePredictData = Readonly<{
  text: string;
  label: RelevanceLabel;
  is_relevant: boolean;
  confidence: number;
  model_version: string;
}>;

export type RelevancePredictResponse = ApiSuccess<RelevancePredictData>;

export type RelevanceModelMetrics = Readonly<{
  f1Score: number;
  accuracy: number;
}>;

export type RelevanceMetadataData = Readonly<{
  modelName: string;
  version: string;
  algorithm: string;
  classes: readonly string[];
  metrics: RelevanceModelMetrics;
  isSynthetic: boolean;
}>;

export type RelevanceMetadataResponse = ApiSuccess<RelevanceMetadataData>;

// AI-10: V2 six-class intent classification
export type IntentLabel =
  | 'product_inquiry'
  | 'transaction'
  | 'complaint'
  | 'business_operations'
  | 'other'
  | 'out_of_domain';

export type IntentPredictRequest = Readonly<{
  text: string;
}>;

export type IntentCandidate = Readonly<{
  intent: IntentLabel;
  probability: number;
}>;

export type IntentPredictData = Readonly<{
  intent: IntentLabel;
  confidence: number;
  top_candidates: readonly IntentCandidate[];
  needs_clarification: boolean;
  model_version: string;
}>;

export type IntentPredictResponse = ApiSuccess<IntentPredictData>;

export type IntentEvaluationSummary = Readonly<{
  status: string;
  cvMacroF1: number | null;
  validationMacroF1: number | null;
  validationAccuracy: number | null;
  testMacroF1: number | null;
  challengeMacroF1: number | null;
}>;

export type IntentModelComparison = Readonly<{
  name: string;
  description: string;
  cvMacroF1: number;
  cvMacroF1Std: number;
  validationMacroF1: number;
  selected: boolean;
}>;

export type IntentMetadataData = Readonly<{
  modelName: string;
  version: string;
  modelVersion: string;
  algorithm: string;
  classes: readonly IntentLabel[];
  confidenceThreshold: number;
  marginThreshold: number;
  datasetVersion: string;
  isSynthetic: boolean;
  backend: string;
  evaluation: IntentEvaluationSummary;
  comparison: readonly IntentModelComparison[];
}>;

export type IntentMetadataResponse = ApiSuccess<IntentMetadataData>;

// AI-03: Customer Feedback Sentiment Analysis
export type SentimentLabel = 'positive' | 'negative';

export type SentimentProbabilities = Readonly<{
  positive: number;
  negative: number;
}>;

export type SentimentPredictRequest = Readonly<{
  text: string;
}>;

export type SentimentPredictData = Readonly<{
  text: string;
  sentiment: SentimentLabel;
  score: number;
  probabilities: SentimentProbabilities;
  needsAttention: boolean;
}>;

export type SentimentPredictResponse = ApiSuccess<SentimentPredictData>;

export type SentimentBatchItemRequest = Readonly<{
  id: string;
  text: string;
}>;

export type SentimentBatchRequest = Readonly<{
  items: readonly SentimentBatchItemRequest[];
}>;

export type SentimentBatchItemResult = Readonly<{
  id: string;
  sentiment: SentimentLabel;
  score: number;
  needsAttention: boolean;
}>;

export type SentimentBatchResponse = ApiSuccess<readonly SentimentBatchItemResult[]>;

// AI-04: Curated Knowledge Base & ChromaDB Retrieval
export type ChromaValidationStatus = 'verified' | 'draft';

export type ChromaCategory = 'menu' | 'faq' | 'sop' | 'payment';

export type ChromaQueryRequest = Readonly<{
  query: string;
  top_k?: number;
  category?: ChromaCategory | null;
}>;

export type ChromaChunkMetadata = Readonly<{
  doc_id: string;
  source: string;
  category: string;
  version: string;
  validated_at: string;
  validation_status: ChromaValidationStatus;
  is_verified: boolean;
}>;

export type ChromaQueryResultItem = Readonly<{
  chunk_id: string;
  content: string;
  distance: number;
  metadata: ChromaChunkMetadata;
}>;

export type ChromaQueryData = Readonly<{
  query: string;
  total_hits: number;
  results: readonly ChromaQueryResultItem[];
}>;

export type ChromaQueryResponse = ApiSuccess<ChromaQueryData>;

export type ChromaIngestRequest = Readonly<{
  knowledge_dir?: string | null;
  reset?: boolean;
}>;

export type ChromaIngestData = Readonly<{
  collection_name: string;
  files_processed: number;
  chunks_upserted: number;
  total_chunks: number;
  idempotent: boolean;
}>;

export type ChromaIngestResponse = ApiSuccess<ChromaIngestData>;

// AI-05: Agentic RAG Chat
export type RagUserRole = 'ADMIN' | 'STAFF';
export type RagHistoryRole = 'user' | 'assistant';
export type RagValidationStatus = 'verified' | 'draft';

export type RagChatHistoryItem = Readonly<{
  role: RagHistoryRole;
  content: string;
}>;

export type RagChatRequest = Readonly<{
  message: string;
  conversation_id: string;
  user_role: RagUserRole;
  user_id?: string | null;
  history?: readonly RagChatHistoryItem[];
}>;

export type RagSourceItem = Readonly<{
  source: string;
  category: string;
  chunk_id?: string | null;
  version?: string | null;
  validated_at?: string | null;
  validation_status?: RagValidationStatus | null;
  is_verified?: boolean | null;
  reference_id?: string | null;
}>;

export type RagChatData = Readonly<{
  reply: string;
  is_relevant: boolean;
  tools_called: readonly string[];
  sources: readonly RagSourceItem[];
  tokens_used?: number | null;
  is_fallback: boolean;
}>;

export type RagChatResponse = ApiSuccess<RagChatData>;

// AI-06: AI Business Insight (Modal GPU SLM)
export type InsightTopMenu = Readonly<{
  name: string;
  portions: number;
}>;

export type InsightMetricsInput = Readonly<{
  total_orders: number;
  total_revenue: number;
  completed_orders: number;
  unpaid_invoices: number;
  top_menus?: readonly InsightTopMenu[];
  forecast_next_week_portions?: number | null;
}>;

export type InsightGenerateRequest = Readonly<{
  period: string;
  metrics: InsightMetricsInput;
}>;

export type InsightGenerateData = Readonly<{
  period: string;
  executive_summary: string;
  key_highlights: readonly string[];
  operational_recommendations: readonly string[];
  model_used: string;
  latency_ms: number;
  is_fallback: boolean;
}>;

export type InsightGenerateResponse = ApiSuccess<InsightGenerateData>;

// DS-05: Per-Menu Demand Forecasting
export type ForecastMenuOrderItem = Readonly<{
  date: string;
  menuId: string;
  portions: number;
}>;

export type ForecastDemandRequest = Readonly<{
  horizonDays: number;
  recentMenuOrders: readonly ForecastMenuOrderItem[];
}>;

export type ForecastMenuTotalItem = Readonly<{
  menuId: string;
  totalPredictedPortions: number;
}>;

export type ForecastDailyItem = Readonly<{
  date: string;
  menuId: string;
  predictedPortions: number;
}>;

export type ForecastWeeklyItem = Readonly<{
  weekStart: string;
  weekEnd: string;
  menuId: string;
  predictedPortions: number;
}>;

export type ForecastDemandData = Readonly<{
  modelName: string;
  modelVersion: string;
  granularity?: 'weekly';
  strategy?: 'top_down' | 'direct_weekly';
  horizonDays?: number;
  horizonWeeks?: number;
  isSyntheticTrained: boolean;
  dataDisclaimer: string;
  menuTotals: readonly ForecastMenuTotalItem[];
  weeklyForecast?: readonly ForecastWeeklyItem[];
  dailyForecast?: readonly ForecastDailyItem[];
}>;

export type ForecastDemandResponse = ApiSuccess<ForecastDemandData>;

export type ForecastComparisonMetric = Readonly<{
  model: string;
  mae: number;
  rmse: number;
  wape: number;
}>;

export type ForecastMetadataData = Readonly<{
  modelName: string;
  modelVersion: string;
  isSyntheticTrained: boolean;
  dataDisclaimer: string;
  metrics: readonly ForecastComparisonMetric[];
}>;

export type ForecastMetadataResponse = ApiSuccess<ForecastMetadataData>;

// AI-11 / AI-14: V2 Shared LangGraph Harness & Dual-Audience Multi-Agent Chat
export type AgentAudience = 'internal' | 'external';
export type AgentActorRole = 'ADMIN' | 'STAFF' | 'CUSTOMER' | 'GUEST';
export type AgentChannel = 'web' | 'whatsapp';
export type SpecializedAgentId =
  'knowledge_agent' | 'transaction_agent' | 'complaint_agent' | 'operations_agent';
export type AgentRoute =
  SpecializedAgentId | 'general_handler' | 'rejection_handler' | 'clarification' | 'access_denied';
export type AgentStatus = 'completed' | 'clarification' | 'rejected' | 'access_denied' | 'fallback';
export type AgentEntityScalar = string | number | boolean;

export type AgentTrustedActor = Readonly<{
  audience: AgentAudience;
  role: AgentActorRole;
  channel: AgentChannel;
  principal_id?: string | null;
  verified_phone?: string | null;
  verified_order_number?: string | null;
  permissions?: readonly string[];
}>;

export type ActiveWorkflowState = Readonly<{
  workflow_type: string;
  agent_id: SpecializedAgentId;
  step: string;
  pending_confirmation: boolean;
  verified_entities: Readonly<Record<string, AgentEntityScalar>>;
}>;

export type AgentChatRequest = Readonly<{
  message: string;
  conversation_id: string;
  actor: AgentTrustedActor;
  history?: readonly RagChatHistoryItem[];
  active_workflow?: ActiveWorkflowState | null;
}>;

export type AgentChatData = Readonly<{
  reply: string;
  route: AgentRoute;
  agent_id: SpecializedAgentId | null;
  status: AgentStatus;
  intent_prediction: IntentPredictData | null;
  override_reason: string | null;
  selected_skills: readonly string[];
  allowed_tools: readonly string[];
  tools_called: readonly string[];
  sources: readonly RagSourceItem[];
  pending_confirmation: Readonly<Record<string, AgentEntityScalar>> | null;
  tokens_used: number | null;
  is_fallback: boolean;
  trace_id: string;
}>;

export type AgentChatResponse = ApiSuccess<AgentChatData>;
