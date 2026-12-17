import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '@smart-catering/db';
import type {
  ApiSuccess,
  ChatHistoryEntry,
  ChatSessionSummary,
  ProblemDetails,
  RagChatData,
  RagChatRequest,
  SendChatMessageData,
} from '@smart-catering/types';
import { createApiApp } from '../../app.js';
import {
  createGatewayTimeoutError,
  createServiceUnavailableError,
  createTooManyRequestsError,
} from '../../lib/errors.js';
import {
  AuthService,
  AuthTokenManager,
  type AuthRepository,
  type UserRecord,
} from '../auth/index.js';
import {
  MAX_HISTORY_LOGS,
  PrismaChatRepository,
  SlidingWindowRateLimiter,
  type ChatAiClient,
  type ChatLogRecord,
  type ChatPage,
  type ChatPageQuery,
  type ChatRepository,
  type ChatSessionRecord,
  type CreateChatLogInput,
  type CreateChatSessionInput,
} from './index.js';

const mockPrismaChat = {
  chatSession: {
    create: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    update: vi.fn(),
  },
  chatLog: {
    create: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
  },
  $transaction: vi.fn(),
};

vi.mock('@smart-catering/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@smart-catering/db')>();
  return {
    ...actual,
    getDb: () => mockPrismaChat,
  };
});

class InMemoryAuthRepo implements AuthRepository {
  private readonly users = new Map<string, UserRecord>();

  public constructor(users: readonly UserRecord[]) {
    for (const user of users) {
      this.users.set(user.id, user);
    }
  }

  public async findByUsername(username: string): Promise<UserRecord | null> {
    for (const user of this.users.values()) {
      if (user.username === username) {
        return user;
      }
    }
    return null;
  }

  public async findById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  public async createUser(): Promise<UserRecord> {
    throw new Error('Not used in chat tests');
  }

  public async listUsers(): Promise<Readonly<{ items: readonly UserRecord[]; total: number }>> {
    return { items: [], total: 0 };
  }
}

class InMemoryChatRepository implements ChatRepository {
  private readonly sessions = new Map<string, ChatSessionRecord>();
  private readonly logs: ChatLogRecord[] = [];
  private seq = 0;

  public async createSession(input: CreateChatSessionInput): Promise<ChatSessionRecord> {
    this.seq += 1;
    const now = new Date(Date.UTC(2026, 11, 1, 8, 0, this.seq));
    const record: ChatSessionRecord = Object.freeze({
      id: `ses_${this.seq}`,
      channel: 'WEB',
      userId: input.userId,
      title: input.title,
      messageCount: 0,
      createdAt: now,
      updatedAt: now,
    });
    this.sessions.set(record.id, record);
    return record;
  }

  public async findSessionForUser(
    sessionId: string,
    userId: string,
  ): Promise<ChatSessionRecord | null> {
    const session = this.sessions.get(sessionId);
    if (!session || session.userId !== userId || session.channel !== 'WEB') {
      return null;
    }
    return session;
  }

  public async listSessionsForUser(
    userId: string,
    query: ChatPageQuery,
  ): Promise<ChatPage<ChatSessionRecord>> {
    const owned = Array.from(this.sessions.values())
      .filter((s) => s.userId === userId && s.channel === 'WEB')
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    return Object.freeze({
      items: owned.slice(query.offset, query.offset + query.limit),
      total: owned.length,
    });
  }

