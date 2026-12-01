import type {
  PaginationMeta,
  RagChatData,
  RagChatRequest,
  RagValidationStatus,
} from '@smart-catering/types';
import type { AiCallContext } from '../../integrations/ai-service/index.js';
import type { PaginationQuery } from '../../lib/pagination.js';
import type { UserRole } from '../auth/types.js';

export type ChatChannel = 'WEB' | 'WHATSAPP';

export type OrderStatusValue =
  'DRAFT' | 'CONFIRMED' | 'IN_PREPARATION' | 'READY' | 'DELIVERED' | 'CANCELLED';

export type PaymentStatusValue = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';

export type PaymentTypeValue = 'DOWN_PAYMENT' | 'FINAL_PAYMENT';

export interface ChatSourceItem {
  readonly source: string;
  readonly category: string;
  readonly chunkId?: string | null | undefined;
  readonly version?: string | null | undefined;
  readonly validatedAt?: string | null | undefined;
  readonly validationStatus?: RagValidationStatus | null | undefined;
  readonly isVerified?: boolean | null | undefined;
  readonly referenceId?: string | null | undefined;
}

export interface ChatSessionRecord {
  readonly id: string;
  readonly channel: string;
  readonly userId: string | null;
  readonly title: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ChatSessionSummary {
  readonly id: string;
  readonly channel: string;
  readonly title: string | null;
  readonly messageCount: number;
  readonly lastMessagePreview: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ChatLogRecord {
  readonly id: string;
  readonly sessionId: string;
  readonly userId: string | null;
  readonly channel: string;
  readonly message: string;
  readonly reply: string | null;
  readonly isRelevant: boolean | null;
  readonly toolsCalled: readonly string[];
  readonly sources: readonly ChatSourceItem[];
  readonly latencyMs: number | null;
  readonly isFallback: boolean;
  readonly createdAt: Date;
}

export interface ChatMessageItem {
  readonly id: string;
  readonly sessionId: string;
  readonly channel: string;
  readonly message: string;
  readonly reply: string | null;
  readonly isRelevant: boolean | null;
  readonly toolsCalled: readonly string[];
  readonly sources: readonly ChatSourceItem[];
  readonly latencyMs: number | null;
  readonly isFallback: boolean;
  readonly createdAt: string;
}

export interface SendChatMessageInput {
  readonly message: string;
  readonly sessionId?: string | undefined;
}

export interface SendChatMessageResult {
  readonly sessionId: string;
  readonly messageId: string;
  readonly reply: string;
  readonly isRelevant: boolean;
  readonly toolsCalled: readonly string[];
  readonly sources: readonly ChatSourceItem[];
  readonly isFallback: boolean;
  readonly latencyMs: number;
}

export interface CreateChatSessionInput {
  readonly userId: string;
  readonly channel: ChatChannel;
  readonly title: string;
}

export interface CreateChatLogInput {
  readonly sessionId: string;
  readonly userId: string;
  readonly channel: ChatChannel;
  readonly message: string;
  readonly reply: string | null;
  readonly isRelevant: boolean | null;
  readonly toolsCalled: readonly string[];
  readonly sources: readonly ChatSourceItem[];
  readonly latencyMs: number;
  readonly isFallback: boolean;
}

export interface PaginatedResult<T> {
  readonly items: readonly T[];
  readonly pagination: PaginationMeta;
}

export interface ChatSessionListRow {
  readonly session: ChatSessionRecord;
  readonly messageCount: number;
  readonly lastMessage: string | null;
}

export interface ChatRepository {
  createSession(input: CreateChatSessionInput): Promise<ChatSessionRecord>;
  findSessionById(sessionId: string): Promise<ChatSessionRecord | null>;
  touchSession(sessionId: string): Promise<void>;
  listSessionsByUser(
    userId: string,
    pagination: PaginationQuery,
  ): Promise<{ readonly items: readonly ChatSessionListRow[]; readonly total: number }>;
  createLog(input: CreateChatLogInput): Promise<ChatLogRecord>;
  listRecentLogs(sessionId: string, limit: number): Promise<readonly ChatLogRecord[]>;
  listLogsBySession(
    sessionId: string,
    pagination: PaginationQuery,
  ): Promise<{ readonly items: readonly ChatLogRecord[]; readonly total: number }>;
}

export interface ChatRagClientPort {
  ragChat(payload: RagChatRequest, call?: AiCallContext): Promise<RagChatData>;
}

export interface AgentOrderLineItem {
  readonly menuName: string;
  readonly portion: number;
  readonly unitPrice?: number | undefined;
  readonly subtotal?: number | undefined;
  readonly notes: string | null;
}

export interface AgentOrderRecord {
  readonly id: string;
  readonly orderNumber: string;
  readonly customerName: string;
  readonly eventDate: Date;
  readonly eventTime: string;
  readonly deliveryAddress: string;
  readonly notes: string | null;
  readonly status: OrderStatusValue;
  readonly totalAmount: number;
  readonly isSynthetic: boolean;
  readonly paymentStatus: PaymentStatusValue | null;
  readonly items: readonly {
    readonly menuName: string;
    readonly portion: number;
    readonly unitPrice: number;
    readonly subtotal: number;
    readonly notes: string | null;
  }[];
}

export interface AgentOrderOutput {
  readonly id: string;
  readonly orderNumber: string;
  readonly customerName: string;
  readonly eventDate: string;
  readonly eventTime: string;
  readonly deliveryAddress: string;
  readonly notes: string | null;
  readonly status: OrderStatusValue;
  readonly totalPortions: number;
  readonly isSynthetic: boolean;
  readonly items: readonly AgentOrderLineItem[];
  readonly totalAmount?: number | undefined;
  readonly paymentStatus?: PaymentStatusValue | null | undefined;
}

export interface AgentScheduleFilter {
  readonly startDate: Date;
  readonly endDate: Date;
  readonly status?: OrderStatusValue | undefined;
}

export interface AgentScheduleOutput {
  readonly id: string;
  readonly orderNumber: string;
  readonly customerName: string;
  readonly eventDate: string;
  readonly eventTime: string;
  readonly deliveryAddress: string;
  readonly status: OrderStatusValue;
  readonly totalPortions: number;
  readonly notes: string | null;
  readonly isSynthetic: boolean;
  readonly items: readonly {
    readonly menuName: string;
    readonly portion: number;
    readonly notes: string | null;
  }[];
}

export interface AgentInvoicePaymentItem {
  readonly paymentType: PaymentTypeValue;
  readonly amount: number;
  readonly method: string;
  readonly paidAt: string;
}

export interface AgentInvoiceRecord {
  readonly id: string;
  readonly invoiceNumber: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly customerName: string;
  readonly eventDate: Date;
  readonly totalAmount: number;
  readonly minDpPercentage: number;
  readonly minDpAmount: number;
  readonly paidAmount: number;
  readonly paymentStatus: PaymentStatusValue;
  readonly issuedAt: Date;
  readonly dueDate: Date | null;
  readonly isSynthetic: boolean;
  readonly payments: readonly {
    readonly paymentType: PaymentTypeValue;
    readonly amount: number;
    readonly method: string;
    readonly paidAt: Date;
  }[];
}

export interface AgentInvoiceOutput {
  readonly id: string;
  readonly invoiceNumber: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly customerName: string;
  readonly eventDate: string;
  readonly totalAmount: number;
  readonly minDpPercentage: number;
  readonly minDpAmount: number;
  readonly paidAmount: number;
  readonly remainingAmount: number;
  readonly paymentStatus: PaymentStatusValue;
  readonly issuedAt: string;
  readonly dueDate: string | null;
  readonly isSynthetic: boolean;
  readonly payments: readonly AgentInvoicePaymentItem[];
}

export interface AgentToolsRepository {
  findOrdersByQuery(query: string, limit: number): Promise<readonly AgentOrderRecord[]>;
  findSchedule(filter: AgentScheduleFilter, limit: number): Promise<readonly AgentOrderRecord[]>;
  findInvoicesByQuery(query: string, limit: number): Promise<readonly AgentInvoiceRecord[]>;
}

export interface AgentActorContext {
  readonly role: UserRole;
  readonly actorId?: string | undefined;
  readonly requestId: string;
}

export interface SecurityAuditLogger {
  readonly warn: (payload: Readonly<Record<string, unknown>>) => void;
  readonly error: (payload: Readonly<Record<string, unknown>>) => void;
}
