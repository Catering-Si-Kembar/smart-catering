'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Clock,
  MapPin,
  Plus,
  Receipt,
  RefreshCw,
  UtensilsCrossed,
} from 'lucide-react';
import { formatProblemMessageId, normalizeApiError } from '@/lib/api/client';
import { getOrderSchedule, type OrderScheduleItemDto } from '@/lib/api/orders';
import {
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
  addDaysToDateOnly,
  formatDateOnlyWib,
  formatEventTimeWib,
  formatQuantity,
  formatRupiah,
  formatTanggalIndonesia,
  type OrderStatus,
} from '@/lib/formatters';
import { useSession } from '@/components/shell/session-context';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { StatusBanner } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';

type ScheduleRange = 'today' | 'week' | 'all';

const RANGE_OPTIONS: readonly { readonly key: ScheduleRange; readonly label: string }[] = [
  { key: 'today', label: 'Hari Ini' },
  { key: 'week', label: '7 Hari Ke Depan' },
  { key: 'all', label: 'Semua Aktif' },
];

const STATUS_FILTER_OPTIONS: readonly {
  readonly key: 'ALL' | OrderStatus;
  readonly label: string;
}[] = [
  { key: 'ALL', label: 'Semua Status' },
  { key: 'DRAFT', label: 'Menunggu DP' },
  { key: 'CONFIRMED', label: 'Dikonfirmasi' },
  { key: 'IN_PREPARATION', label: 'Sedang Masak' },
  { key: 'READY', label: 'Siap Antar' },
];

function parseInitialRange(raw: string | null): ScheduleRange {
  if (raw === 'today' || raw === 'week' || raw === 'all') {
    return raw;
  }
  return 'week';
}