  public async listLogs(sessionId: string, query: ChatPageQuery): Promise<ChatPage<ChatLogRecord>> {
    const matching = this.logs
      .filter((log) => log.sessionId === sessionId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    return Object.freeze({
      items: matching.slice(query.offset, query.offset + query.limit),
      total: matching.length,
    });
  }

  public async listRecentLogs(sessionId: string, limit: number): Promise<readonly ChatLogRecord[]> {
    const matching = this.logs
      .filter((log) => log.sessionId === sessionId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    return matching.slice(-limit);
  }

  public async createLog(input: CreateChatLogInput): Promise<ChatLogRecord> {
    this.seq += 1;
    const now = new Date(Date.UTC(2026, 11, 1, 8, 1, this.seq));
    const log: ChatLogRecord = Object.freeze({
      id: `log_${this.seq}`,
      sessionId: input.sessionId,
      userId: input.userId,
      channel: 'WEB',
      message: input.message,
      reply: input.reply,
      isRelevant: input.isRelevant,
      toolsCalled: [...input.toolsCalled],
      sourcesJson: [...input.sources],
      latencyMs: input.latencyMs,
      isFallback: input.isFallback,
      createdAt: now,
    });
    this.logs.push(log);

    const existing = this.sessions.get(input.sessionId);
    if (existing) {
      this.sessions.set(
        input.sessionId,
        Object.freeze({
          ...existing,
          messageCount: existing.messageCount + 1,
          updatedAt: now,
        }),
      );
    }
    return log;
  }

  public async deleteSessionForUser(sessionId: string, userId: string): Promise<boolean> {
    const existing = this.sessions.get(sessionId);
    if (!existing || existing.userId !== userId || existing.channel !== 'WEB') {
      return false;
    }
    this.sessions.delete(sessionId);
    for (let i = this.logs.length - 1; i >= 0; i--) {
      if (this.logs[i]?.sessionId === sessionId) {
        this.logs.splice(i, 1);
      }
    }
    return true;
  }

  public async deleteAllSessionsForUser(userId: string): Promise<number> {
    let count = 0;
    for (const [id, session] of this.sessions.entries()) {
      if (session.userId === userId && session.channel === 'WEB') {
        this.sessions.delete(id);
        count++;
        for (let i = this.logs.length - 1; i >= 0; i--) {
          if (this.logs[i]?.sessionId === id) {
            this.logs.splice(i, 1);
          }
        }
      }
    }
    return count;
  }

  public getAllLogs(): readonly ChatLogRecord[] {
    return this.logs;
  }
}

let activeServer: Server | undefined;

afterEach(async () => {
  vi.clearAllMocks();
  if (activeServer) {
    await new Promise<void>((resolveClose) => activeServer!.close(() => resolveClose()));
    activeServer = undefined;
  }
});

const TOKEN_SECRET = '0123456789abcdef0123456789abcdef';

function createAuthServiceFixture(): {
  authService: AuthService;
  adminToken: string;
  staffToken: string;
} {
  const now = new Date('2026-12-01T08:00:00.000Z');
  const authRepo = new InMemoryAuthRepo([
    {
      id: 'usr_admin_01',
      username: 'admin_catering',
      passwordHash: hashPassword('AdminPass#2026'),
      name: 'Pengelola Katering',
      role: 'ADMIN',
      whatsappNumber: '+6281234567890',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'usr_staff_01',
      username: 'staf_dapur',
      passwordHash: hashPassword('StaffPass#2026'),
      name: 'Staf Dapur',
      role: 'STAFF',
      whatsappNumber: '+6281298765432',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const tokenManager = new AuthTokenManager({
    envOverride: { NODE_ENV: 'test', AUTH_TOKEN_SECRET: TOKEN_SECRET },
  });
  const authService = new AuthService({ repository: authRepo, tokenManager });
  const adminToken = tokenManager.sign({
    sub: 'usr_admin_01',
    username: 'admin_catering',
    role: 'ADMIN',
  }).token;
  const staffToken = tokenManager.sign({
    sub: 'usr_staff_01',
    username: 'staf_dapur',
    role: 'STAFF',
  }).token;

  return { authService, adminToken, staffToken };
}

async function startChatTestServer(options: {
  chatAiClient: ChatAiClient;
  chatRepository?: InMemoryChatRepository;
  rateLimit?: number;
  now?: () => number;
}): Promise<{
  origin: string;
  adminToken: string;
  staffToken: string;
  chatRepo: InMemoryChatRepository;
}> {
  const { authService, adminToken, staffToken } = createAuthServiceFixture();
  const chatRepo = options.chatRepository ?? new InMemoryChatRepository();
  const rateLimiter = new SlidingWindowRateLimiter({
    limit: options.rateLimit ?? 20,
    windowMs: 60_000,
    now: options.now,
  });

  const app = createApiApp(
    { NODE_ENV: 'test', AUTH_TOKEN_SECRET: TOKEN_SECRET },
    {
      authService,
      chatRepository: chatRepo,
      chatAiClient: options.chatAiClient,
      chatRateLimiter: rateLimiter,
    },
  );

  const origin = await new Promise<string>((resolveListening) => {
    activeServer = app.listen(0, '127.0.0.1', () => {
      const address = activeServer!.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolveListening(`http://127.0.0.1:${port}`);
    });
  });

  return { origin, adminToken, staffToken, chatRepo };
}

describe('/api/v1/chat/* proxy, persistence, ownership, and resilience (FS-07)', () => {
  it('requires authentication and proxies messages with JWT-verified role/id, persisting ChatSession & ChatLog', async () => {
    const ragCalls: RagChatRequest[] = [];
    const fakeAiClient: ChatAiClient = {
      async ragChat(payload): Promise<RagChatData> {
        ragCalls.push(payload);
        return {
          reply: 'DP minimal adalah 60% dari total pesanan sebelum produksi.',
          is_relevant: true,
          tools_called: ['search_catering_knowledge'],
          sources: [
            {
              source: 'faq.md',
              category: 'faq',
              version: '1.0',
              validated_at: '2026-11-24',
              validation_status: 'verified',
              chunk_id: 'faq_dp_01',
              is_verified: true,
            },
          ],
          is_fallback: false,
        };
      },
    };

    const { origin, staffToken, chatRepo } = await startChatTestServer({
      chatAiClient: fakeAiClient,
    });

    // Unauthenticated rejected with 401
    const unauth = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Halo?' }),
    });
    expect(unauth.status).toBe(401);

    // Authenticated STAFF sends first message (even with forged X-Actor-Role: ADMIN header)
    const sendRes = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${staffToken}`,
        'Content-Type': 'application/json',
        'X-Actor-Role': 'ADMIN',
      },
      body: JSON.stringify({ message: '  Apa aturan minimal DP katering?  ' }),
    });

    expect(sendRes.status).toBe(200);
    const body = (await sendRes.json()) as ApiSuccess<SendChatMessageData>;
    expect(body.data.sessionId).toBe('ses_1');
    expect(body.data.reply).toContain('60%');
    expect(body.data.isRelevant).toBe(true);
    expect(body.data.toolsCalled).toEqual(['search_catering_knowledge']);
    expect(body.data.sources).toEqual([
      {
        source: 'faq.md',
        category: 'faq',
        version: '1.0',
        validatedAt: '2026-11-24',
        validationStatus: 'verified',
        chunkId: 'faq_dp_01',
        referenceId: null,
      },
    ]);
    expect(body.data.isFallback).toBe(false);
    expect(body.data.latencyMs).toBeGreaterThanOrEqual(0);

    // Verified Express forwarded JWT role STAFF, ignoring forged ADMIN header
    expect(ragCalls).toHaveLength(1);
    expect(ragCalls[0]).toEqual({
      message: 'Apa aturan minimal DP katering?',
      conversation_id: 'ses_1',
      user_role: 'STAFF',
      user_id: 'usr_staff_01',
      history: [],
    });

    // Persisted in ChatLog
    expect(chatRepo.getAllLogs()).toHaveLength(1);
    expect(chatRepo.getAllLogs()[0]?.message).toBe('Apa aturan minimal DP katering?');
  });

  it('bounds forwarded history to MAX_HISTORY_LOGS and enforces strict session ownership', async () => {
    const capturedHistories: ReadonlyArray<unknown>[] = [];
    const fakeAiClient: ChatAiClient = {
      async ragChat(payload): Promise<RagChatData> {
        capturedHistories.push(payload.history ?? []);
        return {
          reply: `Jawaban untuk: ${payload.message}`,
          is_relevant: true,
          tools_called: [],
          sources: [],
          is_fallback: false,
        };
      },
    };

    const { origin, adminToken, staffToken } = await startChatTestServer({
      chatAiClient: fakeAiClient,
    });

    let sessionId = '';
    for (let i = 1; i <= MAX_HISTORY_LOGS + 2; i += 1) {
      const res = await fetch(`${origin}/api/v1/chat/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: `Pertanyaan ${i}`,
          ...(sessionId ? { sessionId } : {}),
        }),
      });
      expect(res.status).toBe(200);
      const parsed = (await res.json()) as ApiSuccess<SendChatMessageData>;
      sessionId = parsed.data.sessionId;
    }

    // Last call should carry at most MAX_HISTORY_LOGS * 2 entries (user + assistant pairs)
    expect(MAX_HISTORY_LOGS).toBe(8);
    const lastHistory = capturedHistories.at(-1);
    expect(lastHistory).toHaveLength(MAX_HISTORY_LOGS * 2);

    // STAFF cannot post to or read ADMIN's session (404 anti-IDOR)
    const hijackPost = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${staffToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message: 'Intip sesi admin', sessionId }),
    });
    expect(hijackPost.status).toBe(404);

    const hijackGet = await fetch(`${origin}/api/v1/chat/sessions/${sessionId}/messages`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(hijackGet.status).toBe(404);

    // ADMIN lists own sessions & messages with pagination and HEAD support
    const sessionsRes = await fetch(`${origin}/api/v1/chat/sessions?page=1&limit=10`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(sessionsRes.status).toBe(200);
    const sessionsBody = (await sessionsRes.json()) as ApiSuccess<ChatSessionSummary[]>;
    expect(sessionsBody.data).toHaveLength(1);
    expect(sessionsBody.data[0]?.messageCount).toBe(MAX_HISTORY_LOGS + 2);
    expect(sessionsBody.meta.pagination?.total).toBe(1);

    const headSessions = await fetch(`${origin}/api/v1/chat/sessions`, {
      method: 'HEAD',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(headSessions.status).toBe(200);

    const msgsRes = await fetch(
      `${origin}/api/v1/chat/sessions/${sessionId}/messages?page=1&limit=2`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    expect(msgsRes.status).toBe(200);
    const msgsBody = (await msgsRes.json()) as ApiSuccess<ChatHistoryEntry[]>;
    expect(msgsBody.data).toHaveLength(2);
    expect(msgsBody.data[0]?.message).toBe('Pertanyaan 1');
    expect(msgsBody.meta.pagination?.total).toBe(MAX_HISTORY_LOGS + 2);
  });

  it('clamps oversized history entries to <= 2000 chars and accepts messages up to 2000 chars', async () => {
    const capturedHistories: ReadonlyArray<{ role: string; content: string }>[] = [];
    const oversizedReply = 'R'.repeat(2500);

    const fakeAiClient: ChatAiClient = {
      async ragChat(payload): Promise<RagChatData> {
        capturedHistories.push(payload.history ?? []);
        return {
          reply: oversizedReply,
          is_relevant: true,
          tools_called: [],
          sources: [],
          is_fallback: false,
        };
      },
    };

    const { origin, adminToken } = await startChatTestServer({ chatAiClient: fakeAiClient });

    // Accepts message of exactly 2000 characters
    const firstRes = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'A'.repeat(2000) }),
    });
    expect(firstRes.status).toBe(200);
    const firstBody = (await firstRes.json()) as ApiSuccess<SendChatMessageData>;
    expect(firstBody.data.reply).toHaveLength(2500);

    // Rejects message of 2001 characters with 422
    const tooLongRes = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'A'.repeat(2001), sessionId: firstBody.data.sessionId }),
    });
    expect(tooLongRes.status).toBe(422);

    // Follow-up turn clamps prior 2500-char assistant reply to <= 2000 chars for FastAPI NonEmptyText
    const secondRes = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Ringkas lagi dong', sessionId: firstBody.data.sessionId }),
    });
    expect(secondRes.status).toBe(200);
    const forwardedHistory = capturedHistories[1];
    expect(forwardedHistory).toHaveLength(2);
    expect(forwardedHistory?.[0]?.content).toHaveLength(2000);
    expect(forwardedHistory?.[1]?.content).toHaveLength(2000);
    expect(forwardedHistory?.[1]?.content.endsWith('…')).toBe(true);
  });

  it('excludes out-of-domain turns (isRelevant=false) from forwarded conversation history', async () => {
    const capturedHistories: ReadonlyArray<{ role: string; content: string }>[] = [];
    let turn = 0;

    const fakeAiClient: ChatAiClient = {
      async ragChat(payload): Promise<RagChatData> {
        turn += 1;
        capturedHistories.push(payload.history ?? []);
        if (turn === 2) {
          return {
            reply: 'Maaf, saya hanya melayani pertanyaan seputar operasional Catering Si Kembar.',
            is_relevant: false,
            tools_called: [],
            sources: [],
            is_fallback: false,
          };
        }
        return {
          reply: `Balasan relevan #${turn}`,
          is_relevant: true,
          tools_called: [],
          sources: [],
          is_fallback: false,
        };
      },
    };

    const { origin, adminToken } = await startChatTestServer({ chatAiClient: fakeAiClient });

    const r1 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Cek pesanan terbaru' }),
    });
    expect(r1.status).toBe(200);
    const { sessionId } = ((await r1.json()) as ApiSuccess<SendChatMessageData>).data;

    // Turn 2 is out-of-domain (isRelevant=false)
    const r2 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Siapa presiden Indonesia?', sessionId }),
    });
    expect(r2.status).toBe(200);

    // Turn 3 must receive only Turn 1 in history, skipping the rejected OOD Turn 2
    const r3 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Detail pesanan pertama dong', sessionId }),
    });
    expect(r3.status).toBe(200);

    const turn3History = capturedHistories[2];
    expect(turn3History).toEqual([
      { role: 'user', content: 'Cek pesanan terbaru' },
      { role: 'assistant', content: 'Balasan relevan #1' },
    ]);
  });

  it('handles FastAPI unavailability, timeouts, rate limits, validation errors, and 405 gracefully', async () => {
    let mode: '503' | '504' | '429' | 'ok' = '503';
    const fakeAiClient: ChatAiClient = {
      async ragChat(): Promise<RagChatData> {
        if (mode === '503') {
          throw createServiceUnavailableError('AI service is currently unreachable.');
        }
        if (mode === '504') {
          throw createGatewayTimeoutError('AI service request timed out.');
        }
        if (mode === '429') {
          throw createTooManyRequestsError('LLM quota exceeded.');
        }
        return {
          reply: 'OK',
          is_relevant: true,
          tools_called: [],
          sources: [],
          is_fallback: false,
        };
      },
    };

    let currentMs = 1_000_000;
    const { origin, adminToken, chatRepo } = await startChatTestServer({
      chatAiClient: fakeAiClient,
      rateLimit: 4,
      now: () => currentMs,
    });

    // 503 when FastAPI is down — persists fallback ChatLog & keeps API healthy
    const res503 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Cek jadwal besok' }),
    });
    expect(res503.status).toBe(503);
    expect(res503.headers.get('content-type')).toContain('application/problem+json');
    expect(chatRepo.getAllLogs()[0]?.isFallback).toBe(true);

    // Core health endpoint remains unaffected
    const healthRes = await fetch(`${origin}/api/v1/health`);
    expect(healthRes.status).toBe(200);

    // 504 on timeout
    mode = '504';
    const res504 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Cek jadwal besok lagi' }),
    });
    expect(res504.status).toBe(504);

    // 429 from upstream quota
    mode = '429';
    const res429Upstream = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Pertanyaan 3' }),
    });
    expect(res429Upstream.status).toBe(429);

    // 4th succeeds, 5th triggers local per-user rate limit (429)
    mode = 'ok';
    const resOk = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Pertanyaan 4' }),
    });
    expect(resOk.status).toBe(200);

    const resLocalLimit = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Pertanyaan 5 melebihi batas' }),
    });
    expect(resLocalLimit.status).toBe(429);

    // Advances past window -> allowed again
    currentMs += 61_000;
    const resAfterWindow = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Pertanyaan setelah jendela waktu' }),
    });
    expect(resAfterWindow.status).toBe(200);

    // Validation 422 on blank message or unknown field
    const res422 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '   ', userRole: 'ADMIN' }),
    });
    expect(res422.status).toBe(422);
    const problem422 = (await res422.json()) as ProblemDetails;
    expect(problem422.errors?.some((e) => e.path === 'message')).toBe(true);

    // 405 Method Not Allowed checks
    const getMessages = await fetch(`${origin}/api/v1/chat/messages`, { method: 'GET' });
    expect(getMessages.status).toBe(405);
    expect(getMessages.headers.get('allow')).toBe('POST');

    const postSessions = await fetch(`${origin}/api/v1/chat/sessions`, { method: 'POST' });
    expect(postSessions.status).toBe(405);
    expect(postSessions.headers.get('allow')).toBe('GET, HEAD, DELETE');

    const deleteSessionMsgs = await fetch(`${origin}/api/v1/chat/sessions/ses_1/messages`, {
      method: 'DELETE',
    });
    expect(deleteSessionMsgs.status).toBe(405);
    expect(deleteSessionMsgs.headers.get('allow')).toBe('GET, HEAD');
  });
});

