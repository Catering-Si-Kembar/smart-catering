'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from 'react';
import Image from 'next/image';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  History,
  Loader2,
  Menu,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  User,
  X,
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
import {
  ChatComposerSuggestionsBar,
  ChatEmptyWelcome,
  type ChatPromptSuggestionItem,
} from '@/components/chat/chat-prompt-suggestions';
import { ChatTypingIndicator, StreamingChatMarkdown } from '@/components/chat/chat-streaming';
import { ChatPendingConfirmationCard, ChatV2StatusBadges } from '@/components/chat/chat-v2-meta';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StatusBanner } from '@/components/ui/status-banner';
import { cn } from '@/lib/utils';

const INTERNAL_QUICK_PROMPTS: readonly ChatPromptSuggestionItem[] = [
  {
    id: 'recipe-100-box',
    category: 'Takaran Resep',
    prompt: 'Berapa bahan untuk 100 box Ayam Goreng Lengkuas?',
    icon: 'recipe',
  },
  {
    id: 'recent-orders',
    category: 'Pesanan Terbaru',
    prompt: 'Cek pesanan terbaru ada apa saja',
    icon: 'orders',
  },
  {
    id: 'dp-policy',
    category: 'Aturan DP & SOP',
    prompt: 'Apa aturan minimal DP katering?',
    icon: 'policy',
  },
  {
    id: 'tomorrow-schedule',
    category: 'Jadwal Produksi',
    prompt: 'Jadwal pesanan besok apa saja?',
    icon: 'schedule',
  },
];

const SESSION_PAGE_LIMIT = 25;
const MESSAGE_PAGE_LIMIT = 50;
const CHAT_FOLDERS_STORAGE_PREFIX = 'sc_internal_chat_folders_v1:';

interface ChatFolder {
  readonly id: string;
  readonly name: string;
}

interface ChatFolderStore {
  readonly folders: readonly ChatFolder[];
  readonly assignments: Readonly<Record<string, string>>;
}

const EMPTY_FOLDER_STORE: ChatFolderStore = {
  folders: [],
  assignments: {},
};

const folderStoreListeners = new Set<() => void>();

function notifyFolderStoreListeners(): void {
  for (const listener of folderStoreListeners) {
    listener();
  }
}

function subscribeFolderStore(callback: () => void): () => void {
  folderStoreListeners.add(callback);
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith(CHAT_FOLDERS_STORAGE_PREFIX)) {
      callback();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    folderStoreListeners.delete(callback);
    window.removeEventListener('storage', onStorage);
  };
}

function readFolderStoreRaw(username: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(`${CHAT_FOLDERS_STORAGE_PREFIX}${username}`);
  } catch {
    return null;
  }
}

function getServerFolderStoreRaw(): null {
  return null;
}

function parseFolderStore(raw: string | null): ChatFolderStore {
  if (!raw) return EMPTY_FOLDER_STORE;
  try {
    const parsed = JSON.parse(raw) as Partial<ChatFolderStore>;
    const folders: ChatFolder[] = Array.isArray(parsed.folders)
      ? parsed.folders
          .filter(
            (item): item is ChatFolder =>
              Boolean(item) &&
              typeof item.id === 'string' &&
              item.id.trim().length > 0 &&
              typeof item.name === 'string' &&
              item.name.trim().length > 0,
          )
          .map((item) => ({ id: item.id.trim(), name: item.name.trim().slice(0, 48) }))
      : [];
    const folderIds = new Set(folders.map((folder) => folder.id));
    const assignments: Record<string, string> = {};
    if (parsed.assignments && typeof parsed.assignments === 'object') {
      for (const [sessionId, folderId] of Object.entries(parsed.assignments)) {
        if (typeof folderId === 'string' && folderIds.has(folderId)) {
          assignments[sessionId] = folderId;
        }
      }
    }
    return { folders, assignments };
  } catch {
    return EMPTY_FOLDER_STORE;
  }
}

