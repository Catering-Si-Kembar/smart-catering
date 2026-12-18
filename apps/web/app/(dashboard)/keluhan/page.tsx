'use client';

import * as React from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Flag,
  Globe,
  Loader2,
  MessageCircle,
  MessageSquareWarning,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { formatProblemMessageId, normalizeApiError } from '@/lib/api/client';
import {
  COMPLAINT_CATEGORY_META,
  COMPLAINT_STATUS_META,
  listAdminComplaints,
  updateAdminComplaint,
  type AdminComplaintCountsDto,
  type AdminComplaintTicketDto,
  type ComplaintCategoryValue,
  type ComplaintStatusValue,
} from '@/lib/api/complaints';
import { buildAdminReplyWhatsAppDraft, buildCustomerReplyWhatsAppUrl } from '@/lib/chat-handoff';
import { formatTanggalWaktuIndonesia } from '@/lib/formatters';
import { RestrictedNotice } from '@/components/shell/restricted-notice';
import { useSession } from '@/components/shell/session-context';
import { StatusBanner } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';

const PAGE_LIMIT = 15;

const EMPTY_COUNTS: AdminComplaintCountsDto = {
  all: 0,
  open: 0,
  inReview: 0,
  resolved: 0,
  closed: 0,
  priority: 0,
};

const STATUS_TABS: readonly {
  readonly id: 'ALL' | ComplaintStatusValue;
  readonly label: string;
  readonly countKey: keyof AdminComplaintCountsDto;
}[] = [
  { id: 'ALL', label: 'Semua', countKey: 'all' },
  { id: 'OPEN', label: 'Terbuka', countKey: 'open' },
  { id: 'IN_REVIEW', label: 'Ditinjau', countKey: 'inReview' },
  { id: 'RESOLVED', label: 'Selesai', countKey: 'resolved' },
  { id: 'CLOSED', label: 'Ditutup', countKey: 'closed' },
];

const STATUS_ACTIONS: readonly ComplaintStatusValue[] = ['OPEN', 'IN_REVIEW', 'RESOLVED', 'CLOSED'];

const CATEGORY_OPTIONS: readonly {
  readonly value: '' | ComplaintCategoryValue;
  readonly label: string;
}[] = [
  { value: '', label: 'Semua kategori' },
  { value: 'DELIVERY', label: 'Pengiriman' },
  { value: 'FOOD_QUALITY', label: 'Kualitas Makanan' },
  { value: 'PAYMENT', label: 'Pembayaran' },
  { value: 'GENERAL', label: 'Umum' },
];

const TACTILE_CARD_CLASS =
  'rounded-xl border border-transparent bg-white shadow-[0_0_0_1px_rgba(28,25,23,0.07),0_1px_2px_rgba(28,25,23,0.08),0_3px_4px_-2px_rgba(28,25,23,0.06)]';

const TACTILE_SECONDARY_BTN_CLASS =
  'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-transparent bg-white font-medium text-[#1c1917] shadow-[0_0_0_1px_rgba(28,25,23,0.09),0_1px_2px_rgba(28,25,23,0.09)] transition-[background-color,color,transform] duration-150 hover:bg-[#faf9f7] motion-safe:enabled:active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-50';

