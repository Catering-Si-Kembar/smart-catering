import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '@smart-catering/db';
import type {
  ApiSuccess,
  ForecastDemandData,
  ForecastDemandRequest,
  InsightGenerateData,
  InsightGenerateRequest,
  ProblemDetails,
} from '@smart-catering/types';
import { createApiApp } from '../../app.js';
import type { AiCallContext } from '../../integrations/ai-service/index.js';
import { createServiceUnavailableError } from '../../lib/errors.js';
import { generateOpenApiDocument } from '../../lib/openapi.js';
import {
  AuthService,
  AuthTokenManager,
  type AuthRepository,
  type UserRecord,
} from '../auth/index.js';
import {
  AnalyticsService,
  PrismaAnalyticsRepository,
  buildInsightRequest,
  computeOverview,
  computeSentimentGroup,
  median,
  percentage,
  toAnalyticsFilter,
  type AnalyticsAiClient,
  type AnalyticsFeedbackRecord,
  type AnalyticsFilter,
  type AnalyticsForecastIngredientsDto,
  type AnalyticsInsightResultDto,
  type AnalyticsMenuRecipeRecord,
  type AnalyticsOrderRecord,
  type AnalyticsOverviewDto,
  type AnalyticsRepository,
} from './index.js';
import { renderAnalyticsReportPdf } from './pdf.js';

const DEFAULT_FILTER: AnalyticsFilter = { includeSynthetic: false };
const d = (iso: string) => new Date(iso);

/**
 * Hand-checkable fixture. Valid (non-synthetic, non-DRAFT, non-CANCELLED):
 *   o1 DELIVERED  2026-12-02  Ayam 100              2.500.000  PAID     (final on time)
 *   o2 CONFIRMED  2026-12-10  Rendang 50            1.750.000  PARTIAL  paid 1.050.000
 *   o3 READY      2026-12-20  Ayam 80 + Kuning 40   3.000.000  PAID     (final late)
 *   o4 IN_PREP    2027-01-05  Ayam 50               1.250.000  no invoice -> UNPAID
 * Excluded: o5 DRAFT, o6 CANCELLED (DP 600.000 kept separately), o7 synthetic.
 */
function makeOrders(): AnalyticsOrderRecord[] {
  return [
    {
      id: 'o1',
      status: 'DELIVERED',
      eventDate: d('2026-12-02T03:00:00.000Z'),
      totalAmount: 2_500_000,
      isSynthetic: false,
      items: [{ menuId: 'm-ayam', menuName: 'Nasi Box Ayam', portion: 100, subtotal: 2_500_000 }],
      invoice: {
        totalAmount: 2_500_000,
        paidAmount: 2_500_000,
        paymentStatus: 'PAID',
        dueDate: d('2026-12-01T00:00:00.000Z'),
        payments: [
          { paymentType: 'DOWN_PAYMENT', amount: 1_500_000, paidAt: d('2026-11-25T02:00:00.000Z') },
          {
            paymentType: 'FINAL_PAYMENT',
            amount: 1_000_000,
            paidAt: d('2026-11-30T02:00:00.000Z'),
          },
        ],
      },
    },
    {
      id: 'o2',
      status: 'CONFIRMED',
      eventDate: d('2026-12-10T03:00:00.000Z'),
      totalAmount: 1_750_000,
      isSynthetic: false,
      items: [
        { menuId: 'm-rendang', menuName: 'Nasi Box Rendang', portion: 50, subtotal: 1_750_000 },
      ],
      invoice: {
        totalAmount: 1_750_000,
        paidAmount: 1_050_000,
        paymentStatus: 'PARTIALLY_PAID',
        dueDate: d('2026-12-09T00:00:00.000Z'),
        payments: [
          { paymentType: 'DOWN_PAYMENT', amount: 1_050_000, paidAt: d('2026-12-01T02:00:00.000Z') },
        ],
      },
    },
    {
      id: 'o3',
      status: 'READY',
      eventDate: d('2026-12-20T03:00:00.000Z'),
      totalAmount: 3_000_000,
      isSynthetic: false,
      items: [
        { menuId: 'm-ayam', menuName: 'Nasi Box Ayam', portion: 80, subtotal: 2_000_000 },
        { menuId: 'm-kuning', menuName: 'Nasi Kuning', portion: 40, subtotal: 1_000_000 },
      ],
      invoice: {
        totalAmount: 3_000_000,
        paidAmount: 3_000_000,
        paymentStatus: 'PAID',
        dueDate: d('2026-12-19T00:00:00.000Z'),
        payments: [
          { paymentType: 'DOWN_PAYMENT', amount: 1_800_000, paidAt: d('2026-12-10T02:00:00.000Z') },
          {
            paymentType: 'FINAL_PAYMENT',
            amount: 1_200_000,
            paidAt: d('2026-12-20T02:00:00.000Z'),
          },
        ],
      },
    },
    {
      id: 'o4',
      status: 'IN_PREPARATION',
      eventDate: d('2027-01-05T03:00:00.000Z'),
      totalAmount: 1_250_000,
      isSynthetic: false,
      items: [{ menuId: 'm-ayam', menuName: 'Nasi Box Ayam', portion: 50, subtotal: 1_250_000 }],
      invoice: null,
    },
    {
      id: 'o5',
      status: 'DRAFT',
      eventDate: d('2026-12-15T03:00:00.000Z'),
      totalAmount: 999_000,
      isSynthetic: false,
      items: [{ menuId: 'm-ayam', menuName: 'Nasi Box Ayam', portion: 40, subtotal: 999_000 }],
      invoice: null,
    },
    {
      id: 'o6',
      status: 'CANCELLED',
      eventDate: d('2026-12-12T03:00:00.000Z'),
      totalAmount: 2_000_000,
      isSynthetic: false,
      items: [{ menuId: 'm-ayam', menuName: 'Nasi Box Ayam', portion: 80, subtotal: 2_000_000 }],
      invoice: {
        totalAmount: 2_000_000,
        paidAmount: 600_000,
        paymentStatus: 'PARTIALLY_PAID',
        dueDate: null,
        payments: [
          { paymentType: 'DOWN_PAYMENT', amount: 600_000, paidAt: d('2026-12-01T02:00:00.000Z') },
        ],
      },
    },
    {
      id: 'o7',
      status: 'DELIVERED',
      eventDate: d('2026-12-05T03:00:00.000Z'),
      totalAmount: 5_000_000,
      isSynthetic: true,
      items: [{ menuId: 'm-ayam', menuName: 'Nasi Box Ayam', portion: 200, subtotal: 5_000_000 }],
      invoice: {
        totalAmount: 5_000_000,
        paidAmount: 5_000_000,
        paymentStatus: 'PAID',
        dueDate: null,
        payments: [
          {
            paymentType: 'FINAL_PAYMENT',
            amount: 5_000_000,
            paidAt: d('2026-12-01T02:00:00.000Z'),
          },
        ],
      },
    },
  ];
}

