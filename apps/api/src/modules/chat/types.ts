export type ChatSessionRecord = Readonly<{
  id: string;
  channel: string;
  userId: string | null;
  title: string | null;
  messageCount: number;
  createdAt: Date;
  updatedAt: Date;
}>;

export type ChatLogRecord = Readonly<{
  id: string;
  sessionId: string;
  userId: string | null;
  channel: string;
  message: string;
  reply: string | null;
  isRelevant: boolean | null;
  toolsCalled: unknown;
  sourcesJson: unknown;
  latencyMs: number | null;
  isFallback: boolean;
  createdAt: Date;
}>;

export type CreateChatSessionInput = Readonly<{
  userId: string;
  title: string | null;
}>;

export type CreateChatLogInput = Readonly<{
  sessionId: string;
  userId: string;
  message: string;
  reply: string | null;
  isRelevant: boolean | null;
  toolsCalled: readonly string[];
  sources: readonly Readonly<Record<string, unknown>>[];
  latencyMs: number;
  isFallback: boolean;
}>;

export type ChatPageQuery = Readonly<{
  offset: number;
  limit: number;
}>;

export type ChatPage<T> = Readonly<{
  items: readonly T[];
  total: number;
}>;

export interface ChatRepository {
  createSession(input: CreateChatSessionInput): Promise<ChatSessionRecord>;
  findSessionForUser(sessionId: string, userId: string): Promise<ChatSessionRecord | null>;
  listSessionsForUser(userId: string, query: ChatPageQuery): Promise<ChatPage<ChatSessionRecord>>;
  listLogs(sessionId: string, query: ChatPageQuery): Promise<ChatPage<ChatLogRecord>>;
  /** Most recent logs of a session, returned in chronological (ascending) order. */
  listRecentLogs(sessionId: string, limit: number): Promise<readonly ChatLogRecord[]>;
  createLog(input: CreateChatLogInput): Promise<ChatLogRecord>;
  deleteSessionForUser(sessionId: string, userId: string): Promise<boolean>;
  deleteAllSessionsForUser(userId: string): Promise<number>;
}
