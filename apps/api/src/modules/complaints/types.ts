export type ComplaintCategoryValue = 'DELIVERY' | 'FOOD_QUALITY' | 'PAYMENT' | 'GENERAL';
export type ComplaintStatusValue = 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'CLOSED';
export type ComplaintChannelValue = 'WEB' | 'WHATSAPP';
export type ComplaintNotificationStatus = 'queued' | 'sent' | 'failed';

export const COMPLAINT_CATEGORY_VALUES: readonly ComplaintCategoryValue[] = Object.freeze([
  'DELIVERY',
  'FOOD_QUALITY',
  'PAYMENT',
  'GENERAL',
]);

export const COMPLAINT_STATUS_VALUES: readonly ComplaintStatusValue[] = Object.freeze([
  'OPEN',
  'IN_REVIEW',
  'RESOLVED',
  'CLOSED',
]);

export const COMPLAINT_CHANNEL_VALUES: readonly ComplaintChannelValue[] = Object.freeze([
  'WEB',
  'WHATSAPP',
]);

export type ComplaintTicketRecord = Readonly<{
  id: string;
  ticketNumber: string;
  idempotencyKey: string;
  orderId: string | null;
  orderNumber?: string | null | undefined;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  channel: string;
  category: ComplaintCategoryValue;
  summary: string;
  sentiment: string | null;
  needsAttention: boolean;
  status: ComplaintStatusValue;
  notificationLogId: string | null;
  isSynthetic: boolean;
  createdAt: Date;
  updatedAt: Date;
}>;

export type ComplaintTicketDto = Readonly<{
  id: string;
  ticketNumber: string;
  idempotencyKey: string;
  orderId: string | null;
  orderNumber: string | null;
  customerId: string | null;
  customerName: string;
  channel: string;
  category: ComplaintCategoryValue;
  summary: string;
  sentiment: string | null;
  needsAttention: boolean;
  status: ComplaintStatusValue;
  notificationLogId: string | null;
  isSynthetic: boolean;
  createdAt: string;
  updatedAt: string;
}>;

export type AdminComplaintTicketDto = Readonly<
  ComplaintTicketDto & {
    customerPhone: string | null;
  }
>;

export type AdminComplaintCountsDto = Readonly<{
  all: number;
  open: number;
  inReview: number;
  resolved: number;
  closed: number;
  priority: number;
}>;

export type AdminComplaintsListFilter = Readonly<{
  status?: ComplaintStatusValue | undefined;
  category?: ComplaintCategoryValue | undefined;
  needsAttention?: boolean | undefined;
  includeSynthetic: boolean;
  search?: string | undefined;
  page: number;
  limit: number;
}>;

export type AdminComplaintsListRecordResult = Readonly<{
  items: readonly ComplaintTicketRecord[];
  total: number;
  counts: AdminComplaintCountsDto;
}>;

export type AdminComplaintsListResult = Readonly<{
  items: readonly AdminComplaintTicketDto[];
  total: number;
  counts: AdminComplaintCountsDto;
}>;

export type UpdateComplaintTicketData = Readonly<{
  status?: ComplaintStatusValue | undefined;
  needsAttention?: boolean | undefined;
}>;

export type ComplaintEscalationResultDto = Readonly<{
  ticket: ComplaintTicketDto;
  isDuplicate: boolean;
  notificationStatus: ComplaintNotificationStatus;
  notificationLogId: string | null;
  notificationChannelsQueued: readonly ('IN_APP' | 'WHATSAPP')[];
  partialSuccess: boolean;
  notificationError: string | null;
}>;

export type AdminRecipientRecord = Readonly<{
  id: string;
  username: string;
  name: string;
  whatsappNumber: string | null;
}>;

export type CreateComplaintRecordInput = Readonly<{
  ticketNumber: string;
  idempotencyKey: string;
  orderId: string | null;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  channel: ComplaintChannelValue;
  category: ComplaintCategoryValue;
  summary: string;
  sentiment: string | null;
  needsAttention: boolean;
  isSynthetic: boolean;
}>;

export type EnqueueEscalationNotificationInput = Readonly<{
  idempotencyKey: string;
  channel: 'IN_APP' | 'WHATSAPP';
  recipient: string;
  title: string;
  message: string;
}>;

export type EnqueueEscalationNotificationResult = Readonly<{
  id: string;
  status: 'PENDING' | 'SENT' | 'FAILED';
}>;

export type QueryComplaintsFilter = Readonly<{
  ticketNumber?: string | undefined;
  status?: ComplaintStatusValue | undefined;
  category?: ComplaintCategoryValue | undefined;
  customerId?: string | undefined;
  verifiedPhoneVariants?: readonly string[] | undefined;
  limit: number;
}>;

export interface ComplaintsRepository {
  findByIdempotencyKey(idempotencyKey: string): Promise<ComplaintTicketRecord | null>;
  findOrderByIdentifier(
    params: Readonly<{
      orderId?: string | undefined;
      orderNumber?: string | undefined;
      customerId?: string | undefined;
      verifiedPhoneVariants?: readonly string[] | undefined;
    }>,
  ): Promise<Readonly<{ id: string; orderNumber: string; customerId: string | null }> | null>;
  createTicket(input: CreateComplaintRecordInput): Promise<ComplaintTicketRecord>;
  attachNotificationLogId(ticketId: string, notificationLogId: string): Promise<void>;
  findNotificationStatusById(
    notificationLogId: string,
  ): Promise<'PENDING' | 'SENT' | 'FAILED' | null>;
  findEscalationNotificationStatuses?(
    ticketNumber: string,
  ): Promise<
    readonly Readonly<{ id: string; channel: string; status: 'PENDING' | 'SENT' | 'FAILED' }>[]
  >;
  findActiveAdminRecipients(): Promise<readonly AdminRecipientRecord[]>;
  enqueueEscalationNotification(
    input: EnqueueEscalationNotificationInput,
  ): Promise<EnqueueEscalationNotificationResult>;
  listTickets(filter: QueryComplaintsFilter): Promise<readonly ComplaintTicketRecord[]>;
  listAdminTickets?(filter: AdminComplaintsListFilter): Promise<AdminComplaintsListRecordResult>;
  findTicketById?(id: string): Promise<ComplaintTicketRecord | null>;
  updateTicket?(id: string, data: UpdateComplaintTicketData): Promise<ComplaintTicketRecord | null>;
}
