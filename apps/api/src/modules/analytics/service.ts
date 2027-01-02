import type {
  ForecastDemandData,
  ForecastDemandRequest,
  ForecastMenuOrderItem,
  InsightGenerateData,
  InsightGenerateRequest,
  RagUserRole,
} from '@smart-catering/types';
import type { AiCallContext } from '../../integrations/ai-service/index.js';
import {
  ApiHttpError,
  createServiceUnavailableError,
  createValidationError,
} from '../../lib/errors.js';
import { calculateMinDpAmount, resolveFinanceConfig } from '../finance/config.js';
import { computeOverview } from './kpi.js';
import { renderAnalyticsReportPdf } from './pdf.js';
import { PrismaAnalyticsRepository } from './repository.js';
import {
  VALID_ORDER_STATUSES,
  type AnalyticsFilter,
  type AnalyticsForecastIngredientsDto,
  type AnalyticsInsightResultDto,
  type AnalyticsMenuRecipeRecord,
  type AnalyticsOrderRecord,
  type AnalyticsOverviewDto,
  type AnalyticsReportPdf,
  type AnalyticsRepository,
  type AnalyticsUploadRepository,
  type AnalyticsUploadResultDto,
  type ForecastIngredientEstimateDto,
  type ForecastMenuDemandSummaryDto,
  type ForecastWeeklySummaryDto,
  type ValidOrderStatus,
} from './types.js';
import {
  buildUploadPlan,
  describeUploadIssues,
  type UploadColumn,
  type UploadRowIssue,
} from './upload.js';
import { UploadFileError, readUploadTable } from './upload-file.js';

const TOP_MENUS_FOR_INSIGHT = 5;
const MIN_FORECAST_UNIQUE_WEEKS = 4;
const DEFAULT_FORECAST_HORIZON_DAYS = 7;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const VALID_ORDER_STATUS_SET: ReadonlySet<string> = new Set<ValidOrderStatus>(VALID_ORDER_STATUSES);

export interface AnalyticsAiClient {
  generateBusinessInsight(
    payload: InsightGenerateRequest,
    call?: AiCallContext,
  ): Promise<InsightGenerateData>;
  forecastMenuDemand?(
    payload: ForecastDemandRequest,
    call?: AiCallContext,
  ): Promise<ForecastDemandData>;
}

export interface AnalyticsServiceOptions {
  readonly repository?: AnalyticsRepository | undefined;
  readonly uploadRepository?: AnalyticsUploadRepository | undefined;
  /** Minimum DP written on uploaded invoices; defaults to FINANCE_MIN_DP_PERCENTAGE. */
  readonly minDpPercentage?: number | undefined;
  readonly aiClient?: AnalyticsAiClient | undefined;
  readonly now?: (() => Date) | undefined;
}

export interface AnalyticsActor {
  readonly id: string;
  readonly role: RagUserRole;
}

export function describePeriod(overview: AnalyticsOverviewDto): string {
  const { dateFrom, dateTo } = overview.filter;
  if (dateFrom && dateTo) return `${dateFrom} s.d. ${dateTo}`;
  if (dateFrom) return `sejak ${dateFrom}`;
  if (dateTo) return `hingga ${dateTo}`;
  return 'Semua periode';
}

/** Maps the locked KPI results to the AI-06 InsightMetricsInput contract. */
export function buildInsightRequest(overview: AnalyticsOverviewDto): InsightGenerateRequest {
  const { kpis } = overview;
  return {
    period: describePeriod(overview),
    metrics: {
      total_orders: kpis.totalOrders,
      total_revenue: kpis.revenue.orderBased,
      completed_orders: kpis.completedOrders,
      unpaid_invoices: kpis.payment.partiallyPaidOrders + kpis.payment.unpaidOrders,
      top_menus: kpis.topMenus.byPortionVolume
        .slice(0, TOP_MENUS_FOR_INSIGHT)
        .map((menu) => ({ name: menu.menuName, portions: menu.portions })),
      // DS-05 forecasting is not wired yet (Tahap 2).
      forecast_next_week_portions: null,
    },
  };
}

export function buildReportFilename(overview: AnalyticsOverviewDto): string {
  const range = [overview.filter.dateFrom, overview.filter.dateTo].filter(Boolean).join('_sd_');
  return range ? `laporan-analitik-${range}.pdf` : 'laporan-analitik.pdf';
}

export interface AnalyticsUploadInput {
  readonly buffer: Uint8Array;
  readonly fileName: string;
  readonly isSynthetic: boolean;
}

