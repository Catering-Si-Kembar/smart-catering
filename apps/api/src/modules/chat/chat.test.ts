import type { AddressInfo } from 'node:net';
import { hashPassword, type PrismaClient } from '@smart-catering/db';
import type { RagChatData, RagChatRequest } from '@smart-catering/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiApp } from '../../app.js';
import type { AiCallContext } from '../../integrations/ai-service/index.js';
import { createGatewayTimeoutError, createServiceUnavailableError } from '../../lib/errors.js';
import type { PaginationQuery } from '../../lib/pagination.js';
import {
  AuthService,
  AuthTokenManager,
  type AuthRepository,
  type StoredAuthUser,
} from '../auth/index.js';
import {
  AgentToolsService,
  MAX_CHAT_MESSAGE_LENGTH,
  PrismaAgentToolsRepository,
  PrismaChatRepository,
  type AgentInvoiceRecord,
  type AgentOrderRecord,
  type AgentScheduleFilter,
  type AgentToolsRepository,
  type ChatLogRecord,
  type ChatRagClientPort,
  type ChatRepository,
  type ChatSessionListRow,
  type ChatSessionRecord,
  type CreateChatLogInput,
  type CreateChatSessionInput,
  type SecurityAuditLogger,
} from './index.js';

const TEST_AUTH_SECRET = 'test-fs07-auth-token-secret-at-least-32-chars!!';
const TEST_INTERNAL_SECRET = 'test-fs07-internal-service-secret-32-chars!!';
const TEST_PASS = 'PasswordKatering2026!';

class InMemoryAuthRepository implements AuthRepository {
  private readonly users = new Map<string, StoredAuthUser>();

  public constructor(initial: readonly StoredAuthUser[]) {
    for (const user of initial) {
      this.users.set(user.id, user);
    }
  }

  public async findByUsername(username: string): Promise<StoredAuthUser | null> {
    const target = username.trim().toLowerCase();
    for (const user of this.users.values()) {
      if (user.username.toLowerCase() === target) {
        return user;
      }
    }
    return null;
  }

  public async findById(id: string): Promise<StoredAuthUser | null> {
    return this.users.get(id) ?? null;
  }

  public async createUser(): Promise<StoredAuthUser> {
    throw new Error('Not needed in chat tests');
  }

  public async listUsers(): Promise<{
    readonly items: readonly StoredAuthUser[];
    readonly total: number;
  }> {
    return { items: [...this.users.values()], total: this.users.size };
  }
}

class InMemoryChatRepository implements ChatRepository {
  public readonly sessions = new Map<string, ChatSessionRecord>();
  public readonly logs: ChatLogRecord[] = [];
  private seq = 0;

  public async createSession(input: CreateChatSessionInput): Promise<ChatSessionRecord> {
    this.seq += 1;
    const now = new Date(Date.UTC(2026, 11, 1, 10, 0, this.seq));
    const record: ChatSessionRecord = {
      id: `ses_${String(this.seq).padStart(2, '0')}`,
      channel: input.channel,
      userId: input.userId,
      title: input.title,
      createdAt: now,
      updatedAt: now,
    };
    this.sessions.set(record.id, record);
    return record;
  }

  public async findSessionById(sessionId: string): Promise<ChatSessionRecord | null> {
    return this.sessions.get(sessionId) ?? null;
  }

  public async touchSession(sessionId: string): Promise<void> {
    const existing = this.sessions.get(sessionId);
    if (existing) {
      this.seq += 1;
      this.sessions.set(sessionId, {
        ...existing,
        updatedAt: new Date(Date.UTC(2026, 11, 1, 10, 5, this.seq)),
      });
    }
  }

  public async listSessionsByUser(
    userId: string,
    pagination: PaginationQuery,
  ): Promise<{ readonly items: readonly ChatSessionListRow[]; readonly total: number }> {
    const owned = [...this.sessions.values()]
      .filter((s) => s.userId === userId && s.channel === 'WEB')
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

    const slice = owned.slice(pagination.offset, pagination.offset + pagination.limit);
    const items: ChatSessionListRow[] = slice.map((session) => {
      const sessionLogs = this.logs.filter((l) => l.sessionId === session.id);
      const latest = sessionLogs[sessionLogs.length - 1];
      return {
        session,
        messageCount: sessionLogs.length,
        lastMessage: latest?.message ?? null,
      };
    });

    return { items, total: owned.length };
  }

  public async createLog(input: CreateChatLogInput): Promise<ChatLogRecord> {
    this.seq += 1;
    const record: ChatLogRecord = {
      id: `log_${String(this.seq).padStart(3, '0')}`,
      sessionId: input.sessionId,
      userId: input.userId,
      channel: input.channel,
      message: input.message,
      reply: input.reply,
      isRelevant: input.isRelevant,
      toolsCalled: [...input.toolsCalled],
      sources: [...input.sources],
      latencyMs: input.latencyMs,
      isFallback: input.isFallback,
      createdAt: new Date(Date.UTC(2026, 11, 1, 10, 1, this.seq)),
    };
    this.logs.push(record);
    return record;
  }