function makeFeedbacks(): AnalyticsFeedbackRecord[] {
  return [
    { sentiment: 'positive', isSynthetic: false },
    { sentiment: 'positive', isSynthetic: false },
    { sentiment: 'Positive', isSynthetic: false },
    { sentiment: 'negative', isSynthetic: false },
    { sentiment: null, isSynthetic: false },
    { sentiment: 'positive', isSynthetic: true },
    { sentiment: 'positive', isSynthetic: true },
  ];
}

class InMemoryAnalyticsRepository implements AnalyticsRepository {
  public constructor(
    private readonly orders: readonly AnalyticsOrderRecord[] = makeOrders(),
    private readonly feedbacks: readonly AnalyticsFeedbackRecord[] = makeFeedbacks(),
    private readonly menuRecipes: readonly AnalyticsMenuRecipeRecord[] = [
      {
        id: 'm-ayam',
        name: 'Nasi Box Ayam',
        isActive: true,
        recipeItems: [
          {
            ingredientId: 'ing-ayam',
            ingredientName: 'Ayam Potong',
            quantityPerPortion: 125,
            baseUnit: 'gram',
            shoppingUnit: 'kg',
            conversionFactor: 1000,
          },
          {
            ingredientId: 'ing-beras',
            ingredientName: 'Beras Putih',
            quantityPerPortion: 120,
            baseUnit: 'gram',
            shoppingUnit: 'kg',
            conversionFactor: 1000,
          },
        ],
      },
      {
        id: 'm-rendang',
        name: 'Nasi Box Rendang',
        isActive: true,
        recipeItems: [
          {
            ingredientId: 'ing-beras',
            ingredientName: 'Beras Putih',
            quantityPerPortion: 120,
            baseUnit: 'gram',
            shoppingUnit: 'kg',
            conversionFactor: 1000,
          },
          {
            ingredientId: 'ing-daging',
            ingredientName: 'Daging Sapi',
            quantityPerPortion: 100,
            baseUnit: 'gram',
            shoppingUnit: 'kg',
            conversionFactor: 1000,
          },
        ],
      },
    ],
  ) {}

  public async findOrdersForPeriod(filter: AnalyticsFilter) {
    return this.orders.filter(
      (o) =>
        (!filter.dateFrom || o.eventDate >= filter.dateFrom) &&
        (!filter.dateTo || o.eventDate <= filter.dateTo),
    );
  }

  public async findFeedbacks() {
    return this.feedbacks;
  }

  public async findMenuRecipes() {
    return this.menuRecipes;
  }
}

