import type { ApiSuccess, ProblemDetails } from '@smart-catering/types';
import { apiClient, formatProblemMessageId } from './client';
import { extractFilenameFromContentDisposition } from './finance';

/**
 * Client for the ADMIN analytics endpoints of FS-08 (#8) used by /analitik
 * (FS-12, #52): KPI overview, AI Business Insight, PDF report, forecast
 * status, and the "rekap pesanan" .csv/.xlsx upload.
 *
 * DTOs mirror apps/api/src/modules/analytics/types.ts, which follows the
 * locked KPI contract in data/dictionary/kpi_definitions.md.
 */

/** Multipart field name for the uploaded file. Keep in sync with the FS-08 upload handler. */
export const ANALYTICS_UPLOAD_FIELD = 'file';

export const ANALYTICS_UPLOAD_EXTENSIONS = ['.csv', '.xlsx'] as const;

/** Value for `<input type="file" accept>`. */
export const ANALYTICS_UPLOAD_ACCEPT = [
  ...ANALYTICS_UPLOAD_EXTENSIONS,
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
].join(',');

/**
 * Uploads go through the Next.js BFF. Vercel functions reject request bodies
 * above 4.5 MB, so the client stops at 4 MB to leave room for multipart overhead.
 */
export const MAX_ANALYTICS_UPLOAD_BYTES = 4 * 1024 * 1024;

/** Uploads and report generation can be slower than the default 10 s client timeout. */
export const ANALYTICS_LONG_REQUEST_TIMEOUT_MS = 60_000;

export interface AnalyticsUploadFileLike {
  readonly name: string;
  readonly size: number;
}

/**
 * Validates a file before upload. Returns an Indonesian message for the UI,
 * or null when the file can be sent. The server still validates columns and
 * answers 422 (RFC 9457) for schema errors.
 */
export function validateAnalyticsUploadFile(file: AnalyticsUploadFileLike | null): string | null {
  if (!file) {
    return 'Pilih berkas .csv atau .xlsx terlebih dahulu.';
  }
  const lowerName = file.name.trim().toLowerCase();
  if (!ANALYTICS_UPLOAD_EXTENSIONS.some((extension) => lowerName.endsWith(extension))) {
    return 'Format berkas tidak didukung. Gunakan berkas .csv atau .xlsx.';
  }
  if (file.size <= 0) {
    return 'Berkas kosong. Periksa kembali isi berkas sebelum diunggah.';
  }
  if (file.size > MAX_ANALYTICS_UPLOAD_BYTES) {
    return 'Ukuran berkas melebihi 4 MB. Pecah data menjadi beberapa berkas yang lebih kecil.';
  }
  return null;
}

/** Static template served from apps/web/public; columns match the FS-08 upload handler. */
export const ANALYTICS_UPLOAD_TEMPLATE_URL = '/templates/template-rekap-pesanan.csv';

/** Mirrors AnalyticsUploadResultDto in apps/api/src/modules/analytics/types.ts. */
export interface AnalyticsUploadResultDto {
  readonly fileName: string;
  readonly format: 'csv' | 'xlsx';
  readonly isSynthetic: boolean;
  readonly rowsRead: number;
  readonly ordersCreated: number;
  readonly orderItemsCreated: number;
  readonly paymentsCreated: number;
  readonly totalPortions: number;
  readonly totalAmount: number;
  readonly eventDateRange: { readonly from: string; readonly to: string };
  readonly orderNumbers: readonly string[];
}

/**
 * Sends the file as multipart/form-data. The browser sets the boundary, so no
 * Content-Type header is passed here.
 */
export async function uploadAnalyticsData(
  file: File,
  options: { readonly isSynthetic?: boolean } = {},
): Promise<AnalyticsUploadResultDto> {
  const validationError = validateAnalyticsUploadFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const form = new FormData();
  form.append(ANALYTICS_UPLOAD_FIELD, file, file.name);
  form.append('isSynthetic', options.isSynthetic ? 'true' : 'false');

  const response = await apiClient.post<ApiSuccess<AnalyticsUploadResultDto>>(
    '/v1/analytics/upload',
    form,
    { timeout: ANALYTICS_LONG_REQUEST_TIMEOUT_MS },
  );
  return response.data.data;
}

