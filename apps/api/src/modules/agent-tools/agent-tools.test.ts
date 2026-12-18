import type { Server } from 'node:http';
import { createServer } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '@smart-catering/db';
import type { ApiSuccess, ProblemDetails, SendChatMessageData } from '@smart-catering/types';
import { createApiApp } from '../../app.js';
import { createAiServiceClient } from '../../integrations/ai-service/client.js';
import {
  AuthService,
  AuthTokenManager,
  type AuthRepository,
  type UserRecord,
} from '../auth/index.js';
import {
  expandMenuSearchTerms,
  extractPackageLetter,
  parseMenuPriceHint,
} from './repository.js';
import {
  PrismaAgentToolsRepository,
  buildIndonesianPhoneVariants,
  type AgentIngredientCalculationDto,
  type AgentInvoiceDto,
  type AgentMenuCatalogItemDto,
  type AgentOrderDto,
  type AgentOrderEstimateDto,
  type AgentScheduleItemDto,
  type AgentToolsRepository,
  type InvoiceToolRecord,
  type MenuCatalogToolRecord,
  type MenuRecipeToolRecord,
  type OrderToolRecord,
  type QueryIngredientsFilter,
  type QueryInvoicesFilter,
  type QueryMenuCatalogFilter,
  type QueryOrdersFilter,
  type QueryScheduleFilter,
  type SecurityAuditEvent,
} from './index.js';

const mockPrismaAgent = {
  order: { findMany: vi.fn() },
  invoice: { findMany: vi.fn() },
  menu: { findMany: vi.fn(), findFirst: vi.fn() },
};

vi.mock('@smart-catering/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@smart-catering/db')>();
  return {
    ...actual,
    getDb: () => mockPrismaAgent,
  };
});

const INTERNAL_SECRET = 'internal-agent-secret-minimum-32-chars!!';
const AUTH_SECRET = '0123456789abcdef0123456789abcdef';

const SEED_ORDERS: readonly OrderToolRecord[] = [
  {
    id: 'ord_past',
    orderNumber: 'ORD-202611-0099',
    customerName: 'Acara Kemarin',
    eventDate: new Date('2026-12-09T09:00:00.000Z'),
    eventTime: '09:00',
    deliveryAddress: 'Jl. Braga No. 1, Bandung',
    notes: null,
    status: 'DELIVERED',
    totalAmount: 1_000_000,
    isSynthetic: true,
    items: [
      {
        menuName: 'Nasi Box Ayam Bakar',
        unitPrice: 25_000,
        portion: 40,
        subtotal: 1_000_000,
        notes: null,
      },
    ],
  },
  {
    id: 'ord_1',
    orderNumber: 'ORD-202612-0001',
    customerName: 'PT Maju Bersama',
    eventDate: new Date('2026-12-10T00:00:00.000Z'),
    eventTime: '09:30',
    deliveryAddress: 'Jl. Merdeka No. 10, Bandung',
    notes: 'Sambal dipisah',
    status: 'CONFIRMED',
    totalAmount: 2_500_000,
    isSynthetic: true,
    items: [
      {
        menuName: 'Nasi Box Ayam Goreng Lengkuas',
        unitPrice: 25_000,
        portion: 100,
        subtotal: 2_500_000,
        notes: null,
      },
    ],
  },
  {
    id: 'ord_2',
    orderNumber: 'ORD-202612-0002',
    customerName: 'Ibu Ratna Sari',
    eventDate: new Date('2026-12-11T00:00:00.000Z'),
    eventTime: '11:30',
    deliveryAddress: 'Jl. Asia Afrika No. 25, Bandung',
    notes: null,
    status: 'CANCELLED',
    totalAmount: 1_750_000,
    isSynthetic: true,
    items: [
      {
        menuName: 'Nasi Box Rendang Daging Sapi',
        unitPrice: 35_000,
        portion: 50,
        subtotal: 1_750_000,
        notes: 'Pedas sedang',
      },
    ],
  },
  {
    id: 'ord_future',
    orderNumber: 'ORD-202612-0099',
    customerName: 'Acara Bulan Depan',
    eventDate: new Date('2026-12-25T10:00:00.000Z'),
    eventTime: '10:00',
    deliveryAddress: 'Jl. Dago No. 88, Bandung',
    notes: null,
    status: 'CONFIRMED',
    totalAmount: 3_000_000,
    isSynthetic: false,
    items: [
      {
        menuName: 'Prasmanan Paket A',
        unitPrice: 50_000,
        portion: 60,
        subtotal: 3_000_000,
        notes: null,
      },
    ],
  },
];

const SEED_INVOICES: readonly InvoiceToolRecord[] = [
  {
    id: 'inv_1',
    invoiceNumber: 'INV-202612-0001',
    orderId: 'ord_1',
    totalAmount: 2_500_000,
    minDpPercentage: 0.6,
    minDpAmount: 1_500_000,
    paidAmount: 1_500_000,
    paymentStatus: 'PARTIALLY_PAID',
    issuedAt: new Date('2026-12-01T08:00:00.000Z'),
    dueDate: new Date('2026-12-08T08:00:00.000Z'),
    order: {
      orderNumber: 'ORD-202612-0001',
      customerName: 'PT Maju Bersama',
      eventDate: new Date('2026-12-10T00:00:00.000Z'),
      status: 'CONFIRMED',
      isSynthetic: true,
    },
    payments: [
      {
        id: 'pay_1',
        paymentType: 'DOWN_PAYMENT',
        amount: 1_500_000,
        method: 'TRANSFER_BCA',
        paidAt: new Date('2026-12-02T09:00:00.000Z'),
        notes: 'DP 60% diterima',
      },
    ],
  },
];