class StubAiClient implements AnalyticsAiClient {
  public readonly calls: Array<{ payload: InsightGenerateRequest; call?: AiCallContext }> = [];
  public readonly forecastCalls: Array<{ payload: ForecastDemandRequest; call?: AiCallContext }> =
    [];
  public failWith: Error | null = null;
  public forecastResult: ForecastDemandData | null = null;

  public async generateBusinessInsight(
    payload: InsightGenerateRequest,
    call?: AiCallContext,
  ): Promise<InsightGenerateData> {
    this.calls.push({ payload, ...(call ? { call } : {}) });
    if (this.failWith) throw this.failWith;
    return {
      period: payload.period,
      executive_summary: `Ringkasan ${payload.metrics.total_orders} pesanan.`,
      key_highlights: ['Menu ayam paling diminati.'],
      operational_recommendations: ['Siapkan stok beras lebih awal.'],
      model_used: 'stub-model',
      latency_ms: 12,
      is_fallback: false,
    };
  }

  public async forecastMenuDemand(
    payload: ForecastDemandRequest,
    call?: AiCallContext,
  ): Promise<ForecastDemandData> {
    this.forecastCalls.push({ payload, ...(call ? { call } : {}) });
    if (this.failWith) throw this.failWith;
    return (
      this.forecastResult ?? {
        modelName: 'MA-4 (direct)',
        modelVersion: '1.0.0',
        granularity: 'weekly',
        strategy: 'direct_weekly',
        horizonDays: payload.horizonDays,
        horizonWeeks: Math.max(1, Math.min(4, Math.ceil(payload.horizonDays / 7))),
        isSyntheticTrained: true,
        dataDisclaimer: 'Estimasi mingguan berbasis data historis.',
        menuTotals: [
          { menuId: 'm-ayam', totalPredictedPortions: 100 },
          { menuId: 'm-rendang', totalPredictedPortions: 50 },
          { menuId: 'm-kuning', totalPredictedPortions: 25 },
        ],
        weeklyForecast: [
          {
            weekStart: '2027-01-11',
            weekEnd: '2027-01-17',
            menuId: 'm-ayam',
            predictedPortions: 100,
          },
          {
            weekStart: '2027-01-11',
            weekEnd: '2027-01-17',
            menuId: 'm-rendang',
            predictedPortions: 50,
          },
          {
            weekStart: '2027-01-11',
            weekEnd: '2027-01-17',
            menuId: 'm-kuning',
            predictedPortions: 25,
          },
        ],
      }
    );
  }
}

class InMemoryAuthRepository implements AuthRepository {
  private readonly users = new Map<string, UserRecord>();

  public constructor(initialUsers: readonly UserRecord[] = []) {
    for (const user of initialUsers) this.users.set(user.id, user);
  }

  public async findByUsername(username: string): Promise<UserRecord | null> {
    for (const user of this.users.values()) if (user.username === username) return user;
    return null;
  }

  public async findById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  public async createUser(): Promise<UserRecord> {
    throw new Error('Not used in analytics tests');
  }

  public async listUsers(): Promise<Readonly<{ items: readonly UserRecord[]; total: number }>> {
    return { items: Array.from(this.users.values()), total: this.users.size };
  }
}

let activeServer: Server | undefined;

afterEach(async () => {
  vi.restoreAllMocks();
  if (activeServer) {
    await new Promise<void>((resolveClose) => activeServer!.close(() => resolveClose()));
    activeServer = undefined;
  }
});

async function startAnalyticsApp(aiClient = new StubAiClient()) {
  const makeUser = (id: string, username: string, role: 'ADMIN' | 'STAFF'): UserRecord =>
    Object.freeze({
      id,
      username,
      passwordHash: hashPassword('Password123!'),
      name: username,
      role,
      whatsappNumber: null,
      isActive: true,
      createdAt: d('2026-11-01T00:00:00.000Z'),
      updatedAt: d('2026-11-01T00:00:00.000Z'),
    });
  const admin = makeUser('usr_admin', 'admin', 'ADMIN');
  const staff = makeUser('usr_staff', 'staff', 'STAFF');
  const envOverride = {
    NODE_ENV: 'test',
    DOCS_ENABLED: 'true',
    AUTH_TOKEN_SECRET: 'test-analytics-token-secret-at-least-32-chars!',
  };
  const tokenManager = new AuthTokenManager({ envOverride });
  const authService = new AuthService({
    repository: new InMemoryAuthRepository([admin, staff]),
    tokenManager,
  });
  const analyticsService = new AnalyticsService({
    repository: new InMemoryAnalyticsRepository(),
    aiClient,
    now: () => d('2026-12-13T03:00:00.000Z'),
  });
  const app = createApiApp(envOverride, { authService, analyticsService });
  const origin = await new Promise<string>((resolveListening) => {
    activeServer = app.listen(0, '127.0.0.1', () => {
      const address = activeServer!.address();
      resolveListening(
        `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`,
      );
    });
  });
  const sign = (user: UserRecord) =>
    tokenManager.sign({ sub: user.id, username: user.username, role: user.role }).token;
  return { origin, adminToken: sign(admin), staffToken: sign(staff), aiClient };
}

