'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Download,
  FilePlus2,
  Printer,
  Receipt,
  RefreshCw,
  X,
} from 'lucide-react';
import { formatProblemMessageId, normalizeApiError } from '@/lib/api/client';
import {
  createInvoice,
  fetchInvoicePdfBlob,
  getInvoiceById,
  listInvoices,
  parseBlobApiError,
  recordPayment,
  type InvoiceDetailDto,
  type InvoiceSummaryDto,
} from '@/lib/api/finance';
import { listOrders, type OrderSummaryDto } from '@/lib/api/orders';
import {
  ORDER_STATUS_META,
  PAYMENT_METHOD_OPTIONS,
  PAYMENT_STATUS_META,
  PAYMENT_TYPE_LABEL,
  formatEventTimeWib,
  formatRupiah,
  formatTanggalIndonesia,
  formatTanggalWaktuIndonesia,
  getPaymentMethodLabel,
  type PaymentStatus,
  type PaymentType,
} from '@/lib/formatters';
import { RestrictedNotice } from '@/components/shell/restricted-notice';
import { useSession } from '@/components/shell/session-context';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBanner } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';

const PAYMENT_STATUS_TABS: readonly {
  readonly key: 'ALL' | PaymentStatus;
  readonly label: string;
}[] = [
  { key: 'ALL', label: 'Semua Tagihan' },
  { key: 'UNPAID', label: 'Belum Bayar DP' },
  { key: 'PARTIALLY_PAID', label: 'DP Masuk' },
  { key: 'PAID', label: 'Lunas 100%' },
];

interface PaymentFormState {
  paymentType: PaymentType;
  amountInput: string;
  method: string;
  notes: string;
  allowBelowMinDp: boolean;
  overrideReason: string;
}