const SEED_MENUS: readonly MenuRecipeToolRecord[] = [
  {
    id: 'menu_ayam_lengkuas',
    name: 'Nasi Box Ayam Goreng Lengkuas',
    category: 'Nasi Box',
    recipeConfirmedByPic: false,
    isSynthetic: true,
    recipeItems: [
      {
        quantityPerPortion: 150,
        ingredient: {
          id: 'ing_beras',
          name: 'Beras Putih',
          baseUnit: 'gram',
          shoppingUnit: 'kg',
          conversionFactor: 1000,
        },
      },
      {
        quantityPerPortion: 120,
        ingredient: {
          id: 'ing_ayam',
          name: 'Ayam Potong',
          baseUnit: 'gram',
          shoppingUnit: 'kg',
          conversionFactor: 1000,
        },
      },
    ],
  },
];

const SEED_ORDER_OWNERSHIP: Readonly<
  Record<string, Readonly<{ customerId: string; phone: string }>>
> = {
  ord_1: { customerId: 'cust_maju', phone: '081234567890' },
  ord_2: { customerId: 'cust_ratna', phone: '+6285611122233' },
  ord_past: { customerId: 'cust_kemarin', phone: '081111111111' },
  ord_future: { customerId: 'cust_depan', phone: '082222222222' },
};

const SEED_CATALOG_MENUS: readonly MenuCatalogToolRecord[] = [
  {
    id: 'menu_ayam_lengkuas',
    name: 'Nasi Box Ayam Goreng Lengkuas',
    category: 'Nasi Box',
    price: 25_000,
    description: 'Nasi putih, ayam goreng lengkuas, lalapan, sambal',
    isActive: true,
    recipeConfirmedByPic: true,
    isSynthetic: true,
  },
  {
    id: 'menu_rendang',
    name: 'Nasi Box Rendang Daging Sapi',
    category: 'Nasi Box',
    price: 35_000,
    description: 'Nasi putih, rendang daging sapi, sayur nangka',
    isActive: true,
    recipeConfirmedByPic: true,
    isSynthetic: true,
  },
  {
    id: 'menu_archived',
    name: 'Paket Promo Lama',
    category: 'Snack Box',
    price: 15_000,
    description: 'Sudah nonaktif',
    isActive: false,
    recipeConfirmedByPic: false,
    isSynthetic: true,
  },
];

function matchesSeedOwnership(
  orderId: string,
  customerId?: string,
  phoneVariants?: readonly string[],
): boolean {
  if (!customerId && (!phoneVariants || phoneVariants.length === 0)) {
    return true;
  }
  const owner = SEED_ORDER_OWNERSHIP[orderId];
  if (!owner) {
    return false;
  }
  const byId = customerId !== undefined && owner.customerId === customerId;
  const byPhone = phoneVariants !== undefined && phoneVariants.includes(owner.phone);
  return byId || byPhone;
}

class InMemoryAgentToolsRepository implements AgentToolsRepository {
  public async findOrders(filter: QueryOrdersFilter): Promise<readonly OrderToolRecord[]> {
    return SEED_ORDERS.filter((order) => {
      if (!matchesSeedOwnership(order.id, filter.customerId, filter.verifiedPhoneVariants)) {
        return false;
      }
      if (filter.q) {
        const term = filter.q.toLowerCase();
        if (
          !order.orderNumber.toLowerCase().includes(term) &&
          !order.customerName.toLowerCase().includes(term)
        ) {
          return false;
        }
      }
      if (filter.startDate && order.eventDate < filter.startDate) {
        return false;
      }
      if (filter.endDate && order.eventDate > filter.endDate) {
        return false;
      }
      if (filter.status && order.status !== filter.status) {
        return false;
      }
      return true;
    }).slice(0, filter.limit);
  }

  public async findSchedule(filter: QueryScheduleFilter): Promise<readonly OrderToolRecord[]> {
    return SEED_ORDERS.filter((order) => {
      if (filter.startDate && order.eventDate < filter.startDate) {
        return false;
      }
      if (filter.endDate && order.eventDate > filter.endDate) {
        return false;
      }
      if (filter.status) {
        if (order.status !== filter.status) return false;
      } else if (order.status === 'CANCELLED') {
        return false;
      }
      return true;
    })
      .sort((a, b) => a.eventDate.getTime() - b.eventDate.getTime())
      .slice(0, filter.limit);
  }

  public async findInvoices(filter: QueryInvoicesFilter): Promise<readonly InvoiceToolRecord[]> {
    return SEED_INVOICES.filter((inv) => {
      if (!matchesSeedOwnership(inv.orderId, filter.customerId, filter.verifiedPhoneVariants)) {
        return false;
      }
      if (filter.q) {
        const term = filter.q.toLowerCase();
        if (
          !inv.invoiceNumber.toLowerCase().includes(term) &&
          !inv.order.orderNumber.toLowerCase().includes(term) &&
          !inv.order.customerName.toLowerCase().includes(term)
        ) {
          return false;
        }
      }
      if (filter.paymentStatus && inv.paymentStatus !== filter.paymentStatus) {
        return false;
      }
      return true;
    }).slice(0, filter.limit);
  }

  public async findMenusWithRecipesByQuery(
    filter: QueryIngredientsFilter,
  ): Promise<readonly MenuRecipeToolRecord[]> {
    const term = filter.menuQuery.toLowerCase();
    return SEED_MENUS.filter((menu) => menu.name.toLowerCase().includes(term)).slice(
      0,
      filter.limit,
    );
  }