  public async listRecentLogs(sessionId: string, limit: number): Promise<readonly ChatLogRecord[]> {
    const matched = this.logs.filter((l) => l.sessionId === sessionId);
    return matched.slice(-limit);
  }

  public async listLogsBySession(
    sessionId: string,
    pagination: PaginationQuery,
  ): Promise<{ readonly items: readonly ChatLogRecord[]; readonly total: number }> {
    const matched = this.logs.filter((l) => l.sessionId === sessionId);
    return {
      items: matched.slice(pagination.offset, pagination.offset + pagination.limit),
      total: matched.length,
    };
  }
}

class InMemoryAgentToolsRepository implements AgentToolsRepository {
  public lastScheduleFilter: AgentScheduleFilter | null = null;

  public constructor(
    private readonly orders: readonly AgentOrderRecord[],
    private readonly invoices: readonly AgentInvoiceRecord[],
  ) {}

  public async findOrdersByQuery(
    query: string,
    limit: number,
  ): Promise<readonly AgentOrderRecord[]> {
    const q = query.trim().toLowerCase();
    return this.orders
      .filter(
        (o) => o.orderNumber.toLowerCase().includes(q) || o.customerName.toLowerCase().includes(q),
      )
      .slice(0, limit);
  }

  public async findSchedule(
    filter: AgentScheduleFilter,
    limit: number,
  ): Promise<readonly AgentOrderRecord[]> {
    this.lastScheduleFilter = filter;
    return this.orders
      .filter((o) => {
        if (o.eventDate < filter.startDate || o.eventDate > filter.endDate) {
          return false;
        }
        if (filter.status && o.status !== filter.status) {
          return false;
        }
        return true;
      })
      .slice(0, limit);
  }

  public async findInvoicesByQuery(
    query: string,
    limit: number,
  ): Promise<readonly AgentInvoiceRecord[]> {
    const q = query.trim().toLowerCase();
    return this.invoices
      .filter(
        (inv) =>
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.orderNumber.toLowerCase().includes(q) ||
          inv.customerName.toLowerCase().includes(q),
      )
      .slice(0, limit);
  }
}

const SAMPLE_ORDERS: readonly AgentOrderRecord[] = [
  {
    id: 'ord_01',
    orderNumber: 'ORD-20261202-001',
    customerName: 'PT Nusantara Sejahtera',
    eventDate: new Date('2026-12-02T03:00:00.000Z'),
    eventTime: '10:00',
    deliveryAddress: 'Jl. Asia Afrika No. 10, Bandung',
    notes: 'Sambal dipisah',
    status: 'CONFIRMED',
    totalAmount: 3_500_000,
    isSynthetic: true,
    paymentStatus: 'PARTIALLY_PAID',
    items: [
      {
        menuName: 'Nasi Box Ayam Lengkuas',
        portion: 100,
        unitPrice: 35_000,
        subtotal: 3_500_000,
        notes: 'Sendok kemasan steril',
      },
    ],
  },
  {
    id: 'ord_02',
    orderNumber: 'ORD-20261205-002',
    customerName: 'Yayasan Cendekia',
    eventDate: new Date('2026-12-05T05:00:00.000Z'),
    eventTime: '12:00',
    deliveryAddress: 'Jl. Dago No. 25, Bandung',
    notes: null,
    status: 'IN_PREPARATION',
    totalAmount: 1_800_000,
    isSynthetic: true,
    paymentStatus: 'PAID',
    items: [
      {
        menuName: 'Snack Box Seminar',
        portion: 60,
        unitPrice: 30_000,
        subtotal: 1_800_000,
        notes: null,
      },
    ],
  },
];

const SAMPLE_INVOICES: readonly AgentInvoiceRecord[] = [
  {
    id: 'inv_01',
    invoiceNumber: 'INV-20261202-001',
    orderId: 'ord_01',
    orderNumber: 'ORD-20261202-001',
    customerName: 'PT Nusantara Sejahtera',
    eventDate: new Date('2026-12-02T03:00:00.000Z'),
    totalAmount: 3_500_000,
    minDpPercentage: 0.6,
    minDpAmount: 2_100_000,
    paidAmount: 2_100_000,
    paymentStatus: 'PARTIALLY_PAID',
    issuedAt: new Date('2026-11-28T08:00:00.000Z'),
    dueDate: new Date('2026-12-01T10:00:00.000Z'),
    isSynthetic: true,
    payments: [
      {
        paymentType: 'DOWN_PAYMENT',
        amount: 2_100_000,
        method: 'TRANSFER_BCA',
        paidAt: new Date('2026-11-29T09:00:00.000Z'),
      },
    ],
  },
];

