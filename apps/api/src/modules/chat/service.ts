import type { RagChatHistoryItem, RagSourceItem } from '@smart-catering/types';
import { AiServiceClient } from '../../integrations/ai-service/index.js';
import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import { createForbiddenError, createNotFoundError } from '../../lib/errors.js';
import { createPaginationMeta, type PaginationQuery } from '../../lib/pagination.js';
import type { PublicUser } from '../auth/types.js';
import { PrismaAgentToolsRepository, PrismaChatRepository } from './repository.js';
import { MAX_CHAT_MESSAGE_LENGTH } from './schemas.js';
import type {
  AgentActorContext,
  AgentInvoiceOutput,
  AgentOrderOutput,
  AgentScheduleOutput,
  AgentToolsRepository,
  ChatLogRecord,
  ChatMessageItem,
  ChatRagClientPort,
  ChatRepository,
  ChatSessionSummary,
  ChatSourceItem,
  OrderStatusValue,
  PaginatedResult,
  SecurityAuditLogger,
  SendChatMessageInput,
  SendChatMessageResult,
} from './types.js';

const MAX_HISTORY_TURNS = 6;
const MAX_SESSION_TITLE_LENGTH = 80;
const MAX_MESSAGE_PREVIEW_LENGTH = 120;
const MAX_AGENT_ORDER_RESULTS = 10;
const MAX_AGENT_SCHEDULE_RESULTS = 25;
const MAX_AGENT_INVOICE_RESULTS = 10;
const DEFAULT_SCHEDULE_WINDOW_DAYS = 7;
const JAKARTA_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const DEFAULT_SECURITY_LOGGER: SecurityAuditLogger = {
  warn: (payload) => console.warn(JSON.stringify(payload)),
  error: (payload) => console.error(JSON.stringify(payload)),
};

function collapseAndTruncate(text: string, maxLength: number): string {
  const collapsed = text.trim().replace(/\s+/g, ' ');
  if (collapsed.length <= maxLength) {
    return collapsed;
  }
  return `${collapsed.slice(0, maxLength - 1).trimEnd()}…`;
}

function mapRagSourceToChatSource(item: RagSourceItem): ChatSourceItem {
  return {
    source: item.source,
    category: item.category,
    chunkId: item.chunk_id ?? null,
    version: item.version ?? null,
    validatedAt: item.validated_at ?? null,
    validationStatus: item.validation_status ?? null,
    isVerified: item.is_verified ?? null,
    referenceId: item.reference_id ?? null,
  };
}

function mapLogRecordToMessageItem(record: ChatLogRecord): ChatMessageItem {
  return {
    id: record.id,
    sessionId: record.sessionId,
    channel: record.channel,
    message: record.message,
    reply: record.reply,
    isRelevant: record.isRelevant,
    toolsCalled: [...record.toolsCalled],
    sources: [...record.sources],
    latencyMs: record.latencyMs,
    isFallback: record.isFallback,
    createdAt: record.createdAt.toISOString(),
  };
}

function clampHistoryContent(text: string, maxLength: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) {
    return trimmed;
  }
  return trimmed.slice(0, maxLength).trimEnd();
}

function buildRagHistoryFromLogs(logs: readonly ChatLogRecord[]): RagChatHistoryItem[] {
  const history: RagChatHistoryItem[] = [];
  for (const log of logs) {
    if (log.isFallback) {
      continue;
    }
    const userMessage = clampHistoryContent(log.message, MAX_CHAT_MESSAGE_LENGTH);
    const assistantReply = log.reply ? clampHistoryContent(log.reply, MAX_CHAT_MESSAGE_LENGTH) : '';
    if (userMessage.length === 0 || assistantReply.length === 0) {
      continue;
    }
    history.push({ role: 'user', content: userMessage });
    history.push({ role: 'assistant', content: assistantReply });
  }
  return history;
}