  public async findMenuCatalog(
    filter: QueryMenuCatalogFilter,
  ): Promise<readonly MenuCatalogToolRecord[]> {
    return SEED_CATALOG_MENUS.filter((menu) => {
      if (filter.isActive !== undefined && menu.isActive !== filter.isActive) {
        return false;
      }
      if (filter.category && !menu.category.toLowerCase().includes(filter.category.toLowerCase())) {
        return false;
      }
      if (filter.q) {
        const term = filter.q.toLowerCase();
        const hit =
          menu.name.toLowerCase().includes(term) ||
          menu.category.toLowerCase().includes(term) ||
          (menu.description ?? '').toLowerCase().includes(term);
        if (!hit) {
          return false;
        }
      }
      return true;
    }).slice(0, filter.limit);
  }

  public async findActiveMenuByIdOrQuery(
    params: Readonly<{ menuId?: string | undefined; menuQuery?: string | undefined }>,
  ): Promise<MenuCatalogToolRecord | null> {
    if (params.menuId) {
      return SEED_CATALOG_MENUS.find((m) => m.isActive && m.id === params.menuId) ?? null;
    }
    const term = params.menuQuery?.trim().toLowerCase() ?? '';
    if (!term) {
      return null;
    }
    return (
      SEED_CATALOG_MENUS.find((m) => m.isActive && m.name.toLowerCase().includes(term)) ?? null
    );
  }
}

const activeServers: Server[] = [];

afterEach(async () => {
  vi.clearAllMocks();
  while (activeServers.length > 0) {
    const server = activeServers.pop()!;
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  }
});

// 2026-12-09T18:30:00Z === 2026-12-10T01:30:00+07:00 (WIB = 2026-12-10, UTC = 2026-12-09)
const FIXED_WIB_MIDNIGHT_CROSSING_UTC = new Date('2026-12-09T18:30:00.000Z');

async function startAgentToolsApi(
  auditEvents: SecurityAuditEvent[],
  now: () => Date = () => FIXED_WIB_MIDNIGHT_CROSSING_UTC,
): Promise<string> {
  const app = createApiApp(
    { NODE_ENV: 'test', INTERNAL_SERVICE_SECRET: INTERNAL_SECRET },
    {
      agentToolsRepository: new InMemoryAgentToolsRepository(),
      agentToolsAuditLogger: (event) => auditEvents.push(event),
      agentToolsNow: now,
    },
  );
  return new Promise<string>((resolveListening) => {
    const server = app.listen(0, '127.0.0.1', () => {
      activeServers.push(server);
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolveListening(`http://127.0.0.1:${port}`);
    });
  });
}

