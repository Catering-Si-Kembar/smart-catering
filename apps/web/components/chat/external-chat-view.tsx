'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  HelpCircle,
  MessageCircle,
  MessageSquarePlus,
  RotateCcw,
  ShieldCheck,
  User,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  MAX_CHAT_MESSAGE_LENGTH,
  buildSourceMetadataDisplay,
  formatChatErrorFeedback,
  sendExternalChatMessage,
  type ChatErrorFeedback,
  type ChatTimelineMessage,
} from '@/lib/api/chat';
import {
  buildAdminHandoffWhatsAppUrl,
  buildCustomerHandoffSummary,
  extractLatestOrderNumber,
  extractLatestTicketNumber,
  shouldSuggestAdminHandoff,
} from '@/lib/chat-handoff';
import { formatTanggalWaktuIndonesia } from '@/lib/formatters';
import {
  ChatComposerSuggestionsBar,
  type ChatPromptSuggestionItem,
} from '@/components/chat/chat-prompt-suggestions';
import { ChatTypingIndicator, StreamingChatMarkdown } from '@/components/chat/chat-streaming';
import { ChatPendingConfirmationCard } from '@/components/chat/chat-v2-meta';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StatusBanner } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';

const EXTERNAL_SESSION_STORAGE_KEY = 'sc_external_chat_session_id';
const EXTERNAL_VERIFIED_STORAGE_KEY = 'sc_external_chat_verified';
const EXTERNAL_MESSAGES_STORAGE_KEY = 'sc_external_chat_messages_v1';
const MAX_STORED_EXTERNAL_MESSAGES = 40;

type StoredVerificationState = Readonly<{
  sessionId: string;
  verifiedOrderNumber: string | null;
}>;

type StoredMessagesPayload = Readonly<{
  sessionId: string;
  messages: readonly ChatTimelineMessage[];
}>;

type SupportTopicId = 'menu' | 'estimasi' | 'pembayaran' | 'pesanan' | 'pengiriman' | 'keluhan';

interface SupportTopicCategory {
  readonly id: SupportTopicId;
  readonly title: string;
  readonly subtitle: string;
  readonly iconSrc: string;
  readonly needsVerificationHint?: boolean;
  readonly faqs: readonly string[];
}

const SUPPORT_TOPICS: readonly SupportTopicCategory[] = [
  {
    id: 'menu',
    title: 'Menu & Paket',
    subtitle: 'Nasi boks, prasmanan, aqiqah',
    iconSrc: '/icons/cs/menu-paket.png',
    faqs: [
      'Menu nasi box apa saja yang tersedia beserta harganya?',
      'Ada pilihan paket prasmanan atau wedding all-in apa saja?',
      'Apakah menu lauk dan kartu ucapan bisa di-custom?',
    ],
  },
  {
    id: 'estimasi',
    title: 'Estimasi Biaya',
    subtitle: 'Simulasi porsi & anggaran',
    iconSrc: '/icons/cs/estimasi-biaya.png',
    faqs: [
      'Hitung estimasi biaya 100 porsi Nasi Box Ayam Goreng Lengkuas',
      'Rekomendasi paket nasi boks untuk acara rapat 75 orang',
      'Berapa perkiraan biaya paket aqiqah 1 kambing plus 50 boks?',
    ],
  },
  {
    id: 'pembayaran',
    title: 'Pemesanan & DP',
    subtitle: 'Aturan DP 60% & pelunasan',
    iconSrc: '/icons/cs/pembayaran-dp.png',
    faqs: [
      'Bagaimana aturan minimal DP 60% dan jadwal pelunasan?',
      'Pemesanan minimal dilakukan H-berapa sebelum hari acara?',
      'Metode pembayaran apa saja yang diterima Catering Si Kembar?',
    ],
  },
  {
    id: 'pesanan',
    title: 'Status Pesanan',
    subtitle: 'Progres pesanan & jadwal',
    iconSrc: '/icons/cs/status-pesanan.png',
    needsVerificationHint: true,
    faqs: [
      'Bagaimana cara cek status pesanan saya saat ini?',
      'Saya ingin mengecek sisa tagihan dan status pelunasan pesanan saya',
      'Apakah jumlah porsi atau jam antar pesanan masih bisa diubah?',
    ],
  },
  {
    id: 'pengiriman',
    title: 'Pengiriman',
    subtitle: 'Area Sleman, Jogja & takeout',
    iconSrc: '/icons/cs/pengiriman.png',
    faqs: [
      'Area mana saja di Sleman dan Yogyakarta yang dilayani pengantaran?',
      'Jam operasional pengantaran dan ambil pesanan (takeout) pukul berapa?',
      'Apakah ada biaya tambahan ongkir untuk luar area Maguwoharjo?',
    ],
  },
  {
    id: 'keluhan',
    title: 'Keluhan & Kendala',
    subtitle: 'Lapor kendala ke tim CS',
    iconSrc: '/icons/cs/keluhan-kendala.png',
    needsVerificationHint: true,
    faqs: [
      'Saya ingin melaporkan kendala pada pesanan saya',
      'Pesanan saya mengalami keterlambatan pengiriman, mohon bantuan pengecekan',
      'Ada item menu yang kurang atau tidak sesuai pada pesanan yang diterima',
    ],
  },
];

