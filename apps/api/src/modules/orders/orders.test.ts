import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '@smart-catering/db';
import type { ApiSuccess, ProblemDetails } from '@smart-catering/types';
import { createApiApp } from '../../app.js';
import { createConflictError } from '../../lib/errors.js';
import { generateOpenApiDocument } from '../../lib/openapi.js';
import {
  AuthService,
  AuthTokenManager,
  type AuthRepository,
  type UserRecord,
} from '../auth/index.js';
import {
  DEFAULT_MIN_DP_PERCENTAGE,
  OrdersService,
  PrismaOrdersRepository,
  calculateMinDpAmount,
  calculateOrderIngredients,
  deriveWibEventTime,
  formatYearMonthWib,
  generateDocumentNumber,
  resolveOrdersConfig,
  type CreateOrderRecordInput,
  type ListOrdersRepoQuery,
  type MenuWithRecipeRecord,
  type OrderAdminDetailDto,
  type OrderAdminSummaryDto,
  type OrderInvoiceRecord,
  type OrderItemRecord,
  type OrderRecord,
  type OrderScheduleAdminItemDto,
  type OrderScheduleStaffItemDto,
  type OrderStaffDetailDto,
  type OrderStaffSummaryDto,
  type OrderStatus,
  type OrdersConfigOverrides,
  type OrdersRepository,
  type UpdateOrderRecordInput,
} from './index.js';

const mockPrismaTx = {
  order: {
    create: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    findUniqueOrThrow: vi.fn(),
  },
  orderItem: {
    deleteMany: vi.fn(),
    createMany: vi.fn(),
  },
  invoice: {
    updateMany: vi.fn(),
  },
};

const mockPrismaDb = {
  menu: {
    findMany: vi.fn(),
  },
  customer: {
    findUnique: vi.fn(),
  },
  order: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    update: vi.fn(),
  },
  $transaction: vi.fn(async (callback: (tx: typeof mockPrismaTx) => Promise<unknown>) =>
    callback(mockPrismaTx),
  ),
};

vi.mock('@smart-catering/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@smart-catering/db')>();
  return {
    ...actual,
    getDb: () => mockPrismaDb,
  };
});

// -----------------------------------------------------------------------------
// In-Memory Test Repositories & Fixtures
// -----------------------------------------------------------------------------

const FIXED_NOW = new Date('2026-12-06T03:00:00.000Z'); // 2026-12-06 10:00 WIB
const TEST_TOKEN_SECRET = '0123456789abcdef0123456789abcdef';
const TEST_ADMIN_PASS = 'AdminOrders#2026';
const TEST_STAFF_PASS = 'StaffOrders#2026';

class InMemoryAuthRepository implements AuthRepository {
  private readonly users = new Map<string, UserRecord>();

  public constructor(initialUsers: readonly UserRecord[]) {
    for (const user of initialUsers) {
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
    throw new Error('Not used in orders tests');
  }

  public async listUsers(): Promise<Readonly<{ items: readonly UserRecord[]; total: number }>> {
    return Object.freeze({ items: [], total: 0 });
  }
}

function createSampleMenus(): MenuWithRecipeRecord[] {
  const beras = {
    id: 'ing-beras',
    name: 'Beras Putih',
    baseUnit: 'gram',
    shoppingUnit: 'kg',
    conversionFactor: 1000,
  };
  const ayam = {
    id: 'ing-ayam',
    name: 'Ayam Potong',
    baseUnit: 'gram',
    shoppingUnit: 'kg',
    conversionFactor: 1000,
  };
  const lengkuas = {
    id: 'ing-lengkuas',
    name: 'Lengkuas Parut',
    baseUnit: 'gram',
    shoppingUnit: 'kg',
    conversionFactor: 1000,
  };
  const minyak = {
    id: 'ing-minyak',
    name: 'Minyak Goreng',
    baseUnit: 'ml',
    shoppingUnit: 'liter',
    conversionFactor: 1000,
  };
  const daunSalam = {
    id: 'ing-salam',
    name: 'Daun Salam',
    baseUnit: 'lembar',
    shoppingUnit: 'pack',
    conversionFactor: 50,
  };
  const daging = {
    id: 'ing-daging',
    name: 'Daging Sapi',
    baseUnit: 'gram',
    shoppingUnit: 'kg',
    conversionFactor: 1000,
  };
  const bumbu = {
    id: 'ing-bumbu',
    name: 'Bumbu Rendang',
    baseUnit: 'gram',
    shoppingUnit: null,
    conversionFactor: null,
  };

  return [
    {
      id: 'menu-ayam-lengkuas',
      name: 'Nasi Box Ayam Goreng Lengkuas',
      category: 'Nasi Box',
      price: 25_000,
      description: 'Nasi box ayam goreng lengkuas komplit.',
      isActive: true,
      recipeItems: [
        {
          id: 'ri-1',
          menuId: 'menu-ayam-lengkuas',
          ingredientId: beras.id,
          quantityPerPortion: '150.00',
          notes: null,
          ingredient: beras,
        },
        {
          id: 'ri-2',
          menuId: 'menu-ayam-lengkuas',
          ingredientId: ayam.id,
          quantityPerPortion: '125.00',
          notes: null,
          ingredient: ayam,
        },
        {
          id: 'ri-3',
          menuId: 'menu-ayam-lengkuas',
          ingredientId: lengkuas.id,
          quantityPerPortion: '20.00',
          notes: null,
          ingredient: lengkuas,
        },
        {
          id: 'ri-4',
          menuId: 'menu-ayam-lengkuas',
          ingredientId: minyak.id,
          quantityPerPortion: '30.00',
          notes: null,
          ingredient: minyak,
        },
        {
          id: 'ri-5',
          menuId: 'menu-ayam-lengkuas',
          ingredientId: daunSalam.id,
          quantityPerPortion: '1.00',
          notes: null,
          ingredient: daunSalam,
        },
      ],
    },
    {
      id: 'menu-rendang',
      name: 'Nasi Box Rendang Daging Sapi',
      category: 'Nasi Box',
      price: 35_000,
      description: 'Nasi box rendang daging sapi.',
      isActive: true,
      recipeItems: [
        {
          id: 'ri-6',
          menuId: 'menu-rendang',
          ingredientId: beras.id,
          quantityPerPortion: '150.00',
          notes: null,
          ingredient: beras,
        },
        {
          id: 'ri-7',
          menuId: 'menu-rendang',
          ingredientId: daging.id,
          quantityPerPortion: '100.25',
          notes: null,
          ingredient: daging,
        },
        {
          id: 'ri-8',
          menuId: 'menu-rendang',
          ingredientId: bumbu.id,
          quantityPerPortion: '25.50',
          notes: null,
          ingredient: bumbu,
        },
      ],
    },
    {
      id: 'menu-kerupuk-udang',
      name: 'Kerupuk Udang Kaleng',
      category: 'Snack Box',
      price: 5_000,
      description: 'Pelengkap tanpa resep olahan dapur.',
      isActive: true,
      recipeItems: [],
    },
    {
      id: 'menu-nonaktif',
      name: 'Paket Musiman Lama',
      category: 'Nasi Box',
      price: 40_000,
      description: 'Menu tidak aktif.',
      isActive: false,
      recipeItems: [],
    },
  ];
}

class InMemoryOrdersRepository implements OrdersRepository {
  private readonly menus = new Map<string, MenuWithRecipeRecord>();
  private readonly customers = new Set<string>(['cust-01']);
  private readonly orders = new Map<string, OrderRecord>();
  private orderCounter = 0;
  private itemCounter = 0;

  public constructor(initialMenus: readonly MenuWithRecipeRecord[] = createSampleMenus()) {
    for (const menu of initialMenus) {
      this.menus.set(menu.id, menu);
    }
  }

  public setPaymentState(
    orderId: string,
    paidAmount: number,
    paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID',
  ): void {
    const existing = this.orders.get(orderId);
    if (!existing || !existing.invoice) return;
    const updatedInvoice: OrderInvoiceRecord = Object.freeze({
      ...existing.invoice,
      paidAmount,
      paymentStatus,
      updatedAt: new Date(FIXED_NOW.getTime() + 10_000),
    });
    this.orders.set(
      orderId,
      Object.freeze({
        ...existing,
        invoice: updatedInvoice,
      }),
    );
  }

  public setOrderStatusDirect(orderId: string, status: OrderStatus): void {
    const existing = this.orders.get(orderId);
    if (!existing) return;
    this.orders.set(
      orderId,
      Object.freeze({
        ...existing,
        status,
      }),
    );
  }

  public async findMenusWithRecipesByIds(
    menuIds: readonly string[],
  ): Promise<readonly MenuWithRecipeRecord[]> {
    const result: MenuWithRecipeRecord[] = [];
    for (const id of new Set(menuIds)) {
      const found = this.menus.get(id);
      if (found) result.push(found);
    }
    return result;
  }

  public async customerExists(customerId: string): Promise<boolean> {
    return this.customers.has(customerId);
  }