describe('/api/v1/internal/agent-tools/* read-only endpoints & RBAC security (FS-07)', () => {
  it('enforces X-Internal-Token (401), read-only GET/HEAD (405), and valid X-Actor-Role (403 + audit)', async () => {
    const auditEvents: SecurityAuditEvent[] = [];
    const origin = await startAgentToolsApi(auditEvents);

    // Missing or wrong X-Internal-Token -> 401
    for (const path of ['/orders', '/schedule', '/invoices']) {
      const noToken = await fetch(`${origin}/api/v1/internal/agent-tools${path}`);
      expect(noToken.status).toBe(401);

      const wrongToken = await fetch(`${origin}/api/v1/internal/agent-tools${path}`, {
        headers: { 'X-Internal-Token': 'wrong-secret', 'X-Actor-Role': 'ADMIN' },
      });
      expect(wrongToken.status).toBe(401);

      // Mutating methods rejected with 405 Allow: GET, HEAD
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        const res = await fetch(`${origin}/api/v1/internal/agent-tools${path}`, {
          method,
          headers: { 'X-Internal-Token': INTERNAL_SECRET, 'X-Actor-Role': 'ADMIN' },
        });
        expect(res.status).toBe(405);
        expect(res.headers.get('allow')).toBe('GET, HEAD');
      }
    }

    // Missing X-Actor-Role -> 403 + security audit event
    const missingRole = await fetch(`${origin}/api/v1/internal/agent-tools/orders?q=ORD`, {
      headers: { 'X-Internal-Token': INTERNAL_SECRET },
    });
    expect(missingRole.status).toBe(403);
    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0]?.event).toBe('agent_tool_rbac_denied');
    expect(auditEvents[0]?.tool).toBe('orders');
  });

  it('serves /orders and /schedule read-only, includes isSynthetic, strips monetary totals for STAFF, and applies default WIB 7-day schedule window', async () => {
    const auditEvents: SecurityAuditEvent[] = [];
    const origin = await startAgentToolsApi(auditEvents);

    // STAFF gets operational order data with isSynthetic and without totalAmount/unitPrice/subtotal
    const staffOrdersRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/orders?q=ORD-202612-0001`,
      {
        headers: {
          'X-Internal-Token': INTERNAL_SECRET,
          'X-Actor-Role': 'STAFF',
          'X-Actor-Id': 'usr_staff_01',
        },
      },
    );
    expect(staffOrdersRes.status).toBe(200);
    const staffOrders = (await staffOrdersRes.json()) as ApiSuccess<AgentOrderDto[]>;
    expect(staffOrders.data).toHaveLength(1);
    expect(staffOrders.data[0]?.orderNumber).toBe('ORD-202612-0001');
    expect(staffOrders.data[0]?.totalPortions).toBe(100);
    expect(staffOrders.data[0]?.isSynthetic).toBe(true);
    expect(staffOrders.data[0]?.totalAmount).toBeUndefined();
    expect(staffOrders.data[0]?.items[0]?.unitPrice).toBeUndefined();

    // ADMIN receives monetary fields + isSynthetic on /orders
    const adminOrdersRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/orders?q=ORD-202612-0001`,
      {
        headers: {
          'X-Internal-Token': INTERNAL_SECRET,
          'X-Actor-Role': 'ADMIN',
          'X-Actor-Id': 'usr_admin_01',
        },
      },
    );
    expect(adminOrdersRes.status).toBe(200);
    const adminOrders = (await adminOrdersRes.json()) as ApiSuccess<AgentOrderDto[]>;
    expect(adminOrders.data[0]?.totalAmount).toBe(2_500_000);
    expect(adminOrders.data[0]?.isSynthetic).toBe(true);
    expect(adminOrders.data[0]?.items[0]?.subtotal).toBe(2_500_000);

    // Default /schedule without startDate/endDate uses WIB rolling 7-day window (2026-12-10..2026-12-17):
    // excludes 2026-12-09 (yesterday WIB, even though UTC is still 2026-12-09), CANCELLED, and 2026-12-25.
    const defaultSchedRes = await fetch(`${origin}/api/v1/internal/agent-tools/schedule`, {
      headers: { 'X-Internal-Token': INTERNAL_SECRET, 'X-Actor-Role': 'STAFF' },
    });
    expect(defaultSchedRes.status).toBe(200);
    const defaultSched = (await defaultSchedRes.json()) as ApiSuccess<AgentScheduleItemDto[]>;
    expect(defaultSched.data).toHaveLength(1);
    expect(defaultSched.data[0]?.orderNumber).toBe('ORD-202612-0001');
    expect(defaultSched.data[0]?.isSynthetic).toBe(true);

    // Explicit date range overrides default window and still excludes CANCELLED by default
    const wideSchedRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/schedule?startDate=2026-12-01&endDate=2026-12-31`,
      {
        headers: { 'X-Internal-Token': INTERNAL_SECRET, 'X-Actor-Role': 'STAFF' },
      },
    );
    expect(wideSchedRes.status).toBe(200);
    const wideSched = (await wideSchedRes.json()) as ApiSuccess<AgentScheduleItemDto[]>;
    expect(wideSched.data.map((row) => row.orderNumber)).toEqual([
      'ORD-202611-0099',
      'ORD-202612-0001',
      'ORD-202612-0099',
    ]);

    // HEAD supported on schedule
    const headSched = await fetch(`${origin}/api/v1/internal/agent-tools/schedule`, {
      method: 'HEAD',
      headers: { 'X-Internal-Token': INTERNAL_SECRET, 'X-Actor-Role': 'STAFF' },
    });
    expect(headSched.status).toBe(200);
  });

  it('rejects STAFF on /invoices with 403 + security audit log, allows ADMIN, and rejects invalid/SQL-like query params with 422', async () => {
    const auditEvents: SecurityAuditEvent[] = [];
    const origin = await startAgentToolsApi(auditEvents);

    // STAFF attempting to query invoices (including prompt-injection style input) -> 403 + audit
    const staffInvRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/invoices?q=ORD-202612-0001`,
      {
        headers: {
          'X-Internal-Token': INTERNAL_SECRET,
          'X-Actor-Role': 'STAFF',
          'X-Actor-Id': 'usr_staff_01',
        },
      },
    );
    expect(staffInvRes.status).toBe(403);
    expect(staffInvRes.headers.get('content-type')).toContain('application/problem+json');
    const problem = (await staffInvRes.json()) as ProblemDetails;
    expect(problem.status).toBe(403);
    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0]).toMatchObject({
      event: 'agent_tool_rbac_denied',
      tool: 'invoices',
      actorRole: 'STAFF',
      actorId: 'usr_staff_01',
    });

    // ADMIN receives invoice, DP, paid, remaining balance, and isSynthetic
    const adminInvRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/invoices?q=INV-202612-0001`,
      {
        headers: {
          'X-Internal-Token': INTERNAL_SECRET,
          'X-Actor-Role': 'ADMIN',
          'X-Actor-Id': 'usr_admin_01',
        },
      },
    );
    expect(adminInvRes.status).toBe(200);
    const invBody = (await adminInvRes.json()) as ApiSuccess<AgentInvoiceDto[]>;
    expect(invBody.data).toHaveLength(1);
    expect(invBody.data[0]).toMatchObject({
      invoiceNumber: 'INV-202612-0001',
      totalAmount: 2_500_000,
      minDpAmount: 1_500_000,
      paidAmount: 1_500_000,
      remainingAmount: 1_000_000,
      paymentStatus: 'PARTIALLY_PAID',
      isSynthetic: true,
    });

    // Rejects unknown SQL param -> 422
    const sqlAttempt = await fetch(
      `${origin}/api/v1/internal/agent-tools/orders?sql=SELECT+*+FROM+users`,
      {
        headers: { 'X-Internal-Token': INTERNAL_SECRET, 'X-Actor-Role': 'ADMIN' },
      },
    );
    expect(sqlAttempt.status).toBe(422);

    // Rejects impossible calendar date and reversed date range -> 422
    const badDate = await fetch(
      `${origin}/api/v1/internal/agent-tools/schedule?startDate=2026-02-31`,
      {
        headers: { 'X-Internal-Token': INTERNAL_SECRET, 'X-Actor-Role': 'ADMIN' },
      },
    );
    expect(badDate.status).toBe(422);

    const reversedRange = await fetch(
      `${origin}/api/v1/internal/agent-tools/schedule?startDate=2026-12-20&endDate=2026-12-10`,
      {
        headers: { 'X-Internal-Token': INTERNAL_SECRET, 'X-Actor-Role': 'ADMIN' },
      },
    );
    expect(reversedRange.status).toBe(422);
  });

  it('completes inter-service roundtrip: Express /chat/messages -> mock FastAPI /rag/chat -> Express /internal/agent-tools/invoices', async () => {
    const auditEvents: SecurityAuditEvent[] = [];
    let expressOrigin = '';

    // Mock FastAPI server that calls back into Express /api/v1/internal/agent-tools/invoices
    const mockFastApi = createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/api/v1/rag/chat') {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          void (async () => {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
              user_role: string;
              user_id: string;
            };
            const toolRes = await fetch(
              `${expressOrigin}/api/v1/internal/agent-tools/invoices?q=ORD-202612-0001`,
              {
                headers: {
                  'X-Internal-Token': INTERNAL_SECRET,
                  'X-Actor-Role': payload.user_role,
                  'X-Actor-Id': payload.user_id,
                },
              },
            );
            const reply =
              toolRes.status === 403
                ? 'Maaf, akses data invoice hanya tersedia untuk Pengelola (ADMIN).'
                : 'Invoice INV-202612-0001 berstatus PARTIALLY_PAID (sisa Rp1.000.000).';
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                data: {
                  reply,
                  is_relevant: true,
                  tools_called: ['get_invoice_and_payment_status'],
                  sources:
                    toolRes.status === 200
                      ? [
                          {
                            source: 'postgresql:invoices',
                            category: 'operational_db',
                            reference_id: 'INV-202612-0001',
                          },
                        ]
                      : [],
                  is_fallback: false,
                },
                meta: { requestId: 'b4b3cfc5-5a7e-4d0a-9c6f-740078c5158b' },
              }),
            );
          })();
        });
        return;
      }
      res.statusCode = 404;
      res.end();
    });

    const aiOrigin = await new Promise<string>((resolveListening) => {
      mockFastApi.listen(0, '127.0.0.1', () => {
        activeServers.push(mockFastApi);
        const addr = mockFastApi.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        resolveListening(`http://127.0.0.1:${port}`);
      });
    });

    const now = new Date('2026-12-01T08:00:00.000Z');
    const users = new Map<string, UserRecord>([
      [
        'usr_admin',
        {
          id: 'usr_admin',
          username: 'admin',
          passwordHash: hashPassword('AdminPass#2026'),
          name: 'Admin',
          role: 'ADMIN',
          whatsappNumber: null,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      ],
      [
        'usr_staff',
        {
          id: 'usr_staff',
          username: 'staff',
          passwordHash: hashPassword('StaffPass#2026'),
          name: 'Staff',
          role: 'STAFF',
          whatsappNumber: null,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      ],
    ]);
    const authRepo: AuthRepository = {
      findByUsername: async (u) => Array.from(users.values()).find((x) => x.username === u) ?? null,
      findById: async (id) => users.get(id) ?? null,
      createUser: async () => {
        throw new Error('unused');
      },
      listUsers: async () => ({ items: [], total: 0 }),
    };
    const tokenManager = new AuthTokenManager({
      envOverride: { NODE_ENV: 'test', AUTH_TOKEN_SECRET: AUTH_SECRET },
    });
    const authService = new AuthService({ repository: authRepo, tokenManager });
    const adminToken = tokenManager.sign({
      sub: 'usr_admin',
      username: 'admin',
      role: 'ADMIN',
    }).token;
    const staffToken = tokenManager.sign({
      sub: 'usr_staff',
      username: 'staff',
      role: 'STAFF',
    }).token;

    const sessions = new Map<string, { id: string; userId: string }>();
    let seq = 0;
    const app = createApiApp(
      {
        NODE_ENV: 'test',
        AUTH_TOKEN_SECRET: AUTH_SECRET,
        INTERNAL_SERVICE_SECRET: INTERNAL_SECRET,
        AI_SERVICE_URL: aiOrigin,
      },
      {
        authService,
        chatAiClient: createAiServiceClient({
          baseUrl: aiOrigin,
          internalServiceSecret: INTERNAL_SECRET,
        }),
        chatRepository: {
          createSession: async (input) => {
            seq += 1;
            const id = `ses_rt_${seq}`;
            sessions.set(id, { id, userId: input.userId });
            return {
              id,
              channel: 'WEB',
              userId: input.userId,
              title: input.title,
              messageCount: 0,
              createdAt: now,
              updatedAt: now,
            };
          },
          findSessionForUser: async () => null,
          listSessionsForUser: async () => ({ items: [], total: 0 }),
          listLogs: async () => ({ items: [], total: 0 }),
          listRecentLogs: async () => [],
          createLog: async (input) => ({
            id: `log_rt_${++seq}`,
            sessionId: input.sessionId,
            userId: input.userId,
            channel: 'WEB',
            message: input.message,
            reply: input.reply,
            isRelevant: input.isRelevant,
            toolsCalled: input.toolsCalled,
            sourcesJson: input.sources,
            latencyMs: input.latencyMs,
            isFallback: input.isFallback,
            createdAt: now,
          }),
        },
        agentToolsRepository: new InMemoryAgentToolsRepository(),
        agentToolsAuditLogger: (event) => auditEvents.push(event),
      },
    );

    expressOrigin = await new Promise<string>((resolveListening) => {
      const server = app.listen(0, '127.0.0.1', () => {
        activeServers.push(server);
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        resolveListening(`http://127.0.0.1:${port}`);
      });
    });

    // STAFF roundtrip -> backend rejects invoice tool with 403 and logs audit event
    const staffChatRes = await fetch(`${expressOrigin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Cek invoice ORD-202612-0001' }),
    });
    expect(staffChatRes.status).toBe(200);
    const staffChatBody = (await staffChatRes.json()) as ApiSuccess<SendChatMessageData>;
    expect(staffChatBody.data.reply).toContain('hanya tersedia untuk Pengelola');
    expect(auditEvents).toHaveLength(1);

    // ADMIN roundtrip -> backend allows invoice tool and returns reference
    const adminChatRes = await fetch(`${expressOrigin}/api/v1/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Cek invoice ORD-202612-0001' }),
    });
    expect(adminChatRes.status).toBe(200);
    const adminChatBody = (await adminChatRes.json()) as ApiSuccess<SendChatMessageData>;
    expect(adminChatBody.data.reply).toContain('INV-202612-0001');
    expect(adminChatBody.data.sources[0]?.referenceId).toBe('INV-202612-0001');
  });
});

