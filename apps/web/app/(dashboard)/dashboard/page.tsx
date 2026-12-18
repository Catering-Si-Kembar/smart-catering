'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Calendar,
  ClipboardList,
  Clock,
  CookingPot,
  Loader2,
  Plus,
  Receipt,
  RefreshCw,
  Send,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  fetchAnalyticsOverview,
  generateAnalyticsInsight,
  parseInsightBullet,
  resolveAnalyticsPeriod,
  type AnalyticsInsightDto,
  type AnalyticsOverviewDto,
  type AnalyticsPeriodPreset,
} from '@/lib/api/analytics';
import { formatProblemMessageId, normalizeApiError } from '@/lib/api/client';
import { getOrderSchedule, type OrderScheduleItemDto } from '@/lib/api/orders';
import {
  ORDER_STATUS_META,
  addDaysToDateOnly,
  formatDateOnlyWib,
  formatEventTimeWib,
  formatQuantity,
  formatRupiah,
  formatTanggalIndonesia,
} from '@/lib/formatters';
import { useSession } from '@/components/shell/session-context';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBanner } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';

type DashboardPeriodKey = Extract<AnalyticsPeriodPreset, 'this-month' | 'last-3-months' | 'all'>;

const PERIOD_OPTIONS: readonly { readonly key: DashboardPeriodKey; readonly label: string }[] = [
  { key: 'this-month', label: 'Bulan Ini' },
  { key: 'last-3-months', label: '3 Bulan' },
  { key: 'all', label: 'Semua' },
];

const AI_SHORTCUT_PROMPTS = [
  'Jadwal pesanan besok apa saja?',
  'Cek pesanan terbaru ada apa saja',
  'Berapa bahan untuk 100 box Ayam Goreng Lengkuas?',
] as const;