  public async createOrderWithInvoice(input: CreateOrderRecordInput): Promise<OrderRecord> {
    this.orderCounter += 1;
    const orderId = `ord_${String(this.orderCounter).padStart(2, '0')}`;
    const createdAt = new Date(FIXED_NOW.getTime() + this.orderCounter * 1000);
    const items: OrderItemRecord[] = input.items.map((item) => {
      this.itemCounter += 1;
      return Object.freeze({
        id: `oi_${this.itemCounter}`,
        orderId,
        menuId: item.menuId,
        menuName: item.menuName,
        unitPrice: item.unitPrice,
        portion: item.portion,
        subtotal: item.subtotal,
        notes: item.notes,
        createdAt,
        updatedAt: createdAt,
      });
    });

    const invoice: OrderInvoiceRecord = Object.freeze({
      id: `inv_${String(this.orderCounter).padStart(2, '0')}`,
      invoiceNumber: generateDocumentNumber('INV', input.invoice.issuedAt),
      orderId,
      totalAmount: input.invoice.totalAmount,
      minDpPercentage: input.invoice.minDpPercentage,
      minDpAmount: input.invoice.minDpAmount,
      paidAmount: 0,
      paymentStatus: 'UNPAID',
      issuedAt: input.invoice.issuedAt,
      dueDate: input.invoice.dueDate,
      createdAt,
      updatedAt: createdAt,
    });

    const record: OrderRecord = Object.freeze({
      id: orderId,
      orderNumber: generateDocumentNumber('ORD', input.invoice.issuedAt),
      customerId: input.customerId,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      eventDate: input.eventDate,
      eventTime: input.eventTime,
      deliveryAddress: input.deliveryAddress,
      notes: input.notes,
      status: 'DRAFT',
      totalAmount: input.totalAmount,
      isSynthetic: false,
      createdAt,
      updatedAt: createdAt,
      items: Object.freeze(items),
      invoice,
    });

    this.orders.set(orderId, record);
    return record;
  }

  public async findOrderById(id: string): Promise<OrderRecord | null> {
    return this.orders.get(id) ?? null;
  }

  public async listOrders(
    query: ListOrdersRepoQuery,
  ): Promise<Readonly<{ items: readonly OrderRecord[]; total: number }>> {
    let items = Array.from(this.orders.values());

    if (query.status !== undefined) {
      items = items.filter((order) => order.status === query.status);
    } else if (query.excludeStatuses !== undefined && query.excludeStatuses.length > 0) {
      const excluded = new Set(query.excludeStatuses);
      items = items.filter((order) => !excluded.has(order.status));
    }

    if (query.dateFrom !== undefined) {
      const fromMs = query.dateFrom.getTime();
      items = items.filter((order) => order.eventDate.getTime() >= fromMs);
    }
    if (query.dateTo !== undefined) {
      const toMs = query.dateTo.getTime();
      items = items.filter((order) => order.eventDate.getTime() <= toMs);
    }
    if (query.search !== undefined && query.search.trim().length > 0) {
      const term = query.search.trim().toLowerCase();
      items = items.filter(
        (order) =>
          order.orderNumber.toLowerCase().includes(term) ||
          order.customerName.toLowerCase().includes(term) ||
          (order.customerPhone?.toLowerCase().includes(term) ?? false) ||
          order.deliveryAddress.toLowerCase().includes(term),
      );
    }

    const direction = query.sortOrder === 'asc' ? 1 : -1;
    items.sort((a, b) => {
      if (query.sortBy === 'eventDate') {
        const diff = (a.eventDate.getTime() - b.eventDate.getTime()) * direction;
        if (diff !== 0) return diff;
        const timeDiff = a.eventTime.localeCompare(b.eventTime) * direction;
        if (timeDiff !== 0) return timeDiff;
        return a.createdAt.getTime() - b.createdAt.getTime();
      }
      if (query.sortBy === 'updatedAt') {
        return (a.updatedAt.getTime() - b.updatedAt.getTime()) * direction;
      }
      if (query.sortBy === 'orderNumber') {
        return a.orderNumber.localeCompare(b.orderNumber) * direction;
      }
      return (a.createdAt.getTime() - b.createdAt.getTime()) * direction;
    });

    return Object.freeze({
      items: Object.freeze(items.slice(query.offset, query.offset + query.limit)),
      total: items.length,
    });
  }

  public async updateDraftOrder(id: string, input: UpdateOrderRecordInput): Promise<OrderRecord> {
    const existing = this.orders.get(id);
    if (!existing) {
      throw new Error('Order not found');
    }
    if (existing.status !== 'DRAFT') {
      throw createConflictError(
        `Only DRAFT orders can be edited. Current order status is ${existing.status}.`,
      );
    }
    if ((existing.invoice?.paidAmount ?? 0) > 0) {
      throw createConflictError('Orders with recorded payments cannot be edited.');
    }

    const updatedAt = new Date(existing.updatedAt.getTime() + 5000);
    const nextItems: readonly OrderItemRecord[] =
      input.items !== undefined
        ? Object.freeze(
            input.items.map((item) => {
              this.itemCounter += 1;
              return Object.freeze({
                id: `oi_${this.itemCounter}`,
                orderId: id,
                menuId: item.menuId,
                menuName: item.menuName,
                unitPrice: item.unitPrice,
                portion: item.portion,
                subtotal: item.subtotal,
                notes: item.notes,
                createdAt: updatedAt,
                updatedAt,
              });
            }),
          )
        : existing.items;

    const nextInvoice: OrderInvoiceRecord | null =
      existing.invoice && input.invoiceSync
        ? Object.freeze({
            ...existing.invoice,
            totalAmount: input.invoiceSync.totalAmount ?? existing.invoice.totalAmount,
            minDpPercentage: input.invoiceSync.minDpPercentage ?? existing.invoice.minDpPercentage,
            minDpAmount: input.invoiceSync.minDpAmount ?? existing.invoice.minDpAmount,
            dueDate:
              input.invoiceSync.dueDate !== undefined
                ? input.invoiceSync.dueDate
                : existing.invoice.dueDate,
            updatedAt,
          })
        : existing.invoice;

    const updated: OrderRecord = Object.freeze({
      ...existing,
      customerId: input.customerId !== undefined ? input.customerId : existing.customerId,
      customerName: input.customerName ?? existing.customerName,
      customerPhone:
        input.customerPhone !== undefined ? input.customerPhone : existing.customerPhone,
      eventDate: input.eventDate ?? existing.eventDate,
      eventTime: input.eventTime ?? existing.eventTime,
      deliveryAddress: input.deliveryAddress ?? existing.deliveryAddress,
      notes: input.notes !== undefined ? input.notes : existing.notes,
      totalAmount: input.totalAmount ?? existing.totalAmount,
      updatedAt,
      items: nextItems,
      invoice: nextInvoice,
    });

    this.orders.set(id, updated);
    return updated;
  }