describe('PrismaChatRepository unit tests', () => {
  it('delegates createSession, findSessionForUser, listSessionsForUser, listLogs, listRecentLogs, and createLog to Prisma', async () => {
    const repo = new PrismaChatRepository();
    const now = new Date('2026-12-01T10:00:00.000Z');
    const sessionRow = {
      id: 'ses_db_1',
      channel: 'WEB',
      userId: 'usr_1',
      title: 'Cek resep',
      createdAt: now,
      updatedAt: now,
      _count: { logs: 2 },
    };

    mockPrismaChat.chatSession.create.mockResolvedValue(sessionRow);
    mockPrismaChat.chatSession.findFirst.mockResolvedValue(sessionRow);
    mockPrismaChat.chatSession.findMany.mockResolvedValue([sessionRow]);
    mockPrismaChat.chatSession.count.mockResolvedValue(1);
    mockPrismaChat.chatLog.findMany.mockResolvedValue([
      {
        id: 'log_2',
        sessionId: 'ses_db_1',
        userId: 'usr_1',
        channel: 'WEB',
        message: 'P2',
        reply: 'R2',
        isRelevant: true,
        toolsCalled: [],
        sourcesJson: [],
        latencyMs: 120,
        isFallback: false,
        createdAt: new Date('2026-12-01T10:02:00.000Z'),
      },
      {
        id: 'log_1',
        sessionId: 'ses_db_1',
        userId: 'usr_1',
        channel: 'WEB',
        message: 'P1',
        reply: 'R1',
        isRelevant: true,
        toolsCalled: [],
        sourcesJson: [],
        latencyMs: 100,
        isFallback: false,
        createdAt: new Date('2026-12-01T10:01:00.000Z'),
      },
    ]);
    mockPrismaChat.chatLog.count.mockResolvedValue(2);
    mockPrismaChat.$transaction.mockResolvedValue([
      {
        id: 'log_3',
        sessionId: 'ses_db_1',
        userId: 'usr_1',
        channel: 'WEB',
        message: 'P3',
        reply: 'R3',
        isRelevant: true,
        toolsCalled: ['search_catering_knowledge'],
        sourcesJson: [{ source: 'faq.md', category: 'faq' }],
        latencyMs: 90,
        isFallback: false,
        createdAt: now,
      },
      sessionRow,
    ]);

    const created = await repo.createSession({ userId: 'usr_1', title: 'Cek resep' });
    expect(created.id).toBe('ses_db_1');
    expect(created.messageCount).toBe(2);

    const found = await repo.findSessionForUser('ses_db_1', 'usr_1');
    expect(found?.id).toBe('ses_db_1');

    const sessions = await repo.listSessionsForUser('usr_1', { offset: 0, limit: 10 });
    expect(sessions.total).toBe(1);

    const logs = await repo.listLogs('ses_db_1', { offset: 0, limit: 10 });
    expect(logs.total).toBe(2);

    const recent = await repo.listRecentLogs('ses_db_1', 4);
    expect(recent[0]?.id).toBe('log_1');
    expect(recent[1]?.id).toBe('log_2');

    const inserted = await repo.createLog({
      sessionId: 'ses_db_1',
      userId: 'usr_1',
      message: 'P3',
      reply: 'R3',
      isRelevant: true,
      toolsCalled: ['search_catering_knowledge'],
      sources: [{ source: 'faq.md', category: 'faq' }],
      latencyMs: 90,
      isFallback: false,
    });
    expect(inserted.id).toBe('log_3');
  });

  it('deletes a single session with ownership isolation and clears all user sessions (FS-14)', async () => {
    const fakeAiClient: ChatAiClient = {
      async ragChat(): Promise<RagChatData> {
        return {
          reply: 'Jawaban uji.',
          is_relevant: true,
          tools_called: [],
          sources: [],
          is_fallback: false,
        };
      },
    };
    const { origin, adminToken, staffToken } = await startChatTestServer({
      chatAiClient: fakeAiClient,
    });

    const createRes1 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message: 'Sesi admin 1' }),
    });
    expect(createRes1.status).toBe(200);
    const s1 = ((await createRes1.json()) as { data: { sessionId: string } }).data.sessionId;

    const createRes2 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message: 'Sesi admin 2' }),
    });
    expect(createRes2.status).toBe(200);

    const createStaffRes = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${staffToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message: 'Sesi staff 1' }),
    });
    expect(createStaffRes.status).toBe(200);
    const staffSessionId = ((await createStaffRes.json()) as { data: { sessionId: string } }).data
      .sessionId;

    // Staff cannot delete admin's session
    const forbiddenDel = await fetch(`${origin}/api/v1/chat/sessions/${s1}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(forbiddenDel.status).toBe(404);

    // Admin deletes own session s1
    const okDel = await fetch(`${origin}/api/v1/chat/sessions/${s1}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(okDel.status).toBe(200);

    // Admin clears all remaining own sessions
    const clearRes = await fetch(`${origin}/api/v1/chat/sessions`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(clearRes.status).toBe(200);
    const clearBody = (await clearRes.json()) as { data: { deletedCount: number } };
    expect(clearBody.data.deletedCount).toBe(1);

    // Staff session is untouched
    const staffList = await fetch(`${origin}/api/v1/chat/sessions`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(staffList.status).toBe(200);
    const staffListBody = (await staffList.json()) as {
      data: Array<{ id: string }>;
    };
    expect(staffListBody.data.map((i) => i.id)).toEqual([staffSessionId]);
  });
});
