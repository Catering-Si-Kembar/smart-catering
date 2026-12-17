import type {
  AgentActorRole,
  AgentChatData,
  AgentChatRequest,
  ChatAudience,
} from '@smart-catering/types';
import type { AiCallContext } from '../ai-service/client.js';

export type WahaActorRole = 'ADMIN' | 'STAFF';
export type WahaAudience = ChatAudience;
export type WahaResolvedActorRole = AgentActorRole;

export interface WahaRegisteredUser {
  readonly userId: string;
  readonly role: WahaActorRole;
  readonly whatsappNumber: string;
  readonly name?: string;
}

export interface WahaExternalCustomer {
  readonly customerId: string | null;
  readonly name: string;
  readonly phone: string;
}

export interface WahaSessionRecord {
  readonly id: string;
  readonly audience: WahaAudience;
  readonly whatsappNumber: string;
  readonly userId?: string | null;
  readonly userRole?: WahaActorRole | null;
  readonly workflowStateJson?: unknown;
}

export interface WahaGetOrCreateSessionInput {
  readonly audience: WahaAudience;
  readonly whatsappNumber: string;
  readonly userId?: string | null;
  readonly userRole?: WahaActorRole | null;
  readonly customerId?: string | null;
  readonly customerPhone?: string | null;
  readonly title?: string | null;
}

export interface WahaDatabaseUserRecord {
  readonly id: string;
  readonly role: WahaActorRole;
  readonly whatsappNumber: string | null;
  readonly isActive: boolean;
  readonly name?: string;
}

export interface WahaDatabaseUserLookupPort {
  findAllWithWhatsappNumber(): Promise<readonly WahaDatabaseUserRecord[]>;
}

export interface WahaInboundMessageData {
  readonly id: string;
  readonly from: string;
  readonly body: string;
  readonly fromMe?: boolean;
  readonly timestamp?: number;
}

export interface WahaInboundWebhookPayload {
  readonly event: string;
  readonly session: string;
  readonly payload: WahaInboundMessageData;
}

export interface WahaResolveLidInput {
  readonly lid: string;
  readonly session?: string;
  readonly requestId?: string;
}

export type WahaLidResolutionResult =
  | {
      readonly status: 'resolved';
      readonly lid: string;
      readonly pn: string;
      readonly normalizedPhone: string;
    }
  | {
      readonly status: 'not_found' | 'invalid' | 'failed';
      readonly lid: string;
      readonly errorCode: string;
    };

export interface WahaLidLookupPort {
  resolveLid(input: WahaResolveLidInput): Promise<WahaLidResolutionResult>;
}

export type WhatsappResolvedIdentity =
  | {
      readonly status: 'resolved';
      readonly senderKind: 'phone' | 'lid';
      readonly normalizedPhone: string;
      readonly replyChatId: string;
      readonly lid?: string;
      readonly cacheHit: boolean;
    }
  | {
      readonly status: 'invalid' | 'unresolved' | 'failed';
      readonly senderKind: 'lid' | 'unknown';
      readonly errorCode: string;
      readonly lid?: string;
    };

export interface WhatsappIdentityResolverPort {
  resolve(
    rawSender: string,
    session: string,
    requestId?: string,
  ): Promise<WhatsappResolvedIdentity>;
}

export interface WahaOutboundMessageInput {
  readonly to: string;
  readonly text: string;
  readonly idempotencyKey: string;
  readonly normalizedPhone?: string;
  readonly session?: string;
  readonly requestId?: string;
}

export interface WahaPresenceInput {
  readonly to: string;
  readonly session?: string;
  readonly requestId?: string;
}

export type WahaOutboundStatus = 'SENT' | 'DUPLICATE_SKIPPED' | 'FAILED_FALLBACK';

export interface WahaOutboundSendResult {
  readonly status: WahaOutboundStatus;
  readonly normalizedPhone: string;
  readonly attempts: number;
  readonly messageId?: string;
  readonly fallbackChannel?: 'IN_APP_EMAIL';
  readonly errorCode?: string;
}

export type WahaSessionState = 'WORKING' | 'STOPPED' | 'DISCONNECTED' | 'UNCONFIGURED';

export interface WahaSessionSnapshot {
  readonly connected: boolean;
  readonly state: WahaSessionState;
  readonly session: string;
  readonly errorCode?: string;
}

export interface WahaStatusResponseData {
  readonly connected: boolean;
  readonly state: WahaSessionState;
  readonly session: string;
  readonly whitelistedCount: number;
  readonly fallbackMode: 'IN_APP_AND_EMAIL' | 'CLOUD_API_TEST';
  readonly prototypeOnly: true;
  readonly prototypeNotice: string;
}