const POPULAR_FAQS: readonly { readonly topicId: SupportTopicId; readonly question: string }[] = [
  { topicId: 'menu', question: 'Menu nasi box apa saja yang tersedia beserta harganya?' },
  {
    topicId: 'estimasi',
    question: 'Hitung estimasi biaya 100 porsi Nasi Box Ayam Goreng Lengkuas',
  },
  { topicId: 'pembayaran', question: 'Bagaimana aturan minimal DP 60% dan cara pemesanan?' },
  { topicId: 'keluhan', question: 'Saya ingin melaporkan kendala pada pesanan saya' },
];

const CUSTOMER_QUICK_PROMPTS: readonly ChatPromptSuggestionItem[] = [
  {
    id: 'ext-menu-list',
    category: 'Menu & Paket',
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
    category: 'Pemesanan & DP',
    prompt: 'Bagaimana aturan minimal DP 60% dan jadwal pelunasan?',
    icon: 'policy',
  },
  {
    id: 'ext-complaint',
    category: 'Keluhan & Kendala',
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
      window.sessionStorage.removeItem(EXTERNAL_MESSAGES_STORAGE_KEY);
    }
  } catch {
    // Ignore private browsing storage restrictions.
  }
  notifyStorageListeners();
}

function readStoredMessagesRaw(): string | null {
  try {
    return window.sessionStorage.getItem(EXTERNAL_MESSAGES_STORAGE_KEY);
  } catch {
    return null;
  }
}

function parseStoredMessages(
  raw: string | null,
  sessionId: string | null,
): readonly ChatTimelineMessage[] {
  if (!raw || !sessionId) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StoredMessagesPayload>;
    if (parsed && parsed.sessionId === sessionId && Array.isArray(parsed.messages)) {
      return parsed.messages.filter(
        (item): item is ChatTimelineMessage =>
          typeof item === 'object' &&
          item !== null &&
          typeof item.id === 'string' &&
          (item.sender === 'user' || item.sender === 'assistant') &&
          typeof item.text === 'string',
      );
    }
  } catch {
    // Ignore malformed sessionStorage payload.
  }
  return [];
}