function parseUtcDayBoundary(isoDate: string, endOfDay: boolean): Date {
  const suffix = endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
  return new Date(`${isoDate}${suffix}`);
}

function formatUtcIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function formatJakartaIsoDate(date: Date): string {
  return JAKARTA_DATE_FORMATTER.format(date);
}

function addUtcDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

export interface ChatServiceOptions {
  readonly repository?: ChatRepository | undefined;
  readonly aiClient?: ChatRagClientPort | undefined;
  readonly envOverride?: RuntimeEnvironment | undefined;
  readonly logger?: SecurityAuditLogger | undefined;
  readonly nowMs?: (() => number) | undefined;
}

export class ChatService {
  private readonly repository: ChatRepository;
  private readonly aiClient: ChatRagClientPort;
  private readonly logger: SecurityAuditLogger;
  private readonly nowMs: () => number;

  public constructor(options: ChatServiceOptions = {}) {
    this.repository = options.repository ?? new PrismaChatRepository();
    this.aiClient =
      options.aiClient ??
      new AiServiceClient(options.envOverride ? { env: options.envOverride } : {});
    this.logger = options.logger ?? DEFAULT_SECURITY_LOGGER;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  private assertSessionAccess(
    sessionUserId: string | null,
    actor: PublicUser,
    requestId: string,
  ): void {
    if (actor.role === 'ADMIN' || sessionUserId === actor.id) {
      return;
    }
    this.logger.warn({
      event: 'chat_session_access_denied',
      actorId: actor.id,
      actorRole: actor.role,
      requestId,
    });
    throw createForbiddenError('You do not have permission to access this chat session.');
  }

  public async sendMessage(
    actor: PublicUser,
    input: SendChatMessageInput,
    callContext: { readonly requestId: string },
  ): Promise<SendChatMessageResult> {
    const trimmedMessage = input.message.trim();

    let sessionId: string;
    if (input.sessionId) {
      const existing = await this.repository.findSessionById(input.sessionId);
      if (!existing || existing.channel !== 'WEB') {
        throw createNotFoundError('Chat session was not found.');
      }
      this.assertSessionAccess(existing.userId, actor, callContext.requestId);
      sessionId = existing.id;
    } else {
      const created = await this.repository.createSession({
        userId: actor.id,
        channel: 'WEB',
        title: collapseAndTruncate(trimmedMessage, MAX_SESSION_TITLE_LENGTH),
      });
      sessionId = created.id;
    }

    const recentLogs = await this.repository.listRecentLogs(sessionId, MAX_HISTORY_TURNS);
    const history = buildRagHistoryFromLogs(recentLogs);

    const startedAt = this.nowMs();
    try {
      const ragResult = await this.aiClient.ragChat(
        {
          message: trimmedMessage,
          conversation_id: sessionId,
          user_role: actor.role,
          user_id: actor.id,
          ...(history.length > 0 ? { history } : {}),
        },
        {
          requestId: callContext.requestId,
          actorRole: actor.role,
          actorId: actor.id,
        },
      );

      const latencyMs = Math.max(0, Math.round(this.nowMs() - startedAt));
      const sources = ragResult.sources.map(mapRagSourceToChatSource);

      const savedLog = await this.repository.createLog({
        sessionId,
        userId: actor.id,
        channel: 'WEB',
        message: trimmedMessage,
        reply: ragResult.reply,
        isRelevant: ragResult.is_relevant,
        toolsCalled: ragResult.tools_called,
        sources,
        latencyMs,
        isFallback: ragResult.is_fallback,
      });

      await this.repository.touchSession(sessionId);

      return {
        sessionId,
        messageId: savedLog.id,
        reply: ragResult.reply,
        isRelevant: ragResult.is_relevant,
        toolsCalled: [...ragResult.tools_called],
        sources,
        isFallback: ragResult.is_fallback,
        latencyMs,
      };
    } catch (error) {
      const latencyMs = Math.max(0, Math.round(this.nowMs() - startedAt));
      try {
        await this.repository.createLog({
          sessionId,
          userId: actor.id,
          channel: 'WEB',
          message: trimmedMessage,
          reply: null,
          isRelevant: null,
          toolsCalled: [],
          sources: [],
          latencyMs,
          isFallback: true,
        });
        await this.repository.touchSession(sessionId);
      } catch (logError) {
        this.logger.error({
          event: 'chat_fallback_log_failed',
          sessionId,
          requestId: callContext.requestId,
          errorType: logError instanceof Error ? logError.name : 'UnknownError',
        });
      }
      throw error;
    }
  }

  public async listSessions(
    actor: PublicUser,
    pagination: PaginationQuery,
  ): Promise<PaginatedResult<ChatSessionSummary>> {
    const { items, total } = await this.repository.listSessionsByUser(actor.id, pagination);

    const summaries: ChatSessionSummary[] = items.map((row) => ({
      id: row.session.id,
      channel: row.session.channel,
      title: row.session.title,
      messageCount: row.messageCount,
      lastMessagePreview: row.lastMessage
        ? collapseAndTruncate(row.lastMessage, MAX_MESSAGE_PREVIEW_LENGTH)
        : null,
      createdAt: row.session.createdAt.toISOString(),
      updatedAt: row.session.updatedAt.toISOString(),
    }));

    return {
      items: summaries,
      pagination: createPaginationMeta({
        page: pagination.page,
        limit: pagination.limit,
        total,
      }),
    };
  }

  public async listSessionMessages(
    actor: PublicUser,
    sessionId: string,
    pagination: PaginationQuery,
    callContext: { readonly requestId: string },
  ): Promise<PaginatedResult<ChatMessageItem>> {
    const session = await this.repository.findSessionById(sessionId);
    if (!session) {
      throw createNotFoundError('Chat session was not found.');
    }
    this.assertSessionAccess(session.userId, actor, callContext.requestId);

    const { items, total } = await this.repository.listLogsBySession(session.id, pagination);

    return {
      items: items.map(mapLogRecordToMessageItem),
      pagination: createPaginationMeta({
        page: pagination.page,
        limit: pagination.limit,
        total,
      }),
    };
  }
}

export interface AgentToolsServiceOptions {
  readonly repository?: AgentToolsRepository | undefined;
  readonly logger?: SecurityAuditLogger | undefined;
  readonly nowDate?: (() => Date) | undefined;
}

export class AgentToolsService {
  private readonly repository: AgentToolsRepository;
  private readonly logger: SecurityAuditLogger;
  private readonly nowDate: () => Date;