/**
 * The upload 422 detail already names each bad row and column in Indonesian,
 * so it is shown as-is instead of the generic "periksa isian" message.
 */
export function formatAnalyticsUploadError(problem: ProblemDetails): string {
  if (problem.status === 422 && problem.detail.trim().length > 0) {
    return problem.detail;
  }
  return formatProblemMessageId(problem);
}

export type AnalyticsOrderStatusFilter = 'CONFIRMED' | 'IN_PREPARATION' | 'READY' | 'DELIVERED';
export type AnalyticsPaymentStatusFilter = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
export type TrendGranularity = 'day' | 'week' | 'month';

export interface AnalyticsQuery {
  readonly dateFrom?: string | undefined;
  readonly dateTo?: string | undefined;
  readonly includeSynthetic?: boolean | undefined;
  readonly status?: AnalyticsOrderStatusFilter | undefined;
  readonly paymentStatus?: AnalyticsPaymentStatusFilter | undefined;
  readonly groupBy?: TrendGranularity | undefined;
}

export interface AnalyticsReportQuery extends AnalyticsQuery {
  readonly includeInsight?: boolean | undefined;
}

/** Query-string params with only the keys that are set. */
export function buildAnalyticsQueryParams(
  query: AnalyticsReportQuery = {},
): Record<string, string> {
  const params: Record<string, string> = {};
  if (query.dateFrom) params.dateFrom = query.dateFrom;
  if (query.dateTo) params.dateTo = query.dateTo;
  if (query.includeSynthetic) params.includeSynthetic = 'true';
  if (query.status) params.status = query.status;
  if (query.paymentStatus) params.paymentStatus = query.paymentStatus;
  if (query.groupBy) params.groupBy = query.groupBy;
  if (query.includeInsight === false) params.includeInsight = 'false';
  return params;
}

export interface AnalyticsReportPdfResult {
  readonly blob: Blob;
  readonly filename: string;
}

export function buildAnalyticsReportFallbackFilename(query: AnalyticsReportQuery = {}): string {
  const range = [query.dateFrom, query.dateTo].filter(Boolean).join('_sd_');
  return range ? `laporan-analitik-${range}.pdf` : 'laporan-analitik.pdf';
}

/** Downloads the analytics + AI Business Insight PDF report. */
export async function fetchAnalyticsReportPdf(
  query: AnalyticsReportQuery = {},
): Promise<AnalyticsReportPdfResult> {
  const response = await apiClient.get<Blob>('/v1/analytics/report/pdf', {
    params: buildAnalyticsQueryParams(query),
    responseType: 'blob',
    timeout: ANALYTICS_LONG_REQUEST_TIMEOUT_MS,
    headers: {
      Accept: 'application/pdf, application/problem+json',
    },
  });

  const disposition =
    typeof response.headers['content-disposition'] === 'string'
      ? response.headers['content-disposition']
      : undefined;

  return {
    blob: response.data,
    filename: extractFilenameFromContentDisposition(
      disposition,
      buildAnalyticsReportFallbackFilename(query),
    ),
  };
}

export interface AnalyticsTopMenuDto {
  readonly menuId: string;
  readonly menuName: string;
  readonly orderCount: number;
  readonly portions: number;
  readonly revenue: number;
}

export interface AnalyticsSentimentGroupDto {
  readonly total: number;
  readonly positive: number;
  readonly negative: number;
  readonly positiveRate: number | null;
  readonly negativeRate: number | null;
}

