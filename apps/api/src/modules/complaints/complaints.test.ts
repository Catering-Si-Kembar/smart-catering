import type { Server } from 'node:http';
import { createServer } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import type { ApiSuccess, ProblemDetails } from '@smart-catering/types';
import { createApiApp } from '../../app.js';
import type { AgentBusinessKpiDto, SecurityAuditEvent } from '../agent-tools/index.js';
import {
  AnalyticsService,
  type AnalyticsFeedbackRecord,
  type AnalyticsOrderRecord,
  type AnalyticsRepository,
} from '../analytics/index.js';
import type {
  AdminRecipientRecord,
  ComplaintEscalationResultDto,
  ComplaintOrderLookupRecord,
  ComplaintTicketDto,
  ComplaintTicketRecord,
  ComplaintsRepository,
  CreateComplaintTicketInput,
  EnqueueComplaintNotificationInput,
  ListComplaintTicketsFilter,
} from './types.js';

const INTERNAL_SECRET = 'internal-agent-secret-minimum-32-chars!!';
const AUTH_SECRET = '0123456789abcdef0123456789abcdef';

class InMemoryComplaintsRepository implements ComplaintsRepository {
  public readonly tickets: ComplaintTicketRecord[] = [];
  public readonly notifications: {
    id: string;
    idempotencyKey: string;
    channel: 'IN_APP' | 'WHATSAPP';
    recipient: string;
    title: string;
    message: string;
    status: 'PENDING' | 'SENT' | 'FAILED';
  }[] = [];
  public admins: AdminRecipientRecord[] = [
    { id: 'usr_admin_1', name: 'Owner Si Kembar', whatsappNumber: '628111111111' },
    { id: 'usr_admin_2', name: 'Admin Operasional', whatsappNumber: null },
  ];
  public orders: ComplaintOrderLookupRecord[] = [
    {
      id: 'ord_cust_1',
      orderNumber: 'ORD-202612-0001',
      customerId: 'cust_1',
      customerName: 'Ibu Sari',
    },
  ];
  public failNotifications = false;
  private seq = 0;

  public async findByIdempotencyKey(idempotencyKey: string): Promise<ComplaintTicketRecord | null> {
    return this.tickets.find((t) => t.idempotencyKey === idempotencyKey) ?? null;
  }

  public async findOrderByIdentifier(
    params: Readonly<{
      orderId?: string | undefined;
      orderNumber?: string | undefined;
      customerId?: string | undefined;
      verifiedPhoneVariants?: readonly string[] | undefined;
    }>,
  ): Promise<ComplaintOrderLookupRecord | null> {
    return (
      this.orders.find((o) => {
        if (params.orderId && o.id !== params.orderId) return false;
        if (params.orderNumber && o.orderNumber.toUpperCase() !== params.orderNumber.toUpperCase())
          return false;
        if (params.customerId && o.customerId !== params.customerId) return false;
        return true;
      }) ?? null
    );
  }

  public async createTicket(input: CreateComplaintTicketInput): Promise<ComplaintTicketRecord> {
    this.seq += 1;
    const now = new Date('2026-12-15T06:00:00.000Z');
    const matchedOrder = input.orderId
      ? this.orders.find((o) => o.id === input.orderId)
      : undefined;
    const record: ComplaintTicketRecord = {
      id: `cmp_rec_${this.seq}`,
      ticketNumber: input.ticketNumber,
      idempotencyKey: input.idempotencyKey,
      orderId: input.orderId,
      orderNumber: matchedOrder?.orderNumber ?? null,
      customerId: input.customerId,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      channel: input.channel,
      category: input.category,
      summary: input.summary,
      sentiment: input.sentiment,
      needsAttention: input.needsAttention,
      status: 'OPEN',
      notificationLogId: null,
      isSynthetic: input.isSynthetic,
      createdAt: now,
      updatedAt: now,
    };
    this.tickets.push(record);
    return record;
  }

