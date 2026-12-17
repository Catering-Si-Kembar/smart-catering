import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ApiSuccess,
  ProblemDetails,
  ProcessDueRemindersSummary,
  ReminderLogDto,
} from '@smart-catering/types';
import { createApiApp } from '../../app.js';
import type {
  EmailNotifier,
  EmailSendInput,
  EmailSendResult,
} from '../../integrations/email/types.js';
import type {
  WahaOutboundMessageInput,
  WahaOutboundPort,
  WahaOutboundSendResult,
  WahaSessionSnapshot,
} from '../../integrations/waha/types.js';
import {
  AuthService,
  AuthTokenManager,
  type AuthRepository,
  type UserRecord,
} from '../auth/index.js';
import { PrismaRemindersRepository } from './repository.js';
import {
  RemindersService,
  aggregateShoppingIngredients,
  formatRupiah,
  getIsoWeekKey,
} from './service.js';
import type {
  CreateNotificationLogInput,
  ListRemindersFilter,
  ReminderLogRecord,
  ReminderOrderWithRecipesRecord,
  ReminderPage,
  ReminderPageQuery,
  ReminderStaffUserRecord,
  RemindersLogger,
  RemindersRepository,
  ReminderUnpaidInvoiceRecord,
  ReminderUpcomingOrderRecord,
  RetryableFailedLogsFilter,
  UpdateNotificationDeliveryInput,
  WeeklyFinanceMetricsRecord,
} from './types.js';

const TEST_AUTH_SECRET = 'test-reminders-auth-secret-minimum-32-chars!!';
const TEST_INTERNAL_SECRET = 'test-reminders-internal-secret-32-chars!!';

let activeServer: Server | undefined;

afterEach(async () => {
  if (activeServer) {
    await new Promise<void>((resolveClose) => activeServer!.close(() => resolveClose()));
    activeServer = undefined;
  }
  vi.restoreAllMocks();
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
    throw new Error('Not used in reminders test');
  }

  public async listUsers() {
    return { items: [...this.users.values()], total: this.users.size };
  }
}

class InMemoryRemindersRepository implements RemindersRepository {
  public readonly logs = new Map<string, ReminderLogRecord>();
  public staffUsers: ReminderStaffUserRecord[] = [];
  public upcomingOrders: ReminderUpcomingOrderRecord[] = [];
  public unpaidInvoices: ReminderUnpaidInvoiceRecord[] = [];
  public recipeOrders: ReminderOrderWithRecipesRecord[] = [];
  public weeklyMetrics: WeeklyFinanceMetricsRecord = {
    activeOrderCount: 0,
    totalOrderValue: 0,
    paymentCount: 0,
    totalCollected: 0,
    unpaidInvoiceCount: 0,
    totalOutstanding: 0,
  };
  private seq = 1;

  public seedLog(record: ReminderLogRecord): void {
    this.logs.set(record.id, record);
  }

  public async listNotificationLogs(
    filter: ListRemindersFilter,
    page: ReminderPageQuery,
  ): Promise<ReminderPage<ReminderLogRecord>> {
    const filtered = [...this.logs.values()]
      .filter((log) => {
        if (filter.types && filter.types.length > 0 && !filter.types.includes(log.type)) {
          return false;
        }
        if (filter.channel && log.channel !== filter.channel) {
          return false;
        }
        if (filter.status && log.status !== filter.status) {
          return false;
        }
        if (filter.recipient && log.recipient !== filter.recipient) {
          return false;
        }
        if (filter.unreadOnly && log.readAt !== null) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));

    return {
      items: filtered.slice(page.offset, page.offset + page.limit),
      total: filtered.length,
    };
  }

  public async findNotificationLogById(id: string): Promise<ReminderLogRecord | null> {
    return this.logs.get(id) ?? null;
  }

  public async findNotificationLogByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<ReminderLogRecord | null> {
    for (const log of this.logs.values()) {
      if (log.idempotencyKey === idempotencyKey) {
        return log;
      }
    }
    return null;
  }

