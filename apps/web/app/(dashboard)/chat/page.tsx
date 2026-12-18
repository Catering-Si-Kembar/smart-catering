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
  Loader2,
  Menu,
  MessageSquarePlus,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  SquarePen,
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
const CHAT_SIDEBAR_STORAGE_KEY = 'sc_chat_history_sidebar_collapsed';
const CHAT_SIDEBAR_CHANGE_EVENT = 'sc-chat-history-sidebar-change';
let memoryChatSidebarCollapsed: boolean | null = null;

function subscribeChatSidebarCollapsed(callback: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === CHAT_SIDEBAR_STORAGE_KEY) {
      memoryChatSidebarCollapsed = event.newValue === 'true';
      callback();
    }
  };
  window.addEventListener('storage', handleStorage);
  window.addEventListener(CHAT_SIDEBAR_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(CHAT_SIDEBAR_CHANGE_EVENT, callback);
  };
}

function getChatSidebarCollapsedSnapshot(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const raw = window.localStorage.getItem(CHAT_SIDEBAR_STORAGE_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // Fallback to in-memory preference when localStorage is unavailable.
  }
  return memoryChatSidebarCollapsed ?? false;
}

function getChatSidebarCollapsedServerSnapshot(): boolean {
  return false;
}

function setChatSidebarCollapsedPreference(next: boolean): void {
  memoryChatSidebarCollapsed = next;
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(CHAT_SIDEBAR_STORAGE_KEY, next ? 'true' : 'false');
  } catch {
    // Keep in-memory state when browser storage is restricted.
  }
  window.dispatchEvent(new Event(CHAT_SIDEBAR_CHANGE_EVENT));
}

const WIB_DAY_KEY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const WIB_TIME_ONLY_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const WIB_SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: 'numeric',
  month: 'short',
});

const WIB_SHORT_DATE_YEAR_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: 'numeric',
  month: 'short',
  year: '2-digit',
});

function formatCompactChatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const now = new Date();
  const dateKey = WIB_DAY_KEY_FORMATTER.format(date);
  const todayKey = WIB_DAY_KEY_FORMATTER.format(now);
  if (dateKey === todayKey) {
    return WIB_TIME_ONLY_FORMATTER.format(date);
  }
  if (dateKey.slice(0, 4) === todayKey.slice(0, 4)) {
    return WIB_SHORT_DATE_FORMATTER.format(date);
  }
  return WIB_SHORT_DATE_YEAR_FORMATTER.format(date);
}

function formatCompactChatMeta(messageCount: number, updatedAt: string): string {
  const countLabel = `${messageCount} pesan`;
  const timeLabel = formatCompactChatTime(updatedAt);
  return timeLabel ? `${countLabel} · ${timeLabel}` : countLabel;
}

function SessionOptionsIcon({ className }: { readonly className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="6.25" cy="7" r="1.85" />
      <path d="M10.5 7H15.5" />
      <circle cx="6.25" cy="13" r="1.85" />
      <path d="M10.5 13H15.5" />
    </svg>
  );
}

interface ChatFolder {
  readonly id: string;
  readonly name: string;
}

interface ChatFolderStore {
  readonly folders: readonly ChatFolder[];
  readonly assignments: Readonly<Record<string, string>>;
  readonly pinnedIds: readonly string[];
  readonly titleOverrides: Readonly<Record<string, string>>;
}