  public async attachNotificationLogId(ticketId: string, notificationLogId: string): Promise<void> {
    const idx = this.tickets.findIndex((t) => t.id === ticketId);
    if (idx !== -1) {
      const current = this.tickets[idx];
      if (current) {
        this.tickets[idx] = { ...current, notificationLogId };
      }
    }
  }

  public async findActiveAdminRecipients(): Promise<readonly AdminRecipientRecord[]> {
    return this.admins;
  }

  public async enqueueEscalationNotification(
    input: EnqueueComplaintNotificationInput,
  ): Promise<Readonly<{ id: string; status: 'PENDING' | 'SENT' | 'FAILED' }>> {
    if (this.failNotifications) {
      throw new Error('Notification outbox database timeout');
    }
    const existing = this.notifications.find((n) => n.idempotencyKey === input.idempotencyKey);
    if (existing) {
      return { id: existing.id, status: existing.status };
    }
    const id = `notif_${this.notifications.length + 1}`;
    const status = input.channel === 'IN_APP' ? 'SENT' : 'PENDING';
    this.notifications.push({
      id,
      idempotencyKey: input.idempotencyKey,
      channel: input.channel,
      recipient: input.recipient,
      title: input.title,
      message: input.message,
      status,
    });
    return { id, status };
  }

  public async findNotificationStatusById(
    notificationLogId: string,
  ): Promise<'PENDING' | 'SENT' | 'FAILED' | null> {
    return this.notifications.find((n) => n.id === notificationLogId)?.status ?? null;
  }

  public async findEscalationNotificationStatuses(
    ticketNumber: string,
  ): Promise<
    readonly Readonly<{ id: string; channel: string; status: 'PENDING' | 'SENT' | 'FAILED' }>[]
  > {
    return this.notifications
      .filter((n) => n.idempotencyKey.startsWith(`complaint_escalation:${ticketNumber}:`))
      .map((n) => Object.freeze({ id: n.id, channel: n.channel, status: n.status }));
  }

  public async listTickets(
    filter: ListComplaintTicketsFilter,
  ): Promise<readonly ComplaintTicketRecord[]> {
    return this.tickets
      .filter((t) => {
        if (filter.ticketNumber && t.ticketNumber !== filter.ticketNumber) return false;
        if (filter.status && t.status !== filter.status) return false;
        if (filter.category && t.category !== filter.category) return false;
        if (filter.customerId || (filter.verifiedPhoneVariants?.length ?? 0) > 0) {
          const idMatch = Boolean(filter.customerId && t.customerId === filter.customerId);
          const phoneMatch = Boolean(
            t.customerPhone && filter.verifiedPhoneVariants?.includes(t.customerPhone),
          );
          if (!idMatch && !phoneMatch) return false;
        }
        return true;
      })
      .slice(0, filter.limit);
  }
}

const SAMPLE_ANALYTICS_ORDERS: readonly AnalyticsOrderRecord[] = [
  {
    id: 'ord_primary_1',
    status: 'DELIVERED',
    eventDate: new Date('2026-12-10T00:00:00.000Z'),
    totalAmount: 2_500_000,
    isSynthetic: false,
    items: [
      {
        menuId: 'menu_1',
        menuName: 'Nasi Box Ayam Lengkuas',
        portion: 100,
        subtotal: 2_500_000,
      },
    ],
    invoice: {
      totalAmount: 2_500_000,
      paidAmount: 2_500_000,
      paymentStatus: 'PAID',
      dueDate: new Date('2026-12-09T00:00:00.000Z'),
      payments: [
        {
          paymentType: 'FINAL_PAYMENT',
          amount: 2_500_000,
          paidAt: new Date('2026-12-08T00:00:00.000Z'),
        },
      ],
    },
  },
  {
    id: 'ord_synthetic_1',
    status: 'DELIVERED',
    eventDate: new Date('2026-12-11T00:00:00.000Z'),
    totalAmount: 9_999_000,
    isSynthetic: true,
    items: [
      {
        menuId: 'menu_2',
        menuName: 'Prasmanan Synthetic',
        portion: 500,
        subtotal: 9_999_000,
      },
    ],
    invoice: null,
  },
];

