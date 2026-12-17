import type { AgentChatData, ChatSourceItem } from '@smart-catering/types';
import { ApiHttpError } from '../../lib/errors.js';
import {
  DEFAULT_CHAT_RATE_WINDOW_MS,
  SlidingWindowRateLimiter,
} from '../../modules/chat/rate-limit.js';
import type { ChatRateLimiter } from '../../modules/chat/service.js';
import {
  hydrateActiveWorkflow,
  sanitizeExternalSources,
  serializeWorkflowState,
} from '../../modules/chat/workflow-state.js';
import { formatMarkdownForWhatsapp, formatWahaDebugFooter } from './format.js';
import { WhatsappIdentityResolver } from './identity-resolver.js';
import { maskPhoneForLog, normalizeWhatsappNumber } from './phone.js';
import { clampWahaHistoryContent } from './prisma-adapters.js';
import type {
  WahaActorRole,
  WahaAgentClientPort,
  WahaAudience,
  WahaChatHistoryTurn,
  WahaChatLogEntry,
  WahaChatLogPort,
  WahaExternalCustomer,
  WahaGetOrCreateSessionInput,
  WahaInboundWebhookPayload,
  WahaLogger,
  WahaOutboundPort,
  WahaOutboundSendResult,
  WahaRagChatInput,
  WahaRagChatOutput,
  WahaRagClientPort,
  WahaRagSourceItem,
  WahaRegisteredUser,
  WahaResolvedActorRole,
  WahaSessionRecord,
  WahaStatusResponseData,
  WahaUserDirectoryPort,
  WahaWebhookHandlingResult,
  WhatsappIdentityResolverPort,
} from './types.js';

export const WAHA_PROTOTYPE_NOTICE =
  'Integrasi WAHA hanya untuk prototype internal menggunakan nomor cadangan dengan izin PIC (whitelist staf terdaftar). Gunakan WhatsApp Cloud API nomor uji atau fallback In-App & Email bila sesi terputus.';

export const AI_UNAVAILABLE_FALLBACK_REPLY =
  'Maaf, layanan asisten AI sedang sibuk atau tidak dapat dijangkau saat ini. Fitur operasional utama di aplikasi web tetap berjalan normal. Silakan coba beberapa saat lagi.';

export const AI_QUOTA_FALLBACK_REPLY =
  'Maaf, kuota layanan asisten AI sedang mencapai batas sementara. Fitur operasional utama di aplikasi web tetap berjalan normal. Silakan coba kembali beberapa saat lagi.';

export const AI_TIMEOUT_FALLBACK_REPLY =
  'Maaf, layanan asisten AI membutuhkan waktu terlalu lama untuk merespons. Fitur operasional utama di aplikasi web tetap berjalan normal. Silakan ulangi pertanyaan Anda beberapa saat lagi.';

export const EXTERNAL_V2_DISABLED_REPLY =
  'Maaf, asisten otomatis pelanggan Catering Si Kembar sedang dalam pemeliharaan sementara. Silakan hubungi admin kami atau coba kembali beberapa saat lagi.';

export const EXTERNAL_RATE_LIMIT_REPLY =
  'Mohon maaf, terlalu banyak pesan dalam waktu singkat. Silakan tunggu sekitar satu menit sebelum mengirim pertanyaan berikutnya.';

export const DEFAULT_WAHA_EXTERNAL_RATE_LIMIT = 10;

const DEFAULT_HISTORY_LIMIT = 6;
const DEFAULT_RAG_TIMEOUT_MS = 30_000;
export const DEFAULT_WAHA_TYPING_REFRESH_MS = 8_000;
export const MAX_RAG_MESSAGE_LENGTH = 2_000;
export const DEFAULT_MAX_PROCESSED_INBOUND_IDS = 2_000;
export const DEFAULT_MAX_IN_MEMORY_CHAT_LOGS = 1_000;

const DEFAULT_LOGGER: WahaLogger = {
  info: (payload) => console.info(JSON.stringify(payload)),
  warn: (payload) => console.warn(JSON.stringify(payload)),
  error: (payload) => console.error(JSON.stringify(payload)),
};

export class AiServiceUpstreamError extends Error {
  public readonly statusCode: number;
  public readonly code: 'AI_TIMEOUT' | 'AI_QUOTA_EXCEEDED' | 'AI_UNAVAILABLE';

