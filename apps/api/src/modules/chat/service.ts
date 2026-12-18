import { randomBytes } from 'node:crypto';
import type { Request as ExpressRequest } from 'express';
import type {
  AgentChatData,
  AgentChatRequest,
  ChatHistoryEntry,
  ChatSessionSummary,
  ChatSourceItem,
  IntentLabel,
  RagChatData,
  RagChatHistoryItem,
  RagChatRequest,
  RagSourceItem,
  SendChatMessageData,
  SendExternalChatMessageData,
  SpecializedAgentId,
} from '@smart-catering/types';
import type { AiCallContext } from '../../integrations/ai-service/client.js';
import { normalizeWhatsappNumber } from '../../integrations/waha/phone.js';
import {
  ApiHttpError,
  createForbiddenError,
  createNotFoundError,
  createServiceUnavailableError,
} from '../../lib/errors.js';
import type { PaginationQuery } from '../../lib/pagination.js';
import { buildIndonesianPhoneVariants } from '../agent-tools/service.js';
import {
  DEFAULT_CHAT_RATE_LIMIT,
  DEFAULT_CHAT_RATE_WINDOW_MS,
  SlidingWindowRateLimiter,
} from './rate-limit.js';
import { PrismaChatRepository } from './repository.js';
import type { ExternalVerificationInput } from './schemas.js';
import type { ChatLogRecord, ChatPage, ChatRepository, ChatSessionRecord } from './types.js';
import {
  extractPersistedVerifiedOrderNumber,
  hydrateActiveWorkflow,
  mergePersistedSessionState,
  sanitizeExternalSources,
  serializeWorkflowState,
  toClientPendingConfirmation,
} from './workflow-state.js';
import type { PublicUser } from '../auth/types.js';

/** Up to 8 recent turns (16 messages) are forwarded to FastAPI for multi-turn context (FS-07). */
export const MAX_HISTORY_LOGS = 8;
/** Mirrors FastAPI NonEmptyText max_length (2000) for RagChatHistoryItem.content (AI-05). */
export const MAX_CHAT_HISTORY_CONTENT_LENGTH = 2000;
export const CHAT_AI_TIMEOUT_MS = 30_000;
export const DEFAULT_EXTERNAL_CHAT_RATE_LIMIT = 10;
export const DEFAULT_VERIFICATION_RATE_LIMIT = 5;
export const DEFAULT_VERIFICATION_RATE_WINDOW_MS = 15 * 60_000;
export const EXTERNAL_VERIFICATION_TTL_MS = 24 * 60 * 60_000;
const SESSION_TITLE_MAX_LENGTH = 60;

const VALID_INTENTS: ReadonlySet<string> = new Set<IntentLabel>([
  'product_inquiry',
  'transaction',
  'complaint',
  'business_operations',
  'other',
  'out_of_domain',
]);

const VALID_AGENTS: ReadonlySet<string> = new Set<SpecializedAgentId>([
  'knowledge_agent',
  'transaction_agent',
  'complaint_agent',
  'operations_agent',
]);

export interface ChatAiClient {
  ragChat(payload: RagChatRequest, call?: AiCallContext): Promise<RagChatData>;
  agentChat?(payload: AgentChatRequest, call?: AiCallContext): Promise<AgentChatData>;
}

export interface ChatRateLimiter {
  consume(key: string): void;
}

export interface ChatServiceDependencies {
  repository?: ChatRepository | undefined;
  aiClient: ChatAiClient;
  rateLimiter?: ChatRateLimiter | undefined;
  externalRateLimiter?: ChatRateLimiter | undefined;
  verificationRateLimiter?: ChatRateLimiter | undefined;
  aiV2Enabled?: boolean | undefined;
  envOverride?: Readonly<Record<string, string | undefined>> | undefined;
  now?: (() => number) | undefined;
  timeoutMs?: number | undefined;
}

export type SendChatMessageCommand = Readonly<{
  user: Pick<PublicUser, 'id' | 'role'>;
  message: string;
  sessionId?: string | undefined;
  request?: ExpressRequest | undefined;
}>;

export type SendExternalChatMessageCommand = Readonly<{
  message: string;
  sessionId?: string | undefined;
  verification?: ExternalVerificationInput | undefined;
  clientKey?: string | undefined;
  request?: ExpressRequest | undefined;
}>;