  public constructor(options: AgentToolsServiceOptions = {}) {
    this.repository = options.repository ?? new PrismaAgentToolsRepository();
    this.logger = options.logger ?? DEFAULT_SECURITY_LOGGER;
    this.nowDate = options.nowDate ?? (() => new Date());
  }

  public async getOrders(
    actor: AgentActorContext,
    query: string,
  ): Promise<readonly AgentOrderOutput[]> {
    const records = await this.repository.findOrdersByQuery(query, MAX_AGENT_ORDER_RESULTS);
    const isAdmin = actor.role === 'ADMIN';

    return records.map((order) => {
      const totalPortions = order.items.reduce((sum, item) => sum + item.portion, 0);
      return {
        id: order.id,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        eventDate: formatUtcIsoDate(order.eventDate),
        eventTime: order.eventTime,
        deliveryAddress: order.deliveryAddress,
        notes: order.notes,
        status: order.status,
        totalPortions,
        isSynthetic: order.isSynthetic,
        items: order.items.map((item) => ({
          menuName: item.menuName,
          portion: item.portion,
          notes: item.notes,
          ...(isAdmin ? { unitPrice: item.unitPrice, subtotal: item.subtotal } : {}),
        })),
        ...(isAdmin
          ? {
              totalAmount: order.totalAmount,
              paymentStatus: order.paymentStatus,
            }
          : {}),
      };
    });
  }