  public async createNotificationLog(
    input: CreateNotificationLogInput,
  ): Promise<ReminderLogRecord | null> {
    const existing = await this.findNotificationLogByIdempotencyKey(input.idempotencyKey);
    if (existing) {
      return null;
    }
    const now = new Date('2026-12-08T01:00:00.000Z');
    const record: ReminderLogRecord = {
      id: `notif_${String(this.seq++).padStart(4, '0')}`,
      idempotencyKey: input.idempotencyKey,
      type: input.type,
      channel: input.channel,
      recipient: input.recipient,
      title: input.title,
      message: input.message,
      status: input.status,
      retryCount: input.retryCount,
      lastError: input.lastError,
      sentAt: input.sentAt,
      readAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.logs.set(record.id, record);
    return record;
  }

  public async updateNotificationLogDelivery(
    id: string,
    update: UpdateNotificationDeliveryInput,
  ): Promise<ReminderLogRecord> {
    const existing = this.logs.get(id);
    if (!existing) {
      throw new Error(`Log ${id} not found`);
    }
    const updated: ReminderLogRecord = {
      ...existing,
      status: update.status,
      retryCount: update.retryCount,
      lastError: update.lastError,
      sentAt: update.sentAt,
      updatedAt: new Date('2026-12-08T01:05:00.000Z'),
    };
    this.logs.set(id, updated);
    return updated;
  }

  public async markNotificationLogAsRead(id: string, readAt: Date): Promise<ReminderLogRecord> {
    const existing = this.logs.get(id);
    if (!existing) {
      throw new Error(`Log ${id} not found`);
    }
    const updated: ReminderLogRecord = {
      ...existing,
      readAt,
      updatedAt: readAt,
    };
    this.logs.set(id, updated);
    return updated;
  }

  public async findRetryableFailedLogs(
    filter: RetryableFailedLogsFilter,
  ): Promise<readonly ReminderLogRecord[]> {
    return [...this.logs.values()].filter((log) => {
      if (log.status !== 'FAILED' || log.retryCount >= filter.maxRetries) {
        return false;
      }
      if (filter.types && filter.types.length > 0 && !filter.types.includes(log.type as never)) {
        return false;
      }
      if (filter.channels && filter.channels.length > 0 && !filter.channels.includes(log.channel)) {
        return false;
      }
      return true;
    });
  }

  public async findPendingOutboxLogs(
    filter: Readonly<{
      types: readonly NotificationTypeValue[];
      channels?: readonly NotificationChannelValue[] | undefined;
    }>,
  ): Promise<readonly ReminderLogRecord[]> {
    return [...this.logs.values()].filter((log) => {
      if (log.status !== 'PENDING') {
        return false;
      }
      if (!filter.types.includes(log.type)) {
        return false;
      }
      if (filter.channels && filter.channels.length > 0 && !filter.channels.includes(log.channel)) {
        return false;
      }
      return true;
    });
  }

  public async claimPendingOutboxLog(
    log: ReminderLogRecord,
    staleBefore?: Date,
  ): Promise<ReminderLogRecord | null> {
    const current = this.logs.get(log.id);
    if (
      !current ||
      current.status !== 'PENDING' ||
      current.updatedAt.getTime() !== log.updatedAt.getTime()
    ) {
      return null;
    }
    const isFreshlyQueued = current.updatedAt.getTime() === current.createdAt.getTime();
    if (!isFreshlyQueued && staleBefore !== undefined && current.updatedAt >= staleBefore) {
      return null;
    }
    const claimedAt = new Date(current.updatedAt.getTime() + 1_000);
    const updated: ReminderLogRecord = { ...current, updatedAt: claimedAt };
    this.logs.set(log.id, updated);
    return updated;
  }

  public claimAttempts = 0;

  public async claimNotificationLogForDelivery(
    log: ReminderLogRecord,
    staleBefore: Date,
  ): Promise<ReminderLogRecord | null> {
    this.claimAttempts += 1;
    // Yield so concurrent runs interleave like real database round-trips.
    await Promise.resolve();
    const current = this.logs.get(log.id);
    if (
      !current ||
      current.status === 'SENT' ||
      current.status !== log.status ||
      current.updatedAt.getTime() !== log.updatedAt.getTime() ||
      (current.status === 'PENDING' && current.updatedAt >= staleBefore)
    ) {
      return null;
    }
    const claimed: ReminderLogRecord = {
      ...current,
      status: 'PENDING',
      updatedAt: new Date(current.updatedAt.getTime() + 1),
    };
    this.logs.set(log.id, claimed);
    return claimed;
  }

  public async findActiveStaffUsers(): Promise<readonly ReminderStaffUserRecord[]> {
    return this.staffUsers.filter((u) => u.isActive);
  }

  public async findUpcomingHMinus1Orders(): Promise<readonly ReminderUpcomingOrderRecord[]> {
    return this.upcomingOrders;
  }

  public async findDueUnpaidInvoices(): Promise<readonly ReminderUnpaidInvoiceRecord[]> {
    return this.unpaidInvoices;
  }

  public async findOrdersWithRecipesForShoppingList(): Promise<
    readonly ReminderOrderWithRecipesRecord[]
  > {
    return this.recipeOrders;
  }

  public async getWeeklyFinanceMetrics(): Promise<WeeklyFinanceMetricsRecord> {
    return this.weeklyMetrics;
  }
}

class StubWahaClient implements WahaOutboundPort {
  public shouldFail = false;
  public failureCode = 'WAHA_HTTP_503';
  public readonly sentMessages: WahaOutboundMessageInput[] = [];

  public async sendTextMessage(input: WahaOutboundMessageInput): Promise<WahaOutboundSendResult> {
    this.sentMessages.push(input);
    if (this.shouldFail) {
      return {
        status: 'FAILED_FALLBACK',
        normalizedPhone: input.to,
        attempts: 2,
        fallbackChannel: 'IN_APP_EMAIL',
        errorCode: this.failureCode,
      };
    }
    return {
      status: 'SENT',
      normalizedPhone: input.to,
      attempts: 1,
      messageId: `wa_${this.sentMessages.length}`,
    };
  }

  public async getSessionStatus(): Promise<WahaSessionSnapshot> {
    return {
      connected: !this.shouldFail,
      state: this.shouldFail ? 'STOPPED' : 'WORKING',
      session: 'default',
    };
  }
}

class StubEmailNotifier implements EmailNotifier {
  public configured = false;
  public shouldFail = false;
  public adminRecipients: string[] = ['owner@catering.test'];
  public staffRecipients: string[] = ['ops@catering.test'];
  public readonly sentEmails: EmailSendInput[] = [];

  public isConfigured(): boolean {
    return this.configured;
  }

  public getAdminRecipients(): readonly string[] {
    return this.adminRecipients;
  }

  public getStaffRecipients(): readonly string[] {
    return this.staffRecipients;
  }