function parseBooleanFlag(raw: string | undefined): boolean {
  return raw?.trim().toLowerCase() === 'true';
}

function generateExternalSessionId(): string {
  return `ext_${randomBytes(24).toString('base64url')}`;
}

function toSourceItem(source: RagSourceItem): ChatSourceItem {
  return Object.freeze({
    source: source.source,
    category: source.category,
    version: source.version ?? null,
    validatedAt: source.validated_at ?? null,
    validationStatus: source.validation_status ?? null,
    chunkId: source.chunk_id ?? null,
    referenceId: source.reference_id ?? null,
  });
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asIntentLabel(value: unknown): IntentLabel | null {
  return typeof value === 'string' && VALID_INTENTS.has(value) ? (value as IntentLabel) : null;
}

function asSpecializedAgentId(value: unknown): SpecializedAgentId | null {
  return typeof value === 'string' && VALID_AGENTS.has(value)
    ? (value as SpecializedAgentId)
    : null;
}

function normalizeStoredSources(value: unknown): readonly ChatSourceItem[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const items: ChatSourceItem[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const candidate = entry as Record<string, unknown>;
    const source = asNullableString(candidate['source']);
    const category = asNullableString(candidate['category']);
    if (source === null || category === null) {
      continue;
    }
    const status = candidate['validationStatus'];
    items.push(
      Object.freeze({
        source,
        category,
        version: asNullableString(candidate['version']),
        validatedAt: asNullableString(candidate['validatedAt']),
        validationStatus: status === 'verified' || status === 'draft' ? status : null,
        chunkId: asNullableString(candidate['chunkId']),
        referenceId: asNullableString(candidate['referenceId']),
      }),
    );
  }
  return items;
}

function normalizeStoredStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === 'string');
}

export function toSessionSummary(record: ChatSessionRecord): ChatSessionSummary {
  return Object.freeze({
    id: record.id,
    title: record.title,
    channel: record.channel,
    messageCount: record.messageCount,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  });
}

export function toHistoryEntry(record: ChatLogRecord): ChatHistoryEntry {
  const intent = asIntentLabel(record.intent);
  const agentId = asSpecializedAgentId(record.agentId);
  const skillsUsed = normalizeStoredStringArray(record.skillsUsed);
  const confidence =
    typeof record.confidence === 'number' && Number.isFinite(record.confidence)
      ? record.confidence
      : null;

  return Object.freeze({
    id: record.id,
    message: record.message,
    reply: record.reply,
    isRelevant: record.isRelevant,
    toolsCalled: normalizeStoredStringArray(record.toolsCalled),
    sources: normalizeStoredSources(record.sourcesJson),
    isFallback: record.isFallback,
    latencyMs: record.latencyMs,
    createdAt: record.createdAt.toISOString(),
    ...(intent !== null ? { intent } : {}),
    ...(confidence !== null ? { confidence } : {}),
    ...(agentId !== null ? { agentId } : {}),
    ...(skillsUsed.length > 0 ? { skillsUsed } : {}),
  });
}

function buildSessionTitle(message: string): string {
  const compact = message.replace(/\s+/g, ' ').trim();
  return compact.length > SESSION_TITLE_MAX_LENGTH
    ? `${compact.slice(0, SESSION_TITLE_MAX_LENGTH - 1)}…`
    : compact;
}

function clampHistoryContent(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_CHAT_HISTORY_CONTENT_LENGTH) {
    return trimmed;
  }
  return `${trimmed.slice(0, MAX_CHAT_HISTORY_CONTENT_LENGTH - 1).trimEnd()}…`;
}

function buildHistory(logs: readonly ChatLogRecord[]): RagChatHistoryItem[] {
  const history: RagChatHistoryItem[] = [];
  for (const log of logs) {
    if (log.isFallback || log.reply === null || log.isRelevant === false) {
      continue;
    }
    const userContent = clampHistoryContent(log.message);
    const assistantContent = clampHistoryContent(log.reply);
    if (userContent.length === 0 || assistantContent.length === 0) {
      continue;
    }
    history.push({ role: 'user', content: userContent });
    history.push({ role: 'assistant', content: assistantContent });
  }
  return history;
}