function writeStoredMessages(
  sessionId: string | null,
  messages: readonly ChatTimelineMessage[],
): void {
  try {
    if (sessionId && messages.length > 0) {
      const payload: StoredMessagesPayload = {
        sessionId,
        messages: messages.slice(-MAX_STORED_EXTERNAL_MESSAGES),
      };
      window.sessionStorage.setItem(EXTERNAL_MESSAGES_STORAGE_KEY, JSON.stringify(payload));
    } else {
      window.sessionStorage.removeItem(EXTERNAL_MESSAGES_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / private browsing errors.
  }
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
  const storedMessagesRaw = useSyncExternalStore(
    subscribeStoredSession,
    readStoredMessagesRaw,
    getServerNullSnapshot,
  );

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [localMessages, setLocalMessages] = useState<readonly ChatTimelineMessage[] | null>(null);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [selectedTopicId, setSelectedTopicId] = useState<SupportTopicId | null>(null);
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
  const [showQuickPrompts, setShowQuickPrompts] = useState(false);
  const [isTextareaScrollable, setIsTextareaScrollable] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [handoffDraft, setHandoffDraft] = useState('');
  const [handoffCopyState, setHandoffCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const activeSessionId = sessionId ?? storedSessionId;
  const hydratedVerification = parseStoredVerification(storedVerificationRaw, activeSessionId);
  const hydratedMessages = useMemo(
    () => parseStoredMessages(storedMessagesRaw, activeSessionId),
    [storedMessagesRaw, activeSessionId],
  );
  const messages = localMessages ?? hydratedMessages;
  const updateMessages = (
    updater: (prev: readonly ChatTimelineMessage[]) => readonly ChatTimelineMessage[],
  ) => {
    setLocalMessages((prev) => updater(prev ?? hydratedMessages));
  };
  const isCustomerVerified = verifiedOverride ?? hydratedVerification !== null;
  const verifiedOrderNumber =
    verifiedOrderOverride ?? hydratedVerification?.verifiedOrderNumber ?? null;

  const localMsgSeqRef = useRef(1);
  const timelineEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const verifyOrderInputRef = useRef<HTMLInputElement>(null);

  const hasConversation = messages.length > 0 || isSending;
  const selectedTopic = SUPPORT_TOPICS.find((topic) => topic.id === selectedTopicId) ?? null;

  useEffect(() => {
    if (activeSessionId && localMessages !== null) {
      writeStoredMessages(activeSessionId, localMessages);
    }
  }, [activeSessionId, localMessages]);

  useEffect(() => {
    if (verifyPanelOpen) {
      verifyOrderInputRef.current?.focus();
    }
  }, [verifyPanelOpen]);

  const scrollToLatest = () => {
    timelineEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  useEffect(() => {
    if (messages.length > 0 || isSending) {
      timelineEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages.length, isSending]);

  useEffect(() => {
    if (!handoffOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setHandoffOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handoffOpen]);

  const detectedTicketNumber = extractLatestTicketNumber(messages);
  const detectedOrderNumber = extractLatestOrderNumber(messages, verifiedOrderNumber);

  const openAdminHandoff = () => {
    const summary = buildCustomerHandoffSummary({
      messages,
      verifiedOrderNumber,
    });
    setHandoffDraft(summary);
    setHandoffCopyState('idle');
    setHandoffOpen(true);
  };

  const handleCopyHandoffSummary = () => {
    setHandoffCopyState('copied');
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(handoffDraft).catch(() => {
        setHandoffCopyState('failed');
      });
    } else {
      setHandoffCopyState('failed');
    }
    window.setTimeout(() => {
      setHandoffCopyState('idle');
    }, 1800);
  };

  const handleResetConversation = () => {
    setSessionId(null);
    writeStoredSessionId(null);
    setLocalMessages([]);
    setStreamingMessageId(null);
    setSelectedTopicId(null);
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
    setVerifyPanelOpen(false);
    setHandoffOpen(false);
    setHandoffDraft('');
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
    updateMessages((prev) => [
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

      setStreamingMessageId(assistantId);
      updateMessages((prev) => [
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
      updateMessages((prev) => prev.filter((item) => item.id !== optimisticId));
      setSendError(feedback);
      setLastFailedQuestion(trimmed);
      setDraft(trimmed);
      if (feedback.status === 403 || feedback.status === 422) {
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

  const renderComposerForm = (centered: boolean) => (
    <form onSubmit={handleSubmit} className="mx-auto w-full max-w-3xl">
      {!centered && messages.length > 0 ? (
        <div className="mb-2">
          <ChatComposerSuggestionsBar
            suggestions={CUSTOMER_QUICK_PROMPTS}
            disabled={isSending || !isOnline}
            isOpen={showQuickPrompts}
            onToggleOpen={() => setShowQuickPrompts((prev) => !prev)}
            onSelectPrompt={(prompt) => void sendQuestion(prompt)}
          />
        </div>
      ) : null}

      <div
        className={cn(
          'rounded-2xl border border-[#e5e0d8] bg-white transition-[border-color,box-shadow] duration-150 focus-within:border-[#8f181b]/65 focus-within:ring-4 focus-within:ring-[#8f181b]/[0.08]',
          centered
            ? 'p-3 shadow-[0_14px_34px_-16px_rgba(28,25,23,0.12)] sm:p-3.5'
            : 'p-2 shadow-[0_10px_28px_-12px_rgba(28,25,23,0.12)] sm:p-2.5',
        )}
      >
        <label htmlFor="external-chat-input" className="sr-only">
          Tulis pertanyaan Anda untuk Customer Service Catering Si Kembar
        </label>
        <textarea
          ref={textareaRef}
          id="external-chat-input"
          data-inner-input="true"
          rows={centered ? 2 : 1}
          value={draft}
          maxLength={MAX_CHAT_MESSAGE_LENGTH}
          disabled={isSending || !isOnline}
          onChange={(event) => {
            setDraft(event.target.value);
            event.target.style.height = 'auto';
            const maxH = centered ? 150 : 136;
            const nextHeight = Math.min(event.target.scrollHeight, maxH);
            event.target.style.height = `${nextHeight}px`;
            setIsTextareaScrollable(event.target.scrollHeight > maxH);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void sendQuestion(draft);
            }
          }}
          placeholder="Tanya menu nasi boks, estimasi 100 porsi, aturan DP, atau kendala pesanan..."
          className={cn(
            'w-full resize-none border-0 bg-transparent px-2 py-1.5 font-sans text-[16px] sm:text-[15px] font-normal leading-6 text-[#1c1917] placeholder:text-[#78716c] focus:outline-none focus-visible:outline-none disabled:opacity-60',
            centered ? 'min-h-[48px] max-h-[150px]' : 'min-h-[40px] max-h-[136px]',
            isTextareaScrollable ? 'overflow-y-auto' : 'overflow-y-hidden',
          )}
        />

        <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-[#f2eee7] px-1 pt-2">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setVerifyPanelOpen((prev) => !prev)}
              className={cn(
                'inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-[background-color,border-color,color,transform] duration-150 motion-safe:enabled:active:scale-[0.96]',
                isCustomerVerified
                  ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]'
                  : pendingVerification
                    ? 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]'
                    : 'border-[#e7e2da] bg-[#faf9f7] text-[#57534e] hover:border-[#8f181b]/35 hover:text-[#8f181b]',
              )}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {isCustomerVerified
                  ? `Terverifikasi${verifiedOrderNumber ? ` · ${verifiedOrderNumber}` : ''}`
                  : pendingVerification
                    ? `Siap: ${pendingVerification.orderNumber}`
                    : 'Verifikasi Pesanan'}
              </span>
            </button>

            <button
              type="button"
              onClick={openAdminHandoff}
              className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full border border-[#e7e2da] bg-white px-3 text-xs font-medium text-[#302b25] shadow-[0_1px_2px_rgba(28,25,23,0.06)] transition-[background-color,border-color,color,transform] duration-150 hover:border-[#15803d]/40 hover:bg-[#f0fdf4] hover:text-[#166534] motion-safe:enabled:active:scale-[0.96]"
            >
              <MessageCircle className="h-3.5 w-3.5 shrink-0 text-[#15803d]" aria-hidden="true" />
              <span>Chat Admin</span>
            </button>

            {draft.length > 1600 ? (
              <span className="text-[11px] font-medium tabular-nums text-[#57534e]">
                {draft.length.toLocaleString('id-ID')} /{' '}
                {MAX_CHAT_MESSAGE_LENGTH.toLocaleString('id-ID')}
              </span>
            ) : (
              <span className="hidden text-[11px] font-normal text-[#8c8379] md:inline">
                Enter untuk kirim · Shift+Enter baris baru
              </span>
            )}
          </div>

          <button
            type="submit"
            disabled={isSending || !isOnline || draft.trim().length === 0}
            aria-label="Kirim pertanyaan"
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#8f181b] text-white shadow-[0_6px_16px_-6px_rgba(143,24,27,0.55)] transition-[background-color,transform,opacity] duration-150 hover:bg-[#751215] motion-safe:enabled:active:scale-[0.96] disabled:cursor-not-allowed disabled:bg-[#dcd7cf] disabled:shadow-none sm:w-auto sm:gap-1.5 sm:px-4"
          >
            <ArrowUp className="h-4 w-4" aria-hidden="true" />
            <span className="hidden text-xs font-medium sm:inline">Kirim</span>
          </button>
        </div>
      </div>
    </form>
  );

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip bg-[#faf9f7] font-sans text-[#1c1917]">
      {/* Signature Landing-Style Culinary Arch Pattern + Warm Ambient Wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 68% 40% at 12% 0%, rgba(199, 150, 69, 0.14) 0%, transparent 62%), radial-gradient(ellipse 64% 42% at 88% 2%, rgba(143, 24, 27, 0.09) 0%, transparent 60%), radial-gradient(ellipse 75% 34% at 50% 100%, rgba(143, 24, 27, 0.09) 0%, transparent 68%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='48' viewBox='0 0 80 48'%3E%3Cg fill='none' stroke='%238f181b' stroke-opacity='0.09' stroke-width='1'%3E%3Cpath d='M0 48a40 40 0 0 1 80 0'/%3E%3Cpath d='M-40 24a40 40 0 0 1 80 0'/%3E%3Cpath d='M40 24a40 40 0 0 1 80 0'/%3E%3Cpath d='M40 8 43 11 40 14 37 11Z' fill='%23c79645' fill-opacity='0.28' stroke='none'/%3E%3Cpath d='M0 32 3 35 0 38 -3 35Z' fill='%23c79645' fill-opacity='0.28' stroke='none'/%3E%3Cpath d='M80 32 83 35 80 38 77 35Z' fill='%23c79645' fill-opacity='0.28' stroke='none'/%3E%3C/g%3E%3C/svg%3E")`,
          backgroundSize: '80px 48px',
          maskImage:
            'radial-gradient(ellipse 92% 88% at 50% 48%, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0.92) 72%, rgba(0,0,0,1) 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 92% 88% at 50% 48%, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0.92) 72%, rgba(0,0,0,1) 100%)',
        }}
      />

      {/* Clean Compact Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[#e8e3db]/80 bg-[#faf9f7]/88 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <Link
              href="/"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#e5e0d8] bg-white px-3 text-xs font-medium text-[#4c443b] shadow-[0_1px_2px_rgba(28,25,23,0.04)] transition-colors duration-150 hover:border-[#8f181b]/30 hover:text-[#8f181b]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Beranda</span>
            </Link>

            <div className="flex min-w-0 items-center gap-2.5">
              <Image
                src="/logo-katering-si-kembar.png"
                alt="Logo Catering Si Kembar"
                width={34}
                height={34}
                className="h-8 w-8 shrink-0 rounded-full border border-[#e5e0d8] bg-white object-cover sm:h-9 sm:w-9"
                priority
              />
              <div className="min-w-0">
                <h1 className="truncate text-sm font-semibold tracking-tight text-[#1c1917] sm:text-[15px]">
                  Catering Si Kembar
                </h1>
                <p className="truncate text-[11px] font-normal text-[#635a4f]">
                  Pusat Bantuan &amp; Customer Service
                </p>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              href="/paket"
              className="hidden min-h-[38px] items-center gap-1.5 rounded-full border border-[#e5e0d8] bg-white px-3.5 text-xs font-medium text-[#4c443b] transition-colors duration-150 hover:border-[#8f181b]/30 hover:text-[#8f181b] md:inline-flex"
            >
              <UtensilsCrossed className="h-3.5 w-3.5 text-[#8f181b]" aria-hidden="true" />
              <span>Paket &amp; Harga</span>
            </Link>

            {hasConversation ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResetConversation}
                disabled={isSending}
                className="min-h-[38px] gap-1.5 rounded-full border-[#e5e0d8] bg-white px-3.5 text-xs font-medium text-[#1c1917] hover:bg-[#f3f1ed]"
              >
                <MessageSquarePlus className="h-3.5 w-3.5 text-[#8f181b]" aria-hidden="true" />
                <span className="hidden sm:inline">Percakapan Baru</span>
              </Button>
            ) : null}

            <Link
              href="/login"
              className="hidden min-h-[38px] items-center rounded-full px-3 text-xs font-medium text-[#635a4f] transition-colors duration-150 hover:bg-white hover:text-[#1c1917] sm:inline-flex"
            >
              Masuk Staf
            </Link>
          </div>
        </div>
      </header>

      {/* Collapsible Customer Order Verification Panel (sticky under header so it stays visible after long chats, Q-10) */}
      {verifyPanelOpen ? (
        <div className="sticky top-[57px] z-30 border-b border-[#e5e0d8] bg-white/95 shadow-[0_12px_28px_-14px_rgba(28,25,23,0.12)] backdrop-blur-sm">
          <div className="mx-auto w-full max-w-4xl px-4 py-4 sm:px-6">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#8f181b]" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-[#1c1917]">
                    Verifikasi Pesanan (Opsional)
                  </p>
                  <p className="text-xs font-normal text-[#635a4f]">
                    Diperlukan hanya bila Anda ingin mengecek status pesanan, tagihan DP, atau
                    melaporkan kendala pesanan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVerifyPanelOpen(false)}
                aria-label="Tutup panel verifikasi pesanan"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#635a4f] hover:bg-[#f3f1ed] hover:text-[#1c1917]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={handleSaveVerification}
              className="grid grid-cols-1 gap-3 sm:grid-cols-3"
            >
              <div>
                <label
                  htmlFor="ext-order-number"
                  className="mb-1 block text-xs font-medium text-[#1c1917]"
                >
                  Nomor Pesanan
                </label>
                <input
                  ref={verifyOrderInputRef}
                  id="ext-order-number"
                  type="text"
                  value={orderNumberInput}
                  onChange={(event) => setOrderNumberInput(event.target.value)}
                  placeholder="Contoh: ORD-20261215-001"
                  className="min-h-[42px] w-full rounded-xl border border-[#d6d3cd] bg-[#faf9f7] px-3 text-sm font-normal text-[#1c1917] placeholder:text-[#78716c] focus:border-[#8f181b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#8f181b]/15"
                />
              </div>
              <div>
                <label
                  htmlFor="ext-phone"
                  className="mb-1 block text-xs font-medium text-[#1c1917]"
                >
                  Nomor WhatsApp Pemesan
                </label>
                <input
                  id="ext-phone"
                  type="tel"
                  value={phoneInput}
                  onChange={(event) => setPhoneInput(event.target.value)}
                  placeholder="Contoh: 081234567890"
                  className="min-h-[42px] w-full rounded-xl border border-[#d6d3cd] bg-[#faf9f7] px-3 text-sm font-normal text-[#1c1917] placeholder:text-[#78716c] focus:border-[#8f181b] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#8f181b]/15"
                />
              </div>
              <div className="flex items-end gap-2">
                <Button
                  type="submit"
                  className="min-h-[42px] flex-1 rounded-xl text-xs font-medium"
                >
                  Simpan Verifikasi
                </Button>
                {pendingVerification ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleClearVerification}
                    className="min-h-[42px] rounded-xl text-xs font-medium"
                  >
                    Hapus
                  </Button>
                ) : null}
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Main Full-Page Workspace */}
      <main id="konten-utama" tabIndex={-1} className="relative z-10 flex flex-1 flex-col">
        {/* Global Alerts */}
        {!isOnline || verificationFeedback || showFallbackNotice || sendError ? (
          <div className="mx-auto w-full max-w-4xl space-y-2 px-4 pt-4 sm:px-6">
            {!isOnline ? (
              <StatusBanner
                tone="warning"
                title="Koneksi internet terputus"
                detail="Periksa jaringan Anda agar dapat mengirim pertanyaan ke Customer Service Catering Si Kembar."
              />
            ) : null}

            {verificationFeedback ? (
              <div
                role="status"
                className="flex items-center justify-between gap-2 rounded-xl border border-[#e5e0d8] bg-white/95 px-3.5 py-2.5 text-xs font-medium text-[#1c1917] shadow-xs"
              >
                <span>{verificationFeedback}</span>
                <button
                  type="button"
                  onClick={() => setVerificationFeedback(null)}
                  aria-label="Tutup pemberitahuan verifikasi"
                  className="text-[#635a4f] hover:text-[#1c1917]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : null}

            {showFallbackNotice ? (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>
                  Layanan AI sedang dalam mode terbatas. Anda juga bisa menghubungi admin WhatsApp
                  kami untuk respon cepat.
                </span>
              </div>
            ) : null}

            {sendError ? (
              <StatusBanner
                tone={sendError.tone}
                title={sendError.title}
                detail={sendError.detail}
                {...(sendError.retryable && lastFailedQuestion
                  ? {
                      actionLabel: 'Coba Kirim Lagi',
                      onAction: () => void sendQuestion(lastFailedQuestion),
                    }
                  : {})}
              />
            ) : null}
          </div>
        ) : null}

        {!hasConversation ? (
          /* Clean Modern Customer Service Welcome: Header -> Topics -> FAQ -> Composer */
          <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6 sm:py-10">
            {/* Mascot & Refined Plus Jakarta Sans Heading */}
            <div className="mb-6 flex flex-col items-center text-center">
              <div className="mb-3.5 h-16 w-16 overflow-hidden rounded-full border-2 border-white bg-[#faf9f7] shadow-[0_10px_24px_-10px_rgba(143,24,27,0.34)] ring-2 ring-[#c79645]/40">
                <Image
                  src="/ai-mascot-avatar.png"
                  alt="Maskot Customer Service Catering Si Kembar"
                  width={64}
                  height={64}
                  priority
                  className="h-full w-full object-cover"
                />
              </div>

              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8f181b]">
                Customer Service · Catering Si Kembar Jogja
              </p>
              <h2 className="max-w-2xl text-balance text-[26px] font-semibold leading-[1.22] tracking-[-0.025em] text-[#1c1917] sm:text-[34px]">
                Halo! Ada yang bisa kami bantu hari ini?
              </h2>
              <p className="mt-2 max-w-xl text-pretty text-sm font-normal leading-relaxed text-[#635a4f] sm:text-[15px]">
                Tanya katalog menu &amp; harga 2026, simulasi biaya porsi, aturan DP, hingga pantau
                atau laporkan kendala pesanan.
              </p>
            </div>

            {/* 6 Help-Center Topic Category Cards (Above Composer) */}
            <section aria-label="Pilih topik bantuan" className="w-full max-w-3xl">
              <div className="mb-2.5 flex items-center justify-between gap-2 px-0.5">
                <h3 className="text-[13px] font-semibold text-[#302b25]">
                  Pilih topik sesuai kebutuhan Anda
                </h3>
                {selectedTopic ? (
                  <button
                    type="button"
                    onClick={() => setSelectedTopicId(null)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#8f181b] hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Semua Topik</span>
                  </button>
                ) : (
                  <span className="hidden text-xs font-normal text-[#78716c] sm:inline">
                    Klik topik untuk lihat FAQ terkait
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
                {SUPPORT_TOPICS.map((topic) => {
                  const isActive = selectedTopicId === topic.id;
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() =>
                        setSelectedTopicId((curr) => (curr === topic.id ? null : topic.id))
                      }
                      className={cn(
                        'group flex flex-col items-start gap-2 rounded-2xl border bg-white/95 p-3 text-left backdrop-blur-[2px] transition-[border-color,background-color,box-shadow,transform] duration-150 hover:-translate-y-0.5 hover:border-[#8f181b]/35 hover:shadow-[0_10px_22px_-14px_rgba(143,24,27,0.28)] sm:flex-row sm:items-center sm:gap-3 sm:p-3.5',
                        isActive
                          ? 'border-[#8f181b]/55 bg-[#fdf8f7] shadow-[0_8px_20px_-14px_rgba(143,24,27,0.3)] ring-1 ring-[#8f181b]/15'
                          : 'border-[#e7e2da] shadow-[0_2px_6px_-3px_rgba(28,25,23,0.06)]',
                      )}
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#faf7f2] p-1.5 transition-transform duration-150 group-hover:scale-105 sm:h-12 sm:w-12">
                        <Image
                          src={topic.iconSrc}
                          alt=""
                          width={40}
                          height={40}
                          className="h-full w-full object-contain"
                        />
                      </div>
                      <div className="w-full min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[13px] font-semibold leading-snug text-[#1c1917] group-hover:text-[#8f181b] sm:text-sm">
                            {topic.title}
                          </span>
                          <ChevronRight
                            className={cn(
                              'hidden h-3.5 w-3.5 shrink-0 text-[#a59a8c] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#8f181b] sm:inline-block',
                              isActive && 'text-[#8f181b]',
                            )}
                            aria-hidden="true"
                          />
                        </div>
                        <p className="mt-0.5 text-[11px] font-normal leading-snug text-[#635a4f]">
                          {topic.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Pertanyaan Sering Ditanyakan / Suggestion Prompts (Directly Above Composer) */}
            <section
              aria-label="Pertanyaan sering ditanyakan"
              className="mt-5 mb-4 w-full max-w-3xl"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-1.5">
                  <HelpCircle className="h-3.5 w-3.5 text-[#8f181b]" aria-hidden="true" />
                  <h3 className="text-[13px] font-semibold text-[#302b25]">
                    {selectedTopic
                      ? `FAQ · ${selectedTopic.title}`
                      : 'Pertanyaan Sering Ditanyakan (FAQ)'}
                  </h3>
                </div>
                {selectedTopic?.needsVerificationHint && !isCustomerVerified ? (
                  <button
                    type="button"
                    onClick={() => setVerifyPanelOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#8f181b] hover:underline"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Verifikasi Nomor Pesanan</span>
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2">
                {(selectedTopic
                  ? selectedTopic.faqs
                  : POPULAR_FAQS.map((item) => item.question)
                ).map((question) => (
                  <button
                    key={question}
                    type="button"
                    disabled={isSending || !isOnline}
                    onClick={() => void sendQuestion(question)}
                    className="inline-flex min-h-[38px] items-center gap-2 rounded-full border border-[#e5e0d8] bg-white/95 px-3.5 py-1.5 text-left text-xs font-medium text-[#302b25] shadow-[0_1px_4px_-2px_rgba(28,25,23,0.06)] transition-[border-color,background-color,color,transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:border-[#8f181b]/35 hover:bg-[#fdfaf9] hover:text-[#8f181b] hover:shadow-[0_8px_16px_-10px_rgba(143,24,27,0.24)] disabled:opacity-50 sm:text-[12.5px]"
                  >
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#c79645]"
                      aria-hidden="true"
                    />
                    <span>{question}</span>
                  </button>
                ))}
              </div>
            </section>

            {/* Clean Elevated Composer */}
            {renderComposerForm(true)}
          </div>
        ) : (
          /* Full-Height Active Conversation Thread */
          <div className="flex flex-1 flex-col">
            <div
              className="mx-auto w-full max-w-3xl flex-1 space-y-3 px-4 py-4 sm:px-6 sm:py-5"
              aria-live="polite"
              aria-label="Percakapan dengan Customer Service Catering Si Kembar"
            >
              {messages.map((msg) => {
                const isUser = msg.sender === 'user';
                const sources = msg.sources ?? [];
                const isLatestAssistant = !isUser && msg.id === latestAssistantId;
                const shouldStream = !isUser && msg.id === streamingMessageId;
                const showAdminHandoffBar =
                  isLatestAssistant && !shouldStream && shouldSuggestAdminHandoff(msg);

                return (
                  <div
                    key={msg.id}
                    className={cn(
                      'min-w-0 rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3',
                      isUser
                        ? 'ml-auto w-fit max-w-[85%] rounded-br-md bg-[#8f181b] font-normal text-white shadow-[0_1px_2px_rgba(28,25,23,0.12),0_4px_12px_-6px_rgba(143,24,27,0.45)] sm:max-w-[70%]'
                        : msg.isFallback
                          ? 'mr-auto max-w-[94%] rounded-bl-md border border-amber-300 bg-amber-50/95 text-[#1c1917] shadow-[0_1px_2px_rgba(28,25,23,0.06)] sm:max-w-[82%]'
                          : 'mr-auto max-w-[94%] rounded-bl-md border border-[#e6e1d9] bg-white/95 text-[#1c1917] shadow-[0_0_0_1px_rgba(28,25,23,0.03),0_1px_2px_rgba(28,25,23,0.07),0_3px_4px_-2px_rgba(28,25,23,0.05)] sm:max-w-[82%]',
                    )}
                  >
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-semibold">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isUser ? (
                          <>
                            <User className="h-3.5 w-3.5 shrink-0 opacity-90" aria-hidden="true" />
                            <span>Anda</span>
                          </>
                        ) : (
                          <>
                            <Image
                              src="/ai-mascot-avatar.png"
                              alt=""
                              width={20}
                              height={20}
                              loading="eager"
                              className="h-5 w-5 shrink-0 rounded-full border border-[#dfdcd5] bg-[#faf9f7] object-cover"
                            />
                            <span className="text-[#8f181b]">Customer Service</span>
                          </>
                        )}
                        {!isUser && msg.isFallback ? (
                          <Badge
                            variant="outline"
                            className="border-amber-400 bg-amber-100 px-1.5 py-0 text-[10px] font-medium text-amber-950"
                          >
                            Mode Terbatas
                          </Badge>
                        ) : null}
                      </div>

                      {msg.createdAt ? (
                        <span className="text-[10.5px] font-normal tabular-nums opacity-70">
                          {formatTanggalWaktuIndonesia(msg.createdAt)}
                        </span>
                      ) : null}
                    </div>

                    {isUser ? (
                      <p className="whitespace-pre-wrap break-words text-[13.5px] leading-[1.58] sm:text-[14px]">
                        {msg.text}
                      </p>
                    ) : (
                      <StreamingChatMarkdown
                        content={msg.text}
                        animate={shouldStream}
                        compact
                        onProgress={scrollToLatest}
                        onComplete={() => {
                          setStreamingMessageId((curr) => (curr === msg.id ? null : curr));
                        }}
                      />
                    )}

                    {!isUser && msg.verificationNote ? (
                      <div className="mt-2.5 rounded-xl border border-[#e5e0d8] bg-[#faf9f7] px-3 py-2 text-xs font-normal text-[#4c443b]">
                        {msg.verificationNote}
                      </div>
                    ) : null}

                    {isLatestAssistant && msg.pendingConfirmation ? (
                      <ChatPendingConfirmationCard
                        confirmation={msg.pendingConfirmation}
                        disabled={isSending || !isOnline}
                        onConfirm={() => void sendQuestion('Ya, konfirmasi')}
                        onCancel={() => void sendQuestion('Batal')}
                      />
                    ) : null}

                    {showAdminHandoffBar ? (
                      <div className="mt-3 flex flex-col gap-2 rounded-xl border border-[#e7e2da] bg-[#faf9f7] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#1c1917]">
                            Perlu bantuan langsung dari admin?
                          </p>
                          <p className="text-[11.5px] text-[#635a4f]">
                            Lanjut ke WhatsApp Admin dengan ringkasan percakapan ini agar tidak
                            perlu menjelaskan ulang.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={openAdminHandoff}
                          className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-white px-3 text-xs font-semibold text-[#166534] shadow-[0_0_0_1px_rgba(22,101,52,0.18),0_1px_2px_rgba(28,25,23,0.08)] transition-[background-color,transform] duration-150 hover:bg-[#f0fdf4] motion-safe:enabled:active:scale-[0.96]"
                        >
                          <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Lanjut ke WA Admin</span>
                        </button>
                      </div>
                    ) : null}

                    {!isUser && sources.length > 0 ? (
                      <details className="mt-2.5 border-t border-[#ece7df] pt-2">
                        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11.5px] font-medium text-[#8f181b] hover:underline">
                          <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Sumber Referensi ({sources.length})</span>
                          <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </summary>
                        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {sources.map((src, index) => {
                            const meta = buildSourceMetadataDisplay(src);
                            const isOperationalDb = src.category === 'operational_db';
                            return (
                              <div
                                key={`${src.source}-${src.chunkId ?? index}`}
                                className="rounded-xl border border-[#e5e0d8] bg-[#faf9f7] p-2 text-[11.5px]"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="font-medium text-[#1c1917]">{meta.source}</span>
                                  <Badge
                                    variant="outline"
                                    className="shrink-0 gap-1 border-[#bbf7d0] bg-[#f0fdf4] text-[10px] font-medium text-[#166534]"
                                  >
                                    <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                                    {isOperationalDb ? 'Data Katalog' : 'Terverifikasi'}
                                  </Badge>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </details>
                    ) : null}
                  </div>
                );
              })}

              {isSending ? <ChatTypingIndicator label="Customer Service" /> : null}

              <div ref={timelineEndRef} />
            </div>

            {/* Sticky Bottom Floating Composer */}
            <div className="sticky bottom-0 z-20 border-t border-[#e5e0d8]/75 bg-[#faf9f7]/88 px-4 py-2.5 backdrop-blur-md sm:px-6 sm:py-3.5">
              {renderComposerForm(false)}
            </div>
          </div>
        )}
      </main>

      {/* Tactile Admin WhatsApp Handoff Modal / Bottom Sheet */}
      {handoffOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="handoff-dialog-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setHandoffOpen(false);
            }
          }}
        >
          <div className="w-full max-w-lg overscroll-contain rounded-t-2xl bg-white p-5 shadow-[0_0_0_1px_rgba(28,25,23,0.08),0_12px_32px_-8px_rgba(28,25,23,0.22)] sm:rounded-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5">
                <h2 id="handoff-dialog-title" className="text-base font-semibold text-[#1c1917]">
                  Lanjut ke WhatsApp Admin
                </h2>
                <p className="text-[13px] leading-5 text-[#635a4f]">
                  Ringkasan obrolan sudah disiapkan otomatis. Anda bisa memeriksa atau menambah
                  detail sebelum membuka WhatsApp.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHandoffOpen(false)}
                aria-label="Tutup dialog lanjut ke WhatsApp Admin"
                className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#635a4f] transition-colors hover:bg-[#f3f1ed] hover:text-[#1c1917]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {detectedTicketNumber || detectedOrderNumber ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {detectedTicketNumber ? (
                  <span className="inline-flex items-center rounded-full bg-[#fef2f2] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#991b1b] ring-1 ring-[#991b1b]/15">
                    {detectedTicketNumber}
                  </span>
                ) : null}
                {detectedOrderNumber ? (
                  <span className="inline-flex items-center rounded-full bg-[#f5f3ef] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#302b25] ring-1 ring-[#1c1917]/10">
                    {detectedOrderNumber}
                  </span>
                ) : null}
              </div>
            ) : null}

            <div className="mt-3.5 space-y-1.5">
              <label
                htmlFor="handoff-summary-input"
                className="block text-xs font-medium text-[#302b25]"
              >
                Pesan ringkasan untuk Admin
              </label>
              <textarea
                id="handoff-summary-input"
                rows={7}
                value={handoffDraft}
                onChange={(event) => setHandoffDraft(event.target.value)}
                className="w-full overscroll-contain rounded-xl bg-[#f5f2ed] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-[#1c1917] transition-colors focus:bg-[#efebe4] focus:outline-none focus:ring-2 focus:ring-[#8f181b]/45"
              />
            </div>

            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={handleCopyHandoffSummary}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-transparent bg-white px-3.5 text-xs font-semibold text-[#302b25] shadow-[0_0_0_1px_rgba(28,25,23,0.1),0_1px_2px_rgba(28,25,23,0.08)] transition-[background-color,transform] duration-150 hover:bg-[#faf9f7] motion-safe:enabled:active:scale-[0.96] sm:min-h-[38px]"
              >
                {handoffCopyState === 'copied' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#15803d]" aria-hidden="true" />
                    <span className="text-[#15803d]">Ringkasan tersalin</span>
                  </>
                ) : handoffCopyState === 'failed' ? (
                  <span>Gagal menyalin</span>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Salin Ringkasan</span>
                  </>
                )}
              </button>

              <a
                href={buildAdminHandoffWhatsAppUrl(handoffDraft)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setHandoffOpen(false)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#15803d] px-4 text-xs font-semibold text-white shadow-[0_1px_2px_rgba(28,25,23,0.18)] transition-[background-color,transform] duration-150 hover:bg-[#166534] motion-safe:active:scale-[0.96] sm:min-h-[38px]"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                <span>Buka WhatsApp Admin</span>
                <ExternalLink className="h-3.5 w-3.5 opacity-85" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
