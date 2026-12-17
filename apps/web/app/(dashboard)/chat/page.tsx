'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  Database,
  FileText,
  History,
  Loader2,
  Menu,
  MessageSquarePlus,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  User,
} from 'lucide-react';
import type { ChatSessionSummary } from '@smart-catering/types';
import {
  MAX_CHAT_MESSAGE_LENGTH,
  buildSourceMetadataDisplay,
  clearChatSessions,
  deleteChatSession,
  formatChatErrorFeedback,
  formatLatencyLabel,
  formatToolCalledLabel,
  historyEntriesToChatMessages,
  listChatSessionMessages,
  listChatSessions,
  mergeSessionAfterSend,
  sendInternalChatMessage,
  type ChatErrorFeedback,
  type ChatTimelineMessage,
} from '@/lib/api/chat';
import { formatTanggalWaktuIndonesia } from '@/lib/formatters';
import { useSession } from '@/components/shell/session-context';
import { ChatMarkdown } from '@/components/chat/chat-markdown';
import { ChatPendingConfirmationCard, ChatV2StatusBadges } from '@/components/chat/chat-v2-meta';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBanner } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';

const QUICK_PROMPTS = [
  'Berapa bahan untuk 100 box Ayam Goreng Lengkuas?',
  'Cek pesanan terbaru ada apa saja',
  'Apa aturan minimal DP katering?',
  'Jadwal pesanan besok apa saja?',
] as const;

const SESSION_PAGE_LIMIT = 25;
const MESSAGE_PAGE_LIMIT = 50;