function formatCompactRupiah(amount: number): string {
  if (!Number.isFinite(amount)) return 'Rp0';
  const abs = Math.abs(amount);
  if (abs >= 1_000_000_000) {
    return `Rp${(amount / 1_000_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} M`;
  }
  if (abs >= 1_000_000) {
    return `Rp${(amount / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;
  }
  if (abs >= 1_000) {
    return `Rp${(amount / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 0 })} rb`;
  }
  return formatRupiah(amount);
}

function formatTrendPeriodLabel(period: string): string {
  if (/^\d{4}-\d{2}$/.test(period)) {
    const [year, month] = period.split('-');
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
    return new Intl.DateTimeFormat('id-ID', {
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    }).format(date);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(period)) {
    const date = new Date(`${period}T00:00:00Z`);
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      timeZone: 'UTC',
    }).format(date);
  }
  return period;
}

export default function DashboardPage() {
  const router = useRouter();
  const { user, role, isOnline } = useSession();
  const isAdmin = role === 'ADMIN';

  const todayWib = React.useMemo(() => formatDateOnlyWib(new Date()), []);
  const todayLabel = React.useMemo(() => formatTanggalIndonesia(todayWib), [todayWib]);
  const firstName = user.name.trim().split(/\s+/)[0] || user.username;

  const [period, setPeriod] = React.useState<DashboardPeriodKey>('last-3-months');
  const [includeSynthetic, setIncludeSynthetic] = React.useState(false);
  const [chartMetric, setChartMetric] = React.useState<'revenue' | 'portions'>('revenue');
  const [reloadTick, setReloadTick] = React.useState(0);

  const hasManualSyntheticChoiceRef = React.useRef(false);
  const hasManualPeriodChoiceRef = React.useRef(false);

  // Schedule state (ADMIN + STAFF)
  const [scheduleOrders, setScheduleOrders] = React.useState<readonly OrderScheduleItemDto[]>([]);
  const [scheduleTotal, setScheduleTotal] = React.useState(0);
  const [scheduleIsFallback, setScheduleIsFallback] = React.useState(false);
  const [isLoadingSchedule, setIsLoadingSchedule] = React.useState(true);
  const [scheduleError, setScheduleError] = React.useState<string | null>(null);

  // Analytics overview state (ADMIN only)
  const [overview, setOverview] = React.useState<AnalyticsOverviewDto | null>(null);
  const [isLoadingOverview, setIsLoadingOverview] = React.useState(isAdmin);
  const [overviewError, setOverviewError] = React.useState<string | null>(null);

  // On-demand AI Business Insight state (ADMIN only)
  const [insight, setInsight] = React.useState<AnalyticsInsightDto | null>(null);
  const [isLoadingInsight, setIsLoadingInsight] = React.useState(false);
  const [insightError, setInsightError] = React.useState<string | null>(null);

  // AI quick shortcut bar
  const [quickPrompt, setQuickPrompt] = React.useState('');

  const triggerReload = React.useCallback(() => {
    setIsLoadingSchedule(true);
    setScheduleError(null);
    if (isAdmin) {
      setIsLoadingOverview(true);
      setOverviewError(null);
    }
    setReloadTick((prev) => prev + 1);
  }, [isAdmin]);

  // Load 7-day upcoming schedule (ADMIN & STAFF), with automatic fallback to active orders
  // so staging/demo dashboards never look empty when no events fall inside the next 7 days.
  React.useEffect(() => {
    let cancelled = false;
    async function loadSchedule() {
      try {
        const result = await getOrderSchedule({
          page: 1,
          limit: 20,
          includeCancelled: false,
          dateFrom: todayWib,
          dateTo: addDaysToDateOnly(todayWib, 6),
        });
        if (cancelled) return;
        const activeUpcoming = result.items.filter(
          (item) => item.status !== 'DELIVERED' && item.status !== 'CANCELLED',
        );
        if (activeUpcoming.length > 0) {
          setScheduleOrders(activeUpcoming);
          setScheduleTotal(
            activeUpcoming.length === result.items.length
              ? result.pagination.total
              : activeUpcoming.length,
          );
          setScheduleIsFallback(false);
          setScheduleError(null);
          return;
        }
        const fallback = await getOrderSchedule({
          page: 1,
          limit: 20,
          includeCancelled: false,
        });
        if (cancelled) return;
        const activeFallback = fallback.items.filter(
          (item) => item.status !== 'DELIVERED' && item.status !== 'CANCELLED',
        );
        setScheduleOrders(activeFallback);
        setScheduleTotal(
          activeFallback.length === fallback.items.length
            ? fallback.pagination.total
            : activeFallback.length,
        );
        setScheduleIsFallback(activeFallback.length > 0);
        setScheduleError(null);
      } catch (error) {
        if (cancelled) return;
        const problem = normalizeApiError(error, '/api/v1/orders/schedule');
        setScheduleError(formatProblemMessageId(problem));
      } finally {
        if (!cancelled) setIsLoadingSchedule(false);
      }
    }
    void loadSchedule();
    return () => {
      cancelled = true;
    };
  }, [reloadTick, todayWib]);

  // Load KPI & trend overview (ADMIN only) with smart auto-fallback to seeded data
  // when real non-synthetic orders are empty on initial load.
  React.useEffect(() => {
    if (!isAdmin) {
      return;
    }
    let cancelled = false;
    const range = resolveAnalyticsPeriod(period, todayWib);
    async function loadOverview() {
      try {
        const data = await fetchAnalyticsOverview({
          dateFrom: range.dateFrom,
          dateTo: range.dateTo,
          ...(includeSynthetic ? { includeSynthetic: true } : {}),
        });
        if (cancelled) return;

        if (data.kpis.totalOrders === 0) {
          if (
            !includeSynthetic &&
            !hasManualSyntheticChoiceRef.current &&
            data.dataNotice.syntheticOrdersInPeriod > 0
          ) {
            setIsLoadingOverview(true);
            setInsight(null);
            setIncludeSynthetic(true);
            return;
          }
          if (period !== 'all' && !hasManualPeriodChoiceRef.current) {
            setIsLoadingOverview(true);
            setInsight(null);
            if (!includeSynthetic && !hasManualSyntheticChoiceRef.current) {
              setIncludeSynthetic(true);
            }
            setPeriod('all');
            return;
          }
        }

        setOverview(data);
        setOverviewError(null);
      } catch (error) {
        if (cancelled) return;
        const problem = normalizeApiError(error, '/api/v1/analytics/overview');
        setOverviewError(formatProblemMessageId(problem));
      } finally {
        if (!cancelled) setIsLoadingOverview(false);
      }
    }
    void loadOverview();
    return () => {
      cancelled = true;
    };
  }, [includeSynthetic, isAdmin, period, reloadTick, todayWib]);

  const handleGenerateInsight = async () => {
    if (!isAdmin || isLoadingInsight || !isOnline) return;
    setIsLoadingInsight(true);
    setInsightError(null);
    const range = resolveAnalyticsPeriod(period, todayWib);
    try {
      const result = await generateAnalyticsInsight({
        dateFrom: range.dateFrom,
        dateTo: range.dateTo,
        ...(includeSynthetic ? { includeSynthetic: true } : {}),
      });
      setInsight(result.insight);
    } catch (error) {
      const problem = normalizeApiError(error, '/api/v1/analytics/insights');
      setInsightError(formatProblemMessageId(problem));
    } finally {
      setIsLoadingInsight(false);
    }
  };

  const openChatWithPrompt = (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed) {
      router.push('/chat');
      return;
    }
    router.push(`/chat?q=${encodeURIComponent(trimmed)}`);
  };

  const handleQuickPromptSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    openChatWithPrompt(quickPrompt);
  };

  const totalSchedulePortions = React.useMemo(
    () => scheduleOrders.reduce((acc, item) => acc + item.totalPortions, 0),
    [scheduleOrders],
  );
  const activeKitchenCount = React.useMemo(
    () =>
      scheduleOrders.filter(
        (item) =>
          item.status === 'CONFIRMED' ||
          item.status === 'IN_PREPARATION' ||
          item.status === 'READY',
      ).length,
    [scheduleOrders],
  );
  const pendingDpCount = React.useMemo(
    () => scheduleOrders.filter((item) => item.status === 'DRAFT').length,
    [scheduleOrders],
  );

  const trendBars = React.useMemo(() => {
    if (!overview || overview.trend.length === 0) return [];
    const recent = overview.trend.slice(-6);
    const maxVal = Math.max(
      1,
      ...recent.map((point) => (chartMetric === 'revenue' ? point.revenue : point.portions)),
    );
    return recent.map((point) => {
      const value = chartMetric === 'revenue' ? point.revenue : point.portions;
      const pct = Math.max(value > 0 ? 8 : 2, Math.round((value / maxVal) * 100));
      return {
        ...point,
        label: formatTrendPeriodLabel(point.period),
        value,
        pct,
      };
    });
  }, [chartMetric, overview]);

  const topMenus = React.useMemo(
    () => (overview ? overview.kpis.topMenus.byPortionVolume.slice(0, 4) : []),
    [overview],
  );
  const maxMenuPortions = React.useMemo(
    () => Math.max(1, ...topMenus.map((m) => m.portions)),
    [topMenus],
  );

  const previewSchedule = React.useMemo(() => scheduleOrders.slice(0, 5), [scheduleOrders]);
  const isRefreshing = isLoadingSchedule || (isAdmin && isLoadingOverview);

  return (
    <div className="space-y-6">
      {/* Top Header & Actions */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-0.5">
          <h1 className="text-xl font-bold tracking-tight text-[#1c1917] sm:text-2xl">
            Ringkasan Operasional
          </h1>
          <p className="text-xs text-[#57534e] sm:text-sm">
            Halo, {firstName}. {todayLabel} · Pantau omset, jadwal dapur, dan akses cepat Asisten
            AI.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {isAdmin ? (
            <div
              role="group"
              aria-label="Pilih periode ringkasan omset"
              className="inline-flex rounded-xl border border-[#1c1917]/[0.09] bg-[#f3f1ed] p-1"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    if (period === opt.key) return;
                    hasManualPeriodChoiceRef.current = true;
                    setIsLoadingOverview(true);
                    setOverviewError(null);
                    setInsight(null);
                    setPeriod(opt.key);
                  }}
                  className={cn(
                    'min-h-[44px] rounded-lg px-3 text-xs font-semibold transition-colors duration-150 sm:min-h-[32px]',
                    period === opt.key
                      ? 'bg-white text-[#1c1917] shadow-[0_1px_2px_rgba(28,25,23,0.08)]'
                      : 'text-[#57534e] hover:text-[#1c1917]',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : null}

          {isAdmin &&
          (includeSynthetic || (overview?.dataNotice.syntheticOrdersInPeriod ?? 0) > 0) ? (
            <button
              type="button"
              onClick={() => {
                hasManualSyntheticChoiceRef.current = true;
                setIsLoadingOverview(true);
                setInsight(null);
                setIncludeSynthetic((prev) => !prev);
              }}
              aria-pressed={includeSynthetic}
              className={cn(
                'inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors duration-150 sm:min-h-[38px]',
                includeSynthetic
                  ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                  : 'border-[#dfdcd5] bg-white text-[#57534e] hover:border-[#991b1b]/35 hover:text-[#1c1917]',
              )}
            >
              <span
                className={cn(
                  'h-2 w-2 rounded-full',
                  includeSynthetic ? 'bg-amber-500' : 'bg-[#a8a29e]',
                )}
                aria-hidden="true"
              />
              <span>{includeSynthetic ? 'Data Simulasi: Aktif' : 'Sertakan Simulasi'}</span>
            </button>
          ) : null}

          <Link
            href="/pesanan?create=1"
            className={cn(
              buttonVariants({ variant: 'default' }),
              'min-h-[44px] gap-1.5 whitespace-nowrap px-4 text-xs font-semibold sm:text-sm',
            )}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Catat Pesanan</span>
          </Link>

          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-[44px] w-[44px] shrink-0"
            aria-label="Muat ulang ringkasan dashboard"
            onClick={triggerReload}
            disabled={isRefreshing}
          >
            <RefreshCw
              className={cn('h-4 w-4', isRefreshing && 'animate-spin')}
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>

      {/* Shortcut Asisten AI Bar */}
      <Card className="bg-white">
        <CardContent className="p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full border border-[#dfdcd5] bg-[#faf9f7] shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
                <Image
                  src="/ai-mascot-avatar.png"
                  alt="Maskot Asisten AI Catering Si Kembar"
                  width={44}
                  height={44}
                  className="h-full w-full object-cover"
                  priority
                />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#1c1917]">Shortcut Asisten AI</p>
                <p className="text-xs text-[#57534e]">
                  Tanya jadwal, takaran resep, SOP DP, atau status pesanan tanpa pindah menu dulu.
                </p>
              </div>
            </div>

            <form
              onSubmit={handleQuickPromptSubmit}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-[#d6d3cd] bg-[#faf9f7] p-1 pl-3 focus-within:border-[#991b1b] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#991b1b]/15"
            >
              <label htmlFor="dashboard-ai-shortcut" className="sr-only">
                Tanya cepat ke Asisten AI
              </label>
              <input
                id="dashboard-ai-shortcut"
                data-inner-input="true"
                type="text"
                value={quickPrompt}
                onChange={(event) => setQuickPrompt(event.target.value)}
                placeholder="Tanya Asisten AI..."
                className="min-h-[44px] min-w-0 flex-1 bg-transparent text-base text-[#1c1917] placeholder:text-[#57534e]/80 focus:outline-none sm:min-h-[38px] sm:text-sm"
              />
              <Button
                type="submit"
                variant="outline"
                size="sm"
                className="min-h-[44px] shrink-0 gap-1.5 rounded-lg border-[#991b1b]/25 bg-white px-3 text-xs font-semibold text-[#991b1b] hover:bg-[#fef2f2] sm:min-h-[36px]"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tanya AI</span>
              </Button>
            </form>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {AI_SHORTCUT_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => openChatWithPrompt(prompt)}
                className="inline-flex min-h-[44px] items-center rounded-lg border border-[#dfdcd5]/80 bg-transparent px-2.5 py-1 text-xs font-medium text-[#57534e] transition-colors duration-150 hover:border-[#991b1b]/40 hover:bg-[#991b1b]/[0.04] hover:text-[#991b1b] sm:min-h-[30px]"
              >
                {prompt}
              </button>
            ))}
            <Link
              href="/chat"
              className="ml-auto inline-flex min-h-[44px] items-center gap-1 px-2 text-xs font-semibold text-[#991b1b] hover:underline sm:min-h-[30px]"
            >
              <span>Buka chat penuh</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* Error Notices */}
      {overviewError ? (
        <StatusBanner
          tone="error"
          title="Gagal memuat ringkasan omset"
          detail={overviewError}
          actionLabel="Coba Lagi"
          onAction={triggerReload}
        />
      ) : null}

      {scheduleError ? (
        <StatusBanner
          tone="error"
          title="Gagal memuat jadwal produksi"
          detail={scheduleError}
          actionLabel="Coba Lagi"
          onAction={triggerReload}
        />
      ) : null}

      {/* KPI Summary Cards (Real Data Only) */}
      {isAdmin ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#57534e]">
                <span>Omset Pesanan</span>
                <Wallet className="h-4 w-4 text-[#991b1b]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-[#1c1917]">
                {isLoadingOverview && !overview
                  ? 'Memuat...'
                  : overview
                    ? formatRupiah(overview.kpis.revenue.orderBased)
                    : '-'}
              </p>
              <p className="mt-1 text-xs text-[#57534e]">
                {overview
                  ? `Kas masuk ${formatCompactRupiah(overview.kpis.revenue.cashCollected)} (${Math.round(overview.kpis.payment.collectionRate)}%)`
                  : 'Berdasarkan pesanan tervalidasi'}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#57534e]">
                <span>Sisa Tagihan (Piutang)</span>
                <Receipt className="h-4 w-4 text-[#78350f]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-[#1c1917]">
                {isLoadingOverview && !overview
                  ? 'Memuat...'
                  : overview
                    ? formatRupiah(overview.kpis.payment.outstandingReceivables)
                    : '-'}
              </p>
              <p className="mt-1 text-xs text-[#57534e]">
                {overview
                  ? `${overview.kpis.payment.partiallyPaidOrders + overview.kpis.payment.unpaidOrders} pesanan belum lunas`
                  : 'Total belum dibayar'}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#57534e]">
                <span>Total Pesanan &amp; Porsi</span>
                <ClipboardList className="h-4 w-4 text-[#1c1917]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-[#1c1917]">
                {isLoadingOverview && !overview
                  ? 'Memuat...'
                  : overview
                    ? `${overview.kpis.totalOrders.toLocaleString('id-ID')} pesanan`
                    : '-'}
              </p>
              <p className="mt-1 text-xs text-[#57534e]">
                {overview
                  ? `${overview.kpis.totalPortions.toLocaleString('id-ID')} porsi · ${overview.kpis.completedOrders} selesai`
                  : 'Akumulasi periode aktif'}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#57534e]">
                <span>
                  {scheduleIsFallback ? 'Jadwal Produksi Aktif' : 'Jadwal 7 Hari Ke Depan'}
                </span>
                <Calendar className="h-4 w-4 text-[#991b1b]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-[#1c1917]">
                {isLoadingSchedule ? 'Memuat...' : `${scheduleTotal} agenda`}
              </p>
              <p className="mt-1 text-xs text-[#57534e]">
                {isLoadingSchedule
                  ? 'Mengambil jadwal dapur'
                  : `${activeKitchenCount} aktif dapur · ${pendingDpCount} tunggu DP`}
              </p>
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[#57534e]">
                <span>
                  {scheduleIsFallback ? 'Jadwal Produksi Aktif' : 'Jadwal 7 Hari Ke Depan'}
                </span>
                <Calendar className="h-4 w-4 text-[#991b1b]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-[#1c1917]">
                {isLoadingSchedule ? 'Memuat...' : `${scheduleTotal} pesanan`}
              </p>
              <p className="mt-1 text-xs text-[#57534e]">
                {scheduleIsFallback ? 'Pesanan aktif tercatat' : 'Agenda aktif pekan ini'}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[#57534e]">
                <span>Total Porsi Produksi</span>
                <CookingPot className="h-4 w-4 text-[#78350f]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-[#1c1917]">
                {isLoadingSchedule ? 'Memuat...' : `${formatQuantity(totalSchedulePortions)} porsi`}
              </p>
              <p className="mt-1 text-xs text-[#57534e]">Estimasi kebutuhan masak 7 hari</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[#57534e]">
                <span>Siap / Sedang Dimasak</span>
                <ClipboardList className="h-4 w-4 text-[#1c1917]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-[#1c1917]">
                {isLoadingSchedule ? 'Memuat...' : `${activeKitchenCount} pesanan`}
              </p>
              <p className="mt-1 text-xs text-[#57534e]">Sudah terkonfirmasi dapur</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[#57534e]">
                <span>Menunggu DP</span>
                <Clock className="h-4 w-4 text-[#78350f]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-[#1c1917]">
                {isLoadingSchedule ? 'Memuat...' : `${pendingDpCount} pesanan`}
              </p>
              <p className="mt-1 text-xs text-[#57534e]">Belum masuk antrean final</p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Middle Row (ADMIN): Revenue/Portion Trend Chart + AI Business Insight */}
      {isAdmin ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Trend Chart (7 cols) */}
          <Card className="lg:col-span-7">
            <CardHeader className="flex flex-col gap-2 pb-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base font-bold text-[#1c1917]">
                  {chartMetric === 'revenue'
                    ? 'Bagaimana tren omset per periode?'
                    : 'Bagaimana tren jumlah porsi per periode?'}
                </CardTitle>
                <CardDescription className="text-xs text-[#57534e]">
                  Data pesanan tervalidasi pada periode terpilih (maks. 6 periode terakhir).
                </CardDescription>
              </div>
              <div
                role="group"
                aria-label="Pilih metrik grafik"
                className="inline-flex shrink-0 rounded-lg border border-[#1c1917]/[0.09] bg-[#f3f1ed] p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setChartMetric('revenue')}
                  className={cn(
                    'min-h-[44px] rounded-md px-2.5 text-xs font-semibold transition-colors sm:min-h-[28px]',
                    chartMetric === 'revenue'
                      ? 'bg-white text-[#1c1917] shadow-[0_1px_1px_rgba(28,25,23,0.08)]'
                      : 'text-[#57534e] hover:text-[#1c1917]',
                  )}
                >
                  Omset
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('portions')}
                  className={cn(
                    'min-h-[44px] rounded-md px-2.5 text-xs font-semibold transition-colors sm:min-h-[28px]',
                    chartMetric === 'portions'
                      ? 'bg-white text-[#1c1917] shadow-[0_1px_1px_rgba(28,25,23,0.08)]'
                      : 'text-[#57534e] hover:text-[#1c1917]',
                  )}
                >
                  Porsi
                </button>
              </div>
            </CardHeader>
            <CardContent>
              {isLoadingOverview && !overview ? (
                <div className="flex h-52 items-center justify-center gap-2 text-xs text-[#57534e]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#991b1b]" aria-hidden="true" />
                  <span>Memuat grafik tren omset...</span>
                </div>
              ) : trendBars.length === 0 ? (
                <div className="flex h-52 flex-col items-center justify-center rounded-xl border border-dashed border-[#dfdcd5] bg-[#faf9f7] px-4 text-center">
                  <BarChart3 className="h-6 w-6 text-[#57534e]" aria-hidden="true" />
                  <p className="mt-2 text-sm font-semibold text-[#1c1917]">
                    Belum ada transaksi pada periode ini
                  </p>
                  <p className="mt-0.5 text-xs text-[#57534e]">
                    {overview &&
                    overview.dataNotice.syntheticOrdersInPeriod > 0 &&
                    !includeSynthetic
                      ? `Terdapat ${overview.dataNotice.syntheticOrdersInPeriod.toLocaleString('id-ID')} pesanan simulasi pada periode ini.`
                      : 'Pilih rentang "Semua" atau catat pesanan baru untuk melihat grafik.'}
                  </p>
                  {overview &&
                  overview.dataNotice.syntheticOrdersInPeriod > 0 &&
                  !includeSynthetic ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-3 min-h-[44px] text-xs sm:min-h-[32px]"
                      onClick={() => {
                        hasManualSyntheticChoiceRef.current = true;
                        setIsLoadingOverview(true);
                        setInsight(null);
                        setIncludeSynthetic(true);
                      }}
                    >
                      Tampilkan data simulasi
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="flex h-52 items-end gap-2.5 pt-6 sm:gap-4">
                  {trendBars.map((bar) => (
                    <div
                      key={bar.period}
                      className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
                    >
                      <span className="truncate text-[11px] font-semibold tabular-nums text-[#1c1917]">
                        {chartMetric === 'revenue'
                          ? formatCompactRupiah(bar.value)
                          : `${bar.value.toLocaleString('id-ID')}`}
                      </span>
                      <div className="flex h-36 w-full max-w-[54px] items-end rounded-lg bg-[#f3f1ed] p-1">
                        <div
                          className="w-full rounded-md bg-[#991b1b] transition-[height] duration-200"
                          style={{ height: `${bar.pct}%` }}
                          title={`${bar.label}: ${formatRupiah(bar.revenue)} (${bar.portions} porsi, ${bar.orders} pesanan)`}
                        />
                      </div>
                      <span className="truncate text-[11px] font-medium text-[#57534e]">
                        {bar.label}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* AI Business Insight Card (5 cols) */}
          <Card className="flex flex-col lg:col-span-5">
            <CardHeader className="flex flex-row items-start justify-between gap-2 pb-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-[#dfdcd5] bg-[#faf9f7] shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
                  <Image
                    src="/ai-mascot-avatar.png"
                    alt="Maskot Asisten AI Catering Si Kembar"
                    width={40}
                    height={40}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <CardTitle className="text-base font-bold text-[#1c1917]">
                    Analisis Insight AI
                  </CardTitle>
                  <CardDescription className="text-xs text-[#57534e]">
                    Ringkasan eksekutif &amp; saran dapur dari data periode ini.
                  </CardDescription>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isLoadingInsight || !isOnline}
                onClick={() => void handleGenerateInsight()}
                className="min-h-[44px] shrink-0 gap-1.5 text-xs sm:min-h-[32px]"
              >
                {isLoadingInsight ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <TrendingUp className="h-3.5 w-3.5 text-[#991b1b]" aria-hidden="true" />
                )}
                <span>{insight ? 'Perbarui' : 'Buat Insight'}</span>
              </Button>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col justify-between gap-3">
              {insightError ? (
                <StatusBanner
                  tone="error"
                  title="Insight AI belum berhasil dimuat"
                  detail={insightError}
                />
              ) : isLoadingInsight ? (
                <div className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-[#dfdcd5] bg-[#faf9f7] p-4 text-xs font-medium text-[#57534e]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#991b1b]" aria-hidden="true" />
                  <span>Menyusun ringkasan dari angka omset &amp; pesanan...</span>
                </div>
              ) : insight ? (
                <div className="space-y-3 text-xs leading-relaxed text-[#1c1917]">
                  <p className="text-[13px] leading-relaxed text-[#1c1917]">
                    {insight.executive_summary}
                  </p>
                  {insight.key_highlights.length > 0 ? (
                    <ul className="space-y-1.5 border-t border-[#dfdcd5]/80 pt-2.5">
                      {insight.key_highlights.slice(0, 2).map((raw, idx) => {
                        const parsed = parseInsightBullet(raw);
                        return (
                          <li key={idx} className="flex gap-2 text-[#57534e]">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#991b1b]" />
                            <span>
                              {parsed.label ? (
                                <strong className="text-[#1c1917]">{parsed.label}: </strong>
                              ) : null}
                              {parsed.body}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#dfdcd5] bg-[#faf9f7] p-4 text-center">
                  <p className="text-sm font-semibold text-[#1c1917]">
                    Siap menganalisis periode ini
                  </p>
                  <p className="mt-1 text-xs text-[#57534e]">
                    Klik tombol <strong>Buat Insight</strong> untuk merangkum performa omset,
                    pelunasan, dan rekomendasi operasional.
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between border-t border-[#dfdcd5]/70 pt-2.5 text-xs">
                <span className="text-[#57534e]">
                  {insight ? `Model: ${insight.model_used}` : 'Laporan PDF tersedia di Analitik'}
                </span>
                <Link
                  href="/analitik"
                  className="inline-flex min-h-[44px] items-center gap-1 font-semibold text-[#991b1b] hover:underline sm:min-h-[32px]"
                >
                  <span>Analitik lengkap</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Bottom Row: Upcoming Schedule Preview + Top Menus (ADMIN) or Quick Kitchen Links (STAFF) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Upcoming Schedule Preview (max 5 rows) */}
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
            <div>
              <CardTitle className="text-base font-bold text-[#1c1917]">
                Jadwal Produksi Terdekat
              </CardTitle>
              <CardDescription className="text-xs text-[#57534e]">
                {scheduleIsFallback
                  ? 'Menampilkan hingga 5 pesanan aktif terdekat (belum ada acara dalam 7 hari ke depan).'
                  : 'Menampilkan hingga 5 agenda teratas dalam 7 hari ke depan.'}
              </CardDescription>
            </div>
            <Link
              href={scheduleIsFallback ? '/jadwal?range=all' : '/jadwal'}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-xs font-semibold text-[#991b1b] hover:underline sm:min-h-[32px]"
            >
              <span>Lihat semua</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {isLoadingSchedule ? (
              <div className="flex items-center justify-center gap-2 px-6 py-10 text-xs text-[#57534e]">
                <Loader2 className="h-4 w-4 animate-spin text-[#991b1b]" aria-hidden="true" />
                <span>Memuat jadwal produksi...</span>
              </div>
            ) : previewSchedule.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <p className="text-sm font-semibold text-[#1c1917]">
                  Belum ada jadwal produksi dalam 7 hari ke depan
                </p>
                <p className="mt-1 text-xs text-[#57534e]">
                  Catat pesanan baru untuk menjadwalkan persiapan dapur.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#dfdcd5]/75">
                {previewSchedule.map((order) => {
                  const statusMeta = ORDER_STATUS_META[order.status];
                  const menuLabel =
                    order.items.length === 1 && order.items[0]
                      ? order.items[0].menuName
                      : `${order.items.length} Paket Menu`;
                  return (
                    <Link
                      key={order.id}
                      href={`/pesanan?orderId=${encodeURIComponent(order.id)}`}
                      className="flex flex-col gap-1.5 px-5 py-3 transition-colors duration-150 hover:bg-[#faf9f7] sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-[#1c1917]">
                            {order.customerName}
                          </span>
                          <span className="text-xs text-[#57534e]">
                            {menuLabel} · {formatQuantity(order.totalPortions)} porsi
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[#57534e]">
                          {formatTanggalIndonesia(order.eventDate)} ·{' '}
                          {formatEventTimeWib(order.eventTime)}
                        </p>
                      </div>
                      <Badge
                        variant="outline"
                        className={cn('w-fit shrink-0 gap-1.5 text-[11px]', statusMeta.textClass)}
                      >
                        <span
                          className={cn('h-1.5 w-1.5 rounded-full', statusMeta.dotClass)}
                          aria-hidden="true"
                        />
                        {statusMeta.label}
                      </Badge>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right Column: Top Menus (ADMIN) or Quick Kitchen Shortcuts (STAFF) */}
        <Card className="lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
            <div>
              <CardTitle className="text-base font-bold text-[#1c1917]">
                {isAdmin ? 'Menu Terlaris' : 'Aksi Cepat Dapur'}
              </CardTitle>
              <CardDescription className="text-xs text-[#57534e]">
                {isAdmin
                  ? 'Berdasarkan total porsi pada periode terpilih.'
                  : 'Pintasan menu operasional harian untuk staf.'}
              </CardDescription>
            </div>
            <Link
              href="/menu"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-xs font-semibold text-[#991b1b] hover:underline sm:min-h-[32px]"
            >
              <span>Kelola menu</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent>
            {isAdmin ? (
              isLoadingOverview && !overview ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#57534e]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#991b1b]" aria-hidden="true" />
                  <span>Memuat menu terlaris...</span>
                </div>
              ) : topMenus.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#dfdcd5] bg-[#faf9f7] p-5 text-center text-xs text-[#57534e]">
                  Belum ada data penjualan menu pada periode ini.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {topMenus.map((menu) => {
                    const widthPct = Math.max(
                      8,
                      Math.round((menu.portions / maxMenuPortions) * 100),
                    );
                    return (
                      <div key={menu.menuId} className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="truncate font-semibold text-[#1c1917]">
                            {menu.menuName}
                          </span>
                          <span className="shrink-0 font-medium tabular-nums text-[#57534e]">
                            {menu.portions.toLocaleString('id-ID')} porsi ·{' '}
                            {formatCompactRupiah(menu.revenue)}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#f3f1ed]">
                          <div
                            className="h-full rounded-full bg-[#f59e0b]"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
                <Link
                  href="/menu"
                  className="flex min-h-[48px] items-center justify-between rounded-xl border border-[#dfdcd5] bg-[#faf9f7] px-3.5 py-2.5 text-sm font-semibold text-[#1c1917] transition-colors hover:border-[#991b1b]/35 hover:bg-white"
                >
                  <span className="flex items-center gap-2.5">
                    <CookingPot className="h-4 w-4 text-[#991b1b]" aria-hidden="true" />
                    <span>Hitung Bahan Dapur</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-[#57534e]" aria-hidden="true" />
                </Link>
                <Link
                  href="/jadwal"
                  className="flex min-h-[48px] items-center justify-between rounded-xl border border-[#dfdcd5] bg-[#faf9f7] px-3.5 py-2.5 text-sm font-semibold text-[#1c1917] transition-colors hover:border-[#991b1b]/35 hover:bg-white"
                >
                  <span className="flex items-center gap-2.5">
                    <Calendar className="h-4 w-4 text-[#991b1b]" aria-hidden="true" />
                    <span>Jadwal Produksi Lengkap</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-[#57534e]" aria-hidden="true" />
                </Link>
                <Link
                  href="/notifikasi"
                  className="flex min-h-[48px] items-center justify-between rounded-xl border border-[#dfdcd5] bg-[#faf9f7] px-3.5 py-2.5 text-sm font-semibold text-[#1c1917] transition-colors hover:border-[#991b1b]/35 hover:bg-white"
                >
                  <span className="flex items-center gap-2.5">
                    <Bell className="h-4 w-4 text-[#991b1b]" aria-hidden="true" />
                    <span>Pengingat H-1 Acara</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-[#57534e]" aria-hidden="true" />
                </Link>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