function ComplaintStatusPill({ status }: { readonly status: ComplaintStatusValue }) {
  const meta = COMPLAINT_STATUS_META[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium',
        meta.badgeClass,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', meta.dotClass)} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export default function ComplaintsPage() {
  const { role, isOnline } = useSession();

  const [statusFilter, setStatusFilter] = React.useState<'ALL' | ComplaintStatusValue>('ALL');
  const [categoryFilter, setCategoryFilter] = React.useState<'' | ComplaintCategoryValue>('');
  const [priorityOnly, setPriorityOnly] = React.useState(false);
  const [searchInput, setSearchInput] = React.useState('');
  const [appliedSearch, setAppliedSearch] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [reloadTick, setReloadTick] = React.useState(0);

  const [items, setItems] = React.useState<readonly AdminComplaintTicketDto[]>([]);
  const [counts, setCounts] = React.useState<AdminComplaintCountsDto>(EMPTY_COUNTS);
  const [totalItems, setTotalItems] = React.useState(0);
  const [totalPages, setTotalPages] = React.useState(1);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = React.useState(false);
  const [replyDraftOverrides, setReplyDraftOverrides] = React.useState<Record<string, string>>({});
  const [updatingStatus, setUpdatingStatus] = React.useState<ComplaintStatusValue | null>(null);
  const [updatingPriority, setUpdatingPriority] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const [copiedKey, setCopiedKey] = React.useState<'ticket' | 'reply' | null>(null);

  // Debounce search input cleanly so typing stays responsive
  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedSearch(searchInput.trim());
      setPage(1);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  React.useEffect(() => {
    if (role !== 'ADMIN') return;
    let cancelled = false;

    async function loadComplaints() {
      setIsLoading(true);
      setLoadError(null);
      try {
        const result = await listAdminComplaints({
          page,
          limit: PAGE_LIMIT,
          ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
          ...(categoryFilter ? { category: categoryFilter } : {}),
          ...(priorityOnly ? { needsAttention: true } : {}),
          ...(appliedSearch ? { search: appliedSearch } : {}),
          includeSynthetic: true,
        });
        if (cancelled) return;
        setItems(result.items);
        setCounts(result.counts);
        setTotalItems(result.pagination.total);
        setTotalPages(Math.max(1, result.pagination.totalPages));
        setSelectedId((prev) => {
          if (prev && result.items.some((item) => item.id === prev)) {
            return prev;
          }
          return result.items[0]?.id ?? null;
        });
      } catch (error) {
        if (cancelled) return;
        setLoadError(formatProblemMessageId(normalizeApiError(error, '/api/v1/complaints')));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    void loadComplaints();
    return () => {
      cancelled = true;
    };
  }, [appliedSearch, categoryFilter, page, priorityOnly, reloadTick, role, statusFilter]);

  const selectedTicket = React.useMemo(
    () => items.find((item) => item.id === selectedId) ?? null,
    [items, selectedId],
  );

  React.useEffect(() => {
    if (!mobileDetailOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileDetailOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileDetailOpen]);

  if (role !== 'ADMIN') {
    return <RestrictedNotice featureName="Manajemen Keluhan Pelanggan" />;
  }

  const handleCopyText = (key: 'ticket' | 'reply', text: string) => {
    setCopiedKey(key);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {
        setCopiedKey(null);
      });
    }
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1800);
  };

  const handleStatusChange = async (
    ticket: AdminComplaintTicketDto,
    nextStatus: ComplaintStatusValue,
  ) => {
    if (ticket.status === nextStatus || updatingStatus !== null || !isOnline) return;
    setUpdatingStatus(nextStatus);
    setActionError(null);
    try {
      const updated = await updateAdminComplaint(ticket.id, { status: nextStatus });
      setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setReloadTick((prev) => prev + 1);
    } catch (error) {
      setActionError(
        formatProblemMessageId(normalizeApiError(error, `/api/v1/complaints/${ticket.id}`)),
      );
    } finally {
      setUpdatingStatus(null);
    }
  };

  const handleTogglePriority = async (ticket: AdminComplaintTicketDto) => {
    if (updatingPriority || !isOnline) return;
    setUpdatingPriority(true);
    setActionError(null);
    try {
      const updated = await updateAdminComplaint(ticket.id, {
        needsAttention: !ticket.needsAttention,
      });
      setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setReloadTick((prev) => prev + 1);
    } catch (error) {
      setActionError(
        formatProblemMessageId(normalizeApiError(error, `/api/v1/complaints/${ticket.id}`)),
      );
    } finally {
      setUpdatingPriority(false);
    }
  };

  const hasActiveFilter =
    statusFilter !== 'ALL' || categoryFilter !== '' || priorityOnly || appliedSearch.length > 0;

  const resetFilters = () => {
    setStatusFilter('ALL');
    setCategoryFilter('');
    setPriorityOnly(false);
    setSearchInput('');
    setAppliedSearch('');
    setPage(1);
  };

  const renderDetailPanel = (ticket: AdminComplaintTicketDto, isSheet = false) => {
    const activeReplyDraft = replyDraftOverrides[ticket.id] ?? buildAdminReplyWhatsAppDraft(ticket);
    const waReplyUrl = buildCustomerReplyWhatsAppUrl(ticket.customerPhone, activeReplyDraft);
    const categoryLabel = COMPLAINT_CATEGORY_META[ticket.category]?.label ?? ticket.category;
    const isWhatsAppChannel = ticket.channel.toUpperCase() === 'WHATSAPP';

    return (
      <div className={cn('space-y-4', isSheet ? '' : 'p-5')}>
        {/* Ticket Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopyText('ticket', ticket.ticketNumber)}
                aria-label={`Salin nomor tiket ${ticket.ticketNumber}`}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-[#f4f1ec] px-2 py-0.5 font-mono text-xs font-semibold text-[#1c1917] transition-colors hover:bg-[#eae5dd]"
              >
                <span>{ticket.ticketNumber}</span>
                {copiedKey === 'ticket' ? (
                  <Check className="h-3 w-3 text-[#15803d]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3 text-[#78716c]" aria-hidden="true" />
                )}
              </button>
              <ComplaintStatusPill status={ticket.status} />
              {ticket.needsAttention ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#fef2f2] px-2 py-0.5 text-[11px] font-medium text-[#991b1b] ring-1 ring-[#991b1b]/15">
                  <Flag className="h-2.5 w-2.5" aria-hidden="true" />
                  Prioritas
                </span>
              ) : null}
            </div>
            <h2 className="text-base font-semibold leading-6 text-[#1c1917]">
              {ticket.customerName}
            </h2>
            <p className="text-xs text-[#78716c]">
              Masuk {formatTanggalWaktuIndonesia(ticket.createdAt)}
            </p>
          </div>

          {isSheet ? (
            <button
              type="button"
              onClick={() => setMobileDetailOpen(false)}
              aria-label="Tutup detail keluhan"
              className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#57534e] hover:bg-[#f3f1ed]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Complaint Summary Well */}
        <div className="rounded-xl bg-[#f7f5f0] p-3.5">
          <p className="mb-1 text-[11px] font-medium text-[#78716c]">Ringkasan keluhan</p>
          <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-[#1c1917]">
            {ticket.summary}
          </p>
        </div>

        {/* Compact Structured Metadata */}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-y border-[#ece8e0] py-3 text-xs">
          <div>
            <dt className="text-[#78716c]">Kategori</dt>
            <dd className="mt-0.5 font-medium text-[#1c1917]">{categoryLabel}</dd>
          </div>
          <div>
            <dt className="text-[#78716c]">Kanal masuk</dt>
            <dd className="mt-0.5 inline-flex items-center gap-1 font-medium text-[#1c1917]">
              {isWhatsAppChannel ? (
                <MessageCircle className="h-3.5 w-3.5 text-[#15803d]" aria-hidden="true" />
              ) : (
                <Globe className="h-3.5 w-3.5 text-[#57534e]" aria-hidden="true" />
              )}
              <span>{isWhatsAppChannel ? 'WhatsApp' : 'Web /tanya'}</span>
            </dd>
          </div>
          <div>
            <dt className="text-[#78716c]">Nomor pesanan</dt>
            <dd className="mt-0.5 font-mono font-medium text-[#1c1917]">
              {ticket.orderNumber ?? '–'}
            </dd>
          </div>
          <div>
            <dt className="text-[#78716c]">WhatsApp pelanggan</dt>
            <dd className="mt-0.5 font-mono font-medium text-[#1c1917]">
              {ticket.customerPhone ?? '–'}
            </dd>
          </div>
        </dl>

        {/* Status Transition Controls */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#57534e]">Status penanganan</p>
            <button
              type="button"
              disabled={updatingPriority || !isOnline}
              onClick={() => void handleTogglePriority(ticket)}
              className={cn(
                'inline-flex min-h-[30px] cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium transition-colors disabled:opacity-50',
                ticket.needsAttention
                  ? 'bg-[#fef2f2] text-[#991b1b] ring-1 ring-[#991b1b]/20 hover:bg-[#fee2e2]'
                  : 'bg-[#f4f1ec] text-[#57534e] hover:bg-[#eae5dd] hover:text-[#1c1917]',
              )}
            >
              {updatingPriority ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <Flag className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{ticket.needsAttention ? 'Prioritas aktif' : 'Tandai prioritas'}</span>
            </button>
          </div>

          <div
            role="group"
            aria-label="Ubah status tiket keluhan"
            className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
          >
            {STATUS_ACTIONS.map((statusOption) => {
              const isCurrent = ticket.status === statusOption;
              const isBusy = updatingStatus === statusOption;
              return (
                <button
                  key={statusOption}
                  type="button"
                  disabled={updatingStatus !== null || !isOnline}
                  aria-pressed={isCurrent}
                  onClick={() => void handleStatusChange(ticket, statusOption)}
                  className={cn(
                    'inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-[background-color,color,transform] duration-150 motion-safe:enabled:active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-60',
                    isCurrent
                      ? 'bg-[#1c1917] text-white shadow-[0_1px_2px_rgba(28,25,23,0.2)]'
                      : 'border border-transparent bg-white text-[#302b25] shadow-[0_0_0_1px_rgba(28,25,23,0.09),0_1px_2px_rgba(28,25,23,0.08)] hover:bg-[#faf9f7]',
                  )}
                >
                  {isBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  <span>{COMPLAINT_STATUS_META[statusOption].label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {actionError ? (
          <StatusBanner tone="error" title="Gagal memperbarui tiket" detail={actionError} />
        ) : null}

        {/* Reply to Customer via WhatsApp */}
        <div className="space-y-2 border-t border-[#ece8e0] pt-3.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`reply-draft-${ticket.id}`}
              className="text-xs font-medium text-[#302b25]"
            >
              Draf balasan pelanggan
            </label>
            <button
              type="button"
              onClick={() => handleCopyText('reply', activeReplyDraft)}
              className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-[#57534e] transition-colors hover:text-[#1c1917]"
            >
              {copiedKey === 'reply' ? (
                <>
                  <Check className="h-3 w-3 text-[#15803d]" aria-hidden="true" />
                  <span className="text-[#15803d]">Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>Salin teks</span>
                </>
              )}
            </button>
          </div>

          <textarea
            id={`reply-draft-${ticket.id}`}
            rows={5}
            value={activeReplyDraft}
            onChange={(event) => {
              const nextValue = event.target.value;
              setReplyDraftOverrides((prev) => ({ ...prev, [ticket.id]: nextValue }));
            }}
            className="w-full rounded-xl bg-[#f5f2ed] px-3 py-2.5 text-[13px] leading-relaxed text-[#1c1917] transition-colors focus:bg-[#efebe4] focus:outline-none focus:ring-2 focus:ring-[#991b1b]/40"
          />

          {waReplyUrl ? (
            <a
              href={waReplyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#15803d] px-4 text-xs font-semibold text-white shadow-[0_1px_2px_rgba(28,25,23,0.16)] transition-[background-color,transform] duration-150 hover:bg-[#166534] motion-safe:active:scale-[0.96]"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              <span>Balas via WhatsApp</span>
              <ExternalLink className="h-3.5 w-3.5 opacity-85" aria-hidden="true" />
            </a>
          ) : (
            <div className="flex items-start gap-2 rounded-xl bg-[#faf7f2] px-3 py-2.5 text-xs text-[#635a4f]">
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#92400e]"
                aria-hidden="true"
              />
              <p className="leading-relaxed">
                Nomor WhatsApp pelanggan belum tercatat pada tiket ini (laporan dari tamu web).
                Salin draf di atas bila pelanggan menghubungi lewat WhatsApp Admin.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6">
      {/* Page Header: Title Left, Single Utility Action Right */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-[#1c1917] sm:text-2xl">
            Keluhan Pelanggan
          </h1>
          <p className="text-[13.5px] leading-5 text-[#57534e]">
            Pantau tiket yang masuk dari Customer Service web dan WhatsApp, balas pelanggan, lalu
            perbarui status penyelesaiannya.
          </p>
        </div>

        <button
          type="button"
          disabled={isLoading || !isOnline}
          onClick={() => setReloadTick((prev) => prev + 1)}
          className={cn(TACTILE_SECONDARY_BTN_CLASS, 'min-h-[42px] px-3.5 text-xs sm:min-h-[36px]')}
        >
          <RefreshCw
            className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')}
            aria-hidden="true"
          />
          <span>Muat ulang</span>
        </button>
      </div>

      {/* Filter Bar: Segmented Status Pills + Search Well + Category Select */}
      <div className="space-y-3">
        <div
          role="tablist"
          aria-label="Filter status keluhan"
          className="flex flex-wrap items-center gap-1.5"
        >
          {STATUS_TABS.map((tab) => {
            const isSelected = statusFilter === tab.id;
            const count = counts[tab.countKey];
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setStatusFilter(tab.id);
                  setPage(1);
                }}
                className={cn(
                  'inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-[background-color,color,transform] duration-150 motion-safe:enabled:active:scale-[0.96]',
                  isSelected
                    ? 'bg-[#1c1917] text-white shadow-[0_1px_2px_rgba(28,25,23,0.18)]'
                    : 'bg-white text-[#57534e] shadow-[0_0_0_1px_rgba(28,25,23,0.08),0_1px_2px_rgba(28,25,23,0.06)] hover:text-[#1c1917]',
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'tabular-nums text-[11px]',
                    isSelected ? 'text-white/80' : 'text-[#8c8379]',
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            aria-pressed={priorityOnly}
            onClick={() => {
              setPriorityOnly((prev) => !prev);
              setPage(1);
            }}
            className={cn(
              'inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-[background-color,color,transform] duration-150 motion-safe:enabled:active:scale-[0.96]',
              priorityOnly
                ? 'bg-[#fef2f2] text-[#991b1b] ring-1 ring-[#991b1b]/30'
                : 'bg-white text-[#57534e] shadow-[0_0_0_1px_rgba(28,25,23,0.08),0_1px_2px_rgba(28,25,23,0.06)] hover:text-[#991b1b]',
            )}
          >
            <Flag className="h-3 w-3" aria-hidden="true" />
            <span>Prioritas</span>
            <span className="tabular-nums text-[11px]">{counts.priority}</span>
          </button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8c8379]"
              aria-hidden="true"
            />
            <label htmlFor="complaints-search" className="sr-only">
              Cari nomor tiket, nama pelanggan, nomor pesanan, atau isi keluhan
            </label>
            <input
              id="complaints-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Cari nomor tiket CMP-, nama pelanggan, nomor pesanan, atau ringkasan…"
              className="min-h-[42px] w-full rounded-xl bg-[#f3f0ea] pl-9 pr-3 text-sm text-[#1c1917] placeholder:text-[#8c8379] transition-colors focus:bg-[#ece7df] focus:outline-none focus:ring-2 focus:ring-[#991b1b]/35 sm:min-h-[38px] sm:text-[13px]"
            />
          </div>

          <select
            aria-label="Filter kategori keluhan"
            value={categoryFilter}
            onChange={(event) => {
              setCategoryFilter(event.target.value as '' | ComplaintCategoryValue);
              setPage(1);
            }}
            className="min-h-[42px] rounded-xl bg-[#f3f0ea] px-3 text-sm font-medium text-[#1c1917] focus:bg-[#ece7df] focus:outline-none focus:ring-2 focus:ring-[#991b1b]/35 sm:min-h-[38px] sm:w-48 sm:text-[13px]"
          >
            {CATEGORY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>

          {hasActiveFilter ? (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex min-h-[38px] cursor-pointer items-center justify-center rounded-xl px-3 text-xs font-medium text-[#991b1b] transition-colors hover:bg-[#fef2f2]"
            >
              Reset filter
            </button>
          ) : null}
        </div>
      </div>

      {/* Error State */}
      {loadError ? (
        <StatusBanner
          tone="error"
          title="Gagal memuat daftar keluhan"
          detail={loadError}
          actionLabel="Coba lagi"
          onAction={() => setReloadTick((prev) => prev + 1)}
        />
      ) : null}

      {/* Main Master-Detail Workspace */}
      {isLoading && items.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_400px]" aria-busy="true">
          <div className={cn(TACTILE_CARD_CLASS, 'divide-y divide-[#ece8e0] p-2')}>
            {[1, 2, 3, 4].map((key) => (
              <div key={key} className="space-y-2 p-3.5">
                <div className="h-4 w-40 animate-pulse rounded bg-[#efece6]" />
                <div className="h-3.5 w-3/4 animate-pulse rounded bg-[#f4f1ec]" />
              </div>
            ))}
          </div>
          <div className={cn(TACTILE_CARD_CLASS, 'hidden h-96 animate-pulse lg:block')} />
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[#f6f3ee] px-6 py-14 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#78716c] shadow-[0_0_0_1px_rgba(28,25,23,0.07),0_1px_2px_rgba(28,25,23,0.08)]">
            <MessageSquareWarning className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-[#1c1917]">
            {hasActiveFilter
              ? 'Tidak ada tiket keluhan yang cocok dengan filter ini'
              : 'Belum ada tiket keluhan masuk'}
          </p>
          <p className="mt-1 max-w-md text-[13px] leading-5 text-[#635a4f]">
            {hasActiveFilter
              ? 'Coba ubah filter status, kategori, atau kata kunci pencarian untuk melihat tiket lain.'
              : 'Setiap laporan kendala yang dikonfirmasi pelanggan melalui Customer Service web (/tanya) atau WhatsApp akan otomatis muncul di sini.'}
          </p>
          {hasActiveFilter ? (
            <button
              type="button"
              onClick={resetFilters}
              className={cn(TACTILE_SECONDARY_BTN_CLASS, 'mt-4 min-h-[38px] px-4 text-xs')}
            >
              Tampilkan semua tiket
            </button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
            {/* Raised Ticket List Surface */}
            <div className={cn(TACTILE_CARD_CLASS, 'overflow-hidden')}>
              <ul className="divide-y divide-[#ece8e0]" role="list">
                {items.map((ticket) => {
                  const isSelected = ticket.id === selectedTicket?.id;
                  const categoryLabel =
                    COMPLAINT_CATEGORY_META[ticket.category]?.label ?? ticket.category;
                  const isWhatsApp = ticket.channel.toUpperCase() === 'WHATSAPP';

                  return (
                    <li key={ticket.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(ticket.id);
                          setActionError(null);
                          setCopiedKey(null);
                          setMobileDetailOpen(true);
                        }}
                        aria-current={isSelected ? 'true' : undefined}
                        className={cn(
                          'flex w-full cursor-pointer flex-col gap-1.5 px-4 py-3.5 text-left transition-colors duration-150',
                          isSelected ? 'bg-[#faf7f2]' : 'bg-white hover:bg-[#fcfbf9]',
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-[#1c1917]">
                              {ticket.ticketNumber}
                            </span>
                            <ComplaintStatusPill status={ticket.status} />
                            {ticket.needsAttention ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#fef2f2] px-2 py-0.5 text-[10.5px] font-medium text-[#991b1b]">
                                <Flag className="h-2.5 w-2.5" aria-hidden="true" />
                                Prioritas
                              </span>
                            ) : null}
                            {ticket.isSynthetic ? (
                              <span className="rounded-full bg-[#f4f1ec] px-2 py-0.5 text-[10.5px] font-medium text-[#78716c]">
                                Simulasi
                              </span>
                            ) : null}
                          </div>

                          <span className="text-[11px] tabular-nums text-[#78716c]">
                            {formatTanggalWaktuIndonesia(ticket.createdAt)}
                          </span>
                        </div>

                        <p className="line-clamp-2 text-[13.5px] leading-5 text-[#1c1917]">
                          {ticket.summary}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#635a4f]">
                          <span className="font-medium text-[#302b25]">{ticket.customerName}</span>
                          <span>{categoryLabel}</span>
                          {ticket.orderNumber ? (
                            <span className="font-mono">{ticket.orderNumber}</span>
                          ) : null}
                          <span className="inline-flex items-center gap-1">
                            {isWhatsApp ? (
                              <MessageCircle
                                className="h-3 w-3 text-[#15803d]"
                                aria-hidden="true"
                              />
                            ) : (
                              <Globe className="h-3 w-3 text-[#78716c]" aria-hidden="true" />
                            )}
                            {isWhatsApp ? 'WhatsApp' : 'Web'}
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Desktop Sticky Detail & Reply Inspector */}
            <aside
              aria-label="Detail dan tindak lanjut tiket keluhan"
              className={cn(TACTILE_CARD_CLASS, 'hidden lg:sticky lg:top-6 lg:block')}
            >
              {selectedTicket ? renderDetailPanel(selectedTicket, false) : null}
            </aside>
          </div>

          {/* Pagination Outside Card (Tactile Design Rule) */}
          {totalPages > 1 ? (
            <div className="flex items-center justify-between gap-3 text-xs text-[#635a4f]">
              <span className="tabular-nums">
                Halaman {page} dari {totalPages} ({totalItems} tiket)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1 || isLoading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className={cn(TACTILE_SECONDARY_BTN_CLASS, 'min-h-[36px] px-3 text-xs')}
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sebelumnya</span>
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages || isLoading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className={cn(TACTILE_SECONDARY_BTN_CLASS, 'min-h-[36px] px-3 text-xs')}
                >
                  <span>Berikutnya</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Mobile Bottom Sheet for Selected Ticket Detail */}
      {mobileDetailOpen && selectedTicket ? (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/30 backdrop-blur-[2px] lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={`Detail tiket ${selectedTicket.ticketNumber}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setMobileDetailOpen(false);
            }
          }}
        >
          <div className="max-h-[88dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl bg-white px-5 pb-6 pt-3 shadow-[0_-4px_24px_rgba(28,25,23,0.18)]">
            <div className="mb-3 flex justify-center">
              <button
                type="button"
                onClick={() => setMobileDetailOpen(false)}
                aria-label="Tutup panel detail"
                className="flex h-6 w-16 cursor-pointer items-center justify-center"
              >
                <span className="h-1.5 w-9 rounded-full bg-[#d6d3cd]" />
              </button>
            </div>
            {renderDetailPanel(selectedTicket, true)}
          </div>
        </div>
      ) : null}
    </div>
  );
}
