import { getDb, Prisma, type PrismaClient } from '@smart-catering/db';
import type { PaginationQuery } from '../../lib/pagination.js';
import type {
  AgentInvoiceRecord,
  AgentOrderRecord,
  AgentScheduleFilter,
  AgentToolsRepository,
  ChatLogRecord,
  ChatRepository,
  ChatSessionListRow,
  ChatSessionRecord,
  ChatSourceItem,
  CreateChatLogInput,
  CreateChatSessionInput,
  OrderStatusValue,
  PaymentStatusValue,
  PaymentTypeValue,
} from './types.js';

function parseStringArrayJson(raw: Prisma.JsonValue | null): readonly string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string');
}

function parseSourcesJson(raw: Prisma.JsonValue | null): readonly ChatSourceItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const parsed: ChatSourceItem[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const source = typeof record['source'] === 'string' ? record['source'] : '';
    const category = typeof record['category'] === 'string' ? record['category'] : '';
    if (!source || !category) {
      continue;
    }
    const validationStatus =
      record['validationStatus'] === 'verified' || record['validationStatus'] === 'draft'
        ? record['validationStatus']
        : null;
    parsed.push({
      source,
      category,
      chunkId: typeof record['chunkId'] === 'string' ? record['chunkId'] : null,
      version: typeof record['version'] === 'string' ? record['version'] : null,
      validatedAt: typeof record['validatedAt'] === 'string' ? record['validatedAt'] : null,
      validationStatus,
      isVerified: typeof record['isVerified'] === 'boolean' ? record['isVerified'] : null,
      referenceId: typeof record['referenceId'] === 'string' ? record['referenceId'] : null,
    });
  }
  return parsed;
}

function toPrismaJsonSources(sources: readonly ChatSourceItem[]): Prisma.InputJsonValue {
  return sources.map((item) => ({
    source: item.source,
    category: item.category,
    chunkId: item.chunkId ?? null,
    version: item.version ?? null,
    validatedAt: item.validatedAt ?? null,
    validationStatus: item.validationStatus ?? null,
    isVerified: item.isVerified ?? null,
    referenceId: item.referenceId ?? null,
  }));
}

function mapChatLogRow(row: {
  id: string;
  sessionId: string;
  userId: string | null;
  channel: string;
  message: string;
  reply: string | null;
  isRelevant: boolean | null;
  toolsCalled: Prisma.JsonValue | null;
  sourcesJson: Prisma.JsonValue | null;
  latencyMs: number | null;
  isFallback: boolean;
  createdAt: Date;
}): ChatLogRecord {
  return {
    id: row.id,
    sessionId: row.sessionId,
    userId: row.userId,
    channel: row.channel,
    message: row.message,
    reply: row.reply,
    isRelevant: row.isRelevant,
    toolsCalled: parseStringArrayJson(row.toolsCalled),
    sources: parseSourcesJson(row.sourcesJson),
    latencyMs: row.latencyMs,
    isFallback: row.isFallback,
    createdAt: row.createdAt,
  };
}

export class PrismaChatRepository implements ChatRepository {
  private readonly prismaOverride: PrismaClient | undefined;

  public constructor(prismaClient?: PrismaClient) {
    this.prismaOverride = prismaClient;
  }

  private db(): PrismaClient {
    return this.prismaOverride ?? getDb();
  }