  public constructor(
    code: 'AI_TIMEOUT' | 'AI_QUOTA_EXCEEDED' | 'AI_UNAVAILABLE',
    statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'AiServiceUpstreamError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class InMemoryWahaUserDirectory implements WahaUserDirectoryPort {
  private readonly users = new Map<string, WahaRegisteredUser>();
  private readonly externalCustomers = new Map<string, WahaExternalCustomer>();

  public constructor(
    initialUsers: readonly WahaRegisteredUser[] = [],
    initialExternalCustomers: readonly WahaExternalCustomer[] = [],
  ) {
    for (const user of initialUsers) {
      const normalized = normalizeWhatsappNumber(user.whatsappNumber);
      if (!normalized) {
        continue;
      }
      this.users.set(normalized, {
        ...user,
        whatsappNumber: normalized,
      });
    }
    for (const customer of initialExternalCustomers) {
      const normalized = normalizeWhatsappNumber(customer.phone);
      if (!normalized) {
        continue;
      }
      this.externalCustomers.set(normalized, {
        ...customer,
        phone: normalized,
      });
    }
  }

  public async findByWhatsappNumber(normalizedPhone: string): Promise<WahaRegisteredUser | null> {
    const normalized = normalizeWhatsappNumber(normalizedPhone);
    if (!normalized) {
      return null;
    }
    return this.users.get(normalized) ?? null;
  }

  public async findExternalCustomerByPhone(
    normalizedPhone: string,
  ): Promise<WahaExternalCustomer | null> {
    const normalized = normalizeWhatsappNumber(normalizedPhone);
    if (!normalized) {
      return null;
    }
    return this.externalCustomers.get(normalized) ?? null;
  }

  public async countWhitelistedUsers(): Promise<number> {
    return this.users.size;
  }

  public removeUserByWhatsappNumber(phone: string): void {
    const normalized = normalizeWhatsappNumber(phone);
    if (normalized) {
      this.users.delete(normalized);
    }
  }
}

export function parseWhitelistUsersFromEnv(
  rawWhitelist: string | undefined,
): readonly WahaRegisteredUser[] {
  if (!rawWhitelist || rawWhitelist.trim().length === 0) {
    return [];
  }

  const results: WahaRegisteredUser[] = [];
  for (const rawEntry of rawWhitelist.split(',')) {
    const entry = rawEntry.trim();
    if (!entry) {
      continue;
    }

    const parts = entry.split(':').map((part) => part.trim());
    const phonePart = parts[0] ?? '';
    const rolePart = (parts[1] ?? 'STAFF').toUpperCase();
    const userIdPart = parts[2];

    const normalized = normalizeWhatsappNumber(phonePart);
    if (!normalized) {
      continue;
    }

    const role: WahaActorRole = rolePart === 'ADMIN' ? 'ADMIN' : 'STAFF';
    results.push({
      userId: userIdPart && userIdPart.length > 0 ? userIdPart : `wa_user_${normalized.slice(-4)}`,
      role,
      whatsappNumber: normalized,
    });
  }
  return results;
}

export class InMemoryWahaChatLogStore implements WahaChatLogPort {
  private readonly entries: WahaChatLogEntry[] = [];
  private readonly sessions = new Map<string, WahaSessionRecord>();
  private readonly maxEntries: number;
  private seq = 0;

  public constructor(maxEntries = DEFAULT_MAX_IN_MEMORY_CHAT_LOGS) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  public async hasProcessedInboundMessage(inboundMessageId: string): Promise<boolean> {
    const trimmed = inboundMessageId.trim();
    return this.entries.some((entry) => entry.inboundMessageId === trimmed);
  }

  public async getOrCreateSession(input: WahaGetOrCreateSessionInput): Promise<WahaSessionRecord> {
    if (input.audience === 'INTERNAL' && input.userId) {
      const roleTag = input.userRole ?? 'STAFF';
      // PR #135 Blocker 2: Clear stale workflow states for other users on this phone or old roles of this user
      for (const [key, session] of this.sessions.entries()) {
        if (session.audience !== 'INTERNAL') {
          continue;
        }
        const differentUserSamePhone =
          session.whatsappNumber === input.whatsappNumber && session.userId !== input.userId;
        const sameUserDifferentRole =
          session.userId === input.userId && session.userRole !== roleTag;
        if (differentUserSamePhone || sameUserDifferentRole) {
          this.sessions.set(key, Object.freeze({ ...session, workflowStateJson: null }));
        }
      }

      const key = `INTERNAL:${input.userId}:${roleTag}`;
      const existing = this.sessions.get(key);
      if (existing) {
        return existing;
      }

      this.seq += 1;
      const hasPriorRoleForUser = Array.from(this.sessions.values()).some(
        (s) => s.audience === 'INTERNAL' && s.userId === input.userId,
      );
      const sessionId = hasPriorRoleForUser
        ? `wa_${input.userId}_${roleTag.toLowerCase()}_${this.seq}`
        : `wa_${input.userId}`;
      const created: WahaSessionRecord = Object.freeze({
        id: sessionId,
        audience: 'INTERNAL',
        whatsappNumber: input.whatsappNumber,
        userId: input.userId,
        userRole: roleTag,
        workflowStateJson: null,
      });
      this.sessions.set(key, created);
      return created;
    }

    const key = `${input.audience}:${input.whatsappNumber}`;
    const existing = this.sessions.get(key);
    if (existing) {
      return existing;
    }
    this.seq += 1;
    const created: WahaSessionRecord = Object.freeze({
      id: `wa_${input.audience.toLowerCase()}_${input.whatsappNumber}_${this.seq}`,
      audience: input.audience,
      whatsappNumber: input.whatsappNumber,
      workflowStateJson: null,
    });
    this.sessions.set(key, created);
    return created;
  }

  public async clearInternalWorkflowStatesForPhone(whatsappNumber: string): Promise<void> {
    const normalized = normalizeWhatsappNumber(whatsappNumber);
    if (!normalized) {
      return;
    }
    for (const [key, session] of this.sessions.entries()) {
      if (session.audience === 'INTERNAL' && session.whatsappNumber === normalized) {
        this.sessions.set(key, Object.freeze({ ...session, workflowStateJson: null }));
      }
    }
  }