  public async send(input: EmailSendInput): Promise<EmailSendResult> {
    this.sentEmails.push(input);
    if (!this.configured) {
      return { status: 'UNCONFIGURED', reason: 'Not configured' };
    }
    if (this.shouldFail) {
      return {
        status: 'FAILED',
        errorCode: 'EMAIL_SMTP_ERROR',
        errorMessage: 'Mock SMTP down',
      };
    }
    return { status: 'SENT', provider: 'custom', messageId: `mail_${this.sentEmails.length}` };
  }
}

const ADMIN_USER: UserRecord = {
  id: 'usr_admin_1',
  username: 'admin',
  passwordHash: 'unused',
  name: 'Ibu Admin',
  role: 'ADMIN',
  whatsappNumber: '081234567890',
  isActive: true,
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-01T00:00:00.000Z'),
};

const STAFF_USER: UserRecord = {
  id: 'usr_staff_1',
  username: 'staf1',
  passwordHash: 'unused',
  name: 'Mbak Dapur',
  role: 'STAFF',
  whatsappNumber: '081298765432',
  isActive: true,
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-01T00:00:00.000Z'),
};

const INACTIVE_STAFF_USER: ReminderStaffUserRecord = {
  id: 'usr_staff_inactive',
  name: 'Ex Staf',
  role: 'STAFF',
  whatsappNumber: '081200009999',
  isActive: false,
};

function createTestLogger(): RemindersLogger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

function populateDefaultScenario(repo: InMemoryRemindersRepository): void {
  repo.staffUsers = [
    {
      id: ADMIN_USER.id,
      name: ADMIN_USER.name,
      role: 'ADMIN',
      whatsappNumber: ADMIN_USER.whatsappNumber,
      isActive: true,
    },
    {
      id: STAFF_USER.id,
      name: STAFF_USER.name,
      role: 'STAFF',
      whatsappNumber: STAFF_USER.whatsappNumber,
      isActive: true,
    },
    INACTIVE_STAFF_USER,
  ];

  repo.upcomingOrders = [
    {
      id: 'ord_h1_100',
      orderNumber: 'ORD-2026-0100',
      customerName: 'PT Maju Bersama',
      eventDate: new Date('2026-12-09T00:00:00.000Z'),
      eventTime: '10:00',
      deliveryAddress: 'Jl. Merdeka No. 10',
      status: 'CONFIRMED',
      items: [{ menuName: 'Nasi Box Ayam Bakar', portion: 100 }],
    },
  ];

  repo.unpaidInvoices = [
    {
      id: 'inv_dp_01',
      invoiceNumber: 'INV-2026-0100',
      orderId: 'ord_h1_100',
      totalAmount: 3_500_000,
      minDpAmount: 2_100_000,
      paidAmount: 1_500_000,
      paymentStatus: 'PARTIALLY_PAID',
      dueDate: new Date('2026-12-09T00:00:00.000Z'),
      order: {
        orderNumber: 'ORD-2026-0100',
        customerName: 'PT Maju Bersama',
        eventDate: new Date('2026-12-09T00:00:00.000Z'),
        status: 'CONFIRMED',
      },
    },
  ];

  repo.recipeOrders = [
    {
      id: 'ord_h1_100',
      orderNumber: 'ORD-2026-0100',
      eventDate: new Date('2026-12-09T00:00:00.000Z'),
      items: [
        {
          menuId: 'menu_1',
          menuName: 'Nasi Box Ayam Bakar',
          portion: 100,
          menu: {
            recipeItems: [
              {
                quantityPerPortion: 150,
                ingredient: {
                  id: 'ing_beras',
                  name: 'Beras',
                  baseUnit: 'gram',
                  shoppingUnit: 'kg',
                  conversionFactor: 1000,
                },
              },
              {
                quantityPerPortion: 1,
                ingredient: {
                  id: 'ing_kotak',
                  name: 'Kotak Nasi',
                  baseUnit: 'pcs',
                  shoppingUnit: null,
                  conversionFactor: null,
                },
              },
            ],
          },
        },
      ],
    },
  ];

  repo.weeklyMetrics = {
    activeOrderCount: 5,
    totalOrderValue: 12_500_000,
    paymentCount: 4,
    totalCollected: 9_000_000,
    unpaidInvoiceCount: 2,
    totalOutstanding: 3_500_000,
  };
}

async function startRemindersTestApp(options?: {
  envOverride?: Record<string, string | undefined>;
  repo?: InMemoryRemindersRepository;
  wahaClient?: StubWahaClient;
  emailNotifier?: StubEmailNotifier;
  now?: () => Date;
}) {
  const repo = options?.repo ?? new InMemoryRemindersRepository();
  const wahaClient = options?.wahaClient ?? new StubWahaClient();
  const emailNotifier = options?.emailNotifier ?? new StubEmailNotifier();
  const logger = createTestLogger();
  const now = options?.now ?? (() => new Date('2026-12-08T01:00:00.000Z'));

  const envOverride = options?.envOverride ?? {
    INTERNAL_SERVICE_SECRET: TEST_INTERNAL_SECRET,
    AUTH_TOKEN_SECRET: TEST_AUTH_SECRET,
  };

  const tokenManager = new AuthTokenManager({ envOverride });
  const authService = new AuthService({
    repository: new InMemoryAuthRepository([ADMIN_USER, STAFF_USER]),
    tokenManager,
  });

  const adminToken = tokenManager.sign({
    sub: ADMIN_USER.id,
    username: ADMIN_USER.username,
    role: ADMIN_USER.role,
  }).token;
  const staffToken = tokenManager.sign({
    sub: STAFF_USER.id,
    username: STAFF_USER.username,
    role: STAFF_USER.role,
  }).token;

  const app = createApiApp(envOverride, {
    authService,
    remindersRepository: repo,
    remindersWahaClient: wahaClient,
    remindersEmailNotifier: emailNotifier,
    remindersLogger: logger,
    remindersNow: now,
  });

  const origin = await new Promise<string>((resolveListen) => {
    activeServer = app.listen(0, '127.0.0.1', () => {
      const addr = activeServer!.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolveListen(`http://127.0.0.1:${port}`);
    });
  });

  return { origin, repo, wahaClient, emailNotifier, adminToken, staffToken, logger };
}

describe('Reminders pure utilities', () => {
  it('formats rupiah, ISO week key, and aggregates shopping list ingredients accurately', () => {
    expect(formatRupiah(3_500_000)).toBe('3.500.000');
    expect(getIsoWeekKey('2026-12-08')).toBe('2026-W50');

    const aggregated = aggregateShoppingIngredients([
      {
        id: 'o1',
        orderNumber: 'ORD-1',
        eventDate: new Date('2026-12-09T00:00:00.000Z'),
        items: [
          {
            menuId: 'm1',
            menuName: 'Nasi Box',
            portion: 60,
            menu: {
              recipeItems: [
                {
                  quantityPerPortion: 150,
                  ingredient: {
                    id: 'ing_beras',
                    name: 'Beras',
                    baseUnit: 'gram',
                    shoppingUnit: 'kg',
                    conversionFactor: 1000,
                  },
                },
              ],
            },
          },
        ],
      },
      {
        id: 'o2',
        orderNumber: 'ORD-2',
        eventDate: new Date('2026-12-09T00:00:00.000Z'),
        items: [
          {
            menuId: 'm2',
            menuName: 'Prasmanan',
            portion: 40,
            menu: {
              recipeItems: [
                {
                  quantityPerPortion: 150,
                  ingredient: {
                    id: 'ing_beras',
                    name: 'Beras',
                    baseUnit: 'gram',
                    shoppingUnit: 'kg',
                    conversionFactor: 1000,
                  },
                },
              ],
            },
          },
        ],
      },
    ]);

    expect(aggregated).toHaveLength(1);
    expect(aggregated[0]?.totalBaseQuantity).toBe(15_000);
    expect(aggregated[0]?.shoppingQuantity).toBe(15);
    expect(aggregated[0]?.formattedLine).toBe('Beras: 15 kg (15000 gram)');
  });
});

describe('POST /api/v1/reminders/process-due — Auth, 4 Types, Idempotency & Retry', () => {
  it('enforces X-Internal-Token or ADMIN Bearer auth and rejects STAFF or missing auth', async () => {
    const { origin, staffToken, adminToken } = await startRemindersTestApp();

    const noAuth = await fetch(`${origin}/api/v1/reminders/process-due`, { method: 'POST' });
    expect(noAuth.status).toBe(401);

    const wrongInternal = await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: { 'X-Internal-Token': 'wrong-token' },
    });
    expect(wrongInternal.status).toBe(401);

    const staffRes = await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(staffRes.status).toBe(403);

    const wrongMethod = await fetch(`${origin}/api/v1/reminders/process-due`, { method: 'GET' });
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('allow')).toBe('POST');

    const adminRes = await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ dryRun: true }),
    });
    expect(adminRes.status).toBe(200);
  });

  it('processes all 4 reminder types once and guarantees ZERO duplicates on second consecutive run', async () => {
    const repo = new InMemoryRemindersRepository();
    populateDefaultScenario(repo);
    const { origin, wahaClient } = await startRemindersTestApp({ repo });

    // First run via X-Internal-Token (worker/cron) with unconfigured EmailNotifier (graceful fallback)
    const firstRes = await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: {
        'X-Internal-Token': TEST_INTERNAL_SECRET,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ referenceDate: '2026-12-08' }),
    });
    expect(firstRes.status).toBe(200);
    const firstBody = (await firstRes.json()) as ApiSuccess<ProcessDueRemindersSummary>;

    // Expected deliveries without email configured:
    // H_MINUS_1: 2 IN_APP (admin + staff) + 2 WHATSAPP = 4
    // DP_REMINDER: 1 IN_APP (admin only) + 1 WHATSAPP (admin only) = 2
    // SHOPPING_LIST: 2 IN_APP (admin + staff) + 2 WHATSAPP = 4
    // WEEKLY_FINANCE_SUMMARY: 1 IN_APP (admin only) + 1 WHATSAPP (admin only) = 2
    // Total = 12 SENT, 0 FAILED, emailConfigured = false (4 skippedUnconfigured)
    expect(firstBody.data.emailConfigured).toBe(false);
    expect(firstBody.data.scanned).toEqual({
      hMinus1Orders: 1,
      unpaidInvoices: 1,
      shoppingListOrders: 1,
      weeklyFinanceSummaries: 1,
      retryableFailedLogs: 0,
    });
    expect(firstBody.data.counts.sent).toBe(12);
    expect(firstBody.data.counts.failed).toBe(0);
    expect(firstBody.data.counts.skippedAlreadySent).toBe(0);
    expect(firstBody.data.byChannel.EMAIL.skippedUnconfigured).toBe(4);

    // Verify WhatsApp only sent to active registered staff numbers (NEVER inactive staff)
    const waRecipients = new Set(wahaClient.sentMessages.map((m) => m.to));
    expect(waRecipients).toEqual(new Set(['6281234567890', '6281298765432']));
    expect(waRecipients.has('6281200009999')).toBe(false);

    // Verify SHOPPING_LIST message contains aggregated recipe calculation
    const shoppingLog = [...repo.logs.values()].find(
      (log) => log.type === 'SHOPPING_LIST' && log.channel === 'IN_APP',
    );
    expect(shoppingLog?.message).toContain('Beras: 15 kg (15000 gram)');
    expect(shoppingLog?.message).toContain('Kotak Nasi: 100 pcs');

    // Verify DP_REMINDER & WEEKLY_FINANCE_SUMMARY were ONLY sent to ADMIN
    const financialLogs = [...repo.logs.values()].filter(
      (log) => log.type === 'DP_REMINDER' || log.type === 'WEEKLY_FINANCE_SUMMARY',
    );
    for (const log of financialLogs) {
      expect(log.recipient).not.toBe(STAFF_USER.id);
      expect(log.recipient).not.toBe('6281298765432');
    }

    // Second consecutive run on identical schedule -> ZERO duplicates!
    const sentCountBeforeSecondRun = wahaClient.sentMessages.length;
    const secondRes = await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: {
        'X-Internal-Token': TEST_INTERNAL_SECRET,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ referenceDate: '2026-12-08' }),
    });
    expect(secondRes.status).toBe(200);
    const secondBody = (await secondRes.json()) as ApiSuccess<ProcessDueRemindersSummary>;

    expect(secondBody.data.counts.sent).toBe(0);
    expect(secondBody.data.counts.retriedSent).toBe(0);
    expect(secondBody.data.counts.failed).toBe(0);
    expect(secondBody.data.counts.skippedAlreadySent).toBe(12);
    expect(wahaClient.sentMessages.length).toBe(sentCountBeforeSecondRun);
  });

  it('isolates WAHA & Email channel failures in NotificationLog and retries ONLY failed entries without duplicating SENT items', async () => {
    const repo = new InMemoryRemindersRepository();
    populateDefaultScenario(repo);
    const wahaClient = new StubWahaClient();
    wahaClient.shouldFail = true;
    wahaClient.failureCode = 'WAHA_HTTP_503';

    const emailNotifier = new StubEmailNotifier();
    emailNotifier.configured = true;
    emailNotifier.shouldFail = true;

    const { origin, adminToken } = await startRemindersTestApp({
      repo,
      wahaClient,
      emailNotifier,
    });

    // Run 1: IN_APP succeeds, WAHA & EMAIL fail
    const run1Res = await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: {
        'X-Internal-Token': TEST_INTERNAL_SECRET,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        referenceDate: '2026-12-08',
        types: ['H_MINUS_1', 'DP_REMINDER'],
      }),
    });
    expect(run1Res.status).toBe(200);
    const run1 = (await run1Res.json()) as ApiSuccess<ProcessDueRemindersSummary>;

    // H_MINUS_1: 2 IN_APP (SENT), 2 WHATSAPP (FAILED), 1 EMAIL (FAILED)
    // DP_REMINDER: 1 IN_APP (SENT), 1 WHATSAPP (FAILED), 1 EMAIL (FAILED)
    expect(run1.data.byChannel.IN_APP.sent).toBe(3);
    expect(run1.data.byChannel.IN_APP.failed).toBe(0);
    expect(run1.data.byChannel.WHATSAPP.failed).toBe(3);
    expect(run1.data.byChannel.EMAIL.failed).toBe(2);

    const failedLogsAfterRun1 = [...repo.logs.values()].filter((l) => l.status === 'FAILED');
    expect(failedLogsAfterRun1).toHaveLength(5);
    expect(failedLogsAfterRun1.every((l) => l.retryCount === 1 && l.lastError !== null)).toBe(true);

    // Recover WAHA & Email, then trigger manual ADMIN retry (retryFailedOnly: true)
    wahaClient.shouldFail = false;
    emailNotifier.shouldFail = false;
    const wahaCallsBeforeRetry = wahaClient.sentMessages.length;
    const emailCallsBeforeRetry = emailNotifier.sentEmails.length;

    const run2Res = await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ retryFailedOnly: true }),
    });
    expect(run2Res.status).toBe(200);
    const run2 = (await run2Res.json()) as ApiSuccess<ProcessDueRemindersSummary>;

    expect(run2.data.retryFailedOnly).toBe(true);
    expect(run2.data.scanned.retryableFailedLogs).toBe(5);
    expect(run2.data.counts.retriedSent).toBe(5);
    expect(run2.data.counts.sent).toBe(0);
    expect(run2.data.counts.failed).toBe(0);
    expect(wahaClient.sentMessages.length - wahaCallsBeforeRetry).toBe(3);
    expect(emailNotifier.sentEmails.length - emailCallsBeforeRetry).toBe(2);

    // Every log is now SENT and no IN_APP duplicates were created
    const allLogs = [...repo.logs.values()];
    expect(allLogs).toHaveLength(8);
    expect(allLogs.every((l) => l.status === 'SENT' && l.lastError === null)).toBe(true);
  });

  it('rejects invalid process-due payload with 422 ProblemDetails', async () => {
    const { origin } = await startRemindersTestApp();
    const res = await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: {
        'X-Internal-Token': TEST_INTERNAL_SECRET,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ referenceDate: '2026-02-31' }),
    });
    expect(res.status).toBe(422);
    const problem = (await res.json()) as ProblemDetails;
    expect(problem.status).toBe(422);
  });
});