const SAMPLE_FEEDBACKS: readonly AnalyticsFeedbackRecord[] = [
  { sentiment: 'POSITIVE', isSynthetic: false },
  { sentiment: 'NEGATIVE', isSynthetic: false },
];

class StubAnalyticsRepository implements AnalyticsRepository {
  public async findOrdersForPeriod(): Promise<readonly AnalyticsOrderRecord[]> {
    return SAMPLE_ANALYTICS_ORDERS;
  }

  public async findFeedbacks(): Promise<readonly AnalyticsFeedbackRecord[]> {
    return SAMPLE_FEEDBACKS;
  }
}

const activeServers: Server[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop();
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

async function startTestServer(options: {
  complaintsRepo?: InMemoryComplaintsRepository;
  envOverrides?: Record<string, string>;
  auditEvents?: SecurityAuditEvent[];
}) {
  const complaintsRepo = options.complaintsRepo ?? new InMemoryComplaintsRepository();
  const analyticsService = new AnalyticsService({
    repository: new StubAnalyticsRepository(),
  });
  const app = createApiApp(
    {
      NODE_ENV: 'test',
      AUTH_TOKEN_SECRET: AUTH_SECRET,
      INTERNAL_SERVICE_SECRET: INTERNAL_SECRET,
      AI_V2_COMPLAINT_WRITES_ENABLED: 'true',
      ...(options.envOverrides ?? {}),
    },
    {
      complaintsRepository: complaintsRepo,
      analyticsService,
      agentToolsAuditLogger: (event) => options.auditEvents?.push(event),
      agentToolsNow: () => new Date('2026-12-15T06:00:00.000Z'),
    },
  );

  const server = createServer(app);
  const origin = await new Promise<string>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      activeServers.push(server);
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve(`http://127.0.0.1:${port}`);
    });
  });

  return { origin, complaintsRepo, analyticsService };
}