  public async recordExchange(entry: WahaChatLogEntry): Promise<void> {
    if (this.entries.length >= this.maxEntries) {
      this.entries.shift();
    }
    this.entries.push(entry);

    if (entry.updateWorkflowState) {
      for (const [key, session] of this.sessions.entries()) {
        if (session.id === entry.conversationId) {
          this.sessions.set(
            key,
            Object.freeze({ ...session, workflowStateJson: entry.workflowStateJson ?? null }),
          );
          break;
        }
      }
    }
  }

  public async getRecentHistory(
    conversationId: string,
    limit = DEFAULT_HISTORY_LIMIT,
  ): Promise<readonly WahaChatHistoryTurn[]> {
    const matching = this.entries.filter(
      (entry) => entry.conversationId === conversationId && !entry.isFallback,
    );
    const turns: WahaChatHistoryTurn[] = [];
    for (const entry of matching) {
      const userContent = clampWahaHistoryContent(entry.userMessage);
      const assistantContent = clampWahaHistoryContent(entry.assistantReply);
      if (userContent.length === 0 || assistantContent.length === 0) {
        continue;
      }
      turns.push({ role: 'user', content: userContent });
      turns.push({ role: 'assistant', content: assistantContent });
    }
    return turns.slice(-Math.max(0, limit));
  }

  public listEntries(): readonly WahaChatLogEntry[] {
    return [...this.entries];
  }