  public async getProductionSchedule(filter: {
    readonly startDate?: string | undefined;
    readonly endDate?: string | undefined;
    readonly status?: OrderStatusValue | undefined;
  }): Promise<readonly AgentScheduleOutput[]> {
    const todayStr = formatJakartaIsoDate(this.nowDate());
    let startDate: Date;
    let endDate: Date;

    if (filter.startDate && filter.endDate) {
      startDate = parseUtcDayBoundary(filter.startDate, false);
      endDate = parseUtcDayBoundary(filter.endDate, true);
    } else if (filter.startDate) {
      startDate = parseUtcDayBoundary(filter.startDate, false);
      endDate = parseUtcDayBoundary(
        formatUtcIsoDate(addUtcDays(startDate, DEFAULT_SCHEDULE_WINDOW_DAYS)),
        true,
      );
    } else if (filter.endDate) {
      endDate = parseUtcDayBoundary(filter.endDate, true);
      startDate = parseUtcDayBoundary(
        formatUtcIsoDate(addUtcDays(endDate, -DEFAULT_SCHEDULE_WINDOW_DAYS)),
        false,
      );
    } else {
      startDate = parseUtcDayBoundary(todayStr, false);
      endDate = parseUtcDayBoundary(
        formatUtcIsoDate(addUtcDays(startDate, DEFAULT_SCHEDULE_WINDOW_DAYS)),
        true,
      );
    }

    const records = await this.repository.findSchedule(
      {
        startDate,
        endDate,
        status: filter.status,
      },
      MAX_AGENT_SCHEDULE_RESULTS,
    );

    return records.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      eventDate: formatUtcIsoDate(order.eventDate),
      eventTime: order.eventTime,
      deliveryAddress: order.deliveryAddress,
      status: order.status,
      totalPortions: order.items.reduce((sum, item) => sum + item.portion, 0),
      notes: order.notes,
      isSynthetic: order.isSynthetic,
      items: order.items.map((item) => ({
        menuName: item.menuName,
        portion: item.portion,
        notes: item.notes,
      })),
    }));
  }

  public assertInvoiceAccess(actor: AgentActorContext): void {
    if (actor.role !== 'ADMIN') {
      this.logger.warn({
        event: 'agent_tool_rbac_denied',
        tool: 'invoices',
        actorRole: actor.role,
        actorId: actor.actorId ?? null,
        requestId: actor.requestId,
      });
      throw createForbiddenError(
        'Administrator privileges are required to access invoice and payment tools.',
      );
    }
  }

  public async getInvoices(
    actor: AgentActorContext,
    query: string,
  ): Promise<readonly AgentInvoiceOutput[]> {
    this.assertInvoiceAccess(actor);

    const records = await this.repository.findInvoicesByQuery(query, MAX_AGENT_INVOICE_RESULTS);

    return records.map((invoice) => ({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      orderId: invoice.orderId,
      orderNumber: invoice.orderNumber,
      customerName: invoice.customerName,
      eventDate: formatUtcIsoDate(invoice.eventDate),
      totalAmount: invoice.totalAmount,
      minDpPercentage: invoice.minDpPercentage,
      minDpAmount: invoice.minDpAmount,
      paidAmount: invoice.paidAmount,
      remainingAmount: Math.max(0, invoice.totalAmount - invoice.paidAmount),
      paymentStatus: invoice.paymentStatus,
      issuedAt: invoice.issuedAt.toISOString(),
      dueDate: invoice.dueDate ? invoice.dueDate.toISOString() : null,
      isSynthetic: invoice.isSynthetic,
      payments: invoice.payments.map((payment) => ({
        paymentType: payment.paymentType,
        amount: payment.amount,
        method: payment.method,
        paidAt: payment.paidAt.toISOString(),
      })),
    }));
  }
}
