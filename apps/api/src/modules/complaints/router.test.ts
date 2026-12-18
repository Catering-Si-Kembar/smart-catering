import type { Server } from 'node:http';
import { createServer } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import type { ApiSuccess, ProblemDetails } from '@smart-catering/types';
import { createApiApp } from '../../app.js';
import {
  AuthService,
  AuthTokenManager,
  type AuthRepository,
  type UserRecord,
} from '../auth/index.js';
import type {
  AdminComplaintCountsDto,
  AdminComplaintTicketDto,
  AdminComplaintsListFilter,
  AdminComplaintsListRecordResult,
  AdminRecipientRecord,
  ComplaintTicketRecord,
  ComplaintsRepository,
  EnqueueEscalationNotificationResult,
  UpdateComplaintTicketData,
} from './types.js';

const TEST_AUTH_SECRET = 'test-complaints-auth-secret-minimum-32-chars!!';
const activeServers: Server[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop();
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

class InMemoryAuthRepository implements AuthRepository {
  private readonly users = new Map<string, UserRecord>();

  public constructor(initial: readonly UserRecord[]) {
    for (const user of initial) {
      this.users.set(user.id, user);
    }
  }

  public async findByUsername(username: string): Promise<UserRecord | null> {
    for (const user of this.users.values()) {
      if (user.username === username) return user;
    }
    return null;
  }

  public async findById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  public async createUser(): Promise<UserRecord> {
    throw new Error('Not used');
  }

  public async listUsers() {
    return { items: [...this.users.values()], total: this.users.size };
  }
}

class InMemoryAdminComplaintsRepository implements ComplaintsRepository {
  public readonly tickets: ComplaintTicketRecord[];

  public constructor(initial: ComplaintTicketRecord[] = []) {
    this.tickets = [...initial];
  }

  public async findByIdempotencyKey(idempotencyKey: string): Promise<ComplaintTicketRecord | null> {
    return this.tickets.find((t) => t.idempotencyKey === idempotencyKey) ?? null;
  }

  public async findOrderByIdentifier(): Promise<null> {
    return null;
  }

  public async createTicket(): Promise<ComplaintTicketRecord> {
    throw new Error('Not used');
  }

  public async attachNotificationLogId(): Promise<void> {}

  public async findNotificationStatusById(): Promise<null> {
    return null;
  }

  public async findActiveAdminRecipients(): Promise<readonly AdminRecipientRecord[]> {
    return [];
  }

  public async enqueueEscalationNotification(): Promise<EnqueueEscalationNotificationResult> {
    return { id: 'n1', status: 'SENT' };
  }

  public async listTickets(): Promise<readonly ComplaintTicketRecord[]> {
    return this.tickets;
  }

  public async listAdminTickets(
    filter: AdminComplaintsListFilter,
  ): Promise<AdminComplaintsListRecordResult> {
    const base = this.tickets.filter((t) => filter.includeSynthetic || !t.isSynthetic);
    const counts: AdminComplaintCountsDto = {
      all: base.length,
      open: base.filter((t) => t.status === 'OPEN').length,
      inReview: base.filter((t) => t.status === 'IN_REVIEW').length,
      resolved: base.filter((t) => t.status === 'RESOLVED').length,
      closed: base.filter((t) => t.status === 'CLOSED').length,
      priority: base.filter(
        (t) => t.needsAttention && (t.status === 'OPEN' || t.status === 'IN_REVIEW'),
      ).length,
    };

    const filtered = base.filter((t) => {
      if (filter.status && t.status !== filter.status) return false;
      if (filter.category && t.category !== filter.category) return false;
      if (filter.needsAttention !== undefined && t.needsAttention !== filter.needsAttention) {
        return false;
      }
      if (filter.search) {
        const needle = filter.search.toLowerCase();
        const hay = [t.ticketNumber, t.customerName, t.summary, t.orderNumber ?? '']
          .join(' ')
          .toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });

    const start = (filter.page - 1) * filter.limit;
    return {
      items: filtered.slice(start, start + filter.limit),
      total: filtered.length,
      counts,
    };
  }

  public async updateTicket(
    id: string,
    data: UpdateComplaintTicketData,
  ): Promise<ComplaintTicketRecord | null> {
    const index = this.tickets.findIndex((t) => t.id === id);
    if (index === -1) return null;
    const current = this.tickets[index]!;
    const updated: ComplaintTicketRecord = {
      ...current,
      status: data.status ?? current.status,
      needsAttention: data.needsAttention ?? current.needsAttention,
      updatedAt: new Date('2026-12-18T02:10:00.000Z'),
    };
    this.tickets[index] = updated;
    return updated;
  }
}

async function createTestHarness() {
  const adminUser: UserRecord = {
    id: 'usr_admin',
    username: 'admin_test',
    name: 'Admin Si Kembar',
    role: 'ADMIN',
    passwordHash: 'unused',
    whatsappNumber: '628123456789',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
  const staffUser: UserRecord = {
    ...adminUser,
    id: 'usr_staff',
    username: 'staf_test',
    name: 'Staf Dapur',
    role: 'STAFF',
  };

  const tokenManager = new AuthTokenManager({
    envOverride: { AUTH_TOKEN_SECRET: TEST_AUTH_SECRET },
  });
  const authService = new AuthService({
    repository: new InMemoryAuthRepository([adminUser, staffUser]),
    tokenManager,
  });

  const repo = new InMemoryAdminComplaintsRepository([
    {
      id: 'cmp_1',
      ticketNumber: 'CMP-202612-AAAA',
      idempotencyKey: 'idem_1',
      orderId: 'ord_1',
      orderNumber: 'ORD-20261215-001',
      customerId: 'cust_1',
      customerName: 'Ibu Rina',
      customerPhone: '+6281234567890',
      channel: 'WHATSAPP',
      category: 'DELIVERY',
      summary: 'Pesanan terlambat 20 menit di lokasi acara Gondokusuman.',
      sentiment: 'NEGATIVE',
      needsAttention: true,
      status: 'OPEN',
      notificationLogId: 'notif_1',
      isSynthetic: false,
      createdAt: new Date('2026-12-17T03:00:00.000Z'),
      updatedAt: new Date('2026-12-17T03:00:00.000Z'),
    },
    {
      id: 'cmp_2',
      ticketNumber: 'CMP-202612-BBBB',
      idempotencyKey: 'idem_2',
      orderId: null,
      orderNumber: null,
      customerId: null,
      customerName: 'Pak Budi',
      customerPhone: null,
      channel: 'WEB',
      category: 'GENERAL',
      summary: 'Mohon konfirmasi penggantian kotak sendok untuk acara besok.',
      sentiment: 'POSITIVE',
      needsAttention: false,
      status: 'RESOLVED',
      notificationLogId: 'notif_2',
      isSynthetic: true,
      createdAt: new Date('2026-12-16T03:00:00.000Z'),
      updatedAt: new Date('2026-12-16T05:00:00.000Z'),
    },
  ]);

  const app = createApiApp(
    {
      AUTH_TOKEN_SECRET: TEST_AUTH_SECRET,
      NODE_ENV: 'test',
    },
    {
      authService,
      complaintsRepository: repo,
    },
  );

  const server = createServer(app);
  activeServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    origin: `http://127.0.0.1:${port}`,
    adminToken: tokenManager.sign({
      sub: adminUser.id,
      username: adminUser.username,
      role: adminUser.role,
    }).token,
    staffToken: tokenManager.sign({
      sub: staffUser.id,
      username: staffUser.username,
      role: staffUser.role,
    }).token,
    repo,
  };
}

describe('ADMIN /api/v1/complaints router', () => {
  it('enforces ADMIN-only RBAC on list and update endpoints', async () => {
    const { origin, staffToken } = await createTestHarness();

    const unauth = await fetch(`${origin}/api/v1/complaints`);
    expect(unauth.status).toBe(401);

    const staffList = await fetch(`${origin}/api/v1/complaints`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(staffList.status).toBe(403);

    const staffPatch = await fetch(`${origin}/api/v1/complaints/cmp_1`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${staffToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'IN_REVIEW' }),
    });
    expect(staffPatch.status).toBe(403);
  });

  it('lists complaints with status counts, filters, and customerPhone for ADMIN', async () => {
    const { origin, adminToken } = await createTestHarness();

    const res = await fetch(`${origin}/api/v1/complaints?status=OPEN`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ApiSuccess<{
      items: AdminComplaintTicketDto[];
      counts: AdminComplaintCountsDto;
    }>;

    expect(body.data.items).toHaveLength(1);
    expect(body.data.items[0]?.ticketNumber).toBe('CMP-202612-AAAA');
    expect(body.data.items[0]?.customerPhone).toBe('+6281234567890');
    expect(body.data.counts).toEqual({
      all: 2,
      open: 1,
      inReview: 0,
      resolved: 1,
      closed: 0,
      priority: 1,
    });
  });

  it('updates ticket status and priority, and rejects unknown IDs or invalid payloads', async () => {
    const { origin, adminToken } = await createTestHarness();

    const okRes = await fetch(`${origin}/api/v1/complaints/cmp_1`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'RESOLVED', needsAttention: false }),
    });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as ApiSuccess<AdminComplaintTicketDto>;
    expect(okBody.data.status).toBe('RESOLVED');
    expect(okBody.data.needsAttention).toBe(false);

    const notFound = await fetch(`${origin}/api/v1/complaints/cmp_missing`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'CLOSED' }),
    });
    expect(notFound.status).toBe(404);

    const emptyPatch = await fetch(`${origin}/api/v1/complaints/cmp_1`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    expect(emptyPatch.status).toBe(422);
    const problem = (await emptyPatch.json()) as ProblemDetails;
    expect(problem.status).toBe(422);

    const headRes = await fetch(
      `${origin}/api/v1/complaints?includeSynthetic=false&needsAttention=true&search=Rina`,
      {
        method: 'HEAD',
        headers: { Authorization: `Bearer ${adminToken}` },
      },
    );
    expect(headRes.status).toBe(200);

    const badMethodList = await fetch(`${origin}/api/v1/complaints`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(badMethodList.status).toBe(405);

    const badMethodPatch = await fetch(`${origin}/api/v1/complaints/cmp_1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(badMethodPatch.status).toBe(405);
  });
});