export interface AnalyticsOverviewDto {
  readonly filter: {
    readonly dateFrom: string | null;
    readonly dateTo: string | null;
    readonly includeSynthetic: boolean;
    readonly status: AnalyticsOrderStatusFilter | null;
    readonly paymentStatus: AnalyticsPaymentStatusFilter | null;
    readonly groupBy: TrendGranularity;
  };
  readonly dataNotice: {
    readonly includesSyntheticData: boolean;
    readonly syntheticOrdersInPeriod: number;
    readonly ordersWithoutInvoice: number;
    readonly message: string;
  };
  readonly kpis: {
    readonly totalOrders: number;
    readonly totalPortions: number;
    readonly revenue: { readonly orderBased: number; readonly cashCollected: number };
    readonly averagePortionsPerOrder: { readonly mean: number; readonly median: number };
    readonly topMenus: {
      readonly byOrderCount: readonly AnalyticsTopMenuDto[];
      readonly byPortionVolume: readonly AnalyticsTopMenuDto[];
    };
    readonly payment: {
      readonly paidOrders: number;
      readonly partiallyPaidOrders: number;
      readonly unpaidOrders: number;
      readonly paidOrderRate: number;
      readonly receivableOrderRate: number;
      readonly outstandingReceivables: number;
      readonly collectionRate: number;
      readonly onTimeFinalPayment: {
        readonly onTime: number;
        readonly withDueDate: number;
        readonly rate: number | null;
      };
    };
    readonly completedOrders: number;
    readonly cancelledWithPayment: { readonly orders: number; readonly amount: number };
  };
  readonly trend: readonly {
    readonly period: string;
    readonly orders: number;
    readonly portions: number;
    readonly revenue: number;
  }[];
  readonly sentiment: {
    readonly primary: AnalyticsSentimentGroupDto;
    readonly synthetic: AnalyticsSentimentGroupDto;
  };
}

export interface AnalyticsInsightDto {
  readonly period: string;
  readonly executive_summary: string;
  readonly key_highlights: readonly string[];
  readonly operational_recommendations: readonly string[];
  readonly model_used: string;
  readonly latency_ms: number;
  readonly is_fallback: boolean;
}

export interface AnalyticsInsightResultDto {
  readonly request: unknown;
  readonly insight: AnalyticsInsightDto;
}

export interface ForecastMenuDemandSummaryDto {
  readonly menuId: string;
  readonly menuName: string;
  readonly predictedPortions: number;
  readonly hasRecipe: boolean;
}

export interface ForecastIngredientEstimateDto {
  readonly ingredientId: string;
  readonly ingredientName: string;
  readonly totalBaseQuantity: number;
  readonly baseUnit: string;
  readonly shoppingQuantity: number | null;
  readonly shoppingUnit: string | null;
  readonly formattedEstimate: string;
}

export interface ForecastWeeklySummaryDto {
  readonly weekStart: string;
  readonly weekEnd: string;
  readonly totalPredictedPortions: number;
}

export interface AnalyticsForecastIngredientsDto {
  readonly horizonDays: number;
  readonly horizonWeeks: number;
  readonly includeSynthetic: boolean;
  readonly historicalOrdersUsed: number;
  readonly uniqueWeeksUsed: number;
  readonly modelName: string;
  readonly modelVersion: string;
  readonly isSyntheticTrained: boolean;
  readonly dataDisclaimer: string;
  readonly totalPredictedPortions: number;
  readonly menuForecasts: readonly ForecastMenuDemandSummaryDto[];
  readonly ingredients: readonly ForecastIngredientEstimateDto[];
  readonly unmappedMenus: readonly string[];
  readonly weeklyBreakdown: readonly ForecastWeeklySummaryDto[];
}

export async function fetchAnalyticsForecastIngredients(
  options: {
    readonly horizonDays?: number | undefined;
    readonly includeSynthetic?: boolean | undefined;
  } = {},
): Promise<AnalyticsForecastIngredientsDto> {
  const params: Record<string, string> = {};
  if (options.horizonDays !== undefined) {
    params.horizonDays = String(options.horizonDays);
  }
  if (options.includeSynthetic) {
    params.includeSynthetic = 'true';
  }
  const response = await apiClient.get<ApiSuccess<AnalyticsForecastIngredientsDto>>(
    '/v1/analytics/forecast-ingredients',
    { params },
  );
  return response.data.data;
}

export async function fetchAnalyticsOverview(
  query: AnalyticsQuery = {},
): Promise<AnalyticsOverviewDto> {
  const response = await apiClient.get<ApiSuccess<AnalyticsOverviewDto>>('/v1/analytics/overview', {
    params: buildAnalyticsQueryParams(query),
  });
  return response.data.data;
}

