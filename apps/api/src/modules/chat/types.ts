import type { ChatAudience } from '@smart-catering/types';

export type ChatSessionRecord = Readonly<{
  id: string;
  audience?: ChatAudience | undefined;
  channel: string;
  userId: string | null;
  customerId?: string | null | undefined;
  customerPhone?: string | null | undefined;
  title: string | null;
  workflowStateJson?: unknown;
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
  intent?: string | null | undefined;
  confidence?: number | null | undefined;
  agentId?: string | null | undefined;
  skillsUsed?: unknown;
  toolsCalled: unknown;
  sourcesJson: unknown;
  latencyMs: number | null;
  isFallback: boolean;
  deliveryStatus?: string | null | undefined;
  createdAt: Date;
}>;

export type CreateChatSessionInput = Readonly<{
  userId: string;
  title: string | null;
}>;

export type CreateExternalChatSessionInput = Readonly<{
  id: string;
  title: string | null;
  customerId?: string | null | undefined;
  customerPhone?: string | null | undefined;
}>;

export type VerifiedExternalOrderMatch = Readonly<{
  orderNumber: string;
  customerId: string | null;
  customerName: string;
  normalizedPhone: string;
}>;

export type CreateChatLogInput = Readonly<{
  sessionId: string;
  userId: string | null;
  message: string;
  reply: string | null;
  isRelevant: boolean | null;
  intent?: string | null | undefined;
  confidence?: number | null | undefined;
  agentId?: string | null | undefined;
  skillsUsed?: readonly string[] | undefined;
  toolsCalled: readonly string[];
  sources: readonly Readonly<Record<string, unknown>>[];
  latencyMs: number;
  isFallback: boolean;
  deliveryStatus?: string | null | undefined;
  workflowStateJson?: unknown;
  updateWorkflowState?: boolean | undefined;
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
  createExternalSession?(input: CreateExternalChatSessionInput): Promise<ChatSessionRecord>;
  findExternalWebSession?(sessionId: string): Promise<ChatSessionRecord | null>;
  bindExternalCustomer?(
    sessionId: string,
    input: Readonly<{ customerId: string | null; customerPhone: string }>,
  ): Promise<void>;
  verifyExternalOrderOwnership?(
    orderNumber: string,
    phoneVariants: readonly string[],
    normalizedPhone: string,
  ): Promise<VerifiedExternalOrderMatch | null>;
  listLogs(sessionId: string, query: ChatPageQuery): Promise<ChatPage<ChatLogRecord>>;
  /** Most recent logs of a session, returned in chronological (ascending) order. */
  listRecentLogs(sessionId: string, limit: number): Promise<readonly ChatLogRecord[]>;
  createLog(input: CreateChatLogInput): Promise<ChatLogRecord>;
  deleteSessionForUser(sessionId: string, userId: string): Promise<boolean>;
  deleteAllSessionsForUser(userId: string): Promise<number>;
}