  public getSessionByAudienceAndPhone(
    audience: WahaAudience,
    whatsappNumber: string,
  ): WahaSessionRecord | undefined {
    const normalized = normalizeWhatsappNumber(whatsappNumber);
    if (!normalized) {
      return undefined;
    }
    const matching = Array.from(this.sessions.values()).filter(
      (s) => s.audience === audience && s.whatsappNumber === normalized,
    );
    return matching.at(-1);
  }
}

export interface HttpRagClientConfig {
  readonly baseUrl: string;
  readonly internalToken: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

export class HttpWahaRagClient implements WahaRagClientPort {
  private readonly baseUrl: string;
  private readonly internalToken: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  public constructor(config: HttpRagClientConfig) {
    this.baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
    this.internalToken = config.internalToken.trim();
    this.timeoutMs = config.timeoutMs ?? DEFAULT_RAG_TIMEOUT_MS;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  public async chat(input: WahaRagChatInput): Promise<WahaRagChatOutput> {
    if (!this.baseUrl || !this.internalToken) {
      throw new AiServiceUpstreamError(
        'AI_UNAVAILABLE',
        503,
        'AI service integration is not configured.',
      );
    }

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/api/v1/rag/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Internal-Token': this.internalToken,
          'X-Request-Id': input.requestId,
        },
        body: JSON.stringify({
          message: input.message,
          conversation_id: input.conversationId,
          user_id: input.userId,
          user_role: input.userRole,
          history: input.history,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError')
      ) {
        throw new AiServiceUpstreamError('AI_TIMEOUT', 504, 'AI service request timed out.');
      }
      throw new AiServiceUpstreamError('AI_UNAVAILABLE', 503, 'AI service is unreachable.');
    }

    if (response.status === 429) {
      throw new AiServiceUpstreamError(
        'AI_QUOTA_EXCEEDED',
        429,
        'AI LLM quota temporarily exceeded.',
      );
    }

    if (response.status === 504) {
      throw new AiServiceUpstreamError('AI_TIMEOUT', 504, 'AI upstream timed out.');
    }

    if (!response.ok) {
      throw new AiServiceUpstreamError(
        'AI_UNAVAILABLE',
        503,
        `AI service returned HTTP ${response.status}.`,
      );
    }

    const envelope = (await response.json()) as {
      data?: {
        reply?: unknown;
        is_relevant?: unknown;
        tools_called?: unknown;
        sources?: unknown;
        tokens_used?: unknown;
        is_fallback?: unknown;
      };
    };

    const reply = envelope.data?.reply;
    if (typeof reply !== 'string' || reply.trim().length === 0) {
      throw new AiServiceUpstreamError(
        'AI_UNAVAILABLE',
        503,
        'AI service returned an invalid reply payload.',
      );
    }

    const rawTools = Array.isArray(envelope.data?.tools_called) ? envelope.data.tools_called : [];
    const toolsCalled = rawTools.filter((item): item is string => typeof item === 'string');

    const rawSources = Array.isArray(envelope.data?.sources) ? envelope.data.sources : [];
    const sources: WahaRagSourceItem[] = [];
    for (const rawItem of rawSources) {
      if (typeof rawItem !== 'object' || rawItem === null) {
        continue;
      }
      const record = rawItem as Record<string, unknown>;
      const source = typeof record['source'] === 'string' ? record['source'].trim() : '';
      if (!source) {
        continue;
      }
      const category =
        typeof record['category'] === 'string' && record['category'].trim().length > 0
          ? record['category'].trim()
          : undefined;
      const version =
        typeof record['version'] === 'string' && record['version'].trim().length > 0
          ? record['version'].trim()
          : undefined;
      const validatedAt =
        typeof record['validated_at'] === 'string' && record['validated_at'].trim().length > 0
          ? record['validated_at'].trim()
          : undefined;
      const validationStatus =
        typeof record['validation_status'] === 'string' &&
        record['validation_status'].trim().length > 0
          ? record['validation_status'].trim()
          : undefined;
      const referenceId =
        typeof record['reference_id'] === 'string' && record['reference_id'].trim().length > 0
          ? record['reference_id'].trim()
          : undefined;

      sources.push({
        source,
        ...(category ? { category } : {}),
        ...(version ? { version } : {}),
        ...(validatedAt ? { validatedAt } : {}),
        ...(validationStatus ? { validationStatus } : {}),
        ...(referenceId ? { referenceId } : {}),
      });
    }

    const rawTokens = envelope.data?.tokens_used;
    const tokensUsed =
      typeof rawTokens === 'number' && Number.isFinite(rawTokens) ? rawTokens : null;

    return {
      reply,
      isRelevant: Boolean(envelope.data?.is_relevant ?? true),
      toolsCalled,
      sources,
      tokensUsed,
      isFallback: Boolean(envelope.data?.is_fallback ?? false),
    };
  }
}

export interface WahaIntegrationServiceDeps {
  readonly wahaClient: WahaOutboundPort;
  readonly userDirectory: WahaUserDirectoryPort;
  readonly chatLogStore: WahaChatLogPort;
  readonly ragClient: WahaRagClientPort;
  readonly agentClient?: WahaAgentClientPort;
  readonly aiV2Enabled?: boolean;
  readonly externalChatEnabled?: boolean;
  /** Future-ready hook for multi-session (2-number) topologies without changing DB/harness. */
  readonly sessionAudienceOverrides?: Readonly<Record<string, WahaAudience>>;
  readonly externalRateLimiter?: ChatRateLimiter;
  readonly identityResolver?: WhatsappIdentityResolverPort;
  readonly debugFooterEnabled?: boolean;
  readonly debugIncludeExternal?: boolean;
  readonly typingRefreshMs?: number;
  readonly fallbackMode?: 'IN_APP_AND_EMAIL' | 'CLOUD_API_TEST';
  readonly maxProcessedInboundIds?: number;
  readonly logger?: WahaLogger;
  readonly nowImpl?: () => Date;
}

export interface WahaReminderSendInput {
  readonly recipientPhone: string;
  readonly text: string;
  readonly idempotencyKey: string;
  readonly requestId: string;
}

function toWahaSourceItems(sources: AgentChatData['sources']): readonly ChatSourceItem[] {
  return sources.map((source) =>
    Object.freeze({
      source: source.source,
      category: source.category,
      version: source.version ?? null,
      validatedAt: source.validated_at ?? null,
      validationStatus: source.validation_status ?? null,
      chunkId: source.chunk_id ?? null,
      referenceId: source.reference_id ?? null,
    }),
  );
}

export class WahaIntegrationService {
  private readonly wahaClient: WahaOutboundPort;
  private readonly userDirectory: WahaUserDirectoryPort;
  private readonly chatLogStore: WahaChatLogPort;
  private readonly ragClient: WahaRagClientPort;
  private readonly agentClient: WahaAgentClientPort | undefined;
  private readonly aiV2Enabled: boolean;
  private readonly externalChatEnabled: boolean;
  private readonly sessionAudienceOverrides: Readonly<Record<string, WahaAudience>>;
  private readonly externalRateLimiter: ChatRateLimiter;
  private readonly identityResolver: WhatsappIdentityResolverPort;
  private readonly debugFooterEnabled: boolean;
  private readonly debugIncludeExternal: boolean;
  private readonly typingRefreshMs: number;
  private readonly fallbackMode: 'IN_APP_AND_EMAIL' | 'CLOUD_API_TEST';
  private readonly maxProcessedInboundIds: number;
  private readonly logger: WahaLogger;
  private readonly nowImpl: () => Date;
  private readonly processedInboundIds = new Set<string>();
  private readonly inFlightInboundIds = new Set<string>();
  private readonly phoneLocks = new Map<string, Promise<void>>();

  public constructor(deps: WahaIntegrationServiceDeps) {
    this.wahaClient = deps.wahaClient;
    this.userDirectory = deps.userDirectory;
    this.chatLogStore = deps.chatLogStore;
    this.ragClient = deps.ragClient;
    this.agentClient = deps.agentClient;
    this.aiV2Enabled = deps.aiV2Enabled ?? false;
    this.externalChatEnabled = deps.externalChatEnabled ?? false;
    this.sessionAudienceOverrides = deps.sessionAudienceOverrides ?? {};
    this.debugFooterEnabled = deps.debugFooterEnabled ?? false;
    this.debugIncludeExternal = deps.debugIncludeExternal ?? false;
    this.typingRefreshMs = Math.max(0, deps.typingRefreshMs ?? DEFAULT_WAHA_TYPING_REFRESH_MS);
    this.fallbackMode = deps.fallbackMode ?? 'IN_APP_AND_EMAIL';
    this.maxProcessedInboundIds = Math.max(
      1,
      deps.maxProcessedInboundIds ?? DEFAULT_MAX_PROCESSED_INBOUND_IDS,
    );
    this.logger = deps.logger ?? DEFAULT_LOGGER;
    this.nowImpl = deps.nowImpl ?? (() => new Date());
    this.externalRateLimiter =
      deps.externalRateLimiter ??
      new SlidingWindowRateLimiter({
        limit: DEFAULT_WAHA_EXTERNAL_RATE_LIMIT,
        windowMs: DEFAULT_CHAT_RATE_WINDOW_MS,
        now: () => this.nowImpl().getTime(),
      });
    const clientResolveLid = deps.wahaClient.resolveLid?.bind(deps.wahaClient);
    this.identityResolver =
      deps.identityResolver ??
      new WhatsappIdentityResolver({
        ...(clientResolveLid ? { lidLookup: { resolveLid: clientResolveLid } } : {}),
        logger: this.logger,
      });
  }