export interface WahaChatHistoryTurn {
  readonly role: 'user' | 'assistant';
  readonly content: string;
}

export interface WahaRagChatInput {
  readonly message: string;
  readonly conversationId: string;
  readonly userId: string;
  readonly userRole: WahaActorRole;
  readonly history: readonly WahaChatHistoryTurn[];
  readonly requestId: string;
}

export interface WahaRagSourceItem {
  readonly source: string;
  readonly category?: string;
  readonly version?: string;
  readonly validatedAt?: string;
  readonly validationStatus?: string;
  readonly referenceId?: string;
}

export interface WahaRagChatOutput {
  readonly reply: string;
  readonly isRelevant: boolean;
  readonly toolsCalled: readonly string[];
  readonly sources?: readonly WahaRagSourceItem[];
  readonly tokensUsed?: number | null;
  readonly isFallback: boolean;
}

export interface WahaChatLogEntry {
  readonly channel: 'WHATSAPP';
  readonly audience?: WahaAudience;
  readonly conversationId: string;
  readonly userId: string | null;
  readonly userRole: WahaResolvedActorRole;
  readonly inboundMessageId: string;
  readonly userMessage: string;
  readonly assistantReply: string;
  readonly isRelevant: boolean;
  readonly intent?: string | null;
  readonly confidence?: number | null;
  readonly agentId?: string | null;
  readonly skillsUsed?: readonly string[];
  readonly toolsCalled: readonly string[];
  readonly sources?: readonly Readonly<Record<string, unknown>>[];
  readonly latencyMs?: number;
  readonly isFallback: boolean;
  readonly deliveryStatus: WahaOutboundStatus;
  readonly workflowStateJson?: unknown;
  readonly updateWorkflowState?: boolean;
  readonly requestId: string;
  readonly createdAt: string;
}

export type WahaWebhookAction =
  | 'replied'
  | 'replied_with_ai_fallback'
  | 'reply_failed_fallback'
  | 'duplicate_skipped'
  | 'rejected_unregistered'
  | 'rejected_identity_unresolved'
  | 'ignored';

export interface WahaWebhookHandlingResult {
  readonly action: WahaWebhookAction;
  readonly eventId?: string;
  readonly audience?: WahaAudience;
  readonly userId?: string;
  readonly userRole?: WahaResolvedActorRole;
  readonly isFallback: boolean;
  readonly deliveryStatus?: WahaOutboundStatus;
  readonly fallbackChannel?: 'IN_APP_EMAIL';
}

export interface WahaUserDirectoryPort {
  findByWhatsappNumber(normalizedPhone: string): Promise<WahaRegisteredUser | null>;
  findExternalCustomerByPhone?(normalizedPhone: string): Promise<WahaExternalCustomer | null>;
  countWhitelistedUsers(): Promise<number>;
}

export interface WahaChatLogPort {
  recordExchange(entry: WahaChatLogEntry): Promise<void>;
  getRecentHistory(conversationId: string, limit?: number): Promise<readonly WahaChatHistoryTurn[]>;
  hasProcessedInboundMessage?(inboundMessageId: string): Promise<boolean>;
  getOrCreateSession?(input: WahaGetOrCreateSessionInput): Promise<WahaSessionRecord>;
  clearInternalWorkflowStatesForPhone?(whatsappNumber: string): Promise<void>;
}

export interface WahaRagClientPort {
  chat(input: WahaRagChatInput): Promise<WahaRagChatOutput>;
}

export interface WahaAgentClientPort {
  agentChat(payload: AgentChatRequest, call?: AiCallContext): Promise<AgentChatData>;
}

export interface WahaOutboundPort {
  sendTextMessage(input: WahaOutboundMessageInput): Promise<WahaOutboundSendResult>;
  getSessionStatus(session?: string): Promise<WahaSessionSnapshot>;
  resolveLid?(input: WahaResolveLidInput): Promise<WahaLidResolutionResult>;
  sendSeen?(input: WahaPresenceInput): Promise<void>;
  startTyping?(input: WahaPresenceInput): Promise<void>;
  stopTyping?(input: WahaPresenceInput): Promise<void>;
}

export interface WahaLogger {
  info(payload: Readonly<Record<string, unknown>>): void;
  warn(payload: Readonly<Record<string, unknown>>): void;
  error(payload: Readonly<Record<string, unknown>>): void;
}
