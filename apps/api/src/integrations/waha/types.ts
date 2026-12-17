export type WahaActorRole = 'ADMIN' | 'STAFF';

export interface WahaRegisteredUser {
  readonly userId: string;
  readonly role: WahaActorRole;
  readonly whatsappNumber: string;
  readonly name?: string;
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
  readonly conversationId: string;
  readonly userId: string;
  readonly userRole: WahaActorRole;
  readonly inboundMessageId: string;
  readonly userMessage: string;
  readonly assistantReply: string;
  readonly isRelevant: boolean;
  readonly toolsCalled: readonly string[];
  readonly isFallback: boolean;
  readonly deliveryStatus: WahaOutboundStatus;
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
  readonly userId?: string;
  readonly userRole?: WahaActorRole;
  readonly isFallback: boolean;
  readonly deliveryStatus?: WahaOutboundStatus;
  readonly fallbackChannel?: 'IN_APP_EMAIL';
}

export interface WahaUserDirectoryPort {
  findByWhatsappNumber(normalizedPhone: string): Promise<WahaRegisteredUser | null>;
  countWhitelistedUsers(): Promise<number>;
}

export interface WahaChatLogPort {
  recordExchange(entry: WahaChatLogEntry): Promise<void>;
  getRecentHistory(conversationId: string, limit?: number): Promise<readonly WahaChatHistoryTurn[]>;
}

export interface WahaRagClientPort {
  chat(input: WahaRagChatInput): Promise<WahaRagChatOutput>;
}

export interface WahaOutboundPort {
  sendTextMessage(input: WahaOutboundMessageInput): Promise<WahaOutboundSendResult>;
  getSessionStatus(session?: string): Promise<WahaSessionSnapshot>;
  resolveLid?(input: WahaResolveLidInput): Promise<WahaLidResolutionResult>;
}

export interface WahaLogger {
  info(payload: Readonly<Record<string, unknown>>): void;
  warn(payload: Readonly<Record<string, unknown>>): void;
  error(payload: Readonly<Record<string, unknown>>): void;
}
