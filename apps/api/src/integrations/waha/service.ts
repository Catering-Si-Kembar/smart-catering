import { formatMarkdownForWhatsapp, formatWahaDebugFooter } from './format.js';
import { WhatsappIdentityResolver } from './identity-resolver.js';
import { maskPhoneForLog, normalizeWhatsappNumber } from './phone.js';
import type {
  WahaActorRole,
  WahaChatHistoryTurn,
  WahaChatLogEntry,
  WahaChatLogPort,
  WahaInboundWebhookPayload,
  WahaLogger,
  WahaOutboundPort,
  WahaOutboundSendResult,
  WahaRagChatInput,
  WahaRagChatOutput,
  WahaRagClientPort,
  WahaRagSourceItem,
  WahaRegisteredUser,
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

const DEFAULT_HISTORY_LIMIT = 6;
const DEFAULT_RAG_TIMEOUT_MS = 18_000;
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

  public constructor(initialUsers: readonly WahaRegisteredUser[] = []) {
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
  }

  public async findByWhatsappNumber(normalizedPhone: string): Promise<WahaRegisteredUser | null> {
    const normalized = normalizeWhatsappNumber(normalizedPhone);
    if (!normalized) {
      return null;
    }
    return this.users.get(normalized) ?? null;
  }

  public async countWhitelistedUsers(): Promise<number> {
    return this.users.size;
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
  private readonly maxEntries: number;

  public constructor(maxEntries = DEFAULT_MAX_IN_MEMORY_CHAT_LOGS) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  public async recordExchange(entry: WahaChatLogEntry): Promise<void> {
    if (this.entries.length >= this.maxEntries) {
      this.entries.shift();
    }
    this.entries.push(entry);
  }

  public async getRecentHistory(
    conversationId: string,
    limit = DEFAULT_HISTORY_LIMIT,
  ): Promise<readonly WahaChatHistoryTurn[]> {
    const matching = this.entries.filter((entry) => entry.conversationId === conversationId);
    const turns: WahaChatHistoryTurn[] = [];
    for (const entry of matching) {
      turns.push({ role: 'user', content: entry.userMessage });
      turns.push({ role: 'assistant', content: entry.assistantReply });
    }
    return turns.slice(-Math.max(0, limit));
  }

  public listEntries(): readonly WahaChatLogEntry[] {
    return [...this.entries];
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
  readonly identityResolver?: WhatsappIdentityResolverPort;
  readonly debugFooterEnabled?: boolean;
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

export class WahaIntegrationService {
  private readonly wahaClient: WahaOutboundPort;
  private readonly userDirectory: WahaUserDirectoryPort;
  private readonly chatLogStore: WahaChatLogPort;
  private readonly ragClient: WahaRagClientPort;
  private readonly identityResolver: WhatsappIdentityResolverPort;
  private readonly debugFooterEnabled: boolean;
  private readonly fallbackMode: 'IN_APP_AND_EMAIL' | 'CLOUD_API_TEST';
  private readonly maxProcessedInboundIds: number;
  private readonly logger: WahaLogger;
  private readonly nowImpl: () => Date;
  private readonly processedInboundIds = new Set<string>();

  public constructor(deps: WahaIntegrationServiceDeps) {
    this.wahaClient = deps.wahaClient;
    this.userDirectory = deps.userDirectory;
    this.chatLogStore = deps.chatLogStore;
    this.ragClient = deps.ragClient;
    this.debugFooterEnabled = deps.debugFooterEnabled ?? false;
    this.fallbackMode = deps.fallbackMode ?? 'IN_APP_AND_EMAIL';
    this.maxProcessedInboundIds = Math.max(
      1,
      deps.maxProcessedInboundIds ?? DEFAULT_MAX_PROCESSED_INBOUND_IDS,
    );
    this.logger = deps.logger ?? DEFAULT_LOGGER;
    this.nowImpl = deps.nowImpl ?? (() => new Date());
    const clientResolveLid = deps.wahaClient.resolveLid?.bind(deps.wahaClient);
    this.identityResolver =
      deps.identityResolver ??
      new WhatsappIdentityResolver({
        ...(clientResolveLid ? { lidLookup: { resolveLid: clientResolveLid } } : {}),
        logger: this.logger,
      });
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
    if (this.processedInboundIds.has(messageId)) {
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
    const registeredUser = await this.userDirectory.findByWhatsappNumber(normalizedPhone);
    if (!registeredUser) {
      this.markInboundProcessed(messageId);
      this.logger.warn({
        event: 'waha_unregistered_sender_rejected',
        sender: maskPhoneForLog(normalizedPhone),
        senderKind: resolvedIdentity.senderKind,
        eventId: messageId,
        requestId,
      });
      return {
        action: 'rejected_unregistered',
        eventId: messageId,
        isFallback: false,
      };
    }

    this.markInboundProcessed(messageId);

    const ragMessage =
      messageText.length > MAX_RAG_MESSAGE_LENGTH
        ? messageText.slice(0, MAX_RAG_MESSAGE_LENGTH)
        : messageText;
    const conversationId = `wa_${registeredUser.userId}`;
    const recentHistory = await this.chatLogStore.getRecentHistory(
      conversationId,
      DEFAULT_HISTORY_LIMIT,
    );

    let ragOutput: WahaRagChatOutput;
    let aiFallbackTriggered = false;
    let fallbackErrorCode: string | undefined;
    const ragStartedAtMs = this.nowImpl().getTime();

    try {
      ragOutput = await this.ragClient.chat({
        message: ragMessage,
        conversationId,
        userId: registeredUser.userId,
        userRole: registeredUser.role,
        history: recentHistory,
        requestId,
      });
    } catch (error) {
      aiFallbackTriggered = true;
      fallbackErrorCode = error instanceof AiServiceUpstreamError ? error.code : 'AI_UNAVAILABLE';
      const fallbackReply = this.selectAiFallbackReply(error);
      this.logger.error({
        event: 'waha_ai_service_fallback',
        userId: registeredUser.userId,
        userRole: registeredUser.role,
        errorCode: fallbackErrorCode,
        requestId,
      });
      ragOutput = {
        reply: fallbackReply,
        isRelevant: true,
        toolsCalled: [],
        sources: [],
        isFallback: true,
      };
    }

    const ragLatencyMs = Math.max(0, this.nowImpl().getTime() - ragStartedAtMs);
    const formattedReply = formatMarkdownForWhatsapp(ragOutput.reply) || ragOutput.reply;
    const outboundText = this.debugFooterEnabled
      ? `${formattedReply}\n\n${formatWahaDebugFooter({
          userRole: registeredUser.role,
          isRelevant: ragOutput.isRelevant,
          isFallback: ragOutput.isFallback || aiFallbackTriggered,
          toolsCalled: ragOutput.toolsCalled,
          sources: ragOutput.sources ?? [],
          latencyMs: ragLatencyMs,
          requestId,
          ...(fallbackErrorCode ? { fallbackErrorCode } : {}),
        })}`
      : formattedReply;
    const delivery = await this.wahaClient.sendTextMessage({
      to: resolvedIdentity.replyChatId,
      normalizedPhone: registeredUser.whatsappNumber,
      text: outboundText,
      idempotencyKey: `wa_reply:${messageId}`,
      session: webhook.session,
      requestId,
    });

    await this.chatLogStore.recordExchange({
      channel: 'WHATSAPP',
      conversationId,
      userId: registeredUser.userId,
      userRole: registeredUser.role,
      inboundMessageId: messageId,
      userMessage: messageText,
      assistantReply: ragOutput.reply,
      isRelevant: ragOutput.isRelevant,
      toolsCalled: ragOutput.toolsCalled,
      isFallback: ragOutput.isFallback || aiFallbackTriggered,
      deliveryStatus: delivery.status,
      requestId,
      createdAt: this.nowImpl().toISOString(),
    });

    if (delivery.status === 'FAILED_FALLBACK') {
      return {
        action: 'reply_failed_fallback',
        eventId: messageId,
        userId: registeredUser.userId,
        userRole: registeredUser.role,
        isFallback: true,
        deliveryStatus: delivery.status,
        fallbackChannel: 'IN_APP_EMAIL',
      };
    }

    return {
      action: aiFallbackTriggered ? 'replied_with_ai_fallback' : 'replied',
      eventId: messageId,
      userId: registeredUser.userId,
      userRole: registeredUser.role,
      isFallback: ragOutput.isFallback || aiFallbackTriggered,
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

  private selectAiFallbackReply(error: unknown): string {
    if (error instanceof AiServiceUpstreamError) {
      if (error.code === 'AI_QUOTA_EXCEEDED') {
        return AI_QUOTA_FALLBACK_REPLY;
      }
      if (error.code === 'AI_TIMEOUT') {
        return AI_TIMEOUT_FALLBACK_REPLY;
      }
    }
    return AI_UNAVAILABLE_FALLBACK_REPLY;
  }
}