describe('analytics KPI formulas (data/dictionary/kpi_definitions.md)', () => {
  it('computes KPI #1-#6 for valid, non-synthetic orders only', () => {
    const { kpis, dataNotice } = computeOverview(makeOrders(), [], DEFAULT_FILTER);

    expect(kpis.totalOrders).toBe(4); // o1-o4
    expect(kpis.totalPortions).toBe(320); // 100 + 50 + 120 + 50
    expect(kpis.revenue).toEqual({ orderBased: 8_500_000, cashCollected: 6_550_000 });
    expect(kpis.averagePortionsPerOrder).toEqual({ mean: 80, median: 75 });

    expect(kpis.topMenus.byOrderCount.map((m) => [m.menuId, m.orderCount, m.portions])).toEqual([
      ['m-ayam', 3, 230],
      ['m-rendang', 1, 50],
      ['m-kuning', 1, 40],
    ]);
    expect(kpis.topMenus.byPortionVolume[0]).toEqual({
      menuId: 'm-ayam',
      menuName: 'Nasi Box Ayam',
      orderCount: 3,
      portions: 230,
      revenue: 5_750_000,
    });

    expect(kpis.payment).toEqual({
      paidOrders: 2,
      partiallyPaidOrders: 1,
      unpaidOrders: 1, // o4 has no invoice
      paidOrderRate: 50,
      receivableOrderRate: 50,
      outstandingReceivables: 1_950_000, // (1.750.000 - 1.050.000) + 1.250.000
      collectionRate: 77.06, // 6.550.000 / 8.500.000
      onTimeFinalPayment: { onTime: 1, withDueDate: 2, rate: 50 },
    });
    expect(kpis.completedOrders).toBe(1);
    expect(kpis.cancelledWithPayment).toEqual({ orders: 1, amount: 600_000 });

    expect(dataNotice.syntheticOrdersInPeriod).toBe(1);
    expect(dataNotice.ordersWithoutInvoice).toBe(1);
    expect(dataNotice.includesSyntheticData).toBe(false);
    expect(dataNotice.message).toContain('1 pesanan simulasi');
  });

  it('includes synthetic orders only when asked and flags the result', () => {
    const overview = computeOverview(makeOrders(), [], { includeSynthetic: true });
    expect(overview.kpis.totalOrders).toBe(5);
    expect(overview.kpis.totalPortions).toBe(520);
    expect(overview.dataNotice.includesSyntheticData).toBe(true);
    expect(overview.dataNotice.message).toContain('data simulasi');
  });

  it('narrows by order status and payment status without ever counting DRAFT or CANCELLED', () => {
    expect(
      computeOverview(makeOrders(), [], { includeSynthetic: false, status: 'DELIVERED' }).kpis
        .totalOrders,
    ).toBe(1);
    const unpaid = computeOverview(makeOrders(), [], {
      includeSynthetic: false,
      paymentStatus: 'UNPAID',
    });
    expect(unpaid.kpis.totalOrders).toBe(1);
    expect(unpaid.kpis.payment.outstandingReceivables).toBe(1_250_000);
  });

  it('buckets the trend by event month', () => {
    expect(computeOverview(makeOrders(), [], DEFAULT_FILTER).trend).toEqual([
      { period: '2026-12', orders: 3, portions: 270, revenue: 7_250_000 },
      { period: '2027-01', orders: 1, portions: 50, revenue: 1_250_000 },
    ]);
    expect(computeOverview(makeOrders(), [], DEFAULT_FILTER).filter.groupBy).toBe('month');
  });

  it('buckets the trend per day and per Monday-based week when groupBy is set', () => {
    const december = {
      includeSynthetic: false,
      dateFrom: d('2026-12-01T00:00:00.000Z'),
      dateTo: d('2026-12-31T23:59:59.999Z'),
    };
    const daily = computeOverview(makeOrders(), [], { ...december, groupBy: 'day' });
    expect(daily.filter.groupBy).toBe('day');
    expect(daily.trend).toEqual([
      { period: '2026-12-02', orders: 1, portions: 100, revenue: 2_500_000 },
      { period: '2026-12-10', orders: 1, portions: 50, revenue: 1_750_000 },
      { period: '2026-12-20', orders: 1, portions: 120, revenue: 3_000_000 },
      { period: '2027-01-05', orders: 1, portions: 50, revenue: 1_250_000 },
    ]);

    const weekly = computeOverview(makeOrders(), [], { ...december, groupBy: 'week' });
    expect(weekly.filter.groupBy).toBe('week');
    expect(weekly.trend).toEqual([
      { period: '2026-11-30', orders: 1, portions: 100, revenue: 2_500_000 },
      { period: '2026-12-07', orders: 1, portions: 50, revenue: 1_750_000 },
      { period: '2026-12-14', orders: 1, portions: 120, revenue: 3_000_000 },
      { period: '2027-01-04', orders: 1, portions: 50, revenue: 1_250_000 },
    ]);
  });

  it('filters and buckets early-morning WIB orders (06:00 WIB) on the WIB date and week', () => {
    const [base] = makeOrders();
    // 2026-12-13 06:00 WIB = 2026-12-12 23:00Z (Sunday WIB, Saturday UTC)
    const dec13MorningWib: AnalyticsOrderRecord = {
      ...base!,
      id: 'o-wib-dec13',
      eventDate: d('2026-12-13T06:00:00.000+07:00'),
      totalAmount: 1_000_000,
      items: [{ menuId: 'm-ayam', menuName: 'Nasi Box Ayam', portion: 40, subtotal: 1_000_000 }],
      invoice: null,
    };
    // 2026-12-14 06:00 WIB = 2026-12-13 23:00Z (Monday WIB, Sunday UTC)
    const dec14MorningWib: AnalyticsOrderRecord = {
      ...base!,
      id: 'o-wib-dec14',
      eventDate: d('2026-12-14T06:00:00.000+07:00'),
      totalAmount: 1_500_000,
      items: [{ menuId: 'm-ayam', menuName: 'Nasi Box Ayam', portion: 60, subtotal: 1_500_000 }],
      invoice: null,
    };

    const dec13Filter = toAnalyticsFilter({ dateFrom: '2026-12-13', dateTo: '2026-12-13' });
    const inDec13 = [dec13MorningWib, dec14MorningWib].filter(
      (o) =>
        (!dec13Filter.dateFrom || o.eventDate >= dec13Filter.dateFrom) &&
        (!dec13Filter.dateTo || o.eventDate <= dec13Filter.dateTo),
    );
    expect(inDec13.map((o) => o.id)).toEqual(['o-wib-dec13']);

    const daily = computeOverview(inDec13, [], { ...dec13Filter, groupBy: 'day' });
    expect(daily.filter.dateFrom).toBe('2026-12-13');
    expect(daily.filter.dateTo).toBe('2026-12-13');
    expect(daily.trend).toEqual([
      { period: '2026-12-13', orders: 1, portions: 40, revenue: 1_000_000 },
    ]);

    const weekly = computeOverview([dec13MorningWib, dec14MorningWib], [], {
      ...DEFAULT_FILTER,
      groupBy: 'week',
    });
    expect(weekly.trend).toEqual([
      { period: '2026-12-07', orders: 1, portions: 40, revenue: 1_000_000 },
      { period: '2026-12-14', orders: 1, portions: 60, revenue: 1_500_000 },
    ]);
  });

  it('groups manual items without a menuId under a manual key in top menus', () => {
    const [base] = makeOrders();
    const manualOrder: AnalyticsOrderRecord = {
      ...base!,
      id: 'o-manual',
      items: [{ menuId: null, menuName: 'Pratinjau Manual', portion: 10, subtotal: 750_000 }],
    };
    const { topMenus } = computeOverview([manualOrder], [], DEFAULT_FILTER).kpis;
    expect(topMenus.byPortionVolume).toEqual([
      {
        menuId: 'manual:pratinjau manual',
        menuName: 'Pratinjau Manual',
        orderCount: 1,
        portions: 10,
        revenue: 750_000,
      },
    ]);
  });

  it('keeps sentiment for primary and synthetic feedback separate (KPI #7)', () => {
    const { sentiment } = computeOverview([], makeFeedbacks(), DEFAULT_FILTER);
    expect(sentiment.primary).toEqual({
      total: 4,
      positive: 3,
      negative: 1,
      positiveRate: 75,
      negativeRate: 25,
    });
    expect(sentiment.synthetic.positiveRate).toBe(100);
    expect(
      computeSentimentGroup([
        { sentiment: 'positive', isSynthetic: false },
        { sentiment: 'positive', isSynthetic: false },
        { sentiment: 'negative', isSynthetic: false },
      ]),
    ).toMatchObject({ positiveRate: 66.7, negativeRate: 33.3 });
    expect(computeSentimentGroup([])).toEqual({
      total: 0,
      positive: 0,
      negative: 0,
      positiveRate: null,
      negativeRate: null,
    });
  });

  it('returns zeros instead of NaN or Infinity for an empty period', () => {
    const { kpis } = computeOverview([], [], DEFAULT_FILTER);
    expect(kpis.totalOrders).toBe(0);
    expect(kpis.averagePortionsPerOrder).toEqual({ mean: 0, median: 0 });
    expect(kpis.payment.paidOrderRate).toBe(0);
    expect(kpis.payment.collectionRate).toBe(0);
    expect(kpis.payment.onTimeFinalPayment.rate).toBeNull();
    expect(median([])).toBe(0);
    expect(percentage(1, 0)).toBe(0);
  });

  it('maps the overview to the AI-06 InsightMetricsInput contract', () => {
    const overview: AnalyticsOverviewDto = computeOverview(makeOrders(), [], {
      includeSynthetic: false,
      dateFrom: d('2026-12-01T00:00:00.000+07:00'),
      dateTo: d('2026-12-31T23:59:59.999+07:00'),
    });
    expect(buildInsightRequest(overview)).toEqual({
      period: '2026-12-01 s.d. 2026-12-31',
      metrics: {
        total_orders: 4,
        total_revenue: 8_500_000,
        completed_orders: 1,
        unpaid_invoices: 2,
        top_menus: [
          { name: 'Nasi Box Ayam', portions: 230 },
          { name: 'Nasi Box Rendang', portions: 50 },
          { name: 'Nasi Kuning', portions: 40 },
        ],
        forecast_next_week_portions: null,
      },
    });
  });

  it('rejects a reversed date range on dateTo', () => {
    expect(() => toAnalyticsFilter({ dateFrom: '2026-12-31', dateTo: '2026-12-01' })).toThrow(
      expect.objectContaining({ status: 422 }),
    );
    expect(toAnalyticsFilter({ includeSynthetic: 'true', dateTo: '2026-12-31' })).toMatchObject({
      includeSynthetic: true,
      dateTo: d('2026-12-31T23:59:59.999+07:00'),
    });
  });
});

