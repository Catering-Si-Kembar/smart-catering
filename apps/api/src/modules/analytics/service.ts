import type {
  InsightGenerateData,
  InsightGenerateRequest,
  RagUserRole,
} from '@smart-catering/types';
import type { AiCallContext } from '../../integrations/ai-service/index.js';
import { ApiHttpError, createServiceUnavailableError } from '../../lib/errors.js';
import { computeOverview } from './kpi.js';
import { renderAnalyticsReportPdf } from './pdf.js';
import { PrismaAnalyticsRepository } from './repository.js';
import type {
  AnalyticsFilter,
  AnalyticsInsightResultDto,
  AnalyticsOverviewDto,
  AnalyticsReportPdf,
  AnalyticsRepository,
} from './types.js';

const TOP_MENUS_FOR_INSIGHT = 5;

export interface AnalyticsAiClient {
  generateBusinessInsight(
    payload: InsightGenerateRequest,
    call?: AiCallContext,
  ): Promise<InsightGenerateData>;
}

export interface AnalyticsServiceOptions {
  readonly repository?: AnalyticsRepository | undefined;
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

export class AnalyticsService {
  private readonly repository: AnalyticsRepository;
  private readonly aiClient: AnalyticsAiClient | undefined;
  private readonly now: () => Date;

  public constructor(options: AnalyticsServiceOptions = {}) {
    this.repository = options.repository ?? new PrismaAnalyticsRepository();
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

  /** Tahap 2: needs DS-05 /ml/forecast/demand (#88) and the FS-04 calculator (#83). */
  public async getForecastIngredients(): Promise<never> {
    throw createServiceUnavailableError(
      'Estimasi bahan baku dari forecasting belum tersedia: menunggu layanan forecasting (DS-05) dan kalkulator bahan (FS-04).',
    );
  }
}