export class ChatService {
  private readonly repository: ChatRepository;
  private readonly aiClient: ChatAiClient;
  private readonly rateLimiter: ChatRateLimiter;
  private readonly externalRateLimiter: ChatRateLimiter;
  private readonly verificationRateLimiter: ChatRateLimiter;
  private readonly aiV2Enabled: boolean;
  private readonly now: () => number;
  private readonly timeoutMs: number;

  public constructor(dependencies: ChatServiceDependencies) {
    this.repository = dependencies.repository ?? new PrismaChatRepository();
    this.aiClient = dependencies.aiClient;
    this.now = dependencies.now ?? (() => Date.now());
    const env = dependencies.envOverride ?? process.env;
    this.aiV2Enabled = dependencies.aiV2Enabled ?? parseBooleanFlag(env['AI_V2_ENABLED']);
    this.rateLimiter =
      dependencies.rateLimiter ??
      new SlidingWindowRateLimiter({
        limit: DEFAULT_CHAT_RATE_LIMIT,
        windowMs: DEFAULT_CHAT_RATE_WINDOW_MS,
        now: this.now,
      });
    this.externalRateLimiter =
      dependencies.externalRateLimiter ??
      new SlidingWindowRateLimiter({
        limit: DEFAULT_EXTERNAL_CHAT_RATE_LIMIT,
        windowMs: DEFAULT_CHAT_RATE_WINDOW_MS,
        now: this.now,
      });
    this.verificationRateLimiter =
      dependencies.verificationRateLimiter ??
      new SlidingWindowRateLimiter({
        limit: DEFAULT_VERIFICATION_RATE_LIMIT,
        windowMs: DEFAULT_VERIFICATION_RATE_WINDOW_MS,
        now: this.now,
      });
    this.timeoutMs = dependencies.timeoutMs ?? CHAT_AI_TIMEOUT_MS;
  }

  public async sendMessage(command: SendChatMessageCommand): Promise<SendChatMessageData> {
    return this.sendInternalMessage(command);
  }

  public async sendInternalMessage(command: SendChatMessageCommand): Promise<SendChatMessageData> {
    const message = command.message.trim();
    this.rateLimiter.consume(command.user.id);

    let session: ChatSessionRecord;
    let history: RagChatHistoryItem[] = [];

    if (command.sessionId !== undefined) {
      const existing = await this.repository.findSessionForUser(command.sessionId, command.user.id);
      if (!existing) {
        throw createNotFoundError('Chat session was not found.');
      }
      session = existing;
      history = buildHistory(await this.repository.listRecentLogs(session.id, MAX_HISTORY_LOGS));
    } else {
      session = await this.repository.createSession({
        userId: command.user.id,
        title: buildSessionTitle(message),
      });
    }

    if (this.aiV2Enabled && typeof this.aiClient.agentChat === 'function') {
      return this.executeInternalV2Turn(session, command, message, history);
    }

    return this.executeInternalV1Turn(session, command, message, history);
  }

  private async executeInternalV1Turn(
    session: ChatSessionRecord,
    command: SendChatMessageCommand,
    message: string,
    history: readonly RagChatHistoryItem[],
  ): Promise<SendChatMessageData> {
    const startedAt = this.now();
    let aiData: RagChatData;

    try {
      aiData = await this.aiClient.ragChat(
        {
          message,
          conversation_id: session.id,
          // Role/identity always come from the verified JWT, never from the request body.
          user_role: command.user.role,
          user_id: command.user.id,
          history,
        },
        {
          ...(command.request !== undefined ? { request: command.request } : {}),
          timeoutMs: this.timeoutMs,
        },
      );
    } catch (error) {
      await this.repository.createLog({
        sessionId: session.id,
        userId: command.user.id,
        message,
        reply: null,
        isRelevant: null,
        toolsCalled: [],
        sources: [],
        latencyMs: Math.max(0, this.now() - startedAt),
        isFallback: true,
      });
      throw error;
    }

    const latencyMs = Math.max(0, this.now() - startedAt);
    const sources = aiData.sources.map(toSourceItem);
    const toolsCalled = [...aiData.tools_called];

    await this.repository.createLog({
      sessionId: session.id,
      userId: command.user.id,
      message,
      reply: aiData.reply,
      isRelevant: aiData.is_relevant,
      toolsCalled,
      sources,
      latencyMs,
      isFallback: aiData.is_fallback,
    });

    return Object.freeze({
      sessionId: session.id,
      reply: aiData.reply,
      isRelevant: aiData.is_relevant,
      toolsCalled,
      sources,
      isFallback: aiData.is_fallback,
      latencyMs,
    });
  }

