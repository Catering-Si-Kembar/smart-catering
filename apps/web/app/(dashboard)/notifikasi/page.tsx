'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Mail,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Send,
  Smartphone,
} from 'lucide-react';
import type {
  NotificationChannelValue,
  NotificationStatusValue,
  NotificationTypeValue,
  ReminderLogDto,
} from '@smart-catering/types';
import { formatProblemMessageId, normalizeApiError } from '@/lib/api/client';
import {
  REMINDER_CHANNEL_META,
  REMINDER_STATUS_META,
  REMINDER_TYPE_META,
  applyReadReminderUpdates,
  countFailedReminders,
  countUnreadReminders,
  formatProcessDueSummaryMessage,
  getAvailableReminderChannels,
  getAvailableReminderTypes,
  listReminders,
  markAllRemindersAsRead,
  markReminderAsRead,
  processDueReminders,
} from '@/lib/api/reminders';
import { formatTanggalWaktuIndonesia } from '@/lib/formatters';
import { useSession } from '@/components/shell/session-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { StatusBanner } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';

const PAGE_LIMIT = 20;

const STATUS_FILTER_OPTIONS: readonly {
  readonly key: 'ALL' | NotificationStatusValue;
  readonly label: string;
}[] = [
  { key: 'ALL', label: 'Semua Status' },
  { key: 'SENT', label: 'Terkirim' },
  { key: 'FAILED', label: 'Gagal Kirim' },
  { key: 'PENDING', label: 'Menunggu' },
];

