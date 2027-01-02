'use client';

import * as React from 'react';
import Image from 'next/image';
import {
  BarChart3,
  CalendarRange,
  Download,
  RefreshCw,
  Sparkles,
  TrendingUp,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { formatProblemMessageId, normalizeApiError } from '@/lib/api/client';
import { parseBlobApiError } from '@/lib/api/finance';
import {
  ANALYTICS_PERIOD_PRESETS,
  fetchAnalyticsForecastIngredients,
  fetchAnalyticsOverview,
  fetchAnalyticsReportPdf,
  formatInsightLatency,
  generateAnalyticsInsight,
  parseInsightBullet,
  resolveAnalyticsGroupBy,
  resolveAnalyticsPeriod,
  type AnalyticsForecastIngredientsDto,
  type AnalyticsInsightDto,
  type AnalyticsOverviewDto,
  type AnalyticsPaymentStatusFilter,
  type AnalyticsPeriodPreset,
  type AnalyticsQuery,
  type AnalyticsSentimentGroupDto,
  type AnalyticsTopMenuDto,
} from '@/lib/api/analytics';
import { formatDateOnlyWib, formatRupiah } from '@/lib/formatters';
import { useSession } from '@/components/shell/session-context';
import { RestrictedNotice } from '@/components/shell/restricted-notice';
import { AnalyticsUploadCard } from '@/components/analytics/analytics-upload-card';
import { AnalyticsDonutChart, MonthlyTrendChart } from '@/components/analytics/analytics-charts';
import {
  buildMenuShareSegments,
  buildPaymentStatusSegments,
  buildSentimentSegments,
  type MenuShareMetric,
} from '@/lib/analytics-charts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBanner, type StatusTone } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';

const PAYMENT_FILTER_OPTIONS: readonly {
  value: '' | AnalyticsPaymentStatusFilter;
  label: string;
}[] = [
  { value: '', label: 'Semua status bayar' },
  { value: 'PAID', label: 'Lunas' },
  { value: 'PARTIALLY_PAID', label: 'DP masuk' },
  { value: 'UNPAID', label: 'Belum bayar' },
];

function formatNumber(value: number, decimals = 0): string {
  return value.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatPercent(value: number | null, decimals = 1): string {
  return value === null ? '-' : `${formatNumber(value, decimals)}%`;
}

function formatDateLabel(dateOnly: string): string {
  const [y, m, d] = dateOnly.split('-');
  return `${d}/${m}/${y}`;
}

function KpiCard(props: {
  readonly label: string;
  readonly value: string;
  readonly unit?: string;
  readonly hint: string;
  readonly icon: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="p-4 lg:p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-muted-foreground sm:text-sm">
            {props.label}
          </span>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground sm:h-10 sm:w-10">
            {props.icon}
          </div>
        </div>
        <p className="mt-2.5 break-words text-xl font-extrabold tabular-nums text-foreground sm:text-2xl lg:text-[26px]">
          {props.value}
          {props.unit ? (
            <span className="ml-1 text-sm font-semibold text-muted-foreground sm:text-base">
              {props.unit}
            </span>
          ) : null}
        </p>
        <p className="mt-1 text-xs font-medium text-muted-foreground sm:text-sm">{props.hint}</p>
      </CardContent>
    </Card>
  );
}

function TopMenuList(props: {
  readonly menus: readonly AnalyticsTopMenuDto[];
  readonly by: 'portions' | 'orders';
}) {
  if (props.menus.length === 0) {
    return <p className="text-base text-muted-foreground">Belum ada pesanan pada periode ini.</p>;
  }
  const maxMetric = Math.max(
    1,
    ...props.menus.map((menu) => (props.by === 'portions' ? menu.portions : menu.orderCount)),
  );
  return (
    <ol className="space-y-2.5">
      {props.menus.map((menu, index) => {
        const value = props.by === 'portions' ? menu.portions : menu.orderCount;
        const pct = Math.max(4, (value / maxMetric) * 100);
        return (
          <li
            key={menu.menuId}
            className="space-y-2 rounded-xl border border-border bg-card px-4 py-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground sm:text-base">
                  {index + 1}. {menu.menuName}
                </p>
                <p className="text-xs text-muted-foreground sm:text-sm">
                  {formatRupiah(menu.revenue)}
                </p>
              </div>
              <p className="shrink-0 text-right text-sm font-bold tabular-nums text-foreground sm:text-base">
                {props.by === 'portions'
                  ? `${formatNumber(menu.portions)} box`
                  : `${formatNumber(menu.orderCount)} pesanan`}
              </p>
            </div>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-[#f1ede6]"
              aria-hidden="true"
            >
              <div
                className="h-full rounded-full bg-[#991b1b]/85 transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function SentimentSummary(props: {
  readonly primary: AnalyticsSentimentGroupDto;
  readonly synthetic: AnalyticsSentimentGroupDto | null;
}) {
  const useSynthetic = props.primary.total === 0 && (props.synthetic?.total ?? 0) > 0;
  const group = useSynthetic && props.synthetic ? props.synthetic : props.primary;
  if (group.total === 0) {
    return (
      <p className="text-base text-muted-foreground">
        Belum ada ulasan pelanggan riil pada periode ini.
      </p>
    );
  }
  const segments = buildSentimentSegments(group);
  return (
    <div className="space-y-4">
      {useSynthetic ? <Badge variant="secondary">Data Simulasi</Badge> : null}
      <AnalyticsDonutChart
        segments={segments}
        centerValue={formatPercent(group.positiveRate)}
        centerLabel="Positif"
        ariaLabel="Grafik pie proporsi sentimen ulasan pelanggan"
        emptyMessage="Belum ada ulasan pelanggan pada periode ini."
        size="sm"
      />
      <p className="text-xs text-muted-foreground">
        Total {formatNumber(group.total)} ulasan teranalisis ({formatNumber(group.positive)}{' '}
        positif, {formatNumber(group.negative)} negatif).
      </p>
    </div>
  );
}

function InsightPanel(props: { readonly insight: AnalyticsInsightDto }) {
  const { insight } = props;
  const latencyLabel = formatInsightLatency(insight.latency_ms);

  return (
    <div className="space-y-5">
      {/* Executive Summary */}
      <div className="space-y-2.5 rounded-xl border border-[#dad9d6] bg-[#f9f9f8] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wide text-[#5c3271]">
            Ringkasan Eksekutif
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant="outline"
              className={cn(
                'text-[11px] font-semibold',
                insight.is_fallback
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-[#5c3271]/25 bg-[#f5eff8] text-[#5c3271]',
              )}
            >
              {insight.is_fallback
                ? 'Ringkasan Otomatis (Fallback)'
                : `Model Lokal: ${insight.model_used}`}
            </Badge>
            {latencyLabel ? (
              <span className="text-xs font-medium tabular-nums text-[#63635e]">
                {latencyLabel}
              </span>
            ) : null}
          </div>
        </div>
        <p className="text-[15px] leading-relaxed text-[#21201c]">{insight.executive_summary}</p>
      </div>

      {/* Highlights & Operational Recommendations Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {insight.key_highlights.length > 0 ? (
          <div className="space-y-2.5 rounded-xl border border-[#dad9d6] bg-white p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-[#63635e]">
              Sorotan Utama ({insight.key_highlights.length})
            </p>
            <ul className="space-y-2.5">
              {insight.key_highlights.map((item, idx) => {
                const parsed = parseInsightBullet(item);
                return (
                  <li
                    key={`${idx}-${item}`}
                    className="rounded-lg border border-[#ecebe7] bg-[#fbfbfa] p-3 text-sm leading-relaxed text-[#21201c]"
                  >
                    {parsed.label ? (
                      <div className="mb-1">
                        <span className="inline-block rounded bg-[#f5eff8] px-2 py-0.5 text-xs font-bold text-[#5c3271]">
                          {parsed.label}
                        </span>
                      </div>
                    ) : null}
                    <p>{parsed.body}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {insight.operational_recommendations.length > 0 ? (
          <div className="space-y-2.5 rounded-xl border border-[#dad9d6] bg-white p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-[#63635e]">
              Rekomendasi Operasional ({insight.operational_recommendations.length})
            </p>
            <ol className="space-y-2.5">
              {insight.operational_recommendations.map((item, idx) => {
                const parsed = parseInsightBullet(item);
                return (
                  <li
                    key={`${idx}-${item}`}
                    className="flex items-start gap-3 rounded-lg border border-[#ecebe7] bg-[#fbfbfa] p-3 text-sm leading-relaxed text-[#21201c]"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold tabular-nums text-primary"
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      {parsed.label ? (
                        <div className="mb-1">
                          <span className="inline-block rounded bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">
                            {parsed.label}
                          </span>
                        </div>
                      ) : null}
                      <p>{parsed.body}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : null}
      </div>

      <p className="text-xs text-[#63635e]">
        Seluruh angka pada ringkasan ini diverifikasi otomatis terhadap data KPI periode{' '}
        <span className="font-semibold text-[#21201c]">{insight.period}</span>. Tinjau kembali
        sebelum dijadikan keputusan operasional.
      </p>
    </div>
  );
}

export default function AnalyticsPage() {
  const { role, isOnline } = useSession();
  const todayWib = React.useMemo(() => formatDateOnlyWib(), []);

  const [preset, setPreset] = React.useState<AnalyticsPeriodPreset | 'custom'>('this-month');
  const [customFrom, setCustomFrom] = React.useState('');
  const [customTo, setCustomTo] = React.useState('');
  const [customError, setCustomError] = React.useState<string | null>(null);
  const [appliedCustom, setAppliedCustom] = React.useState<{
    dateFrom: string;
    dateTo: string;
  } | null>(null);
  const [paymentStatus, setPaymentStatus] = React.useState<'' | AnalyticsPaymentStatusFilter>('');
  const [includeSynthetic, setIncludeSynthetic] = React.useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = React.useState(false);
  const [showUploadCard, setShowUploadCard] = React.useState(false);
  const [activeSection, setActiveSection] = React.useState<'ai' | 'menu' | 'payment'>('ai');
  const [overviewPieView, setOverviewPieView] = React.useState<'payment' | 'menu'>('payment');
  const [menuPieMetric, setMenuPieMetric] = React.useState<MenuShareMetric>('portions');

  const hasManualPeriodChoiceRef = React.useRef(false);
  const hasManualSyntheticChoiceRef = React.useRef(false);

  const [overview, setOverview] = React.useState<AnalyticsOverviewDto | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);

  const [insight, setInsight] = React.useState<AnalyticsInsightDto | null>(null);
  const [isGeneratingInsight, setIsGeneratingInsight] = React.useState(false);
  const [insightError, setInsightError] = React.useState<string | null>(null);

  const [forecastHorizonDays, setForecastHorizonDays] = React.useState<7 | 14 | 28>(7);
  const [forecastData, setForecastData] = React.useState<AnalyticsForecastIngredientsDto | null>(
    null,
  );
  const [isLoadingForecast, setIsLoadingForecast] = React.useState(false);
  const [forecastError, setForecastError] = React.useState<string | null>(null);

  const [isDownloading, setIsDownloading] = React.useState(false);
  const [banner, setBanner] = React.useState<{
    tone: StatusTone;
    title: string;
    detail?: string;
  } | null>(null);

  const query = React.useMemo<AnalyticsQuery>(() => {
    const range =
      preset === 'custom' ? (appliedCustom ?? {}) : resolveAnalyticsPeriod(preset, todayWib);
    return {
      ...range,
      includeSynthetic,
      ...(paymentStatus ? { paymentStatus } : {}),
    };
  }, [appliedCustom, includeSynthetic, paymentStatus, preset, todayWib]);

  const overviewQuery = React.useMemo<AnalyticsQuery>(() => {
    if (preset === 'custom') return query;
    const groupBy = resolveAnalyticsGroupBy(preset);
    return groupBy ? { ...query, groupBy } : query;
  }, [preset, query]);

  const periodLabel = React.useMemo(() => {
    if (query.dateFrom && query.dateTo) {
      return `${formatDateLabel(query.dateFrom)} – ${formatDateLabel(query.dateTo)}`;
    }
    return 'Semua periode';
  }, [query.dateFrom, query.dateTo]);

  React.useEffect(() => {
    if (role !== 'ADMIN') return;
    let cancelled = false;

    async function loadOverview() {
      setIsLoading(true);
      setLoadError(null);
      // A narrative only describes the numbers it was generated from.
      setInsight(null);
      setInsightError(null);
      setForecastData(null);
      setForecastError(null);
      try {
        const data = await fetchAnalyticsOverview(overviewQuery);
        if (cancelled) return;

        if (data.kpis.totalOrders === 0 && !paymentStatus) {
          if (
            !includeSynthetic &&
            !hasManualSyntheticChoiceRef.current &&
            data.dataNotice.syntheticOrdersInPeriod > 0
          ) {
            setIncludeSynthetic(true);
            return;
          }
          if (preset !== 'all' && !hasManualPeriodChoiceRef.current) {
            if (!includeSynthetic && !hasManualSyntheticChoiceRef.current) {
              setIncludeSynthetic(true);
            }
            setPreset('all');
            return;
          }
        }

        setOverview(data);
      } catch (error) {
        if (!cancelled) {
          setLoadError(
            formatProblemMessageId(normalizeApiError(error, '/api/v1/analytics/overview')),
          );
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    void loadOverview();
    return () => {
      cancelled = true;
    };
  }, [includeSynthetic, overviewQuery, paymentStatus, preset, reloadTick, role]);

  const kpis = overview?.kpis;
  const trendGranularity = overview?.filter.groupBy ?? 'month';
  const trendGranularityLabel =
    trendGranularity === 'day' ? 'Harian' : trendGranularity === 'week' ? 'Mingguan' : 'Bulanan';
  const paymentPieSegments = React.useMemo(
    () => (kpis ? buildPaymentStatusSegments(kpis.payment) : []),
    [kpis],
  );
  const menuPieSegments = React.useMemo(
    () =>
      kpis
        ? buildMenuShareSegments(
            kpis.topMenus.byPortionVolume,
            {
              totalPortions: kpis.totalPortions,
              totalRevenue: kpis.revenue.orderBased,
            },
            menuPieMetric,
          )
        : [],
    [kpis, menuPieMetric],
  );

  if (role !== 'ADMIN') {
    return <RestrictedNotice featureName="Laporan & Analitik Bisnis" />;
  }

  const applyCustomRange = () => {
    if (!customFrom || !customTo) {
      setCustomError('Isi tanggal mulai dan tanggal akhir.');
      return;
    }
    if (customFrom > customTo) {
      setCustomError('Tanggal akhir harus sama atau setelah tanggal mulai.');
      return;
    }
    setCustomError(null);
    hasManualPeriodChoiceRef.current = true;
    setAppliedCustom({ dateFrom: customFrom, dateTo: customTo });
    setPreset('custom');
  };

  const handleGenerateInsight = async () => {
    setIsGeneratingInsight(true);
    setInsightError(null);
    try {
      const result = await generateAnalyticsInsight(query);
      setInsight(result.insight);
    } catch (error) {
      setInsightError(
        formatProblemMessageId(normalizeApiError(error, '/api/v1/analytics/insights')),
      );
    } finally {
      setIsGeneratingInsight(false);
    }
  };

  const handleGenerateForecast = async (overrideHorizon?: 7 | 14 | 28) => {
    if (isLoadingForecast || !isOnline) return;
    const horizon = overrideHorizon ?? forecastHorizonDays;
    setIsLoadingForecast(true);
    setForecastError(null);
    try {
      const result = await fetchAnalyticsForecastIngredients({
        horizonDays: horizon,
        includeSynthetic,
      });
      setForecastData(result);
    } catch (error) {
      setForecastError(
        formatProblemMessageId(normalizeApiError(error, '/api/v1/analytics/forecast-ingredients')),
      );
    } finally {
      setIsLoadingForecast(false);
    }
  };

  const handleDownloadPdf = async () => {
    setIsDownloading(true);
    setBanner(null);
    try {
      const { blob, filename } = await fetchAnalyticsReportPdf(query);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      setBanner({
        tone: 'success',
        title: 'Laporan PDF berhasil diunduh',
        detail: `Berkas "${filename}" untuk ${periodLabel} siap disimpan atau dicetak.`,
      });
    } catch (error) {
      const problem = await parseBlobApiError(error, '/api/v1/analytics/report/pdf');
      setBanner({
        tone: 'error',
        title: 'Gagal mengunduh laporan PDF',
        detail: formatProblemMessageId(problem),
      });
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
            Laporan & Ringkasan Usaha
          </h1>
          <p className="text-base text-muted-foreground">
            Pantau pesanan, omzet, pembayaran, dan menu terlaris berdasarkan tanggal acara.
          </p>
        </div>
        <Button
          type="button"
          size="lg"
          disabled={isDownloading || isLoading || Boolean(loadError)}
          onClick={() => void handleDownloadPdf()}
        >
          <Download className="h-5 w-5" aria-hidden="true" />
          {isDownloading ? 'Menyiapkan PDF...' : 'Unduh Laporan PDF'}
        </Button>
      </div>

      {banner ? (
        <StatusBanner
          tone={banner.tone}
          title={banner.title}
          {...(banner.detail ? { detail: banner.detail } : {})}
          actionLabel="Tutup"
          onAction={() => setBanner(null)}
        />
      ) : null}

      {/* Filters */}
      <Card>
        <CardContent className="space-y-3 p-4 sm:space-y-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <select
              aria-label="Pilih periode"
              value={preset}
              onChange={(event) => {
                hasManualPeriodChoiceRef.current = true;
                setPreset(event.target.value as AnalyticsPeriodPreset);
              }}
              className="min-h-[44px] w-full rounded-lg border border-input bg-card px-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary sm:hidden"
            >
              {ANALYTICS_PERIOD_PRESETS.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>

            <div
              className="hidden gap-2 sm:flex sm:flex-wrap"
              role="group"
              aria-label="Pilih periode"
            >
              {ANALYTICS_PERIOD_PRESETS.map((option) => (
                <Button
                  key={option.key}
                  type="button"
                  size="sm"
                  variant={preset === option.key ? 'default' : 'outline'}
                  aria-pressed={preset === option.key}
                  onClick={() => {
                    hasManualPeriodChoiceRef.current = true;
                    setPreset(option.key);
                  }}
                  className="min-h-[44px]"
                >
                  {option.label}
                </Button>
              ))}
            </div>

            <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
              <select
                aria-label="Status pembayaran"
                value={paymentStatus}
                onChange={(event) =>
                  setPaymentStatus(event.target.value as '' | AnalyticsPaymentStatusFilter)
                }
                className="min-h-[44px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary sm:w-auto"
              >
                {PAYMENT_FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>

              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={includeSynthetic}
                  onChange={(event) => {
                    hasManualSyntheticChoiceRef.current = true;
                    setIncludeSynthetic(event.target.checked);
                  }}
                  className="h-4 w-4 accent-[#9e1b32]"
                />
                <span>Data simulasi</span>
              </label>

              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowAdvancedFilters((prev) => !prev)}
                aria-expanded={showAdvancedFilters}
                className="min-h-[44px] sm:hidden"
              >
                {showAdvancedFilters ? 'Tutup Filter' : 'Filter Lanjutan'}
              </Button>
            </div>
          </div>

          <div
            className={cn(
              'grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end',
              !showAdvancedFilters && 'hidden sm:grid',
            )}
          >
            <label className="space-y-1 text-xs font-semibold text-foreground sm:text-sm">
              <span>Dari tanggal</span>
              <input
                type="date"
                value={customFrom}
                onChange={(event) => setCustomFrom(event.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-foreground sm:text-sm">
              <span>Sampai tanggal</span>
              <input
                type="date"
                value={customTo}
                onChange={(event) => setCustomTo(event.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </label>
            <Button
              type="button"
              variant={preset === 'custom' ? 'default' : 'outline'}
              onClick={applyCustomRange}
              className="min-h-[44px]"
            >
              <CalendarRange className="h-4 w-4" aria-hidden="true" />
              Terapkan
            </Button>
          </div>
          {customError ? (
            <p className="text-sm font-semibold text-destructive">{customError}</p>
          ) : null}

          <p className="text-xs text-muted-foreground sm:text-sm">Menampilkan: {periodLabel}</p>
        </CardContent>
      </Card>

      {loadError ? (
        <StatusBanner
          tone="error"
          title="Gagal memuat data analitik"
          detail={loadError}
          actionLabel="Coba Lagi"
          onAction={() => setReloadTick((tick) => tick + 1)}
        />
      ) : null}

      {overview?.dataNotice.message ? (
        <StatusBanner
          tone={overview.dataNotice.includesSyntheticData ? 'warning' : 'info'}
          title={
            overview.dataNotice.includesSyntheticData ? 'Data simulasi disertakan' : 'Catatan data'
          }
          detail={overview.dataNotice.message}
        />
      ) : null}

      {isLoading && !overview ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" aria-busy="true">
          {[1, 2, 3, 4].map((key) => (
            <div key={key} className="h-36 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : null}

      {kpis ? (
        <div className={cn('space-y-8', isLoading && 'opacity-60')} aria-busy={isLoading}>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <KpiCard
              label="Total Pesanan"
              value={formatNumber(kpis.totalOrders)}
              unit="pesanan"
              hint={`${formatNumber(kpis.completedOrders)} sudah terkirim`}
              icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
            />
            <KpiCard
              label="Porsi Terjual"
              value={formatNumber(kpis.totalPortions)}
              unit="box"
              hint={`Rata-rata ${formatNumber(kpis.averagePortionsPerOrder.mean, 1)} box per pesanan`}
              icon={<UtensilsCrossed className="h-5 w-5" aria-hidden="true" />}
            />
            <KpiCard
              label="Omzet (nilai pesanan)"
              value={formatRupiah(kpis.revenue.orderBased)}
              hint={`Kas masuk: ${formatRupiah(kpis.revenue.cashCollected)}`}
              icon={<TrendingUp className="h-5 w-5" aria-hidden="true" />}
            />
            <KpiCard
              label="Sisa Piutang"
              value={formatRupiah(kpis.payment.outstandingReceivables)}
              hint={`${formatNumber(kpis.payment.partiallyPaidOrders + kpis.payment.unpaidOrders)} pesanan belum lunas`}
              icon={<Wallet className="h-5 w-5" aria-hidden="true" />}
            />
          </div>

          {/* Executive Charts Row: Monthly Trend Graph + Interactive Pie/Donut Distribution */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <Card className="xl:col-span-7">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg sm:text-xl">
                  Tren Omzet &amp; Volume {trendGranularityLabel}
                </CardTitle>
                <CardDescription>
                  Perbandingan performa {trendGranularityLabel.toLowerCase()} berdasarkan tanggal
                  acara ({periodLabel}).
                </CardDescription>
              </CardHeader>
              <CardContent>
                <MonthlyTrendChart
                  trend={overview?.trend ?? []}
                  periodLabel={periodLabel}
                  granularity={trendGranularity}
                  {...(!includeSynthetic
                    ? {
                        onEnableSyntheticFallback: () => {
                          hasManualPeriodChoiceRef.current = true;
                          hasManualSyntheticChoiceRef.current = true;
                          setPreset('all');
                          setIncludeSynthetic(true);
                        },
                      }
                    : {})}
                />
              </CardContent>
            </Card>

            <Card className="xl:col-span-5">
              <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-0.5">
                  <CardTitle className="text-lg sm:text-xl">
                    {overviewPieView === 'payment'
                      ? 'Distribusi Status Bayar'
                      : 'Proporsi Menu Terlaris'}
                  </CardTitle>
                  <CardDescription>
                    {overviewPieView === 'payment'
                      ? 'Komposisi pesanan lunas, DP masuk, dan belum bayar.'
                      : 'Kontribusi porsi box per menu terhadap total penjualan.'}
                  </CardDescription>
                </div>

                <div
                  role="group"
                  aria-label="Pilih tampilan pie chart"
                  className="inline-flex w-fit shrink-0 items-center gap-1 rounded-xl border border-[#e5e0d8] bg-[#faf9f7] p-1"
                >
                  <button
                    type="button"
                    aria-pressed={overviewPieView === 'payment'}
                    onClick={() => setOverviewPieView('payment')}
                    className={cn(
                      'min-h-[34px] cursor-pointer rounded-lg px-2.5 text-xs font-semibold transition-colors',
                      overviewPieView === 'payment'
                        ? 'bg-[#991b1b] text-white shadow-xs'
                        : 'text-[#57534e] hover:bg-white hover:text-[#1c1917]',
                    )}
                  >
                    Pembayaran
                  </button>
                  <button
                    type="button"
                    aria-pressed={overviewPieView === 'menu'}
                    onClick={() => setOverviewPieView('menu')}
                    className={cn(
                      'min-h-[34px] cursor-pointer rounded-lg px-2.5 text-xs font-semibold transition-colors',
                      overviewPieView === 'menu'
                        ? 'bg-[#991b1b] text-white shadow-xs'
                        : 'text-[#57534e] hover:bg-white hover:text-[#1c1917]',
                    )}
                  >
                    Menu
                  </button>
                </div>
              </CardHeader>
              <CardContent>
                {overviewPieView === 'payment' ? (
                  <AnalyticsDonutChart
                    segments={paymentPieSegments}
                    centerValue={formatNumber(kpis.totalOrders)}
                    centerLabel="Total Pesanan"
                    ariaLabel="Pie chart distribusi status pembayaran pesanan"
                    emptyMessage="Belum ada pesanan pada periode ini untuk menampilkan distribusi pembayaran."
                  />
                ) : (
                  <AnalyticsDonutChart
                    segments={menuPieSegments}
                    centerValue={
                      menuPieMetric === 'revenue'
                        ? formatRupiah(kpis.revenue.orderBased)
                        : `${formatNumber(kpis.totalPortions)}`
                    }
                    centerLabel={menuPieMetric === 'revenue' ? 'Total Omzet' : 'Total Box'}
                    ariaLabel="Pie chart kontribusi menu terlaris"
                    emptyMessage="Belum ada penjualan menu pada periode ini."
                  />
                )}
              </CardContent>
            </Card>
          </div>

          {/* Segmented Section Tabs */}
          <div
            className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#dad9d6] bg-[#f9f9f8] p-1"
            role="tablist"
            aria-label="Bagian analitik"
          >
            {(
              [
                { id: 'ai', label: 'Ringkasan & AI' },
                { id: 'menu', label: 'Menu & Tren' },
                { id: 'payment', label: 'Bayar & Ulasan' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                id={`analytics-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={activeSection === tab.id}
                aria-controls={`analytics-panel-${tab.id}`}
                onClick={() => setActiveSection(tab.id)}
                className={cn(
                  'min-h-[44px] cursor-pointer rounded-lg px-2 text-xs font-semibold transition sm:text-sm',
                  activeSection === tab.id
                    ? 'bg-white text-[#21201c] shadow-xs'
                    : 'text-[#63635e] hover:text-[#21201c]',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeSection === 'ai' ? (
            <div
              id="analytics-panel-ai"
              role="tabpanel"
              aria-labelledby="analytics-tab-ai"
              className="space-y-5"
            >
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-center gap-3">
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full border border-[#dfdcd5] bg-[#faf9f7] shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
                      <Image
                        src="/ai-mascot-avatar.png"
                        alt="Maskot Asisten AI Catering Si Kembar"
                        width={44}
                        height={44}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="space-y-0.5">
                      <CardTitle className="text-xl">Ringkasan AI</CardTitle>
                      <CardDescription>
                        Narasi singkat dan saran dari angka di atas untuk {periodLabel}.
                      </CardDescription>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant={insight ? 'outline' : 'default'}
                    className="min-h-[44px]"
                    disabled={isGeneratingInsight || isLoading}
                    onClick={() => void handleGenerateInsight()}
                  >
                    {insight ? (
                      <RefreshCw className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-5 w-5" aria-hidden="true" />
                    )}
                    {isGeneratingInsight
                      ? 'Membuat ringkasan...'
                      : insight
                        ? 'Buat Ulang'
                        : 'Buat Ringkasan AI'}
                  </Button>
                </CardHeader>
                <CardContent className="space-y-4">
                  {overview.kpis.totalOrders === 0 && !includeSynthetic ? (
                    <div className="flex flex-col gap-2 rounded-xl border border-[#dad9d6] bg-[#f9f9f8] p-3.5 text-sm text-[#21201c] sm:flex-row sm:items-center sm:justify-between">
                      <p className="leading-relaxed text-[#63635e]">
                        Belum ada pesanan non-simulasi pada periode{' '}
                        <span className="font-semibold text-[#21201c]">{periodLabel}</span>.
                        Aktifkan data simulasi atau pilih semua periode untuk melihat analisis data
                        lengkap.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setPreset('all');
                          setIncludeSynthetic(true);
                        }}
                        className="min-h-[44px] shrink-0"
                      >
                        Lihat Semua + Simulasi
                      </Button>
                    </div>
                  ) : null}
                  {insightError ? (
                    <StatusBanner
                      tone="error"
                      title="Ringkasan AI belum bisa dibuat"
                      detail={`${insightError} Angka di halaman ini tetap bisa dipakai.`}
                      actionLabel="Coba Lagi"
                      onAction={() => void handleGenerateInsight()}
                    />
                  ) : insight ? (
                    <InsightPanel insight={insight} />
                  ) : isGeneratingInsight ? (
                    <StatusBanner
                      tone="loading"
                      title="Sedang membuat ringkasan"
                      detail="Proses ini bisa memakan waktu hingga setengah menit."
                    />
                  ) : (
                    <p className="text-base text-muted-foreground">
                      Tekan &quot;Buat Ringkasan AI&quot; untuk mendapatkan narasi dan saran
                      operasional.
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <CardTitle className="text-xl">Perkiraan Bahan dari Forecasting</CardTitle>
                    <CardDescription>
                      Estimasi belanja bahan baku dari prediksi permintaan mingguan per menu.
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Pilih rentang prediksi"
                      value={forecastHorizonDays}
                      disabled={isLoadingForecast}
                      onChange={(event) => {
                        const next = Number(event.target.value) as 7 | 14 | 28;
                        setForecastHorizonDays(next);
                        if (forecastData) {
                          void handleGenerateForecast(next);
                        }
                      }}
                      className="min-h-[44px] rounded-xl border border-input bg-white px-3 text-sm font-semibold text-foreground"
                    >
                      <option value={7}>7 Hari (1 Minggu)</option>
                      <option value={14}>14 Hari (2 Minggu)</option>
                      <option value={28}>28 Hari (4 Minggu)</option>
                    </select>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isLoadingForecast || !isOnline}
                      onClick={() => void handleGenerateForecast()}
                      className="min-h-[44px] gap-2"
                    >
                      <TrendingUp className="h-4 w-4 text-primary" aria-hidden="true" />
                      <span>
                        {isLoadingForecast
                          ? 'Menghitung...'
                          : forecastData
                            ? 'Hitung Ulang'
                            : 'Hitung Perkiraan'}
                      </span>
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {forecastError ? (
                    <StatusBanner
                      tone="warning"
                      title="Perkiraan bahan belum dapat dihitung"
                      detail={forecastError}
                      actionLabel="Coba Lagi"
                      onAction={() => void handleGenerateForecast()}
                    />
                  ) : isLoadingForecast ? (
                    <StatusBanner
                      tone="loading"
                      title="Menghitung prediksi permintaan & kebutuhan bahan..."
                      detail="Menggabungkan riwayat pesanan mingguan dengan resep baku dapur."
                    />
                  ) : forecastData ? (
                    <div className="space-y-4">
                      <StatusBanner
                        tone="info"
                        title={`Model ${forecastData.modelName} v${forecastData.modelVersion} · ${forecastData.horizonWeeks} minggu (${forecastData.uniqueWeeksUsed} minggu data historis)`}
                        detail={forecastData.dataDisclaimer}
                      />

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="rounded-xl border border-border bg-[#faf9f7] p-3.5">
                          <p className="text-xs font-medium text-muted-foreground">
                            Total Prediksi Porsi
                          </p>
                          <p className="mt-1 text-xl font-bold tabular-nums text-foreground">
                            {forecastData.totalPredictedPortions.toLocaleString('id-ID')} porsi
                          </p>
                        </div>
                        <div className="rounded-xl border border-border bg-[#faf9f7] p-3.5">
                          <p className="text-xs font-medium text-muted-foreground">
                            Menu Diprediksi
                          </p>
                          <p className="mt-1 text-xl font-bold tabular-nums text-foreground">
                            {forecastData.menuForecasts.length} menu
                          </p>
                        </div>
                        <div className="rounded-xl border border-border bg-[#faf9f7] p-3.5">
                          <p className="text-xs font-medium text-muted-foreground">
                            Jenis Bahan Belanja
                          </p>
                          <p className="mt-1 text-xl font-bold tabular-nums text-foreground">
                            {forecastData.ingredients.length} bahan
                          </p>
                        </div>
                      </div>

                      {forecastData.ingredients.length > 0 ? (
                        <div className="overflow-x-auto rounded-xl border border-border">
                          <table className="w-full text-left text-sm">
                            <thead className="border-b border-border bg-[#faf9f7] text-xs font-semibold text-muted-foreground">
                              <tr>
                                <th className="px-3.5 py-2.5">Bahan Baku</th>
                                <th className="px-3.5 py-2.5">Estimasi Belanja</th>
                                <th className="px-3.5 py-2.5">Takaran Dasar</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border bg-white">
                              {forecastData.ingredients.map((item) => (
                                <tr key={item.ingredientId}>
                                  <td className="px-3.5 py-2.5 font-medium text-foreground">
                                    {item.ingredientName}
                                  </td>
                                  <td className="px-3.5 py-2.5 font-semibold tabular-nums text-foreground">
                                    {item.shoppingQuantity !== null && item.shoppingUnit
                                      ? `${item.shoppingQuantity.toLocaleString('id-ID')} ${item.shoppingUnit}`
                                      : `${item.totalBaseQuantity.toLocaleString('id-ID')} ${item.baseUnit}`}
                                  </td>
                                  <td className="px-3.5 py-2.5 tabular-nums text-muted-foreground">
                                    {item.totalBaseQuantity.toLocaleString('id-ID')} {item.baseUnit}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          Belum ada item resep baku yang terhubung ke menu yang diprediksi.
                        </p>
                      )}

                      {forecastData.unmappedMenus.length > 0 ? (
                        <p className="text-xs text-muted-foreground">
                          Menu tanpa resep baku (tidak dihitung bahan):{' '}
                          {forecastData.unmappedMenus.join(', ')}.
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Tekan <strong>Hitung Perkiraan</strong> untuk melihat prediksi porsi mingguan
                      dan estimasi kebutuhan belanja bahan baku (memerlukan minimal 4 minggu unik
                      data pesanan; aktifkan &ldquo;Sertakan data simulasi&rdquo; bila data produksi
                      riil belum mencukupi).
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}

          {activeSection === 'menu' ? (
            <div
              id="analytics-panel-menu"
              role="tabpanel"
              aria-labelledby="analytics-tab-menu"
              className="space-y-5"
            >
              {kpis.totalOrders === 0 ? (
                <Card>
                  <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                    <div className="space-y-1">
                      <p className="text-base font-bold text-foreground">
                        Belum ada data tren &amp; menu terlaris
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Tidak ada pesanan pada periode {periodLabel}.
                        {!includeSynthetic
                          ? ' Aktifkan data simulasi atau pilih semua periode untuk melihat contoh data.'
                          : ''}
                      </p>
                    </div>
                    {!includeSynthetic ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setPreset('all');
                          setIncludeSynthetic(true);
                        }}
                        className="min-h-[44px] shrink-0 self-start sm:self-auto"
                      >
                        Lihat Semua + Simulasi
                      </Button>
                    ) : null}
                  </CardContent>
                </Card>
              ) : (
                <>
                  <Card>
                    <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-0.5">
                        <CardTitle className="text-xl">
                          Porsi &amp; Omzet per Menu (Pie Chart)
                        </CardTitle>
                        <CardDescription>
                          Proporsi 5 menu teratas dibandingkan keseluruhan penjualan pada{' '}
                          {periodLabel}.
                        </CardDescription>
                      </div>
                      <div
                        role="group"
                        aria-label="Pilih metrik proporsi menu"
                        className="inline-flex w-fit items-center gap-1 rounded-xl border border-[#e5e0d8] bg-[#faf9f7] p-1"
                      >
                        <button
                          type="button"
                          aria-pressed={menuPieMetric === 'portions'}
                          onClick={() => setMenuPieMetric('portions')}
                          className={cn(
                            'min-h-[34px] cursor-pointer rounded-lg px-3 text-xs font-semibold transition-colors',
                            menuPieMetric === 'portions'
                              ? 'bg-[#991b1b] text-white shadow-xs'
                              : 'text-[#57534e] hover:bg-white hover:text-[#1c1917]',
                          )}
                        >
                          Porsi (Box)
                        </button>
                        <button
                          type="button"
                          aria-pressed={menuPieMetric === 'revenue'}
                          onClick={() => setMenuPieMetric('revenue')}
                          className={cn(
                            'min-h-[34px] cursor-pointer rounded-lg px-3 text-xs font-semibold transition-colors',
                            menuPieMetric === 'revenue'
                              ? 'bg-[#991b1b] text-white shadow-xs'
                              : 'text-[#57534e] hover:bg-white hover:text-[#1c1917]',
                          )}
                        >
                          Omzet (Rp)
                        </button>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <AnalyticsDonutChart
                        segments={menuPieSegments}
                        centerValue={
                          menuPieMetric === 'revenue'
                            ? formatRupiah(kpis.revenue.orderBased)
                            : `${formatNumber(kpis.totalPortions)}`
                        }
                        centerLabel={menuPieMetric === 'revenue' ? 'Total Omzet' : 'Total Box'}
                        ariaLabel="Pie chart proporsi menu terlaris"
                        emptyMessage="Belum ada pesanan pada periode ini."
                      />
                    </CardContent>
                  </Card>

                  <div className="grid gap-5 lg:grid-cols-2">
                    <Card>
                      <CardHeader>
                        <CardTitle className="text-xl">Menu Terlaris (porsi)</CardTitle>
                        <CardDescription>Diurutkan dari jumlah box terbanyak.</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <TopMenuList menus={kpis.topMenus.byPortionVolume} by="portions" />
                      </CardContent>
                    </Card>
                    <Card>
                      <CardHeader>
                        <CardTitle className="text-xl">Menu Paling Sering Dipesan</CardTitle>
                        <CardDescription>Diurutkan dari jumlah pesanan terbanyak.</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <TopMenuList menus={kpis.topMenus.byOrderCount} by="orders" />
                      </CardContent>
                    </Card>
                  </div>
                </>
              )}
            </div>
          ) : null}

          {activeSection === 'payment' ? (
            <div
              id="analytics-panel-payment"
              role="tabpanel"
              aria-labelledby="analytics-tab-payment"
              className="grid gap-5 lg:grid-cols-2"
            >
              <Card>
                <CardHeader>
                  <CardTitle className="text-xl">Pembayaran</CardTitle>
                  <CardDescription>Kepatuhan pembayaran pesanan pada periode ini.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-5 text-base">
                  <AnalyticsDonutChart
                    segments={paymentPieSegments}
                    centerValue={formatPercent(kpis.payment.collectionRate)}
                    centerLabel="Kas Masuk"
                    ariaLabel="Pie chart kepatuhan pembayaran"
                    emptyMessage="Belum ada data pembayaran pada periode ini."
                    size="sm"
                  />

                  <div className="space-y-2.5 border-t border-border pt-4 text-sm sm:text-base">
                    {[
                      [
                        'Pesanan lunas',
                        `${formatNumber(kpis.payment.paidOrders)} (${formatPercent(kpis.payment.paidOrderRate)})`,
                      ],
                      ['DP masuk, belum lunas', formatNumber(kpis.payment.partiallyPaidOrders)],
                      ['Belum bayar', formatNumber(kpis.payment.unpaidOrders)],
                      ['Kas terkumpul dari tagihan', formatPercent(kpis.payment.collectionRate)],
                      [
                        'Pelunasan tepat waktu (H-1)',
                        kpis.payment.onTimeFinalPayment.rate === null
                          ? 'Belum ada data'
                          : `${formatPercent(kpis.payment.onTimeFinalPayment.rate)} (${kpis.payment.onTimeFinalPayment.onTime}/${kpis.payment.onTimeFinalPayment.withDueDate})`,
                      ],
                    ].map(([label, value]) => (
                      <div key={label} className="flex items-center justify-between gap-3">
                        <span className="text-muted-foreground">{label}</span>
                        <span className="font-bold tabular-nums text-foreground">{value}</span>
                      </div>
                    ))}
                  </div>
                  {kpis.cancelledWithPayment.orders > 0 ? (
                    <p className="pt-1 text-sm text-muted-foreground">
                      {formatNumber(kpis.cancelledWithPayment.orders)} pesanan batal dengan DP{' '}
                      {formatRupiah(kpis.cancelledWithPayment.amount)} (tidak dihitung sebagai
                      omzet).
                    </p>
                  ) : null}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-xl">Kepuasan Pelanggan</CardTitle>
                  <CardDescription>Hasil analisis sentimen ulasan pelanggan.</CardDescription>
                </CardHeader>
                <CardContent>
                  {overview ? (
                    <SentimentSummary
                      primary={overview.sentiment.primary}
                      synthetic={includeSynthetic ? overview.sentiment.synthetic : null}
                    />
                  ) : null}
                </CardContent>
              </Card>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-3">
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowUploadCard((prev) => !prev)}
            aria-expanded={showUploadCard}
            className="min-h-[44px]"
          >
            {showUploadCard ? 'Tutup Unggah Rekap CSV/Excel' : 'Unggah Rekap CSV/Excel'}
          </Button>
        </div>
        {showUploadCard ? (
          <AnalyticsUploadCard
            includeSynthetic={includeSynthetic}
            onImported={() => setReloadTick((tick) => tick + 1)}
          />
        ) : null}
      </div>
    </div>
  );
}