  public async updateOrderStatus(
    id: string,
    expectedStatus: OrderStatus,
    nextStatus: OrderStatus,
    notes?: string | null | undefined,
  ): Promise<OrderRecord> {
    const existing = this.orders.get(id);
    if (!existing) {
      throw new Error('Order not found');
    }
    if (existing.status !== expectedStatus) {
      throw createConflictError(
        `Order status changed concurrently (current status is ${existing.status}). Please retry.`,
      );
    }
    const updated: OrderRecord = Object.freeze({
      ...existing,
      status: nextStatus,
      notes: notes !== undefined ? notes : existing.notes,
      updatedAt: new Date(existing.updatedAt.getTime() + 5000),
    });
    this.orders.set(id, updated);
    return updated;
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

async function startOrdersApi(options?: {
  ordersConfig?: OrdersConfigOverrides;
  envOverride?: Record<string, string | undefined>;
}): Promise<{
  origin: string;
  adminToken: string;
  staffToken: string;
  ordersRepo: InMemoryOrdersRepository;
}> {
  const baseTime = new Date('2026-11-25T08:00:00.000Z');
  const authRepo = new InMemoryAuthRepository([
    {
      id: 'usr_admin_01',
      username: 'admin_catering',
      passwordHash: hashPassword(TEST_ADMIN_PASS),
      name: 'Pengelola Katering',
      role: 'ADMIN',
      whatsappNumber: '+6281234567890',
      isActive: true,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 'usr_staff_01',
      username: 'staf_dapur',
      passwordHash: hashPassword(TEST_STAFF_PASS),
      name: 'Staf Operasional Dapur',
      role: 'STAFF',
      whatsappNumber: '+6281298765432',
      isActive: true,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
  ]);

  const envOverride: Record<string, string | undefined> = {
    NODE_ENV: 'test',
    AUTH_TOKEN_SECRET: TEST_TOKEN_SECRET,
    ...options?.envOverride,
  };

  const tokenManager = new AuthTokenManager({ envOverride });
  const authService = new AuthService({ repository: authRepo, tokenManager });
  const ordersRepo = new InMemoryOrdersRepository();
  const ordersService = new OrdersService({
    repository: ordersRepo,
    envOverride,
    config: options?.ordersConfig,
    now: () => FIXED_NOW,
  });

  const app = createApiApp(envOverride, {
    authService,
    ordersService,
  });

  const origin = await new Promise<string>((resolveListening) => {
    activeServer = app.listen(0, '127.0.0.1', () => {
      const address = activeServer!.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolveListening(`http://127.0.0.1:${port}`);
    });
  });

  const adminSession = await authService.login({
    username: 'admin_catering',
    password: TEST_ADMIN_PASS,
  });
  const staffSession = await authService.login({
    username: 'staf_dapur',
    password: TEST_STAFF_PASS,
  });

  return {
    origin,
    adminToken: adminSession.token,
    staffToken: staffSession.token,
    ordersRepo,
  };
}

// -----------------------------------------------------------------------------
// 1. Unit Tests: Config & Ingredients & Helpers
// -----------------------------------------------------------------------------

describe('orders config & calculation helpers', () => {
  it('resolves defaults, env overrides, explicit overrides, and rejects invalid config', () => {
    expect(resolveOrdersConfig({})).toEqual({
      minDpPercentage: DEFAULT_MIN_DP_PERCENTAGE,
      allowAdminConfirmWithoutDp: false,
    });

    expect(
      resolveOrdersConfig({
        FINANCE_MIN_DP_PERCENTAGE: '0.5',
        ORDERS_ALLOW_ADMIN_CONFIRM_WITHOUT_DP: 'true',
      }),
    ).toEqual({
      minDpPercentage: 0.5,
      allowAdminConfirmWithoutDp: true,
    });

    expect(
      resolveOrdersConfig(
        { FINANCE_MIN_DP_PERCENTAGE: '0.5', ORDERS_ALLOW_ADMIN_CONFIRM_WITHOUT_DP: 'true' },
        { minDpPercentage: 0.75, allowAdminConfirmWithoutDp: false },
      ),
    ).toEqual({
      minDpPercentage: 0.75,
      allowAdminConfirmWithoutDp: false,
    });

    expect(
      resolveOrdersConfig({
        FINANCE_MIN_DP_PERCENTAGE: '0.666',
      }),
    ).toEqual({
      minDpPercentage: 0.67,
      allowAdminConfirmWithoutDp: false,
    });

    expect(resolveOrdersConfig({}, { minDpPercentage: 0.604 })).toEqual({
      minDpPercentage: 0.6,
      allowAdminConfirmWithoutDp: false,
    });

    expect(() => resolveOrdersConfig({ FINANCE_MIN_DP_PERCENTAGE: '0' })).toThrow();
    expect(() => resolveOrdersConfig({ FINANCE_MIN_DP_PERCENTAGE: '0.001' })).toThrow();
    expect(() => resolveOrdersConfig({ FINANCE_MIN_DP_PERCENTAGE: '1.5' })).toThrow();
    expect(() => resolveOrdersConfig({ FINANCE_MIN_DP_PERCENTAGE: 'abc' })).toThrow();
    expect(() => resolveOrdersConfig({ ORDERS_ALLOW_ADMIN_CONFIRM_WITHOUT_DP: 'maybe' })).toThrow();
    expect(() => resolveOrdersConfig({}, { minDpPercentage: 0 })).toThrow();
  });

  it('calculates min DP using integer basis points with ceiling rounding', () => {
    expect(calculateMinDpAmount(2_500_000, 0.6)).toBe(1_500_000);
    expect(calculateMinDpAmount(33_333, 0.6)).toBe(20_000);
    expect(calculateMinDpAmount(100_000, 0.5555)).toBe(55_550);
    expect(calculateMinDpAmount(0, 0.6)).toBe(0);
    expect(calculateMinDpAmount(-100, 0.6)).toBe(0);
  });

  it('derives WIB (Asia/Jakarta) eventTime and YYYYMM correctly', () => {
    expect(deriveWibEventTime(new Date('2026-12-15T10:00:00.000Z'))).toBe('17:00');
    expect(deriveWibEventTime(new Date('2026-12-15T17:00:00.000Z'))).toBe('00:00');
    expect(deriveWibEventTime(new Date('2026-12-15T03:30:00.000Z'))).toBe('10:30');
    expect(formatYearMonthWib(new Date('2026-12-31T18:00:00.000Z'))).toBe('202701');
    expect(generateDocumentNumber('ORD', FIXED_NOW)).toMatch(/^ORD-202612-[0-9A-F]{4}$/);
    expect(generateDocumentNumber('INV', FIXED_NOW)).toMatch(/^INV-202612-[0-9A-F]{4}$/);
  });

  it('aggregates ingredients across duplicate/multiple menus, converts units accurately, sorts name asc, and detects recipeWarnings', () => {
    const menus = createSampleMenus();
    const menuMap = new Map(menus.map((m) => [m.id, m]));

    // 10 portions: Lengkuas (200g < 1000) stays gram; Daun Salam (10 lembar < 50) stays lembar
    const small = calculateOrderIngredients(
      [{ menuId: 'menu-ayam-lengkuas', portion: 10 }],
      menuMap,
    );
    expect(small.recipeWarnings).toEqual([]);
    expect(small.ingredients).toEqual([
      {
        ingredientId: 'ing-ayam',
        name: 'Ayam Potong',
        baseAmount: 1250,
        baseUnit: 'gram',
        displayAmount: 1.25,
        displayUnit: 'kg',
      },
      {
        ingredientId: 'ing-beras',
        name: 'Beras Putih',
        baseAmount: 1500,
        baseUnit: 'gram',
        displayAmount: 1.5,
        displayUnit: 'kg',
      },
      {
        ingredientId: 'ing-salam',
        name: 'Daun Salam',
        baseAmount: 10,
        baseUnit: 'lembar',
        displayAmount: 10,
        displayUnit: 'lembar',
      },
      {
        ingredientId: 'ing-lengkuas',
        name: 'Lengkuas Parut',
        baseAmount: 200,
        baseUnit: 'gram',
        displayAmount: 200,
        displayUnit: 'gram',
      },
      {
        ingredientId: 'ing-minyak',
        name: 'Minyak Goreng',
        baseAmount: 300,
        baseUnit: 'ml',
        displayAmount: 300,
        displayUnit: 'ml',
      },
    ]);

    // Multi-menu + duplicate menuId + decimal quantity + menu without recipe + missing menu
    const multi = calculateOrderIngredients(
      [
        { menuId: 'menu-ayam-lengkuas', portion: 40 },
        { menuId: 'menu-ayam-lengkuas', portion: 60 },
        { menuId: 'menu-rendang', portion: 50 },
        { menuId: 'menu-kerupuk-udang', portion: 100 },
        { menuId: 'menu-unknown', menuName: 'Menu Khusus', portion: 10 },
      ],
      menuMap,
    );

    // Beras: (150*100) + (150*50) = 22500g = 22.5 kg
    const beras = multi.ingredients.find((i) => i.ingredientId === 'ing-beras');
    expect(beras).toEqual({
      ingredientId: 'ing-beras',
      name: 'Beras Putih',
      baseAmount: 22500,
      baseUnit: 'gram',
      displayAmount: 22.5,
      displayUnit: 'kg',
    });

    // Daging Sapi: 100.25 * 50 = 5012.5g = 5.0125 kg (no floating point drift)
    const daging = multi.ingredients.find((i) => i.ingredientId === 'ing-daging');
    expect(daging).toEqual({
      ingredientId: 'ing-daging',
      name: 'Daging Sapi',
      baseAmount: 5012.5,
      baseUnit: 'gram',
      displayAmount: 5.0125,
      displayUnit: 'kg',
    });

    // Bumbu Rendang has shoppingUnit: null -> stays gram
    const bumbu = multi.ingredients.find((i) => i.ingredientId === 'ing-bumbu');
    expect(bumbu).toEqual({
      ingredientId: 'ing-bumbu',
      name: 'Bumbu Rendang',
      baseAmount: 1275,
      baseUnit: 'gram',
      displayAmount: 1275,
      displayUnit: 'gram',
    });

    // Deterministic alphabetical order
    const names = multi.ingredients.map((i) => i.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'id')));

    // Warnings for menu without recipes
    expect(multi.recipeWarnings).toHaveLength(2);
    expect(multi.recipeWarnings[0]?.menuId).toBe('menu-kerupuk-udang');
    expect(multi.recipeWarnings[1]?.menuId).toBe('menu-unknown');
  });
});

// -----------------------------------------------------------------------------
// 2. HTTP Route Tests: Auth, Protocol, Route Ordering
// -----------------------------------------------------------------------------

describe('orders HTTP routes — auth, protocol, and routing', () => {
  it('requires Bearer authentication (401) across all orders endpoints', async () => {
    const { origin } = await startOrdersApi();

    const requests = [
      fetch(`${origin}/api/v1/orders`),
      fetch(`${origin}/api/v1/orders/schedule`),
      fetch(`${origin}/api/v1/orders/ord_01`),
      fetch(`${origin}/api/v1/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      fetch(`${origin}/api/v1/orders/ord_01`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerName: 'Test' }),
      }),
      fetch(`${origin}/api/v1/orders/ord_01/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'CANCELLED' }),
      }),
    ];

    const responses = await Promise.all(requests);
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(res.headers.get('www-authenticate')).toContain('Bearer');
    }
  });

  it('returns 405 with Allow header on unsupported methods and 400 on malformed JSON', async () => {
    const { origin, adminToken } = await startOrdersApi();

    const delRoot = await fetch(`${origin}/api/v1/orders`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(delRoot.status).toBe(405);
    expect(delRoot.headers.get('allow')).toBe('GET, HEAD, POST');

    const postSchedule = await fetch(`${origin}/api/v1/orders/schedule`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    expect(postSchedule.status).toBe(405);
    expect(postSchedule.headers.get('allow')).toBe('GET, HEAD');

    const delById = await fetch(`${origin}/api/v1/orders/ord_01`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(delById.status).toBe(405);
    expect(delById.headers.get('allow')).toBe('GET, HEAD, PATCH');

    const getStatus = await fetch(`${origin}/api/v1/orders/ord_01/status`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(getStatus.status).toBe(405);
    expect(getStatus.headers.get('allow')).toBe('PATCH');

    const malformed = await fetch(`${origin}/api/v1/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: '{invalid-json',
    });
    expect(malformed.status).toBe(400);
    expect(malformed.headers.get('content-type')).toContain('application/problem+json');
  });

  it('mounts /schedule before /:id and supports HEAD on all GET routes', async () => {
    const { origin, adminToken } = await startOrdersApi();

    // Create one order first so /:id returns 200
    const createdRes = await fetch(`${origin}/api/v1/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customerName: 'Ibu Sari',
        eventDate: '2026-12-15T10:00:00.000Z',
        deliveryAddress: 'Jl. Kenanga No. 5',
        items: [{ menuId: 'menu-ayam-lengkuas', portion: 20 }],
      }),
    });
    expect(createdRes.status).toBe(201);
    const createdBody = (await createdRes.json()) as ApiSuccess<OrderAdminDetailDto>;
    const orderId = createdBody.data.id;

    // /schedule must match the schedule collection endpoint, NOT /:id
    const scheduleRes = await fetch(`${origin}/api/v1/orders/schedule`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(scheduleRes.status).toBe(200);
    const scheduleBody = (await scheduleRes.json()) as ApiSuccess<OrderScheduleAdminItemDto[]>;
    expect(Array.isArray(scheduleBody.data)).toBe(true);
    expect(scheduleBody.meta.pagination?.total).toBe(1);

    // HEAD on all GET endpoints
    for (const path of ['/api/v1/orders', '/api/v1/orders/schedule', `/api/v1/orders/${orderId}`]) {
      const headRes = await fetch(`${origin}${path}`, {
        method: 'HEAD',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(headRes.status).toBe(200);
      expect(await headRes.text()).toBe('');
      expect(headRes.headers.get('x-request-id')).toBeTruthy();
    }
  });
});

// -----------------------------------------------------------------------------
// 3. Core Order Creation, Pricing Anti-Tampering, Validation, Multi-Menu
// -----------------------------------------------------------------------------

describe('orders creation, pricing protection, and validation', () => {
  it('creates 100 nasi box order with authoritative DB pricing, auto-derived WIB eventTime, ingredients, and UNPAID invoice', async () => {
    const { origin, adminToken } = await startOrdersApi();

    const response = await fetch(`${origin}/api/v1/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customerId: 'cust-01',
        customerName: '  Ibu Rahmawati  ',
        customerPhone: '081234567890',
        eventDate: '2026-12-15T10:00:00.000Z',
        deliveryAddress: 'Jl. Melati No. 12, Jakarta',
        notes: 'Nasi box jangan pedas',
        items: [{ menuId: 'menu-ayam-lengkuas', portion: 100, notes: 'Sambal dipisah' }],
      }),
    });

    expect(response.status).toBe(201);
    const payload = (await response.json()) as ApiSuccess<OrderAdminDetailDto>;
    expect(response.headers.get('location')).toBe(`/api/v1/orders/${payload.data.id}`);

    const order = payload.data;
    expect(order.orderNumber).toMatch(/^ORD-202612-[0-9A-F]{4}$/);
    expect(order.status).toBe('DRAFT');
    expect(order.customerId).toBe('cust-01');
    expect(order.customerName).toBe('Ibu Rahmawati');
    expect(order.eventTime).toBe('17:00'); // 10:00Z = 17:00 WIB
    expect(order.totalAmount).toBe(2_500_000);
    expect(order.totalPortions).toBe(100);
    expect(order.items).toHaveLength(1);
    expect(order.items[0]).toMatchObject({
      menuId: 'menu-ayam-lengkuas',
      menuName: 'Nasi Box Ayam Goreng Lengkuas',
      unitPrice: 25_000,
      portion: 100,
      subtotal: 2_500_000,
      notes: 'Sambal dipisah',
    });

    expect(order.invoice).toMatchObject({
      totalAmount: 2_500_000,
      minDpPercentage: 0.6,
      minDpAmount: 1_500_000,
      paidAmount: 0,
      remainingBalance: 2_500_000,
      paymentStatus: 'UNPAID',
    });
    expect(order.invoice?.invoiceNumber).toMatch(/^INV-202612-[0-9A-F]{4}$/);

    expect(order.recipeWarnings).toEqual([]);
    expect(order.ingredients).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Beras Putih',
          baseAmount: 15_000,
          baseUnit: 'gram',
          displayAmount: 15,
          displayUnit: 'kg',
        }),
        expect.objectContaining({
          name: 'Ayam Potong',
          baseAmount: 12_500,
          baseUnit: 'gram',
          displayAmount: 12.5,
          displayUnit: 'kg',
        }),
        expect.objectContaining({
          name: 'Daun Salam',
          baseAmount: 100,
          baseUnit: 'lembar',
          displayAmount: 2,
          displayUnit: 'pack',
        }),
      ]),
    );
  });

  it('supports multi-menu orders and emits recipeWarnings for menus without recipes', async () => {
    const { origin, adminToken } = await startOrdersApi();

    const response = await fetch(`${origin}/api/v1/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customerName: 'PT Nusantara',
        eventDate: '2026-12-20T02:30:00.000Z',
        eventTime: '09:30',
        deliveryAddress: 'Jl. Sudirman Kav. 10',
        items: [
          { menuId: 'menu-ayam-lengkuas', portion: 50 },
          { menuId: 'menu-rendang', portion: 30 },
          { menuId: 'menu-kerupuk-udang', portion: 80 },
        ],
      }),
    });

    expect(response.status).toBe(201);
    const payload = (await response.json()) as ApiSuccess<OrderAdminDetailDto>;
    // 50*25000 + 30*35000 + 80*5000 = 1_250_000 + 1_050_000 + 400_000 = 2_700_000
    expect(payload.data.totalAmount).toBe(2_700_000);
    expect(payload.data.totalPortions).toBe(160);
    expect(payload.data.eventTime).toBe('09:30');
    expect(payload.data.invoice?.minDpAmount).toBe(1_620_000);
    expect(payload.data.recipeWarnings).toEqual([
      {
        menuId: 'menu-kerupuk-udang',
        menuName: 'Kerupuk Udang Kaleng',
        message: 'Menu "Kerupuk Udang Kaleng" belum memiliki formulasi resep bahan baku.',
      },
    ]);
  });

  it('accepts ADMIN manual menu items, skips recipe calc with a warning, and restricts manual mode to ADMIN', async () => {
    const { origin, adminToken, staffToken } = await startOrdersApi();

    const createRes = await fetch(`${origin}/api/v1/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customerName: 'PT Menu Manual',
        eventDate: '2026-12-21T03:00:00.000Z',
        deliveryAddress: 'Jl. Manual No. 2',
        items: [
          { menuId: 'menu-ayam-lengkuas', portion: 5 },
          {
            menuId: null,
            menuName: '  Nasi Liwet Spesial  ',
            unitPrice: 45_000,
            portion: 10,
            notes: 'Tanpa sambal',
          },
        ],
      }),
    });

    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as ApiSuccess<OrderAdminDetailDto>;
    // 5 * 25_000 + 10 * 45_000 = 125_000 + 450_000 = 575_000
    expect(created.data.totalAmount).toBe(575_000);
    expect(created.data.invoice?.totalAmount).toBe(575_000);
    expect(created.data.items).toEqual([
      expect.objectContaining({
        menuId: 'menu-ayam-lengkuas',
        menuName: 'Nasi Box Ayam Goreng Lengkuas',
        unitPrice: 25_000,
        portion: 5,
        subtotal: 125_000,
      }),
      expect.objectContaining({
        menuId: null,
        menuName: 'Nasi Liwet Spesial',
        unitPrice: 45_000,
        portion: 10,
        subtotal: 450_000,
        notes: 'Tanpa sambal',
      }),
    ]);
    expect(created.data.recipeWarnings).toEqual([
      {
        menuId: null,
        menuName: 'Nasi Liwet Spesial',
        message:
          'Menu manual "Nasi Liwet Spesial" tidak memiliki resep bahan baku sehingga tidak dihitung dalam kebutuhan bahan.',
      },
    ]);
    const expectedAyamIngredients = calculateOrderIngredients(
      [{ menuId: 'menu-ayam-lengkuas', portion: 5 }],
      new Map(createSampleMenus().map((menu) => [menu.id, menu])),
    ).ingredients;
    expect(created.data.ingredients).toEqual(expectedAyamIngredients);

    const staffManualRes = await fetch(`${origin}/api/v1/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${staffToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customerName: 'Ibu Staff',
        eventDate: '2026-12-21T03:00:00.000Z',
        deliveryAddress: 'Jl. Staff No. 1',
        items: [{ menuName: 'Menu Rahasia', unitPrice: 30_000, portion: 2 }],
      }),
    });
    expect(staffManualRes.status).toBe(403);

    const invalidManualRes = await fetch(`${origin}/api/v1/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customerName: 'PT Manual Invalid',
        eventDate: '2026-12-21T03:00:00.000Z',
        deliveryAddress: 'Jl. Manual No. 3',
        items: [{ menuId: null, menuName: '   ', unitPrice: -1, portion: 2 }],
      }),
    });
    expect(invalidManualRes.status).toBe(422);
    const invalidProblem = (await invalidManualRes.json()) as ProblemDetails;
    const invalidPaths = invalidProblem.errors?.map((issue) => issue.path) ?? [];
    expect(invalidPaths).toContain('items.0.menuName');
    expect(invalidPaths).toContain('items.0.unitPrice');
  });

  it('rejects client-side price manipulation (unitPrice, subtotal, totalAmount) with 422', async () => {
    const { origin, adminToken } = await startOrdersApi();

    const basePayload = {
      customerName: 'Pembeli Nakal',
      eventDate: '2026-12-15T10:00:00.000Z',
      deliveryAddress: 'Jl. Uji Harga No. 1',
      items: [{ menuId: 'menu-ayam-lengkuas', portion: 100 }],
    };

    const tamperingPayloads = [
      {
        payload: {
          ...basePayload,
          items: [{ menuId: 'menu-ayam-lengkuas', portion: 100, unitPrice: 1 }],
        },
        expectedPath: 'items.0.unitPrice',
      },
      {
        payload: {
          ...basePayload,
          items: [{ menuId: 'menu-ayam-lengkuas', portion: 100, subtotal: 100 }],
        },
        expectedPath: 'items.0.subtotal',
      },
      {
        payload: {
          ...basePayload,
          totalAmount: 100,
        },
        expectedPath: 'totalAmount',
      },
    ];

    for (const testCase of tamperingPayloads) {
      const res = await fetch(`${origin}/api/v1/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(testCase.payload),
      });

      expect(res.status).toBe(422);
      const problem = (await res.json()) as ProblemDetails;
      expect(problem.errors?.some((issue) => issue.path === testCase.expectedPath)).toBe(true);
    }
  });

  it('rejects invalid inputs (422) and unknown menu/customer (404)', async () => {
    const { origin, adminToken } = await startOrdersApi();

    const postOrder = (body: unknown) =>
      fetch(`${origin}/api/v1/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

    // Empty items
    const emptyItemsRes = await postOrder({
      customerName: 'Ibu A',
      eventDate: '2026-12-15T10:00:00.000Z',
      deliveryAddress: 'Jl. A',
      items: [],
    });
    expect(emptyItemsRes.status).toBe(422);

    // Invalid portions (0, negative, float, string)
    for (const badPortion of [0, -10, 12.5, '100']) {
      const res = await postOrder({
        customerName: 'Ibu A',
        eventDate: '2026-12-15T10:00:00.000Z',
        deliveryAddress: 'Jl. A',
        items: [{ menuId: 'menu-ayam-lengkuas', portion: badPortion }],
      });
      expect(res.status).toBe(422);
    }

    // Past eventDate
    const pastRes = await postOrder({
      customerName: 'Ibu A',
      eventDate: '2026-12-01T10:00:00.000Z',
      deliveryAddress: 'Jl. A',
      items: [{ menuId: 'menu-ayam-lengkuas', portion: 10 }],
    });
    expect(pastRes.status).toBe(422);
    const pastProblem = (await pastRes.json()) as ProblemDetails;
    expect(pastProblem.errors?.[0]?.path).toBe('eventDate');

    // Invalid calendar date and invalid eventTime
    const invalidCalendarRes = await postOrder({
      customerName: 'Ibu A',
      eventDate: '2026-02-30T10:00:00.000Z',
      deliveryAddress: 'Jl. A',
      items: [{ menuId: 'menu-ayam-lengkuas', portion: 10 }],
    });
    expect(invalidCalendarRes.status).toBe(422);

    const invalidTimeRes = await postOrder({
      customerName: 'Ibu A',
      eventDate: '2026-12-15T10:00:00.000Z',
      eventTime: '25:99',
      deliveryAddress: 'Jl. A',
      items: [{ menuId: 'menu-ayam-lengkuas', portion: 10 }],
    });
    expect(invalidTimeRes.status).toBe(422);

    // Invalid phone format
    const invalidPhoneRes = await postOrder({
      customerName: 'Ibu A',
      customerPhone: 'abc-invalid',
      eventDate: '2026-12-15T10:00:00.000Z',
      deliveryAddress: 'Jl. A',
      items: [{ menuId: 'menu-ayam-lengkuas', portion: 10 }],
    });
    expect(invalidPhoneRes.status).toBe(422);

    // Inactive menu -> 422
    const inactiveMenuRes = await postOrder({
      customerName: 'Ibu A',
      eventDate: '2026-12-15T10:00:00.000Z',
      deliveryAddress: 'Jl. A',
      items: [{ menuId: 'menu-nonaktif', portion: 10 }],
    });
    expect(inactiveMenuRes.status).toBe(422);

    // Unknown menuId -> 404
    const missingMenuRes = await postOrder({
      customerName: 'Ibu A',
      eventDate: '2026-12-15T10:00:00.000Z',
      deliveryAddress: 'Jl. A',
      items: [{ menuId: 'menu-tidak-ada', portion: 10 }],
    });
    expect(missingMenuRes.status).toBe(404);

    // Unknown customerId -> 404
    const missingCustRes = await postOrder({
      customerId: 'cust-missing',
      customerName: 'Ibu A',
      eventDate: '2026-12-15T10:00:00.000Z',
      deliveryAddress: 'Jl. A',
      items: [{ menuId: 'menu-ayam-lengkuas', portion: 10 }],
    });
    expect(missingCustRes.status).toBe(404);

    // Non-existent order ID -> 404
    const missingOrderRes = await fetch(`${origin}/api/v1/orders/ord_not_found`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(missingOrderRes.status).toBe(404);

    // Invalid query parameters on list & schedule -> 422
    for (const invalidQuery of [
      '/api/v1/orders?page=0',
      '/api/v1/orders?limit=999',
      '/api/v1/orders?dateFrom=2026-02-30',
      '/api/v1/orders?dateTo=not-a-date',
      '/api/v1/orders/schedule?status=UNKNOWN',
      '/api/v1/orders/bad!id',
    ]) {
      const badQueryRes = await fetch(`${origin}${invalidQuery}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(badQueryRes.status).toBe(422);
    }

    // PATCH on non-existent order -> 404
    const patchMissing = await fetch(`${origin}/api/v1/orders/ord_not_found`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ notes: 'Test' }),
    });
    expect(patchMissing.status).toBe(404);

    // PATCH status on non-existent order -> 404
    const statusMissing = await fetch(`${origin}/api/v1/orders/ord_not_found/status`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'CANCELLED' }),
    });
    expect(statusMissing.status).toBe(404);
  });

  it('rejects PostgreSQL INT4 overflow on item subtotal and order totalAmount with 422 (path items)', async () => {
    const { origin, adminToken } = await startOrdersApi();

    const postOrder = (items: ReadonlyArray<{ menuId: string; portion: number }>) =>
      fetch(`${origin}/api/v1/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          customerName: 'Pesanan Raksasa',
          eventDate: '2026-12-20T10:00:00.000Z',
          deliveryAddress: 'Jl. Besar No. 1',
          items,
        }),
      });

    // Single item subtotal: 35_000 * 70_000 = 2_450_000_000 > MAX_PG_INT4 (2_147_483_647)
    const subtotalOverflowRes = await postOrder([{ menuId: 'menu-rendang', portion: 70_000 }]);
    expect(subtotalOverflowRes.status).toBe(422);
    const subtotalProblem = (await subtotalOverflowRes.json()) as ProblemDetails;
    expect(subtotalProblem.errors?.[0]?.path).toBe('items');

    // Multi-item totalAmount: 2 * (35_000 * 40_000) = 2_800_000_000 > MAX_PG_INT4
    const totalOverflowRes = await postOrder([
      { menuId: 'menu-rendang', portion: 40_000 },
      { menuId: 'menu-rendang', portion: 40_000 },
    ]);
    expect(totalOverflowRes.status).toBe(422);
    const totalProblem = (await totalOverflowRes.json()) as ProblemDetails;
    expect(totalProblem.errors?.[0]?.path).toBe('items');
  });
});

// -----------------------------------------------------------------------------
// 4. List, Schedule, Filters, Sorting, RBAC Projections
// -----------------------------------------------------------------------------

describe('orders list, production schedule, and RBAC projection', () => {
  it('filters, sorts, paginates /orders and /orders/schedule and rejects dateFrom > dateTo', async () => {
    const { origin, adminToken, staffToken, ordersRepo } = await startOrdersApi();

    const create = async (
      customerName: string,
      eventDate: string,
      menuId = 'menu-ayam-lengkuas',
    ) => {
      const res = await fetch(`${origin}/api/v1/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          customerName,
          eventDate,
          deliveryAddress: `Alamat ${customerName}`,
          items: [{ menuId, portion: 50 }],
        }),
      });
      const body = (await res.json()) as ApiSuccess<OrderAdminDetailDto>;
      return body.data;
    };

    const ordLate = await create('Kantor Gamma', '2026-12-25T05:00:00.000Z');
    const ordEarly = await create('Ibu Alpha', '2026-12-10T03:00:00.000Z');
    const ordMid = await create('Yayasan Beta', '2026-12-15T04:00:00.000Z');
    const ordDone = await create('Alumni Delta', '2026-12-09T02:00:00.000Z');
    ordersRepo.setOrderStatusDirect(ordLate.id, 'CANCELLED');
    ordersRepo.setOrderStatusDirect(ordMid.id, 'CONFIRMED');
    ordersRepo.setOrderStatusDirect(ordDone.id, 'DELIVERED');

    // List sorted by eventDate asc
    const listAscRes = await fetch(
      `${origin}/api/v1/orders?sortBy=eventDate&sortOrder=asc&page=1&limit=2`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    expect(listAscRes.status).toBe(200);
    const listAsc = (await listAscRes.json()) as ApiSuccess<OrderAdminSummaryDto[]>;
    expect(listAsc.data.map((o) => o.id)).toEqual([ordDone.id, ordEarly.id]);
    expect(listAsc.meta.pagination).toEqual({ page: 1, limit: 2, total: 4, totalPages: 2 });

    // Filter by status & search
    const filteredRes = await fetch(`${origin}/api/v1/orders?status=CONFIRMED&search=beta`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(filteredRes.status).toBe(200);
    const filtered = (await filteredRes.json()) as ApiSuccess<OrderAdminSummaryDto[]>;
    expect(filtered.data.map((o) => o.id)).toEqual([ordMid.id]);

    // Filter by dateFrom & dateTo
    const dateRangeRes = await fetch(
      `${origin}/api/v1/orders?dateFrom=2026-12-11&dateTo=2026-12-20`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    expect(dateRangeRes.status).toBe(200);
    const dateRange = (await dateRangeRes.json()) as ApiSuccess<OrderAdminSummaryDto[]>;
    expect(dateRange.data.map((o) => o.id)).toEqual([ordMid.id]);

    // Schedule excludes CANCELLED and DELIVERED by default and sorts nearest active eventDate first
    const scheduleRes = await fetch(`${origin}/api/v1/orders/schedule`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(scheduleRes.status).toBe(200);
    const schedule = (await scheduleRes.json()) as ApiSuccess<OrderScheduleAdminItemDto[]>;
    expect(schedule.data.map((o) => o.id)).toEqual([ordEarly.id, ordMid.id]);

    // Schedule with explicit status=DELIVERED still returns delivered items
    const scheduleDeliveredRes = await fetch(`${origin}/api/v1/orders/schedule?status=DELIVERED`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(scheduleDeliveredRes.status).toBe(200);
    const scheduleDelivered = (await scheduleDeliveredRes.json()) as ApiSuccess<
      OrderScheduleAdminItemDto[]
    >;
    expect(scheduleDelivered.data.map((o) => o.id)).toEqual([ordDone.id]);

    // Schedule with includeCancelled=true includes CANCELLED & DELIVERED
    const scheduleAllRes = await fetch(`${origin}/api/v1/orders/schedule?includeCancelled=true`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(scheduleAllRes.status).toBe(200);
    const scheduleAll = (await scheduleAllRes.json()) as ApiSuccess<OrderScheduleAdminItemDto[]>;
    expect(scheduleAll.data.map((o) => o.id)).toEqual([
      ordDone.id,
      ordEarly.id,
      ordMid.id,
      ordLate.id,
    ]);

    // dateFrom > dateTo -> 422 on both /orders and /orders/schedule
    for (const path of [
      '/api/v1/orders?dateFrom=2026-12-20&dateTo=2026-12-10',
      '/api/v1/orders/schedule?dateFrom=2026-12-20&dateTo=2026-12-10',
    ]) {
      const badRangeRes = await fetch(`${origin}${path}`, {
        headers: { Authorization: `Bearer ${staffToken}` },
      });
      expect(badRangeRes.status).toBe(422);
      const problem = (await badRangeRes.json()) as ProblemDetails;
      expect(problem.errors?.[0]?.path).toBe('dateFrom');
    }
  });

  it('enforces RBAC projection: STAFF receives operational details + invoice status without monetary figures', async () => {
    const { origin, adminToken, staffToken } = await startOrdersApi();

    // STAFF creates an order
    const createRes = await fetch(`${origin}/api/v1/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${staffToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customerName: 'Ibu Dewi',
        eventDate: '2026-12-18T05:00:00.000Z',
        deliveryAddress: 'Jl. Mawar No. 8',
        items: [{ menuId: 'menu-ayam-lengkuas', portion: 40 }],
      }),
    });

    expect(createRes.status).toBe(201);
    const staffCreated = (await createRes.json()) as ApiSuccess<OrderStaffDetailDto>;
    const orderId = staffCreated.data.id;

    // Verify STAFF detail omits all monetary fields
    expect('totalAmount' in staffCreated.data).toBe(false);
    expect(staffCreated.data.totalPortions).toBe(40);
    expect(staffCreated.data.ingredients.length).toBeGreaterThan(0);
    expect(staffCreated.data.invoice).toEqual({
      id: expect.any(String),
      invoiceNumber: expect.stringMatching(/^INV-202612-[0-9A-F]{4}$/),
      paymentStatus: 'UNPAID',
    });
    expect('unitPrice' in staffCreated.data.items[0]!).toBe(false);
    expect('subtotal' in staffCreated.data.items[0]!).toBe(false);

    // Verify STAFF list summary omits monetary fields
    const staffListRes = await fetch(`${origin}/api/v1/orders`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    const staffList = (await staffListRes.json()) as ApiSuccess<OrderStaffSummaryDto[]>;
    expect('totalAmount' in staffList.data[0]!).toBe(false);
    expect(Object.keys(staffList.data[0]!.invoice!).sort()).toEqual([
      'id',
      'invoiceNumber',
      'paymentStatus',
    ]);

    // Verify STAFF schedule omits monetary fields
    const staffSchedRes = await fetch(`${origin}/api/v1/orders/schedule`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    const staffSched = (await staffSchedRes.json()) as ApiSuccess<OrderScheduleStaffItemDto[]>;
    expect('totalAmount' in staffSched.data[0]!).toBe(false);
    expect('unitPrice' in staffSched.data[0]!.items[0]!).toBe(false);
    expect(Object.keys(staffSched.data[0]!.invoice!).sort()).toEqual([
      'id',
      'invoiceNumber',
      'paymentStatus',
    ]);

    // Verify ADMIN detail sees full monetary fields on the exact same order
    const adminDetailRes = await fetch(`${origin}/api/v1/orders/${orderId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const adminDetail = (await adminDetailRes.json()) as ApiSuccess<OrderAdminDetailDto>;
    expect(adminDetail.data.totalAmount).toBe(1_000_000);
    expect(adminDetail.data.items[0]?.unitPrice).toBe(25_000);
    expect(adminDetail.data.items[0]?.subtotal).toBe(1_000_000);
    expect(adminDetail.data.invoice?.minDpAmount).toBe(600_000);
    expect(adminDetail.data.invoice?.remainingBalance).toBe(1_000_000);
  });
});

// -----------------------------------------------------------------------------
// 5. Draft Editing, Invoice Sync, and State Machine Transitions
// -----------------------------------------------------------------------------

describe('orders DRAFT editing and state machine transitions', () => {
  it('updates DRAFT order atomically, synchronizes Invoice totals, and guards non-DRAFT / paidAmount > 0 with 409', async () => {
    const { origin, adminToken, ordersRepo } = await startOrdersApi();

    const createRes = await fetch(`${origin}/api/v1/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customerName: 'Ibu Awal',
        eventDate: '2026-12-18T05:00:00.000Z',
        deliveryAddress: 'Jl. Lama No. 1',
        items: [{ menuId: 'menu-ayam-lengkuas', portion: 50 }],
      }),
    });
    const created = (await createRes.json()) as ApiSuccess<OrderAdminDetailDto>;
    const orderId = created.data.id;
    expect(created.data.totalAmount).toBe(1_250_000);
    expect(created.data.invoice?.minDpAmount).toBe(750_000);

    // Empty PATCH body -> 422
    const emptyPatch = await fetch(`${origin}/api/v1/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    expect(emptyPatch.status).toBe(422);

    // Valid DRAFT edit changing items, customerName, eventDate -> syncs Invoice totals & dueDate
    const patchRes = await fetch(`${origin}/api/v1/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customerId: 'cust-01',
        customerName: 'Ibu Baru',
        customerPhone: '+6281299990000',
        eventDate: '2026-12-22T02:00:00.000Z',
        deliveryAddress: 'Jl. Baru No. 2',
        notes: 'Catatan diperbarui',
        items: [{ menuId: 'menu-rendang', portion: 100 }],
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as ApiSuccess<OrderAdminDetailDto>;
    expect(patched.data.customerId).toBe('cust-01');
    expect(patched.data.customerName).toBe('Ibu Baru');
    expect(patched.data.eventTime).toBe('09:00');
    expect(patched.data.totalAmount).toBe(3_500_000);
    expect(patched.data.invoice?.totalAmount).toBe(3_500_000);
    expect(patched.data.invoice?.minDpAmount).toBe(2_100_000);
    expect(patched.data.invoice?.dueDate).toBe('2026-12-22T02:00:00.000Z');

    // Valid DRAFT edit updating only eventDate -> syncs invoice.dueDate without touching totals
    const patchDateOnly = await fetch(`${origin}/api/v1/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ eventDate: '2026-12-28T04:30:00.000Z' }),
    });
    expect(patchDateOnly.status).toBe(200);
    const patchedDate = (await patchDateOnly.json()) as ApiSuccess<OrderAdminDetailDto>;
    expect(patchedDate.data.eventDate).toBe('2026-12-28T04:30:00.000Z');
    expect(patchedDate.data.eventTime).toBe('11:30');
    expect(patchedDate.data.invoice?.dueDate).toBe('2026-12-28T04:30:00.000Z');
    expect(patchedDate.data.invoice?.totalAmount).toBe(3_500_000);

    // Anti-tampering pricing (unitPrice/subtotal/totalAmount) & inactive menu on PATCH -> 422
    for (const badPatch of [
      {
        payload: { items: [{ menuId: 'menu-ayam-lengkuas', portion: 10, unitPrice: 1 }] },
        expectedPath: 'items.0.unitPrice',
      },
      {
        payload: { items: [{ menuId: 'menu-ayam-lengkuas', portion: 10, subtotal: 10 }] },
        expectedPath: 'items.0.subtotal',
      },
      {
        payload: { totalAmount: 10 },
        expectedPath: 'totalAmount',
      },
      {
        payload: { items: [{ menuId: 'menu-nonaktif', portion: 10 }] },
        expectedPath: 'items.0.menuId',
      },
    ]) {
      const tamperedPatch = await fetch(`${origin}/api/v1/orders/${orderId}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(badPatch.payload),
      });
      expect(tamperedPatch.status).toBe(422);
      const problem = (await tamperedPatch.json()) as ProblemDetails;
      expect(problem.errors?.some((issue) => issue.path === badPatch.expectedPath)).toBe(true);
    }

    // Valid DRAFT edit updating only eventTime and clearing notes
    const patchTimeOnly = await fetch(`${origin}/api/v1/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ eventTime: '11:45', notes: null }),
    });
    expect(patchTimeOnly.status).toBe(200);
    const patchedTime = (await patchTimeOnly.json()) as ApiSuccess<OrderAdminDetailDto>;
    expect(patchedTime.data.eventTime).toBe('11:45');
    expect(patchedTime.data.notes).toBeNull();

    // PATCH with unknown customerId -> 404
    const patchUnknownCust = await fetch(`${origin}/api/v1/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ customerId: 'cust-unknown' }),
    });
    expect(patchUnknownCust.status).toBe(404);

    // Guard 409 when paidAmount > 0 on DRAFT
    ordersRepo.setPaymentState(orderId, 500_000, 'PARTIALLY_PAID');
    const paidPatch = await fetch(`${origin}/api/v1/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ notes: 'Ubah setelah ada bayar' }),
    });
    expect(paidPatch.status).toBe(409);

    // Guard 409 when status !== DRAFT
    ordersRepo.setPaymentState(orderId, 0, 'UNPAID');
    ordersRepo.setOrderStatusDirect(orderId, 'CONFIRMED');
    const confirmedPatch = await fetch(`${origin}/api/v1/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ notes: 'Ubah setelah confirmed' }),
    });
    expect(confirmedPatch.status).toBe(409);
  });

  it('allows STAFF to update deliveryAddress on a DRAFT order containing manual items when items are omitted', async () => {
    const { origin, adminToken, staffToken } = await startOrdersApi();

    const createRes = await fetch(`${origin}/api/v1/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customerName: 'Pak Budi',
        eventDate: '2026-12-18T05:00:00.000Z',
        deliveryAddress: 'Jl. Lama No. 10',
        items: [
          {
            menuId: null,
            menuName: 'Nasi Liwet Spesial',
            unitPrice: 35_000,
            portion: 40,
            notes: 'Sambal dipisah',
          },
        ],
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as ApiSuccess<OrderAdminDetailDto>;
    const orderId = created.data.id;

    // STAFF updates deliveryAddress without sending items -> 200 OK
    const staffPatch = await fetch(`${origin}/api/v1/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${staffToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        deliveryAddress: 'Jl. Alamat Baru No. 88, Bandung',
      }),
    });
    expect(staffPatch.status).toBe(200);
    const staffUpdated = (await staffPatch.json()) as ApiSuccess<OrderStaffDetailDto>;
    expect(staffUpdated.data.deliveryAddress).toBe('Jl. Alamat Baru No. 88, Bandung');
    expect(staffUpdated.data.items).toHaveLength(1);
    expect(staffUpdated.data.items[0]?.menuId).toBeNull();
    expect(staffUpdated.data.items[0]?.menuName).toBe('Nasi Liwet Spesial');
    expect(staffUpdated.data.items[0]?.portion).toBe(40);
    expect('unitPrice' in (staffUpdated.data.items[0] ?? {})).toBe(false);

    // STAFF sending manual items in PATCH -> still 403
    const staffManualItemsPatch = await fetch(`${origin}/api/v1/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${staffToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        deliveryAddress: 'Jl. Alamat Baru No. 99',
        items: [
          {
            menuId: null,
            menuName: 'Nasi Liwet Spesial',
            unitPrice: 35_000,
            portion: 40,
          },
        ],
      }),
    });
    expect(staffManualItemsPatch.status).toBe(403);
  });

  it('enforces full state machine, DP confirmation requirement, ADMIN override policy, and STAFF 403 guards', async () => {
    // Part A: default config (allowAdminConfirmWithoutDp = false)
    const { origin, adminToken, staffToken, ordersRepo } = await startOrdersApi();

    const createDraft = async () => {
      const res = await fetch(`${origin}/api/v1/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          customerName: 'Pelanggan State Machine',
          eventDate: '2026-12-20T05:00:00.000Z',
          deliveryAddress: 'Jl. Produksi No. 1',
          items: [{ menuId: 'menu-ayam-lengkuas', portion: 100 }],
        }),
      });
      return ((await res.json()) as ApiSuccess<OrderAdminDetailDto>).data;
    };

    const patchStatus = (id: string, token: string, body: unknown) =>
      fetch(`${origin}/api/v1/orders/${id}/status`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

    const order1 = await createDraft();

    // DRAFT -> CONFIRMED without DP -> 409
    expect((await patchStatus(order1.id, adminToken, { status: 'CONFIRMED' })).status).toBe(409);

    // DRAFT -> CONFIRMED with allowWithoutDp by STAFF -> 403
    expect(
      (
        await patchStatus(order1.id, staffToken, {
          status: 'CONFIRMED',
          allowWithoutDp: true,
          reason: 'Pelanggan langganan tetap',
        })
      ).status,
    ).toBe(403);

    // DRAFT -> CONFIRMED with allowWithoutDp by ADMIN when config disabled -> 409
    expect(
      (
        await patchStatus(order1.id, adminToken, {
          status: 'CONFIRMED',
          allowWithoutDp: true,
          reason: 'Pelanggan langganan tetap',
        })
      ).status,
    ).toBe(409);

    // Invalid skip DRAFT -> IN_PREPARATION -> 409
    expect((await patchStatus(order1.id, adminToken, { status: 'IN_PREPARATION' })).status).toBe(
      409,
    );

    // Record DP >= 60% (1_500_000) -> DRAFT -> CONFIRMED succeeds!
    ordersRepo.setPaymentState(order1.id, 1_500_000, 'PARTIALLY_PAID');
    const confirmRes = await patchStatus(order1.id, staffToken, { status: 'CONFIRMED' });
    expect(confirmRes.status).toBe(200);

    // Same status CONFIRMED -> CONFIRMED -> 409
    expect((await patchStatus(order1.id, staffToken, { status: 'CONFIRMED' })).status).toBe(409);

    // Cancel order with paidAmount > 0 by STAFF -> 403
    expect((await patchStatus(order1.id, staffToken, { status: 'CANCELLED' })).status).toBe(403);

    // Skip CONFIRMED -> READY -> 409
    expect((await patchStatus(order1.id, staffToken, { status: 'READY' })).status).toBe(409);

    // Happy chain: CONFIRMED -> IN_PREPARATION -> READY -> DELIVERED
    expect((await patchStatus(order1.id, staffToken, { status: 'IN_PREPARATION' })).status).toBe(
      200,
    );
    expect((await patchStatus(order1.id, staffToken, { status: 'READY' })).status).toBe(200);
    expect((await patchStatus(order1.id, staffToken, { status: 'DELIVERED' })).status).toBe(200);

    // Final DELIVERED is locked -> 409
    expect((await patchStatus(order1.id, adminToken, { status: 'CANCELLED' })).status).toBe(409);

    // Cancel unpaid DRAFT by STAFF -> 200, then CANCELLED is locked -> 409
    const order2 = await createDraft();
    expect((await patchStatus(order2.id, staffToken, { status: 'CANCELLED' })).status).toBe(200);
    expect((await patchStatus(order2.id, adminToken, { status: 'DRAFT' })).status).toBe(409);

    // Cancel paid order by ADMIN -> 200 with reason recorded
    const order3 = await createDraft();
    ordersRepo.setPaymentState(order3.id, 1_500_000, 'PARTIALLY_PAID');
    const adminCancelRes = await patchStatus(order3.id, adminToken, {
      status: 'CANCELLED',
      reason: 'Acara dibatalkan oleh pemesan',
    });
    expect(adminCancelRes.status).toBe(200);
    const cancelledBody = (await adminCancelRes.json()) as ApiSuccess<OrderAdminDetailDto>;
    expect(cancelledBody.data.status).toBe('CANCELLED');
    expect(cancelledBody.data.notes).toContain('Acara dibatalkan oleh pemesan');
  });

  it('allows ADMIN override DRAFT -> CONFIRMED without DP when config enabled + reason provided', async () => {
    const { origin, adminToken } = await startOrdersApi({
      ordersConfig: { allowAdminConfirmWithoutDp: true },
    });

    const createRes = await fetch(`${origin}/api/v1/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customerName: 'Instansi VIP',
        eventDate: '2026-12-20T05:00:00.000Z',
        deliveryAddress: 'Jl. Protokol No. 9',
        notes: 'Catatan awal',
        items: [{ menuId: 'menu-ayam-lengkuas', portion: 50 }],
      }),
    });
    const created = (await createRes.json()) as ApiSuccess<OrderAdminDetailDto>;

    // Missing reason -> 422
    const missingReason = await fetch(`${origin}/api/v1/orders/${created.data.id}/status`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        status: 'CONFIRMED',
        allowWithoutDp: true,
      }),
    });
    expect(missingReason.status).toBe(422);

    // With valid reason -> 200 CONFIRMED and note appended
    const overrideRes = await fetch(`${origin}/api/v1/orders/${created.data.id}/status`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        status: 'CONFIRMED',
        allowWithoutDp: true,
        reason: 'Disetujui pengelola untuk instansi pemerintah',
      }),
    });
    expect(overrideRes.status).toBe(200);
    const confirmed = (await overrideRes.json()) as ApiSuccess<OrderAdminDetailDto>;
    expect(confirmed.data.status).toBe('CONFIRMED');
    expect(confirmed.data.notes).toContain('Catatan awal');
    expect(confirmed.data.notes).toContain('Disetujui pengelola untuk instansi pemerintah');
  });
});