  private async executeInternalV2Turn(
    session: ChatSessionRecord,
    command: SendChatMessageCommand,
    message: string,
    history: readonly RagChatHistoryItem[],
  ): Promise<SendChatMessageData> {
    const startedAt = this.now();
    const activeWorkflow = hydrateActiveWorkflow(session.workflowStateJson);
    let aiData: AgentChatData;

    try {
      aiData = await this.aiClient.agentChat!(
        {
          message,
          conversation_id: session.id,
          actor: {
            audience: 'internal',
            role: command.user.role,
            channel: 'web',
            principal_id: command.user.id,
            verified_phone: null,
            permissions: [],
          },
          history,
          active_workflow: activeWorkflow ?? null,
        },
        {
          ...(command.request !== undefined ? { request: command.request } : {}),
          timeoutMs: this.timeoutMs,
        },
      );
    } catch (error) {
      await this.repository.createLog({
        sessionId: session.id,
        userId: command.user.id,
        message,
        reply: null,
        isRelevant: null,
        toolsCalled: [],
        sources: [],
        latencyMs: Math.max(0, this.now() - startedAt),
        isFallback: true,
      });
      throw error;
    }

    const latencyMs = Math.max(0, this.now() - startedAt);
    const sources = aiData.sources.map(toSourceItem);
    const toolsCalled = [...aiData.tools_called];
    const skillsUsed = [...aiData.selected_skills];
    const intent = aiData.intent_prediction?.intent ?? null;
    const confidence = aiData.intent_prediction?.confidence ?? null;
    const isRelevant = aiData.status !== 'rejected';
    const nextWorkflowState = serializeWorkflowState(aiData);

    await this.repository.createLog({
      sessionId: session.id,
      userId: command.user.id,
      message,
      reply: aiData.reply,
      isRelevant,
      intent,
      confidence,
      agentId: aiData.agent_id,
      skillsUsed,
      toolsCalled,
      sources,
      latencyMs,
      isFallback: aiData.is_fallback,
      workflowStateJson: nextWorkflowState,
      updateWorkflowState: true,
    });

    return Object.freeze({
      sessionId: session.id,
      reply: aiData.reply,
      isRelevant,
      toolsCalled,
      sources,
      isFallback: aiData.is_fallback,
      latencyMs,
      intent,
      confidence,
      agentId: aiData.agent_id,
      route: aiData.route,
      status: aiData.status,
      skillsUsed,
      needsClarification:
        aiData.status === 'clarification' || aiData.intent_prediction?.needs_clarification === true,
      pendingConfirmation: toClientPendingConfirmation(aiData.pending_confirmation),
    });
  }

