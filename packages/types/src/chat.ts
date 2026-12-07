// FS-07: Web chat proxy wire contracts (Express /api/v1/chat/*).
// The browser only talks to Express; Express talks to FastAPI /api/v1/rag/chat (AI-05).

export type ChatValidationStatus = 'verified' | 'draft';

export type ChatSourceItem = Readonly<{
  source: string;
  category: string;
  version: string | null;
  validatedAt: string | null;
  validationStatus: ChatValidationStatus | null;
  chunkId: string | null;
  referenceId: string | null;
}>;

export type SendChatMessageRequest = Readonly<{
  message: string;
  sessionId?: string;
}>;

export type SendChatMessageData = Readonly<{
  sessionId: string;
  reply: string;
  isRelevant: boolean;
  toolsCalled: readonly string[];
  sources: readonly ChatSourceItem[];
  isFallback: boolean;
  latencyMs: number;
}>;

export type ChatSessionSummary = Readonly<{
  id: string;
  title: string | null;
  channel: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}>;

export type ChatHistoryEntry = Readonly<{
  id: string;
  message: string;
  reply: string | null;
  isRelevant: boolean | null;
  toolsCalled: readonly string[];
  sources: readonly ChatSourceItem[];
  isFallback: boolean;
  latencyMs: number | null;
  createdAt: string;
}>;