function toValidationError(issues: readonly UploadRowIssue[]): ApiHttpError {
  return createValidationError(
    issues.slice(0, 50).map((item) => ({
      path: uploadIssuePath(item.line, item.column),
      code: 'invalid_value' as const,
      message: 'Invalid value' as const,
    })),
    describeUploadIssues(issues),
  );
}

function uploadIssuePath(line: number | null, column: UploadColumn | null): string {
  if (line === null) return 'file';
  return column ? `rows[${line}].${column}` : `rows[${line}]`;
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function toWibDateOnly(date: Date): string {
  return new Date(date.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

function getMondayWeekKey(isoDate: string): string {
  const dt = new Date(`${isoDate}T00:00:00.000Z`);
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return dt.toISOString().slice(0, 10);
}

function formatEstimateNumber(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
}

function buildForecastOrderHistory(
  orders: readonly AnalyticsOrderRecord[],
  includeSynthetic: boolean,
): {
  readonly recentMenuOrders: readonly ForecastMenuOrderItem[];
  readonly historicalOrdersUsed: number;
  readonly uniqueWeeksUsed: number;
  readonly menuNamesById: ReadonlyMap<string, string>;
} {
  const aggregated = new Map<string, { date: string; menuId: string; portions: number }>();
  const uniqueWeeks = new Set<string>();
  const menuNamesById = new Map<string, string>();
  let historicalOrdersUsed = 0;

  for (const order of orders) {
    if (!VALID_ORDER_STATUS_SET.has(order.status)) continue;
    if (!includeSynthetic && order.isSynthetic) continue;
    if (order.items.length === 0) continue;

    const date = toWibDateOnly(order.eventDate);
    uniqueWeeks.add(getMondayWeekKey(date));
    historicalOrdersUsed += 1;

    for (const item of order.items) {
      if (item.portion <= 0 || item.menuId === null) continue;
      const menuId = item.menuId;
      menuNamesById.set(menuId, item.menuName);
      const key = `${date}::${menuId}`;
      const existing = aggregated.get(key);
      if (existing) {
        existing.portions += item.portion;
      } else {
        aggregated.set(key, { date, menuId, portions: item.portion });
      }
    }
  }

  const recentMenuOrders = [...aggregated.values()].sort((a, b) =>
    a.date === b.date ? a.menuId.localeCompare(b.menuId) : a.date.localeCompare(b.date),
  );

  return {
    recentMenuOrders,
    historicalOrdersUsed,
    uniqueWeeksUsed: uniqueWeeks.size,
    menuNamesById,
  };
}

function aggregateForecastIngredients(
  forecast: ForecastDemandData,
  menuRecipes: readonly AnalyticsMenuRecipeRecord[],
  menuNamesById: ReadonlyMap<string, string>,
): {
  readonly totalPredictedPortions: number;
  readonly menuForecasts: readonly ForecastMenuDemandSummaryDto[];
  readonly ingredients: readonly ForecastIngredientEstimateDto[];
  readonly unmappedMenus: readonly string[];
  readonly weeklyBreakdown: readonly ForecastWeeklySummaryDto[];
} {
  const recipeById = new Map<string, AnalyticsMenuRecipeRecord>();
  const recipeByLowerName = new Map<string, AnalyticsMenuRecipeRecord>();
  for (const recipe of menuRecipes) {
    recipeById.set(recipe.id, recipe);
    recipeByLowerName.set(recipe.name.trim().toLowerCase(), recipe);
  }

  const ingredientMap = new Map<
    string,
    {
      ingredientId: string;
      ingredientName: string;
      totalBaseQuantity: number;
      baseUnit: string;
      shoppingUnit: string | null;
      conversionFactor: number | null;
    }
  >();

  const menuForecasts: ForecastMenuDemandSummaryDto[] = [];
  const unmappedMenus: string[] = [];
  let totalPredictedPortions = 0;

  for (const menuTotal of forecast.menuTotals) {
    const predictedPortions = Math.max(0, Math.round(menuTotal.totalPredictedPortions));
    totalPredictedPortions += predictedPortions;

    const matchedRecipe =
      recipeById.get(menuTotal.menuId) ??
      recipeByLowerName.get(
        (menuNamesById.get(menuTotal.menuId) ?? menuTotal.menuId).toLowerCase(),
      );
    const menuName = matchedRecipe?.name ?? menuNamesById.get(menuTotal.menuId) ?? menuTotal.menuId;
    const hasRecipe = Boolean(matchedRecipe && matchedRecipe.recipeItems.length > 0);

    menuForecasts.push({
      menuId: menuTotal.menuId,
      menuName,
      predictedPortions,
      hasRecipe,
    });

    if (predictedPortions <= 0) continue;

    if (!matchedRecipe || matchedRecipe.recipeItems.length === 0) {
      unmappedMenus.push(menuName);
      continue;
    }

    for (const item of matchedRecipe.recipeItems) {
      const needed = item.quantityPerPortion * predictedPortions;
      if (needed <= 0) continue;
      const existing = ingredientMap.get(item.ingredientId);
      if (existing) {
        existing.totalBaseQuantity += needed;
      } else {
        ingredientMap.set(item.ingredientId, {
          ingredientId: item.ingredientId,
          ingredientName: item.ingredientName,
          totalBaseQuantity: needed,
          baseUnit: item.baseUnit,
          shoppingUnit: item.shoppingUnit,
          conversionFactor: item.conversionFactor,
        });
      }
    }
  }

  menuForecasts.sort((a, b) =>
    b.predictedPortions === a.predictedPortions
      ? a.menuName.localeCompare(b.menuName, 'id')
      : b.predictedPortions - a.predictedPortions,
  );

  const ingredients: ForecastIngredientEstimateDto[] = [...ingredientMap.values()]
    .sort((a, b) => a.ingredientName.localeCompare(b.ingredientName, 'id'))
    .map((entry) => {
      const totalBaseQuantity = Math.round(entry.totalBaseQuantity * 100) / 100;
      const hasConversion =
        entry.shoppingUnit !== null &&
        entry.shoppingUnit.trim().length > 0 &&
        entry.conversionFactor !== null &&
        entry.conversionFactor > 0;
      const shoppingQuantity = hasConversion
        ? Math.round((totalBaseQuantity / entry.conversionFactor!) * 100) / 100
        : null;
      const formattedEstimate =
        hasConversion && shoppingQuantity !== null
          ? `${formatEstimateNumber(shoppingQuantity)} ${entry.shoppingUnit} (${formatEstimateNumber(totalBaseQuantity)} ${entry.baseUnit})`
          : `${formatEstimateNumber(totalBaseQuantity)} ${entry.baseUnit}`;
      return {
        ingredientId: entry.ingredientId,
        ingredientName: entry.ingredientName,
        totalBaseQuantity,
        baseUnit: entry.baseUnit,
        shoppingQuantity,
        shoppingUnit: hasConversion ? entry.shoppingUnit : null,
        formattedEstimate,
      };
    });

  const weeklyTotals = new Map<string, { weekStart: string; weekEnd: string; total: number }>();
  for (const row of forecast.weeklyForecast ?? []) {
    const key = `${row.weekStart}::${row.weekEnd}`;
    const existing = weeklyTotals.get(key);
    if (existing) {
      existing.total += Math.max(0, Math.round(row.predictedPortions));
    } else {
      weeklyTotals.set(key, {
        weekStart: row.weekStart,
        weekEnd: row.weekEnd,
        total: Math.max(0, Math.round(row.predictedPortions)),
      });
    }
  }

  const weeklyBreakdown: ForecastWeeklySummaryDto[] = [...weeklyTotals.values()]
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
    .map((entry) => ({
      weekStart: entry.weekStart,
      weekEnd: entry.weekEnd,
      totalPredictedPortions: entry.total,
    }));

  return {
    totalPredictedPortions,
    menuForecasts,
    ingredients,
    unmappedMenus,
    weeklyBreakdown,
  };
}

export class AnalyticsService {
  private readonly repository: AnalyticsRepository;
  private readonly uploadRepository: AnalyticsUploadRepository;
  private readonly minDpPercentage: number;
  private readonly aiClient: AnalyticsAiClient | undefined;
  private readonly now: () => Date;

  public constructor(options: AnalyticsServiceOptions = {}) {
    // Cheap to construct: it only touches the database when a method runs.
    const prismaRepository = new PrismaAnalyticsRepository();
    this.repository = options.repository ?? prismaRepository;
    this.uploadRepository = options.uploadRepository ?? prismaRepository;
    this.minDpPercentage = options.minDpPercentage ?? resolveFinanceConfig().defaultMinDpPercentage;
    this.aiClient = options.aiClient;
    this.now = options.now ?? (() => new Date());
  }

  public async getOverview(filter: AnalyticsFilter): Promise<AnalyticsOverviewDto> {
    const [orders, feedbacks] = await Promise.all([
      this.repository.findOrdersForPeriod(filter),
      this.repository.findFeedbacks(),
    ]);
    return computeOverview(orders, feedbacks, filter);
  }

  public async generateInsight(
    filter: AnalyticsFilter,
    actor: AnalyticsActor,
    call: Omit<AiCallContext, 'actorRole' | 'actorId'> = {},
  ): Promise<AnalyticsInsightResultDto> {
    if (!this.aiClient) {
      throw createServiceUnavailableError('Layanan AI Business Insight belum dikonfigurasi.');
    }
    const overview = await this.getOverview(filter);
    const request = buildInsightRequest(overview);
    const insight = await this.aiClient.generateBusinessInsight(request, {
      ...call,
      actorRole: actor.role,
      actorId: actor.id,
    });
    return { request, insight };
  }

  /**
   * Renders the PDF report. KPI pages never depend on the AI service: when the
   * insight call fails the report is still produced with a short notice.
   */
  public async generateReportPdf(
    filter: AnalyticsFilter,
    actor: AnalyticsActor,
    options: { readonly includeInsight: boolean; readonly call?: AiCallContext } = {
      includeInsight: true,
    },
  ): Promise<AnalyticsReportPdf> {
    const overview = await this.getOverview(filter);
    let insight: InsightGenerateData | null = null;
    let insightNotice: string | null = null;

    if (options.includeInsight) {
      if (!this.aiClient) {
        insightNotice = 'Narasi AI Business Insight tidak tersedia: layanan belum dikonfigurasi.';
      } else {
        try {
          insight = await this.aiClient.generateBusinessInsight(buildInsightRequest(overview), {
            ...options.call,
            actorRole: actor.role,
            actorId: actor.id,
          });
        } catch (error) {
          if (!(error instanceof ApiHttpError)) throw error;
          insightNotice =
            'Narasi AI Business Insight tidak tersedia saat laporan dibuat. Angka KPI tetap valid.';
        }
      }
    }

    const buffer = await renderAnalyticsReportPdf({
      overview,
      period: describePeriod(overview),
      insight,
      insightNotice,
      generatedAt: this.now(),
    });
    return { filename: buildReportFilename(overview), buffer };
  }

  /**
   * Imports a "rekap pesanan" file. All or nothing: any invalid row, unknown
   * menu, or order number that already exists rejects the whole file with 422
   * and nothing is written.
   */
  public async importUpload(input: AnalyticsUploadInput): Promise<AnalyticsUploadResultDto> {
    let table;
    try {
      table = readUploadTable(input.buffer, input.fileName);
    } catch (error) {
      if (error instanceof UploadFileError) {
        throw toValidationError([{ line: null, column: null, message: error.message }]);
      }
      throw error;
    }

    const plan = buildUploadPlan(table, await this.uploadRepository.findMenusForUpload());
    if (!plan.ok) throw toValidationError(plan.issues);

    const existing = await this.uploadRepository.findExistingDocumentNumbers(
      plan.orders.map((order) => order.orderNumber),
      plan.orders.map((order) => order.invoiceNumber),
    );
    const takenOrders = new Set(existing.orderNumbers.map((value) => value.toLowerCase()));
    const takenInvoices = new Set(existing.invoiceNumbers.map((value) => value.toLowerCase()));
    const duplicateIssues: UploadRowIssue[] = [];
    for (const order of plan.orders) {
      if (takenOrders.has(order.orderNumber.toLowerCase())) {
        duplicateIssues.push({
          line: order.firstLine,
          column: 'no_pesanan',
          message: `no_pesanan "${order.orderNumber}" sudah ada di sistem.`,
        });
      } else if (takenInvoices.has(order.invoiceNumber.toLowerCase())) {
        duplicateIssues.push({
          line: order.firstLine,
          column: 'no_pesanan',
          message: `nomor invoice "${order.invoiceNumber}" untuk pesanan ini sudah dipakai. Ganti no_pesanan.`,
        });
      }
    }
    if (duplicateIssues.length > 0) throw toValidationError(duplicateIssues);

    const counts = await this.uploadRepository.insertUploadedOrders(
      plan.orders.map((order) => ({
        orderNumber: order.orderNumber,
        invoiceNumber: order.invoiceNumber,
        customerName: order.customerName,
        eventDate: order.eventDate,
        eventTime: order.eventTime,
        deliveryAddress: order.deliveryAddress,
        status: order.status,
        totalAmount: order.totalAmount,
        minDpPercentage: this.minDpPercentage,
        minDpAmount: calculateMinDpAmount(order.totalAmount, this.minDpPercentage),
        paidAmount: order.paidAmount,
        paymentStatus: order.paymentStatus,
        dpPaidAt: order.dpPaidAt,
        paidOffAt: order.paidOffAt,
        items: order.items.map(({ menuId, menuName, unitPrice, portion, subtotal }) => ({
          menuId,
          menuName,
          unitPrice,
          portion,
          subtotal,
        })),
        payment: order.payment,
      })),
      input.isSynthetic,
    );

    const eventTimes = plan.orders.map((order) => order.eventDate.getTime());
    return {
      fileName: input.fileName,
      format: table.format,
      isSynthetic: input.isSynthetic,
      rowsRead: plan.rowCount,
      ordersCreated: counts.orders,
      orderItemsCreated: counts.orderItems,
      paymentsCreated: counts.payments,
      totalPortions: plan.orders.reduce(
        (sum, order) => sum + order.items.reduce((inner, item) => inner + item.portion, 0),
        0,
      ),
      totalAmount: plan.orders.reduce((sum, order) => sum + order.totalAmount, 0),
      eventDateRange: {
        from: toIsoDate(new Date(Math.min(...eventTimes))),
        to: toIsoDate(new Date(Math.max(...eventTimes))),
      },
      orderNumbers: plan.orders.map((order) => order.orderNumber),
    };
  }

  /** Combines DS-05 /api/v1/ml/forecast/demand with standard menu recipes (KPI #8). */
  public async getForecastIngredients(
    options: {
      readonly horizonDays?: number | undefined;
      readonly includeSynthetic?: boolean | undefined;
    } = {},
    call: AiCallContext = {},
  ): Promise<AnalyticsForecastIngredientsDto> {
    if (!this.aiClient?.forecastMenuDemand) {
      throw createServiceUnavailableError(
        'Layanan forecasting permintaan belum dikonfigurasi pada server API.',
      );
    }

    const horizonDays = options.horizonDays ?? DEFAULT_FORECAST_HORIZON_DAYS;
    const includeSynthetic = options.includeSynthetic ?? false;

    const [orders, menuRecipes] = await Promise.all([
      this.repository.findOrdersForPeriod({ includeSynthetic }),
      this.repository.findMenuRecipes ? this.repository.findMenuRecipes() : Promise.resolve([]),
    ]);

    const history = buildForecastOrderHistory(orders, includeSynthetic);
    if (
      history.recentMenuOrders.length === 0 ||
      history.uniqueWeeksUsed < MIN_FORECAST_UNIQUE_WEEKS
    ) {
      throw createValidationError(
        [
          {
            path: 'recentMenuOrders',
            code: 'invalid_value',
            message: 'Invalid value',
          },
        ],
        `Data historis belum cukup untuk forecasting: ditemukan ${history.uniqueWeeksUsed} minggu unik (minimal ${MIN_FORECAST_UNIQUE_WEEKS} minggu unik diperlukan). ${
          includeSynthetic
            ? 'Tambahkan lebih banyak riwayat pesanan terlebih dahulu.'
            : 'Aktifkan data simulasi atau tambahkan riwayat pesanan terlebih dahulu.'
        }`,
      );
    }

    const forecast = await this.aiClient.forecastMenuDemand(
      {
        horizonDays,
        recentMenuOrders: history.recentMenuOrders,
      },
      call,
    );

    const aggregated = aggregateForecastIngredients(forecast, menuRecipes, history.menuNamesById);
    const horizonWeeks =
      forecast.horizonWeeks ?? Math.max(1, Math.min(4, Math.ceil(horizonDays / 7)));

    return {
      horizonDays: forecast.horizonDays ?? horizonDays,
      horizonWeeks,
      includeSynthetic,
      historicalOrdersUsed: history.historicalOrdersUsed,
      uniqueWeeksUsed: history.uniqueWeeksUsed,
      modelName: forecast.modelName,
      modelVersion: forecast.modelVersion,
      isSyntheticTrained: forecast.isSyntheticTrained,
      dataDisclaimer: forecast.dataDisclaimer,
      totalPredictedPortions: aggregated.totalPredictedPortions,
      menuForecasts: aggregated.menuForecasts,
      ingredients: aggregated.ingredients,
      unmappedMenus: aggregated.unmappedMenus,
      weeklyBreakdown: aggregated.weeklyBreakdown,
    };
  }
}