function BillingPageContent() {
  const { role } = useSession();
  const isAdmin = role === 'ADMIN';
  const searchParams = useSearchParams();
  const invoiceIdParam = searchParams.get('invoiceId');

  // List state
  const [invoices, setInvoices] = React.useState<readonly InvoiceSummaryDto[]>([]);
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [totalInvoices, setTotalInvoices] = React.useState(0);
  const [statusFilter, setStatusFilter] = React.useState<'ALL' | PaymentStatus>('ALL');
  const [dateFrom, setDateFrom] = React.useState('');
  const [dateTo, setDateTo] = React.useState('');
  const [isLoadingList, setIsLoadingList] = React.useState(true);
  const [listError, setListError] = React.useState<string | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);

  // Selected invoice detail state
  const [selectedInvoiceId, setSelectedInvoiceId] = React.useState<string | null>(
    invoiceIdParam ?? null,
  );
  const [prevInvoiceIdParam, setPrevInvoiceIdParam] = React.useState(invoiceIdParam);
  if (prevInvoiceIdParam !== invoiceIdParam) {
    setPrevInvoiceIdParam(invoiceIdParam);
    if (invoiceIdParam) {
      setSelectedInvoiceId(invoiceIdParam);
    }
  }
  const [selectedDetail, setSelectedDetail] = React.useState<InvoiceDetailDto | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = React.useState(Boolean(invoiceIdParam));
  const [detailError, setDetailError] = React.useState<string | null>(null);
  const [detailReloadTick, setDetailReloadTick] = React.useState(0);

  // Feedback & PDF download state
  const [banner, setBanner] = React.useState<{
    tone: 'success' | 'error' | 'warning';
    title: string;
    detail: string;
    orderId?: string;
    orderNumber?: string;
  } | null>(null);
  const [pdfActionInvoiceId, setPdfActionInvoiceId] = React.useState<string | null>(null);

  // Payment modal state
  const [paymentTarget, setPaymentTarget] = React.useState<InvoiceSummaryDto | null>(null);
  const [paymentForm, setPaymentForm] = React.useState<PaymentFormState>({
    paymentType: 'DOWN_PAYMENT',
    amountInput: '',
    method: 'TRANSFER_BCA',
    notes: '',
    allowBelowMinDp: false,
    overrideReason: '',
  });
  const [paymentError, setPaymentError] = React.useState<string | null>(null);
  const [isRecordingPayment, setIsRecordingPayment] = React.useState(false);

  // Issue invoice modal state
  const [isIssueModalOpen, setIsIssueModalOpen] = React.useState(false);
  const [draftOrders, setDraftOrders] = React.useState<readonly OrderSummaryDto[]>([]);
  const [isLoadingDraftOrders, setIsLoadingDraftOrders] = React.useState(false);
  const [selectedOrderIdToIssue, setSelectedOrderIdToIssue] = React.useState('');
  const [issueError, setIssueError] = React.useState<string | null>(null);
  const [isIssuingInvoice, setIsIssuingInvoice] = React.useState(false);

  const triggerListReload = React.useCallback(() => {
    setIsLoadingList(true);
    setListError(null);
    setReloadTick((prev) => prev + 1);
  }, []);

  const triggerDetailReload = React.useCallback(() => {
    setIsLoadingDetail(true);
    setDetailError(null);
    setDetailReloadTick((prev) => prev + 1);
  }, []);

  const selectInvoice = React.useCallback((id: string) => {
    setSelectedInvoiceId(id);
    setIsLoadingDetail(true);
    setDetailError(null);
  }, []);

  // Load invoices list (ADMIN only)
  React.useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;

    async function fetchInvoices() {
      try {
        const result = await listInvoices({
          page,
          limit: 10,
          ...(statusFilter !== 'ALL' ? { paymentStatus: statusFilter } : {}),
          ...(dateFrom ? { dateFrom } : {}),
          ...(dateTo ? { dateTo } : {}),
        });
        if (cancelled) return;
        setInvoices(result.items);
        setTotalPages(Math.max(1, result.pagination.totalPages));
        setTotalInvoices(result.pagination.total);
        setListError(null);

        setSelectedInvoiceId((prev) => {
          if (prev) return prev;
          const firstId = result.items[0]?.id ?? null;
          if (firstId) {
            setIsLoadingDetail(true);
          }
          return firstId;
        });
      } catch (error) {
        if (cancelled) return;
        const problem = normalizeApiError(error, '/api/v1/finance/invoices');
        setListError(formatProblemMessageId(problem));
      } finally {
        if (!cancelled) {
          setIsLoadingList(false);
        }
      }
    }

    void fetchInvoices();

    return () => {
      cancelled = true;
    };
  }, [dateFrom, dateTo, isAdmin, page, reloadTick, statusFilter]);

  // Load selected invoice detail (ADMIN only)
  React.useEffect(() => {
    if (!isAdmin || !selectedInvoiceId) {
      return;
    }

    let cancelled = false;

    async function fetchDetail(id: string) {
      try {
        const detail = await getInvoiceById(id);
        if (cancelled) return;
        setSelectedDetail(detail);
        setDetailError(null);
      } catch (error) {
        if (cancelled) return;
        const problem = normalizeApiError(error, `/api/v1/finance/invoices/${id}`);
        setDetailError(formatProblemMessageId(problem));
        setSelectedDetail(null);
      } finally {
        if (!cancelled) {
          setIsLoadingDetail(false);
        }
      }
    }

    void fetchDetail(selectedInvoiceId);

    return () => {
      cancelled = true;
    };
  }, [detailReloadTick, isAdmin, selectedInvoiceId]);

  // Escape closes modals
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (paymentTarget && !isRecordingPayment) {
        setPaymentTarget(null);
      }
      if (isIssueModalOpen && !isIssuingInvoice) {
        setIsIssueModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isIssueModalOpen, isIssuingInvoice, isRecordingPayment, paymentTarget]);

  if (!isAdmin) {
    return <RestrictedNotice featureName="Tagihan & Invoice Keuangan" />;
  }

  const openPaymentModal = (invoice: InvoiceSummaryDto, defaultType: PaymentType) => {
    const suggestedAmount =
      defaultType === 'DOWN_PAYMENT'
        ? Math.min(invoice.remainingBalance, Math.max(1, invoice.minDpAmount - invoice.paidAmount))
        : invoice.remainingBalance;

    setPaymentTarget(invoice);
    setPaymentForm({
      paymentType: defaultType,
      amountInput: String(Math.max(0, suggestedAmount)),
      method: 'TRANSFER_BCA',
      notes: '',
      allowBelowMinDp: false,
      overrideReason: '',
    });
    setPaymentError(null);
  };

  const handleRecordPayment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!paymentTarget) return;

    const parsedAmount = Number.parseInt(paymentForm.amountInput, 10);
    if (!Number.isInteger(parsedAmount) || parsedAmount <= 0) {
      setPaymentError('Nominal pembayaran harus berupa angka bulat lebih dari Rp 0.');
      return;
    }

    if (paymentForm.allowBelowMinDp && paymentForm.overrideReason.trim().length < 3) {
      setPaymentError(
        'Alasan pengecualian DP di bawah batas minimal wajib diisi (min. 3 karakter).',
      );
      return;
    }

    setPaymentError(null);
    setIsRecordingPayment(true);

    try {
      const result = await recordPayment({
        invoiceId: paymentTarget.id,
        paymentType: paymentForm.paymentType,
        amount: parsedAmount,
        method: paymentForm.method,
        notes: paymentForm.notes.trim() || null,
        ...(paymentForm.allowBelowMinDp
          ? {
              allowBelowMinDp: true,
              overrideReason: paymentForm.overrideReason.trim(),
            }
          : {}),
      });

      const statusLabel = PAYMENT_STATUS_META[result.invoiceStatus].label;
      const orderStatusLabel = ORDER_STATUS_META[result.orderStatus].label;
      const warningSuffix = result.warning ? ` (${result.warning})` : '';

      const confirmedHint =
        result.orderStatus === 'CONFIRMED'
          ? ' Pesanan otomatis berstatus Dikonfirmasi dan siap dilacak ke tahap produksi di halaman Pesanan.'
          : '';

      setPaymentTarget(null);
      setBanner({
        tone: result.warning ? 'warning' : 'success',
        title:
          result.invoiceStatus === 'PAID'
            ? 'Pelunasan berhasil dicatat'
            : 'Pembayaran DP berhasil dicatat',
        detail: `Diterima ${formatRupiah(result.amountPaid)}. Status tagihan: ${statusLabel}, sisa tagihan: ${formatRupiah(result.remainingBalance)}, status pesanan: ${orderStatusLabel}.${confirmedHint}${warningSuffix}`,
        orderId: result.orderId,
        orderNumber: paymentTarget.orderNumber,
      });

      setSelectedInvoiceId(result.invoiceId);
      triggerListReload();
      triggerDetailReload();
    } catch (error) {
      const problem = normalizeApiError(error, '/api/v1/finance/payments');
      setPaymentError(formatProblemMessageId(problem));
    } finally {
      setIsRecordingPayment(false);
    }
  };

  const handlePdfAction = async (
    invoiceId: string,
    invoiceNumber: string,
    mode: 'download' | 'print',
  ) => {
    setPdfActionInvoiceId(invoiceId);
    try {
      const { blob, filename } = await fetchInvoicePdfBlob(invoiceId, invoiceNumber);
      const objectUrl = URL.createObjectURL(blob);

      if (mode === 'download') {
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setBanner({
          tone: 'success',
          title: `PDF ${invoiceNumber} berhasil diunduh`,
          detail: `Berkas "${filename}" siap disimpan atau dikirimkan kepada pelanggan.`,
        });
      } else {
        const opened = window.open(objectUrl, '_blank', 'noopener,noreferrer');
        if (!opened) {
          const anchor = document.createElement('a');
          anchor.href = objectUrl;
          anchor.download = filename;
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
        }
      }

      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch (error) {
      const problem = await parseBlobApiError(error, `/api/v1/finance/invoices/${invoiceId}/pdf`);
      setBanner({
        tone: 'error',
        title: `Gagal mengunduh PDF ${invoiceNumber}`,
        detail: formatProblemMessageId(problem),
      });
    } finally {
      setPdfActionInvoiceId(null);
    }
  };

  const openIssueInvoiceModal = async () => {
    setIsIssueModalOpen(true);
    setIssueError(null);
    setIsLoadingDraftOrders(true);
    try {
      const result = await listOrders({ status: 'DRAFT', limit: 50 });
      setDraftOrders(result.items);
      const firstWithoutInvoice = result.items.find((o) => !o.invoice) ?? result.items[0];
      setSelectedOrderIdToIssue(firstWithoutInvoice?.id ?? '');
    } catch (error) {
      const problem = normalizeApiError(error, '/api/v1/orders');
      setIssueError(formatProblemMessageId(problem));
    } finally {
      setIsLoadingDraftOrders(false);
    }
  };

  const handleIssueInvoice = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedOrderIdToIssue) {
      setIssueError('Pilih pesanan terlebih dahulu.');
      return;
    }

    setIssueError(null);
    setIsIssuingInvoice(true);
    try {
      const issued = await createInvoice({ orderId: selectedOrderIdToIssue });
      setIsIssueModalOpen(false);
      setSelectedInvoiceId(issued.id);
      setBanner({
        tone: 'success',
        title: `Invoice ${issued.invoiceNumber} tersedia`,
        detail: `Tagihan untuk pesanan ${issued.orderNumber} (${issued.customerName}) sebesar ${formatRupiah(issued.totalAmount)} siap dicatat pembayarannya.`,
      });
      triggerListReload();
      triggerDetailReload();
    } catch (error) {
      const problem = normalizeApiError(error, '/api/v1/finance/invoices');
      setIssueError(formatProblemMessageId(problem));
    } finally {
      setIsIssuingInvoice(false);
    }
  };

  const parsedPaymentAmount = Number.parseInt(paymentForm.amountInput, 10);
  const projectedRemaining =
    paymentTarget && Number.isFinite(parsedPaymentAmount) && parsedPaymentAmount > 0
      ? Math.max(0, paymentTarget.remainingBalance - parsedPaymentAmount)
      : (paymentTarget?.remainingBalance ?? 0);

  const isBelowMinDp =
    paymentTarget !== null &&
    paymentForm.paymentType === 'DOWN_PAYMENT' &&
    Number.isFinite(parsedPaymentAmount) &&
    parsedPaymentAmount > 0 &&
    paymentTarget.paidAmount + parsedPaymentAmount < paymentTarget.minDpAmount;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#21201c] sm:text-2xl">
            Tagihan, DP 60% & Invoice Digital
          </h1>
          <p className="mt-0.5 text-xs text-[#63635e] sm:text-sm">
            Khusus Pengelola (ADMIN). Catat uang muka minimal 60%, pelunasan, pantau sisa tagihan,
            dan unduh PDF Invoice resmi.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          <Button
            type="button"
            variant="outline"
            className="min-h-[44px] gap-1.5"
            onClick={() => void openIssueInvoiceModal()}
          >
            <FilePlus2 className="h-4 w-4 text-[#9e1b32]" aria-hidden="true" />
            <span>Terbitkan Invoice</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-[44px] w-[44px] shrink-0"
            aria-label="Muat ulang daftar tagihan"
            onClick={() => {
              triggerListReload();
              triggerDetailReload();
            }}
            disabled={isLoadingList}
          >
            <RefreshCw
              className={cn('h-4 w-4', isLoadingList && 'animate-spin')}
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>

      {banner ? (
        <div className="space-y-2">
          <StatusBanner
            tone={banner.tone}
            title={banner.title}
            detail={banner.detail}
            actionLabel="Tutup"
            onAction={() => setBanner(null)}
          />
          {banner.orderId ? (
            <div className="flex justify-end">
              <Link
                href={`/pesanan?orderId=${encodeURIComponent(banner.orderId)}`}
                className={cn(
                  buttonVariants({ variant: 'default' }),
                  'min-h-[44px] gap-1.5 text-xs font-bold sm:text-sm',
                )}
              >
                <ClipboardList className="h-4 w-4" aria-hidden="true" />
                <span>
                  Lanjut Tracking Produksi{banner.orderNumber ? ` (${banner.orderNumber})` : ''}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Filter Bar */}
      <Card className="border-[#dad9d6] bg-white shadow-2xs">
        <CardContent className="flex flex-col gap-3 p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
          <select
            aria-label="Filter status pembayaran invoice"
            value={statusFilter}
            onChange={(event) => {
              const next = event.target.value as typeof statusFilter;
              if (statusFilter === next) return;
              setIsLoadingList(true);
              setListError(null);
              setPage(1);
              setStatusFilter(next);
            }}
            className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-sm font-semibold text-[#21201c] focus:outline-none focus:ring-2 focus:ring-[#fbcc04] sm:hidden"
          >
            {PAYMENT_STATUS_TABS.map((tab) => (
              <option key={tab.key} value={tab.key}>
                {tab.label}
              </option>
            ))}
          </select>

          <div
            className="hidden gap-1.5 sm:flex sm:flex-wrap"
            role="group"
            aria-label="Filter status pembayaran invoice"
          >
            {PAYMENT_STATUS_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  if (statusFilter === tab.key) return;
                  setIsLoadingList(true);
                  setListError(null);
                  setPage(1);
                  setStatusFilter(tab.key);
                }}
                className={cn(
                  'min-h-[44px] rounded-lg border px-3 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fbcc04]',
                  statusFilter === tab.key
                    ? 'border-[#fbcc04] bg-[#fbcc04] text-[#21201c]'
                    : 'border-[#dad9d6] bg-white text-[#4b4943] hover:bg-[#f1f0ef]',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <label htmlFor="invoice-date-from" className="text-xs font-semibold text-[#63635e]">
                Dari
              </label>
              <input
                id="invoice-date-from"
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setIsLoadingList(true);
                  setPage(1);
                  setDateFrom(e.target.value);
                }}
                className="min-h-[44px] rounded-lg border border-[#dad9d6] bg-white px-2.5 text-xs text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label htmlFor="invoice-date-to" className="text-xs font-semibold text-[#63635e]">
                Sampai
              </label>
              <input
                id="invoice-date-to"
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setIsLoadingList(true);
                  setPage(1);
                  setDateTo(e.target.value);
                }}
                className="min-h-[44px] rounded-lg border border-[#dad9d6] bg-white px-2.5 text-xs text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {listError ? (
        <StatusBanner
          tone="error"
          title="Gagal memuat daftar invoice"
          detail={listError}
          actionLabel="Coba Lagi"
          onAction={triggerListReload}
        />
      ) : null}

      {/* Main Split Grid: Invoice List (Left) + Invoice Detail & PDF Preview (Right) */}
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          {isLoadingList ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-44 animate-pulse rounded-xl border border-[#dad9d6] bg-[#f1f0ef]"
                />
              ))}
            </div>
          ) : !listError && invoices.length === 0 ? (
            <Card className="border-[#dad9d6] bg-white py-10 text-center shadow-2xs">
              <CardContent className="space-y-3">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#f1f0ef] text-[#63635e]">
                  <Receipt className="h-6 w-6" aria-hidden="true" />
                </div>
                <p className="text-sm font-bold text-[#21201c]">
                  Belum ada tagihan yang sesuai dengan filter saat ini.
                </p>
                {statusFilter !== 'ALL' || dateFrom || dateTo ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-[44px]"
                    onClick={() => {
                      setIsLoadingList(true);
                      setStatusFilter('ALL');
                      setDateFrom('');
                      setDateTo('');
                      setPage(1);
                    }}
                  >
                    Reset Filter
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ) : !listError ? (
            <>
              {invoices.map((invoice) => {
                const paymentMeta = PAYMENT_STATUS_META[invoice.paymentStatus];
                const orderStatusMeta = ORDER_STATUS_META[invoice.orderStatus];
                const isSelected = selectedInvoiceId === invoice.id;
                const isDownloadingPdf = pdfActionInvoiceId === invoice.id;
                const minDpPercentLabel = Math.round(invoice.minDpPercentage * 100);

                return (
                  <Card
                    key={invoice.id}
                    className={cn(
                      'bg-white shadow-2xs transition',
                      isSelected
                        ? 'border-[#fbcc04] ring-2 ring-[#fbcc04]/60'
                        : 'border-[#dad9d6] hover:border-[#cfceca]',
                    )}
                  >
                    <CardContent className="space-y-3 p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-bold text-[#21201c]">
                              {invoice.invoiceNumber}
                            </span>
                            <span className="text-[#dad9d6]" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono text-[#63635e]">{invoice.orderNumber}</span>
                            <span className="text-[#dad9d6]" aria-hidden="true">
                              ·
                            </span>
                            <span className={cn('font-bold', orderStatusMeta.textClass)}>
                              {orderStatusMeta.shortLabel}
                            </span>
                          </div>
                          <h2 className="mt-1 text-base font-bold text-[#21201c] sm:text-lg">
                            {invoice.customerName}
                          </h2>
                          <p className="text-xs text-[#63635e]">
                            Acara {formatTanggalIndonesia(invoice.eventDate)} ·{' '}
                            <span className="font-mono">
                              {formatEventTimeWib(invoice.eventTime)}
                            </span>
                          </p>
                        </div>

                        <Badge
                          variant="outline"
                          className={cn('text-xs font-bold', paymentMeta.badgeClass)}
                        >
                          {paymentMeta.label}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-[#dad9d6] bg-[#f9f9f8] p-3 text-sm tabular-nums sm:grid-cols-3">
                        <div>
                          <p className="text-xs font-semibold text-[#63635e]">Total Tagihan</p>
                          <p className="font-mono font-bold text-[#21201c]">
                            {formatRupiah(invoice.totalAmount)}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-[#63635e]">
                            DP Min. {minDpPercentLabel}% · Terbayar
                          </p>
                          <p className="font-mono font-bold text-[#166534]">
                            {formatRupiah(invoice.paidAmount)}
                          </p>
                          <p className="font-mono text-[11px] text-[#63635e]">
                            Min. {formatRupiah(invoice.minDpAmount)}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-[#63635e]">Sisa Tagihan</p>
                          <p className="font-mono font-bold text-[#9e1b32]">
                            {formatRupiah(invoice.remainingBalance)}
                          </p>
                        </div>
                      </div>

                      {invoice.paymentMethods && invoice.paymentMethods.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-semibold text-[#63635e]">Dibayar via:</span>
                          {invoice.paymentMethods.map((method) => (
                            <Badge
                              key={method}
                              variant="outline"
                              className="border-[#dad9d6] bg-[#f9f9f8] text-xs font-medium text-[#21201c]"
                            >
                              {getPaymentMethodLabel(method)}
                            </Badge>
                          ))}
                        </div>
                      ) : null}

                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant={isSelected ? 'secondary' : 'outline'}
                          className="min-h-[44px] gap-1.5 text-xs font-bold"
                          onClick={() => {
                            selectInvoice(invoice.id);
                            if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                              setTimeout(() => {
                                document
                                  .getElementById('invoice-detail-panel')
                                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                              }, 60);
                            }
                          }}
                        >
                          <Receipt className="h-4 w-4" aria-hidden="true" />
                          <span>Rincian</span>
                        </Button>

                        {invoice.orderStatus !== 'CANCELLED' &&
                        invoice.paymentStatus === 'UNPAID' ? (
                          <Button
                            type="button"
                            className="min-h-[44px] gap-1.5 text-xs font-bold"
                            onClick={() => openPaymentModal(invoice, 'DOWN_PAYMENT')}
                          >
                            <CreditCard className="h-4 w-4" aria-hidden="true" />
                            <span>Catat DP {minDpPercentLabel}%</span>
                          </Button>
                        ) : null}

                        {invoice.orderStatus !== 'CANCELLED' && invoice.paymentStatus !== 'PAID' ? (
                          <Button
                            type="button"
                            variant={
                              invoice.paymentStatus === 'PARTIALLY_PAID' ? 'default' : 'secondary'
                            }
                            className="min-h-[44px] gap-1.5 text-xs font-bold"
                            onClick={() => openPaymentModal(invoice, 'FINAL_PAYMENT')}
                          >
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            <span>Catat Pelunasan</span>
                          </Button>
                        ) : null}

                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-[44px] gap-1.5 text-xs font-bold"
                          disabled={isDownloadingPdf}
                          onClick={() =>
                            void handlePdfAction(invoice.id, invoice.invoiceNumber, 'download')
                          }
                        >
                          <Download className="h-4 w-4 text-[#9e1b32]" aria-hidden="true" />
                          <span>{isDownloadingPdf ? 'Mengunduh...' : 'Unduh PDF'}</span>
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}

              {totalPages > 1 ? (
                <div className="flex flex-col items-center justify-between gap-3 pt-1 sm:flex-row">
                  <p className="text-xs font-medium tabular-nums text-[#63635e]">
                    Halaman {page} dari {totalPages} · Total {totalInvoices} invoice
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-[44px]"
                      disabled={page <= 1 || isLoadingList}
                      onClick={() => {
                        setIsLoadingList(true);
                        setPage((prev) => Math.max(1, prev - 1));
                      }}
                    >
                      Sebelumnya
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-[44px]"
                      disabled={page >= totalPages || isLoadingList}
                      onClick={() => {
                        setIsLoadingList(true);
                        setPage((prev) => prev + 1);
                      }}
                    >
                      Berikutnya
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        {/* Right Panel: Selected Invoice Detail, Payment History & PDF Controls */}
        <Card
          id="invoice-detail-panel"
          className="h-fit scroll-mt-[88px] border-[#dad9d6] bg-white shadow-xs lg:col-span-2 lg:sticky lg:top-[88px] lg:max-h-[calc(100dvh-104px)] lg:overflow-y-auto"
        >
          <CardHeader>
            <CardTitle className="text-lg sm:text-xl">Rincian Invoice Digital</CardTitle>
            <CardDescription className="text-xs text-[#63635e] sm:text-sm">
              Ringkasan tagihan resmi, riwayat pembayaran, dan unduhan PDF siap cetak.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {isLoadingDetail ? (
              <div className="space-y-3" aria-busy="true">
                <div className="h-24 animate-pulse rounded-xl bg-[#f1f0ef]" />
                <div className="h-32 animate-pulse rounded-xl bg-[#f1f0ef]" />
              </div>
            ) : detailError ? (
              <StatusBanner
                tone="error"
                title="Gagal memuat rincian invoice"
                detail={detailError}
                actionLabel="Muat Ulang"
                onAction={triggerDetailReload}
              />
            ) : !selectedDetail ? (
              <div className="rounded-xl border border-[#dad9d6] bg-[#f9f9f8] p-6 text-center text-sm text-[#63635e]">
                Pilih salah satu tagihan di sebelah kiri untuk melihat rincian lengkap dan mengunduh
                PDF Invoice.
              </div>
            ) : (
              <>
                <div className="space-y-3 rounded-xl border border-[#dad9d6] bg-[#f9f9f8] p-4 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Image
                        src="/logo-katering-si-kembar.png"
                        alt="Logo Catering Si Kembar"
                        width={36}
                        height={36}
                        className="h-9 w-9 shrink-0 rounded-lg object-contain"
                      />
                      <div>
                        <p className="font-bold text-[#21201c]">Catering Si Kembar</p>
                        <p className="font-mono text-xs font-bold text-[#9e1b32]">
                          {selectedDetail.invoiceNumber}
                        </p>
                      </div>
                    </div>
                    <Badge
                      variant="outline"
                      className={cn(
                        'text-xs font-bold',
                        PAYMENT_STATUS_META[selectedDetail.paymentStatus].badgeClass,
                      )}
                    >
                      {PAYMENT_STATUS_META[selectedDetail.paymentStatus].label}
                    </Badge>
                  </div>

                  <div className="space-y-1 border-t border-[#dad9d6] pt-2.5 text-xs text-[#4b4943]">
                    <p>
                      <span className="text-[#63635e]">Nomor Pesanan:</span>{' '}
                      <strong className="font-mono text-[#21201c]">
                        {selectedDetail.orderNumber}
                      </strong>{' '}
                      ({ORDER_STATUS_META[selectedDetail.orderStatus].shortLabel})
                    </p>
                    <p>
                      <span className="text-[#63635e]">Pemesan:</span>{' '}
                      <strong className="text-[#21201c]">{selectedDetail.customerName}</strong>
                    </p>
                    <p>
                      <span className="text-[#63635e]">Jadwal Acara:</span>{' '}
                      <strong className="text-[#21201c]">
                        {formatTanggalIndonesia(selectedDetail.eventDate)} ·{' '}
                        {formatEventTimeWib(selectedDetail.eventTime)}
                      </strong>
                    </p>
                    <p className="break-words">
                      <span className="text-[#63635e]">Alamat:</span>{' '}
                      <span className="text-[#21201c]">{selectedDetail.deliveryAddress}</span>
                    </p>
                  </div>

                  {/* Line Items */}
                  {selectedDetail.items.length > 0 ? (
                    <div className="space-y-1.5 border-t border-[#dad9d6] pt-2.5 text-xs">
                      <p className="font-bold text-[#21201c]">Rincian Menu</p>
                      {selectedDetail.items.map((item) => (
                        <div key={item.id} className="flex items-start justify-between gap-2">
                          <span className="text-[#4b4943]">
                            {item.menuName} ({item.portion} box × {formatRupiah(item.unitPrice)})
                          </span>
                          <span className="shrink-0 font-mono font-bold tabular-nums text-[#21201c]">
                            {formatRupiah(item.subtotal)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {/* Totals */}
                  <div className="space-y-1.5 border-t border-[#dad9d6] pt-2.5 text-xs tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-[#63635e]">Total Tagihan</span>
                      <strong className="font-mono text-[#21201c]">
                        {formatRupiah(selectedDetail.totalAmount)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#63635e]">
                        DP Minimal ({Math.round(selectedDetail.minDpPercentage * 100)}%)
                      </span>
                      <strong className="font-mono text-[#21201c]">
                        {formatRupiah(selectedDetail.minDpAmount)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#63635e]">Sudah Dibayar</span>
                      <strong className="font-mono text-[#166534]">
                        {formatRupiah(selectedDetail.paidAmount)}
                      </strong>
                    </div>
                    <div className="flex justify-between border-t border-[#dad9d6] pt-1.5 text-sm font-bold text-[#21201c]">
                      <span>Sisa Tagihan</span>
                      <span className="font-mono text-[#9e1b32]">
                        {formatRupiah(selectedDetail.remainingBalance)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Payment History */}
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#63635e]">
                    Riwayat Pembayaran ({selectedDetail.payments.length})
                  </h3>
                  {selectedDetail.payments.length === 0 ? (
                    <p className="rounded-lg border border-[#dad9d6] bg-[#f9f9f8] p-3 text-xs text-[#63635e]">
                      Belum ada pembayaran yang tercatat untuk tagihan ini.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {selectedDetail.payments.map((payment) => (
                        <div
                          key={payment.id}
                          className="rounded-lg border border-[#dad9d6] bg-white p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#21201c]">
                              {PAYMENT_TYPE_LABEL[payment.paymentType]}
                            </span>
                            <span className="font-mono font-bold tabular-nums text-[#166534]">
                              +{formatRupiah(payment.amount)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[#63635e]">
                            {getPaymentMethodLabel(payment.method)} ·{' '}
                            {formatTanggalWaktuIndonesia(payment.paidAt)}
                          </p>
                          {payment.notes ? (
                            <p className="mt-1 text-[#4b4943]">{payment.notes}</p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Primary PDF & Order Tracking Buttons */}
                <div className="space-y-2">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button
                      type="button"
                      className="min-h-[44px] w-full gap-1.5 text-xs font-bold"
                      disabled={pdfActionInvoiceId === selectedDetail.id}
                      onClick={() =>
                        void handlePdfAction(
                          selectedDetail.id,
                          selectedDetail.invoiceNumber,
                          'download',
                        )
                      }
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {pdfActionInvoiceId === selectedDetail.id
                          ? 'Menyiapkan PDF...'
                          : 'Unduh PDF Invoice'}
                      </span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-[44px] w-full gap-1.5 text-xs font-bold"
                      disabled={pdfActionInvoiceId === selectedDetail.id}
                      onClick={() =>
                        void handlePdfAction(
                          selectedDetail.id,
                          selectedDetail.invoiceNumber,
                          'print',
                        )
                      }
                    >
                      <Printer className="h-4 w-4" aria-hidden="true" />
                      <span>Buka / Cetak PDF</span>
                    </Button>
                  </div>
                  <Link
                    href={`/pesanan?orderId=${encodeURIComponent(selectedDetail.orderId)}`}
                    className={cn(
                      buttonVariants({ variant: 'outline' }),
                      'min-h-[44px] w-full gap-1.5 text-xs font-bold text-[#21201c]',
                    )}
                  >
                    <ClipboardList className="h-4 w-4 text-[#9e1b32]" aria-hidden="true" />
                    <span>Buka &amp; Lacak Produksi Pesanan ({selectedDetail.orderNumber})</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Modal: Record Payment (DP 60% / Pelunasan) */}
      {paymentTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="payment-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#dad9d6] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#dad9d6] px-5 py-4">
              <div>
                <h2 id="payment-modal-title" className="text-base font-bold text-[#21201c]">
                  Catat Pembayaran — {paymentTarget.invoiceNumber}
                </h2>
                <p className="text-xs text-[#63635e]">
                  {paymentTarget.customerName} · Sisa tagihan:{' '}
                  <strong className="font-mono text-[#9e1b32]">
                    {formatRupiah(paymentTarget.remainingBalance)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                disabled={isRecordingPayment}
                onClick={() => setPaymentTarget(null)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#63635e] hover:bg-[#f1f0ef]"
                aria-label="Tutup form pembayaran"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleRecordPayment(e)}
              className="space-y-4 p-5"
              noValidate
            >
              {paymentError ? (
                <StatusBanner
                  tone="error"
                  title="Gagal mencatat pembayaran"
                  detail={paymentError}
                />
              ) : null}

              <div className="space-y-1.5">
                <span className="block text-xs font-bold text-[#21201c]">Jenis Pembayaran</span>
                <div className="grid grid-cols-2 gap-2">
                  {(['DOWN_PAYMENT', 'FINAL_PAYMENT'] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      disabled={isRecordingPayment}
                      onClick={() => {
                        const suggested =
                          type === 'DOWN_PAYMENT'
                            ? Math.min(
                                paymentTarget.remainingBalance,
                                Math.max(1, paymentTarget.minDpAmount - paymentTarget.paidAmount),
                              )
                            : paymentTarget.remainingBalance;
                        setPaymentForm((prev) => ({
                          ...prev,
                          paymentType: type,
                          amountInput: String(Math.max(0, suggested)),
                          allowBelowMinDp: false,
                          overrideReason: '',
                        }));
                      }}
                      className={cn(
                        'min-h-[44px] rounded-lg border px-3 text-xs font-bold transition',
                        paymentForm.paymentType === type
                          ? 'border-[#fbcc04] bg-[#fbcc04] text-[#21201c]'
                          : 'border-[#dad9d6] bg-white text-[#4b4943] hover:bg-[#f1f0ef]',
                      )}
                    >
                      {PAYMENT_TYPE_LABEL[type]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="payment-amount" className="block text-xs font-bold text-[#21201c]">
                  Nominal Pembayaran (Rp) <span className="text-[#b91c1c]">*</span>
                </label>
                <input
                  id="payment-amount"
                  type="number"
                  min={1}
                  step={1000}
                  value={paymentForm.amountInput}
                  disabled={isRecordingPayment}
                  onChange={(e) =>
                    setPaymentForm((prev) => ({ ...prev, amountInput: e.target.value }))
                  }
                  className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] px-3 font-mono text-base font-bold tabular-nums text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                />
                <div className="flex flex-wrap gap-2 pt-1">
                  {paymentTarget.paidAmount < paymentTarget.minDpAmount ? (
                    <button
                      type="button"
                      disabled={isRecordingPayment}
                      onClick={() =>
                        setPaymentForm((prev) => ({
                          ...prev,
                          paymentType: 'DOWN_PAYMENT',
                          amountInput: String(
                            Math.min(
                              paymentTarget.remainingBalance,
                              Math.max(1, paymentTarget.minDpAmount - paymentTarget.paidAmount),
                            ),
                          ),
                        }))
                      }
                      className="min-h-[36px] rounded-md border border-[#dad9d6] bg-[#f9f9f8] px-2.5 text-xs font-bold text-[#21201c] hover:bg-[#f1f0ef]"
                    >
                      Isi DP Min. {Math.round(paymentTarget.minDpPercentage * 100)}% (
                      {formatRupiah(
                        Math.min(
                          paymentTarget.remainingBalance,
                          Math.max(1, paymentTarget.minDpAmount - paymentTarget.paidAmount),
                        ),
                      )}
                      )
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={isRecordingPayment}
                    onClick={() =>
                      setPaymentForm((prev) => ({
                        ...prev,
                        paymentType: 'FINAL_PAYMENT',
                        amountInput: String(paymentTarget.remainingBalance),
                      }))
                    }
                    className="min-h-[36px] rounded-md border border-[#dad9d6] bg-[#f9f9f8] px-2.5 text-xs font-bold text-[#21201c] hover:bg-[#f1f0ef]"
                  >
                    Isi Lunas ({formatRupiah(paymentTarget.remainingBalance)})
                  </button>
                </div>
              </div>

              {isBelowMinDp ? (
                <div className="space-y-3 rounded-xl border border-[#f59e0b] bg-[#fffbeb] p-3.5 text-xs text-[#78350f]">
                  <div className="flex items-start gap-2">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#b45309]"
                      aria-hidden="true"
                    />
                    <p>
                      Nominal ini masih di bawah batas DP minimal{' '}
                      <strong className="font-mono">
                        {formatRupiah(paymentTarget.minDpAmount)}
                      </strong>{' '}
                      ({Math.round(paymentTarget.minDpPercentage * 100)}%). Centang izin khusus di
                      bawah jika Pengelola menyetujui DP di bawah batas minimal.
                    </p>
                  </div>

                  <label className="flex min-h-[44px] items-center gap-2 font-bold text-[#21201c]">
                    <input
                      type="checkbox"
                      checked={paymentForm.allowBelowMinDp}
                      disabled={isRecordingPayment}
                      onChange={(e) =>
                        setPaymentForm((prev) => ({
                          ...prev,
                          allowBelowMinDp: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 rounded border-[#dad9d6]"
                    />
                    <span>Catat DP di bawah batas minimal dengan izin Pengelola</span>
                  </label>

                  {paymentForm.allowBelowMinDp ? (
                    <div className="space-y-1">
                      <label
                        htmlFor="payment-override-reason"
                        className="block text-xs font-bold text-[#21201c]"
                      >
                        Alasan Pengecualian DP <span className="text-[#b91c1c]">*</span>
                      </label>
                      <input
                        id="payment-override-reason"
                        type="text"
                        value={paymentForm.overrideReason}
                        disabled={isRecordingPayment}
                        onChange={(e) =>
                          setPaymentForm((prev) => ({ ...prev, overrideReason: e.target.value }))
                        }
                        placeholder="Contoh: Disetujui pemilik untuk pelanggan tetap"
                        className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="space-y-1.5">
                <label htmlFor="payment-method" className="block text-xs font-bold text-[#21201c]">
                  Metode Pembayaran <span className="text-[#b91c1c]">*</span>
                </label>
                <select
                  id="payment-method"
                  value={paymentForm.method}
                  disabled={isRecordingPayment}
                  onChange={(e) => setPaymentForm((prev) => ({ ...prev, method: e.target.value }))}
                  className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                >
                  {PAYMENT_METHOD_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="payment-notes" className="block text-xs font-bold text-[#21201c]">
                  Catatan Pembayaran (Opsional)
                </label>
                <input
                  id="payment-notes"
                  type="text"
                  value={paymentForm.notes}
                  disabled={isRecordingPayment}
                  onChange={(e) => setPaymentForm((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Contoh: Bukti transfer BCA a.n. Ibu Rahmawati"
                  className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] px-3 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-[#dad9d6] bg-[#f9f9f8] px-4 py-3 text-xs tabular-nums">
                <span className="font-semibold text-[#63635e]">
                  Perkiraan Sisa Tagihan Setelah Bayar
                </span>
                <span className="font-mono text-sm font-bold text-[#21201c]">
                  {formatRupiah(projectedRemaining)}
                </span>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-[#dad9d6] pt-3 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px]"
                  disabled={isRecordingPayment}
                  onClick={() => setPaymentTarget(null)}
                >
                  Batal
                </Button>
                <Button type="submit" className="min-h-[44px]" disabled={isRecordingPayment}>
                  {isRecordingPayment ? 'Menyimpan...' : 'Simpan Pembayaran'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Modal: Issue Invoice for DRAFT Order */}
      {isIssueModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="issue-invoice-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[#dad9d6] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#dad9d6] px-5 py-4">
              <div>
                <h2 id="issue-invoice-modal-title" className="text-base font-bold text-[#21201c]">
                  Terbitkan Invoice Pesanan
                </h2>
                <p className="text-xs text-[#63635e]">
                  Penerbitan invoice bersifat satu banding satu per pesanan.
                </p>
              </div>
              <button
                type="button"
                disabled={isIssuingInvoice}
                onClick={() => setIsIssueModalOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#63635e] hover:bg-[#f1f0ef]"
                aria-label="Tutup form terbitkan invoice"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleIssueInvoice(e)} className="space-y-4 p-5" noValidate>
              {issueError ? (
                <StatusBanner tone="error" title="Gagal menerbitkan invoice" detail={issueError} />
              ) : null}

              {isLoadingDraftOrders ? (
                <div className="h-14 animate-pulse rounded-lg bg-[#f1f0ef]" aria-busy="true" />
              ) : draftOrders.length === 0 ? (
                <StatusBanner
                  tone="info"
                  title="Tidak ada pesanan Menunggu DP"
                  detail="Semua pesanan baru otomatis menerbitkan invoice saat dibuat di halaman Pesanan."
                />
              ) : (
                <div className="space-y-1.5">
                  <label
                    htmlFor="issue-order-select"
                    className="block text-xs font-bold text-[#21201c]"
                  >
                    Pilih Pesanan (Menunggu DP)
                  </label>
                  <select
                    id="issue-order-select"
                    value={selectedOrderIdToIssue}
                    disabled={isIssuingInvoice}
                    onChange={(e) => setSelectedOrderIdToIssue(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-sm text-[#21201c] focus:border-[#fbcc04] focus:outline-none focus:ring-2 focus:ring-[#fbcc04]"
                  >
                    {draftOrders.map((order) => (
                      <option key={order.id} value={order.id}>
                        {order.orderNumber} — {order.customerName} ({order.totalPortions} Box)
                        {order.invoice ? ` [${order.invoice.invoiceNumber}]` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex flex-col-reverse gap-2 border-t border-[#dad9d6] pt-3 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-[44px]"
                  disabled={isIssuingInvoice}
                  onClick={() => setIsIssueModalOpen(false)}
                >
                  Tutup
                </Button>
                {draftOrders.length > 0 ? (
                  <Button type="submit" className="min-h-[44px]" disabled={isIssuingInvoice}>
                    {isIssuingInvoice ? 'Memproses...' : 'Terbitkan / Buka Invoice'}
                  </Button>
                ) : null}
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function BillingPage() {
  return (
    <React.Suspense
      fallback={
        <StatusBanner
          tone="loading"
          title="Memuat halaman tagihan..."
          detail="Menyiapkan daftar invoice dan status pembayaran."
        />
      }
    >
      <BillingPageContent />
    </React.Suspense>
  );
}