describe('GET /api/v1/reminders & PATCH /api/v1/reminders/:id/read — RBAC & Read Tracking', () => {
  it('enforces RBAC filtering for STAFF vs ADMIN and supports pagination + filters', async () => {
    const repo = new InMemoryRemindersRepository();
    populateDefaultScenario(repo);
    const { origin, adminToken, staffToken } = await startRemindersTestApp({ repo });

    // Generate reminders first
    const triggerRes = await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: { 'X-Internal-Token': TEST_INTERNAL_SECRET },
    });
    expect(triggerRes.status).toBe(200);

    // Unauthenticated -> 401
    const unauth = await fetch(`${origin}/api/v1/reminders`);
    expect(unauth.status).toBe(401);

    // ADMIN sees all 12 logs (including WEEKLY_FINANCE_SUMMARY, DP_REMINDER, WHATSAPP)
    const adminListRes = await fetch(`${origin}/api/v1/reminders?page=1&limit=50`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(adminListRes.status).toBe(200);
    const adminList = (await adminListRes.json()) as ApiSuccess<ReminderLogDto[]>;
    expect(adminList.data).toHaveLength(12);
    expect(adminList.meta.pagination).toEqual({ page: 1, limit: 50, total: 12, totalPages: 1 });
    expect(adminList.data.some((item) => item.type === 'WEEKLY_FINANCE_SUMMARY')).toBe(true);
    expect(adminList.data.some((item) => item.type === 'DP_REMINDER')).toBe(true);

    // ADMIN can filter by type & channel
    const adminWeeklyRes = await fetch(
      `${origin}/api/v1/reminders?type=WEEKLY_FINANCE_SUMMARY&channel=IN_APP&unreadOnly=true`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    expect(adminWeeklyRes.status).toBe(200);
    const adminWeekly = (await adminWeeklyRes.json()) as ApiSuccess<ReminderLogDto[]>;
    expect(adminWeekly.data).toHaveLength(1);
    expect(adminWeekly.data[0]?.isRead).toBe(false);
    expect(adminWeekly.data[0]?.readAt).toBeNull();

    // STAFF gets ONLY their own non-financial IN_APP reminders (H_MINUS_1 + SHOPPING_LIST = 2)
    const staffListRes = await fetch(`${origin}/api/v1/reminders`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(staffListRes.status).toBe(200);
    const staffList = (await staffListRes.json()) as ApiSuccess<ReminderLogDto[]>;
    expect(staffList.data).toHaveLength(2);
    expect(staffList.data.every((item) => item.recipient === STAFF_USER.id)).toBe(true);
    expect(staffList.data.every((item) => item.channel === 'IN_APP')).toBe(true);
    expect(
      staffList.data.every(
        (item) => item.type !== 'WEEKLY_FINANCE_SUMMARY' && item.type !== 'DP_REMINDER',
      ),
    ).toBe(true);

    // STAFF explicitly requesting financial reminder or WHATSAPP channel -> 403 Forbidden
    const staffWeeklyDenied = await fetch(
      `${origin}/api/v1/reminders?type=WEEKLY_FINANCE_SUMMARY`,
      { headers: { Authorization: `Bearer ${staffToken}` } },
    );
    expect(staffWeeklyDenied.status).toBe(403);

    const staffDpDenied = await fetch(`${origin}/api/v1/reminders?type=DP_REMINDER`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(staffDpDenied.status).toBe(403);

    const staffChannelDenied = await fetch(`${origin}/api/v1/reminders?channel=WHATSAPP`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(staffChannelDenied.status).toBe(403);

    // HEAD supported; unsupported method returns 405
    const headRes = await fetch(`${origin}/api/v1/reminders`, {
      method: 'HEAD',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(headRes.status).toBe(200);

    const deleteRes = await fetch(`${origin}/api/v1/reminders`, { method: 'DELETE' });
    expect(deleteRes.status).toBe(405);
    expect(deleteRes.headers.get('allow')).toBe('GET, HEAD');
  });

  it('marks reminder as read idempotently and enforces RBAC + 404/422/405 on PATCH /:id/read', async () => {
    const repo = new InMemoryRemindersRepository();
    populateDefaultScenario(repo);
    let currentTime = new Date('2026-12-08T02:00:00.000Z');
    const { origin, adminToken, staffToken } = await startRemindersTestApp({
      repo,
      now: () => currentTime,
    });

    await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: { 'X-Internal-Token': TEST_INTERNAL_SECRET },
    });

    const staffOwnReminder = [...repo.logs.values()].find(
      (l) => l.channel === 'IN_APP' && l.recipient === STAFF_USER.id && l.type === 'H_MINUS_1',
    )!;
    const adminWeeklyReminder = [...repo.logs.values()].find(
      (l) => l.channel === 'IN_APP' && l.type === 'WEEKLY_FINANCE_SUMMARY',
    )!;

    // STAFF marks own operational reminder as read
    const read1Res = await fetch(`${origin}/api/v1/reminders/${staffOwnReminder.id}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(read1Res.status).toBe(200);
    const read1 = (await read1Res.json()) as ApiSuccess<ReminderLogDto>;
    expect(read1.data.isRead).toBe(true);
    expect(read1.data.readAt).toBe('2026-12-08T02:00:00.000Z');

    // Second call is idempotent and keeps original readAt timestamp
    currentTime = new Date('2026-12-08T03:00:00.000Z');
    const read2Res = await fetch(`${origin}/api/v1/reminders/${staffOwnReminder.id}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(read2Res.status).toBe(200);
    const read2 = (await read2Res.json()) as ApiSuccess<ReminderLogDto>;
    expect(read2.data.readAt).toBe('2026-12-08T02:00:00.000Z');

    // STAFF cannot mark ADMIN financial reminder as read -> 403
    const staffForbidden = await fetch(
      `${origin}/api/v1/reminders/${adminWeeklyReminder.id}/read`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${staffToken}` },
      },
    );
    expect(staffForbidden.status).toBe(403);

    // ADMIN marks financial reminder as read -> 200
    const adminRead = await fetch(`${origin}/api/v1/reminders/${adminWeeklyReminder.id}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(adminRead.status).toBe(200);

    // Missing ID -> 404
    const notFound = await fetch(`${origin}/api/v1/reminders/nonexistent_id_123/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(notFound.status).toBe(404);

    // Invalid ID format -> 422
    const invalidId = await fetch(`${origin}/api/v1/reminders/bad$id!/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(invalidId.status).toBe(422);

    // Unsupported method -> 405
    const wrongMethod = await fetch(`${origin}/api/v1/reminders/${staffOwnReminder.id}/read`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('allow')).toBe('PATCH');
  });
});

describe('RemindersService edge cases', () => {
  it('skips failed logs that reached maxRetries and blocks non-whitelisted WhatsApp retries', async () => {
    const repo = new InMemoryRemindersRepository();
    populateDefaultScenario(repo);

    // Seed a FAILED log with max retries already reached
    repo.seedLog({
      id: 'notif_maxed',
      idempotencyKey: 'H_MINUS_1:ord_h1_100:2026-12-09:WHATSAPP:6281234567890',
      type: 'H_MINUS_1',
      channel: 'WHATSAPP',
      recipient: '6281234567890',
      title: 'Old',
      message: 'Old',
      status: 'FAILED',
      retryCount: 3,
      lastError: 'WAHA_TIMEOUT',
      sentAt: null,
      readAt: null,
      createdAt: new Date('2026-12-07T00:00:00.000Z'),
      updatedAt: new Date('2026-12-07T00:00:00.000Z'),
    });

    // Seed a FAILED WhatsApp log for a user who is no longer active/whitelisted
    repo.seedLog({
      id: 'notif_unwhitelisted',
      idempotencyKey: 'H_MINUS_1:ord_old:2026-12-08:WHATSAPP:6281200009999',
      type: 'H_MINUS_1',
      channel: 'WHATSAPP',
      recipient: '6281200009999',
      title: 'Old',
      message: 'Old',
      status: 'FAILED',
      retryCount: 1,
      lastError: 'WAHA_TIMEOUT',
      sentAt: null,
      readAt: null,
      createdAt: new Date('2026-12-07T00:00:00.000Z'),
      updatedAt: new Date('2026-12-07T00:00:00.000Z'),
    });

    const wahaClient = new StubWahaClient();
    const service = new RemindersService({
      repository: repo,
      wahaClient,
      emailNotifier: new StubEmailNotifier(),
      logger: createTestLogger(),
      now: () => new Date('2026-12-08T01:00:00.000Z'),
      maxRetries: 3,
    });

    const summary = await service.processDueReminders(
      { referenceDate: '2026-12-08', types: ['H_MINUS_1'], channels: ['WHATSAPP'] },
      { actor: { source: 'INTERNAL_WORKER' }, requestId: 'req-edge-1' },
    );

    expect(summary.byChannel.WHATSAPP.skippedMaxRetries).toBe(1);
    expect(summary.byChannel.WHATSAPP.failed).toBe(1);
    expect(repo.logs.get('notif_unwhitelisted')?.lastError).toBe(
      'WHATSAPP_RECIPIENT_NOT_WHITELISTED',
    );
    expect(wahaClient.sentMessages.some((m) => m.to === '6281200009999')).toBe(false);
  });
});

describe('RemindersService concurrent delivery claims', () => {
  const NOW = new Date('2026-12-08T01:00:00.000Z');
  const KEY = 'H_MINUS_1:ord_h1_100:2026-12-09:WHATSAPP:6281234567890';

  function seedWhatsappLog(
    repo: InMemoryRemindersRepository,
    status: 'PENDING' | 'FAILED',
    updatedAt: Date,
  ): void {
    repo.seedLog({
      id: 'notif_existing',
      idempotencyKey: KEY,
      type: 'H_MINUS_1',
      channel: 'WHATSAPP',
      recipient: '6281234567890',
      title: 'H-1',
      message: 'H-1',
      status,
      retryCount: status === 'FAILED' ? 1 : 0,
      lastError: status === 'FAILED' ? 'WAHA_HTTP_503' : null,
      sentAt: null,
      readAt: null,
      createdAt: updatedAt,
      updatedAt,
    });
  }

  function createService(repo: InMemoryRemindersRepository, wahaClient: StubWahaClient) {
    return new RemindersService({
      repository: repo,
      wahaClient,
      emailNotifier: new StubEmailNotifier(),
      logger: createTestLogger(),
      now: () => NOW,
      maxRetries: 5,
    });
  }

  const onlyH1Whatsapp = {
    referenceDate: '2026-12-08',
    types: ['H_MINUS_1'],
    channels: ['WHATSAPP'],
  } as const;
  const actor = { actor: { source: 'INTERNAL_WORKER' }, requestId: 'req-claim' } as const;

  it('does not re-deliver a PENDING log that another run is still delivering', async () => {
    const repo = new InMemoryRemindersRepository();
    populateDefaultScenario(repo);
    seedWhatsappLog(repo, 'PENDING', new Date(NOW.getTime() - 30_000));
    const wahaClient = new StubWahaClient();

    const summary = await createService(repo, wahaClient).processDueReminders(
      onlyH1Whatsapp,
      actor,
    );

    expect(wahaClient.sentMessages.filter((m) => m.idempotencyKey === KEY)).toHaveLength(0);
    expect(summary.byChannel.WHATSAPP.retriedSent).toBe(0);
    expect(repo.logs.get('notif_existing')?.status).toBe('PENDING');
  });

  it('takes over a stale PENDING log left behind by a crashed run', async () => {
    const repo = new InMemoryRemindersRepository();
    populateDefaultScenario(repo);
    seedWhatsappLog(repo, 'PENDING', new Date(NOW.getTime() - 15 * 60_000));
    const wahaClient = new StubWahaClient();

    const summary = await createService(repo, wahaClient).processDueReminders(
      onlyH1Whatsapp,
      actor,
    );

    expect(wahaClient.sentMessages.filter((m) => m.idempotencyKey === KEY)).toHaveLength(1);
    expect(summary.byChannel.WHATSAPP.retriedSent).toBe(1);
    expect(repo.logs.get('notif_existing')?.status).toBe('SENT');
  });

  it('delivers a FAILED log exactly once when two runs retry it at the same time', async () => {
    const repo = new InMemoryRemindersRepository();
    populateDefaultScenario(repo);
    seedWhatsappLog(repo, 'FAILED', new Date(NOW.getTime() - 60 * 60_000));
    const wahaClient = new StubWahaClient();
    const service = createService(repo, wahaClient);

    const [first, second] = await Promise.all([
      service.processDueReminders(onlyH1Whatsapp, actor),
      service.processDueReminders(onlyH1Whatsapp, actor),
    ]);

    expect(wahaClient.sentMessages.filter((m) => m.idempotencyKey === KEY)).toHaveLength(1);
    expect(first.byChannel.WHATSAPP.retriedSent + second.byChannel.WHATSAPP.retriedSent).toBe(1);
    expect(repo.logs.get('notif_existing')?.status).toBe('SENT');
    expect(repo.claimAttempts).toBeGreaterThanOrEqual(2);
  });

  it('delivers a FAILED backlog log exactly once when two retry-only runs overlap', async () => {
    const repo = new InMemoryRemindersRepository();
    populateDefaultScenario(repo);
    seedWhatsappLog(repo, 'FAILED', new Date(NOW.getTime() - 60 * 60_000));
    const wahaClient = new StubWahaClient();
    const service = createService(repo, wahaClient);
    const retryOnly = { ...onlyH1Whatsapp, retryFailedOnly: true } as const;

    await Promise.all([
      service.processDueReminders(retryOnly, actor),
      service.processDueReminders(retryOnly, actor),
    ]);

    expect(wahaClient.sentMessages.filter((m) => m.idempotencyKey === KEY)).toHaveLength(1);
    expect(repo.logs.get('notif_existing')?.status).toBe('SENT');
  });
});

describe('PrismaRemindersRepository query mapping', () => {
  it('executes Prisma queries including Order + Menu + RecipeItem shopping list and handles P2002 race', async () => {
    const mockDb = {
      notificationLog: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi
          .fn()
          .mockRejectedValueOnce({ code: 'P2002' })
          .mockResolvedValueOnce({ id: 'n1' }),
        update: vi.fn().mockResolvedValue({ id: 'n1' }),
        updateMany: vi.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }),
      },
      user: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      order: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'ord_1',
            orderNumber: 'ORD-1',
            eventDate: new Date('2026-12-09T00:00:00.000Z'),
            items: [
              {
                menuId: 'm1',
                menuName: 'Nasi Box',
                portion: 50,
                menu: {
                  recipeItems: [
                    {
                      quantityPerPortion: '150.50',
                      ingredient: {
                        id: 'ing_1',
                        name: 'Beras',
                        baseUnit: 'gram',
                        shoppingUnit: 'kg',
                        conversionFactor: 1000,
                      },
                    },
                  ],
                },
              },
            ],
          },
        ]),
        aggregate: vi
          .fn()
          .mockResolvedValue({ _count: { _all: 2 }, _sum: { totalAmount: 500000 } }),
      },
      invoice: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([
            {
              id: 'inv_1',
              invoiceNumber: 'INV-1',
              orderId: 'ord_1',
              totalAmount: 500000,
              minDpAmount: 300000,
              paidAmount: 100000,
              paymentStatus: 'PARTIALLY_PAID',
              dueDate: null,
              order: {
                orderNumber: 'ORD-1',
                customerName: 'Budi',
                eventDate: new Date('2026-12-09T00:00:00.000Z'),
                status: 'CONFIRMED',
              },
            },
          ])
          .mockResolvedValueOnce([{ totalAmount: 500000, paidAmount: 100000 }]),
      },
      payment: {
        aggregate: vi.fn().mockResolvedValue({ _count: { _all: 1 }, _sum: { amount: 100000 } }),
      },
    };

    const dbModule = await import('@smart-catering/db');
    vi.spyOn(dbModule, 'getDb').mockReturnValue(mockDb as never);

    const repo = new PrismaRemindersRepository();

    await repo.listNotificationLogs(
      {
        types: ['H_MINUS_1'],
        channel: 'IN_APP',
        status: 'SENT',
        recipient: 'u1',
        unreadOnly: true,
      },
      { offset: 0, limit: 10 },
    );
    await repo.findNotificationLogById('n1');
    await repo.findNotificationLogByIdempotencyKey('k1');

    // P2002 race returns null cleanly
    const raceResult = await repo.createNotificationLog({
      idempotencyKey: 'dup',
      type: 'H_MINUS_1',
      channel: 'IN_APP',
      recipient: 'u1',
      title: 'T',
      message: 'M',
      status: 'PENDING',
      retryCount: 0,
      lastError: null,
      sentAt: null,
    });
    expect(raceResult).toBeNull();

    await repo.updateNotificationLogDelivery('n1', {
      status: 'SENT',
      retryCount: 0,
      lastError: null,
      sentAt: new Date(),
    });
    await repo.markNotificationLogAsRead('n1', new Date());
    await repo.findRetryableFailedLogs({
      maxRetries: 5,
      types: ['H_MINUS_1'],
      channels: ['WHATSAPP'],
    });

    const failedLog = {
      id: 'n1',
      idempotencyKey: 'k1',
      type: 'H_MINUS_1',
      channel: 'WHATSAPP',
      recipient: '6281234567890',
      title: 'T',
      message: 'M',
      status: 'FAILED',
      retryCount: 1,
      lastError: 'WAHA_HTTP_503',
      sentAt: null,
      readAt: null,
      createdAt: new Date('2026-12-08T00:00:00.000Z'),
      updatedAt: new Date('2026-12-08T00:00:00.000Z'),
    } as const;
    const staleBefore = new Date('2026-12-08T00:50:00.000Z');
    const claimed = await repo.claimNotificationLogForDelivery(failedLog, staleBefore);
    expect(claimed?.status).toBe('PENDING');
    expect(mockDb.notificationLog.updateMany).toHaveBeenCalledWith({
      where: { id: 'n1', status: 'FAILED', updatedAt: failedLog.updatedAt },
      data: { status: 'PENDING', updatedAt: expect.any(Date) },
    });
    // Lost the compare-and-set race
    expect(await repo.claimNotificationLogForDelivery(failedLog, staleBefore)).toBeNull();
    // Fresh PENDING and SENT logs are never claimed (no query issued)
    expect(
      await repo.claimNotificationLogForDelivery(
        { ...failedLog, status: 'PENDING', updatedAt: new Date('2026-12-08T00:55:00.000Z') },
        staleBefore,
      ),
    ).toBeNull();
    expect(
      await repo.claimNotificationLogForDelivery({ ...failedLog, status: 'SENT' }, staleBefore),
    ).toBeNull();
    expect(mockDb.notificationLog.updateMany).toHaveBeenCalledTimes(2);

    await repo.findActiveStaffUsers();
    await repo.findUpcomingHMinus1Orders(new Date(), new Date());

    const dueInvoices = await repo.findDueUnpaidInvoices(new Date(), new Date());
    expect(dueInvoices).toHaveLength(1);

    const shoppingOrders = await repo.findOrdersWithRecipesForShoppingList(new Date(), new Date());
    expect(shoppingOrders[0]?.items[0]?.menu.recipeItems[0]?.quantityPerPortion).toBe(150.5);

    const metrics = await repo.getWeeklyFinanceMetrics(new Date(), new Date());
    expect(metrics).toEqual({
      activeOrderCount: 2,
      totalOrderValue: 500000,
      paymentCount: 1,
      totalCollected: 100000,
      unpaidInvoiceCount: 1,
      totalOutstanding: 400000,
    });
  });

  it('PR #132 M5-4: processDueReminders delivers freshly queued PENDING COMPLAINT_ESCALATION WhatsApp alerts', async () => {
    const repo = new InMemoryRemindersRepository();
    populateDefaultScenario(repo);
    await repo.createNotificationLog({
      idempotencyKey: 'complaint_escalation:cmp_001:whatsapp:usr_admin',
      type: 'COMPLAINT_ESCALATION',
      channel: 'WHATSAPP',
      recipient: ADMIN_USER.whatsappNumber!,
      title: 'Eskalasi Keluhan Pelanggan: CMP-202612-0001',
      message: 'Keluhan kualitas makanan perlu tindak lanjut segera.',
      status: 'PENDING',
      retryCount: 0,
      lastError: null,
      sentAt: null,
    });

    const sentPayloads: Array<{ to: string; text: string }> = [];
    const wahaClient: WahaOutboundPort = {
      sendTextMessage: vi.fn(async (input) => {
        sentPayloads.push({ to: input.to, text: input.text });
        return {
          status: 'SENT' as const,
          normalizedPhone: input.to,
          attempts: 1,
          messageId: 'wa_cmp_1',
        };
      }),
      getSessionStatus: vi.fn(async () => ({
        connected: true,
        state: 'WORKING' as const,
        session: 'default',
      })),
    };

    const { origin } = await startRemindersTestApp({ repo, wahaClient });
    const res = await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: { 'X-Internal-Token': TEST_INTERNAL_SECRET },
    });
    expect(res.status).toBe(200);

    const escalationLog = await repo.findNotificationLogByIdempotencyKey(
      'complaint_escalation:cmp_001:whatsapp:usr_admin',
    );
    expect(escalationLog?.status).toBe('SENT');
    expect(sentPayloads.some((p) => p.text.includes('Keluhan kualitas makanan'))).toBe(true);
  });

  it('P0-7: skips actively claimed PENDING outbox log within lease window to prevent duplicate WhatsApp alerts', async () => {
    const repo = new InMemoryRemindersRepository();
    populateDefaultScenario(repo);
    const created = await repo.createNotificationLog({
      idempotencyKey: 'complaint_escalation:cmp_lease:whatsapp:usr_admin',
      type: 'COMPLAINT_ESCALATION',
      channel: 'WHATSAPP',
      recipient: ADMIN_USER.whatsappNumber!,
      title: 'Eskalasi Keluhan Pelanggan: CMP-202612-0002',
      message: 'Keluhan pengiriman terlambat.',
      status: 'PENDING',
      retryCount: 0,
      lastError: null,
      sentAt: null,
    });
    expect(created).not.toBeNull();
    // Simulate Run A already claiming the outbox row (updatedAt > createdAt, within 5m lease)
    const claimedByRunA = await repo.claimPendingOutboxLog(
      created!,
      new Date(created!.createdAt.getTime() - 300_000),
    );
    expect(claimedByRunA).not.toBeNull();

    // Run B sees the claimed row and must NOT claim or send it before staleBefore expires
    const claimedByRunB = await repo.claimPendingOutboxLog(
      claimedByRunA!,
      new Date(claimedByRunA!.updatedAt.getTime() - 10_000),
    );
    expect(claimedByRunB).toBeNull();
  });
});