function writeFolderStore(username: string, store: ChatFolderStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${CHAT_FOLDERS_STORAGE_PREFIX}${username}`, JSON.stringify(store));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
  notifyFolderStoreListeners();
}

export default function ChatPage() {
  const { user, isOnline } = useSession();

  const [sessions, setSessions] = useState<readonly ChatSessionSummary[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [sessionsError, setSessionsError] = useState<ChatErrorFeedback | null>(null);
  const [sessionsReloadTick, setSessionsReloadTick] = useState(0);
  const [mobileSessionsOpen, setMobileSessionsOpen] = useState(false);

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<readonly ChatTimelineMessage[]>([]);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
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
  const [showQuickPrompts, setShowQuickPrompts] = useState(true);
  const [isTextareaScrollable, setIsTextareaScrollable] = useState(false);

  const folderStoreRaw = useSyncExternalStore(
    subscribeFolderStore,
    () => readFolderStoreRaw(user.username),
    getServerFolderStoreRaw,
  );
  const folderStore = useMemo(() => parseFolderStore(folderStoreRaw), [folderStoreRaw]);

  const updateFolderStore = useCallback(
    (updater: (prev: ChatFolderStore) => ChatFolderStore) => {
      const current = parseFolderStore(readFolderStoreRaw(user.username));
      writeFolderStore(user.username, updater(current));
    },
    [user.username],
  );

  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renamingFolderName, setRenamingFolderName] = useState('');
  const [folderPickerSessionId, setFolderPickerSessionId] = useState<string | null>(null);

  const historyRequestSeqRef = useRef(0);
  const hasAutoSelectedRef = useRef(false);
  const hasConsumedQueryPromptRef = useRef(false);
  const localMsgSeqRef = useRef(1);
  const timelineContainerRef = useRef<HTMLDivElement>(null);
  const timelineEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const activeSession = sessions.find((item) => item.id === activeSessionId) ?? null;
  const firstName = user.name.trim().split(/\s+/)[0] || user.username;

  const validFolderIds = new Set(folderStore.folders.map((folder) => folder.id));
  const sessionsByFolder = new Map<string, ChatSessionSummary[]>();
  for (const folder of folderStore.folders) {
    sessionsByFolder.set(folder.id, []);
  }
  const unfolderedSessions: ChatSessionSummary[] = [];
  for (const session of sessions) {
    const assignedFolderId = folderStore.assignments[session.id];
    if (assignedFolderId && validFolderIds.has(assignedFolderId)) {
      sessionsByFolder.get(assignedFolderId)?.push(session);
    } else {
      unfolderedSessions.push(session);
    }
  }

  const handleCreateFolder = () => {
    const cleaned = newFolderName.trim().slice(0, 48);
    if (!cleaned) return;
    const id = `fld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    updateFolderStore((prev) => ({
      ...prev,
      folders: [...prev.folders, { id, name: cleaned }],
    }));
    setNewFolderName('');
    setIsCreatingFolder(false);
  };

  const handleRenameFolder = (folderId: string) => {
    const cleaned = renamingFolderName.trim().slice(0, 48);
    if (!cleaned) {
      setRenamingFolderId(null);
      setRenamingFolderName('');
      return;
    }
    updateFolderStore((prev) => ({
      ...prev,
      folders: prev.folders.map((folder) =>
        folder.id === folderId ? { ...folder, name: cleaned } : folder,
      ),
    }));
    setRenamingFolderId(null);
    setRenamingFolderName('');
  };

  const handleDeleteFolder = (folderId: string) => {
    updateFolderStore((prev) => {
      const nextAssignments: Record<string, string> = {};
      for (const [sid, fid] of Object.entries(prev.assignments)) {
        if (fid !== folderId) {
          nextAssignments[sid] = fid;
        }
      }
      return {
        folders: prev.folders.filter((folder) => folder.id !== folderId),
        assignments: nextAssignments,
      };
    });
    if (renamingFolderId === folderId) {
      setRenamingFolderId(null);
      setRenamingFolderName('');
    }
  };

  const handleAssignSessionFolder = (sessionId: string, folderId: string | null) => {
    updateFolderStore((prev) => {
      const nextAssignments = { ...prev.assignments };
      if (folderId === null) {
        delete nextAssignments[sessionId];
      } else {
        nextAssignments[sessionId] = folderId;
      }
      return {
        ...prev,
        assignments: nextAssignments,
      };
    });
    setFolderPickerSessionId(null);
  };

  const scrollTimelineToLatest = useCallback(() => {
    timelineEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, []);

  const loadSessionHistory = useCallback(async (sessionId: string) => {
    const seq = ++historyRequestSeqRef.current;
    setActiveSessionId(sessionId);
    setStreamingMessageId(null);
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
        updateFolderStore((prev) => {
          if (!(sessionId in prev.assignments)) return prev;
          const nextAssignments = { ...prev.assignments };
          delete nextAssignments[sessionId];
          return { ...prev, assignments: nextAssignments };
        });
        if (activeSessionId === sessionId) {
          historyRequestSeqRef.current += 1;
          setActiveSessionId(null);
          setMessages([]);
          setHistoryError(null);
          setSendError(null);
          setLastFailedQuestion(null);
          setShowFallbackNotice(false);
        }
        setSessionStatusMessage('Sesi percakapan berhasil dihapus.');
      } catch (error) {
        setSessionsError(formatChatErrorFeedback(error, `/api/v1/chat/sessions/${sessionId}`));
      } finally {
        setDeletingSessionId(null);
      }
    },
    [activeSessionId, deletingSessionId, isClearingAll, updateFolderStore],
  );

  const handleClearAllSessions = useCallback(async () => {
    if (isClearingAll || deletingSessionId) return;
    setIsClearingAll(true);
    try {
      await clearChatSessions();
      historyRequestSeqRef.current += 1;
      setSessions([]);
      updateFolderStore((prev) => ({ ...prev, assignments: {} }));
      setFolderPickerSessionId(null);
      setActiveSessionId(null);
      setMessages([]);
      setStreamingMessageId(null);
      setHistoryError(null);
      setSendError(null);
      setLastFailedQuestion(null);
      setShowFallbackNotice(false);
      setConfirmClearAll(false);
      setSessionStatusMessage('Seluruh riwayat percakapan berhasil dibersihkan.');
    } catch (error) {
      setSessionsError(formatChatErrorFeedback(error, '/api/v1/chat/sessions'));
    } finally {
      setIsClearingAll(false);
    }
  }, [deletingSessionId, isClearingAll, updateFolderStore]);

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

  useEffect(() => {
    if (!sessionStatusMessage) {
      return;
    }
    const timer = window.setTimeout(() => {
      setSessionStatusMessage(null);
    }, 3500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [sessionStatusMessage]);

  useEffect(() => {
    if (hasConsumedQueryPromptRef.current) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const queryPrompt = params.get('q')?.trim();
    if (!queryPrompt) {
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      hasConsumedQueryPromptRef.current = true;
      hasAutoSelectedRef.current = true;
      window.history.replaceState({}, '', '/chat');
      setActiveSessionId(null);
      setMessages([]);
      setDraft(queryPrompt);
      textareaRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    if (!mobileSessionsOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileSessionsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileSessionsOpen]);

  const handleStartNewSession = () => {
    historyRequestSeqRef.current += 1;
    setActiveSessionId(null);
    setMessages([]);
    setStreamingMessageId(null);
    setHistoryError(null);
    setSendError(null);
    setLastFailedQuestion(null);
    setShowFallbackNotice(false);
    setIsLoadingHistory(false);
    setMobileSessionsOpen(false);
    timelineContainerRef.current?.scrollTo({ top: 0 });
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

    const assistantId = `local-assistant-${localMsgSeqRef.current++}`;
    const replyTimestamp = new Date().toISOString();

    try {
      const response = await sendInternalChatMessage({
        message: trimmed,
        ...(targetSessionId ? { sessionId: targetSessionId } : {}),
      });

      setActiveSessionId(response.sessionId);
      setShowFallbackNotice(response.isFallback);
      setStreamingMessageId(assistantId);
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

  const renderSessionRow = (session: ChatSessionSummary) => {
    const isSelected = session.id === activeSessionId;
    const isDeleting = deletingSessionId === session.id;
    const currentFolderId = folderStore.assignments[session.id] ?? null;
    const pickerOpen = folderPickerSessionId === session.id;

    return (
      <div key={session.id} className="space-y-1">
        <div
          className={cn(
            'group flex items-stretch gap-0.5 rounded-xl border transition-colors duration-150',
            isSelected
              ? 'border-[#991b1b]/30 bg-white text-[#1c1917] shadow-[0_1px_2px_rgba(28,25,23,0.06)]'
              : 'border-transparent bg-transparent text-[#1c1917] hover:border-[#dfdcd5] hover:bg-white/80',
          )}
        >
          <button
            type="button"
            onClick={() => handleSelectSession(session.id)}
            aria-current={isSelected ? 'true' : undefined}
            className="min-h-[44px] min-w-0 flex-1 rounded-l-xl px-2.5 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]"
          >
            <p className="truncate text-[13px] font-semibold text-[#1c1917]">
              {session.title?.trim() || 'Percakapan Tanpa Judul'}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#57534e]">
              <span>{session.messageCount} tanya-jawab</span>
              <span>{formatTanggalWaktuIndonesia(session.updatedAt)}</span>
            </div>
          </button>

          {folderStore.folders.length > 0 ? (
            <button
              type="button"
              onClick={() =>
                setFolderPickerSessionId((prev) => (prev === session.id ? null : session.id))
              }
              aria-label={`Pindahkan sesi ${session.title?.trim() || 'Percakapan'} ke folder`}
              aria-expanded={pickerOpen}
              title={
                currentFolderId ? 'Pindahkan atau keluarkan dari folder' : 'Masukkan ke folder'
              }
              className={cn(
                'flex min-h-[44px] w-8 shrink-0 items-center justify-center text-[#57534e] transition-colors duration-150 hover:bg-[#f3f1ed] hover:text-[#991b1b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]',
                pickerOpen && 'bg-[#fef2f2] text-[#991b1b]',
              )}
            >
              <FolderInput className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => handleDeleteSession(session.id)}
            disabled={isDeleting || isClearingAll}
            aria-label={`Hapus sesi ${session.title?.trim() || 'Percakapan Tanpa Judul'}`}
            className="flex min-h-[44px] w-8 shrink-0 items-center justify-center rounded-r-xl text-[#57534e] transition-colors duration-150 hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b] disabled:opacity-50"
          >
            {isDeleting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {pickerOpen ? (
          <div className="ml-2 rounded-lg border border-[#dfdcd5] bg-white p-1.5 shadow-xs">
            <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#57534e]">
              Pindahkan ke folder
            </p>
            <div className="space-y-0.5">
              {folderStore.folders.map((folder) => {
                const isCurrent = currentFolderId === folder.id;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => handleAssignSessionFolder(session.id, folder.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors',
                      isCurrent
                        ? 'bg-[#fef2f2] font-semibold text-[#991b1b]'
                        : 'text-[#1c1917] hover:bg-[#faf9f7]',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Folder className="h-3 w-3 shrink-0 text-[#991b1b]" aria-hidden="true" />
                      <span className="truncate">{folder.name}</span>
                    </span>
                    {isCurrent ? <Check className="h-3 w-3 shrink-0" aria-hidden="true" /> : null}
                  </button>
                );
              })}
              {currentFolderId ? (
                <button
                  type="button"
                  onClick={() => handleAssignSessionFolder(session.id, null)}
                  className="flex w-full items-center gap-1.5 rounded-md border-t border-[#ece7df] px-2 py-1.5 text-left text-xs font-medium text-[#57534e] hover:bg-[#faf9f7] hover:text-[#1c1917]"
                >
                  <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Keluarkan dari folder</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  const renderSessionList = () => (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <History className="h-4 w-4 shrink-0 text-[#991b1b]" aria-hidden="true" />
          <h2 className="whitespace-nowrap text-sm font-bold text-[#1c1917]">
            Riwayat ({sessions.length})
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setIsCreatingFolder((prev) => !prev);
              setNewFolderName('');
            }}
            aria-label="Buat folder percakapan baru"
            title="Buat folder baru"
            className="min-h-[44px] shrink-0 gap-1 px-2 text-xs font-semibold text-[#991b1b] hover:bg-[#fef2f2] sm:min-h-[32px]"
          >
            <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Folder</span>
          </Button>
          {sessions.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmClearAll((prev) => !prev)}
              disabled={isLoadingSessions || isClearingAll}
              aria-label="Bersihkan seluruh riwayat percakapan"
              className="min-h-[44px] shrink-0 px-2 text-xs text-red-700 hover:bg-red-50 hover:text-red-800 sm:min-h-[32px]"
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
            className="min-h-[44px] w-9 shrink-0 px-0 text-xs text-[#57534e] hover:text-[#1c1917] sm:min-h-[32px] sm:w-8"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', isLoadingSessions && 'animate-spin')}
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>

      {/* Inline New Folder Creator */}
      {isCreatingFolder ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            handleCreateFolder();
          }}
          className="flex items-center gap-1 rounded-xl border border-[#991b1b]/30 bg-white p-1.5 shadow-xs"
        >
          <input
            type="text"
            value={newFolderName}
            onChange={(event) => setNewFolderName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setIsCreatingFolder(false);
                setNewFolderName('');
              }
            }}
            placeholder="Nama folder baru..."
            maxLength={48}
            autoFocus
            className="min-w-0 flex-1 bg-transparent px-2 py-1 text-xs font-medium text-[#1c1917] placeholder:text-[#78716c] focus:outline-none"
          />
          <button
            type="submit"
            disabled={newFolderName.trim().length === 0}
            aria-label="Simpan folder baru"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#991b1b] text-white hover:bg-[#751215] disabled:opacity-40"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              setIsCreatingFolder(false);
              setNewFolderName('');
            }}
            aria-label="Batal buat folder"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#57534e] hover:bg-[#f3f1ed]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </form>
      ) : null}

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
          className="flex items-center gap-2 rounded-lg border border-[#dfdcd5] bg-[#faf9f7] px-3 py-4 text-xs font-medium text-[#57534e]"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#991b1b]" aria-hidden="true" />
          <span>Memuat riwayat sesi...</span>
        </div>
      ) : null}

      {!isLoadingSessions &&
      !sessionsError &&
      sessions.length === 0 &&
      folderStore.folders.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[#dfdcd5] bg-[#faf9f7] p-3 text-xs leading-relaxed text-[#57534e]">
          Belum ada riwayat percakapan. Kirim pertanyaan pertama Anda untuk membuat sesi baru.
        </p>
      ) : null}

      {/* Custom User Folders */}
      {folderStore.folders.length > 0 ? (
        <div className="space-y-1.5">
          <p className="px-1 text-[10px] font-bold uppercase tracking-wider text-[#78716c]">
            Folder Saya
          </p>
          {folderStore.folders.map((folder) => {
            const folderItems = sessionsByFolder.get(folder.id) ?? [];
            const isCollapsed = collapsedFolders[folder.id] === true;
            const isRenaming = renamingFolderId === folder.id;

            return (
              <div key={folder.id} className="space-y-1">
                {isRenaming ? (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      handleRenameFolder(folder.id);
                    }}
                    className="flex items-center gap-1 rounded-lg border border-[#991b1b]/35 bg-white p-1"
                  >
                    <input
                      type="text"
                      value={renamingFolderName}
                      onChange={(event) => setRenamingFolderName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          setRenamingFolderId(null);
                          setRenamingFolderName('');
                        }
                      }}
                      maxLength={48}
                      autoFocus
                      aria-label="Ubah nama folder"
                      className="min-w-0 flex-1 bg-transparent px-1.5 py-0.5 text-xs font-semibold text-[#1c1917] focus:outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Simpan nama folder"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#991b1b] text-white"
                    >
                      <Check className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingFolderId(null);
                        setRenamingFolderName('');
                      }}
                      aria-label="Batal ubah nama folder"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#57534e] hover:bg-[#f3f1ed]"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </form>
                ) : (
                  <div className="group flex items-center gap-0.5 rounded-lg hover:bg-white/80">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedFolders((prev) => ({
                          ...prev,
                          [folder.id]: !prev[folder.id],
                        }))
                      }
                      aria-expanded={!isCollapsed}
                      className="flex min-h-[36px] min-w-0 flex-1 items-center gap-1.5 rounded-l-lg px-2 py-1 text-left text-xs font-semibold text-[#4c443b] transition-colors hover:text-[#1c1917]"
                    >
                      {isCollapsed ? (
                        <ChevronRight
                          className="h-3.5 w-3.5 shrink-0 opacity-70"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDown
                          className="h-3.5 w-3.5 shrink-0 opacity-70"
                          aria-hidden="true"
                        />
                      )}
                      {isCollapsed ? (
                        <Folder
                          className="h-3.5 w-3.5 shrink-0 text-[#991b1b]/80"
                          aria-hidden="true"
                        />
                      ) : (
                        <FolderOpen
                          className="h-3.5 w-3.5 shrink-0 text-[#991b1b]"
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate">{folder.name}</span>
                      <span className="text-[11px] font-medium text-[#78716c]">
                        ({folderItems.length})
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setRenamingFolderId(folder.id);
                        setRenamingFolderName(folder.name);
                      }}
                      aria-label={`Ubah nama folder ${folder.name}`}
                      title="Ubah nama folder"
                      className="flex h-8 w-7 shrink-0 items-center justify-center rounded-md text-[#78716c] transition-colors hover:bg-[#f3f1ed] hover:text-[#1c1917]"
                    >
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteFolder(folder.id)}
                      aria-label={`Hapus folder ${folder.name}`}
                      title="Hapus folder (percakapan tetap aman)"
                      className="flex h-8 w-7 shrink-0 items-center justify-center rounded-md text-[#78716c] transition-colors hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {!isCollapsed ? (
                  <div className="ml-3 space-y-1 border-l border-[#dfdcd5] pl-2">
                    {folderItems.length > 0 ? (
                      folderItems.map((session) => renderSessionRow(session))
                    ) : (
                      <p className="px-2 py-1.5 text-[11px] italic text-[#78716c]">
                        Folder masih kosong. Klik ikon folder pada chat untuk memindahkan ke sini.
                      </p>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Unfoldered Chats (Default place for every new conversation outside a folder) */}
      {unfolderedSessions.length > 0 ? (
        <nav aria-label="Daftar sesi percakapan" className="space-y-1 pr-0.5">
          {folderStore.folders.length > 0 ? (
            <p className="px-1 pt-1 text-[10px] font-bold uppercase tracking-wider text-[#78716c]">
              Percakapan
            </p>
          ) : null}
          {unfolderedSessions.map((session) => renderSessionRow(session))}
        </nav>
      ) : null}
    </div>
  );

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-white lg:grid lg:grid-cols-[276px_minmax(0,1fr)]">
      <h1 className="sr-only">Asisten AI Catering Si Kembar</h1>

      {/* Mobile Compact Toolbar */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#dfdcd5] bg-[#faf9f7] px-3 py-2 lg:hidden">
        <Button
          type="button"
          variant="outline"
          onClick={() => setMobileSessionsOpen((prev) => !prev)}
          aria-expanded={mobileSessionsOpen}
          className="min-h-[44px] flex-1 justify-center gap-2 border-[#dfdcd5] bg-white text-sm"
        >
          <Menu className="h-4 w-4 text-[#991b1b]" aria-hidden="true" />
          <span>Riwayat ({sessions.length})</span>
        </Button>

        <Button
          type="button"
          onClick={handleStartNewSession}
          disabled={isSending}
          className="min-h-[44px] flex-1 justify-center gap-2 text-sm"
        >
          <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
          <span>Percakapan Baru</span>
        </Button>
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
          <aside className="relative z-10 flex h-full w-80 max-w-[85vw] flex-col border-r border-[#dfdcd5] bg-[#faf9f7] shadow-xl">
            <div className="flex items-center justify-between border-b border-[#dfdcd5] bg-white px-4 py-3">
              <span className="text-sm font-bold text-[#1c1917]">Riwayat Percakapan</span>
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
            <div className="border-b border-[#dfdcd5]/70 p-3">
              <Button
                type="button"
                onClick={handleStartNewSession}
                disabled={isSending}
                className="min-h-[44px] w-full justify-center gap-2"
              >
                <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
                <span>Percakapan Baru</span>
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto p-3.5">{renderSessionList()}</div>
          </aside>
        </div>
      ) : null}

      {/* Desktop Chat History Sidebar (Full-Height) */}
      <aside
        aria-label="Riwayat percakapan asisten"
        className="hidden h-full flex-col overflow-hidden border-r border-[#dfdcd5] bg-[#faf9f7] lg:flex"
      >
        <div className="shrink-0 border-b border-[#dfdcd5]/80 p-3.5">
          <Button
            type="button"
            onClick={handleStartNewSession}
            disabled={isSending}
            className="min-h-[44px] w-full justify-center gap-2 rounded-xl text-sm font-semibold"
          >
            <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
            <span>Percakapan Baru</span>
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto p-3.5">{renderSessionList()}</div>
      </aside>

      {/* Full-Bleed Conversation Workspace */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white">
        {/* Compact Session Top Bar (only when an active session is loaded) */}
        {activeSession || messages.length > 0 || isLoadingHistory ? (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#dfdcd5]/75 bg-white px-4 py-2 sm:px-6">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[#1c1917]">
                {activeSession
                  ? activeSession.title?.trim() || 'Sesi Percakapan'
                  : 'Percakapan Baru'}
              </p>
              <p className="text-[11px] text-[#57534e]">
                {activeSession
                  ? `Diperbarui ${formatTanggalWaktuIndonesia(activeSession.updatedAt)}`
                  : 'Sesi tersimpan otomatis saat pertanyaan dikirim.'}
              </p>
            </div>

            {activeSessionId ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isLoadingHistory || isSending}
                onClick={() => void loadSessionHistory(activeSessionId)}
                className="min-h-[44px] shrink-0 gap-1.5 border-[#dfdcd5] bg-white text-xs sm:min-h-[34px]"
              >
                <RefreshCw
                  className={cn('h-3.5 w-3.5', isLoadingHistory && 'animate-spin')}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Muat Ulang</span>
              </Button>
            ) : null}
          </div>
        ) : null}

        {/* Status / Error Banners */}
        {sessionStatusMessage || showFallbackNotice || sendError || historyError ? (
          <div className="mx-auto w-full max-w-3xl shrink-0 space-y-2 px-4 pt-3 sm:px-6">
            {sessionStatusMessage ? (
              <StatusBanner
                tone="success"
                title="Riwayat diperbarui"
                detail={sessionStatusMessage}
                actionLabel="Tutup"
                onAction={() => setSessionStatusMessage(null)}
              />
            ) : null}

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
          </div>
        ) : null}

        {/* Loading History Indicator */}
        {isLoadingHistory ? (
          <div className="mx-auto w-full max-w-3xl shrink-0 px-4 pt-4 sm:px-6">
            <StatusBanner
              tone="loading"
              title="Memuat riwayat percakapan..."
              detail="Mengambil pesan dan referensi sumber dari sesi terpilih."
            />
          </div>
        ) : null}

        {/* Messages Timeline */}
        <div
          ref={timelineContainerRef}
          className="flex-1 overflow-y-auto px-4 py-4 sm:px-8 sm:py-6"
          aria-live="polite"
          aria-label="Riwayat percakapan asisten katering"
        >
          {!isLoadingHistory && messages.length === 0 && !isSending ? (
            <ChatEmptyWelcome
              greeting={`Halo, ${firstName}`}
              headline="Ada yang bisa saya bantu hari ini?"
              subtitle="Pilih salah satu saran di bawah untuk langsung memulai, atau ketik pertanyaan operasional Anda di kolom pesan."
              suggestions={INTERNAL_QUICK_PROMPTS}
              disabled={isSending || isLoadingHistory || !isOnline}
              onSelectPrompt={(prompt) => void sendQuestion(prompt)}
            />
          ) : (
            <div className="mx-auto w-full max-w-3xl space-y-5">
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
                          ? 'mr-auto max-w-full border border-amber-300 bg-amber-50/70 text-[#1c1917] sm:max-w-[94%]'
                          : 'mr-auto max-w-full border border-[#dfdcd5] bg-[#faf9f7] text-[#1c1917] sm:max-w-[94%]',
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
                            <span className="text-[#991b1b]">Asisten Smart Catering</span>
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
                      <StreamingChatMarkdown
                        content={msg.text}
                        animate={msg.id === streamingMessageId}
                        onProgress={scrollTimelineToLatest}
                        onComplete={() => {
                          setStreamingMessageId((curr) => (curr === msg.id ? null : curr));
                        }}
                      />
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
                      <details className="mt-3 border-t border-[#dfdcd5]/80 pt-2.5">
                        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 text-xs font-semibold text-[#991b1b] hover:underline">
                          <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            Transparansi AI
                            {tools.length > 0 ? ` · ${tools.length} tool` : ''}
                            {sources.length > 0 ? ` · Sumber tervalidasi (${sources.length})` : ''}
                          </span>
                          <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </summary>

                        <div className="mt-2.5 space-y-3">
                          {tools.length > 0 ? (
                            <div>
                              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-[#57534e]">
                                <Database
                                  className="h-3.5 w-3.5 shrink-0 text-[#991b1b]"
                                  aria-hidden="true"
                                />
                                <span>Data / Tool yang Diperiksa</span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {tools.map((toolName) => (
                                  <Badge
                                    key={toolName}
                                    variant="outline"
                                    className="border-[#991b1b]/25 bg-[#fef2f2] text-xs font-semibold text-[#991b1b]"
                                  >
                                    {formatToolCalledLabel(toolName)}
                                  </Badge>
                                ))}
                              </div>
                            </div>
                          ) : null}

                          {sources.length > 0 ? (
                            <div>
                              <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[#57534e]">
                                <FileText
                                  className="h-3.5 w-3.5 shrink-0 text-[#991b1b]"
                                  aria-hidden="true"
                                />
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
                                      className="min-w-0 rounded-lg border border-[#dfdcd5] bg-white p-3 text-xs"
                                    >
                                      <div className="flex flex-wrap items-start justify-between gap-1.5">
                                        <p className="min-w-0 break-words font-bold text-[#1c1917]">
                                          {meta.source}
                                        </p>
                                        <Badge
                                          variant="outline"
                                          className={cn(
                                            'shrink-0 gap-1 text-[11px] font-bold',
                                            isOperationalDb
                                              ? 'border-[#991b1b]/25 bg-[#fef2f2] text-[#991b1b]'
                                              : meta.validationStatusTone === 'verified'
                                                ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]'
                                                : meta.validationStatusTone === 'draft'
                                                  ? 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]'
                                                  : 'border-[#dfdcd5] bg-[#faf9f7] text-[#57534e]',
                                          )}
                                        >
                                          {!isOperationalDb &&
                                          meta.validationStatusTone === 'verified' ? (
                                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                          ) : null}
                                          <span>
                                            {isOperationalDb
                                              ? 'Data Sistem Langsung'
                                              : meta.validationStatusLabel}
                                          </span>
                                        </Badge>
                                      </div>

                                      {isOperationalDb ? (
                                        <dl className="mt-2 grid grid-cols-1 gap-1 text-[11px] text-[#57534e]">
                                          <div className="flex flex-wrap gap-1">
                                            <dt className="font-semibold text-[#1c1917]">
                                              Sumber:
                                            </dt>
                                            <dd className="break-words">
                                              Basis data operasional (baca-saja)
                                            </dd>
                                          </div>
                                          {meta.referenceId ? (
                                            <div className="flex flex-wrap gap-1">
                                              <dt className="font-semibold text-[#1c1917]">
                                                Referensi:
                                              </dt>
                                              <dd className="break-all font-mono text-[10px]">
                                                {meta.referenceId}
                                              </dd>
                                            </div>
                                          ) : null}
                                        </dl>
                                      ) : (
                                        <dl className="mt-2 grid grid-cols-1 gap-1 text-[11px] text-[#57534e]">
                                          <div className="flex flex-wrap gap-1">
                                            <dt className="font-semibold text-[#1c1917]">Versi:</dt>
                                            <dd className="break-words">{meta.version}</dd>
                                          </div>
                                          <div className="flex flex-wrap gap-1">
                                            <dt className="font-semibold text-[#1c1917]">
                                              Tervalidasi:
                                            </dt>
                                            <dd className="break-words">{meta.validatedAt}</dd>
                                          </div>
                                          <div className="flex flex-wrap gap-1">
                                            <dt className="font-semibold text-[#1c1917]">
                                              Status Validasi:
                                            </dt>
                                            <dd className="break-words">
                                              {meta.validationStatusLabel}
                                            </dd>
                                          </div>
                                          {meta.referenceId ? (
                                            <div className="flex flex-wrap gap-1">
                                              <dt className="font-semibold text-[#1c1917]">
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

              {/* Animated Typing Indicator */}
              {isSending ? <ChatTypingIndicator label="Asisten Smart Catering" /> : null}

              <div ref={timelineEndRef} />
            </div>
          )}
        </div>

        {/* Transparent Suggestions Strip + Floating Composer Dock */}
        <div className="shrink-0 bg-transparent px-3 pb-3 pt-1.5 sm:px-8 sm:pb-4">
          <form onSubmit={handleSubmit} className="mx-auto w-full max-w-3xl space-y-2">
            {messages.length > 0 && !isLoadingHistory ? (
              <ChatComposerSuggestionsBar
                suggestions={INTERNAL_QUICK_PROMPTS}
                disabled={isSending || isLoadingHistory || !isOnline}
                isOpen={showQuickPrompts}
                onToggleOpen={() => setShowQuickPrompts((prev) => !prev)}
                onSelectPrompt={(prompt) => void sendQuestion(prompt)}
              />
            ) : null}

            <div className="flex items-end gap-2 rounded-2xl border border-[#d6d3cd] bg-white p-1.5 pl-3.5 shadow-[0_2px_8px_rgba(28,25,23,0.06)] transition-colors duration-150 focus-within:border-[#991b1b] focus-within:ring-2 focus-within:ring-[#991b1b]/15 sm:p-2 sm:pl-4">
              <label htmlFor="chat-input" className="sr-only">
                Tulis pertanyaan untuk asisten
              </label>
              <textarea
                ref={textareaRef}
                id="chat-input"
                data-inner-input="true"
                rows={1}
                value={draft}
                maxLength={MAX_CHAT_MESSAGE_LENGTH}
                disabled={isSending || isLoadingHistory || !isOnline}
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
                disabled={isSending || isLoadingHistory || !isOnline || draft.trim().length === 0}
                className="h-[44px] w-[44px] shrink-0 rounded-xl p-0 sm:h-10 sm:w-auto sm:gap-2 sm:px-4"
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

            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#57534e]">
              <span className="hidden sm:inline">
                Tekan Enter untuk mengirim, Shift+Enter untuk baris baru.
              </span>
              {draft.length > 1600 ? (
                <span className="ml-auto font-medium tabular-nums">
                  {draft.length.toLocaleString('id-ID')} /{' '}
                  {MAX_CHAT_MESSAGE_LENGTH.toLocaleString('id-ID')} karakter
                </span>
              ) : null}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
