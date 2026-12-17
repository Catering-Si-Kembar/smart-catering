import { getDb, Prisma } from '@smart-catering/db';
import type { ChatAudience } from '@smart-catering/types';
import { normalizeWhatsappNumber } from '../../integrations/waha/phone.js';
import type {
  ChatLogRecord,
  ChatPage,
  ChatPageQuery,
  ChatRepository,
  ChatSessionRecord,
  CreateChatLogInput,
  CreateChatSessionInput,
  CreateExternalChatSessionInput,
  VerifiedExternalOrderMatch,
} from './types.js';

type SessionRow = Readonly<{
  id: string;
  audience?: ChatAudience | undefined;
  channel: string;
  userId: string | null;
  customerId?: string | null | undefined;
  customerPhone?: string | null | undefined;
  title: string | null;
  workflowStateJson?: unknown;
  createdAt: Date;
  updatedAt: Date;
  _count: Readonly<{ logs: number }>;
}>;

function toSessionRecord(row: SessionRow): ChatSessionRecord {
  return Object.freeze({
    id: row.id,
    audience: row.audience ?? 'INTERNAL',
    channel: row.channel,
    userId: row.userId,
    customerId: row.customerId ?? null,
    customerPhone: row.customerPhone ?? null,
    title: row.title,
    workflowStateJson: row.workflowStateJson ?? null,
    messageCount: row._count.logs,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

const SESSION_INCLUDE = { _count: { select: { logs: true } } } as const;

export class PrismaChatRepository implements ChatRepository {
  public async createSession(input: CreateChatSessionInput): Promise<ChatSessionRecord> {
    const db = getDb();
    const row = await db.chatSession.create({
      data: { audience: 'INTERNAL', channel: 'WEB', userId: input.userId, title: input.title },
      include: SESSION_INCLUDE,
    });
    return toSessionRecord(row);
  }

  public async createExternalSession(
    input: CreateExternalChatSessionInput,
  ): Promise<ChatSessionRecord> {
    const db = getDb();
    const row = await db.chatSession.create({
      data: {
        id: input.id,
        audience: 'EXTERNAL',
        channel: 'WEB',
        userId: null,
        customerId: input.customerId ?? null,
        customerPhone: input.customerPhone ?? null,
        title: input.title,
      },
      include: SESSION_INCLUDE,
    });
    return toSessionRecord(row);
  }

  public async findSessionForUser(
    sessionId: string,
    userId: string,
  ): Promise<ChatSessionRecord | null> {
    const db = getDb();
    const row = await db.chatSession.findFirst({
      where: { id: sessionId, userId, channel: 'WEB', audience: 'INTERNAL' },
      include: SESSION_INCLUDE,
    });
    return row ? toSessionRecord(row) : null;
  }

  public async findExternalWebSession(sessionId: string): Promise<ChatSessionRecord | null> {
    const db = getDb();
    const row = await db.chatSession.findFirst({
      where: { id: sessionId, channel: 'WEB', audience: 'EXTERNAL' },
      include: SESSION_INCLUDE,
    });
    return row ? toSessionRecord(row) : null;
  }

  public async bindExternalCustomer(
    sessionId: string,
    input: Readonly<{ customerId: string | null; customerPhone: string }>,
  ): Promise<void> {
    const db = getDb();
    await db.chatSession.update({
      where: { id: sessionId },
      data: {
        customerId: input.customerId,
        customerPhone: input.customerPhone,
      },
    });
  }

  public async verifyExternalOrderOwnership(
    orderNumber: string,
    phoneVariants: readonly string[],
    normalizedPhone: string,
  ): Promise<VerifiedExternalOrderMatch | null> {
    if (phoneVariants.length === 0) {
      return null;
    }
    const db = getDb();
    const matched = await db.order.findFirst({
      where: {
        orderNumber: { equals: orderNumber.trim(), mode: 'insensitive' },
        OR: [
          { customerPhone: { in: [...phoneVariants] } },
          { customer: { phone: { in: [...phoneVariants] } } },
        ],
      },
      select: {
        orderNumber: true,
        customerId: true,
        customerName: true,
        customer: {
          select: { phone: true },
        },
      },
    });

    if (!matched) {
      return null;
    }

    // PR #135 Point 5: Only bind customerId when Customer.phone itself matches the verified phone.
    // Otherwise bind only the phone number so a contact person on one order cannot unlock other
    // orders belonging to the same organization/customerId.
    const customerPhoneNormalized = normalizeWhatsappNumber(matched.customer?.phone);
    const boundCustomerId =
      matched.customerId !== null && customerPhoneNormalized === normalizedPhone
        ? matched.customerId
        : null;

    return Object.freeze({
      orderNumber: matched.orderNumber,
      customerId: boundCustomerId,
      customerName: matched.customerName,
      normalizedPhone,
    });
  }

  public async listSessionsForUser(
    userId: string,
    query: ChatPageQuery,
  ): Promise<ChatPage<ChatSessionRecord>> {
    const db = getDb();
    const where: Prisma.ChatSessionWhereInput = { userId, channel: 'WEB', audience: 'INTERNAL' };
    const [rows, total] = await Promise.all([
      db.chatSession.findMany({
        where,
        include: SESSION_INCLUDE,
        orderBy: { updatedAt: 'desc' },
        skip: query.offset,
        take: query.limit,
      }),
      db.chatSession.count({ where }),
    ]);
    return Object.freeze({ items: rows.map(toSessionRecord), total });
  }

  public async listLogs(sessionId: string, query: ChatPageQuery): Promise<ChatPage<ChatLogRecord>> {
    const db = getDb();
    const where: Prisma.ChatLogWhereInput = { sessionId };
    const [items, total] = await Promise.all([
      db.chatLog.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        skip: query.offset,
        take: query.limit,
      }),
      db.chatLog.count({ where }),
    ]);
    return Object.freeze({ items, total });
  }

  public async listRecentLogs(sessionId: string, limit: number): Promise<readonly ChatLogRecord[]> {
    const db = getDb();
    const rows = await db.chatLog.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.reverse();
  }

  public async createLog(input: CreateChatLogInput): Promise<ChatLogRecord> {
    const db = getDb();
    const sessionUpdateData: Prisma.ChatSessionUpdateInput = {
      updatedAt: new Date(),
      ...(input.updateWorkflowState
        ? {
            workflowStateJson:
              input.workflowStateJson === null || input.workflowStateJson === undefined
                ? Prisma.DbNull
                : (input.workflowStateJson as Prisma.InputJsonValue),
          }
        : {}),
    };

    const [log] = await db.$transaction([
      db.chatLog.create({
        data: {
          sessionId: input.sessionId,
          userId: input.userId,
          channel: 'WEB',
          message: input.message,
          reply: input.reply,
          isRelevant: input.isRelevant,
          ...(input.intent !== undefined ? { intent: input.intent } : {}),
          ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
          ...(input.agentId !== undefined ? { agentId: input.agentId } : {}),
          ...(input.skillsUsed !== undefined ? { skillsUsed: [...input.skillsUsed] } : {}),
          toolsCalled: [...input.toolsCalled],
          sourcesJson: input.sources as unknown as Prisma.InputJsonValue,
          latencyMs: input.latencyMs,
          isFallback: input.isFallback,
          ...(input.deliveryStatus !== undefined ? { deliveryStatus: input.deliveryStatus } : {}),
        },
      }),
      db.chatSession.update({
        where: { id: input.sessionId },
        data: sessionUpdateData,
      }),
    ]);
    return log;
  }

  public async deleteSessionForUser(sessionId: string, userId: string): Promise<boolean> {
    const db = getDb();
    const existing = await db.chatSession.findFirst({
      where: { id: sessionId, userId, channel: 'WEB' },
      select: { id: true },
    });
    if (!existing) {
      return false;
    }
    await db.$transaction([
      db.chatLog.deleteMany({ where: { sessionId } }),
      db.chatSession.deleteMany({ where: { id: sessionId, userId, channel: 'WEB' } }),
    ]);
    return true;
  }

  public async deleteAllSessionsForUser(userId: string): Promise<number> {
    const db = getDb();
    const sessions = await db.chatSession.findMany({
      where: { userId, channel: 'WEB' },
      select: { id: true },
    });
    if (sessions.length === 0) {
      return 0;
    }
    const sessionIds = sessions.map((s) => s.id);
    const [, deleted] = await db.$transaction([
      db.chatLog.deleteMany({ where: { sessionId: { in: sessionIds } } }),
      db.chatSession.deleteMany({ where: { userId, channel: 'WEB' } }),
    ]);
    return deleted.count;
  }
}