function createSeededAuthRepo(): InMemoryAuthRepository {
  const createdAt = new Date('2026-11-28T00:00:00.000Z');
  const passwordHash = hashPassword(TEST_PASS);
  return new InMemoryAuthRepository([
    {
      id: 'usr_admin_01',
      username: 'admin_catering',
      passwordHash,
      name: 'Admin Katering',
      role: 'ADMIN',
      whatsappNumber: '+6281200000001',
      isActive: true,
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'usr_staff_01',
      username: 'staf_dapur_1',
      passwordHash,
      name: 'Staf Dapur 1',
      role: 'STAFF',
      whatsappNumber: '+6281200000002',
      isActive: true,
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'usr_staff_02',
      username: 'staf_dapur_2',
      passwordHash,
      name: 'Staf Dapur 2',
      role: 'STAFF',
      whatsappNumber: null,
      isActive: true,
      createdAt,
      updatedAt: createdAt,
    },
  ]);
}

describe('FS-07 Chat AI Proxy & Internal Read-Only Agent Tools', () => {
  const servers: Array<ReturnType<ReturnType<typeof createApiApp>['listen']>> = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise<void>((resolve) => {
            server.close(() => resolve());
          }),
      ),
    );
  });

  async function startTestApi(options?: {
    aiClient?: ChatRagClientPort;
    chatRepository?: InMemoryChatRepository;
    agentToolsRepository?: InMemoryAgentToolsRepository;
    securityLogger?: SecurityAuditLogger;
  }): Promise<{
    origin: string;
    adminToken: string;
    staff1Token: string;
    staff2Token: string;
    chatRepo: InMemoryChatRepository;
    toolsRepo: InMemoryAgentToolsRepository;
    warnLogs: Array<Readonly<Record<string, unknown>>>;
  }> {
    const env = {
      NODE_ENV: 'test',
      DOCS_ENABLED: 'true',
      AUTH_TOKEN_SECRET: TEST_AUTH_SECRET,
      INTERNAL_SERVICE_SECRET: TEST_INTERNAL_SECRET,
    };
    const authRepo = createSeededAuthRepo();
    const authService = new AuthService({
      repository: authRepo,
      tokenManager: new AuthTokenManager({ envOverride: env }),
    });
    const chatRepo = options?.chatRepository ?? new InMemoryChatRepository();
    const toolsRepo =
      options?.agentToolsRepository ??
      new InMemoryAgentToolsRepository(SAMPLE_ORDERS, SAMPLE_INVOICES);
    const warnLogs: Array<Readonly<Record<string, unknown>>> = [];
    const securityLogger: SecurityAuditLogger = options?.securityLogger ?? {
      warn: (payload) => warnLogs.push(payload),
      error: () => {},
    };

    const defaultAiClient: ChatRagClientPort = {
      ragChat: async (): Promise<RagChatData> => ({
        reply: 'Pemesanan minimal nasi box Catering Si Kembar adalah 20 box.',
        is_relevant: true,
        tools_called: ['search_catering_knowledge'],
        sources: [
          {
            source: 'faq.md',
            category: 'faq',
            chunk_id: 'kb_faq_01_c1',
            version: '1.0',
            validated_at: '2026-11-27',
            validation_status: 'verified',
            is_verified: true,
            reference_id: null,
          },
        ],
        is_fallback: false,
      }),
    };

    const app = createApiApp(env, {
      authService,
      chatRepository: chatRepo,
      chatAiClient: options?.aiClient ?? defaultAiClient,
      agentToolsRepository: toolsRepo,
      securityLogger,
    });

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    servers.push(server);
    const address = server.address() as AddressInfo;
    const origin = `http://127.0.0.1:${address.port}`;

    const loginAs = async (username: string): Promise<string> => {
      const res = await fetch(`${origin}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password: TEST_PASS }),
      });
      const body = (await res.json()) as { data: { token: string } };
      return body.data.token;
    };

    const [adminToken, staff1Token, staff2Token] = await Promise.all([
      loginAs('admin_catering'),
      loginAs('staf_dapur_1'),
      loginAs('staf_dapur_2'),
    ]);

    return { origin, adminToken, staff1Token, staff2Token, chatRepo, toolsRepo, warnLogs };
  }

  it('proxies web chat to Agentic RAG, persists ChatLog, carries multi-turn history, and enforces session ownership', async () => {
    const ragCalls: Array<{ payload: RagChatRequest; call?: AiCallContext | undefined }> = [];
    const mockAiClient: ChatRagClientPort = {
      ragChat: async (payload, call): Promise<RagChatData> => {
        ragCalls.push({ payload, call });
        return {
          reply: `Jawaban untuk: ${payload.message}`,
          is_relevant: true,
          tools_called: ['search_catering_knowledge'],
          sources: [
            {
              source: 'faq.md',
              category: 'faq',
              chunk_id: 'kb_faq_01_c1',
              version: '1.0',
              validated_at: '2026-11-27',
              validation_status: 'verified',
              is_verified: true,
            },
          ],
          is_fallback: false,
        };
      },
    };

    const { origin, adminToken, staff1Token, staff2Token, chatRepo, warnLogs } = await startTestApi(
      { aiClient: mockAiClient },
    );

    // Unauthenticated request rejected with 401
    const unauthRes = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Minimal order berapa?' }),
    });
    expect(unauthRes.status).toBe(401);

    // Invalid blank message rejected with 422 RFC 9457
    const invalidRes = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staff1Token}`,
      },
      body: JSON.stringify({ message: '   ' }),
    });
    expect(invalidRes.status).toBe(422);

    // Turn 1: creates new session and persists ChatLog
    const turn1Res = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staff1Token}`,
      },
      body: JSON.stringify({ message: 'Berapa minimal order nasi box?' }),
    });
    expect(turn1Res.status).toBe(200);
    const turn1Body = (await turn1Res.json()) as {
      data: {
        sessionId: string;
        messageId: string;
        reply: string;
        isRelevant: boolean;
        toolsCalled: string[];
        sources: Array<{ source: string; validatedAt: string; validationStatus: string }>;
        isFallback: boolean;
        latencyMs: number;
      };
      meta: { requestId: string };
    };
    expect(turn1Body.data.sessionId).toBe('ses_01');
    expect(turn1Body.data.isRelevant).toBe(true);
    expect(turn1Body.data.toolsCalled).toEqual(['search_catering_knowledge']);
    expect(turn1Body.data.sources[0]).toMatchObject({
      source: 'faq.md',
      validatedAt: '2026-11-27',
      validationStatus: 'verified',
    });
    expect(turn1Body.data.isFallback).toBe(false);
    expect(ragCalls[0]?.payload.user_role).toBe('STAFF');
    expect(ragCalls[0]?.payload.user_id).toBe('usr_staff_01');
    expect(ragCalls[0]?.payload.history).toBeUndefined();

    // Turn 2 in same session forwards multi-turn history
    const turn2Res = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staff1Token}`,
      },
      body: JSON.stringify({
        sessionId: turn1Body.data.sessionId,
        message: 'Bagaimana aturan lead time H-3?',
      }),
    });
    expect(turn2Res.status).toBe(200);
    expect(ragCalls[1]?.payload.history).toEqual([
      { role: 'user', content: 'Berapa minimal order nasi box?' },
      { role: 'assistant', content: 'Jawaban untuk: Berapa minimal order nasi box?' },
    ]);
    expect(chatRepo.logs).toHaveLength(2);

    // Session listing returns staff1's own sessions with count & preview
    const sessionsRes = await fetch(`${origin}/api/v1/chat/sessions?page=1&limit=10`, {
      headers: { Authorization: `Bearer ${staff1Token}` },
    });
    expect(sessionsRes.status).toBe(200);
    const sessionsBody = (await sessionsRes.json()) as {
      data: Array<{ id: string; messageCount: number; lastMessagePreview: string }>;
      meta: { pagination: { total: number } };
    };
    expect(sessionsBody.meta.pagination.total).toBe(1);
    expect(sessionsBody.data[0]?.messageCount).toBe(2);
    expect(sessionsBody.data[0]?.lastMessagePreview).toContain('lead time');

    // Session messages endpoint returns chronological messages for owner
    const messagesRes = await fetch(`${origin}/api/v1/chat/sessions/ses_01/messages`, {
      headers: { Authorization: `Bearer ${staff1Token}` },
    });
    expect(messagesRes.status).toBe(200);
    const messagesBody = (await messagesRes.json()) as {
      data: Array<{ message: string; sources: unknown[] }>;
    };
    expect(messagesBody.data).toHaveLength(2);
    expect(messagesBody.data[0]?.message).toBe('Berapa minimal order nasi box?');

    // Staff 2 is forbidden from reading or posting to staff 1's session (403 + security log)
    const forbiddenRead = await fetch(`${origin}/api/v1/chat/sessions/ses_01/messages`, {
      headers: { Authorization: `Bearer ${staff2Token}` },
    });
    expect(forbiddenRead.status).toBe(403);
    expect(warnLogs.some((log) => log['event'] === 'chat_session_access_denied')).toBe(true);

    const forbiddenPost = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staff2Token}`,
      },
      body: JSON.stringify({ sessionId: 'ses_01', message: 'Coba masuk sesi orang lain' }),
    });
    expect(forbiddenPost.status).toBe(403);

    // ADMIN can inspect staff1's session messages, and unknown session returns 404
    const adminRead = await fetch(`${origin}/api/v1/chat/sessions/ses_01/messages`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(adminRead.status).toBe(200);

    const missingSession = await fetch(`${origin}/api/v1/chat/sessions/ses_999/messages`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(missingSession.status).toBe(404);
  });

  it('handles FastAPI unavailability (503) and timeout (504) gracefully while logging fallback and keeping API healthy', async () => {
    let failMode: '503' | '504' = '503';
    const failingAiClient: ChatRagClientPort = {
      ragChat: async () => {
        if (failMode === '503') {
          throw createServiceUnavailableError('AI service is currently unreachable.');
        }
        throw createGatewayTimeoutError('AI service request timed out.');
      },
    };

    const { origin, staff1Token, chatRepo } = await startTestApi({ aiClient: failingAiClient });

    const res503 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staff1Token}`,
      },
      body: JSON.stringify({ message: 'Cek SOP pengantaran' }),
    });
    expect(res503.status).toBe(503);
    expect(res503.headers.get('content-type')).toContain('application/problem+json');
    expect(chatRepo.logs[0]?.isFallback).toBe(true);
    expect(chatRepo.logs[0]?.reply).toBeNull();

    failMode = '504';
    const res504 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staff1Token}`,
      },
      body: JSON.stringify({ sessionId: 'ses_01', message: 'Cek jadwal besok' }),
    });
    expect(res504.status).toBe(504);
    expect(chatRepo.logs[1]?.isFallback).toBe(true);

    // Core API health remains unaffected
    const healthRes = await fetch(`${origin}/health`);
    expect(healthRes.status).toBe(200);
  });

  it('enforces X-Internal-Token, read-only GET, Joi validation, and strict RBAC on /api/v1/internal/agent-tools/*', async () => {
    const { origin, toolsRepo, warnLogs } = await startTestApi();

    // Missing or wrong X-Internal-Token -> 401
    const noTokenRes = await fetch(`${origin}/api/v1/internal/agent-tools/orders?q=ORD`);
    expect(noTokenRes.status).toBe(401);

    const wrongTokenRes = await fetch(`${origin}/api/v1/internal/agent-tools/orders?q=ORD`, {
      headers: { 'X-Internal-Token': 'wrong-token', 'X-Actor-Role': 'ADMIN' },
    });
    expect(wrongTokenRes.status).toBe(401);

    // Missing or invalid X-Actor-Role -> 403
    const missingRoleRes = await fetch(`${origin}/api/v1/internal/agent-tools/orders?q=ORD`, {
      headers: { 'X-Internal-Token': TEST_INTERNAL_SECRET },
    });
    expect(missingRoleRes.status).toBe(403);

    // Non-GET write attempt -> 405 Method Not Allowed with Allow: GET
    const postAttempt = await fetch(`${origin}/api/v1/internal/agent-tools/orders`, {
      method: 'POST',
      headers: {
        'X-Internal-Token': TEST_INTERNAL_SECRET,
        'X-Actor-Role': 'ADMIN',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ q: 'ORD' }),
    });
    expect(postAttempt.status).toBe(405);
    expect(postAttempt.headers.get('allow')).toBe('GET, HEAD');

    // STAFF on /orders receives operational fields WITHOUT financial totals/prices
    const staffOrdersRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/orders?q=ORD-20261202`,
      {
        headers: {
          'X-Internal-Token': TEST_INTERNAL_SECRET,
          'X-Actor-Role': 'STAFF',
          'X-Actor-Id': 'usr_staff_01',
        },
      },
    );
    expect(staffOrdersRes.status).toBe(200);
    const staffOrdersBody = (await staffOrdersRes.json()) as {
      data: Array<Record<string, unknown> & { items: Array<Record<string, unknown>> }>;
    };
    expect(staffOrdersBody.data).toHaveLength(1);
    expect(staffOrdersBody.data[0]?.['orderNumber']).toBe('ORD-20261202-001');
    expect(staffOrdersBody.data[0]?.['totalPortions']).toBe(100);
    expect(staffOrdersBody.data[0]).not.toHaveProperty('totalAmount');
    expect(staffOrdersBody.data[0]).not.toHaveProperty('paymentStatus');
    expect(staffOrdersBody.data[0]).not.toHaveProperty('customerPhone');
    expect(staffOrdersBody.data[0]?.items[0]).not.toHaveProperty('unitPrice');

    // ADMIN on /orders receives financial summary as well
    const adminOrdersRes = await fetch(`${origin}/api/v1/internal/agent-tools/orders?q=Nusantara`, {
      headers: {
        'X-Internal-Token': TEST_INTERNAL_SECRET,
        'X-Actor-Role': 'ADMIN',
      },
    });
    expect(adminOrdersRes.status).toBe(200);
    const adminOrdersBody = (await adminOrdersRes.json()) as {
      data: Array<Record<string, unknown>>;
    };
    expect(adminOrdersBody.data[0]?.['totalAmount']).toBe(3_500_000);
    expect(adminOrdersBody.data[0]?.['paymentStatus']).toBe('PARTIALLY_PAID');

    // /schedule supports valid date range + status filter and rejects invalid dates (422)
    const scheduleRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/schedule?startDate=2026-12-01&endDate=2026-12-06&status=IN_PREPARATION`,
      {
        headers: {
          'X-Internal-Token': TEST_INTERNAL_SECRET,
          'X-Actor-Role': 'STAFF',
        },
      },
    );
    expect(scheduleRes.status).toBe(200);
    const scheduleBody = (await scheduleRes.json()) as {
      data: Array<{ orderNumber: string; totalPortions: number }>;
    };
    expect(scheduleBody.data).toHaveLength(1);
    expect(scheduleBody.data[0]?.orderNumber).toBe('ORD-20261205-002');
    expect(scheduleBody.data[0]?.totalPortions).toBe(60);
    expect(toolsRepo.lastScheduleFilter?.status).toBe('IN_PREPARATION');

    const badDateRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/schedule?startDate=2026-02-31`,
      {
        headers: {
          'X-Internal-Token': TEST_INTERNAL_SECRET,
          'X-Actor-Role': 'STAFF',
        },
      },
    );
    expect(badDateRes.status).toBe(422);

    const invertedRangeRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/schedule?startDate=2026-12-10&endDate=2026-12-01`,
      {
        headers: {
          'X-Internal-Token': TEST_INTERNAL_SECRET,
          'X-Actor-Role': 'STAFF',
        },
      },
    );
    expect(invertedRangeRes.status).toBe(422);

    // STAFF is strictly blocked (403) from /invoices even without ?q, with audit log
    const staffInvoiceRes = await fetch(`${origin}/api/v1/internal/agent-tools/invoices`, {
      headers: {
        'X-Internal-Token': TEST_INTERNAL_SECRET,
        'X-Actor-Role': 'STAFF',
        'X-Actor-Id': 'usr_staff_01',
      },
    });
    expect(staffInvoiceRes.status).toBe(403);
    expect(
      warnLogs.some(
        (log) => log['event'] === 'agent_tool_rbac_denied' && log['tool'] === 'invoices',
      ),
    ).toBe(true);

    // ADMIN accesses /invoices and receives remainingAmount calculation
    const adminInvoiceRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/invoices?q=INV-20261202`,
      {
        headers: {
          'X-Internal-Token': TEST_INTERNAL_SECRET,
          'X-Actor-Role': 'ADMIN',
        },
      },
    );
    expect(adminInvoiceRes.status).toBe(200);
    const adminInvoiceBody = (await adminInvoiceRes.json()) as {
      data: Array<{
        invoiceNumber: string;
        totalAmount: number;
        paidAmount: number;
        remainingAmount: number;
        minDpPercentage: number;
        payments: Array<{ method: string }>;
      }>;
    };
    expect(adminInvoiceBody.data).toHaveLength(1);
    expect(adminInvoiceBody.data[0]?.remainingAmount).toBe(1_400_000);
    expect(adminInvoiceBody.data[0]?.minDpPercentage).toBe(0.6);
    expect(adminInvoiceBody.data[0]?.payments[0]?.method).toBe('TRANSFER_BCA');
  });

  it('returns 405 on unsupported chat methods and registers all 6 FS-07 endpoints in OpenAPI 3.1.0', async () => {
    const { origin, adminToken } = await startTestApi();

    const m1 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(m1.status).toBe(405);
    expect(m1.headers.get('allow')).toBe('POST');

    const m2 = await fetch(`${origin}/api/v1/chat/sessions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(m2.status).toBe(405);
    expect(m2.headers.get('allow')).toBe('GET, HEAD');

    const openApiRes = await fetch(`${origin}/api/openapi`);
    expect(openApiRes.status).toBe(200);
    const doc = (await openApiRes.json()) as {
      paths: Record<string, unknown>;
      components: { responses: Record<string, unknown> };
    };

    expect(doc.paths).toHaveProperty('/api/v1/chat/messages');
    expect(doc.paths).toHaveProperty('/api/v1/chat/sessions');
    expect(doc.paths).toHaveProperty('/api/v1/chat/sessions/{sessionId}/messages');
    expect(doc.paths).toHaveProperty('/api/v1/internal/agent-tools/orders');
    expect(doc.paths).toHaveProperty('/api/v1/internal/agent-tools/schedule');
    expect(doc.paths).toHaveProperty('/api/v1/internal/agent-tools/invoices');
    expect(doc.components.responses).toHaveProperty('ServiceUnavailableProblem');
    expect(doc.components.responses).toHaveProperty('GatewayTimeoutProblem');
  });

  it('executes parameterized Prisma queries in PrismaChatRepository and PrismaAgentToolsRepository', async () => {
    const now = new Date('2026-12-01T10:00:00.000Z');
    const mockPrisma = {
      chatSession: {
        create: vi.fn().mockResolvedValue({
          id: 'ses_p1',
          channel: 'WEB',
          userId: 'usr_1',
          title: 'Halo',
          createdAt: now,
          updatedAt: now,
        }),
        findUnique: vi.fn().mockResolvedValue({
          id: 'ses_p1',
          channel: 'WEB',
          userId: 'usr_1',
          title: 'Halo',
          createdAt: now,
          updatedAt: now,
        }),
        update: vi.fn().mockResolvedValue({ id: 'ses_p1' }),
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'ses_p1',
            channel: 'WEB',
            userId: 'usr_1',
            title: 'Halo',
            createdAt: now,
            updatedAt: now,
            _count: { logs: 1 },
            logs: [{ message: 'Halo' }],
          },
        ]),
        count: vi.fn().mockResolvedValue(1),
      },
      chatLog: {
        create: vi.fn().mockResolvedValue({
          id: 'log_p1',
          sessionId: 'ses_p1',
          userId: 'usr_1',
          channel: 'WEB',
          message: 'Halo',
          reply: 'Hai',
          isRelevant: true,
          toolsCalled: ['search_catering_knowledge'],
          sourcesJson: [
            {
              source: 'faq.md',
              category: 'faq',
              chunkId: 'c1',
              version: '1.0',
              validatedAt: '2026-11-27',
              validationStatus: 'verified',
              isVerified: true,
              referenceId: null,
            },
          ],
          latencyMs: 120,
          isFallback: false,
          createdAt: now,
        }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
      order: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'ord_p1',
            orderNumber: 'ORD-001',
            customerName: 'Budi',
            eventDate: now,
            eventTime: '09:00',
            deliveryAddress: 'Bandung',
            notes: null,
            status: 'CONFIRMED',
            totalAmount: 1_000_000,
            isSynthetic: true,
            invoice: { paymentStatus: 'UNPAID' },
            items: [
              {
                menuName: 'Nasi Box',
                portion: 25,
                unitPrice: 40_000,
                subtotal: 1_000_000,
                notes: null,
              },
            ],
          },
        ]),
      },
      invoice: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'inv_p1',
            invoiceNumber: 'INV-001',
            orderId: 'ord_p1',
            totalAmount: 1_000_000,
            minDpPercentage: '0.60',
            minDpAmount: 600_000,
            paidAmount: 0,
            paymentStatus: 'UNPAID',
            issuedAt: now,
            dueDate: null,
            order: {
              orderNumber: 'ORD-001',
              customerName: 'Budi',
              eventDate: now,
              isSynthetic: true,
            },
            payments: [],
          },
        ]),
      },
    } as unknown as PrismaClient;

    const chatRepo = new PrismaChatRepository(mockPrisma);
    const created = await chatRepo.createSession({
      userId: 'usr_1',
      channel: 'WEB',
      title: 'Halo',
    });
    expect(created.id).toBe('ses_p1');
    expect((await chatRepo.findSessionById('ses_p1'))?.id).toBe('ses_p1');
    await chatRepo.touchSession('ses_p1');
    const listed = await chatRepo.listSessionsByUser('usr_1', { page: 1, limit: 10, offset: 0 });
    expect(listed.total).toBe(1);
    const log = await chatRepo.createLog({
      sessionId: 'ses_p1',
      userId: 'usr_1',
      channel: 'WEB',
      message: 'Halo',
      reply: 'Hai',
      isRelevant: true,
      toolsCalled: ['search_catering_knowledge'],
      sources: [{ source: 'faq.md', category: 'faq', validationStatus: 'verified' }],
      latencyMs: 120,
      isFallback: false,
    });
    expect(log.sources[0]?.source).toBe('faq.md');
    expect(await chatRepo.listRecentLogs('ses_p1', 6)).toEqual([]);
    expect(
      (await chatRepo.listLogsBySession('ses_p1', { page: 1, limit: 10, offset: 0 })).total,
    ).toBe(0);

    const toolsRepo = new PrismaAgentToolsRepository(mockPrisma);
    const orders = await toolsRepo.findOrdersByQuery('ORD-001', 10);
    expect(orders[0]?.orderNumber).toBe('ORD-001');
    const sched = await toolsRepo.findSchedule({ startDate: now, endDate: now }, 25);
    expect(sched[0]?.orderNumber).toBe('ORD-001');
    const invoices = await toolsRepo.findInvoicesByQuery('INV-001', 10);
    expect(invoices[0]?.minDpPercentage).toBe(0.6);
  });

  it('clamps >2000-char assistant replies in history, skips failed fallback turns, and rejects posting to non-WEB sessions', async () => {
    const ragCalls: RagChatRequest[] = [];
    let callCount = 0;
    const mockAiClient: ChatRagClientPort = {
      ragChat: async (payload): Promise<RagChatData> => {
        ragCalls.push(payload);
        callCount += 1;
        if (callCount === 1) {
          return {
            reply: 'A'.repeat(2_450),
            is_relevant: true,
            tools_called: ['search_catering_knowledge'],
            sources: [],
            is_fallback: false,
          };
        }
        if (callCount === 2) {
          throw createServiceUnavailableError('AI temporarily unavailable.');
        }
        return {
          reply: 'Baik, ini lanjutan percakapan.',
          is_relevant: true,
          tools_called: [],
          sources: [],
          is_fallback: false,
        };
      },
    };

    const chatRepo = new InMemoryChatRepository();
    chatRepo.sessions.set('ses_wa_01', {
      id: 'ses_wa_01',
      channel: 'WHATSAPP',
      userId: 'usr_admin_01',
      title: 'WhatsApp Thread',
      createdAt: new Date('2026-12-01T08:00:00.000Z'),
      updatedAt: new Date('2026-12-01T08:00:00.000Z'),
    });

    const { origin, adminToken, staff1Token } = await startTestApi({
      aiClient: mockAiClient,
      chatRepository: chatRepo,
    });

    // Turn 1 returns >2000-char reply
    const t1 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff1Token}` },
      body: JSON.stringify({ message: 'Jelaskan katalog lengkap menu' }),
    });
    expect(t1.status).toBe(200);
    const t1Body = (await t1.json()) as { data: { sessionId: string } };
    const sessionId = t1Body.data.sessionId;

    // Turn 2 fails with 503; history sent to RAG must clamp turn 1 reply to <= 2000 chars
    const t2 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff1Token}` },
      body: JSON.stringify({ sessionId, message: 'Pertanyaan saat AI sedang gangguan' }),
    });
    expect(t2.status).toBe(503);
    expect(ragCalls[1]?.history).toHaveLength(2);
    expect(ragCalls[1]?.history?.[1]?.content.length).toBeLessThanOrEqual(MAX_CHAT_MESSAGE_LENGTH);

    // Turn 3 succeeds; failed fallback turn 2 must NOT appear as an orphan user message in history
    const t3 = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff1Token}` },
      body: JSON.stringify({ sessionId, message: 'Coba lagi sekarang' }),
    });
    expect(t3.status).toBe(200);
    expect(ragCalls[2]?.history).toHaveLength(2);
    expect(ragCalls[2]?.history?.map((item) => item.role)).toEqual(['user', 'assistant']);
    expect(ragCalls[2]?.history?.[0]?.content).toBe('Jelaskan katalog lengkap menu');

    // Posting via web chat into a WHATSAPP session is rejected with 404 even for ADMIN
    const crossChannelRes = await fetch(`${origin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ sessionId: 'ses_wa_01', message: 'Coba lintas kanal' }),
    });
    expect(crossChannelRes.status).toBe(404);
  });

  it('computes default schedule window in Asia/Jakarta (WIB) and supports startDate-only and endDate-only windows', async () => {
    const toolsRepo = new InMemoryAgentToolsRepository(SAMPLE_ORDERS, SAMPLE_INVOICES);
    // 2026-12-01T22:00:00Z is 2026-12-02 05:00 WIB (next calendar day in Jakarta!)
    const toolsService = new AgentToolsService({
      repository: toolsRepo,
      nowDate: () => new Date('2026-12-01T22:00:00.000Z'),
    });

    // Default window -> starts 2026-12-02 (WIB), ends 2026-12-09
    const defaultSchedule = await toolsService.getProductionSchedule({});
    expect(defaultSchedule).toHaveLength(2);
    expect(toolsRepo.lastScheduleFilter?.startDate.toISOString()).toBe('2026-12-02T00:00:00.000Z');
    expect(toolsRepo.lastScheduleFilter?.endDate.toISOString()).toBe('2026-12-09T23:59:59.999Z');

    // startDate-only -> +7 days window
    await toolsService.getProductionSchedule({ startDate: '2026-12-03' });
    expect(toolsRepo.lastScheduleFilter?.startDate.toISOString()).toBe('2026-12-03T00:00:00.000Z');
    expect(toolsRepo.lastScheduleFilter?.endDate.toISOString()).toBe('2026-12-10T23:59:59.999Z');

    // endDate-only -> -7 days window
    await toolsService.getProductionSchedule({ endDate: '2026-12-08' });
    expect(toolsRepo.lastScheduleFilter?.startDate.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(toolsRepo.lastScheduleFilter?.endDate.toISOString()).toBe('2026-12-08T23:59:59.999Z');
  });
});