// -----------------------------------------------------------------------------
// 6. PrismaOrdersRepository Unit Tests
// -----------------------------------------------------------------------------

describe('PrismaOrdersRepository', () => {
  const sampleOrderRecord: OrderRecord = {
    id: 'ord_prisma_01',
    orderNumber: 'ORD-202612-ABCD',
    customerId: null,
    customerName: 'Ibu Prisma',
    customerPhone: '081234567890',
    eventDate: new Date('2026-12-20T05:00:00.000Z'),
    eventTime: '12:00',
    deliveryAddress: 'Jl. Prisma No. 1',
    notes: null,
    status: 'DRAFT',
    totalAmount: 250_000,
    isSynthetic: false,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    items: [],
    invoice: null,
  };

  it('handles findMenusWithRecipesByIds and customerExists', async () => {
    const repo = new PrismaOrdersRepository();
    expect(await repo.findMenusWithRecipesByIds([])).toEqual([]);
    expect(mockPrismaDb.menu.findMany).not.toHaveBeenCalled();

    mockPrismaDb.menu.findMany.mockResolvedValueOnce([]);
    await repo.findMenusWithRecipesByIds(['menu-1', 'menu-1']);
    expect(mockPrismaDb.menu.findMany).toHaveBeenCalledTimes(1);

    mockPrismaDb.customer.findUnique.mockResolvedValueOnce({ id: 'cust-1' });
    expect(await repo.customerExists('cust-1')).toBe(true);

    mockPrismaDb.customer.findUnique.mockResolvedValueOnce(null);
    expect(await repo.customerExists('cust-missing')).toBe(false);
  });

  it('retries createOrderWithInvoice up to 3 times on P2002 and throws 409 if exhausted', async () => {
    const repo = new PrismaOrdersRepository();
    const createInput: CreateOrderRecordInput = {
      customerId: null,
      customerName: 'Ibu Prisma',
      customerPhone: '081234567890',
      eventDate: new Date('2026-12-20T05:00:00.000Z'),
      eventTime: '12:00',
      deliveryAddress: 'Jl. Prisma No. 1',
      notes: null,
      totalAmount: 250_000,
      items: [
        {
          menuId: 'menu-1',
          menuName: 'Menu 1',
          unitPrice: 25_000,
          portion: 10,
          subtotal: 250_000,
          notes: null,
        },
      ],
      invoice: {
        totalAmount: 250_000,
        minDpPercentage: 0.6,
        minDpAmount: 150_000,
        issuedAt: FIXED_NOW,
        dueDate: new Date('2026-12-20T05:00:00.000Z'),
      },
    };

    const p2002 = Object.assign(new Error('Unique constraint'), { code: 'P2002' });

    // Succeeds on 2nd attempt
    mockPrismaTx.order.create.mockRejectedValueOnce(p2002).mockResolvedValueOnce(sampleOrderRecord);
    const created = await repo.createOrderWithInvoice(createInput);
    expect(created.id).toBe('ord_prisma_01');
    expect(mockPrismaTx.order.create).toHaveBeenCalledTimes(2);

    // Exhausts all 3 attempts -> 409 Conflict
    mockPrismaTx.order.create.mockRejectedValue(p2002);
    await expect(repo.createOrderWithInvoice(createInput)).rejects.toMatchObject({ status: 409 });

    // Non-P2002 error rethrows immediately
    mockPrismaTx.order.create.mockReset();
    mockPrismaTx.order.create.mockRejectedValueOnce(new Error('DB connection lost'));
    await expect(repo.createOrderWithInvoice(createInput)).rejects.toThrow('DB connection lost');
  });

  it('handles findOrderById, listOrders filters/sorts, updateDraftOrder, and updateOrderStatus', async () => {
    const repo = new PrismaOrdersRepository();

    mockPrismaDb.order.findUnique.mockResolvedValueOnce(sampleOrderRecord);
    expect((await repo.findOrderById('ord_prisma_01'))?.id).toBe('ord_prisma_01');

    mockPrismaDb.order.findMany.mockResolvedValue([sampleOrderRecord]);
    mockPrismaDb.order.count.mockResolvedValue(1);

    const listed1 = await repo.listOrders({
      offset: 0,
      limit: 20,
      status: 'DRAFT',
      dateFrom: new Date('2026-12-01T00:00:00.000Z'),
      dateTo: new Date('2026-12-31T23:59:59.999Z'),
      search: 'Prisma',
      sortBy: 'eventDate',
      sortOrder: 'asc',
    });
    expect(listed1.total).toBe(1);

    await repo.listOrders({
      offset: 0,
      limit: 10,
      excludeStatuses: ['CANCELLED'],
      sortBy: 'updatedAt',
      sortOrder: 'desc',
    });
    await repo.listOrders({
      offset: 0,
      limit: 10,
      sortBy: 'orderNumber',
      sortOrder: 'asc',
    });
    await repo.listOrders({
      offset: 0,
      limit: 10,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });

    // updateDraftOrder with items + invoiceSync (including dueDate) + customer connect/disconnect
    mockPrismaTx.order.findUnique.mockResolvedValue({
      id: 'ord_prisma_01',
      status: 'DRAFT',
      invoice: { paidAmount: 0 },
    });
    mockPrismaTx.order.updateMany.mockResolvedValue({ count: 1 });
    mockPrismaTx.orderItem.deleteMany.mockResolvedValue({ count: 1 });
    mockPrismaTx.orderItem.createMany.mockResolvedValue({ count: 1 });
    mockPrismaTx.invoice.updateMany.mockResolvedValue({ count: 1 });
    mockPrismaTx.order.findUniqueOrThrow.mockResolvedValue(sampleOrderRecord);

    const newEventDate = new Date('2026-12-25T05:00:00.000Z');
    const updatedDraft = await repo.updateDraftOrder('ord_prisma_01', {
      customerId: 'cust-01',
      customerName: 'Updated Name',
      customerPhone: '081200000000',
      eventDate: newEventDate,
      eventTime: '12:00',
      deliveryAddress: 'Jl. Baru',
      notes: 'Catatan',
      totalAmount: 300_000,
      items: [
        {
          menuId: 'menu-1',
          menuName: 'Menu 1',
          unitPrice: 30_000,
          portion: 10,
          subtotal: 300_000,
          notes: null,
        },
      ],
      invoiceSync: {
        totalAmount: 300_000,
        minDpPercentage: 0.6,
        minDpAmount: 180_000,
        dueDate: newEventDate,
      },
    });
    expect(updatedDraft.id).toBe('ord_prisma_01');
    expect(mockPrismaTx.order.updateMany).toHaveBeenCalledTimes(1);
    expect(mockPrismaTx.orderItem.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockPrismaTx.orderItem.createMany).toHaveBeenCalledTimes(1);
    expect(mockPrismaTx.invoice.updateMany).toHaveBeenCalledWith({
      where: { orderId: 'ord_prisma_01', paidAmount: 0 },
      data: {
        totalAmount: 300_000,
        minDpPercentage: 0.6,
        minDpAmount: 180_000,
        dueDate: newEventDate,
      },
    });

    // Disconnect customer
    await repo.updateDraftOrder('ord_prisma_01', { customerId: null });

    // TOCTOU / concurrent guards on updateDraftOrder
    mockPrismaTx.order.findUnique.mockResolvedValueOnce(null);
    await expect(repo.updateDraftOrder('ord_missing', { customerName: 'X' })).rejects.toMatchObject(
      { status: 404 },
    );

    mockPrismaTx.order.findUnique.mockResolvedValueOnce({
      id: 'ord_prisma_01',
      status: 'CONFIRMED',
      invoice: { paidAmount: 0 },
    });
    await expect(
      repo.updateDraftOrder('ord_prisma_01', { customerName: 'X' }),
    ).rejects.toMatchObject({ status: 409 });

    mockPrismaTx.order.findUnique.mockResolvedValueOnce({
      id: 'ord_prisma_01',
      status: 'DRAFT',
      invoice: { paidAmount: 500_000 },
    });
    await expect(
      repo.updateDraftOrder('ord_prisma_01', { customerName: 'X' }),
    ).rejects.toMatchObject({ status: 409 });

    mockPrismaTx.order.findUnique.mockResolvedValueOnce({
      id: 'ord_prisma_01',
      status: 'DRAFT',
      invoice: { paidAmount: 0 },
    });
    mockPrismaTx.order.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      repo.updateDraftOrder('ord_prisma_01', { customerName: 'X' }),
    ).rejects.toMatchObject({ status: 409 });

    // Conditional updateOrderStatus happy path
    mockPrismaTx.order.updateMany.mockResolvedValueOnce({ count: 1 });
    mockPrismaTx.order.findUniqueOrThrow.mockResolvedValueOnce({
      ...sampleOrderRecord,
      status: 'CONFIRMED',
    });
    const statusRes = await repo.updateOrderStatus('ord_prisma_01', 'DRAFT', 'CONFIRMED', 'Note');
    expect(statusRes.status).toBe('CONFIRMED');
    expect(mockPrismaTx.order.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'ord_prisma_01', status: 'DRAFT' },
      data: { status: 'CONFIRMED', notes: 'Note' },
    });

    // Concurrent status conflict on updateOrderStatus -> 409
    mockPrismaTx.order.updateMany.mockResolvedValueOnce({ count: 0 });
    mockPrismaTx.order.findUnique.mockResolvedValueOnce({
      id: 'ord_prisma_01',
      status: 'CANCELLED',
    });
    await expect(
      repo.updateOrderStatus('ord_prisma_01', 'DRAFT', 'CONFIRMED'),
    ).rejects.toMatchObject({ status: 409 });

    // Missing order on updateOrderStatus -> 404
    mockPrismaTx.order.updateMany.mockResolvedValueOnce({ count: 0 });
    mockPrismaTx.order.findUnique.mockResolvedValueOnce(null);
    await expect(repo.updateOrderStatus('ord_missing', 'DRAFT', 'CANCELLED')).rejects.toMatchObject(
      { status: 404 },
    );
  });
});

