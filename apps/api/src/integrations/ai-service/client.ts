import type { Request as ExpressRequest } from 'express';
import type {
  AgentActorRole,
  AgentChatData,
  AgentChatRequest,
  ApiSuccess,
  ChromaIngestData,
  ChromaIngestRequest,
  ChromaQueryData,
  ChromaQueryRequest,
  ForecastDemandData,
  ForecastDemandRequest,
  ForecastMetadataData,
  HealthData,
  InsightGenerateData,
  InsightGenerateRequest,
  IntentMetadataData,
  IntentPredictData,
  IntentPredictRequest,
  ProblemDetails,
  RagChatData,
  RagChatRequest,
  RelevanceMetadataData,
  RelevancePredictData,
  RelevancePredictRequest,
  SentimentBatchItemResult,
  SentimentBatchRequest,
  SentimentPredictData,
  SentimentPredictRequest,
  ValidationIssue,
} from '@smart-catering/types';
import {
  ApiHttpError,
  createBadGatewayError,
  createForbiddenError,
  createGatewayTimeoutError,
  createNotFoundError,
  createServiceUnavailableError,
  createTooManyRequestsError,
  createValidationError,
} from '../../lib/errors.js';
import {
  REQUEST_ID_HEADER,
  type RequestContext,
  normalizeRequestId,
  resolveRequestContext,
} from '../../lib/request-context.js';

export const INTERNAL_TOKEN_HEADER = 'x-internal-token';
export const ACTOR_ROLE_HEADER = 'x-actor-role';
export const ACTOR_ID_HEADER = 'x-actor-id';

export const DEFAULT_AI_SERVICE_URL = 'http://127.0.0.1:8001';

export type AiCallContext = Readonly<{
  request?: Request | ExpressRequest | RequestContext;
  requestId?: string;
  actorRole?: AgentActorRole;
  actorId?: string | null;
  timeoutMs?: number;
}>;

export type AiServiceTimeouts = Readonly<{
  fastMlMs: number;
  chromaMs: number;
  ragMs: number;
  insightMs: number;
}>;

export const DEFAULT_AI_TIMEOUTS: AiServiceTimeouts = Object.freeze({
  fastMlMs: 5_000,
  chromaMs: 12_000,
  ragMs: 20_000,
  insightMs: 25_000,
});

export type AiServiceClientOptions = Readonly<{
  baseUrl?: string;
  internalServiceSecret?: string;
  env?: Readonly<Record<string, string | undefined>>;
  fetchImpl?: typeof fetch;
  timeouts?: Partial<AiServiceTimeouts>;
}>;

function resolveBaseUrl(rawUrl: string | undefined): string {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return DEFAULT_AI_SERVICE_URL;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('AI_SERVICE_URL must be a valid HTTP or HTTPS URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('AI_SERVICE_URL must use http: or https: protocol.');
  }
  return trimmed.replace(/\/+$/, '');
}

function resolveCallRequestId(call?: AiCallContext): string {
  if (call?.requestId) {
    return normalizeRequestId(call.requestId);
  }
  if (call?.request) {
    return resolveRequestContext(call.request).requestId;
  }
  return normalizeRequestId(undefined);
}

function isTimeoutFailure(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.name === 'TimeoutError' || error.name === 'AbortError';
}

function redactSecret(text: string, secret: string): string {
  if (!secret || !text.includes(secret)) {
    return text;
  }
  return text.split(secret).join('[REDACTED]');
}

export class AiServiceClient {
  public readonly baseUrl: string;
  private readonly internalSecret: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeouts: AiServiceTimeouts;

  public constructor(options: AiServiceClientOptions = {}) {
    const env = options.env ?? process.env;
    this.baseUrl = resolveBaseUrl(options.baseUrl ?? env['AI_SERVICE_URL']);
    this.internalSecret = (
      options.internalServiceSecret ??
      env['INTERNAL_SERVICE_SECRET'] ??
      ''
    ).trim();
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.timeouts = Object.freeze({
      ...DEFAULT_AI_TIMEOUTS,
      ...options.timeouts,
    });
  }