/** The AI narrative can take up to ~25 s upstream; use the long timeout. */
export async function generateAnalyticsInsight(
  query: AnalyticsQuery = {},
): Promise<AnalyticsInsightResultDto> {
  const body: Record<string, unknown> = {};
  if (query.dateFrom) body.dateFrom = query.dateFrom;
  if (query.dateTo) body.dateTo = query.dateTo;
  if (query.includeSynthetic) body.includeSynthetic = true;
  if (query.status) body.status = query.status;
  if (query.paymentStatus) body.paymentStatus = query.paymentStatus;
  const response = await apiClient.post<ApiSuccess<AnalyticsInsightResultDto>>(
    '/v1/analytics/insights',
    body,
    { timeout: ANALYTICS_LONG_REQUEST_TIMEOUT_MS },
  );
  return response.data.data;
}

export type AnalyticsPeriodPreset =
  'today' | 'this-week' | 'this-month' | 'last-month' | 'last-3-months' | 'all';

export const ANALYTICS_PERIOD_PRESETS: readonly {
  readonly key: AnalyticsPeriodPreset;
  readonly label: string;
}[] = [
  { key: 'today', label: 'Hari Ini' },
  { key: 'this-week', label: 'Minggu Ini' },
  { key: 'this-month', label: 'Bulan Ini' },
  { key: 'last-month', label: 'Bulan Lalu' },
  { key: 'last-3-months', label: '3 Bulan' },
  { key: 'all', label: 'Semua' },
];

/** Daily/weekly presets render day-level trend bars; longer ranges keep monthly buckets. */
export function resolveAnalyticsGroupBy(
  preset: AnalyticsPeriodPreset,
): TrendGranularity | undefined {
  return preset === 'today' || preset === 'this-week' ? 'day' : undefined;
}

function monthBounds(year: number, monthIndex: number): { from: string; to: string } {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const last = new Date(Date.UTC(year, monthIndex + 1, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
}

/**
 * Event-date range for a preset, relative to `todayWib` (YYYY-MM-DD). Whole
 * calendar months are used so upcoming events in the current month count too.
 */
export function resolveAnalyticsPeriod(
  preset: AnalyticsPeriodPreset,
  todayWib: string,
): { readonly dateFrom?: string; readonly dateTo?: string } {
  if (preset === 'all') return {};
  if (preset === 'today') {
    return { dateFrom: todayWib, dateTo: todayWib };
  }
  if (preset === 'this-week') {
    const day = new Date(`${todayWib}T00:00:00.000Z`);
    const diffToMonday = day.getUTCDay() === 0 ? -6 : 1 - day.getUTCDay();
    const monday = new Date(
      Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + diffToMonday),
    );
    const sunday = new Date(
      Date.UTC(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate() + 6),
    );
    return {
      dateFrom: monday.toISOString().slice(0, 10),
      dateTo: sunday.toISOString().slice(0, 10),
    };
  }
  const year = Number(todayWib.slice(0, 4));
  const month = Number(todayWib.slice(5, 7)) - 1;
  if (preset === 'this-month') {
    const { from, to } = monthBounds(year, month);
    return { dateFrom: from, dateTo: to };
  }
  if (preset === 'last-month') {
    const { from, to } = monthBounds(year, month - 1);
    return { dateFrom: from, dateTo: to };
  }
  return { dateFrom: monthBounds(year, month - 2).from, dateTo: monthBounds(year, month).to };
}

export interface ParsedInsightBullet {
  readonly label: string | null;
  readonly body: string;
}

const INSIGHT_LABEL_PREFIX_RE = /^([A-Za-z][A-Za-z0-9 &/-]{1,38}):\s+(.+)$/;

/** Splits structured `"Label: Penjelasan"` insight bullets while leaving plain sentences intact. */
export function parseInsightBullet(raw: string): ParsedInsightBullet {
  const trimmed = raw.trim();
  const match = INSIGHT_LABEL_PREFIX_RE.exec(trimmed);
  if (!match) {
    return { label: null, body: trimmed };
  }
  return {
    label: match[1]!.trim(),
    body: match[2]!.trim(),
  };
}

export function formatInsightLatency(latencyMs: number): string | null {
  if (!Number.isFinite(latencyMs) || latencyMs < 0) {
    return null;
  }
  if (latencyMs < 1000) {
    return `${Math.round(latencyMs)} md`;
  }
  return `${(latencyMs / 1000).toLocaleString('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} dtk`;
}