  private async withPhoneLock<T>(phoneKey: string, task: () => Promise<T>): Promise<T> {
    const previous = this.phoneLocks.get(phoneKey) ?? Promise.resolve();
    let releaseCurrent!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });
    const chained = previous.then(() => current);
    this.phoneLocks.set(phoneKey, chained);

    await previous;
    try {
      return await task();
    } finally {
      releaseCurrent();
      if (this.phoneLocks.get(phoneKey) === chained) {
        this.phoneLocks.delete(phoneKey);
      }
    }
  }

  private async withTypingIndicator<T>(
    chatId: string,
    session: string,
    requestId: string,
    task: () => Promise<T>,
  ): Promise<T> {
    const presenceInput = { to: chatId, session, requestId };
    if (typeof this.wahaClient.sendSeen === 'function') {
      void Promise.resolve(this.wahaClient.sendSeen(presenceInput)).catch(() => undefined);
    }

    const hasStartTyping = typeof this.wahaClient.startTyping === 'function';
    const hasStopTyping = typeof this.wahaClient.stopTyping === 'function';
    if (hasStartTyping) {
      void Promise.resolve(this.wahaClient.startTyping!(presenceInput)).catch(() => undefined);
    }

    let refreshTimer: ReturnType<typeof setInterval> | undefined;
    if (hasStartTyping && this.typingRefreshMs > 0) {
      refreshTimer = setInterval(() => {
        void Promise.resolve(this.wahaClient.startTyping!(presenceInput)).catch(() => undefined);
      }, this.typingRefreshMs);
      if (typeof refreshTimer.unref === 'function') {
        refreshTimer.unref();
      }
    }

    try {
      return await task();
    } finally {
      if (refreshTimer !== undefined) {
        clearInterval(refreshTimer);
      }
      if (hasStopTyping) {
        await Promise.resolve(this.wahaClient.stopTyping!(presenceInput)).catch(() => undefined);
      }
    }
  }

  private markInboundProcessed(messageId: string): void {
    if (this.processedInboundIds.size >= this.maxProcessedInboundIds) {
      const oldestId = this.processedInboundIds.values().next().value;
      if (oldestId !== undefined) {
        this.processedInboundIds.delete(oldestId);
      }
    }
    this.processedInboundIds.add(messageId);
  }

  public async handleInboundWebhook(
    webhook: WahaInboundWebhookPayload,
    requestId: string,
  ): Promise<WahaWebhookHandlingResult> {
    if (webhook.event !== 'message' || webhook.payload.fromMe === true) {
      return { action: 'ignored', eventId: webhook.payload.id, isFallback: false };
    }

    const messageText = webhook.payload.body.trim();
    if (messageText.length === 0) {
      return { action: 'ignored', eventId: webhook.payload.id, isFallback: false };
    }

    const messageId = webhook.payload.id.trim();
    // PR #135 Point 7: Synchronously claim in-flight messageId BEFORE any await to close
    // concurrent duplicate webhook races. Claim is released in finally without marking
    // processed if a transient DB/lookup failure aborts before delivery.
    if (this.processedInboundIds.has(messageId) || this.inFlightInboundIds.has(messageId)) {
      this.logger.info({
        event: 'waha_webhook_duplicate_skipped',
        eventId: messageId,
        requestId,
      });
      return {
        action: 'duplicate_skipped',
        eventId: messageId,
        isFallback: false,
      };
    }

    this.inFlightInboundIds.add(messageId);
    try {
      const resolvedIdentity = await this.identityResolver.resolve(
        webhook.payload.from,
        webhook.session,
        requestId,
      );

      if (resolvedIdentity.status !== 'resolved') {
        if (resolvedIdentity.status === 'invalid') {
          this.logger.warn({
            event: 'waha_invalid_sender_identity_ignored',
            errorCode: resolvedIdentity.errorCode,
            eventId: messageId,
            requestId,
          });
          return { action: 'ignored', eventId: messageId, isFallback: false };
        }

        if (resolvedIdentity.status === 'unresolved') {
          this.markInboundProcessed(messageId);
        }
        this.logger.warn({
          event: 'waha_identity_resolution_rejected',
          sender: maskPhoneForLog(resolvedIdentity.lid),
          status: resolvedIdentity.status,
          errorCode: resolvedIdentity.errorCode,
          eventId: messageId,
          requestId,
        });
        return {
          action: 'rejected_identity_unresolved',
          eventId: messageId,
          isFallback: false,
        };
      }

      const normalizedPhone = resolvedIdentity.normalizedPhone;
      return await this.withPhoneLock(normalizedPhone, async () => {
        const isDuplicateInStore =
          typeof this.chatLogStore.hasProcessedInboundMessage === 'function'
            ? await this.chatLogStore.hasProcessedInboundMessage(messageId)
            : false;
        if (isDuplicateInStore) {
          this.markInboundProcessed(messageId);
          this.logger.info({
            event: 'waha_webhook_duplicate_skipped',
            eventId: messageId,
            requestId,
          });
          return {
            action: 'duplicate_skipped',
            eventId: messageId,
            isFallback: false,
          };
        }

        return this.processClaimedInboundWebhook(
          webhook,
          messageId,
          normalizedPhone,
          resolvedIdentity.replyChatId,
          resolvedIdentity.senderKind,
          messageText,
          requestId,
        );
      });
    } finally {
      this.inFlightInboundIds.delete(messageId);
    }
  }