  public async createSession(input: CreateChatSessionInput): Promise<ChatSessionRecord> {
    return this.db().chatSession.create({
      data: {
        userId: input.userId,
        channel: input.channel,
        title: input.title,
      },
      select: {
        id: true,
        channel: true,
        userId: true,
        title: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  public async findSessionById(sessionId: string): Promise<ChatSessionRecord | null> {
    return this.db().chatSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        channel: true,
        userId: true,
        title: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  public async touchSession(sessionId: string): Promise<void> {
    await this.db().chatSession.update({
      where: { id: sessionId },
      data: { updatedAt: new Date() },
      select: { id: true },
    });
  }

  public async listSessionsByUser(
    userId: string,
    pagination: PaginationQuery,
  ): Promise<{ readonly items: readonly ChatSessionListRow[]; readonly total: number }> {
    const db = this.db();
    const where: Prisma.ChatSessionWhereInput = {
      userId,
      channel: 'WEB',
    };

    const [rows, total] = await Promise.all([
      db.chatSession.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: pagination.offset,
        take: pagination.limit,
        select: {
          id: true,
          channel: true,
          userId: true,
          title: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { logs: true } },
          logs: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { message: true },
          },
        },
      }),
      db.chatSession.count({ where }),
    ]);

    const items: ChatSessionListRow[] = rows.map((row) => ({
      session: {
        id: row.id,
        channel: row.channel,
        userId: row.userId,
        title: row.title,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      },
      messageCount: row._count.logs,
      lastMessage: row.logs[0]?.message ?? null,
    }));

    return { items, total };
  }

  public async createLog(input: CreateChatLogInput): Promise<ChatLogRecord> {
    const created = await this.db().chatLog.create({
      data: {
        sessionId: input.sessionId,
        userId: input.userId,
        channel: input.channel,
        message: input.message,
        reply: input.reply,
        isRelevant: input.isRelevant,
        toolsCalled: [...input.toolsCalled],
        sourcesJson: toPrismaJsonSources(input.sources),
        latencyMs: input.latencyMs,
        isFallback: input.isFallback,
      },
      select: {
        id: true,
        sessionId: true,
        userId: true,
        channel: true,
        message: true,
        reply: true,
        isRelevant: true,
        toolsCalled: true,
        sourcesJson: true,
        latencyMs: true,
        isFallback: true,
        createdAt: true,
      },
    });
    return mapChatLogRow(created);
  }

  public async listRecentLogs(sessionId: string, limit: number): Promise<readonly ChatLogRecord[]> {
    const rows = await this.db().chatLog.findMany({
      where: { sessionId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: {
        id: true,
        sessionId: true,
        userId: true,
        channel: true,
        message: true,
        reply: true,
        isRelevant: true,
        toolsCalled: true,
        sourcesJson: true,
        latencyMs: true,
        isFallback: true,
        createdAt: true,
      },
    });
    return rows.reverse().map(mapChatLogRow);
  }

  public async listLogsBySession(
    sessionId: string,
    pagination: PaginationQuery,
  ): Promise<{ readonly items: readonly ChatLogRecord[]; readonly total: number }> {
    const db = this.db();
    const where: Prisma.ChatLogWhereInput = { sessionId };

    const [rows, total] = await Promise.all([
      db.chatLog.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: pagination.offset,
        take: pagination.limit,
        select: {
          id: true,
          sessionId: true,
          userId: true,
          channel: true,
          message: true,
          reply: true,
          isRelevant: true,
          toolsCalled: true,
          sourcesJson: true,
          latencyMs: true,
          isFallback: true,
          createdAt: true,
        },
      }),
      db.chatLog.count({ where }),
    ]);

    return { items: rows.map(mapChatLogRow), total };
  }
}

const ORDER_READ_SELECT = {
  id: true,
  orderNumber: true,
  customerName: true,
  eventDate: true,
  eventTime: true,
  deliveryAddress: true,
  notes: true,
  status: true,
  totalAmount: true,
  isSynthetic: true,
  invoice: {
    select: {
      paymentStatus: true,
    },
  },
  items: {
    orderBy: { id: 'asc' as const },
    select: {
      menuName: true,
      portion: true,
      unitPrice: true,
      subtotal: true,
      notes: true,
    },
  },
} satisfies Prisma.OrderSelect;

type SelectedOrderRow = Prisma.OrderGetPayload<{ select: typeof ORDER_READ_SELECT }>;