function renderChannelIcon(channel: NotificationChannelValue) {
  if (channel === 'WHATSAPP') {
    return <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (channel === 'EMAIL') {
    return <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  return <Smartphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

function renderStatusIcon(status: NotificationStatusValue) {
  if (status === 'SENT') {
    return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (status === 'FAILED') {
    return <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  return <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

export default function NotificationsPage() {
  const { role, isOnline } = useSession();
  const isAdmin = role === 'ADMIN';

  const availableTypes = getAvailableReminderTypes(role);
  const availableChannels = getAvailableReminderChannels(role);

  const [items, setItems] = useState<readonly ReminderLogDto[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  const [typeFilter, setTypeFilter] = useState<'ALL' | NotificationTypeValue>('ALL');
  const [channelFilter, setChannelFilter] = useState<'ALL' | NotificationChannelValue>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | NotificationStatusValue>('ALL');
  const [unreadOnly, setUnreadOnly] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [markingIds, setMarkingIds] = useState<readonly string[]>([]);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [isProcessingDue, setIsProcessingDue] = useState(false);
  const [processingMode, setProcessingMode] = useState<'retry' | 'all' | null>(null);

  const [feedback, setFeedback] = useState<{
    readonly tone: 'success' | 'warning' | 'error';
    readonly title: string;
    readonly detail: string;
  } | null>(null);

  const triggerReload = useCallback(() => {
    setReloadTick((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const fetchReminders = async () => {
      setIsLoading(true);
      setListError(null);

      try {
        const result = await listReminders({
          page,
          limit: PAGE_LIMIT,
          ...(typeFilter !== 'ALL' ? { type: typeFilter } : {}),
          ...(isAdmin && channelFilter !== 'ALL' ? { channel: channelFilter } : {}),
          ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
          ...(unreadOnly ? { unreadOnly: true } : {}),
        });

        if (cancelled) {
          return;
        }

        setItems(result.items);
        setTotalPages(Math.max(1, result.pagination.totalPages));
        setTotalItems(result.pagination.total);
      } catch (error) {
        if (cancelled) {
          return;
        }
        const problem = normalizeApiError(error, '/api/v1/reminders');
        setListError(formatProblemMessageId(problem));
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void fetchReminders();

    return () => {
      cancelled = true;
    };
  }, [page, typeFilter, channelFilter, statusFilter, unreadOnly, isAdmin, reloadTick]);

  const unreadItems = items.filter((item) => !item.isRead);
  const unreadCount = countUnreadReminders(items);
  const failedCount = countFailedReminders(items);

  const handleMarkAsRead = async (id: string) => {
    if (markingIds.includes(id) || isMarkingAll || !isOnline) {
      return;
    }

    setMarkingIds((prev) => [...prev, id]);
    setFeedback(null);

    try {
      const updated = await markReminderAsRead(id);
      setItems((prev) => {
        const next = applyReadReminderUpdates(prev, [updated]);
        return unreadOnly ? next.filter((entry) => !entry.isRead) : next;
      });
      if (unreadOnly) {
        setTotalItems((prev) => Math.max(0, prev - 1));
      }
    } catch (error) {
      const problem = normalizeApiError(error, `/api/v1/reminders/${id}/read`);
      setFeedback({
        tone: 'error',
        title: 'Gagal menandai pengingat telah dibaca',
        detail: formatProblemMessageId(problem),
      });
    } finally {
      setMarkingIds((prev) => prev.filter((itemId) => itemId !== id));
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadItems.length === 0 || isMarkingAll || !isOnline) {
      return;
    }

    setIsMarkingAll(true);
    setFeedback(null);

    try {
      const result = await markAllRemindersAsRead(unreadItems.map((item) => item.id));
      if (result.updated.length > 0) {
        setItems((prev) => {
          const next = applyReadReminderUpdates(prev, result.updated);
          return unreadOnly ? next.filter((entry) => !entry.isRead) : next;
        });
        if (unreadOnly) {
          setTotalItems((prev) => Math.max(0, prev - result.updated.length));
        }
      }

      if (result.failedIds.length > 0) {
        setFeedback({
          tone: 'warning',
          title: 'Sebagian pengingat gagal diperbarui',
          detail: `${result.updated.length} pengingat berhasil ditandai dibaca, tetapi ${result.failedIds.length} pengingat gagal diperbarui. Silakan coba lagi.`,
        });
      } else {
        setFeedback({
          tone: 'success',
          title: 'Semua pengingat di halaman ini telah ditandai dibaca',
          detail: `${result.updated.length} pengingat diperbarui.`,
        });
      }
    } catch (error) {
      const problem = normalizeApiError(error, '/api/v1/reminders');
      setFeedback({
        tone: 'error',
        title: 'Gagal menandai semua pengingat',
        detail: formatProblemMessageId(problem),
      });
    } finally {
      setIsMarkingAll(false);
    }
  };

  const handleProcessDue = async (retryFailedOnly: boolean) => {
    if (!isAdmin || isProcessingDue || !isOnline) {
      return;
    }

    setIsProcessingDue(true);
    setProcessingMode(retryFailedOnly ? 'retry' : 'all');
    setFeedback(null);

    try {
      const summary = await processDueReminders({ retryFailedOnly });
      const hasFailures = summary.counts.failed > 0;
      setFeedback({
        tone: hasFailures ? 'warning' : 'success',
        title: retryFailedOnly
          ? 'Kirim ulang notifikasi gagal selesai'
          : 'Pemeriksaan pengingat jatuh tempo selesai',
        detail: formatProcessDueSummaryMessage(summary),
      });
      triggerReload();
    } catch (error) {
      const problem = normalizeApiError(error, '/api/v1/reminders/process-due');
      setFeedback({
        tone: 'error',
        title: retryFailedOnly
          ? 'Gagal mengirim ulang notifikasi'
          : 'Gagal memproses pengingat jatuh tempo',
        detail: formatProblemMessageId(problem),
      });
    } finally {
      setIsProcessingDue(false);
      setProcessingMode(null);
    }
  };

  const resetFilters = () => {
    setTypeFilter('ALL');
    setChannelFilter('ALL');
    setStatusFilter('ALL');
    setUnreadOnly(false);
    setPage(1);
  };

  const hasActiveFilters =
    typeFilter !== 'ALL' || channelFilter !== 'ALL' || statusFilter !== 'ALL' || unreadOnly;

  return (
    <div className="min-w-0 space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-[#21201c]">
            Pengingat Operasional
          </h1>
          <p className="mt-1 text-base text-[#63635e]">
            {isAdmin
              ? 'Notifikasi otomatis jadwal H-1, saran belanja bahan, pengingat DP, dan ringkasan keuangan di seluruh kanal pengiriman.'
              : 'Notifikasi otomatis jadwal H-1 dan saran belanja bahan baku dapur untuk akun staf Anda.'}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          <Button
            type="button"
            variant="outline"
            onClick={triggerReload}
            disabled={isLoading}
            className="min-h-[44px] gap-2 border-[#dad9d6] bg-white"
          >
            <RefreshCw className={cn('h-4 w-4', isLoading && 'animate-spin')} aria-hidden="true" />
            <span>Muat Ulang</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={() => void handleMarkAllRead()}
            disabled={unreadCount === 0 || isMarkingAll || !isOnline}
            className="min-h-[44px] gap-2 border-[#dad9d6] bg-white"
          >
            {isMarkingAll ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCheck className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Tandai Semua Dibaca{unreadCount > 0 ? ` (${unreadCount})` : ''}</span>
          </Button>

          {isAdmin ? (
            <Button
              type="button"
              onClick={() => void handleProcessDue(false)}
              disabled={isProcessingDue || !isOnline}
              className="min-h-[44px] gap-2"
            >
              {isProcessingDue && processingMode === 'all' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Proses Pengingat</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Admin Failed Delivery Banner with Manual Retry */}
      {isAdmin && failedCount > 0 ? (
        <StatusBanner
          tone="warning"
          title={`Terdapat ${failedCount} notifikasi gagal kirim pada daftar ini`}
          detail="Gunakan tombol kirim ulang manual untuk mencoba kembali pengiriman notifikasi yang gagal."
          actionLabel={
            isProcessingDue && processingMode === 'retry'
              ? 'Mengirim Ulang...'
              : 'Kirim Ulang Gagal'
          }
          onAction={() => void handleProcessDue(true)}
        />
      ) : null}

      {/* Feedback Banner */}
      {feedback ? (
        <StatusBanner tone={feedback.tone} title={feedback.title} detail={feedback.detail} />
      ) : null}

      {/* Error Banner */}
      {listError ? (
        <StatusBanner
          tone="error"
          title="Gagal memuat daftar pengingat"
          detail={listError}
          actionLabel="Coba Lagi"
          onAction={triggerReload}
        />
      ) : null}

      {/* Filters Card */}
      <Card className="border-[#dad9d6]">
        <CardContent className="space-y-4 p-4 sm:p-5">
          {/* Type Filter Pills */}
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[#63635e]">
              Kategori Pengingat
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={typeFilter === 'ALL'}
                onClick={() => {
                  setTypeFilter('ALL');
                  setPage(1);
                }}
                className={cn(
                  'min-h-[40px] rounded-lg border px-3 py-1.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fbcc04]',
                  typeFilter === 'ALL'
                    ? 'border-[#9e1b32] bg-[#fdf2f4] text-[#8e182d]'
                    : 'border-[#dad9d6] bg-white text-[#63635e] hover:bg-[#f9f9f8] hover:text-[#21201c]',
                )}
              >
                Semua Kategori
              </button>
              {availableTypes.map((typeKey) => {
                const meta = REMINDER_TYPE_META[typeKey];
                const selected = typeFilter === typeKey;
                return (
                  <button
                    key={typeKey}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setTypeFilter(typeKey);
                      setPage(1);
                    }}
                    className={cn(
                      'min-h-[40px] rounded-lg border px-3 py-1.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fbcc04]',
                      selected
                        ? 'border-[#9e1b32] bg-[#fdf2f4] text-[#8e182d]'
                        : 'border-[#dad9d6] bg-white text-[#63635e] hover:bg-[#f9f9f8] hover:text-[#21201c]',
                    )}
                  >
                    {meta.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Secondary Filters Row */}
          <div className="grid grid-cols-1 gap-3 border-t border-[#dad9d6] pt-3 sm:grid-cols-2 lg:grid-cols-3">
            {isAdmin ? (
              <div className="min-w-0 space-y-1">
                <label
                  htmlFor="reminder-channel-filter"
                  className="block text-xs font-bold text-[#63635e]"
                >
                  Kanal Pengiriman
                </label>
                <select
                  id="reminder-channel-filter"
                  value={channelFilter}
                  onChange={(event) => {
                    setChannelFilter(event.target.value as 'ALL' | NotificationChannelValue);
                    setPage(1);
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-sm font-medium text-[#21201c] focus:border-[#21201c] focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="ALL">Semua Kanal</option>
                  {availableChannels.map((ch) => (
                    <option key={ch} value={ch}>
                      {REMINDER_CHANNEL_META[ch].label}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="min-w-0 space-y-1">
              <label
                htmlFor="reminder-status-filter"
                className="block text-xs font-bold text-[#63635e]"
              >
                Status Pengiriman
              </label>
              <select
                id="reminder-status-filter"
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value as 'ALL' | NotificationStatusValue);
                  setPage(1);
                }}
                className="min-h-[44px] w-full rounded-lg border border-[#dad9d6] bg-white px-3 text-sm font-medium text-[#21201c] focus:border-[#21201c] focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {STATUS_FILTER_OPTIONS.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <label
                htmlFor="reminder-unread-only"
                className="inline-flex min-h-[44px] flex-1 items-center gap-2.5 rounded-lg border border-[#dad9d6] bg-[#f9f9f8] px-3 py-2 text-sm font-semibold text-[#21201c]"
              >
                <input
                  id="reminder-unread-only"
                  type="checkbox"
                  checked={unreadOnly}
                  onChange={(event) => {
                    setUnreadOnly(event.target.checked);
                    setPage(1);
                  }}
                  className="h-4 w-4 rounded border-[#dad9d6] accent-[#9e1b32]"
                />
                <span>Belum dibaca saja</span>
              </label>

              {hasActiveFilters ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={resetFilters}
                  className="min-h-[44px] shrink-0 text-xs font-bold text-[#9e1b32] hover:bg-[#fdf2f4]"
                >
                  Reset Filter
                </Button>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary & Loading / Empty States */}
      {isLoading ? (
        <StatusBanner
          tone="loading"
          title="Memuat pengingat operasional..."
          detail="Mengambil data notifikasi terbaru dari server."
        />
      ) : null}

      {!isLoading && !listError && items.length === 0 ? (
        <StatusBanner
          tone="info"
          title={
            hasActiveFilters
              ? 'Tidak ada pengingat yang cocok dengan filter'
              : 'Belum ada pengingat operasional'
          }
          detail={
            hasActiveFilters
              ? 'Ubah atau reset filter kategori, kanal, maupun status untuk melihat pengingat lainnya.'
              : 'Semua pengingat jadwal H-1, belanja bahan, dan tagihan akan muncul di sini saat tersedia.'
          }
          {...(hasActiveFilters ? { actionLabel: 'Reset Filter', onAction: resetFilters } : {})}
        />
      ) : null}

      {!isLoading && !listError && items.length > 0 && unreadCount === 0 && !unreadOnly ? (
        <StatusBanner
          tone="success"
          title="Semua pengingat pada halaman ini sudah dibaca"
          detail={`Menampilkan ${items.length} dari ${totalItems} total pengingat.`}
        />
      ) : null}

      {/* Reminders List */}
      {!isLoading && items.length > 0 ? (
        <div className="space-y-3" aria-live="polite" aria-label="Daftar pengingat operasional">
          {items.map((item) => {
            const typeMeta = REMINDER_TYPE_META[item.type];
            const channelMeta = REMINDER_CHANNEL_META[item.channel];
            const statusMeta = REMINDER_STATUS_META[item.status];
            const isMarking = markingIds.includes(item.id);
            const timestampLabel = formatTanggalWaktuIndonesia(item.sentAt ?? item.createdAt);

            return (
              <Card
                key={item.id}
                className={cn(
                  'min-w-0 transition-colors',
                  item.status === 'FAILED'
                    ? 'border-[#fecaca] bg-[#fffafa]'
                    : item.isRead
                      ? 'border-[#dad9d6] bg-[#f9f9f8]'
                      : 'border-[#fbcc04] bg-white shadow-xs',
                )}
              >
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Bell
                        className={cn(
                          'h-4 w-4 shrink-0',
                          item.status === 'FAILED'
                            ? 'text-[#b91c1c]'
                            : item.isRead
                              ? 'text-[#82827c]'
                              : 'text-[#9e1b32]',
                        )}
                        aria-hidden="true"
                      />

                      <Badge
                        variant="outline"
                        className={cn('text-xs font-bold', typeMeta.badgeClass)}
                      >
                        {typeMeta.label}
                      </Badge>

                      <Badge
                        variant="outline"
                        className={cn('gap-1 text-xs font-semibold', channelMeta.badgeClass)}
                      >
                        {renderChannelIcon(item.channel)}
                        <span>{channelMeta.label}</span>
                      </Badge>

                      <Badge
                        variant="outline"
                        className={cn('gap-1 text-xs font-bold', statusMeta.badgeClass)}
                      >
                        {renderStatusIcon(item.status)}
                        <span>{statusMeta.label}</span>
                      </Badge>

                      {!item.isRead ? (
                        <Badge className="bg-primary text-xs font-bold text-primary-foreground">
                          Baru
                        </Badge>
                      ) : null}

                      <span className="text-xs font-medium text-[#63635e]">{timestampLabel}</span>
                    </div>

                    <h2 className="break-words text-base font-bold text-[#21201c]">{item.title}</h2>
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[#63635e]">
                      {item.message}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#63635e]">
                      {isAdmin && item.channel !== 'IN_APP' && item.recipient ? (
                        <span className="break-all">
                          Tujuan: <strong className="text-[#21201c]">{item.recipient}</strong>
                        </span>
                      ) : null}

                      {item.isRead && item.readAt ? (
                        <span>Dibaca pada {formatTanggalWaktuIndonesia(item.readAt)}</span>
                      ) : null}

                      {item.retryCount > 0 ? (
                        <span>Percobaan pengiriman: {item.retryCount}x</span>
                      ) : null}
                    </div>

                    {item.status === 'FAILED' && item.lastError ? (
                      <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-xs text-[#991b1b]">
                        <span className="font-bold">Catatan kendala: </span>
                        <span className="break-words font-mono text-[11px]">{item.lastError}</span>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                    {!item.isRead ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isMarking || isMarkingAll || !isOnline}
                        onClick={() => void handleMarkAsRead(item.id)}
                        className="min-h-[44px] w-full gap-1.5 border-[#dad9d6] bg-white sm:w-auto"
                      >
                        {isMarking ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <CheckCheck className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>{isMarking ? 'Menyimpan...' : 'Tandai Sudah Dibaca'}</span>
                      </Button>
                    ) : null}

                    {isAdmin && item.status === 'FAILED' ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isProcessingDue || !isOnline}
                        onClick={() => void handleProcessDue(true)}
                        className="min-h-[44px] w-full gap-1.5 border-[#fecaca] bg-white text-[#991b1b] hover:bg-[#fef2f2] sm:w-auto"
                      >
                        {isProcessingDue && processingMode === 'retry' ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>Coba Kirim Ulang</span>
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : null}

      {/* Pagination */}
      {!isLoading && totalPages > 1 ? (
        <div className="flex flex-col gap-3 rounded-xl border border-[#dad9d6] bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-[#63635e]">
            Halaman <strong className="text-[#21201c]">{page}</strong> dari{' '}
            <strong className="text-[#21201c]">{totalPages}</strong> ({totalItems} pengingat)
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              className="min-h-[44px] flex-1 gap-1 border-[#dad9d6] bg-white sm:flex-initial"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              <span>Sebelumnya</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={page >= totalPages}
              onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
              className="min-h-[44px] flex-1 gap-1 border-[#dad9d6] bg-white sm:flex-initial"
            >
              <span>Berikutnya</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