describe('PrismaAgentToolsRepository unit tests', () => {
  it('executes strictly parameterized Prisma findMany queries for orders, schedule, and invoices', async () => {
    const repo = new PrismaAgentToolsRepository();
    mockPrismaAgent.order.findMany.mockResolvedValue(SEED_ORDERS);
    mockPrismaAgent.invoice.findMany.mockResolvedValue([
      { ...SEED_INVOICES[0], minDpPercentage: '0.60' },
    ]);

    const orders = await repo.findOrders({
      q: 'ORD-202612',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2026-12-31T23:59:59.999Z'),
      status: 'CONFIRMED',
      limit: 5,
    });
    expect(orders).toHaveLength(SEED_ORDERS.length);
    expect(mockPrismaAgent.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 5 }),
    );

    const schedule = await repo.findSchedule({ limit: 10 });
    expect(schedule).toHaveLength(SEED_ORDERS.length);

    const invoices = await repo.findInvoices({
      q: 'INV-202612',
      paymentStatus: 'PARTIALLY_PAID',
      limit: 5,
    });
    expect(invoices).toHaveLength(1);
    expect(invoices[0]?.minDpPercentage).toBe(0.6);

    mockPrismaAgent.menu.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce(SEED_MENUS);
    const menus = await repo.findMenusWithRecipesByQuery({
      menuQuery: 'Paket Ayam Goreng Lengkuas',
      limit: 3,
    });
    expect(menus).toHaveLength(1);
    expect(menus[0]?.name).toBe('Nasi Box Ayam Goreng Lengkuas');
    expect(mockPrismaAgent.menu.findMany).toHaveBeenCalledTimes(2);
  });

  it('serves /ingredients read-only with unit conversion for STAFF and ADMIN', async () => {
    const auditEvents: SecurityAuditEvent[] = [];
    const origin = await startAgentToolsApi(auditEvents);

    const staffRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/ingredients?menuQuery=Ayam+Goreng+Lengkuas&portions=100`,
      {
        headers: {
          'X-Internal-Token': INTERNAL_SECRET,
          'X-Actor-Role': 'STAFF',
        },
      },
    );
    expect(staffRes.status).toBe(200);
    const body = (await staffRes.json()) as ApiSuccess<readonly AgentIngredientCalculationDto[]>;
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.menuName).toBe('Nasi Box Ayam Goreng Lengkuas');
    expect(body.data[0]?.portions).toBe(100);
    expect(body.data[0]?.ingredients).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Ayam Potong',
          baseAmount: 12000,
          baseUnit: 'gram',
          displayAmount: 12,
          displayUnit: 'kg',
        }),
        expect.objectContaining({
          name: 'Beras Putih',
          baseAmount: 15000,
          baseUnit: 'gram',
          displayAmount: 15,
          displayUnit: 'kg',
        }),
      ]),
    );

    const invalidPortions = await fetch(
      `${origin}/api/v1/internal/agent-tools/ingredients?menuQuery=Ayam&portions=0`,
      {
        headers: {
          'X-Internal-Token': INTERNAL_SECRET,
          'X-Actor-Role': 'ADMIN',
        },
      },
    );
    expect(invalidPortions.status).toBe(422);

    const methodNotAllowed = await fetch(
      `${origin}/api/v1/internal/agent-tools/ingredients?menuQuery=Ayam&portions=10`,
      {
        method: 'POST',
        headers: {
          'X-Internal-Token': INTERNAL_SECRET,
          'X-Actor-Role': 'ADMIN',
        },
      },
    );
    expect(methodNotAllowed.status).toBe(405);
  });

  it('serves /menus read-only and /order-estimate deterministically with 60% DP (AI-12 M4)', async () => {
    const auditEvents: SecurityAuditEvent[] = [];
    const origin = await startAgentToolsApi(auditEvents);

    // EXTERNAL GUEST can read active menus only (isActive=false is forced to true for EXTERNAL)
    const guestMenusRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/menus?isActive=false`,
      {
        headers: {
          'X-Internal-Token': INTERNAL_SECRET,
          'X-Actor-Audience': 'EXTERNAL',
          'X-Actor-Role': 'GUEST',
        },
      },
    );
    expect(guestMenusRes.status).toBe(200);
    const guestMenus = (await guestMenusRes.json()) as ApiSuccess<
      readonly AgentMenuCatalogItemDto[]
    >;
    expect(guestMenus.data.every((m) => m.isActive)).toBe(true);
    expect(guestMenus.data).toHaveLength(2);

    // POST /order-estimate calculates deterministic subtotal, total, and 60% DP without writing DB
    const estimateRes = await fetch(`${origin}/api/v1/internal/agent-tools/order-estimate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Audience': 'EXTERNAL',
        'X-Actor-Role': 'CUSTOMER',
      },
      body: JSON.stringify({
        items: [
          { menuQuery: 'Ayam Goreng Lengkuas', portions: 100 },
          { menuQuery: 'Rendang Daging Sapi', portions: 20 },
          { menuQuery: 'Sushi Jepang', portions: 10 },
        ],
      }),
    });
    expect(estimateRes.status).toBe(200);
    const estimateBody = (await estimateRes.json()) as ApiSuccess<AgentOrderEstimateDto>;
    expect(estimateBody.data.isReadOnlyEstimate).toBe(true);
    expect(estimateBody.data.totalPortions).toBe(120);
    expect(estimateBody.data.totalAmount).toBe(3_200_000);
    expect(estimateBody.data.minDpPercentage).toBe(60);
    expect(estimateBody.data.minDpAmount).toBe(1_920_000);
    expect(estimateBody.data.remainingAmount).toBe(1_280_000);
    expect(estimateBody.data.unmatchedItems).toHaveLength(1);
    expect(estimateBody.data.unmatchedItems[0]?.menuQuery).toBe('Sushi Jepang');

    // Invalid estimate payload -> 422
    const invalidEst = await fetch(`${origin}/api/v1/internal/agent-tools/order-estimate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Audience': 'EXTERNAL',
        'X-Actor-Role': 'GUEST',
      },
      body: JSON.stringify({ items: [{ portions: 50 }] }),
    });
    expect(invalidEst.status).toBe(422);
  });

  it('enforces strict CUSTOMER ownership on /orders and /invoices including latest (q omitted) and blocks GUEST (AI-12 M4)', async () => {
    const auditEvents: SecurityAuditEvent[] = [];
    const origin = await startAgentToolsApi(auditEvents);

    // Indonesian phone variant normalization (+62812... <-> 0812... <-> 62812...)
    const variants = buildIndonesianPhoneVariants('+62 812-3456-7890');
    expect(variants).toContain('081234567890');
    expect(variants).toContain('6281234567890');
    expect(variants).toContain('+6281234567890');

    // Verified CUSTOMER querying latest orders (q omitted) receives ONLY their own order
    const ownLatestOrders = await fetch(`${origin}/api/v1/internal/agent-tools/orders`, {
      headers: {
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Audience': 'EXTERNAL',
        'X-Actor-Role': 'CUSTOMER',
        'X-Verified-Phone': '+62 812-3456-7890',
      },
    });
    expect(ownLatestOrders.status).toBe(200);
    const ownOrdersBody = (await ownLatestOrders.json()) as ApiSuccess<readonly AgentOrderDto[]>;
    expect(ownOrdersBody.data.map((o) => o.orderNumber)).toEqual(['ORD-202612-0001']);

    // Verified CUSTOMER querying ANOTHER customer's order number receives 0 rows (no private leak)
    const otherOrderRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/orders?q=ORD-202612-0002`,
      {
        headers: {
          'X-Internal-Token': INTERNAL_SECRET,
          'X-Actor-Audience': 'EXTERNAL',
          'X-Actor-Role': 'CUSTOMER',
          'X-Customer-Id': 'cust_maju',
        },
      },
    );
    expect(otherOrderRes.status).toBe(200);
    const otherOrderBody = (await otherOrderRes.json()) as ApiSuccess<readonly AgentOrderDto[]>;
    expect(otherOrderBody.data).toHaveLength(0);

    // Verified CUSTOMER receives own invoice on /invoices
    const ownInvoiceRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/invoices?q=INV-202612-0001`,
      {
        headers: {
          'X-Internal-Token': INTERNAL_SECRET,
          'X-Actor-Audience': 'EXTERNAL',
          'X-Actor-Role': 'CUSTOMER',
          'X-Customer-Id': 'cust_maju',
        },
      },
    );
    expect(ownInvoiceRes.status).toBe(200);
    const ownInvoiceBody = (await ownInvoiceRes.json()) as ApiSuccess<readonly AgentInvoiceDto[]>;
    expect(ownInvoiceBody.data).toHaveLength(1);
    expect(ownInvoiceBody.data[0]?.invoiceNumber).toBe('INV-202612-0001');

    // Another CUSTOMER querying INV-202612-0001 receives 0 rows
    const otherInvRes = await fetch(
      `${origin}/api/v1/internal/agent-tools/invoices?q=INV-202612-0001`,
      {
        headers: {
          'X-Internal-Token': INTERNAL_SECRET,
          'X-Actor-Audience': 'EXTERNAL',
          'X-Actor-Role': 'CUSTOMER',
          'X-Customer-Id': 'cust_ratna',
        },
      },
    );
    expect(otherInvRes.status).toBe(200);
    const otherInvBody = (await otherInvRes.json()) as ApiSuccess<readonly AgentInvoiceDto[]>;
    expect(otherInvBody.data).toHaveLength(0);

    // Unverified CUSTOMER (no X-Customer-Id and no X-Verified-Phone) -> 403 Forbidden
    const unverifiedRes = await fetch(`${origin}/api/v1/internal/agent-tools/orders`, {
      headers: {
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Audience': 'EXTERNAL',
        'X-Actor-Role': 'CUSTOMER',
      },
    });
    expect(unverifiedRes.status).toBe(403);

    // GUEST attempting /orders, /invoices, or /schedule -> 403 Forbidden
    for (const restrictedPath of ['/orders', '/invoices', '/schedule']) {
      const guestRes = await fetch(`${origin}/api/v1/internal/agent-tools${restrictedPath}`, {
        headers: {
          'X-Internal-Token': INTERNAL_SECRET,
          'X-Actor-Audience': 'EXTERNAL',
          'X-Actor-Role': 'GUEST',
        },
      });
      expect(guestRes.status).toBe(403);
    }

    // Mismatched X-Actor-Audience + X-Actor-Role -> 403 Forbidden
    const mismatchRes = await fetch(`${origin}/api/v1/internal/agent-tools/menus`, {
      headers: {
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Audience': 'EXTERNAL',
        'X-Actor-Role': 'ADMIN',
      },
    });
    expect(mismatchRes.status).toBe(403);

    // PR #128 review: EXTERNAL actor cannot override minDpPercentage below 60% policy
    const lowDpRes = await fetch(`${origin}/api/v1/internal/agent-tools/order-estimate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Audience': 'EXTERNAL',
        'X-Actor-Role': 'GUEST',
      },
      body: JSON.stringify({
        items: [{ menuQuery: 'Nasi Box Ayam Goreng Lengkuas', portions: 50 }],
        minDpPercentage: 10,
      }),
    });
    expect(lowDpRes.status).toBe(422);
    const lowDpProblem = (await lowDpRes.json()) as ProblemDetails;
    expect(lowDpProblem.detail).toContain('60%');

    // Omitting minDpPercentage computes authoritative server-side 60% DP
    const defaultDpRes = await fetch(`${origin}/api/v1/internal/agent-tools/order-estimate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_SECRET,
        'X-Actor-Audience': 'EXTERNAL',
        'X-Actor-Role': 'GUEST',
      },
      body: JSON.stringify({
        items: [{ menuQuery: 'Nasi Box Ayam Goreng Lengkuas', portions: 50 }],
      }),
    });
    expect(defaultDpRes.status).toBe(200);
    const defaultDpBody = (await defaultDpRes.json()) as ApiSuccess<AgentOrderEstimateDto>;
    expect(defaultDpBody.data.minDpPercentage).toBe(60);
    expect(defaultDpBody.data.minDpAmount).toBe(
      Math.ceil((defaultDpBody.data.totalAmount * 60) / 100),
    );
  });

  it('expands Nasi Box <-> Nasi Boks category/query terms (Q-02) and disambiguates price hints like paket A 16rb (Q-07)', async () => {
    expect(expandMenuSearchTerms('Nasi Box')).toEqual(
      expect.arrayContaining(['Nasi Box', 'Nasi Boks']),
    );
    expect(expandMenuSearchTerms('Nasi Kotak')).toEqual(
      expect.arrayContaining(['Nasi Kotak', 'Nasi Boks', 'Nasi Box']),
    );
    expect(parseMenuPriceHint('paket A 16rb')).toEqual({ price: 16000, cleanedQuery: 'paket A' });
    expect(parseMenuPriceHint('Paket Nasi Boks B Rp 13.000')).toEqual({
      price: 13000,
      cleanedQuery: 'Paket Nasi Boks B',
    });
    expect(extractPackageLetter('paket A 16rb')).toBe('a');
    expect(extractPackageLetter('Paket Nasi Boks C')).toBe('c');

    const repo = new PrismaAgentToolsRepository();

    // Q-02: category="Nasi Box" queries both "Nasi Box" and "Nasi Boks"
    mockPrismaAgent.menu.findMany.mockResolvedValueOnce([
      {
        id: 'menu-10k-a',
        name: 'Paket Nasi Boks A - Ayam Crispy (Rp. 10.000)',
        category: 'Nasi Boks 10K',
        price: 10000,
        description: null,
        isActive: true,
        recipeConfirmedByPic: false,
        isSynthetic: true,
      },
      {
        id: 'menu-16k-a',
        name: 'Paket Nasi Boks A - Ayam Crispy/Bacem Lengkap (Rp. 16.000)',
        category: 'Nasi Boks 16K',
        price: 16000,
        description: null,
        isActive: true,
        recipeConfirmedByPic: false,
        isSynthetic: true,
      },
    ]);
    const catalog = await repo.findMenuCatalog({
      category: 'Nasi Box',
      isActive: true,
      limit: 20,
    });
    expect(catalog).toHaveLength(2);
    expect(catalog[0]?.category).toBe('Nasi Boks 10K');
    const lastFindManyArg = mockPrismaAgent.menu.findMany.mock.calls.at(-1)?.[0] as {
      where?: { AND?: readonly unknown[] };
    };
    expect(JSON.stringify(lastFindManyArg?.where)).toContain('Nasi Boks');

    // Q-07: "paket A 16rb" selects Paket Nasi Boks A Rp. 16.000 (not Paket B or Rp. 13.000)
    mockPrismaAgent.menu.findMany.mockResolvedValueOnce([
      {
        id: 'menu-16k-a',
        name: 'Paket Nasi Boks A - Ayam Crispy/Bacem Lengkap (Rp. 16.000)',
        category: 'Nasi Boks 16K',
        price: 16000,
        description: null,
        isActive: true,
        recipeConfirmedByPic: false,
        isSynthetic: true,
      },
      {
        id: 'menu-16k-b',
        name: 'Paket Nasi Boks B - Nasi Uduk Ayam Crispy (Rp. 16.000)',
        category: 'Nasi Boks 16K',
        price: 16000,
        description: null,
        isActive: true,
        recipeConfirmedByPic: false,
        isSynthetic: true,
      },
    ]);
    const matched = await repo.findActiveMenuByIdOrQuery({ menuQuery: 'paket A 16rb' });
    expect(matched?.id).toBe('menu-16k-a');
    expect(matched?.price).toBe(16000);
  });
});