  private async processClaimedInboundWebhook(
    webhook: WahaInboundWebhookPayload,
    messageId: string,
    normalizedPhone: string,
    replyChatId: string,
    senderKind: 'phone' | 'lid',
    messageText: string,
    requestId: string,
  ): Promise<WahaWebhookHandlingResult> {
    // Future-ready 2-number hook: sessionAudienceOverrides can force a dedicated session to EXTERNAL.
    const forcedAudience = this.sessionAudienceOverrides[webhook.session];
    const registeredUser =
      forcedAudience === 'EXTERNAL'
        ? null
        : await this.userDirectory.findByWhatsappNumber(normalizedPhone);

    let audience: WahaAudience;
    let resolvedRole: WahaResolvedActorRole;
    let principalUserId: string | null = null;
    let externalCustomerId: string | null = null;

    if (registeredUser) {
      audience = 'INTERNAL';
      resolvedRole = registeredUser.role;
      principalUserId = registeredUser.userId;
    } else {
      // E13: Immediately clear any stale INTERNAL pending workflow when a number is no longer an active staff User.
      if (typeof this.chatLogStore.clearInternalWorkflowStatesForPhone === 'function') {
        await this.chatLogStore.clearInternalWorkflowStatesForPhone(normalizedPhone);
      }

      if (!this.externalChatEnabled) {
        this.markInboundProcessed(messageId);
        this.logger.warn({
          event: 'waha_unregistered_sender_rejected',
          sender: maskPhoneForLog(normalizedPhone),
          senderKind,
          eventId: messageId,
          requestId,
        });
        return {
          action: 'rejected_unregistered',
          eventId: messageId,
          isFallback: false,
        };
      }

      audience = 'EXTERNAL';
      const externalCustomer =
        typeof this.userDirectory.findExternalCustomerByPhone === 'function'
          ? await this.userDirectory.findExternalCustomerByPhone(normalizedPhone)
          : null;
      if (externalCustomer) {
        resolvedRole = 'CUSTOMER';
        externalCustomerId = externalCustomer.customerId;
      } else {
        resolvedRole = 'GUEST';
      }
    }

    const ragMessage =
      messageText.length > MAX_RAG_MESSAGE_LENGTH
        ? messageText.slice(0, MAX_RAG_MESSAGE_LENGTH)
        : messageText;

    const sessionRecord =
      typeof this.chatLogStore.getOrCreateSession === 'function'
        ? await this.chatLogStore.getOrCreateSession({
            audience,
            whatsappNumber: normalizedPhone,
            userId: principalUserId,
            userRole: registeredUser?.role ?? null,
            customerId: externalCustomerId,
            customerPhone: audience === 'EXTERNAL' ? normalizedPhone : null,
            title: ragMessage,
          })
        : null;

    const conversationId =
      sessionRecord?.id ??
      (audience === 'INTERNAL' && principalUserId
        ? `wa_${principalUserId}`
        : `wa_ext_${normalizedPhone}`);
    const recentHistory = await this.chatLogStore.getRecentHistory(
      conversationId,
      DEFAULT_HISTORY_LIMIT,
    );

    const startedAt = this.nowImpl().getTime();
    let reply = '';
    let isRelevant = true;
    let toolsCalled: readonly string[] = [];
    let isFallback = false;
    let aiFallbackTriggered = false;
    let intent: string | null = null;
    let confidence: number | null = null;
    let agentId: string | null = null;
    let aiStatus: string | undefined;
    let skillsUsed: readonly string[] = [];
    let sources: readonly ChatSourceItem[] = [];
    let debugSources: readonly WahaRagSourceItem[] = [];
    let fallbackErrorCode: string | undefined;
    let nextWorkflowState: unknown = null;
    let updateWorkflowState = false;

    let externalRateLimited = false;
    if (audience === 'EXTERNAL') {
      try {
        this.externalRateLimiter.consume(`waha:external:${normalizedPhone}`);
      } catch {
        externalRateLimited = true;
        aiFallbackTriggered = true;
        isFallback = true;
        reply = EXTERNAL_RATE_LIMIT_REPLY;
        this.logger.warn({
          event: 'waha_external_rate_limited',
          sender: maskPhoneForLog(normalizedPhone),
          eventId: messageId,
          requestId,
        });
      }
    }

    const useV2Agent = this.aiV2Enabled && this.agentClient !== undefined;
    const willCallAi =
      !externalRateLimited &&
      ((useV2Agent && this.agentClient !== undefined) ||
        (audience === 'INTERNAL' && registeredUser !== null));

    const runAiPipeline = async (): Promise<void> => {
      if (!externalRateLimited && useV2Agent && this.agentClient) {
        const activeWorkflow = hydrateActiveWorkflow(sessionRecord?.workflowStateJson);
        try {
          const aiData = await this.agentClient.agentChat(
            {
              message: ragMessage,
              conversation_id: conversationId,
              actor: {
                audience: audience === 'INTERNAL' ? 'internal' : 'external',
                role: resolvedRole,
                channel: 'whatsapp',
                principal_id: audience === 'INTERNAL' ? principalUserId : externalCustomerId,
                verified_phone: audience === 'EXTERNAL' ? normalizedPhone : null,
                permissions: [],
              },
              history: recentHistory,
              active_workflow: activeWorkflow ?? null,
            },
            { requestId, timeoutMs: DEFAULT_RAG_TIMEOUT_MS },
          );
          reply = aiData.reply;
          aiStatus = aiData.status;
          isRelevant = aiData.status !== 'rejected';
          toolsCalled = [...aiData.tools_called];
          isFallback = aiData.is_fallback;
          intent = aiData.intent_prediction?.intent ?? null;
          confidence = aiData.intent_prediction?.confidence ?? null;
          agentId = aiData.agent_id;
          skillsUsed = [...aiData.selected_skills];
          const normalizedSources = toWahaSourceItems(aiData.sources);
          sources =
            audience === 'EXTERNAL'
              ? sanitizeExternalSources(normalizedSources)
              : normalizedSources;
          if (audience === 'INTERNAL') {
            debugSources = aiData.sources.map((src) => ({
              source: src.source,
              ...(src.category ? { category: src.category } : {}),
              ...(src.version ? { version: src.version } : {}),
              ...(src.validated_at ? { validatedAt: src.validated_at } : {}),
              ...(src.validation_status ? { validationStatus: src.validation_status } : {}),
              ...(src.reference_id ? { referenceId: src.reference_id } : {}),
            }));
          } else if (this.debugFooterEnabled && this.debugIncludeExternal) {
            debugSources = sources.map((src) => ({
              source: src.source,
              ...(src.category ? { category: src.category } : {}),
              ...(src.version ? { version: src.version } : {}),
              ...(src.validatedAt ? { validatedAt: src.validatedAt } : {}),
              ...(src.validationStatus ? { validationStatus: src.validationStatus } : {}),
              ...(src.referenceId ? { referenceId: src.referenceId } : {}),
            }));
          }
          nextWorkflowState = serializeWorkflowState(aiData);
          updateWorkflowState = true;
        } catch (error) {
          aiFallbackTriggered = true;
          isFallback = true;
          fallbackErrorCode = this.classifyErrorCode(error);
          reply = this.selectAiFallbackReply(error);
          this.logger.error({
            event: 'waha_ai_service_fallback',
            audience,
            userRole: resolvedRole,
            sender: maskPhoneForLog(normalizedPhone),
            errorCode: fallbackErrorCode,
            requestId,
          });
        }
      } else if (!externalRateLimited && audience === 'INTERNAL' && registeredUser) {
        try {
          const ragOutput = await this.ragClient.chat({
            message: ragMessage,
            conversationId,
            userId: registeredUser.userId,
            userRole: registeredUser.role,
            history: recentHistory,
            requestId,
          });
          reply = ragOutput.reply;
          isRelevant = ragOutput.isRelevant;
          toolsCalled = ragOutput.toolsCalled;
          debugSources = ragOutput.sources ?? [];
          isFallback = ragOutput.isFallback;
        } catch (error) {
          aiFallbackTriggered = true;
          isFallback = true;
          fallbackErrorCode = this.classifyErrorCode(error);
          reply = this.selectAiFallbackReply(error);
          this.logger.error({
            event: 'waha_ai_service_fallback',
            audience,
            userId: registeredUser.userId,
            userRole: registeredUser.role,
            errorCode: fallbackErrorCode,
            requestId,
          });
        }
      } else if (!externalRateLimited) {
        // Never route EXTERNAL traffic to V1 internal RAG when AI_V2_ENABLED=false.
        aiFallbackTriggered = true;
        isFallback = true;
        reply = EXTERNAL_V2_DISABLED_REPLY;
      }
    };

    if (willCallAi) {
      await this.withTypingIndicator(replyChatId, webhook.session, requestId, runAiPipeline);
    } else {
      await runAiPipeline();
    }

    const latencyMs = Math.max(0, this.nowImpl().getTime() - startedAt);
    const formattedReply = formatMarkdownForWhatsapp(reply) || reply;
    // Never expose internal tool/source debug footer to EXTERNAL customers unless explicitly opted-in for staging QA.
    const shouldAppendDebugFooter =
      this.debugFooterEnabled &&
      ((audience === 'INTERNAL' && registeredUser !== null) ||
        (audience === 'EXTERNAL' && this.debugIncludeExternal));
    const outboundText = shouldAppendDebugFooter
      ? `${formattedReply}\n\n${formatWahaDebugFooter({
          userRole: resolvedRole,
          ...(useV2Agent ? { aiVersion: 'v2' as const, audience } : { aiVersion: 'v1' as const }),
          ...(aiStatus ? { aiStatus } : {}),
          ...(useV2Agent ? { agentId, intent, confidence, skillsUsed } : {}),
          isRelevant,
          isFallback: isFallback || aiFallbackTriggered,
          toolsCalled,
          sources: debugSources,
          latencyMs,
          requestId,
          ...(fallbackErrorCode ? { fallbackErrorCode } : {}),
        })}`
      : formattedReply;
    const delivery = await this.wahaClient.sendTextMessage({
      to: replyChatId,
      normalizedPhone: registeredUser?.whatsappNumber ?? normalizedPhone,
      text: outboundText,
      idempotencyKey: `wa_reply:${messageId}`,
      session: webhook.session,
      requestId,
    });

    await this.chatLogStore.recordExchange({
      channel: 'WHATSAPP',
      audience,
      conversationId,
      userId: principalUserId,
      userRole: resolvedRole,
      inboundMessageId: messageId,
      userMessage: messageText,
      assistantReply: reply,
      isRelevant,
      intent,
      confidence,
      agentId,
      skillsUsed,
      toolsCalled,
      sources,
      latencyMs,
      isFallback: isFallback || aiFallbackTriggered,
      deliveryStatus: delivery.status,
      workflowStateJson: nextWorkflowState,
      updateWorkflowState,
      requestId,
      createdAt: this.nowImpl().toISOString(),
    });

    this.markInboundProcessed(messageId);

    if (delivery.status === 'FAILED_FALLBACK') {
      return {
        action: 'reply_failed_fallback',
        eventId: messageId,
        audience,
        ...(principalUserId ? { userId: principalUserId } : {}),
        userRole: resolvedRole,
        isFallback: true,
        deliveryStatus: delivery.status,
        fallbackChannel: 'IN_APP_EMAIL',
      };
    }

    return {
      action: aiFallbackTriggered ? 'replied_with_ai_fallback' : 'replied',
      eventId: messageId,
      audience,
      ...(principalUserId ? { userId: principalUserId } : {}),
      userRole: resolvedRole,
      isFallback: isFallback || aiFallbackTriggered,
      deliveryStatus: delivery.status,
    };
  }

