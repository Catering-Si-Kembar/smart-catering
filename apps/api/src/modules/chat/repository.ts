import { getDb, type Prisma } from '@smart-catering/db';
import type {
  ChatLogRecord,
  ChatPage,
  ChatPageQuery,
  ChatRepository,
  ChatSessionRecord,
  CreateChatLogInput,
  CreateChatSessionInput,
} from './types.js';

type SessionRow = Readonly<{
  id: string;
  channel: string;
  userId: string | null;
  title: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count: Readonly<{ logs: number }>;
}>;

function toSessionRecord(row: SessionRow): ChatSessionRecord {
  return Object.freeze({
    id: row.id,
    channel: row.channel,
    userId: row.userId,
    title: row.title,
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
      data: { channel: 'WEB', userId: input.userId, title: input.title },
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
      where: { id: sessionId, userId, channel: 'WEB' },
      include: SESSION_INCLUDE,
    });
    return row ? toSessionRecord(row) : null;
  }

  public async listSessionsForUser(
    userId: string,
    query: ChatPageQuery,
  ): Promise<ChatPage<ChatSessionRecord>> {
    const db = getDb();
    const where: Prisma.ChatSessionWhereInput = { userId, channel: 'WEB' };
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
    const [log] = await db.$transaction([
      db.chatLog.create({
        data: {
          sessionId: input.sessionId,
          userId: input.userId,
          channel: 'WEB',
          message: input.message,
          reply: input.reply,
          isRelevant: input.isRelevant,
          toolsCalled: [...input.toolsCalled],
          sourcesJson: input.sources as unknown as Prisma.InputJsonValue,
          latencyMs: input.latencyMs,
          isFallback: input.isFallback,
        },
      }),
      db.chatSession.update({
        where: { id: input.sessionId },
        data: { updatedAt: new Date() },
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