  public async sendExternalMessage(
    command: SendExternalChatMessageCommand,
  ): Promise<SendExternalChatMessageData> {
    const rateKey = `external:${command.clientKey?.trim() || 'anonymous'}`;
    this.externalRateLimiter.consume(rateKey);

    if (!this.aiV2Enabled || typeof this.aiClient.agentChat !== 'function') {
      throw createServiceUnavailableError(
        'Layanan asisten pelanggan sedang tidak aktif saat ini. Silakan hubungi tim Catering Si Kembar.',
      );
    }

    if (
      typeof this.repository.createExternalSession !== 'function' ||
      typeof this.repository.findExternalWebSession !== 'function'
    ) {
      throw createServiceUnavailableError('Penyimpanan sesi pelanggan belum tersedia.');
    }

    const message = command.message.trim();
    let session: ChatSessionRecord;
    let history: RagChatHistoryItem[] = [];

    if (command.sessionId !== undefined) {
      // Strictly scoped to audience=EXTERNAL & channel=WEB (E24).
      const existing = await this.repository.findExternalWebSession(command.sessionId);
      if (!existing) {
        throw createNotFoundError('Sesi percakapan tidak ditemukan.');
      }
      session = existing;
      history = buildHistory(await this.repository.listRecentLogs(session.id, MAX_HISTORY_LOGS));
    } else {
      session = await this.repository.createExternalSession({
        id: generateExternalSessionId(),
        title: buildSessionTitle(message),
        customerId: null,
        customerPhone: null,
      });
    }

    const verificationExpired =
      session.customerPhone !== null &&
      this.now() - session.updatedAt.getTime() > EXTERNAL_VERIFICATION_TTL_MS;
    let verifiedPhone = verificationExpired ? null : (session.customerPhone ?? null);
    let verifiedCustomerId = verificationExpired ? null : (session.customerId ?? null);
    let verifiedOrderNumber: string | null = verificationExpired
      ? null
      : extractPersistedVerifiedOrderNumber(session.workflowStateJson);
    let verificationNote: string | null = null;

    if (command.verification !== undefined) {
      const normalizedIncomingPhone = normalizeWhatsappNumber(command.verification.phone);
      const normalizedOrderNumber = command.verification.orderNumber.trim().toUpperCase();
      // Rate-limit verification across phone, orderNumber, and session to prevent both
      // brute-forcing phones against a known orderNumber and brute-forcing order suffixes.
      let verificationAllowed = true;
      const verificationKeys: string[] = [
        `verify:session:${session.id}`,
        ...(normalizedOrderNumber.length > 0 ? [`verify:order:${normalizedOrderNumber}`] : []),
        ...(normalizedIncomingPhone !== null ? [`verify:phone:${normalizedIncomingPhone}`] : []),
      ];
      for (const verificationKey of verificationKeys) {
        try {
          this.verificationRateLimiter.consume(verificationKey);
        } catch (error) {
          if (!(error instanceof ApiHttpError) || error.status !== 429) {
            throw error;
          }
          verificationAllowed = false;
          break;
        }
      }
      const boundSessionPhone = session.customerPhone ?? null;
      if (
        boundSessionPhone !== null &&
        normalizedIncomingPhone !== null &&
        normalizedIncomingPhone !== boundSessionPhone
      ) {
        throw createForbiddenError(
          'Sesi ini sudah terikat pada nomor WhatsApp lain. Mulai percakapan baru untuk menggunakan nomor berbeda.',
        );
      }

      const phoneVariants =
        normalizedIncomingPhone !== null
          ? buildIndonesianPhoneVariants(normalizedIncomingPhone)
          : [];
      const matched =
        verificationAllowed &&
        normalizedIncomingPhone !== null &&
        typeof this.repository.verifyExternalOrderOwnership === 'function'
          ? await this.repository.verifyExternalOrderOwnership(
              command.verification.orderNumber,
              phoneVariants,
              normalizedIncomingPhone,
            )
          : null;

      if (matched) {
        verifiedPhone = matched.normalizedPhone;
        verifiedCustomerId = matched.customerId;
        verifiedOrderNumber = matched.orderNumber;
        if (typeof this.repository.bindExternalCustomer === 'function') {
          await this.repository.bindExternalCustomer(session.id, {
            customerId: matched.customerId,
            customerPhone: matched.normalizedPhone,
          });
        }
      } else {
        // Generic non-enumerating feedback: never reveal whether orderNumber exists.
        verificationNote = !verificationAllowed
          ? 'Percobaan verifikasi untuk nomor ini sudah terlalu sering. Silakan coba lagi sekitar 15 menit lagi. Anda tetap dapat menanyakan menu, harga, atau aturan pemesanan.'
          : 'Kombinasi nomor pesanan dan nomor WhatsApp belum cocok. Anda tetap dapat menanyakan menu, harga, atau aturan pemesanan, lalu periksa kembali data pesanan Anda.';
      }
    }

    const isCustomerVerified = verifiedPhone !== null;
    const startedAt = this.now();
    const activeWorkflow = hydrateActiveWorkflow(session.workflowStateJson);
    let aiData: AgentChatData;

    try {
      aiData = await this.aiClient.agentChat(
        {
          message,
          conversation_id: session.id,
          // Strictly server-derived EXTERNAL actor; never accepts role/audience from request body.
          actor: {
            audience: 'external',
            role: isCustomerVerified ? 'CUSTOMER' : 'GUEST',
            channel: 'web',
            principal_id: verifiedCustomerId,
            verified_phone: verifiedPhone,
            ...(verifiedOrderNumber !== null ? { verified_order_number: verifiedOrderNumber } : {}),
            permissions: [],
          },
          history,
          active_workflow: activeWorkflow ?? null,
        },
        {
          ...(command.request !== undefined ? { request: command.request } : {}),
          timeoutMs: this.timeoutMs,
        },
      );
    } catch (error) {
      await this.repository.createLog({
        sessionId: session.id,
        userId: null,
        message,
        reply: null,
        isRelevant: null,
        toolsCalled: [],
        sources: [],
        latencyMs: Math.max(0, this.now() - startedAt),
        isFallback: true,
      });
      throw error;
    }

    const latencyMs = Math.max(0, this.now() - startedAt);
    const safeSources = sanitizeExternalSources(aiData.sources.map(toSourceItem));
    const intent = aiData.intent_prediction?.intent ?? null;
    const confidence = aiData.intent_prediction?.confidence ?? null;
    const isRelevant = aiData.status !== 'rejected';
    const nextWorkflowState = mergePersistedSessionState(
      serializeWorkflowState(aiData),
      verifiedOrderNumber,
    );

    await this.repository.createLog({
      sessionId: session.id,
      userId: null,
      message,
      reply: aiData.reply,
      isRelevant,
      intent,
      confidence,
      agentId: aiData.agent_id,
      skillsUsed: [...aiData.selected_skills],
      toolsCalled: [...aiData.tools_called],
      sources: safeSources,
      latencyMs,
      isFallback: aiData.is_fallback,
      workflowStateJson: nextWorkflowState,
      updateWorkflowState: true,
    });

    // External responses strictly omit internal debug metadata (allowedTools, overrideReason, traceId, raw confidence, tokensUsed).
    return Object.freeze({
      sessionId: session.id,
      reply: aiData.reply,
      status: aiData.status,
      needsClarification:
        aiData.status === 'clarification' || aiData.intent_prediction?.needs_clarification === true,
      pendingConfirmation: toClientPendingConfirmation(aiData.pending_confirmation),
      sources: safeSources,
      isFallback: aiData.is_fallback,
      isCustomerVerified,
      verifiedOrderNumber,
      ...(verificationNote !== null ? { verificationNote } : {}),
    });
  }