const EMPTY_FOLDER_STORE: ChatFolderStore = {
  folders: [],
  assignments: {},
  pinnedIds: [],
  titleOverrides: {},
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
    const pinnedIds: string[] = Array.isArray(parsed.pinnedIds)
      ? Array.from(
          new Set(
            parsed.pinnedIds.filter(
              (id): id is string => typeof id === 'string' && id.trim().length > 0,
            ),
          ),
        )
      : [];
    const titleOverrides: Record<string, string> = {};
    if (parsed.titleOverrides && typeof parsed.titleOverrides === 'object') {
      for (const [sessionId, title] of Object.entries(parsed.titleOverrides)) {
        if (typeof title === 'string' && title.trim().length > 0) {
          titleOverrides[sessionId] = title.trim().slice(0, 80);
        }
      }
    }
    return { folders, assignments, pinnedIds, titleOverrides };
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

  const isChatSidebarCollapsed = useSyncExternalStore(
    subscribeChatSidebarCollapsed,
    getChatSidebarCollapsedSnapshot,
    getChatSidebarCollapsedServerSnapshot,
  );
  const toggleChatSidebar = useCallback(() => {
    setChatSidebarCollapsedPreference(!getChatSidebarCollapsedSnapshot());
  }, []);

  const [isFolderSectionCollapsed, setIsFolderSectionCollapsed] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renamingFolderName, setRenamingFolderName] = useState('');
  const [openFolderMenuId, setOpenFolderMenuId] = useState<string | null>(null);
  const [pendingNewSessionFolderId, setPendingNewSessionFolderId] = useState<string | null>(null);
  const pendingNewSessionFolder = useMemo(
    () => folderStore.folders.find((folder) => folder.id === pendingNewSessionFolderId) ?? null,
    [folderStore.folders, pendingNewSessionFolderId],
  );

  const [openSessionMenuId, setOpenSessionMenuId] = useState<string | null>(null);
  const [showMoveSubmenuForId, setShowMoveSubmenuForId] = useState<string | null>(null);
  const [quickFolderForSessionId, setQuickFolderForSessionId] = useState<string | null>(null);
  const [quickFolderName, setQuickFolderName] = useState('');
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [renamingSessionTitle, setRenamingSessionTitle] = useState('');

  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [headerMoveSubmenuOpen, setHeaderMoveSubmenuOpen] = useState(false);
  const [headerQuickFolderOpen, setHeaderQuickFolderOpen] = useState(false);
  const [headerQuickFolderName, setHeaderQuickFolderName] = useState('');
  const [isRenamingHeaderSession, setIsRenamingHeaderSession] = useState(false);
  const [headerRenameTitle, setHeaderRenameTitle] = useState('');

  const historyRequestSeqRef = useRef(0);
  const hasAutoSelectedRef = useRef(false);
  const hasConsumedQueryPromptRef = useRef(false);
  const localMsgSeqRef = useRef(1);
  const timelineContainerRef = useRef<HTMLDivElement>(null);
  const timelineEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!openSessionMenuId && !openFolderMenuId && !headerMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenSessionMenuId(null);
        setShowMoveSubmenuForId(null);
        setQuickFolderForSessionId(null);
        setOpenFolderMenuId(null);
        setHeaderMenuOpen(false);
        setHeaderMoveSubmenuOpen(false);
        setHeaderQuickFolderOpen(false);
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest('[data-chat-sidebar-menu="true"]')) {
        setOpenSessionMenuId(null);
        setShowMoveSubmenuForId(null);
        setQuickFolderForSessionId(null);
        setOpenFolderMenuId(null);
      }
      if (!target?.closest('[data-chat-header-menu="true"]')) {
        setHeaderMenuOpen(false);
        setHeaderMoveSubmenuOpen(false);
        setHeaderQuickFolderOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handlePointerDown);
    };
  }, [headerMenuOpen, openFolderMenuId, openSessionMenuId]);

  const activeSession = sessions.find((item) => item.id === activeSessionId) ?? null;
  const firstName = user.name.trim().split(/\s+/)[0] || user.username;

  const getSessionDisplayTitle = (session: ChatSessionSummary): string => {
    const custom = folderStore.titleOverrides[session.id]?.trim();
    if (custom) return custom;
    return session.title?.trim() || 'Percakapan Tanpa Judul';
  };

  const validFolderIds = new Set(folderStore.folders.map((folder) => folder.id));
  const pinnedIdSet = new Set(folderStore.pinnedIds);
  const sessionsByFolder = new Map<string, ChatSessionSummary[]>();
  for (const folder of folderStore.folders) {
    sessionsByFolder.set(folder.id, []);
  }
  const pinnedSessions: ChatSessionSummary[] = [];
  const unfolderedSessions: ChatSessionSummary[] = [];
  for (const session of sessions) {
    const assignedFolderId = folderStore.assignments[session.id];
    if (pinnedIdSet.has(session.id)) {
      pinnedSessions.push(session);
      if (assignedFolderId && validFolderIds.has(assignedFolderId)) {
        sessionsByFolder.get(assignedFolderId)?.push(session);
      }
    } else if (assignedFolderId && validFolderIds.has(assignedFolderId)) {
      sessionsByFolder.get(assignedFolderId)?.push(session);
    } else {
      unfolderedSessions.push(session);
    }
  }

  const handleCreateFolder = (assignToSessionId?: string, customName?: string) => {
    const rawName =
      customName !== undefined ? customName : assignToSessionId ? quickFolderName : newFolderName;
    const cleaned = rawName.trim().slice(0, 48);
    if (!cleaned) return;
    const id = `fld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    updateFolderStore((prev) => ({
      ...prev,
      folders: [...prev.folders, { id, name: cleaned }],
      ...(assignToSessionId
        ? { assignments: { ...prev.assignments, [assignToSessionId]: id } }
        : {}),
    }));
    if (customName !== undefined) {
      setHeaderQuickFolderName('');
      setHeaderQuickFolderOpen(false);
      setHeaderMoveSubmenuOpen(false);
      setHeaderMenuOpen(false);
    } else if (assignToSessionId) {
      setQuickFolderName('');
      setQuickFolderForSessionId(null);
      setOpenSessionMenuId(null);
      setShowMoveSubmenuForId(null);
    } else {
      setNewFolderName('');
      setIsCreatingFolder(false);
    }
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
        ...prev,
        folders: prev.folders.filter((folder) => folder.id !== folderId),
        assignments: nextAssignments,
      };
    });
    if (renamingFolderId === folderId) {
      setRenamingFolderId(null);
      setRenamingFolderName('');
    }
    if (pendingNewSessionFolderId === folderId) {
      setPendingNewSessionFolderId(null);
    }
    setOpenFolderMenuId(null);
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
    setOpenSessionMenuId(null);
    setShowMoveSubmenuForId(null);
    setQuickFolderForSessionId(null);
    setHeaderMenuOpen(false);
    setHeaderMoveSubmenuOpen(false);
    setHeaderQuickFolderOpen(false);
  };

  const handleTogglePinSession = (sessionId: string) => {
    updateFolderStore((prev) => {
      const exists = prev.pinnedIds.includes(sessionId);
      return {
        ...prev,
        pinnedIds: exists
          ? prev.pinnedIds.filter((id) => id !== sessionId)
          : [sessionId, ...prev.pinnedIds],
      };
    });
    setOpenSessionMenuId(null);
    setShowMoveSubmenuForId(null);
    setHeaderMenuOpen(false);
    setHeaderMoveSubmenuOpen(false);
  };

  const handleRenameSession = (sessionId: string, customTitle?: string) => {
    const rawTitle = customTitle !== undefined ? customTitle : renamingSessionTitle;
    const cleaned = rawTitle.trim().slice(0, 80);
    updateFolderStore((prev) => {
      const nextOverrides = { ...prev.titleOverrides };
      if (!cleaned) {
        delete nextOverrides[sessionId];
      } else {
        nextOverrides[sessionId] = cleaned;
      }
      return {
        ...prev,
        titleOverrides: nextOverrides,
      };
    });
    setRenamingSessionId(null);
    setRenamingSessionTitle('');
    setIsRenamingHeaderSession(false);
    setHeaderRenameTitle('');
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
          const nextAssignments = { ...prev.assignments };
          delete nextAssignments[sessionId];
          const nextOverrides = { ...prev.titleOverrides };
          delete nextOverrides[sessionId];
          return {
            ...prev,
            assignments: nextAssignments,
            pinnedIds: prev.pinnedIds.filter((id) => id !== sessionId),
            titleOverrides: nextOverrides,
          };
        });
        setOpenSessionMenuId((curr) => (curr === sessionId ? null : curr));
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
      updateFolderStore((prev) => ({
        ...prev,
        assignments: {},
        pinnedIds: [],
        titleOverrides: {},
      }));
      setOpenSessionMenuId(null);
      setShowMoveSubmenuForId(null);
      setQuickFolderForSessionId(null);
      setPendingNewSessionFolderId(null);
      setActiveSessionId(null);
      setMessages([]);
      setStreamingMessageId(null);
      setHistoryError(null);
      setSendError(null);
      setLastFailedQuestion(null);
      setShowFallbackNotice(false);
      setConfirmClearAll(false);
      setMobileSessionsOpen(false);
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

  useEffect(() => {
    if (!confirmClearAll) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isClearingAll) {
        setConfirmClearAll(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [confirmClearAll, isClearingAll]);

  const handleStartNewSession = () => {
    historyRequestSeqRef.current += 1;
    setActiveSessionId(null);
    setPendingNewSessionFolderId(null);
    setMessages([]);
    setStreamingMessageId(null);
    setHistoryError(null);
    setSendError(null);
    setLastFailedQuestion(null);
    setShowFallbackNotice(false);
    setIsLoadingHistory(false);
    setMobileSessionsOpen(false);
    setHeaderMenuOpen(false);
    setHeaderMoveSubmenuOpen(false);
    setHeaderQuickFolderOpen(false);
    setIsRenamingHeaderSession(false);
    timelineContainerRef.current?.scrollTo({ top: 0 });
  };

  const handleStartNewSessionInFolder = (folderId: string) => {
    handleStartNewSession();
    setPendingNewSessionFolderId(folderId);
    setCollapsedFolders((prev) => ({ ...prev, [folderId]: false }));
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  };

  const handleSelectSession = (sessionId: string) => {
    setMobileSessionsOpen(false);
    setPendingNewSessionFolderId(null);
    setHeaderMenuOpen(false);
    setHeaderMoveSubmenuOpen(false);
    setHeaderQuickFolderOpen(false);
    setIsRenamingHeaderSession(false);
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
      if (!targetSessionId && pendingNewSessionFolderId) {
        const assignedFolderId = pendingNewSessionFolderId;
        updateFolderStore((prev) => {
          if (!prev.folders.some((folder) => folder.id === assignedFolderId)) {
            return prev;
          }
          return {
            ...prev,
            assignments: {
              ...prev.assignments,
              [response.sessionId]: assignedFolderId,
            },
          };
        });
        setPendingNewSessionFolderId(null);
      }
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

  const renderSessionRow = (
    session: ChatSessionSummary,
    options?: { readonly scopeKey?: string; readonly compact?: boolean },
  ) => {
    const rowKey = options?.scopeKey ? `${options.scopeKey}:${session.id}` : session.id;
    const isSelected = session.id === activeSessionId;
    const isDeleting = deletingSessionId === session.id;
    const currentFolderId = folderStore.assignments[session.id] ?? null;
    const isPinned = pinnedIdSet.has(session.id);
    const displayTitle = getSessionDisplayTitle(session);
    const menuOpen = openSessionMenuId === rowKey;
    const moveOpen = showMoveSubmenuForId === rowKey;
    const quickFolderOpen = quickFolderForSessionId === rowKey;
    const isRenamingThis = renamingSessionId === session.id;

    if (isRenamingThis) {
      return (
        <form
          key={rowKey}
          onSubmit={(event) => {
            event.preventDefault();
            handleRenameSession(session.id);
          }}
          className="flex items-center gap-1 rounded-xl border border-[#991b1b]/40 bg-white p-1.5 shadow-xs"
        >
          <input
            type="text"
            data-inner-input="true"
            value={renamingSessionTitle}
            onChange={(event) => setRenamingSessionTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setRenamingSessionId(null);
                setRenamingSessionTitle('');
              }
            }}
            maxLength={80}
            autoFocus
            aria-label="Ubah judul percakapan"
            className="min-w-0 flex-1 bg-transparent px-2 py-1 text-xs font-medium text-[#1c1917] focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Simpan judul percakapan"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#991b1b] text-white hover:bg-[#751215]"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              setRenamingSessionId(null);
              setRenamingSessionTitle('');
            }}
            aria-label="Batal ubah judul percakapan"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#57534e] hover:bg-[#f3f1ed]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </form>
      );
    }

    return (
      <div key={rowKey} className="relative" data-chat-sidebar-menu="true">
        <div
          className={cn(
            'group flex items-center gap-0.5 rounded-xl border transition-colors duration-150',
            isSelected
              ? 'border-[#991b1b]/25 bg-white text-[#1c1917] shadow-[0_1px_3px_rgba(28,25,23,0.06)]'
              : 'border-transparent bg-transparent text-[#1c1917] hover:bg-[#f1ede6]',
          )}
        >
          <button
            type="button"
            onClick={() => handleSelectSession(session.id)}
            aria-current={isSelected ? 'true' : undefined}
            className={cn(
              'min-w-0 flex-1 rounded-l-xl px-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]',
              options?.compact ? 'min-h-[36px] py-1.5' : 'min-h-[40px] py-2',
            )}
          >
            <div className="flex items-center gap-1.5">
              {isPinned && options?.scopeKey === 'pinned' ? (
                <Pin className="h-3 w-3 shrink-0 text-[#991b1b]" aria-hidden="true" />
              ) : null}
              <p
                className={cn(
                  'truncate text-[13px] leading-snug text-[#1c1917]',
                  isSelected ? 'font-semibold' : 'font-medium',
                )}
              >
                {displayTitle}
              </p>
            </div>
            {!options?.compact ? (
              <p className="mt-0.5 truncate text-[11px] font-normal text-[#78716c]">
                {formatCompactChatMeta(session.messageCount, session.updatedAt)}
              </p>
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => {
              setOpenFolderMenuId(null);
              setOpenSessionMenuId((curr) => (curr === rowKey ? null : rowKey));
              setShowMoveSubmenuForId(null);
              setQuickFolderForSessionId(null);
            }}
            aria-label={`Opsi untuk ${displayTitle}`}
            aria-expanded={menuOpen}
            className={cn(
              'mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#78716c] transition-opacity duration-150 hover:bg-white hover:text-[#1c1917] focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]',
              menuOpen || isSelected
                ? 'opacity-100'
                : 'opacity-80 lg:opacity-0 lg:group-hover:opacity-100',
            )}
          >
            {isDeleting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* ChatGPT-style Clean Context Menu */}
        {menuOpen ? (
          <div
            role="menu"
            className="mt-1 rounded-xl border border-[#e5e0d8] bg-white p-1.5 shadow-[0_12px_28px_-10px_rgba(28,25,23,0.18)]"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => handleTogglePinSession(session.id)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#1c1917] transition-colors hover:bg-[#faf9f7]"
            >
              {isPinned ? (
                <PinOff className="h-3.5 w-3.5 shrink-0 text-[#57534e]" aria-hidden="true" />
              ) : (
                <Pin className="h-3.5 w-3.5 shrink-0 text-[#57534e]" aria-hidden="true" />
              )}
              <span>{isPinned ? 'Lepas sematan' : 'Sematkan'}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setRenamingSessionId(session.id);
                setRenamingSessionTitle(displayTitle);
                setOpenSessionMenuId(null);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#1c1917] transition-colors hover:bg-[#faf9f7]"
            >
              <Pencil className="h-3.5 w-3.5 shrink-0 text-[#57534e]" aria-hidden="true" />
              <span>Ganti nama</span>
            </button>

            <div className="my-1 border-t border-[#f0ede7]" />

            <button
              type="button"
              role="menuitem"
              onClick={() => setShowMoveSubmenuForId((curr) => (curr === rowKey ? null : rowKey))}
              aria-expanded={moveOpen}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#1c1917] transition-colors hover:bg-[#faf9f7]',
                moveOpen && 'bg-[#faf9f7] text-[#991b1b]',
              )}
            >
              <span className="flex items-center gap-2.5">
                <FolderInput className="h-3.5 w-3.5 shrink-0 text-[#991b1b]" aria-hidden="true" />
                <span>Pindahkan ke folder</span>
              </span>
              {moveOpen ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#78716c]" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#78716c]" aria-hidden="true" />
              )}
            </button>

            {moveOpen ? (
              <div className="mt-1 space-y-0.5 rounded-lg border border-[#ece7df] bg-[#faf9f7] p-1">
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
                          : 'font-medium text-[#1c1917] hover:bg-white',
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
                    className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs font-medium text-[#57534e] hover:bg-white hover:text-[#1c1917]"
                  >
                    <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Keluarkan dari folder</span>
                  </button>
                ) : null}

                {quickFolderOpen ? (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      handleCreateFolder(session.id);
                    }}
                    className="flex items-center gap-1 rounded-md border border-[#991b1b]/35 bg-white p-1"
                  >
                    <input
                      type="text"
                      data-inner-input="true"
                      value={quickFolderName}
                      onChange={(event) => setQuickFolderName(event.target.value)}
                      placeholder="Nama folder baru..."
                      maxLength={48}
                      autoFocus
                      className="min-w-0 flex-1 bg-transparent px-1.5 py-0.5 text-xs text-[#1c1917] placeholder:text-[#78716c] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={quickFolderName.trim().length === 0}
                      aria-label="Buat dan pindahkan ke folder"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#991b1b] text-white disabled:opacity-40"
                    >
                      <Check className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setQuickFolderForSessionId(rowKey);
                      setQuickFolderName('');
                    }}
                    className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs font-medium text-[#991b1b] hover:bg-white"
                  >
                    <Plus className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Buat folder baru</span>
                  </button>
                )}
              </div>
            ) : null}

            <div className="my-1 border-t border-[#f0ede7]" />

            <button
              type="button"
              role="menuitem"
              disabled={isDeleting || isClearingAll}
              onClick={() => {
                setOpenSessionMenuId(null);
                void handleDeleteSession(session.id);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Hapus</span>
            </button>
          </div>
        ) : null}
      </div>
    );
  };

  const renderSidebarHeaderActions = (options?: {
    readonly onAfterAction?: () => void;
    readonly showCollapseToggle?: boolean;
  }) => (
    <div className="shrink-0 space-y-2 border-b border-[#e5e0d8] p-3">
      {options?.showCollapseToggle ? (
        <div className="flex items-center justify-between gap-2 px-0.5">
          <span className="text-xs font-semibold text-[#57534e]">Riwayat Chat</span>
          <button
            type="button"
            onClick={toggleChatSidebar}
            aria-label="Kecilkan sidebar riwayat"
            aria-expanded={!isChatSidebarCollapsed}
            title="Kecilkan sidebar"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#57534e] transition-colors hover:bg-[#ece7df] hover:text-[#1c1917] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/25"
          >
            <PanelLeft className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          onClick={() => {
            handleStartNewSession();
            options?.onAfterAction?.();
          }}
          disabled={isSending}
          className="min-h-[40px] flex-1 justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-[13px] font-semibold"
        >
          <MessageSquarePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Percakapan Baru</span>
        </Button>

        <button
          type="button"
          onClick={() => {
            if (isFolderSectionCollapsed) {
              setIsFolderSectionCollapsed(false);
              setIsCreatingFolder(true);
            } else {
              setIsCreatingFolder((prev) => !prev);
            }
            setNewFolderName('');
          }}
          aria-label="Buat folder baru"
          title="Buat folder baru"
          className="inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-[#e5e0d8] bg-white text-[#57534e] transition-colors duration-150 hover:border-[#991b1b]/35 hover:text-[#991b1b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/25"
        >
          <FolderPlus className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={triggerReloadSessions}
          disabled={isLoadingSessions}
          aria-label="Muat ulang daftar sesi percakapan"
          title="Muat ulang riwayat"
          className="inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-[#e5e0d8] bg-white text-[#57534e] transition-colors duration-150 hover:border-[#991b1b]/35 hover:text-[#1c1917] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/25 disabled:opacity-50"
        >
          <RefreshCw
            className={cn('h-4 w-4', isLoadingSessions && 'animate-spin')}
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  );

  const renderSessionList = () => (
    <div className="space-y-4">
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
          className="flex items-center gap-2 rounded-xl border border-[#e5e0d8] bg-white px-3 py-3.5 text-xs font-medium text-[#57534e]"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#991b1b]" aria-hidden="true" />
          <span>Memuat riwayat sesi...</span>
        </div>
      ) : null}

      {/* Section 1: Disematkan (Pinned Chats) */}
      {pinnedSessions.length > 0 ? (
        <section aria-label="Percakapan disematkan" className="space-y-1">
          <p className="px-2 text-[11px] font-semibold text-[#78716c]">Disematkan</p>
          <div className="space-y-0.5">
            {pinnedSessions.map((session) =>
              renderSessionRow(session, { scopeKey: 'pinned', compact: true }),
            )}
          </div>
        </section>
      ) : null}

      {/* Section 2: Folder / Proyek (Collapsible with icon-only actions) */}
      <section aria-label="Folder percakapan" className="space-y-1">
        <div className="flex items-center justify-between gap-2 px-1.5">
          <button
            type="button"
            onClick={() => setIsFolderSectionCollapsed((prev) => !prev)}
            aria-expanded={!isFolderSectionCollapsed}
            className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[11px] font-semibold text-[#57534e] transition-colors hover:text-[#1c1917]"
          >
            <span>Folder</span>
            {isFolderSectionCollapsed ? (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (isFolderSectionCollapsed) {
                setIsFolderSectionCollapsed(false);
                setIsCreatingFolder(true);
              } else {
                setIsCreatingFolder((prev) => !prev);
              }
              setNewFolderName('');
            }}
            aria-label="Buat folder baru"
            title="Buat folder baru"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#57534e] transition-colors hover:bg-[#f1ede6] hover:text-[#991b1b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/25"
          >
            <FolderPlus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Inline New Folder Creator */}
        {isCreatingFolder ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              handleCreateFolder();
            }}
            className="flex items-center gap-1 rounded-xl border border-[#991b1b]/35 bg-white p-1.5 shadow-xs"
          >
            <input
              type="text"
              data-inner-input="true"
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

        {!isFolderSectionCollapsed && folderStore.folders.length === 0 && !isCreatingFolder ? (
          <p className="px-2.5 py-1 text-[11px] text-[#78716c]">
            Belum ada folder. Klik ikon folder di atas untuk mengelompokkan chat.
          </p>
        ) : null}

        {!isFolderSectionCollapsed && folderStore.folders.length > 0 ? (
          <div className="space-y-0.5">
            {folderStore.folders.map((folder) => {
              const folderItems = sessionsByFolder.get(folder.id) ?? [];
              const isCollapsed = collapsedFolders[folder.id] === true;
              const isRenaming = renamingFolderId === folder.id;
              const folderMenuOpen = openFolderMenuId === folder.id;
              const isTargetNewChat = !activeSessionId && pendingNewSessionFolderId === folder.id;

              return (
                <div key={folder.id} className="space-y-0.5" data-chat-sidebar-menu="true">
                  {isRenaming ? (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        handleRenameFolder(folder.id);
                      }}
                      className="flex items-center gap-1 rounded-xl border border-[#991b1b]/35 bg-white p-1"
                    >
                      <input
                        type="text"
                        data-inner-input="true"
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
                        className="min-w-0 flex-1 bg-transparent px-2 py-1 text-xs font-medium text-[#1c1917] focus:outline-none"
                      />
                      <button
                        type="submit"
                        aria-label="Simpan nama folder"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#991b1b] text-white"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingFolderId(null);
                          setRenamingFolderName('');
                        }}
                        aria-label="Batal ubah nama folder"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#57534e] hover:bg-[#f3f1ed]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </form>
                  ) : (
                    <div
                      className={cn(
                        'group flex items-center gap-0.5 rounded-xl transition-colors',
                        isTargetNewChat ? 'bg-[#f1ede6]' : 'hover:bg-[#f1ede6]',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedFolders((prev) => ({
                            ...prev,
                            [folder.id]: !prev[folder.id],
                          }))
                        }
                        aria-expanded={!isCollapsed}
                        className="flex min-h-[36px] min-w-0 flex-1 items-center gap-2.5 rounded-l-xl px-2.5 py-1.5 text-left text-[13px] font-medium text-[#1c1917]"
                      >
                        {isCollapsed ? (
                          <Folder className="h-4 w-4 shrink-0 text-[#57534e]" aria-hidden="true" />
                        ) : (
                          <FolderOpen
                            className="h-4 w-4 shrink-0 text-[#991b1b]"
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate">{folder.name}</span>
                        {folderItems.length > 0 ? (
                          <span className="ml-auto text-[11px] font-normal text-[#78716c] lg:group-hover:hidden">
                            {folderItems.length}
                          </span>
                        ) : null}
                      </button>

                      <div
                        className={cn(
                          'mr-1 flex shrink-0 items-center gap-0.5 transition-opacity',
                          folderMenuOpen || isTargetNewChat
                            ? 'opacity-100'
                            : 'opacity-80 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setOpenSessionMenuId(null);
                            setOpenFolderMenuId((curr) => (curr === folder.id ? null : folder.id));
                          }}
                          aria-label={`Opsi folder ${folder.name}`}
                          aria-expanded={folderMenuOpen}
                          title="Opsi folder"
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-[#57534e] transition-colors hover:bg-white hover:text-[#1c1917] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/25"
                        >
                          <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartNewSessionInFolder(folder.id)}
                          disabled={isSending}
                          aria-label={`Percakapan baru di folder ${folder.name}`}
                          title="Percakapan baru di folder ini"
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-[#57534e] transition-colors hover:bg-white hover:text-[#991b1b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/25 disabled:opacity-50"
                        >
                          <SquarePen className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}

                  {folderMenuOpen ? (
                    <div
                      role="menu"
                      className="rounded-xl border border-[#e5e0d8] bg-white p-1 shadow-[0_10px_24px_-10px_rgba(28,25,23,0.16)]"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setRenamingFolderId(folder.id);
                          setRenamingFolderName(folder.name);
                          setOpenFolderMenuId(null);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#1c1917] hover:bg-[#faf9f7]"
                      >
                        <Pencil className="h-3.5 w-3.5 text-[#57534e]" aria-hidden="true" />
                        <span>Ganti nama folder</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleDeleteFolder(folder.id)}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Hapus folder</span>
                      </button>
                    </div>
                  ) : null}

                  {!isCollapsed ? (
                    <div className="ml-4 space-y-0.5 border-l border-[#e5e0d8] pl-2">
                      {folderItems.length > 0 ? (
                        folderItems.map((session) =>
                          renderSessionRow(session, {
                            scopeKey: `folder-${folder.id}`,
                            compact: true,
                          }),
                        )
                      ) : (
                        <p className="px-2 py-1 text-[11px] text-[#8c8379]">
                          Kosong. Klik ikon tulis di kanan folder untuk mulai chat.
                        </p>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </section>

      {/* Section 3: Terbaru (Unfoldered Chats — automatic default for new chats) */}
      <section aria-label="Percakapan terbaru" className="space-y-1">
        <div className="flex items-center justify-between gap-2 px-2">
          <p className="text-[11px] font-semibold text-[#57534e]">
            Terbaru{sessions.length > 0 ? ` (${sessions.length})` : ''}
          </p>
          {sessions.length > 0 ? (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              disabled={isLoadingSessions || isClearingAll}
              aria-label="Hapus seluruh riwayat chat"
              title="Hapus seluruh riwayat chat"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#78716c] transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/25 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {!isLoadingSessions && !sessionsError && sessions.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#dfd8cc] bg-white/60 p-3 text-xs leading-relaxed text-[#635a4f]">
            Belum ada riwayat percakapan. Kirim pertanyaan pertama Anda untuk memulai.
          </p>
        ) : null}

        {unfolderedSessions.length > 0 ? (
          <nav aria-label="Daftar sesi percakapan" className="space-y-0.5">
            {unfolderedSessions.map((session) => renderSessionRow(session, { scopeKey: 'recent' }))}
          </nav>
        ) : sessions.length > 0 ? (
          <p className="px-2 py-1 text-[11px] text-[#8c8379]">
            Semua percakapan tersusun rapi di dalam folder atau sematan.
          </p>
        ) : null}
      </section>
    </div>
  );

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-white lg:flex-row">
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
            {renderSidebarHeaderActions({ onAfterAction: () => setMobileSessionsOpen(false) })}
            <div className="flex-1 overflow-y-auto p-3">{renderSessionList()}</div>
          </aside>
        </div>
      ) : null}

      {/* Desktop Chat History Sidebar (Collapsible Icon Rail <-> Full History Panel) */}
      <aside
        aria-label="Riwayat percakapan asisten"
        className={cn(
          'hidden h-full shrink-0 flex-col overflow-hidden border-r border-[#dfdcd5] bg-[#faf9f7] transition-[width] duration-200 ease-out lg:flex',
          isChatSidebarCollapsed ? 'w-[60px]' : 'w-[288px]',
        )}
      >
        {isChatSidebarCollapsed ? (
          <div className="flex h-full flex-col items-center py-3">
            <button
              type="button"
              onClick={toggleChatSidebar}
              aria-label="Lebarkan sidebar riwayat"
              aria-expanded={false}
              title="Ubah sidebar (Lebarkan)"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#44403c] transition-colors hover:bg-[#ece7df] hover:text-[#1c1917] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/25"
            >
              <PanelLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="my-2.5 w-7 border-t border-[#e5e0d8]" />

            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={handleStartNewSession}
                disabled={isSending}
                aria-label="Percakapan Baru"
                title="Percakapan Baru"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#991b1b] text-white shadow-xs transition-colors hover:bg-[#751215] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/35 disabled:opacity-50"
              >
                <SquarePen className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setChatSidebarCollapsedPreference(false);
                  setIsFolderSectionCollapsed(false);
                  setIsCreatingFolder(true);
                  setNewFolderName('');
                }}
                aria-label="Buat folder baru"
                title="Buat folder baru"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#57534e] transition-colors hover:bg-[#ece7df] hover:text-[#991b1b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/25"
              >
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
              </button>

              {pinnedSessions.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setChatSidebarCollapsedPreference(false)}
                  aria-label="Lihat percakapan disematkan"
                  title={`Disematkan (${pinnedSessions.length})`}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#57534e] transition-colors hover:bg-[#ece7df] hover:text-[#1c1917] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/25"
                >
                  <Pin className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}

              {folderStore.folders.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setChatSidebarCollapsedPreference(false);
                    setIsFolderSectionCollapsed(false);
                  }}
                  aria-label="Lihat folder percakapan"
                  title={`Folder (${folderStore.folders.length})`}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#57534e] transition-colors hover:bg-[#ece7df] hover:text-[#1c1917] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/25"
                >
                  <Folder className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}

              <button
                type="button"
                onClick={triggerReloadSessions}
                disabled={isLoadingSessions}
                aria-label="Muat ulang daftar sesi percakapan"
                title="Muat ulang riwayat"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#57534e] transition-colors hover:bg-[#ece7df] hover:text-[#1c1917] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/25 disabled:opacity-50"
              >
                <RefreshCw
                  className={cn('h-4 w-4', isLoadingSessions && 'animate-spin')}
                  aria-hidden="true"
                />
              </button>
            </div>

            {sessions.length > 0 ? (
              <div className="mt-auto pt-3">
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  disabled={isLoadingSessions || isClearingAll}
                  aria-label="Hapus seluruh riwayat chat"
                  title="Hapus seluruh riwayat chat"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#78716c] transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b]/25 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <>
            {renderSidebarHeaderActions({ showCollapseToggle: true })}
            <div className="flex-1 overflow-y-auto p-3">{renderSessionList()}</div>
          </>
        )}
      </aside>

      {/* Full-Bleed Conversation Workspace */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white">
        {/* Compact Session Top Bar (only when an active session is loaded) */}
        {activeSession || messages.length > 0 || isLoadingHistory ? (
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#dfdcd5]/75 bg-white px-4 py-2.5 sm:px-6">
            <div className="min-w-0 flex-1">
              {isRenamingHeaderSession && activeSession ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    handleRenameSession(activeSession.id, headerRenameTitle);
                  }}
                  className="flex max-w-md items-center gap-1.5 rounded-xl border border-[#991b1b]/40 bg-white px-2 py-1 shadow-xs"
                >
                  <input
                    type="text"
                    data-inner-input="true"
                    value={headerRenameTitle}
                    onChange={(event) => setHeaderRenameTitle(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        setIsRenamingHeaderSession(false);
                        setHeaderRenameTitle('');
                      }
                    }}
                    maxLength={80}
                    autoFocus
                    aria-label="Ubah judul percakapan aktif"
                    className="min-w-0 flex-1 bg-transparent px-1 py-0.5 text-sm font-semibold text-[#1c1917] focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Simpan judul percakapan"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#991b1b] text-white hover:bg-[#751215]"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsRenamingHeaderSession(false);
                      setHeaderRenameTitle('');
                    }}
                    aria-label="Batal ubah judul percakapan"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#57534e] hover:bg-[#f3f1ed]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </form>
              ) : (
                <>
                  <div className="flex items-center gap-1.5">
                    {activeSession && pinnedIdSet.has(activeSession.id) ? (
                      <Pin className="h-3.5 w-3.5 shrink-0 text-[#991b1b]" aria-hidden="true" />
                    ) : null}
                    <p className="truncate text-sm font-semibold text-[#1c1917]">
                      {activeSession ? getSessionDisplayTitle(activeSession) : 'Percakapan Baru'}
                    </p>
                  </div>
                  <p className="truncate text-[11px] text-[#78716c]">
                    {activeSession
                      ? (() => {
                          const assignedFolderId = folderStore.assignments[activeSession.id];
                          const assignedFolderName = assignedFolderId
                            ? folderStore.folders.find((f) => f.id === assignedFolderId)?.name
                            : null;
                          const baseMeta = formatCompactChatMeta(
                            activeSession.messageCount,
                            activeSession.updatedAt,
                          );
                          return assignedFolderName
                            ? `${baseMeta} · ${assignedFolderName}`
                            : baseMeta;
                        })()
                      : 'Tersimpan otomatis'}
                  </p>
                </>
              )}
            </div>

            {activeSession ? (
              <div className="relative shrink-0" data-chat-header-menu="true">
                <button
                  type="button"
                  onClick={() => {
                    setOpenSessionMenuId(null);
                    setOpenFolderMenuId(null);
                    setHeaderMenuOpen((prev) => !prev);
                    setHeaderMoveSubmenuOpen(false);
                    setHeaderQuickFolderOpen(false);
                  }}
                  aria-label="Opsi percakapan"
                  aria-haspopup="menu"
                  aria-expanded={headerMenuOpen}
                  title="Opsi percakapan"
                  className={cn(
                    'inline-flex h-11 w-11 items-center justify-center rounded-full border transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#991b1b] sm:h-9 sm:w-9',
                    headerMenuOpen
                      ? 'border-[#991b1b]/45 bg-[#fef2f2] text-[#991b1b] ring-2 ring-[#991b1b]/15'
                      : 'border-[#dfdcd5] bg-white text-[#302b25] hover:border-[#991b1b]/35 hover:bg-[#faf9f7] hover:text-[#1c1917]',
                  )}
                >
                  <SessionOptionsIcon className="h-[18px] w-[18px]" />
                </button>

                {headerMenuOpen ? (
                  <div
                    role="menu"
                    aria-label="Menu opsi percakapan aktif"
                    className="absolute right-0 top-full z-40 mt-2 w-60 rounded-2xl border border-[#e5e0d8] bg-white p-1.5 shadow-[0_14px_34px_-12px_rgba(28,25,23,0.22)]"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleTogglePinSession(activeSession.id)}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-[#1c1917] transition-colors hover:bg-[#faf9f7]"
                    >
                      {pinnedIdSet.has(activeSession.id) ? (
                        <PinOff className="h-4 w-4 shrink-0 text-[#57534e]" aria-hidden="true" />
                      ) : (
                        <Pin className="h-4 w-4 shrink-0 text-[#57534e]" aria-hidden="true" />
                      )}
                      <span>
                        {pinnedIdSet.has(activeSession.id) ? 'Lepas sematan' : 'Sematkan'}
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsRenamingHeaderSession(true);
                        setHeaderRenameTitle(getSessionDisplayTitle(activeSession));
                        setHeaderMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-[#1c1917] transition-colors hover:bg-[#faf9f7]"
                    >
                      <Pencil className="h-4 w-4 shrink-0 text-[#57534e]" aria-hidden="true" />
                      <span>Ganti nama</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      disabled={isLoadingHistory || isSending}
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        void loadSessionHistory(activeSession.id);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-[#1c1917] transition-colors hover:bg-[#faf9f7] disabled:opacity-50"
                    >
                      <RefreshCw
                        className={cn(
                          'h-4 w-4 shrink-0 text-[#57534e]',
                          isLoadingHistory && 'animate-spin',
                        )}
                        aria-hidden="true"
                      />
                      <span>Muat ulang</span>
                    </button>

                    <div className="my-1 border-t border-[#f0ede7]" />

                    <button
                      type="button"
                      role="menuitem"
                      aria-expanded={headerMoveSubmenuOpen}
                      onClick={() => setHeaderMoveSubmenuOpen((prev) => !prev)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-[#1c1917] transition-colors hover:bg-[#faf9f7]',
                        headerMoveSubmenuOpen && 'bg-[#faf9f7] text-[#991b1b]',
                      )}
                    >
                      <span className="flex items-center gap-2.5">
                        <FolderInput
                          className="h-4 w-4 shrink-0 text-[#991b1b]"
                          aria-hidden="true"
                        />
                        <span>Pindahkan ke folder</span>
                      </span>
                      {headerMoveSubmenuOpen ? (
                        <ChevronDown
                          className="h-4 w-4 shrink-0 text-[#78716c]"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-[#78716c]"
                          aria-hidden="true"
                        />
                      )}
                    </button>

                    {headerMoveSubmenuOpen ? (
                      <div className="mt-1 space-y-0.5 rounded-xl border border-[#ece7df] bg-[#faf9f7] p-1">
                        {folderStore.folders.map((folder) => {
                          const isCurrent = folderStore.assignments[activeSession.id] === folder.id;
                          return (
                            <button
                              key={folder.id}
                              type="button"
                              onClick={() => handleAssignSessionFolder(activeSession.id, folder.id)}
                              className={cn(
                                'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors',
                                isCurrent
                                  ? 'bg-[#fef2f2] font-semibold text-[#991b1b]'
                                  : 'font-medium text-[#1c1917] hover:bg-white',
                              )}
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                <Folder
                                  className="h-3.5 w-3.5 shrink-0 text-[#991b1b]"
                                  aria-hidden="true"
                                />
                                <span className="truncate">{folder.name}</span>
                              </span>
                              {isCurrent ? (
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              ) : null}
                            </button>
                          );
                        })}

                        {folderStore.assignments[activeSession.id] ? (
                          <button
                            type="button"
                            onClick={() => handleAssignSessionFolder(activeSession.id, null)}
                            className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#57534e] hover:bg-white hover:text-[#1c1917]"
                          >
                            <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Keluarkan dari folder</span>
                          </button>
                        ) : null}

                        {headerQuickFolderOpen ? (
                          <form
                            onSubmit={(event) => {
                              event.preventDefault();
                              handleCreateFolder(activeSession.id, headerQuickFolderName);
                            }}
                            className="flex items-center gap-1 rounded-lg border border-[#991b1b]/35 bg-white p-1"
                          >
                            <input
                              type="text"
                              data-inner-input="true"
                              value={headerQuickFolderName}
                              onChange={(event) => setHeaderQuickFolderName(event.target.value)}
                              placeholder="Nama folder baru..."
                              maxLength={48}
                              autoFocus
                              className="min-w-0 flex-1 bg-transparent px-1.5 py-0.5 text-xs text-[#1c1917] placeholder:text-[#78716c] focus:outline-none"
                            />
                            <button
                              type="submit"
                              disabled={headerQuickFolderName.trim().length === 0}
                              aria-label="Buat dan pindahkan ke folder"
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#991b1b] text-white disabled:opacity-40"
                            >
                              <Check className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setHeaderQuickFolderOpen(true);
                              setHeaderQuickFolderName('');
                            }}
                            className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#991b1b] hover:bg-white"
                          >
                            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Buat folder baru</span>
                          </button>
                        )}
                      </div>
                    ) : null}

                    <div className="my-1 border-t border-[#f0ede7]" />

                    <button
                      type="button"
                      role="menuitem"
                      disabled={deletingSessionId === activeSession.id || isClearingAll}
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        void handleDeleteSession(activeSession.id);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Hapus</span>
                    </button>
                  </div>
                ) : null}
              </div>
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
            {!activeSessionId && pendingNewSessionFolder ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#e5e0d8] bg-[#faf8f5] px-3 py-1.5 text-xs text-[#44403c]">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <Folder className="h-3.5 w-3.5 shrink-0 text-[#991b1b]" aria-hidden="true" />
                  <span className="truncate">
                    Percakapan baru akan disimpan di folder{' '}
                    <strong className="font-semibold text-[#1c1917]">
                      {pendingNewSessionFolder.name}
                    </strong>
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setPendingNewSessionFolderId(null)}
                  aria-label="Batalkan pilihan folder"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#57534e] transition-colors hover:bg-white hover:text-[#1c1917]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : null}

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

      {/* Confirmation Dialog Modal: Clear All Chat History */}
      {confirmClearAll ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1c1917]/50 p-4 backdrop-blur-[2px]"
          onClick={() => {
            if (!isClearingAll) {
              setConfirmClearAll(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-all-chats-title"
            aria-describedby="clear-all-chats-description"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[#e5e0d8] bg-white p-5 shadow-[0_24px_48px_-16px_rgba(28,25,23,0.28)]"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-700">
                <Trash2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="clear-all-chats-title" className="text-base font-bold text-[#1c1917]">
                  Hapus seluruh riwayat chat?
                </h2>
                <p
                  id="clear-all-chats-description"
                  className="mt-1.5 text-sm leading-relaxed text-[#57534e]"
                >
                  Apakah Anda yakin ingin menghapus seluruh{' '}
                  <strong className="font-semibold text-[#1c1917]">
                    {sessions.length} riwayat percakapan
                  </strong>
                  ? Seluruh pesan akan dihapus secara permanen dan tidak dapat dikembalikan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                disabled={isClearingAll}
                aria-label="Tutup dialog konfirmasi"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#57534e] transition-colors hover:bg-[#f3f1ed] hover:text-[#1c1917] disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                autoFocus
                onClick={() => setConfirmClearAll(false)}
                disabled={isClearingAll}
                className="min-h-[40px] bg-white px-4 text-sm"
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={handleClearAllSessions}
                disabled={isClearingAll}
                className="min-h-[40px] gap-1.5 px-4 text-sm"
              >
                {isClearingAll ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Menghapus...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    <span>Ya, Hapus Semua</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