  public async sendStaffReminder(input: WahaReminderSendInput): Promise<WahaOutboundSendResult> {
    const normalizedPhone = normalizeWhatsappNumber(input.recipientPhone);
    if (!normalizedPhone) {
      return {
        status: 'FAILED_FALLBACK',
        normalizedPhone: '',
        attempts: 0,
        fallbackChannel: 'IN_APP_EMAIL',
        errorCode: 'INVALID_RECIPIENT_NUMBER',
      };
    }

    const registeredUser = await this.userDirectory.findByWhatsappNumber(normalizedPhone);
    if (!registeredUser) {
      this.logger.warn({
        event: 'waha_reminder_non_whitelisted_rejected',
        recipient: maskPhoneForLog(normalizedPhone),
        requestId: input.requestId,
      });
      return {
        status: 'FAILED_FALLBACK',
        normalizedPhone,
        attempts: 0,
        fallbackChannel: 'IN_APP_EMAIL',
        errorCode: 'RECIPIENT_NOT_WHITELISTED',
      };
    }

    return this.wahaClient.sendTextMessage({
      to: registeredUser.whatsappNumber,
      text: input.text,
      idempotencyKey: input.idempotencyKey,
      requestId: input.requestId,
    });
  }

  public async getStatus(): Promise<WahaStatusResponseData> {
    const [sessionSnapshot, whitelistedCount] = await Promise.all([
      this.wahaClient.getSessionStatus(),
      this.userDirectory.countWhitelistedUsers(),
    ]);

    return {
      connected: sessionSnapshot.connected,
      state: sessionSnapshot.state,
      session: sessionSnapshot.session,
      whitelistedCount,
      fallbackMode: this.fallbackMode,
      prototypeOnly: true,
      prototypeNotice: WAHA_PROTOTYPE_NOTICE,
    };
  }

  private classifyErrorCode(error: unknown): string {
    if (error instanceof AiServiceUpstreamError) {
      return error.code;
    }
    if (error instanceof ApiHttpError) {
      if (error.status === 429) {
        return 'AI_QUOTA_EXCEEDED';
      }
      if (error.status === 504) {
        return 'AI_TIMEOUT';
      }
    }
    return 'AI_UNAVAILABLE';
  }

  private selectAiFallbackReply(error: unknown): string {
    const code = this.classifyErrorCode(error);
    if (code === 'AI_QUOTA_EXCEEDED') {
      return AI_QUOTA_FALLBACK_REPLY;
    }
    if (code === 'AI_TIMEOUT') {
      return AI_TIMEOUT_FALLBACK_REPLY;
    }
    return AI_UNAVAILABLE_FALLBACK_REPLY;
  }
}