  public async listSessions(
    userId: string,
    pagination: PaginationQuery,
  ): Promise<ChatPage<ChatSessionSummary>> {
    const page = await this.repository.listSessionsForUser(userId, {
      offset: pagination.offset,
      limit: pagination.limit,
    });
    return Object.freeze({ items: page.items.map(toSessionSummary), total: page.total });
  }

  public async listSessionMessages(
    userId: string,
    sessionId: string,
    pagination: PaginationQuery,
  ): Promise<ChatPage<ChatHistoryEntry>> {
    // Sessions are private to their owner; other users get 404 to avoid existence leaks.
    const session = await this.repository.findSessionForUser(sessionId, userId);
    if (!session) {
      throw createNotFoundError('Chat session was not found.');
    }
    const page = await this.repository.listLogs(session.id, {
      offset: pagination.offset,
      limit: pagination.limit,
    });
    const items = page.items.map(toHistoryEntry);
    const activeWorkflow = hydrateActiveWorkflow(session.workflowStateJson);
    const isLastPage = pagination.offset + items.length >= page.total;
    if (isLastPage && items.length > 0 && activeWorkflow?.pending_confirmation) {
      const pendingSummary = toClientPendingConfirmation(activeWorkflow.verified_entities);
      const expiresAtMs = pendingSummary?.expiresAt ? Date.parse(pendingSummary.expiresAt) : NaN;
      const isExpired = Number.isFinite(expiresAtMs) && expiresAtMs <= this.now();
      if (pendingSummary && !isExpired) {
        const lastIndex = items.length - 1;
        const lastEntry = items[lastIndex];
        if (lastEntry) {
          items[lastIndex] = Object.freeze({
            ...lastEntry,
            pendingConfirmation: pendingSummary,
          });
        }
      }
    }
    return Object.freeze({ items, total: page.total });
  }

  public async deleteSession(userId: string, sessionId: string): Promise<void> {
    const deleted = await this.repository.deleteSessionForUser(sessionId, userId);
    if (!deleted) {
      throw createNotFoundError('Chat session was not found.');
    }
  }

  public async deleteAllSessions(userId: string): Promise<{ deletedCount: number }> {
    const deletedCount = await this.repository.deleteAllSessionsForUser(userId);
    return { deletedCount };
  }
}
