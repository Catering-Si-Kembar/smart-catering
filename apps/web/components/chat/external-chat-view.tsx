'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Loader2,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  User,
  WifiOff,
} from 'lucide-react';
import {
  MAX_CHAT_MESSAGE_LENGTH,
  buildSourceMetadataDisplay,
  formatChatErrorFeedback,
  sendExternalChatMessage,
  type ChatErrorFeedback,
  type ChatTimelineMessage,
} from '@/lib/api/chat';
import { formatTanggalWaktuIndonesia } from '@/lib/formatters';
import { ChatMarkdown } from '@/components/chat/chat-markdown';
import {
  ChatComposerSuggestionsBar,
  ChatEmptyWelcome,
  type ChatPromptSuggestionItem,
} from '@/components/chat/chat-prompt-suggestions';
import { ChatPendingConfirmationCard } from '@/components/chat/chat-v2-meta';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBanner } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';

const EXTERNAL_SESSION_STORAGE_KEY = 'sc_external_chat_session_id';
const EXTERNAL_VERIFIED_STORAGE_KEY = 'sc_external_chat_verified';

type StoredVerificationState = Readonly<{
  sessionId: string;
  verifiedOrderNumber: string | null;
}>;

const CUSTOMER_QUICK_PROMPTS: readonly ChatPromptSuggestionItem[] = [
  {
    id: 'ext-menu-list',
    category: 'Katalog Menu',
    prompt: 'Menu nasi box apa saja yang tersedia beserta harganya?',
    icon: 'menu',
  },
  {
    id: 'ext-estimate-100',
    category: 'Estimasi Biaya',
    prompt: 'Hitung estimasi biaya 100 porsi Nasi Box Ayam Goreng Lengkuas',
    icon: 'estimate',
  },
  {
    id: 'ext-dp-policy',
    category: 'Aturan Pemesanan',
    prompt: 'Bagaimana aturan DP dan cara pemesanan katering?',
    icon: 'policy',
  },
  {
    id: 'ext-complaint',
    category: 'Kendala Pesanan',
    prompt: 'Saya ingin melaporkan kendala pada pesanan saya',
    icon: 'complaint',
  },
];

const storageListeners = new Set<() => void>();

function notifyStorageListeners(): void {
  for (const listener of storageListeners) {
    listener();
  }
}

function subscribeStoredSession(callback: () => void): () => void {
  storageListeners.add(callback);
  return () => {
    storageListeners.delete(callback);
  };
}

function readStoredSessionId(): string | null {
  try {
    const raw = window.sessionStorage.getItem(EXTERNAL_SESSION_STORAGE_KEY)?.trim();
    if (raw && /^ext_[A-Za-z0-9_-]{16,64}$/.test(raw)) {
      return raw;
    }
  } catch {
    // Ignore private browsing storage restrictions.
  }
  return null;
}

function getServerNullSnapshot(): null {
  return null;
}

function writeStoredSessionId(sessionId: string | null): void {
  try {
    if (sessionId) {
      window.sessionStorage.setItem(EXTERNAL_SESSION_STORAGE_KEY, sessionId);
    } else {
      window.sessionStorage.removeItem(EXTERNAL_SESSION_STORAGE_KEY);
      window.sessionStorage.removeItem(EXTERNAL_VERIFIED_STORAGE_KEY);
    }
  } catch {
    // Ignore private browsing storage restrictions.
  }
  notifyStorageListeners();
}

function readStoredVerificationRaw(): string | null {
  try {
    return window.sessionStorage.getItem(EXTERNAL_VERIFIED_STORAGE_KEY);
  } catch {
    return null;
  }
}

function parseStoredVerification(
  raw: string | null,
  sessionId: string | null,
): StoredVerificationState | null {
  if (!raw || !sessionId) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StoredVerificationState>;
    if (parsed && parsed.sessionId === sessionId) {
      return {
        sessionId,
        verifiedOrderNumber:
          typeof parsed.verifiedOrderNumber === 'string' && parsed.verifiedOrderNumber.trim()
            ? parsed.verifiedOrderNumber.trim()
            : null,
      };
    }
  } catch {
    // Ignore invalid storage payload.
  }
  return null;
}