describe('M5 Express Agent Tools: /complaints & /kpi', () => {
  it('creates ComplaintTicket idempotently (E07) and enqueues IN_APP + WHATSAPP ADMIN outbox notifications', async () => {
    const { origin, complaintsRepo } = await startTestServer({});

    const payload = {
      idempotencyKey: 'cmp_e07_unique_key_123456',
      orderNumber: 'ORD-202612-0001',
      customerName: 'Ibu Sari',
      channel: 'WHATSAPP',
      category: 'DELIVERY',
      summary: 'Pesanan nasi box datang terlambat 1 jam dan kurang 5 box.',
      sentiment: 'NEGATIVE',
      needsAttention: true,
    };

    const headers = {
      'Content-Type': 'application/json',
      'X-Internal-Token': INTERNAL_SECRET,
      'X-Actor-Role': 'CUSTOMER',
      'X-Actor-Audience': 'EXTERNAL',
      'X-Customer-Id': 'cust_1',
    };

    const first = await fetch(`${origin}/api/v1/internal/agent-tools/complaints`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    expect(first.status).toBe(201);
    const firstBody = (await first.json()) as ApiSuccess<ComplaintEscalationResultDto>;
    expect(firstBody.data.isDuplicate).toBe(false);
    expect(firstBody.data.partialSuccess).toBe(false);
    expect(firstBody.data.ticket.ticketNumber).toMatch(/^CMP-202612-[0-9A-F]{8}$/);
    expect(firstBody.data.ticket.orderId).toBe('ord_cust_1');
    expect(firstBody.data.ticket.customerId).toBe('cust_1');
    expect(firstBody.data.notificationChannelsQueued).toEqual(['IN_APP', 'WHATSAPP']);
    expect(complaintsRepo.tickets).toHaveLength(1);
    // 2 IN_APP (both active admins) + 1 WHATSAPP (admin with whatsappNumber)
    expect(complaintsRepo.notifications).toHaveLength(3);
    expect(complaintsRepo.notifications.some((n) => n.recipient === '628111111111')).toBe(true);

    // Repeat identical idempotencyKey -> 200 OK, zero duplicate tickets, zero duplicate notifications
    const replay = await fetch(`${origin}/api/v1/internal/agent-tools/complaints`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    expect(replay.status).toBe(200);
    const replayBody = (await replay.json()) as ApiSuccess<ComplaintEscalationResultDto>;
    expect(replayBody.data.isDuplicate).toBe(true);
    expect(replayBody.data.ticket.id).toBe(firstBody.data.ticket.id);
    expect(complaintsRepo.tickets).toHaveLength(1);
    expect(complaintsRepo.notifications).toHaveLength(3);
  });

  it('persists ComplaintTicket and reports honest partialSuccess when outbox notification fails (E08)', async () => {
    const repo = new InMemoryComplaintsRepository();
    repo.failNotifications = true;
    const { origin } = await startTestServer({ complaintsRepo: repo });

    const res = await fetch(`${origin}/api/v1/internal/agent-tools/complaints`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'GUEST',
        'X-Actor-Audience': 'EXTERNAL',
      },
      body: JSON.stringify({
        idempotencyKey: 'cmp_e08_partial_failure_key',
        customerName: 'Pelanggan Umum',
        channel: 'WEB',
        category: 'FOOD_QUALITY',
        summary: 'Makanan berbau tidak sedap dan basi saat dibuka.',
        sentiment: 'NEGATIVE',
        needsAttention: false, // FOOD_QUALITY must still force needsAttention = true
      }),
    });

    expect(res.status).toBe(201);
    const body = (await res.json()) as ApiSuccess<ComplaintEscalationResultDto>;
    expect(body.data.ticket.needsAttention).toBe(true);
    expect(body.data.partialSuccess).toBe(true);
    expect(body.data.notificationStatus).toBe('failed');
    expect(body.data.notificationLogId).toBeNull();
    expect(body.data.notificationError).toContain('Notification outbox database timeout');
    expect(repo.tickets).toHaveLength(1);
  });

  it('gates complaint writes with HTTP 503 when AI_V2_COMPLAINT_WRITES_ENABLED=false while preserving reads', async () => {
    const repo = new InMemoryComplaintsRepository();
    await repo.createTicket({
      ticketNumber: 'CMP-202612-AAAA',
      idempotencyKey: 'cmp_existing_before_flag',
      orderId: null,
      customerId: 'cust_1',
      customerName: 'Ibu Sari',
      customerPhone: null,
      channel: 'WEB',
      category: 'GENERAL',
      summary: 'Tiket yang sudah ada sebelum rollback flag.',
      sentiment: 'NEGATIVE',
      needsAttention: false,
      isSynthetic: false,
    });

    const { origin } = await startTestServer({
      complaintsRepo: repo,
      envOverrides: { AI_V2_COMPLAINT_WRITES_ENABLED: 'false' },
    });

    const writeRes = await fetch(`${origin}/api/v1/internal/agent-tools/complaints`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'ADMIN',
        'X-Actor-Audience': 'INTERNAL',
      },
      body: JSON.stringify({
        idempotencyKey: 'cmp_blocked_by_rollback',
        customerName: 'Admin',
        summary: 'Percobaan tulis saat flag nonaktif.',
      }),
    });
    expect(writeRes.status).toBe(503);
    const problem = (await writeRes.json()) as ProblemDetails;
    expect(problem.detail).toContain('AI_V2_COMPLAINT_WRITES_ENABLED=false');
    expect(repo.tickets).toHaveLength(1);

    // Existing ticket remains readable via GET
    const readRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/complaints?ticketNumber=CMP-202612-AAAA`,
      {
        headers: {
          'X-Internal-Token': INTERNAL_SECRET,
          'X-Actor-Role': 'CUSTOMER',
          'X-Actor-Audience': 'EXTERNAL',
          'X-Customer-Id': 'cust_1',
        },
      },
    );
    expect(readRes.status).toBe(200);
    const readBody = (await readRes.json()) as ApiSuccess<ComplaintTicketDto[]>;
    expect(readBody.data).toHaveLength(1);
    expect(readBody.data[0]?.ticketNumber).toBe('CMP-202612-AAAA');
  });

  it('enforces ownership on GET /complaints and rejects unverified EXTERNAL order attachment', async () => {
    const repo = new InMemoryComplaintsRepository();
    await repo.createTicket({
      ticketNumber: 'CMP-202612-C001',
      idempotencyKey: 'cmp_cust_1_ticket',
      orderId: null,
      customerId: 'cust_1',
      customerName: 'Ibu Sari',
      customerPhone: '081234567890',
      channel: 'WHATSAPP',
      category: 'DELIVERY',
      summary: 'Tiket milik cust_1.',
      sentiment: 'NEGATIVE',
      needsAttention: true,
      isSynthetic: false,
    });
    await repo.createTicket({
      ticketNumber: 'CMP-202612-C002',
      idempotencyKey: 'cmp_cust_2_ticket',
      orderId: null,
      customerId: 'cust_2',
      customerName: 'Bapak Budi',
      customerPhone: '089999999999',
      channel: 'WHATSAPP',
      category: 'GENERAL',
      summary: 'Tiket milik cust_2.',
      sentiment: 'NEGATIVE',
      needsAttention: false,
      isSynthetic: false,
    });

    const { origin } = await startTestServer({ complaintsRepo: repo });

    // Verified cust_1 only sees cust_1 ticket
    const cust1Res = await fetch(`${origin}/api/v1/internal/agent-tools/complaints`, {
      headers: {
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'CUSTOMER',
        'X-Actor-Audience': 'EXTERNAL',
        'X-Customer-Id': 'cust_1',
      },
    });
    expect(cust1Res.status).toBe(200);
    const cust1Body = (await cust1Res.json()) as ApiSuccess<ComplaintTicketDto[]>;
    expect(cust1Body.data.map((t) => t.ticketNumber)).toEqual(['CMP-202612-C001']);

    // Unverified GUEST cannot list complaints -> 403
    const guestListRes = await fetch(`${origin}/api/v1/internal/agent-tools/complaints`, {
      headers: {
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'GUEST',
        'X-Actor-Audience': 'EXTERNAL',
      },
    });
    expect(guestListRes.status).toBe(403);

    // Unverified GUEST cannot attach an orderNumber to complaint -> 403
    const guestOrderAttachRes = await fetch(`${origin}/api/v1/internal/agent-tools/complaints`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'GUEST',
        'X-Actor-Audience': 'EXTERNAL',
      },
      body: JSON.stringify({
        idempotencyKey: 'cmp_guest_attach_order_forbidden',
        orderNumber: 'ORD-202612-0001',
        customerName: 'Guest',
        summary: 'Mencoba mengaitkan order orang lain.',
      }),
    });
    expect(guestOrderAttachRes.status).toBe(403);
  });

  it('returns deterministic AnalyticsService KPI for ADMIN (E11) and blocks STAFF/EXTERNAL with 403 + audit (E12)', async () => {
    const auditEvents: SecurityAuditEvent[] = [];
    const { origin, analyticsService } = await startTestServer({ auditEvents });

    const expectedOverview = await analyticsService.getOverview({ includeSynthetic: false });

    const adminRes = await fetch(`${origin}/api/v1/internal/agent-tools/kpi`, {
      headers: {
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'ADMIN',
        'X-Actor-Audience': 'INTERNAL',
        'X-Actor-Id': 'usr_admin',
      },
    });
    expect(adminRes.status).toBe(200);
    const adminBody = (await adminRes.json()) as ApiSuccess<AgentBusinessKpiDto>;
    // Exact numeric parity with AnalyticsService (/analitik & PDF), excluding synthetic data by default
    expect(adminBody.data.overview.kpis.totalOrders).toBe(expectedOverview.kpis.totalOrders);
    expect(adminBody.data.overview.kpis.revenue.orderBased).toBe(2_500_000);
    expect(adminBody.data.overview.dataNotice.includesSyntheticData).toBe(false);
    expect(adminBody.data.insightRequest.metrics.total_revenue).toBe(2_500_000);
    expect(adminBody.data.insightRequest.metrics.total_orders).toBe(1);

    // STAFF -> 403 + security audit event
    const staffRes = await fetch(`${origin}/api/v1/internal/agent-tools/kpi`, {
      headers: {
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'STAFF',
        'X-Actor-Audience': 'INTERNAL',
        'X-Actor-Id': 'usr_staff',
      },
    });
    expect(staffRes.status).toBe(403);

    // EXTERNAL CUSTOMER -> 403 + security audit event
    const customerRes = await fetch(`${origin}/api/v1/internal/agent-tools/kpi`, {
      headers: {
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'CUSTOMER',
        'X-Actor-Audience': 'EXTERNAL',
        'X-Customer-Id': 'cust_1',
      },
    });
    expect(customerRes.status).toBe(403);

    expect(auditEvents.filter((e) => e.tool === 'kpi')).toHaveLength(2);
    expect(auditEvents.some((e) => e.tool === 'kpi' && e.actorRole === 'STAFF')).toBe(true);
    expect(auditEvents.some((e) => e.tool === 'kpi' && e.actorRole === 'CUSTOMER')).toBe(true);
  });

  it('retries with a new 8-char ticketNumber on P2002 collision and resolves concurrent idempotencyKey races as isDuplicate=true (PR #132 review)', async () => {
    const repo = new InMemoryComplaintsRepository();
    let collisionRemaining = 1;
    const originalCreate = repo.createTicket.bind(repo);
    const seenTicketNumbers: string[] = [];

    repo.createTicket = async (input) => {
      seenTicketNumbers.push(input.ticketNumber);
      if (collisionRemaining > 0) {
        collisionRemaining -= 1;
        const err = Object.assign(new Error('Unique constraint failed on ticketNumber'), {
          code: 'P2002',
        });
        throw err;
      }
      return originalCreate(input);
    };

    const { origin } = await startTestServer({ complaintsRepo: repo });

    // 1. TicketNumber collision on attempt 1 -> retries with a fresh 8-char suffix and succeeds 201
    const res = await fetch(`${origin}/api/v1/internal/agent-tools/complaints`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'GUEST',
        'X-Actor-Audience': 'EXTERNAL',
      },
      body: JSON.stringify({
        idempotencyKey: 'cmp_ticket_collision_retry_key',
        customerName: 'Pelanggan',
        summary: 'Simulasi bentrok ticketNumber pada percobaan pertama.',
      }),
    });
    expect(res.status).toBe(201);
    expect(seenTicketNumbers).toHaveLength(2);
    expect(seenTicketNumbers[0]).not.toBe(seenTicketNumbers[1]);
    const createdBody = (await res.json()) as ApiSuccess<ComplaintEscalationResultDto>;
    expect(createdBody.data.ticket.ticketNumber).toBe(seenTicketNumbers[1]);
    expect(createdBody.data.ticket.ticketNumber).toMatch(/^CMP-202612-[0-9A-F]{8}$/);

    // 2. Concurrent idempotencyKey race (findByIdempotencyKey misses first, createTicket hits P2002)
    let missOnce = true;
    const originalFind = repo.findByIdempotencyKey.bind(repo);
    repo.findByIdempotencyKey = async (key) => {
      if (missOnce && key === 'cmp_ticket_collision_retry_key') {
        missOnce = false;
        return null;
      }
      return originalFind(key);
    };
    repo.createTicket = async () => {
      throw Object.assign(new Error('Unique constraint failed on idempotencyKey'), {
        code: 'P2002',
      });
    };

    const racedRes = await fetch(`${origin}/api/v1/internal/agent-tools/complaints`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'GUEST',
        'X-Actor-Audience': 'EXTERNAL',
      },
      body: JSON.stringify({
        idempotencyKey: 'cmp_ticket_collision_retry_key',
        customerName: 'Pelanggan',
        summary: 'Request paralel dengan idempotencyKey yang sama.',
      }),
    });
    expect(racedRes.status).toBe(200);
    const racedBody = (await racedRes.json()) as ApiSuccess<ComplaintEscalationResultDto>;
    expect(racedBody.data.isDuplicate).toBe(true);
    expect(racedBody.data.ticket.id).toBe(createdBody.data.ticket.id);
  });

  it('P0-6 & P0-7: rejects cross-customer orderNumber with 403, strips GUEST customerPhone, and surfaces failed WHATSAPP escalation on replay', async () => {
    const repo = new InMemoryComplaintsRepository();
    const { origin } = await startTestServer({ complaintsRepo: repo });

    // 1. Cross-customer orderNumber -> 403 Forbidden (never silently create ticket with orderId=null)
    const crossOrderRes = await fetch(`${origin}/api/v1/internal/agent-tools/complaints`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'CUSTOMER',
        'X-Actor-Audience': 'EXTERNAL',
        'X-Customer-Id': 'cust_2',
        'X-Verified-Phone': '628999999999',
      },
      body: JSON.stringify({
        idempotencyKey: 'cmp_p0_6_cross_order_reject',
        orderNumber: 'ORD-202612-0001',
        customerName: 'Bapak Budi',
        summary: 'Mencoba mengaitkan order milik Ibu Sari.',
      }),
    });
    expect(crossOrderRes.status).toBe(403);
    expect(repo.tickets).toHaveLength(0);

    // 2. Unverified GUEST supplying victim phone -> customerPhone stored as null (never pollutes victim list)
    const guestRes = await fetch(`${origin}/api/v1/internal/agent-tools/complaints`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'GUEST',
        'X-Actor-Audience': 'EXTERNAL',
      },
      body: JSON.stringify({
        idempotencyKey: 'cmp_p0_6_guest_phone_strip',
        customerName: 'Guest',
        customerPhone: '081234567890',
        summary: 'Keluhan umum tanpa verifikasi nomor.',
      }),
    });
    expect(guestRes.status).toBe(201);
    expect(repo.tickets[0]?.customerPhone).toBeNull();

    // 3. Replay detects failed WHATSAPP outbox even when IN_APP succeeded (P0-7 honest partialSuccess)
    const waNotif = repo.notifications.find((n) => n.channel === 'WHATSAPP');
    expect(waNotif).toBeDefined();
    if (waNotif) {
      waNotif.status = 'FAILED';
    }
    const replayRes = await fetch(`${origin}/api/v1/internal/agent-tools/complaints`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'GUEST',
        'X-Actor-Audience': 'EXTERNAL',
      },
      body: JSON.stringify({
        idempotencyKey: 'cmp_p0_6_guest_phone_strip',
        customerName: 'Guest',
        summary: 'Keluhan umum tanpa verifikasi nomor.',
      }),
    });
    expect(replayRes.status).toBe(200);
    const replayBody = (await replayRes.json()) as ApiSuccess<ComplaintEscalationResultDto>;
    expect(replayBody.data.isDuplicate).toBe(true);
    expect(replayBody.data.partialSuccess).toBe(true);
    expect(replayBody.data.notificationStatus).toBe('failed');
  });

  it('P1-2: defaults AI_V2_COMPLAINT_WRITES_ENABLED to fail-closed (503) when unset', async () => {
    const { origin } = await startTestServer({
      envOverrides: { AI_V2_COMPLAINT_WRITES_ENABLED: '' },
    });
    const res = await fetch(`${origin}/api/v1/internal/agent-tools/complaints`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Role': 'GUEST',
        'X-Actor-Audience': 'EXTERNAL',
      },
      body: JSON.stringify({
        idempotencyKey: 'cmp_p1_2_fail_closed',
        customerName: 'Guest',
        summary: 'Harus ditolak saat flag belum diaktifkan secara eksplisit.',
      }),
    });
    expect(res.status).toBe(503);
  });
});