function mapOrderRow(row: SelectedOrderRow): AgentOrderRecord {
  return {
    id: row.id,
    orderNumber: row.orderNumber,
    customerName: row.customerName,
    eventDate: row.eventDate,
    eventTime: row.eventTime,
    deliveryAddress: row.deliveryAddress,
    notes: row.notes,
    status: row.status as OrderStatusValue,
    totalAmount: row.totalAmount,
    isSynthetic: row.isSynthetic,
    paymentStatus: (row.invoice?.paymentStatus as PaymentStatusValue | undefined) ?? null,
    items: row.items.map((item) => ({
      menuName: item.menuName,
      portion: item.portion,
      unitPrice: item.unitPrice,
      subtotal: item.subtotal,
      notes: item.notes,
    })),
  };
}

export class PrismaAgentToolsRepository implements AgentToolsRepository {
  private readonly prismaOverride: PrismaClient | undefined;

  public constructor(prismaClient?: PrismaClient) {
    this.prismaOverride = prismaClient;
  }

  private db(): PrismaClient {
    return this.prismaOverride ?? getDb();
  }

  public async findOrdersByQuery(
    query: string,
    limit: number,
  ): Promise<readonly AgentOrderRecord[]> {
    const trimmed = query.trim();
    const rows = await this.db().order.findMany({
      where: {
        OR: [
          { orderNumber: { contains: trimmed, mode: 'insensitive' } },
          { customerName: { contains: trimmed, mode: 'insensitive' } },
        ],
      },
      orderBy: [{ eventDate: 'desc' }, { createdAt: 'desc' }],
      take: limit,
      select: ORDER_READ_SELECT,
    });
    return rows.map(mapOrderRow);
  }

  public async findSchedule(
    filter: AgentScheduleFilter,
    limit: number,
  ): Promise<readonly AgentOrderRecord[]> {
    const where: Prisma.OrderWhereInput = {
      eventDate: {
        gte: filter.startDate,
        lte: filter.endDate,
      },
      ...(filter.status ? { status: filter.status } : {}),
    };

    const rows = await this.db().order.findMany({
      where,
      orderBy: [{ eventDate: 'asc' }, { eventTime: 'asc' }],
      take: limit,
      select: ORDER_READ_SELECT,
    });
    return rows.map(mapOrderRow);
  }

  public async findInvoicesByQuery(
    query: string,
    limit: number,
  ): Promise<readonly AgentInvoiceRecord[]> {
    const trimmed = query.trim();
    const rows = await this.db().invoice.findMany({
      where: {
        OR: [
          { invoiceNumber: { contains: trimmed, mode: 'insensitive' } },
          { order: { orderNumber: { contains: trimmed, mode: 'insensitive' } } },
          { order: { customerName: { contains: trimmed, mode: 'insensitive' } } },
        ],
      },
      orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: {
        id: true,
        invoiceNumber: true,
        orderId: true,
        totalAmount: true,
        minDpPercentage: true,
        minDpAmount: true,
        paidAmount: true,
        paymentStatus: true,
        issuedAt: true,
        dueDate: true,
        order: {
          select: {
            orderNumber: true,
            customerName: true,
            eventDate: true,
            isSynthetic: true,
          },
        },
        payments: {
          orderBy: { paidAt: 'asc' },
          select: {
            paymentType: true,
            amount: true,
            method: true,
            paidAt: true,
          },
        },
      },
    });

    return rows.map((row) => ({
      id: row.id,
      invoiceNumber: row.invoiceNumber,
      orderId: row.orderId,
      orderNumber: row.order.orderNumber,
      customerName: row.order.customerName,
      eventDate: row.order.eventDate,
      totalAmount: row.totalAmount,
      minDpPercentage: Number(row.minDpPercentage),
      minDpAmount: row.minDpAmount,
      paidAmount: row.paidAmount,
      paymentStatus: row.paymentStatus as PaymentStatusValue,
      issuedAt: row.issuedAt,
      dueDate: row.dueDate,
      isSynthetic: row.order.isSynthetic,
      payments: row.payments.map((payment) => ({
        paymentType: payment.paymentType as PaymentTypeValue,
        amount: payment.amount,
        method: payment.method,
        paidAt: payment.paidAt,
      })),
    }));
  }
}