function SchedulePageContent() {
  const { role } = useSession();
  const searchParams = useSearchParams();
  const rangeParam = searchParams.get('range');
  const [range, setRange] = React.useState<ScheduleRange>(() => parseInitialRange(rangeParam));
  const [statusFilter, setStatusFilter] = React.useState<'ALL' | OrderStatus>('ALL');
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [totalOrders, setTotalOrders] = React.useState(0);
  const [orders, setOrders] = React.useState<readonly OrderScheduleItemDto[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);

  const todayWib = React.useMemo(() => formatDateOnlyWib(new Date()), []);
  const todayLabel = React.useMemo(() => formatTanggalIndonesia(todayWib), [todayWib]);

  const triggerReload = React.useCallback(() => {
    setIsLoading(true);
    setErrorMessage(null);
    setReloadTick((prev) => prev + 1);
  }, []);

  React.useEffect(() => {
    let cancelled = false;

    async function loadSchedule() {
      try {
        const params: Parameters<typeof getOrderSchedule>[0] = {
          page,
          limit: 20,
          includeCancelled: false,
          ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
          ...(range === 'today'
            ? { dateFrom: todayWib, dateTo: todayWib }
            : range === 'week'
              ? { dateFrom: todayWib, dateTo: addDaysToDateOnly(todayWib, 6) }
              : {}),
        };

        const result = await getOrderSchedule(params);
        if (cancelled) {
          return;
        }
        const visibleItems =
          statusFilter === 'ALL'
            ? result.items.filter(
                (item) => item.status !== 'DELIVERED' && item.status !== 'CANCELLED',
              )
            : result.items;
        setOrders(visibleItems);
        setTotalPages(Math.max(1, result.pagination.totalPages));
        setTotalOrders(
          visibleItems.length === result.items.length
            ? result.pagination.total
            : visibleItems.length,
        );
        setErrorMessage(null);
      } catch (error) {
        if (cancelled) {
          return;
        }
        const problem = normalizeApiError(error, '/api/v1/orders/schedule');
        setErrorMessage(formatProblemMessageId(problem));
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadSchedule();

    return () => {
      cancelled = true;
    };
  }, [page, range, reloadTick, statusFilter, todayWib]);

  const totalPortions = React.useMemo(
    () => orders.reduce((acc, order) => acc + order.totalPortions, 0),
    [orders],
  );

  const distinctMenusCount = React.useMemo(() => {
    const ids = new Set<string>();
    for (const order of orders) {
      for (const item of order.items) {
        if (item.menuId !== null) ids.add(item.menuId);
      }
    }
    return ids.size;
  }, [orders]);

  const confirmedCount = React.useMemo(
    () => orders.filter((order) => order.status === 'CONFIRMED').length,
    [orders],
  );

  const inPrepCount = React.useMemo(
    () => orders.filter((order) => order.status === 'IN_PREPARATION').length,
    [orders],
  );

  const readyCount = React.useMemo(
    () => orders.filter((order) => order.status === 'READY').length,
    [orders],
  );

  const activeKitchenCount = confirmedCount + inPrepCount + readyCount;

  const pendingDpCount = React.useMemo(
    () => orders.filter((order) => order.status === 'DRAFT').length,
    [orders],
  );

  const headingTitle =
    range === 'today'
      ? 'Jadwal Produksi Hari Ini'
      : range === 'week'
        ? 'Jadwal Produksi 7 Hari Ke Depan'
        : 'Semua Jadwal Produksi Aktif';

  return (
    <div className="space-y-6">
      {/* Top Welcome & Quick Actions */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-0.5">
          <h1 className="text-xl font-bold tracking-tight text-[#21201c] sm:text-2xl">
            {headingTitle}
          </h1>
          <p className="text-xs text-[#63635e] sm:text-sm">
            {todayLabel} · Pantauan jadwal dapur utama dan aksi cepat operasional Catering Si
            Kembar.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          <Link
            href="/pesanan?create=1"
            className={cn(
              buttonVariants({ variant: 'default' }),
              'min-h-[44px] gap-1.5 whitespace-nowrap px-4 text-xs font-bold shadow-xs sm:text-sm',
            )}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Catat Pesanan Baru</span>
          </Link>
          <Link
            href="/menu"
            className={cn(
              buttonVariants({ variant: 'secondary' }),
              'min-h-[44px] gap-1.5 whitespace-nowrap border border-[#dad9d6] px-4 text-xs font-bold text-[#21201c] shadow-xs sm:text-sm',
            )}
          >
            <UtensilsCrossed className="h-4 w-4 text-[#9e1b32]" aria-hidden="true" />
            <span>Hitung Bahan Dapur</span>
          </Link>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-[44px] w-[44px] shrink-0"
            aria-label="Muat ulang jadwal produksi"
            onClick={triggerReload}
            disabled={isLoading}
          >
            <RefreshCw className={cn('h-4 w-4', isLoading && 'animate-spin')} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Filter Bar: Range & Status */}
      <Card className="border-[#dad9d6] bg-white shadow-2xs">
        <CardContent className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="Pilih rentang jadwal produksi"
          >
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => {
                  if (range === option.key) return;
                  setIsLoading(true);
                  setErrorMessage(null);
                  setPage(1);
                  setRange(option.key);
                }}
                className={cn(
                  'min-h-[44px] rounded-lg border px-3.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fbcc04] sm:text-sm',
                  range === option.key
                    ? 'border-[#fbcc04] bg-[#fbcc04] text-[#21201c] shadow-2xs'
                    : 'border-[#dad9d6] bg-white text-[#4b4943] hover:bg-[#f1f0ef]',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="schedule-status-filter" className="sr-only">
              Filter status jadwal
            </label>
            <select
              id="schedule-status-filter"
              value={statusFilter}
              onChange={(event) => {
                setIsLoading(true);
                setErrorMessage(null);
                setPage(1);
                setStatusFilter(event.target.value as 'ALL' | OrderStatus);
              }}
              className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-xs font-semibold text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04] sm:w-auto sm:text-sm"
            >
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Error State */}
      {errorMessage ? (
        <StatusBanner
          tone="error"
          title="Gagal memuat jadwal produksi dapur"
          detail={errorMessage}
          actionLabel="Muat Ulang Data"
          onAction={triggerReload}
        />
      ) : null}

      {/* Loading Skeleton */}
      {isLoading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Memuat jadwal produksi">
          <div className="grid gap-3 sm:grid-cols-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-28 animate-pulse rounded-xl border border-[#dad9d6] bg-[#f1f0ef] p-4"
              />
            ))}
          </div>
          <div className="space-y-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-36 animate-pulse rounded-xl border border-[#dad9d6] bg-[#f1f0ef] p-4"
              />
            ))}
          </div>
        </div>
      ) : !errorMessage && orders.length === 0 ? (
        /* Empty State */
        <Card className="border-[#dad9d6] bg-white py-12 text-center shadow-2xs">
          <CardContent className="space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#f1f0ef] text-[#63635e]">
              <Calendar className="h-7 w-7" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-[#21201c] sm:text-xl">
                Belum Ada Jadwal Produksi pada Rentang Ini
              </h2>
              <p className="mx-auto max-w-md text-sm text-[#63635e]">
                Tidak ada pesanan aktif yang terjadwal untuk filter saat ini. Anda dapat melihat
                semua jadwal aktif atau mencatat pesanan baru.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {range !== 'all' || statusFilter !== 'ALL' ? (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px]"
                  onClick={() => {
                    setIsLoading(true);
                    setErrorMessage(null);
                    setRange('all');
                    setStatusFilter('ALL');
                    setPage(1);
                  }}
                >
                  Lihat Semua Jadwal Aktif
                </Button>
              ) : null}
              <Link
                href="/pesanan?create=1"
                className={cn(buttonVariants({ variant: 'default' }), 'min-h-[44px]')}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Catat Pesanan Baru</span>
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : !errorMessage ? (
        <>
          {/* Operational Metric Cards */}
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="border-[#dad9d6] bg-white shadow-xs">
              <CardContent className="p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#63635e]">
                    Total Porsi Terjadwal
                  </span>
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#fbcc04]/25 text-[#21201c]">
                    <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
                  </div>
                </div>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold tabular-nums tracking-tight text-[#21201c]">
                    {totalPortions.toLocaleString('id-ID')}
                  </span>
                  <span className="text-xs font-semibold text-[#63635e]">Porsi</span>
                </div>
                <p className="mt-1.5 text-xs text-[#63635e]">
                  {distinctMenusCount} menu paket dalam {totalOrders} pesanan jadwal
                </p>
              </CardContent>
            </Card>

            <Card className="border-[#dad9d6] bg-white shadow-xs">
              <CardContent className="p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#63635e]">
                    Pesanan Aktif Dapur
                  </span>
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ecfdf5] text-[#166534]">
                    <Clock className="h-4 w-4" aria-hidden="true" />
                  </div>
                </div>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold tabular-nums tracking-tight text-[#166534]">
                    {activeKitchenCount}
                  </span>
                  <span className="text-xs font-semibold text-[#63635e]">Pesanan</span>
                </div>
                <p className="mt-1.5 text-xs text-[#63635e]">
                  {confirmedCount} dikonfirmasi · {inPrepCount} dimasak · {readyCount} siap antar
                </p>
              </CardContent>
            </Card>

            <Card className="border-[#dad9d6] bg-white shadow-xs">
              <CardContent className="p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#63635e]">
                    Perlu Konfirmasi DP
                  </span>
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#fef7d6] text-[#7a5600]">
                    <Calendar className="h-4 w-4" aria-hidden="true" />
                  </div>
                </div>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold tabular-nums tracking-tight text-[#7a5600]">
                    {pendingDpCount}
                  </span>
                  <span className="text-xs font-semibold text-[#63635e]">Pesanan</span>
                </div>
                <p className="mt-1.5 text-xs text-[#63635e]">
                  {pendingDpCount > 0
                    ? `${pendingDpCount} pesanan menunggu pembayaran DP minimal 60%`
                    : 'Semua pesanan pada rentang ini sudah dikonfirmasi'}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Cooking Queue Section */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#21201c] sm:text-lg">
                  Antrean Produksi Dapur
                </h2>
                <p className="text-xs text-[#63635e]">
                  Diurutkan berdasarkan jadwal kirim terdekat ({totalOrders} pesanan)
                </p>
              </div>
              <Link
                href="/pesanan"
                className="inline-flex min-h-[44px] items-center gap-1 px-2 text-xs font-bold text-[#9e1b32] hover:underline sm:text-sm"
              >
                <span>Semua Pesanan</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="grid gap-3">
              {orders.map((order) => {
                const statusInfo = ORDER_STATUS_META[order.status];
                const paymentMeta = order.invoice
                  ? PAYMENT_STATUS_META[order.invoice.paymentStatus]
                  : null;
                const firstItem = order.items[0];
                const calculatorItem = order.items.find(
                  (item): item is (typeof order.items)[number] & { menuId: string } =>
                    item.menuId !== null,
                );
                const topIngredients = order.ingredients.slice(0, 4);

                return (
                  <Card
                    key={order.id}
                    className="border-[#dad9d6] bg-white shadow-xs transition hover:border-[#cfceca]"
                  >
                    <CardContent className="p-4 sm:p-5">
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                        {/* Left Column: Operational Order Details */}
                        <div className="min-w-0 flex-1 space-y-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-[#63635e]">
                              {order.orderNumber}
                            </span>
                            <span className="text-[#dad9d6]" aria-hidden="true">
                              ·
                            </span>
                            <div className="inline-flex items-center gap-1.5">
                              <span
                                className={cn(
                                  'h-2 w-2 shrink-0 rounded-full',
                                  statusInfo.dotClass,
                                  order.status === 'IN_PREPARATION' && 'animate-pulse',
                                )}
                                aria-hidden="true"
                              />
                              <span className={cn('text-xs font-bold', statusInfo.textClass)}>
                                {statusInfo.label}
                              </span>
                            </div>
                          </div>

                          {/* Menu List */}
                          <div className="space-y-1">
                            {order.items.length === 1 && firstItem ? (
                              <h3 className="text-base font-bold text-[#21201c] sm:text-lg">
                                {firstItem.menuName}{' '}
                                <span className="font-mono font-bold text-[#9e1b32]">
                                  · {firstItem.portion} Box
                                </span>
                              </h3>
                            ) : (
                              <>
                                <h3 className="text-base font-bold text-[#21201c] sm:text-lg">
                                  {order.items.length} Paket Menu{' '}
                                  <span className="font-mono font-bold text-[#9e1b32]">
                                    · Total {order.totalPortions} Box
                                  </span>
                                </h3>
                                <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs font-medium text-[#4b4943]">
                                  {order.items.map((item) => (
                                    <li key={item.id}>
                                      {item.menuName} ({item.portion} Box)
                                    </li>
                                  ))}
                                </ul>
                              </>
                            )}
                            <p className="text-xs text-[#63635e]">
                              <span>Pemesan:</span>{' '}
                              <span className="font-semibold text-[#21201c]">
                                {order.customerName}
                              </span>
                              {order.customerPhone ? (
                                <span className="font-mono text-[#63635e]">
                                  {' '}
                                  · {order.customerPhone}
                                </span>
                              ) : null}
                            </p>
                          </div>

                          {/* Delivery Schedule & Address */}
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#63635e]">
                            <div className="flex items-center gap-1.5">
                              <Clock
                                className="h-3.5 w-3.5 shrink-0 text-[#63635e]"
                                aria-hidden="true"
                              />
                              <span>
                                Jadwal Kirim:{' '}
                                <strong className="font-semibold text-[#21201c]">
                                  {formatTanggalIndonesia(order.eventDate)}
                                </strong>{' '}
                                ·{' '}
                                <span className="font-mono font-semibold text-[#21201c]">
                                  {formatEventTimeWib(order.eventTime)}
                                </span>
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <MapPin
                                className="h-3.5 w-3.5 shrink-0 text-[#63635e]"
                                aria-hidden="true"
                              />
                              <span className="break-words">
                                Alamat:{' '}
                                <strong className="font-medium text-[#21201c]">
                                  {order.deliveryAddress}
                                </strong>
                              </span>
                            </div>
                          </div>

                          {/* Kitchen Ingredients Snapshot */}
                          {topIngredients.length > 0 ? (
                            <div className="rounded-lg border border-[#dad9d6] bg-[#f9f9f8] px-3 py-2 text-xs">
                              <span className="font-bold text-[#21201c]">Kebutuhan Bahan: </span>
                              <span className="text-[#4b4943]">
                                {topIngredients
                                  .map(
                                    (ing) =>
                                      `${ing.name} ${formatQuantity(ing.displayAmount)} ${ing.displayUnit}`,
                                  )
                                  .join(' · ')}
                                {order.ingredients.length > topIngredients.length
                                  ? ` · +${order.ingredients.length - topIngredients.length} bahan lainnya`
                                  : ''}
                              </span>
                            </div>
                          ) : null}

                          {/* Recipe Warning */}
                          {order.recipeWarnings.length > 0 ? (
                            <div className="flex items-start gap-2 rounded-md border-l-2 border-[#b91c1c] bg-[#fef2f2] px-3 py-1.5 text-xs text-[#991b1b]">
                              <AlertTriangle
                                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>
                                <strong>Resep belum lengkap:</strong>{' '}
                                {order.recipeWarnings.map((w) => w.menuName).join(', ')}.
                              </span>
                            </div>
                          ) : null}

                          {/* Customer Special Notes */}
                          {order.notes ? (
                            <div className="rounded-md border-l-2 border-[#e6b400] bg-[#fef7d6]/60 py-1.5 pl-2.5 pr-3 text-xs text-[#5c4000]">
                              <span className="font-bold">Catatan Khusus:</span>{' '}
                              <span>{order.notes}</span>
                            </div>
                          ) : null}
                        </div>

                        {/* Right Column: Financials (ADMIN) / Payment Status + Actions */}
                        <div className="flex flex-col gap-3 border-t border-[#dad9d6]/70 pt-3 lg:w-64 lg:shrink-0 lg:items-end lg:border-t-0 lg:pt-0">
                          <div className="flex flex-wrap items-center justify-between gap-2 lg:flex-col lg:items-end lg:text-right">
                            {role === 'ADMIN' && typeof order.totalAmount === 'number' ? (
                              <div>
                                <span className="block text-[11px] font-semibold text-[#63635e]">
                                  Total Tagihan
                                </span>
                                <span className="font-mono text-base font-bold tabular-nums text-[#21201c] sm:text-lg">
                                  {formatRupiah(order.totalAmount)}
                                </span>
                              </div>
                            ) : null}

                            {paymentMeta ? (
                              <div className="inline-flex items-center gap-1.5 text-xs font-semibold">
                                <span
                                  className={cn('h-2 w-2 rounded-full', paymentMeta.dotClass)}
                                  aria-hidden="true"
                                />
                                <span className={paymentMeta.textClass}>{paymentMeta.label}</span>
                              </div>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                            {calculatorItem ? (
                              <Link
                                href={`/menu?menuId=${encodeURIComponent(calculatorItem.menuId)}&portions=${calculatorItem.portion}`}
                                className={cn(
                                  buttonVariants({ variant: 'secondary', size: 'sm' }),
                                  'min-h-[44px] gap-1.5 border border-[#dad9d6] bg-white px-3 text-xs font-bold text-[#21201c] shadow-xs hover:bg-[#f9f9f8]',
                                )}
                              >
                                <UtensilsCrossed
                                  className="h-4 w-4 text-[#9e1b32]"
                                  aria-hidden="true"
                                />
                                <span>Hitung Bahan</span>
                              </Link>
                            ) : null}

                            {role === 'ADMIN' && order.invoice ? (
                              <Link
                                href={`/tagihan?invoiceId=${encodeURIComponent(order.invoice.id)}`}
                                className={cn(
                                  buttonVariants({
                                    variant:
                                      order.status === 'DRAFT' &&
                                      order.invoice.paymentStatus === 'UNPAID'
                                        ? 'default'
                                        : 'outline',
                                    size: 'sm',
                                  }),
                                  order.status === 'DRAFT' &&
                                    order.invoice.paymentStatus === 'UNPAID'
                                    ? 'min-h-[44px] gap-1.5 px-3 text-xs font-bold'
                                    : 'min-h-[44px] gap-1.5 px-3 text-xs font-bold text-[#21201c]',
                                )}
                              >
                                <Receipt
                                  className={cn(
                                    'h-4 w-4',
                                    order.status === 'DRAFT' &&
                                      order.invoice.paymentStatus === 'UNPAID'
                                      ? 'text-white'
                                      : 'text-[#9e1b32]',
                                  )}
                                  aria-hidden="true"
                                />
                                <span>
                                  {order.status === 'DRAFT' &&
                                  order.invoice.paymentStatus === 'UNPAID'
                                    ? 'Catat DP 60%'
                                    : 'Tagihan'}
                                </span>
                              </Link>
                            ) : null}

                            <Link
                              href={`/pesanan?orderId=${encodeURIComponent(order.id)}`}
                              className={cn(
                                buttonVariants({ variant: 'outline', size: 'sm' }),
                                'min-h-[44px] gap-1 px-3 text-xs font-bold text-[#21201c]',
                              )}
                            >
                              <span>Detail</span>
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </Link>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            {totalPages > 1 ? (
              <div className="flex flex-col items-center justify-between gap-3 pt-2 sm:flex-row">
                <p className="text-xs font-medium tabular-nums text-[#63635e]">
                  Halaman {page} dari {totalPages} · Total {totalOrders} pesanan
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-[44px]"
                    disabled={page <= 1 || isLoading}
                    onClick={() => {
                      setIsLoading(true);
                      setPage((prev) => Math.max(1, prev - 1));
                    }}
                  >
                    Sebelumnya
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-[44px]"
                    disabled={page >= totalPages || isLoading}
                    onClick={() => {
                      setIsLoading(true);
                      setPage((prev) => prev + 1);
                    }}
                  >
                    Berikutnya
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

export default function SchedulePage() {
  return (
    <React.Suspense
      fallback={
        <StatusBanner
          tone="loading"
          title="Memuat jadwal produksi..."
          detail="Menyiapkan daftar jadwal produksi dapur."
        />
      }
    >
      <SchedulePageContent />
    </React.Suspense>
  );
}