export default function ChatPage() {
  const { isOnline } = useSession();

  const [sessions, setSessions] = useState<readonly ChatSessionSummary[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [sessionsError, setSessionsError] = useState<ChatErrorFeedback | null>(null);
  const [sessionsReloadTick, setSessionsReloadTick] = useState(0);
  const [mobileSessionsOpen, setMobileSessionsOpen] = useState(false);

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<readonly ChatTimelineMessage[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<ChatErrorFeedback | null>(null);

  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<ChatErrorFeedback | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);
  const [showFallbackNotice, setShowFallbackNotice] = useState(false);
  const [sessionStatusMessage, setSessionStatusMessage] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [isClearingAll, setIsClearingAll] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const historyRequestSeqRef = useRef(0);
  const hasAutoSelectedRef = useRef(false);
  const localMsgSeqRef = useRef(1);
  const timelineEndRef = useRef<HTMLDivElement>(null);

  const activeSession = sessions.find((item) => item.id === activeSessionId) ?? null;

  const loadSessionHistory = useCallback(async (sessionId: string) => {
    const seq = ++historyRequestSeqRef.current;
    setActiveSessionId(sessionId);
    setIsLoadingHistory(true);
    setHistoryError(null);
    setSendError(null);
    setLastFailedQuestion(null);

    try {
      const result = await listChatSessionMessages(sessionId, {
        page: 1,
        limit: MESSAGE_PAGE_LIMIT,
      });
      if (seq !== historyRequestSeqRef.current) {
        return;
      }
      const timeline = historyEntriesToChatMessages(result.items);
      setMessages(timeline);
      const lastAssistant = [...timeline].reverse().find((item) => item.sender === 'assistant');
      setShowFallbackNotice(lastAssistant?.isFallback === true);
    } catch (error) {
      if (seq !== historyRequestSeqRef.current) {
        return;
      }
      setMessages([]);
      setHistoryError(
        formatChatErrorFeedback(error, `/api/v1/chat/sessions/${sessionId}/messages`),
      );
    } finally {
      if (seq === historyRequestSeqRef.current) {
        setIsLoadingHistory(false);
      }
    }
  }, []);

  const triggerReloadSessions = useCallback(() => {
    setIsLoadingSessions(true);
    setSessionsError(null);
    setSessionsReloadTick((prev) => prev + 1);
  }, []);

  const handleDeleteSession = useCallback(
    async (sessionId: string) => {
      if (deletingSessionId || isClearingAll) return;
      setDeletingSessionId(sessionId);
      try {
        await deleteChatSession(sessionId);
        setSessions((prev) => prev.filter((item) => item.id !== sessionId));
        if (activeSessionId === sessionId) {
          historyRequestSeqRef.current += 1;
          setActiveSessionId(null);
          setMessages([]);
          setHistoryError(null);
          setShowFallbackNotice(false);
        }
        setSessionStatusMessage('Sesi percakapan berhasil dihapus.');
      } catch (error) {
        setSessionsError(formatChatErrorFeedback(error, `/api/v1/chat/sessions/${sessionId}`));
      } finally {
        setDeletingSessionId(null);
      }
    },
    [activeSessionId, deletingSessionId, isClearingAll],
  );

  const handleClearAllSessions = useCallback(async () => {
    if (isClearingAll || deletingSessionId) return;
    setIsClearingAll(true);
    try {
      await clearChatSessions();
      historyRequestSeqRef.current += 1;
      setSessions([]);
      setActiveSessionId(null);
      setMessages([]);
      setHistoryError(null);
      setShowFallbackNotice(false);
      setConfirmClearAll(false);
      setSessionStatusMessage('Seluruh riwayat percakapan berhasil dibersihkan.');
    } catch (error) {
      setSessionsError(formatChatErrorFeedback(error, '/api/v1/chat/sessions'));
    } finally {
      setIsClearingAll(false);
    }
  }, [deletingSessionId, isClearingAll]);

  useEffect(() => {
    let cancelled = false;

    const fetchSessions = async () => {
      try {
        const result = await listChatSessions({ page: 1, limit: SESSION_PAGE_LIMIT });
        if (cancelled) {
          return;
        }
        setSessions(result.items);
        setSessionsError(null);
        if (!hasAutoSelectedRef.current && result.items.length > 0) {
          hasAutoSelectedRef.current = true;
          const latest = result.items[0];
          if (latest) {
            void loadSessionHistory(latest.id);
          }
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        setSessionsError(formatChatErrorFeedback(error, '/api/v1/chat/sessions'));
      } finally {
        if (!cancelled) {
          setIsLoadingSessions(false);
        }
      }
    };

    void fetchSessions();

    return () => {
      cancelled = true;
    };
  }, [loadSessionHistory, sessionsReloadTick]);

  useEffect(() => {
    if (messages.length > 0 || isSending) {
      timelineEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages.length, isSending]);

  const handleStartNewSession = () => {
    historyRequestSeqRef.current += 1;
    setActiveSessionId(null);
    setMessages([]);
    setHistoryError(null);
    setSendError(null);
    setLastFailedQuestion(null);
    setShowFallbackNotice(false);
    setIsLoadingHistory(false);
    setMobileSessionsOpen(false);
  };

  const handleSelectSession = (sessionId: string) => {
    setMobileSessionsOpen(false);
    if (sessionId === activeSessionId && !historyError) {
      return;
    }
    void loadSessionHistory(sessionId);
  };

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || isSending || isLoadingHistory || !isOnline) {
      return;
    }

    if (trimmed.length > MAX_CHAT_MESSAGE_LENGTH) {
      setSendError({
        status: 422,
        tone: 'error',
        title: 'Pertanyaan terlalu panjang',
        detail: `Maksimal panjang pertanyaan adalah ${MAX_CHAT_MESSAGE_LENGTH.toLocaleString('id-ID')} karakter.`,
        retryable: false,
      });
      return;
    }

    const optimisticId = `local-user-${localMsgSeqRef.current++}`;
    const sentAtIso = new Date().toISOString();
    const targetSessionId = activeSessionId ?? undefined;

    setIsSending(true);
    setSendError(null);
    setLastFailedQuestion(null);
    setDraft('');
    setMessages((prev) => [
      ...prev,
      {
        id: optimisticId,
        sender: 'user',
        text: trimmed,
        createdAt: sentAtIso,
      },
    ]);

    const assistantId = `local-assistant-${localMsgSeqRef.current++}`;
    const replyTimestamp = new Date().toISOString();

    try {
      const response = await sendInternalChatMessage({
        message: trimmed,
        ...(targetSessionId ? { sessionId: targetSessionId } : {}),
      });

      setActiveSessionId(response.sessionId);
      setShowFallbackNotice(response.isFallback);
      setMessages((prev) => [
        ...prev,
        {
          id: assistantId,
          sender: 'assistant',
          text: response.reply,
          createdAt: replyTimestamp,
          isRelevant: response.isRelevant,
          toolsCalled: response.toolsCalled,
          sources: response.sources,
          isFallback: response.isFallback,
          latencyMs: response.latencyMs,
          ...(response.intent !== undefined ? { intent: response.intent } : {}),
          ...(response.agentId !== undefined ? { agentId: response.agentId } : {}),
          ...(response.route !== undefined ? { route: response.route } : {}),
          ...(response.status !== undefined ? { status: response.status } : {}),
          ...(response.needsClarification !== undefined
            ? { needsClarification: response.needsClarification }
            : {}),
          ...(response.pendingConfirmation !== undefined
            ? { pendingConfirmation: response.pendingConfirmation }
            : {}),
        },
      ]);

      setSessions((prev) =>
        mergeSessionAfterSend(prev, response.sessionId, trimmed, replyTimestamp),
      );
      void listChatSessions({ page: 1, limit: SESSION_PAGE_LIMIT })
        .then((refreshed) => {
          setSessions(refreshed.items);
        })
        .catch(() => {
          // Keep optimistic session entry if background refresh fails.
        });
    } catch (error) {
      const feedback = formatChatErrorFeedback(error, '/api/v1/chat/messages');
      setMessages((prev) => prev.filter((item) => item.id !== optimisticId));
      setSendError(feedback);
      setLastFailedQuestion(trimmed);
      setDraft(trimmed);
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendQuestion(draft);
  };

  const renderSessionList = () => (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <History className="h-4 w-4 shrink-0 text-[#5c3271]" aria-hidden="true" />
          <h2 className="truncate text-sm font-bold text-[#21201c]">
            Riwayat Sesi ({sessions.length})
          </h2>
        </div>
        <div className="flex items-center gap-1">
          {sessions.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmClearAll((prev) => !prev)}
              disabled={isLoadingSessions || isClearingAll}
              aria-label="Bersihkan seluruh riwayat percakapan"
              className="min-h-[44px] shrink-0 px-2.5 text-xs text-red-700 hover:bg-red-50 hover:text-red-800"
            >
              Bersihkan
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={triggerReloadSessions}
            disabled={isLoadingSessions}
            aria-label="Muat ulang daftar sesi percakapan"
            className="min-h-[44px] shrink-0 px-2.5 text-xs text-[#63635e] hover:text-[#21201c]"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', isLoadingSessions && 'animate-spin')}
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>

      {confirmClearAll ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-900">
          <p className="font-semibold">Hapus semua {sessions.length} riwayat sesi?</p>
          <p className="mt-0.5 text-[11px] text-red-700">
            Tindakan ini permanen dan tidak dapat dibatalkan.
          </p>
          <div className="mt-2 flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={handleClearAllSessions}
              disabled={isClearingAll}
              className="min-h-[44px] px-3 text-xs"
            >
              {isClearingAll ? 'Menghapus...' : 'Ya, Hapus Semua'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setConfirmClearAll(false)}
              disabled={isClearingAll}
              className="min-h-[44px] bg-white px-3 text-xs"
            >
              Batal
            </Button>
          </div>
        </div>
      ) : null}

      {sessionsError ? (
        <StatusBanner
          tone={sessionsError.tone}
          title={sessionsError.title}
          detail={sessionsError.detail}
          actionLabel="Muat Ulang"
          onAction={triggerReloadSessions}
        />
      ) : null}

      {isLoadingSessions && sessions.length === 0 ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 rounded-lg border border-[#dad9d6] bg-[#f9f9f8] px-3 py-4 text-xs font-medium text-[#63635e]"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#5c3271]" aria-hidden="true" />
          <span>Memuat riwayat sesi...</span>
        </div>
      ) : null}

      {!isLoadingSessions && !sessionsError && sessions.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[#dad9d6] bg-[#f9f9f8] p-3 text-xs leading-relaxed text-[#63635e]">
          Belum ada riwayat percakapan. Kirim pertanyaan pertama Anda untuk membuat sesi baru.
        </p>
      ) : null}

      {sessions.length > 0 ? (
        <nav
          aria-label="Daftar sesi percakapan"
          className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5 lg:max-h-[540px]"
        >
          {sessions.map((session) => {
            const isSelected = session.id === activeSessionId;
            const isDeleting = deletingSessionId === session.id;
            return (
              <div
                key={session.id}
                className={cn(
                  'group flex items-stretch gap-1 rounded-lg border transition',
                  isSelected
                    ? 'border-[#5c3271]/40 bg-[#f5eff8] text-[#21201c] shadow-xs'
                    : 'border-transparent bg-[#f9f9f8] text-[#21201c] hover:border-[#dad9d6] hover:bg-white',
                )}
              >
                <button
                  type="button"
                  onClick={() => handleSelectSession(session.id)}
                  aria-current={isSelected ? 'true' : undefined}
                  className="min-w-0 flex-1 min-h-[44px] rounded-l-lg px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fbcc04]"
                >
                  <p className="truncate text-sm font-semibold text-[#21201c]">
                    {session.title?.trim() || 'Percakapan Tanpa Judul'}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#63635e]">
                    <span>{session.messageCount} tanya-jawab</span>
                    <span>{formatTanggalWaktuIndonesia(session.updatedAt)}</span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSession(session.id)}
                  disabled={isDeleting || isClearingAll}
                  aria-label={`Hapus sesi ${session.title?.trim() || 'Percakapan Tanpa Judul'}`}
                  className="flex min-h-[44px] w-11 shrink-0 items-center justify-center rounded-r-lg text-[#63635e] transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fbcc04] disabled:opacity-50"
                >
                  {isDeleting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            );
          })}
        </nav>
      ) : null}
    </div>
  );

  return (
    <div className="min-w-0 space-y-2.5 sm:space-y-4">
      {/* Page Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-[#21201c] sm:text-2xl">
            Asisten AI Catering Si Kembar
          </h1>
          <p className="mt-0.5 hidden text-sm text-[#63635e] sm:block">
            Tanyakan resep takaran baku, SOP operasional dapur, jadwal produksi, atau status pesanan
            secara langsung dari data tervalidasi.
          </p>
        </div>

        <div className="grid w-full grid-cols-2 gap-2 shrink-0 sm:flex sm:w-auto sm:flex-nowrap sm:items-center">
          <Button
            type="button"
            variant="outline"
            onClick={() => setMobileSessionsOpen((prev) => !prev)}
            aria-expanded={mobileSessionsOpen}
            className="min-h-[44px] gap-2 border-[#dad9d6] bg-white lg:hidden"
          >
            <Menu className="h-4 w-4 text-[#5c3271]" aria-hidden="true" />
            <span>Riwayat ({sessions.length})</span>
          </Button>

          <Button
            type="button"
            onClick={handleStartNewSession}
            disabled={isSending}
            className="min-h-[44px] gap-2"
          >
            <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
            <span>Percakapan Baru</span>
          </Button>
        </div>
      </div>

      {/* Mobile Slide-Over Sessions Sidebar */}
      {mobileSessionsOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Riwayat Sesi Percakapan"
        >
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileSessionsOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full w-80 max-w-[85vw] flex-col border-r border-[#dad9d6] bg-white p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between border-b border-[#dad9d6] pb-2">
              <span className="text-sm font-bold text-[#21201c]">Riwayat Percakapan</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setMobileSessionsOpen(false)}
                className="min-h-[44px] px-3 text-xs"
              >
                Tutup
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderSessionList()}</div>
          </aside>
        </div>
      ) : null}

      {sessionStatusMessage ? (
        <StatusBanner
          tone="success"
          title="Riwayat diperbarui"
          detail={sessionStatusMessage}
          actionLabel="Tutup"
          onAction={() => setSessionStatusMessage(null)}
        />
      ) : null}

      {/* Main Responsive Layout */}
      <div className="grid h-[calc(100dvh-16rem)] min-w-0 grid-cols-1 gap-3 sm:h-[calc(100dvh-13rem)] lg:h-[calc(100dvh-10.5rem)] lg:grid-cols-[280px_minmax(0,1fr)] lg:items-stretch lg:gap-5">
        {/* Desktop Sessions Sidebar */}
        <Card className="hidden border-[#dad9d6] lg:flex lg:h-full lg:flex-col lg:overflow-hidden">
          <CardContent className="flex-1 overflow-y-auto p-4">{renderSessionList()}</CardContent>
        </Card>

        {/* Active Conversation Workspace */}
        <div className="flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-hidden">
          {/* Quick Prompts */}
          {messages.length === 0 && !isLoadingHistory ? (
            <Card className="border-[#dad9d6]">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-bold text-[#21201c]">
                  Pertanyaan Cepat
                </CardTitle>
                <CardDescription className="text-sm text-[#63635e]">
                  Ketuk salah satu tombol agar staf dapur tidak perlu mengetik panjang.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {QUICK_PROMPTS.map((prompt) => (
                  <Button
                    key={prompt}
                    type="button"
                    variant="outline"
                    disabled={isSending || isLoadingHistory || !isOnline}
                    onClick={() => void sendQuestion(prompt)}
                    className="h-auto min-h-[44px] max-w-full whitespace-normal border-[#dad9d6] bg-white px-3.5 py-2.5 text-left text-sm font-medium text-[#21201c] hover:bg-[#f9f9f8]"
                  >
                    {prompt}
                  </Button>
                ))}
              </CardContent>
            </Card>
          ) : (
            <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={isSending || isLoadingHistory || !isOnline}
                  onClick={() => void sendQuestion(prompt)}
                  className="min-h-[44px] shrink-0 rounded-full border border-[#dad9d6] bg-white px-3.5 py-2 text-xs font-medium text-[#21201c] transition hover:border-[#5c3271]/40 hover:bg-[#f5eff8] disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          {/* Graceful Degradation / Error Banners */}
          {showFallbackNotice ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
              <span>Asisten AI sedang terbatas, jawaban sementara ditampilkan.</span>
            </div>
          ) : null}

          {sendError ? (
            <StatusBanner
              tone={sendError.tone}
              title={sendError.title}
              detail={sendError.detail}
              {...(sendError.status === 404
                ? { actionLabel: 'Mulai Sesi Baru', onAction: handleStartNewSession }
                : sendError.retryable && lastFailedQuestion
                  ? {
                      actionLabel: 'Coba Kirim Lagi',
                      onAction: () => void sendQuestion(lastFailedQuestion),
                    }
                  : {})}
            />
          ) : null}

          {historyError ? (
            <StatusBanner
              tone={historyError.tone}
              title={historyError.title}
              detail={historyError.detail}
              {...(historyError.status === 404
                ? { actionLabel: 'Mulai Sesi Baru', onAction: handleStartNewSession }
                : activeSessionId
                  ? {
                      actionLabel: 'Muat Ulang Riwayat',
                      onAction: () => void loadSessionHistory(activeSessionId),
                    }
                  : {})}
            />
          ) : null}

          {/* Conversation Card */}
          <Card className="flex min-h-0 flex-1 flex-col overflow-hidden border-[#dad9d6]">
            <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-[#dad9d6] px-4 py-3 sm:px-6">
              <div className="min-w-0">
                <CardTitle className="truncate text-base font-bold text-[#21201c]">
                  {activeSession
                    ? activeSession.title?.trim() || 'Sesi Percakapan'
                    : 'Percakapan Baru'}
                </CardTitle>
                <CardDescription className="text-xs text-[#63635e]">
                  {activeSession
                    ? `Diperbarui ${formatTanggalWaktuIndonesia(activeSession.updatedAt)}`
                    : 'Sesi akan tersimpan otomatis saat pertanyaan pertama dikirim.'}
                </CardDescription>
              </div>

              {activeSessionId ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isLoadingHistory || isSending}
                  onClick={() => void loadSessionHistory(activeSessionId)}
                  className="min-h-[44px] shrink-0 gap-1.5 border-[#dad9d6] bg-white text-xs"
                >
                  <RefreshCw
                    className={cn('h-3.5 w-3.5', isLoadingHistory && 'animate-spin')}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">Muat Ulang</span>
                </Button>
              ) : null}
            </CardHeader>

            <CardContent className="flex flex-1 flex-col gap-4 overflow-hidden p-4 sm:p-5">
              {/* Loading History Indicator */}
              {isLoadingHistory ? (
                <StatusBanner
                  tone="loading"
                  title="Memuat riwayat percakapan..."
                  detail="Mengambil pesan dan referensi sumber dari sesi terpilih."
                />
              ) : null}

              {/* Messages Timeline */}
              <div
                className="flex-1 space-y-4 overflow-y-auto pr-1"
                aria-live="polite"
                aria-label="Riwayat percakapan asisten katering"
              >
                {!isLoadingHistory && messages.length === 0 && !isSending ? (
                  <div className="rounded-2xl border border-[#dad9d6] bg-[#f9f9f8] p-4 sm:p-5">
                    <div className="mb-2 flex items-center gap-2 text-xs font-bold text-[#5c3271]">
                      <Bot className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Asisten Smart Catering</span>
                    </div>
                    <p className="text-base leading-relaxed text-[#21201c]">
                      Halo! Saya siap membantu mengecek takaran resep baku, aturan DP &amp; SOP
                      dapur, jadwal pesanan, serta informasi operasional Catering Si Kembar. Pilih
                      tombol <strong>Pertanyaan Cepat</strong> di atas atau ketik pertanyaan Anda di
                      kolom bawah.
                    </p>
                  </div>
                ) : null}

                {messages.map((msg, msgIndex) => {
                  const isUser = msg.sender === 'user';
                  const latencyText = formatLatencyLabel(msg.latencyMs);
                  const tools = msg.toolsCalled ?? [];
                  const sources = msg.sources ?? [];
                  const isLatestMessage = msgIndex === messages.length - 1;

                  return (
                    <div
                      key={msg.id}
                      className={cn(
                        'min-w-0 rounded-xl p-3 sm:p-4',
                        isUser
                          ? 'ml-auto max-w-full bg-primary font-medium text-primary-foreground shadow-xs sm:max-w-xl'
                          : msg.isFallback
                            ? 'mr-auto max-w-full border border-amber-300 bg-amber-50/70 text-[#21201c] sm:max-w-[94%]'
                            : 'mr-auto max-w-full border border-[#dad9d6] bg-[#f9f9f8] text-[#21201c] sm:max-w-[94%]',
                      )}
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                        <div className="flex flex-wrap items-center gap-2">
                          {isUser ? (
                            <>
                              <User className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>Anda</span>
                            </>
                          ) : (
                            <>
                              <Bot className="h-4 w-4 shrink-0 text-[#5c3271]" aria-hidden="true" />
                              <span className="text-[#5c3271]">Asisten Smart Catering</span>
                            </>
                          )}

                          {!isUser && msg.isFallback ? (
                            <Badge
                              variant="outline"
                              className="gap-1 border-amber-400 bg-amber-100 px-1.5 py-0 text-[10px] font-semibold leading-tight text-amber-950"
                            >
                              <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                              Sementara
                            </Badge>
                          ) : null}

                          {!isUser && msg.isRelevant === false ? (
                            <Badge
                              variant="outline"
                              className="border-slate-300 bg-white px-1.5 py-0 text-[10px] font-semibold leading-tight text-slate-700"
                            >
                              Di Luar Konteks
                            </Badge>
                          ) : null}

                          {!isUser ? (
                            <ChatV2StatusBadges
                              agentId={msg.agentId}
                              intent={msg.intent}
                              status={msg.status}
                              needsClarification={msg.needsClarification}
                            />
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium opacity-80">
                          {!isUser && latencyText ? <span>{latencyText}</span> : null}
                          {msg.createdAt ? (
                            <span>{formatTanggalWaktuIndonesia(msg.createdAt)}</span>
                          ) : null}
                        </div>
                      </div>

                      {isUser ? (
                        <p className="whitespace-pre-wrap break-words text-base leading-relaxed">
                          {msg.text}
                        </p>
                      ) : (
                        <ChatMarkdown content={msg.text} />
                      )}

                      {!isUser && isLatestMessage && msg.pendingConfirmation ? (
                        <ChatPendingConfirmationCard
                          confirmation={msg.pendingConfirmation}
                          disabled={isSending || isLoadingHistory || !isOnline}
                          onConfirm={() => void sendQuestion('Ya, konfirmasi')}
                          onCancel={() => void sendQuestion('Batal')}
                        />
                      ) : null}

                      {!isUser && msg.isFallback ? (
                        <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white/80 px-2.5 py-1.5 text-xs text-amber-950">
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                          <p>Jawaban sementara karena layanan AI sedang terbatas.</p>
                        </div>
                      ) : null}

                      {/* Tools Called & Validated Sources (Collapsible Disclosure) */}
                      {!isUser && (tools.length > 0 || sources.length > 0) ? (
                        <details className="mt-3 border-t border-[#dad9d6]/80 pt-2.5">
                          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 text-xs font-semibold text-[#5c3271] hover:underline">
                            <Database className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              Transparansi AI
                              {tools.length > 0 ? ` · ${tools.length} tool` : ''}
                              {sources.length > 0
                                ? ` · Sumber tervalidasi (${sources.length})`
                                : ''}
                            </span>
                            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                          </summary>

                          <div className="mt-2.5 space-y-3">
                            {tools.length > 0 ? (
                              <div>
                                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-[#63635e]">
                                  <Database className="h-3.5 w-3.5 shrink-0 text-[#5c3271]" />
                                  <span>Data / Tool yang Diperiksa</span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {tools.map((toolName) => (
                                    <Badge
                                      key={toolName}
                                      variant="outline"
                                      className="border-[#5c3271]/25 bg-[#f5eff8] text-xs font-semibold text-[#5c3271]"
                                    >
                                      {formatToolCalledLabel(toolName)}
                                    </Badge>
                                  ))}
                                </div>
                              </div>
                            ) : null}

                            {sources.length > 0 ? (
                              <div>
                                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[#63635e]">
                                  <FileText className="h-3.5 w-3.5 shrink-0 text-[#5c3271]" />
                                  <span>Sumber Referensi Tervalidasi ({sources.length})</span>
                                </div>

                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  {sources.map((src, index) => {
                                    const meta = buildSourceMetadataDisplay(src);
                                    const isOperationalDb = src.category === 'operational_db';
                                    const key = `${src.source}-${src.chunkId ?? src.referenceId ?? index}`;
                                    return (
                                      <div
                                        key={key}
                                        className="min-w-0 rounded-lg border border-[#dad9d6] bg-white p-3 text-xs"
                                      >
                                        <div className="flex flex-wrap items-start justify-between gap-1.5">
                                          <p className="min-w-0 break-words font-bold text-[#21201c]">
                                            {meta.source}
                                          </p>
                                          <Badge
                                            variant="outline"
                                            className={cn(
                                              'shrink-0 gap-1 text-[11px] font-bold',
                                              isOperationalDb
                                                ? 'border-[#5c3271]/25 bg-[#f5eff8] text-[#5c3271]'
                                                : meta.validationStatusTone === 'verified'
                                                  ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]'
                                                  : meta.validationStatusTone === 'draft'
                                                    ? 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]'
                                                    : 'border-[#dad9d6] bg-[#f9f9f8] text-[#63635e]',
                                            )}
                                          >
                                            {!isOperationalDb &&
                                            meta.validationStatusTone === 'verified' ? (
                                              <CheckCircle2
                                                className="h-3 w-3"
                                                aria-hidden="true"
                                              />
                                            ) : null}
                                            <span>
                                              {isOperationalDb
                                                ? 'Data Sistem Langsung'
                                                : meta.validationStatusLabel}
                                            </span>
                                          </Badge>
                                        </div>

                                        {isOperationalDb ? (
                                          <dl className="mt-2 grid grid-cols-1 gap-1 text-[11px] text-[#63635e]">
                                            <div className="flex flex-wrap gap-1">
                                              <dt className="font-semibold text-[#21201c]">
                                                Sumber:
                                              </dt>
                                              <dd className="break-words">
                                                Basis data operasional (baca-saja)
                                              </dd>
                                            </div>
                                            {meta.referenceId ? (
                                              <div className="flex flex-wrap gap-1">
                                                <dt className="font-semibold text-[#21201c]">
                                                  Referensi:
                                                </dt>
                                                <dd className="break-all font-mono text-[10px]">
                                                  {meta.referenceId}
                                                </dd>
                                              </div>
                                            ) : null}
                                          </dl>
                                        ) : (
                                          <dl className="mt-2 grid grid-cols-1 gap-1 text-[11px] text-[#63635e]">
                                            <div className="flex flex-wrap gap-1">
                                              <dt className="font-semibold text-[#21201c]">
                                                Versi:
                                              </dt>
                                              <dd className="break-words">{meta.version}</dd>
                                            </div>
                                            <div className="flex flex-wrap gap-1">
                                              <dt className="font-semibold text-[#21201c]">
                                                Tervalidasi:
                                              </dt>
                                              <dd className="break-words">{meta.validatedAt}</dd>
                                            </div>
                                            <div className="flex flex-wrap gap-1">
                                              <dt className="font-semibold text-[#21201c]">
                                                Status Validasi:
                                              </dt>
                                              <dd className="break-words">
                                                {meta.validationStatusLabel}
                                              </dd>
                                            </div>
                                            {meta.referenceId ? (
                                              <div className="flex flex-wrap gap-1">
                                                <dt className="font-semibold text-[#21201c]">
                                                  Referensi:
                                                </dt>
                                                <dd className="break-all font-mono text-[10px]">
                                                  {meta.referenceId}
                                                </dd>
                                              </div>
                                            ) : null}
                                          </dl>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            ) : null}
                          </div>
                        </details>
                      ) : null}
                    </div>
                  );
                })}

                {/* Loading / Typing Indicator */}
                {isSending ? (
                  <div
                    role="status"
                    className="mr-auto max-w-full rounded-2xl border border-[#5c3271]/25 bg-[#f5eff8] p-4 text-[#21201c] sm:max-w-xl"
                  >
                    <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-[#5c3271]">
                      <Bot className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Asisten Smart Catering</span>
                    </div>
                    <div className="flex items-center gap-2.5 text-sm font-medium text-[#5c3271]">
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                      <span>Sedang memeriksa referensi &amp; menyusun jawaban...</span>
                    </div>
                  </div>
                ) : null}

                <div ref={timelineEndRef} />
              </div>

              {/* Message Input Form */}
              <form onSubmit={handleSubmit} className="space-y-2 border-t border-[#dad9d6] pt-3">
                <div className="flex items-end gap-2">
                  <label htmlFor="chat-input" className="sr-only">
                    Tulis pertanyaan untuk asisten
                  </label>
                  <textarea
                    id="chat-input"
                    rows={1}
                    value={draft}
                    maxLength={MAX_CHAT_MESSAGE_LENGTH}
                    disabled={isSending || isLoadingHistory || !isOnline}
                    onChange={(event) => {
                      setDraft(event.target.value);
                      event.target.style.height = 'auto';
                      event.target.style.height = `${Math.min(event.target.scrollHeight, 160)}px`;
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        void sendQuestion(draft);
                      }
                    }}
                    placeholder="Tulis pertanyaan tentang menu, resep, SOP DP, atau jadwal..."
                    className="max-h-40 min-h-[44px] min-w-0 flex-1 resize-none rounded-xl border border-[#dad9d6] bg-white px-3.5 py-2.5 text-base text-[#21201c] placeholder:text-[#82827c] focus:border-[#5c3271] focus:outline-none focus:ring-2 focus:ring-ring disabled:bg-[#f1f0ef] sm:min-h-12 sm:px-4 sm:py-3"
                  />
                  <Button
                    type="submit"
                    size="lg"
                    disabled={
                      isSending || isLoadingHistory || !isOnline || draft.trim().length === 0
                    }
                    className="h-[44px] w-[44px] shrink-0 p-0 sm:h-12 sm:w-auto sm:gap-2 sm:px-4"
                  >
                    {isSending ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span className="sr-only sm:not-sr-only">Mengirim...</span>
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4" aria-hidden="true" />
                        <span className="sr-only sm:not-sr-only">Kirim Pesan</span>
                      </>
                    )}
                  </Button>
                </div>

                {draft.length > 1600 ? (
                  <p className="text-right text-xs font-medium text-[#63635e]">
                    {draft.length.toLocaleString('id-ID')} /{' '}
                    {MAX_CHAT_MESSAGE_LENGTH.toLocaleString('id-ID')} karakter
                  </p>
                ) : null}
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
