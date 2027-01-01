import type { PaginationMeta } from '@smart-catering/types';

export type OrderStatus =
  'DRAFT' | 'CONFIRMED' | 'IN_PREPARATION' | 'READY' | 'DELIVERED' | 'CANCELLED';

export type PaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';

export type PaymentType = 'DOWN_PAYMENT' | 'FINAL_PAYMENT';

export interface FinanceConfig {
  readonly defaultMinDpPercentage: number;
  readonly allowAdminDpOverride: boolean;
  readonly businessName: string;
  readonly businessAddress: string;
  readonly businessPhone: string;
  readonly bankAccountInfo: string;
  readonly paymentTerms: string;
}

export interface InvoiceOrderItemRecord {
  readonly id: string;
  readonly menuId: string | null;
  readonly menuName: string;
  readonly unitPrice: number;
  readonly portion: number;
  readonly subtotal: number;
  readonly notes: string | null;
}

export interface InvoiceOrderRecord {
  readonly id: string;
  readonly orderNumber: string;
  readonly customerId: string | null;
  readonly customerName: string;
  readonly customerPhone: string | null;
  readonly eventDate: Date;
  readonly eventTime: string;
  readonly deliveryAddress: string;
  readonly notes: string | null;
  readonly status: OrderStatus;
  readonly totalAmount: number;
  readonly items: readonly InvoiceOrderItemRecord[];
}

export interface PaymentRecord {
  readonly id: string;
  readonly invoiceId: string;
  readonly paymentType: PaymentType;
  readonly amount: number;
  readonly method: string;
  readonly paidAt: Date;
  readonly notes: string | null;
  readonly receiptUrl: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface InvoiceRecord {
  readonly id: string;
  readonly invoiceNumber: string;
  readonly orderId: string;
  readonly totalAmount: number;
  readonly minDpPercentage: number;
  readonly minDpAmount: number;
  readonly paidAmount: number;
  readonly paymentStatus: PaymentStatus;
  readonly issuedAt: Date;
  readonly dueDate: Date | null;
  readonly dpPaidAt: Date | null;
  readonly paidOffAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly order: InvoiceOrderRecord;
  readonly payments: readonly PaymentRecord[];
}

export interface PaymentDto {
  readonly id: string;
  readonly invoiceId: string;
  readonly paymentType: PaymentType;
  readonly amount: number;
  readonly method: string;
  readonly paidAt: string;
  readonly notes: string | null;
  readonly receiptUrl: string | null;
  readonly createdAt: string;
}

export interface InvoiceOrderItemDto {
  readonly id: string;
  readonly menuId: string | null;
  readonly menuName: string;
  readonly unitPrice: number;
  readonly portion: number;
  readonly subtotal: number;
  readonly notes: string | null;
}

export interface InvoiceSummaryDto {
  readonly id: string;
  readonly invoiceNumber: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly orderStatus: OrderStatus;
  readonly customerName: string;
  readonly customerPhone: string | null;
  readonly eventDate: string;
  readonly eventTime: string;
  readonly totalAmount: number;
  readonly minDpPercentage: number;
  readonly minDpAmount: number;
  readonly paidAmount: number;
  readonly totalDpPaid: number;
  readonly remainingBalance: number;
  readonly paymentStatus: PaymentStatus;
  readonly paymentMethods?: readonly string[] | undefined;
  readonly issuedAt: string;
  readonly dueDate: string | null;
  readonly dpPaidAt: string | null;
  readonly paidOffAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface InvoiceDetailDto extends InvoiceSummaryDto {
  readonly deliveryAddress: string;
  readonly orderNotes: string | null;
  readonly items: readonly InvoiceOrderItemDto[];
  readonly payments: readonly PaymentDto[];
}

export interface CreateInvoiceInput {
  readonly orderId: string;
  readonly minDpPercentage?: number | undefined;
  readonly dueDate?: string | null | undefined;
}

export interface CreateInvoiceResult {
  readonly invoice: InvoiceDetailDto;
  readonly created: boolean;
}

export interface CreatePaymentInput {
  readonly invoiceId: string;
  readonly paymentType: PaymentType;
  readonly amount: number;
  readonly method: string;
  readonly paidAt?: string | undefined;
  readonly notes?: string | null | undefined;
  readonly receiptUrl?: string | null | undefined;
  readonly allowBelowMinDp?: boolean | undefined;
  readonly overrideReason?: string | undefined;
}

export interface RecordPaymentResultDto {
  readonly paymentId: string;
  readonly invoiceId: string;
  readonly orderId: string;
  readonly orderStatus: OrderStatus;
  readonly paymentType: PaymentType;
  readonly amountPaid: number;
  readonly totalPaid: number;
  readonly remainingBalance: number;
  readonly invoiceStatus: PaymentStatus;
  readonly dpPaidAt: string | null;
  readonly paidOffAt: string | null;
  readonly dpOverrideApplied?: boolean | undefined;
  readonly warning?: string | undefined;
}

export interface ListInvoicesFilters {
  readonly paymentStatus?: PaymentStatus | undefined;
  readonly dateFrom?: Date | undefined;
  readonly dateTo?: Date | undefined;
}

export interface ListInvoicesRepoQuery extends ListInvoicesFilters {
  readonly offset: number;
  readonly limit: number;
}

export interface ListInvoicesResult {
  readonly items: readonly InvoiceSummaryDto[];
  readonly pagination: PaginationMeta;
}

export interface CreateInvoiceRecordInput {
  readonly orderId: string;
  readonly invoiceNumber: string;
  readonly totalAmount: number;
  readonly minDpPercentage: number;
  readonly minDpAmount: number;
  readonly dueDate: Date | null;
}

export interface RecordPaymentTransactionInput {
  readonly invoiceId: string;
  readonly paymentType: PaymentType;
  readonly amount: number;
  readonly method: string;
  readonly paidAt: Date;
  readonly notes: string | null;
  readonly receiptUrl: string | null;
  readonly nextPaidAmount: number;
  readonly nextPaymentStatus: PaymentStatus;
  readonly nextDpPaidAt: Date | null;
  readonly nextPaidOffAt: Date | null;
  readonly shouldConfirmOrder: boolean;
}

export interface RecordPaymentTransactionOutput {
  readonly payment: PaymentRecord;
  readonly invoice: InvoiceRecord;
  readonly orderStatus: OrderStatus;
}

export interface InvoicePdfResult {
  readonly buffer: Buffer;
  readonly filename: string;
  readonly invoiceNumber: string;
}

export interface FinanceRepository {
  listInvoices(
    query: ListInvoicesRepoQuery,
  ): Promise<Readonly<{ items: readonly InvoiceRecord[]; total: number }>>;
  findInvoiceById(id: string): Promise<InvoiceRecord | null>;
  findInvoiceByOrderId(orderId: string): Promise<InvoiceRecord | null>;
  findOrderById(orderId: string): Promise<InvoiceOrderRecord | null>;
  createInvoiceForOrder(
    input: CreateInvoiceRecordInput,
  ): Promise<Readonly<{ invoice: InvoiceRecord; created: boolean }>>;
  recordPaymentTransaction(
    input: RecordPaymentTransactionInput,
  ): Promise<RecordPaymentTransactionOutput>;
}
