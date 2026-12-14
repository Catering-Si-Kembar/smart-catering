import type {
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
import type {
  AnalyticsFilter,
  AnalyticsInsightResultDto,
  AnalyticsOverviewDto,
  AnalyticsReportPdf,
  AnalyticsRepository,
  AnalyticsUploadRepository,
  AnalyticsUploadResultDto,
} from './types.js';
import {
  buildUploadPlan,
  describeUploadIssues,
  type UploadColumn,
  type UploadRowIssue,
} from './upload.js';
import { UploadFileError, readUploadTable } from './upload-file.js';

const TOP_MENUS_FOR_INSIGHT = 5;

export interface AnalyticsAiClient {
  generateBusinessInsight(
    payload: InsightGenerateRequest,
    call?: AiCallContext,
  ): Promise<InsightGenerateData>;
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

  /** Tahap 2: needs DS-05 /ml/forecast/demand (#88) and the FS-04 calculator (#83). */
  public async getForecastIngredients(): Promise<never> {
    throw createServiceUnavailableError(
      'Estimasi bahan baku dari forecasting belum tersedia: menunggu layanan forecasting (DS-05) dan kalkulator bahan (FS-04).',
    );
  }
}