function writeStoredVerification(state: StoredVerificationState | null): void {
  try {
    if (state) {
      window.sessionStorage.setItem(EXTERNAL_VERIFIED_STORAGE_KEY, JSON.stringify(state));
    } else {
      window.sessionStorage.removeItem(EXTERNAL_VERIFIED_STORAGE_KEY);
    }
  } catch {
    // Ignore private browsing storage restrictions.
  }
  notifyStorageListeners();
}

function subscribeOnlineStatus(callback: () => void): () => void {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

function getOnlineSnapshot(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

function getServerOnlineSnapshot(): boolean {
  return true;
}

export function ExternalChatView() {
  const storedSessionId = useSyncExternalStore(
    subscribeStoredSession,
    readStoredSessionId,
    getServerNullSnapshot,
  );
  const storedVerificationRaw = useSyncExternalStore(
    subscribeStoredSession,
    readStoredVerificationRaw,
    getServerNullSnapshot,
  );

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<readonly ChatTimelineMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<ChatErrorFeedback | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);
  const [showFallbackNotice, setShowFallbackNotice] = useState(false);
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot,
  );

  const [verifyPanelOpen, setVerifyPanelOpen] = useState(false);
  const [orderNumberInput, setOrderNumberInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [pendingVerification, setPendingVerification] = useState<{
    readonly orderNumber: string;
    readonly phone: string;
  } | null>(null);
  const [verifiedOverride, setVerifiedOverride] = useState<boolean | null>(null);
  const [verifiedOrderOverride, setVerifiedOrderOverride] = useState<string | null>(null);
  const [verificationFeedback, setVerificationFeedback] = useState<string | null>(null);
  const [showQuickPrompts, setShowQuickPrompts] = useState(true);
  const [isTextareaScrollable, setIsTextareaScrollable] = useState(false);

  const activeSessionId = sessionId ?? storedSessionId;
  const hydratedVerification = parseStoredVerification(storedVerificationRaw, activeSessionId);
  const isCustomerVerified = verifiedOverride ?? hydratedVerification !== null;
  const verifiedOrderNumber =
    verifiedOrderOverride ?? hydratedVerification?.verifiedOrderNumber ?? null;

  const localMsgSeqRef = useRef(1);
  const timelineEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (messages.length > 0 || isSending) {
      timelineEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages.length, isSending]);

  const handleResetConversation = () => {
    setSessionId(null);
    writeStoredSessionId(null);
    setMessages([]);
    setDraft('');
    setSendError(null);
    setLastFailedQuestion(null);
    setShowFallbackNotice(false);
    setPendingVerification(null);
    setVerifiedOverride(false);
    setVerifiedOrderOverride(null);
    setVerificationFeedback(null);
    setOrderNumberInput('');
    setPhoneInput('');
  };

  const handleSaveVerification = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanedOrder = orderNumberInput.trim().toUpperCase();
    const cleanedPhone = phoneInput.trim();
    if (cleanedOrder.length < 3 || cleanedPhone.length < 8) {
      setVerificationFeedback(
        'Masukkan nomor pesanan (contoh: ORD-20261215-001) dan nomor WhatsApp aktif Anda.',
      );
      return;
    }
    setPendingVerification({ orderNumber: cleanedOrder, phone: cleanedPhone });
    setVerificationFeedback(
      'Data verifikasi disimpan. Kirim pertanyaan tentang pesanan Anda untuk memverifikasi ke server.',
    );
    setVerifyPanelOpen(false);
  };

  const handleClearVerification = () => {
    setPendingVerification(null);
    setOrderNumberInput('');
    setPhoneInput('');
    setVerificationFeedback(null);
  };

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || isSending || !isOnline) {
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

    const optimisticId = `ext-user-${localMsgSeqRef.current++}`;
    const sentAtIso = new Date().toISOString();

    setIsSending(true);
    setSendError(null);
    setLastFailedQuestion(null);
    setDraft('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    setIsTextareaScrollable(false);
    setMessages((prev) => [
      ...prev,
      {
        id: optimisticId,
        sender: 'user',
        text: trimmed,
        createdAt: sentAtIso,
      },
    ]);

    try {
      const effectiveSessionId = sessionId ?? readStoredSessionId();
      const response = await sendExternalChatMessage({
        message: trimmed,
        ...(effectiveSessionId ? { sessionId: effectiveSessionId } : {}),
        ...(pendingVerification ? { verification: pendingVerification } : {}),
      });

      const assistantId = `ext-assistant-${localMsgSeqRef.current++}`;
      const replyTimestamp = new Date().toISOString();

      setSessionId(response.sessionId);
      writeStoredSessionId(response.sessionId);
      setShowFallbackNotice(response.isFallback);
      setVerifiedOverride(response.isCustomerVerified);
      // One submission is one verification attempt. Resending rejected data with every later
      // question would use up the server-side attempt limit.
      setPendingVerification(null);
      if (response.verifiedOrderNumber) {
        setVerifiedOrderOverride(response.verifiedOrderNumber);
      }
      if (response.isCustomerVerified) {
        writeStoredVerification({
          sessionId: response.sessionId,
          verifiedOrderNumber: response.verifiedOrderNumber ?? verifiedOrderNumber,
        });
      } else {
        setVerifiedOrderOverride(null);
        writeStoredVerification(null);
      }
      if (response.verificationNote) {
        setVerificationFeedback(response.verificationNote);
      } else if (response.isCustomerVerified) {
        setVerificationFeedback(null);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: assistantId,
          sender: 'assistant',
          text: response.reply,
          createdAt: replyTimestamp,
          sources: response.sources,
          isFallback: response.isFallback,
          status: response.status,
          needsClarification: response.needsClarification,
          pendingConfirmation: response.pendingConfirmation,
          verificationNote: response.verificationNote ?? null,
        },
      ]);
    } catch (error) {
      const feedback = formatChatErrorFeedback(error, '/api/v1/chat/external/messages', {
        audience: 'external',
      });
      setMessages((prev) => prev.filter((item) => item.id !== optimisticId));
      setSendError(feedback);
      setLastFailedQuestion(trimmed);
      setDraft(trimmed);
      if (feedback.status === 403 || feedback.status === 422) {
        // Drop rejected or malformed verification payload so subsequent questions stay unblocked.
        setPendingVerification(null);
      }
      if (feedback.status === 404) {
        setSessionId(null);
        writeStoredSessionId(null);
        setVerifiedOverride(false);
        setVerifiedOrderOverride(null);
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendQuestion(draft);
  };

  const latestAssistantId = [...messages].reverse().find((item) => item.sender === 'assistant')?.id;

  return (
    <div className="min-h-screen bg-[#faf9f7] text-[#1c1917]">
      {/* Brand Header */}
      <header className="sticky top-0 z-20 border-b border-[#dfdcd5] bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Image
              src="/logo-katering-si-kembar.png"
              alt="Logo Catering Si Kembar"
              width={44}
              height={44}
              className="h-11 w-11 shrink-0 rounded-full border border-[#dfdcd5] bg-white object-cover"
              priority
            />
            <div className="min-w-0">
              <h1 className="truncate text-lg font-extrabold tracking-tight text-[#1c1917]">
                Tanya Catering Si Kembar
              </h1>
              <p className="truncate text-xs font-medium text-[#57534e]">
                Informasi Menu, Estimasi Biaya &amp; Bantuan Pesanan
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleResetConversation}
              disabled={isSending}
              className="min-h-[44px] gap-1.5 border-[#dfdcd5] bg-white text-sm font-semibold text-[#1c1917] hover:bg-[#f3f1ed]"
            >
              <MessageSquarePlus className="h-4 w-4 text-[#991b1b]" aria-hidden="true" />
              <span>Percakapan Baru</span>
            </Button>

            <Link
              href="/login"
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg px-3 text-sm font-semibold text-[#57534e] transition hover:bg-[#f3f1ed] hover:text-[#1c1917]"
            >
              Masuk Staf
            </Link>
          </div>
        </div>
      </header>

      <main
        id="konten-utama"
        tabIndex={-1}
        className="mx-auto max-w-4xl space-y-4 px-4 py-6 sm:px-6"
      >
        {!isOnline ? (
          <StatusBanner
            tone="warning"
            title="Koneksi internet terputus"
            detail="Periksa jaringan Anda agar dapat mengirim pertanyaan ke asisten Catering Si Kembar."
          />
        ) : null}

        {/* Optional Customer Order Verification Drawer */}
        <Card className="border-[#dfdcd5] bg-white shadow-xs">
          <CardHeader className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#991b1b]" aria-hidden="true" />
                  <CardTitle className="text-sm font-bold text-[#1c1917]">
                    Verifikasi Pesanan Pelanggan (Opsional)
                  </CardTitle>
                  {isCustomerVerified ? (
                    <Badge
                      variant="outline"
                      className="gap-1 border-[#bbf7d0] bg-[#f0fdf4] text-[11px] font-bold text-[#166534]"
                    >
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      <span>
                        {verifiedOrderNumber
                          ? `Terverifikasi (${verifiedOrderNumber})`
                          : 'Pelanggan Terverifikasi'}
                      </span>
                    </Badge>
                  ) : pendingVerification ? (
                    <Badge
                      variant="outline"
                      className="border-[#f59e0b]/60 bg-[#fef3c7] text-[11px] font-semibold text-[#78350f]"
                    >
                      Siap diverifikasi saat kirim pesan
                    </Badge>
                  ) : null}
                </div>
                <CardDescription className="mt-1 text-xs text-[#57534e]">
                  Tidak perlu login untuk tanya menu atau estimasi harga. Isi bagian ini hanya jika
                  ingin cek status pesanan, tagihan, atau membuat tiket keluhan.
                </CardDescription>
              </div>

              <Button
                type="button"
                variant="outline"
                onClick={() => setVerifyPanelOpen((prev) => !prev)}
                aria-expanded={verifyPanelOpen}
                className="min-h-[44px] shrink-0 gap-1.5 border-[#dfdcd5] bg-[#faf9f7] text-xs font-semibold text-[#1c1917]"
              >
                <span>{verifyPanelOpen ? 'Tutup Form' : 'Verifikasi Pesanan'}</span>
                {verifyPanelOpen ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </Button>
            </div>
          </CardHeader>

          {verificationFeedback ? (
            <div className="px-4 pb-3">
              <StatusBanner
                tone={isCustomerVerified ? 'info' : 'warning'}
                title="Status Verifikasi Pesanan"
                detail={verificationFeedback}
              />
            </div>
          ) : null}

          {verifyPanelOpen ? (
            <CardContent className="border-t border-[#dfdcd5] p-4">
              <form
                onSubmit={handleSaveVerification}
                className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                noValidate
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="verify-order-number"
                    className="block text-xs font-bold text-[#1c1917]"
                  >
                    Nomor Pesanan
                  </label>
                  <input
                    id="verify-order-number"
                    type="text"
                    value={orderNumberInput}
                    onChange={(event) => setOrderNumberInput(event.target.value)}
                    placeholder="Contoh: ORD-20261215-001"
                    autoCapitalize="characters"
                    className="min-h-[44px] w-full rounded-xl border border-[#d6d3cd] bg-white px-3.5 text-sm text-[#1c1917] placeholder:text-[#57534e]/70 focus:border-[#991b1b] focus:outline-none focus:ring-2 focus:ring-[#991b1b]/20"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="verify-phone" className="block text-xs font-bold text-[#1c1917]">
                    Nomor WhatsApp Pemesan
                  </label>
                  <input
                    id="verify-phone"
                    type="tel"
                    inputMode="tel"
                    value={phoneInput}
                    onChange={(event) => setPhoneInput(event.target.value)}
                    placeholder="Contoh: 081234567890"
                    className="min-h-[44px] w-full rounded-xl border border-[#d6d3cd] bg-white px-3.5 text-sm text-[#1c1917] placeholder:text-[#57534e]/70 focus:border-[#991b1b] focus:outline-none focus:ring-2 focus:ring-[#991b1b]/20"
                  />
                </div>

                <div className="flex flex-wrap gap-2 sm:col-span-2">
                  <Button
                    type="submit"
                    className="min-h-[44px] bg-[#991b1b] text-sm font-semibold text-white hover:bg-[#7f1d1d]"
                  >
                    Simpan Data Verifikasi
                  </Button>
                  {pendingVerification ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleClearVerification}
                      className="min-h-[44px] border-[#dfdcd5] bg-white text-sm font-semibold text-[#1c1917]"
                    >
                      Hapus Data
                    </Button>
                  ) : null}
                </div>
              </form>
            </CardContent>
          ) : null}
        </Card>

        {/* Error & Fallback Notices */}
        {showFallbackNotice ? (
          <StatusBanner
            tone="warning"
            title="Asisten sedang dalam mode respons cadangan"
            detail="Layanan AI sedang sibuk sementara. Anda dapat mencoba kembali sebentar lagi atau menghubungi WhatsApp resmi Catering Si Kembar."
          />
        ) : null}

        {sendError ? (
          <StatusBanner
            tone={sendError.tone}
            title={sendError.title}
            detail={sendError.detail}
            {...(sendError.status === 404
              ? { actionLabel: 'Mulai Percakapan Baru', onAction: handleResetConversation }
              : sendError.retryable && lastFailedQuestion
                ? {
                    actionLabel: 'Coba Kirim Lagi',
                    onAction: () => void sendQuestion(lastFailedQuestion),
                  }
                : {})}
          />
        ) : null}

        {/* Main Chat Thread */}
        <Card className="flex min-h-[540px] flex-col overflow-hidden border-[#dfdcd5] bg-white shadow-xs">
          <CardContent className="flex flex-1 flex-col overflow-hidden p-0">
            <div
              className="flex-1 overflow-y-auto px-4 py-5 sm:px-6"
              aria-live="polite"
              aria-label="Percakapan dengan asisten pelanggan Catering Si Kembar"
            >
              {messages.length === 0 && !isSending ? (
                <ChatEmptyWelcome
                  greeting="Selamat datang di Catering Si Kembar"
                  headline="Ada yang bisa kami bantu untuk acara Anda?"
                  subtitle="Pilih salah satu pertanyaan di bawah untuk langsung mulai, atau ketik kebutuhan menu, estimasi porsi, maupun status pesanan Anda."
                  suggestions={CUSTOMER_QUICK_PROMPTS}
                  disabled={isSending || !isOnline}
                  onSelectPrompt={(prompt) => void sendQuestion(prompt)}
                />
              ) : (
                <div className="mx-auto w-full max-w-3xl space-y-4">
                  {messages.map((msg) => {
                    const isUser = msg.sender === 'user';
                    const sources = msg.sources ?? [];
                    const showPendingConfirmation =
                      !isUser && msg.id === latestAssistantId && msg.pendingConfirmation != null;

                    return (
                      <div
                        key={msg.id}
                        className={cn(
                          'min-w-0 rounded-2xl p-4',
                          isUser
                            ? 'ml-auto max-w-full bg-[#991b1b] font-medium text-white shadow-xs sm:max-w-xl'
                            : msg.isFallback
                              ? 'mr-auto max-w-full border border-[#f59e0b]/60 bg-[#fef3c7]/50 text-[#1c1917] sm:max-w-3xl'
                              : 'mr-auto max-w-full border border-[#dfdcd5] bg-[#faf9f7] text-[#1c1917] sm:max-w-3xl',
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
                                <Image
                                  src="/ai-mascot-avatar.png"
                                  alt=""
                                  width={24}
                                  height={24}
                                  loading="eager"
                                  className="h-6 w-6 shrink-0 rounded-full border border-[#dfdcd5] bg-[#faf9f7] object-cover"
                                />
                                <span className="text-[#991b1b]">Asisten Catering Si Kembar</span>
                              </>
                            )}

                            {!isUser && msg.isFallback ? (
                              <Badge
                                variant="outline"
                                className="gap-1 border-[#f59e0b] bg-[#fef3c7] text-[11px] font-bold text-[#78350f]"
                              >
                                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                Respons Cadangan
                              </Badge>
                            ) : null}
                          </div>

                          {msg.createdAt ? (
                            <span className="text-[11px] font-medium opacity-80">
                              {formatTanggalWaktuIndonesia(msg.createdAt)}
                            </span>
                          ) : null}
                        </div>

                        {isUser ? (
                          <p className="whitespace-pre-wrap break-words text-base leading-relaxed">
                            {msg.text}
                          </p>
                        ) : (
                          <ChatMarkdown content={msg.text} />
                        )}

                        {showPendingConfirmation && msg.pendingConfirmation ? (
                          <ChatPendingConfirmationCard
                            confirmation={msg.pendingConfirmation}
                            disabled={isSending || !isOnline}
                            onConfirm={() => void sendQuestion('Ya, konfirmasi')}
                            onCancel={() => void sendQuestion('Batal')}
                          />
                        ) : null}

                        {!isUser && sources.length > 0 ? (
                          <div className="mt-3 border-t border-[#dfdcd5] pt-3">
                            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-[#57534e]">
                              <FileText
                                className="h-3.5 w-3.5 shrink-0 text-[#991b1b]"
                                aria-hidden="true"
                              />
                              <span>Referensi Informasi ({sources.length})</span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {sources.map((src, idx) => {
                                const meta = buildSourceMetadataDisplay(src);
                                return (
                                  <Badge
                                    key={`${meta.source}-${idx}`}
                                    variant="outline"
                                    className="border-[#dfdcd5] bg-white text-xs font-medium text-[#57534e]"
                                  >
                                    {meta.source}
                                  </Badge>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}

                  {isSending ? (
                    <div
                      role="status"
                      className="mr-auto max-w-full rounded-2xl border border-[#991b1b]/25 bg-[#fef3c7]/40 p-4 text-[#1c1917] sm:max-w-xl"
                    >
                      <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-[#991b1b]">
                        <Image
                          src="/ai-mascot-avatar.png"
                          alt=""
                          width={24}
                          height={24}
                          loading="eager"
                          className="h-6 w-6 shrink-0 rounded-full border border-[#dfdcd5] bg-[#faf9f7] object-cover"
                        />
                        <span>Asisten Catering Si Kembar</span>
                      </div>
                      <div className="flex items-center gap-2.5 text-sm font-medium text-[#78350f]">
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                        <span>Sedang memeriksa katalog dan menyusun jawaban...</span>
                      </div>
                    </div>
                  ) : null}

                  <div ref={timelineEndRef} />
                </div>
              )}
            </div>

            {/* Transparent Prompt Suggestions Bar + Floating Composer Dock */}
            <div className="bg-transparent px-3 pb-3.5 pt-2 sm:px-5 sm:pb-4">
              <form onSubmit={handleSubmit} className="mx-auto w-full max-w-3xl space-y-2">
                {messages.length > 0 ? (
                  <ChatComposerSuggestionsBar
                    suggestions={CUSTOMER_QUICK_PROMPTS}
                    disabled={isSending || !isOnline}
                    isOpen={showQuickPrompts}
                    onToggleOpen={() => setShowQuickPrompts((prev) => !prev)}
                    onSelectPrompt={(prompt) => void sendQuestion(prompt)}
                  />
                ) : null}

                <div className="flex items-end gap-2 rounded-2xl border border-[#d6d3cd] bg-white p-1.5 pl-3 shadow-[0_1px_2px_rgba(28,25,23,0.06)] transition-colors duration-150 focus-within:border-[#991b1b] focus-within:ring-2 focus-within:ring-[#991b1b]/15 sm:p-2 sm:pl-4">
                  <label htmlFor="external-chat-input" className="sr-only">
                    Tulis pertanyaan Anda untuk Catering Si Kembar
                  </label>
                  <textarea
                    ref={textareaRef}
                    id="external-chat-input"
                    rows={1}
                    value={draft}
                    maxLength={MAX_CHAT_MESSAGE_LENGTH}
                    disabled={isSending || !isOnline}
                    onChange={(event) => {
                      setDraft(event.target.value);
                      event.target.style.height = 'auto';
                      const nextHeight = Math.min(event.target.scrollHeight, 140);
                      event.target.style.height = `${nextHeight}px`;
                      setIsTextareaScrollable(event.target.scrollHeight > 140);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        void sendQuestion(draft);
                      }
                    }}
                    placeholder="Ketik pertanyaan Anda..."
                    className={cn(
                      'max-h-[140px] min-h-[40px] min-w-0 flex-1 resize-none border-0 bg-transparent py-2 text-base leading-6 text-[#1c1917] placeholder:text-[#57534e]/75 focus:outline-none disabled:opacity-60 sm:text-[15px]',
                      isTextareaScrollable ? 'overflow-y-auto' : 'overflow-y-hidden',
                    )}
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={isSending || !isOnline || draft.trim().length === 0}
                    className="h-[44px] shrink-0 gap-2 rounded-xl bg-[#991b1b] px-4 text-white hover:bg-[#7f1d1d] sm:h-10"
                  >
                    {isSending ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : !isOnline ? (
                      <WifiOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Send className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{isSending ? 'Mengirim...' : 'Kirim'}</span>
                  </Button>
                </div>
                <p className="px-1 text-xs text-[#57534e]">
                  Jawaban mengacu pada katalog dan kebijakan resmi Catering Si Kembar. Maksimal{' '}
                  {MAX_CHAT_MESSAGE_LENGTH.toLocaleString('id-ID')} karakter per pesan.
                </p>
              </form>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
