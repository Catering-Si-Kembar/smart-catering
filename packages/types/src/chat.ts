// FS-07 & AI-14: Web chat proxy wire contracts (Express /api/v1/chat/*).
// The browser only talks to Express via BFF; Express talks to FastAPI (/api/v1/agents/chat or V1 /api/v1/rag/chat).

import type { AgentRoute, AgentStatus, IntentLabel, SpecializedAgentId } from './ai.js';

export type ChatAudience = 'INTERNAL' | 'EXTERNAL';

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

export type ChatPendingConfirmationSummary = Readonly<{
  workflowType: string;
  category?: string | null;
  summary?: string | null;
  orderNumber?: string | null;
  expiresAt?: string | null;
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
  intent?: IntentLabel | null;
  confidence?: number | null;
  agentId?: SpecializedAgentId | null;
  route?: AgentRoute | null;
  status?: AgentStatus | null;
  skillsUsed?: readonly string[];
  needsClarification?: boolean;
  pendingConfirmation?: ChatPendingConfirmationSummary | null;
}>;

export type ExternalOrderVerificationInput = Readonly<{
  orderNumber: string;
  phone: string;
}>;

export type SendExternalChatMessageRequest = Readonly<{
  message: string;
  sessionId?: string;
  verification?: ExternalOrderVerificationInput;
}>;

export type SendExternalChatMessageData = Readonly<{
  sessionId: string;
  reply: string;
  status: AgentStatus;
  needsClarification: boolean;
  pendingConfirmation: ChatPendingConfirmationSummary | null;
  sources: readonly ChatSourceItem[];
  isFallback: boolean;
  isCustomerVerified: boolean;
  verifiedOrderNumber: string | null;
  verificationNote?: string | null;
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
  intent?: IntentLabel | null;
  confidence?: number | null;
  agentId?: SpecializedAgentId | null;
  skillsUsed?: readonly string[];
  pendingConfirmation?: ChatPendingConfirmationSummary | null;
}>;