// -----------------------------------------------------------------------------
// 7. OpenAPI 3.1.0 Contract Verification
// -----------------------------------------------------------------------------

describe('orders OpenAPI 3.1.0 documentation contract', () => {
  it('registers Orders tag, all 4 paths (6 operations), BearerAuth security, and component schemas', () => {
    const doc = generateOpenApiDocument();
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.tags?.some((tag) => tag.name === 'Orders')).toBe(true);

    const ordersPath = doc.paths?.['/api/v1/orders'];
    const schedulePath = doc.paths?.['/api/v1/orders/schedule'];
    const orderByIdPath = doc.paths?.['/api/v1/orders/{id}'];
    const orderStatusPath = doc.paths?.['/api/v1/orders/{id}/status'];

    expect(ordersPath?.get?.operationId).toBe('listOrders');
    expect(ordersPath?.post?.operationId).toBe('createOrder');
    expect(schedulePath?.get?.operationId).toBe('getOrderSchedule');
    expect(orderByIdPath?.get?.operationId).toBe('getOrderById');
    expect(orderByIdPath?.patch?.operationId).toBe('updateOrder');
    expect(orderStatusPath?.patch?.operationId).toBe('updateOrderStatus');

    const operations = [
      ordersPath?.get,
      ordersPath?.post,
      schedulePath?.get,
      orderByIdPath?.get,
      orderByIdPath?.patch,
      orderStatusPath?.patch,
    ];
    for (const op of operations) {
      expect(op?.tags).toContain('Orders');
      expect(op?.security).toEqual([{ BearerAuth: [] }]);
    }

    const schemas = doc.components?.schemas ?? {};
    for (const schemaName of [
      'OrderStatus',
      'PaymentStatus',
      'IngredientRequirement',
      'RecipeWarning',
      'OrderItemInput',
      'OrderItemAdmin',
      'OrderItemStaff',
      'OrderInvoiceAdmin',
      'OrderInvoiceStaff',
      'OrderAdminSummary',
      'OrderStaffSummary',
      'OrderSummary',
      'OrderAdminDetail',
      'OrderStaffDetail',
      'OrderDetail',
      'OrderScheduleAdminItem',
      'OrderScheduleStaffItem',
      'OrderScheduleItem',
      'CreateOrderRequest',
      'UpdateOrderRequest',
      'UpdateOrderStatusRequest',
      'OrderDetailResponse',
      'ListOrdersResponse',
      'OrderScheduleResponse',
    ]) {
      expect(schemas[schemaName]).toBeDefined();
    }
  });
});