  private buildHeaders(
    hasBody: boolean,
    call?: AiCallContext,
    forcedActorRole?: AgentActorRole,
  ): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      [REQUEST_ID_HEADER]: resolveCallRequestId(call),
    };
    if (hasBody) {
      headers['Content-Type'] = 'application/json';
    }
    if (this.internalSecret.length > 0) {
      headers[INTERNAL_TOKEN_HEADER] = this.internalSecret;
    }
    const role = forcedActorRole ?? call?.actorRole;
    if (role) {
      headers[ACTOR_ROLE_HEADER] = role;
    }
    const actorId = call?.actorId?.trim();
    if (actorId) {
      headers[ACTOR_ID_HEADER] = actorId;
    }
    return headers;
  }

  private mapUpstreamError(status: number, body: unknown): ApiHttpError {
    const problem =
      typeof body === 'object' && body !== null ? (body as Partial<ProblemDetails>) : undefined;
    const rawDetail = typeof problem?.detail === 'string' ? problem.detail.trim() : '';
    const safeDetail = redactSecret(rawDetail, this.internalSecret);

    if (status === 403) {
      return createForbiddenError(safeDetail || undefined);
    }
    if (status === 404) {
      return createNotFoundError(safeDetail || undefined);
    }
    if (status === 422) {
      const issues: readonly ValidationIssue[] = Array.isArray(problem?.errors)
        ? problem.errors
        : [{ path: '$', code: 'invalid_value', message: 'Invalid value' }];
      return createValidationError(issues, safeDetail || undefined);
    }
    if (status === 429) {
      return createTooManyRequestsError(safeDetail || undefined);
    }
    if (status === 504) {
      return createGatewayTimeoutError(safeDetail || undefined);
    }
    if (status === 503) {
      return createServiceUnavailableError(
        safeDetail || 'AI capability is temporarily unavailable.',
      );
    }
    if (status === 401) {
      return createBadGatewayError('Internal AI service authentication failed.');
    }
    return createBadGatewayError('AI service returned an unexpected upstream response.');
  }

  private async requestData<TData>(input: {
    method: 'GET' | 'POST';
    path: string;
    body?: unknown;
    defaultTimeoutMs: number;
    call?: AiCallContext;
    forcedActorRole?: AgentActorRole;
  }): Promise<TData> {
    const timeoutMs = input.call?.timeoutMs ?? input.defaultTimeoutMs;
    const hasBody = input.body !== undefined;
    const headers = this.buildHeaders(hasBody, input.call, input.forcedActorRole);
    const url = `${this.baseUrl}${input.path}`;

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: input.method,
        headers,
        ...(hasBody ? { body: JSON.stringify(input.body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (isTimeoutFailure(error)) {
        throw createGatewayTimeoutError('AI service request timed out.');
      }
      throw createServiceUnavailableError('AI service is currently unreachable.');
    }

    let parsed: unknown = undefined;
    const rawText = await response.text();
    if (rawText.trim().length > 0) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw createBadGatewayError('AI service returned malformed JSON.');
      }
    }

    if (!response.ok) {
      throw this.mapUpstreamError(response.status, parsed);
    }

    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('data' in parsed) ||
      (parsed as ApiSuccess<TData>).data === undefined
    ) {
      throw createBadGatewayError('AI service response is missing standard data envelope.');
    }

    return (parsed as ApiSuccess<TData>).data;
  }

  public async checkHealth(call?: AiCallContext): Promise<HealthData<'ai-service'>> {
    return this.requestData<HealthData<'ai-service'>>({
      method: 'GET',
      path: '/api/v1/health',
      defaultTimeoutMs: this.timeouts.fastMlMs,
      ...(call ? { call } : {}),
    });
  }

  public async predictRelevance(
    payload: RelevancePredictRequest,
    call?: AiCallContext,
  ): Promise<RelevancePredictData> {
    return this.requestData<RelevancePredictData>({
      method: 'POST',
      path: '/api/v1/ml/predict-relevance',
      body: payload,
      defaultTimeoutMs: this.timeouts.fastMlMs,
      ...(call ? { call } : {}),
    });
  }

  public async getRelevanceMetadata(call?: AiCallContext): Promise<RelevanceMetadataData> {
    return this.requestData<RelevanceMetadataData>({
      method: 'GET',
      path: '/api/v1/ml/relevance/metadata',
      defaultTimeoutMs: this.timeouts.fastMlMs,
      ...(call ? { call } : {}),
    });
  }

  public async predictIntent(
    payload: IntentPredictRequest,
    call?: AiCallContext,
  ): Promise<IntentPredictData> {
    return this.requestData<IntentPredictData>({
      method: 'POST',
      path: '/api/v1/ml/predict-intent',
      body: payload,
      defaultTimeoutMs: this.timeouts.fastMlMs,
      ...(call ? { call } : {}),
    });
  }

  public async getIntentMetadata(call?: AiCallContext): Promise<IntentMetadataData> {
    return this.requestData<IntentMetadataData>({
      method: 'GET',
      path: '/api/v1/ml/intent/metadata',
      defaultTimeoutMs: this.timeouts.fastMlMs,
      ...(call ? { call } : {}),
    });
  }

  public async predictSentiment(
    payload: SentimentPredictRequest,
    call?: AiCallContext,
  ): Promise<SentimentPredictData> {
    return this.requestData<SentimentPredictData>({
      method: 'POST',
      path: '/api/v1/ml/predict-sentiment',
      body: payload,
      defaultTimeoutMs: this.timeouts.fastMlMs,
      ...(call ? { call } : {}),
    });
  }

  public async predictSentimentBatch(
    payload: SentimentBatchRequest,
    call?: AiCallContext,
  ): Promise<readonly SentimentBatchItemResult[]> {
    return this.requestData<readonly SentimentBatchItemResult[]>({
      method: 'POST',
      path: '/api/v1/ml/predict-sentiment/batch',
      body: payload,
      defaultTimeoutMs: this.timeouts.fastMlMs,
      ...(call ? { call } : {}),
    });
  }

  public async queryKnowledgeBase(
    payload: ChromaQueryRequest,
    call?: AiCallContext,
  ): Promise<ChromaQueryData> {
    return this.requestData<ChromaQueryData>({
      method: 'POST',
      path: '/api/v1/chroma/query',
      body: payload,
      defaultTimeoutMs: this.timeouts.chromaMs,
      ...(call ? { call } : {}),
    });
  }

  public async ingestKnowledgeBase(
    payload: ChromaIngestRequest = {},
    call?: AiCallContext,
  ): Promise<ChromaIngestData> {
    return this.requestData<ChromaIngestData>({
      method: 'POST',
      path: '/api/v1/chroma/ingest',
      body: payload,
      defaultTimeoutMs: this.timeouts.chromaMs,
      ...(call ? { call } : {}),
    });
  }

  public async ragChat(payload: RagChatRequest, call?: AiCallContext): Promise<RagChatData> {
    return this.requestData<RagChatData>({
      method: 'POST',
      path: '/api/v1/rag/chat',
      body: payload,
      defaultTimeoutMs: this.timeouts.ragMs,
      call: {
        ...call,
        actorRole: payload.user_role,
        ...(payload.user_id !== undefined ? { actorId: payload.user_id } : {}),
      },
    });
  }

  public async agentChat(payload: AgentChatRequest, call?: AiCallContext): Promise<AgentChatData> {
    return this.requestData<AgentChatData>({
      method: 'POST',
      path: '/api/v1/agents/chat',
      body: payload,
      defaultTimeoutMs: this.timeouts.ragMs,
      call: {
        ...call,
        actorRole: payload.actor.role,
        ...(payload.actor.principal_id !== undefined
          ? { actorId: payload.actor.principal_id }
          : {}),
      },
    });
  }

  public async generateBusinessInsight(
    payload: InsightGenerateRequest,
    call?: AiCallContext,
  ): Promise<InsightGenerateData> {
    if (call?.actorRole !== 'ADMIN') {
      throw createForbiddenError('Only ADMIN users are authorized to generate Business Insights.');
    }
    return this.requestData<InsightGenerateData>({
      method: 'POST',
      path: '/api/v1/insight/generate',
      body: payload,
      defaultTimeoutMs: this.timeouts.insightMs,
      call,
      forcedActorRole: 'ADMIN',
    });
  }

  public async forecastMenuDemand(
    payload: ForecastDemandRequest,
    call?: AiCallContext,
  ): Promise<ForecastDemandData> {
    return this.requestData<ForecastDemandData>({
      method: 'POST',
      path: '/api/v1/ml/forecast/demand',
      body: payload,
      defaultTimeoutMs: this.timeouts.fastMlMs,
      ...(call ? { call } : {}),
    });
  }

  public async getForecastMetadata(call?: AiCallContext): Promise<ForecastMetadataData> {
    return this.requestData<ForecastMetadataData>({
      method: 'GET',
      path: '/api/v1/ml/forecast/metadata',
      defaultTimeoutMs: this.timeouts.fastMlMs,
      ...(call ? { call } : {}),
    });
  }
}

export function createAiServiceClient(options?: AiServiceClientOptions): AiServiceClient {
  return new AiServiceClient(options);
}