describe('/api/v1/analytics routes', () => {
  it('requires authentication and the ADMIN role on every route', async () => {
    const { origin, staffToken } = await startAnalyticsApp();
    const routes: Array<[string, string]> = [
      ['GET', '/api/v1/analytics/overview'],
      ['POST', '/api/v1/analytics/insights'],
      ['GET', '/api/v1/analytics/report/pdf'],
      ['GET', '/api/v1/analytics/forecast-ingredients'],
    ];
    for (const [method, path] of routes) {
      const anonymous = await fetch(`${origin}${path}`, { method });
      expect(anonymous.status, `${method} ${path} anonymous`).toBe(401);
      const staff = await fetch(`${origin}${path}`, {
        method,
        headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
        ...(method === 'POST' ? { body: '{}' } : {}),
      });
      expect(staff.status, `${method} ${path} staff`).toBe(403);
    }
  });

  it('returns the KPI overview with date filtering and validates the query', async () => {
    const { origin, adminToken } = await startAnalyticsApp();
    const auth = { Authorization: `Bearer ${adminToken}` };

    const all = await fetch(`${origin}/api/v1/analytics/overview`, { headers: auth });
    expect(all.status).toBe(200);
    expect(((await all.json()) as ApiSuccess<AnalyticsOverviewDto>).data.kpis.totalOrders).toBe(4);

    const december = await fetch(
      `${origin}/api/v1/analytics/overview?dateFrom=2026-12-01&dateTo=2026-12-31`,
      { headers: auth },
    );
    const decemberBody = (await december.json()) as ApiSuccess<AnalyticsOverviewDto>;
    expect(decemberBody.data.kpis.totalOrders).toBe(3);
    expect(decemberBody.data.filter).toMatchObject({
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      groupBy: 'month',
    });

    const daily = await fetch(
      `${origin}/api/v1/analytics/overview?dateFrom=2026-12-01&dateTo=2026-12-31&groupBy=day`,
      { headers: auth },
    );
    expect(daily.status).toBe(200);
    const dailyBody = (await daily.json()) as ApiSuccess<AnalyticsOverviewDto>;
    expect(dailyBody.data.filter.groupBy).toBe('day');
    expect(dailyBody.data.trend.map((point) => point.period)).toEqual([
      '2026-12-02',
      '2026-12-10',
      '2026-12-20',
    ]);

    const weekly = await fetch(
      `${origin}/api/v1/analytics/overview?dateFrom=2026-12-01&dateTo=2026-12-31&groupBy=week`,
      { headers: auth },
    );
    expect(weekly.status).toBe(200);
    const weeklyBody = (await weekly.json()) as ApiSuccess<AnalyticsOverviewDto>;
    expect(weeklyBody.data.trend.map((point) => point.period)).toEqual([
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
    ]);

    const reversed = await fetch(
      `${origin}/api/v1/analytics/overview?dateFrom=2026-12-31&dateTo=2026-12-01`,
      { headers: auth },
    );
    expect(reversed.status).toBe(422);
    expect(reversed.headers.get('content-type')).toContain('application/problem+json');
    expect(((await reversed.json()) as ProblemDetails).errors?.[0]?.path).toBe('dateTo');

    for (const bad of [
      'status=DRAFT',
      'dateFrom=2026-13-01',
      'includeSynthetic=yes',
      'groupBy=year',
      'foo=1',
    ]) {
      const res = await fetch(`${origin}/api/v1/analytics/overview?${bad}`, { headers: auth });
      expect(res.status, bad).toBe(422);
    }

    const wrongMethod = await fetch(`${origin}/api/v1/analytics/overview`, {
      method: 'POST',
      headers: auth,
    });
    expect(wrongMethod.status).toBe(405);
  });

  it('generates the insight from the locked KPI numbers as ADMIN', async () => {
    const { origin, adminToken, aiClient } = await startAnalyticsApp();
    const res = await fetch(`${origin}/api/v1/analytics/insights`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateFrom: '2026-12-01', dateTo: '2026-12-31' }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ApiSuccess<AnalyticsInsightResultDto>;
    expect(body.data.insight.executive_summary).toBe('Ringkasan 3 pesanan.');
    expect(body.data.request.metrics).toMatchObject({ total_orders: 3, completed_orders: 1 });
    expect(aiClient.calls[0]?.call).toMatchObject({ actorRole: 'ADMIN', actorId: 'usr_admin' });
  });

  it('surfaces an unavailable AI service as 503 without breaking the overview', async () => {
    const aiClient = new StubAiClient();
    aiClient.failWith = createServiceUnavailableError('AI service is currently unreachable.');
    const { origin, adminToken } = await startAnalyticsApp(aiClient);
    const auth = { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' };

    const insight = await fetch(`${origin}/api/v1/analytics/insights`, {
      method: 'POST',
      headers: auth,
      body: '{}',
    });
    expect(insight.status).toBe(503);
    expect(insight.headers.get('content-type')).toContain('application/problem+json');

    const overview = await fetch(`${origin}/api/v1/analytics/overview`, { headers: auth });
    expect(overview.status).toBe(200);

    const pdf = await fetch(`${origin}/api/v1/analytics/report/pdf`, { headers: auth });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
  });

  it('downloads the PDF report with a dated filename and can skip the AI call', async () => {
    const { origin, adminToken, aiClient } = await startAnalyticsApp();
    const auth = { Authorization: `Bearer ${adminToken}` };

    const res = await fetch(
      `${origin}/api/v1/analytics/report/pdf?dateFrom=2026-12-01&dateTo=2026-12-31`,
      { headers: auth },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="laporan-analitik-2026-12-01_sd_2026-12-31.pdf"',
    );
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(1000);
    expect(aiClient.calls).toHaveLength(1);

    const noInsight = await fetch(`${origin}/api/v1/analytics/report/pdf?includeInsight=false`, {
      headers: auth,
    });
    expect(noInsight.status).toBe(200);
    expect(noInsight.headers.get('content-disposition')).toContain('laporan-analitik.pdf');
    expect(aiClient.calls).toHaveLength(1);
  });

  it('renders a 6-page executive analytics PDF with cover, intro, dedicated TOC, charts, and empty-state safety', async () => {
    const overview = computeOverview(makeOrders(), makeFeedbacks(), DEFAULT_FILTER);
    const richBuffer = await renderAnalyticsReportPdf({
      overview,
      period: '2026-12-01 s.d. 2027-01-31',
      generatedAt: d('2026-12-17T08:00:00.000Z'),
      insight: {
        period: '2026-12-01 s.d. 2027-01-31',
        executive_summary: 'Ringkasan 4 pesanan valid dengan rasio pengumpulan kas 77,06%.',
        key_highlights: ['Nasi Box Ayam memimpin dengan 230 box.'],
        operational_recommendations: ['Pantau pelunasan piutang Rp 1.950.000 menjelang H-1.'],
        model_used: 'stub-model',
        latency_ms: 15,
        is_fallback: false,
      },
      insightNotice: null,
    });
    const richLatin1 = richBuffer.toString('latin1');
    expect(richLatin1.startsWith('%PDF-')).toBe(true);
    expect(richLatin1.match(/\/Type \/Page\b/g)?.length).toBe(6);

    const emptyOverview = computeOverview([], [], DEFAULT_FILTER);
    const emptyBuffer = await renderAnalyticsReportPdf({
      overview: emptyOverview,
      period: 'Semua Periode',
      generatedAt: d('2026-12-17T08:00:00.000Z'),
      insight: null,
      insightNotice: 'Narasi AI Business Insight dilewati.',
    });
    const emptyLatin1 = emptyBuffer.toString('latin1');
    expect(emptyLatin1.startsWith('%PDF-')).toBe(true);
    expect(emptyLatin1.match(/\/Type \/Page\b/g)?.length).toBe(6);
  });

  it('computes forecast-ingredients from DS-05 weekly demand forecast and standard recipes', async () => {
    const { origin, adminToken, staffToken, aiClient } = await startAnalyticsApp();

    // STAFF is forbidden (403)
    const staffRes = await fetch(`${origin}/api/v1/analytics/forecast-ingredients`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(staffRes.status).toBe(403);

    // Invalid horizonDays -> 422
    const badHorizon = await fetch(
      `${origin}/api/v1/analytics/forecast-ingredients?horizonDays=99`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      },
    );
    expect(badHorizon.status).toBe(422);

    // Fixture has 4 unique valid weeks (2026-12-02, 2026-12-10, 2026-12-20, 2027-01-05) -> 200 OK
    const res = await fetch(`${origin}/api/v1/analytics/forecast-ingredients?horizonDays=14`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ApiSuccess<AnalyticsForecastIngredientsDto>;
    expect(body.data.horizonDays).toBe(14);
    expect(body.data.horizonWeeks).toBe(2);
    expect(body.data.uniqueWeeksUsed).toBe(4);
    expect(body.data.totalPredictedPortions).toBe(175);
    expect(body.data.unmappedMenus).toEqual(['Nasi Kuning']);
    expect(aiClient.forecastCalls).toHaveLength(1);
    expect(aiClient.forecastCalls[0]?.payload.horizonDays).toBe(14);

    // Verify aggregated ingredient conversions:
    // Ayam Potong: 100 * 125g = 12,500g = 12.5 kg
    // Beras Putih: (100 + 50) * 120g = 18,000g = 18 kg
    // Daging Sapi: 50 * 100g = 5,000g = 5 kg
    const byId = new Map(body.data.ingredients.map((item) => [item.ingredientId, item]));
    expect(byId.get('ing-ayam')?.shoppingQuantity).toBe(12.5);
    expect(byId.get('ing-beras')?.shoppingQuantity).toBe(18);
    expect(byId.get('ing-daging')?.shoppingQuantity).toBe(5);
    expect(body.data.weeklyBreakdown).toEqual([
      { weekStart: '2027-01-11', weekEnd: '2027-01-17', totalPredictedPortions: 175 },
    ]);
  });

  it('rejects forecast-ingredients with 422 when fewer than 4 unique weeks of history exist and 503 when AI is unreachable', async () => {
    const shortRepo = new InMemoryAnalyticsRepository(makeOrders().slice(0, 2), []);
    const service = new AnalyticsService({ repository: shortRepo, aiClient: new StubAiClient() });
    await expect(service.getForecastIngredients({ horizonDays: 7 })).rejects.toMatchObject({
      status: 422,
    });

    const failingAi = new StubAiClient();
    failingAi.failWith = createServiceUnavailableError('AI service unreachable');
    const { origin, adminToken } = await startAnalyticsApp(failingAi);
    const res = await fetch(`${origin}/api/v1/analytics/forecast-ingredients`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(503);
  });

  it('documents the four analytics endpoints in OpenAPI', () => {
    const doc = generateOpenApiDocument();
    expect(doc.tags?.some((tag) => tag.name === 'Analytics')).toBe(true);
    for (const path of ['overview', 'insights', 'report/pdf', 'forecast-ingredients']) {
      expect(doc.paths?.[`/api/v1/analytics/${path}`], path).toBeDefined();
    }
    expect(doc.components?.schemas?.['AnalyticsOverviewDto']).toBeDefined();
  });
});

describe('PrismaAnalyticsRepository', () => {
  it('filters orders by eventDate range and reads labelled feedback only', async () => {
    const mockDb = {
      order: { findMany: vi.fn().mockResolvedValue([]) },
      feedback: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const dbModule = await import('@smart-catering/db');
    vi.spyOn(dbModule, 'getDb').mockReturnValue(mockDb as never);
    const repo = new PrismaAnalyticsRepository();

    await repo.findOrdersForPeriod({
      includeSynthetic: false,
      dateFrom: d('2026-12-01T00:00:00.000Z'),
      dateTo: d('2026-12-31T23:59:59.999Z'),
    });
    expect(mockDb.order.findMany.mock.calls[0]?.[0]?.where).toEqual({
      eventDate: { gte: d('2026-12-01T00:00:00.000Z'), lte: d('2026-12-31T23:59:59.999Z') },
    });

    await repo.findOrdersForPeriod({ includeSynthetic: false });
    expect(mockDb.order.findMany.mock.calls[1]?.[0]?.where).toEqual({});

    await repo.findFeedbacks();
    expect(mockDb.feedback.findMany.mock.calls[0]?.[0]?.where).toEqual({
      sentiment: { not: null },
    });
  });
});
