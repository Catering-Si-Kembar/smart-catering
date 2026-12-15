import crypto from 'node:crypto';
import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import {
  createConflictError,
  createNotFoundError,
  createValidationError,
} from '../../lib/errors.js';
import { createPaginationMeta, type PaginationQuery } from '../../lib/pagination.js';
import { calculateMinDpAmount, resolveFinanceConfig } from './config.js';
import { formatRupiah, renderInvoicePdfBuffer, sanitizeInvoiceFilename } from './pdf.js';
import { PrismaFinanceRepository } from './repository.js';
import type {
  CreateInvoiceInput,
  CreateInvoiceResult,
  CreatePaymentInput,
  FinanceConfig,
  FinanceRepository,
  InvoiceDetailDto,
  InvoicePdfResult,
  InvoiceRecord,
  InvoiceSummaryDto,
  ListInvoicesFilters,
  ListInvoicesResult,
  PaymentDto,
  PaymentRecord,
  PaymentStatus,
  RecordPaymentResultDto,
} from './types.js';

export interface FinanceServiceOptions {
  readonly repository?: FinanceRepository | undefined;
  readonly envOverride?: RuntimeEnvironment | undefined;
  readonly config?: Partial<FinanceConfig> | undefined;
  readonly now?: (() => Date) | undefined;
}

function toPaymentDto(payment: PaymentRecord): PaymentDto {
  return Object.freeze({
    id: payment.id,
    invoiceId: payment.invoiceId,
    paymentType: payment.paymentType,
    amount: payment.amount,
    method: payment.method,
    paidAt: payment.paidAt.toISOString(),
    notes: payment.notes,
    receiptUrl: payment.receiptUrl,
    createdAt: payment.createdAt.toISOString(),
  });
}

function computeTotalDpPaid(payments: readonly PaymentRecord[]): number {
  let total = 0;
  for (const payment of payments) {
    if (payment.paymentType === 'DOWN_PAYMENT') {
      total += payment.amount;
    }
  }
  return total;
}

function toInvoiceSummaryDto(invoice: InvoiceRecord): InvoiceSummaryDto {
  const remainingBalance = Math.max(0, invoice.totalAmount - invoice.paidAmount);
  return Object.freeze({
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    orderId: invoice.orderId,
    orderNumber: invoice.order.orderNumber,
    orderStatus: invoice.order.status,
    customerName: invoice.order.customerName,
    customerPhone: invoice.order.customerPhone,
    eventDate: invoice.order.eventDate.toISOString(),
    eventTime: invoice.order.eventTime,
    totalAmount: invoice.totalAmount,
    minDpPercentage: invoice.minDpPercentage,
    minDpAmount: invoice.minDpAmount,
    paidAmount: invoice.paidAmount,
    totalDpPaid: computeTotalDpPaid(invoice.payments),
    remainingBalance,
    paymentStatus: invoice.paymentStatus,
    paymentMethods: Object.freeze(Array.from(new Set(invoice.payments.map((p) => p.method)))),
    issuedAt: invoice.issuedAt.toISOString(),
    dueDate: invoice.dueDate ? invoice.dueDate.toISOString() : null,
    dpPaidAt: invoice.dpPaidAt ? invoice.dpPaidAt.toISOString() : null,
    paidOffAt: invoice.paidOffAt ? invoice.paidOffAt.toISOString() : null,
    createdAt: invoice.createdAt.toISOString(),
    updatedAt: invoice.updatedAt.toISOString(),
  });
}

function toInvoiceDetailDto(invoice: InvoiceRecord): InvoiceDetailDto {
  const summary = toInvoiceSummaryDto(invoice);
  return Object.freeze({
    ...summary,
    deliveryAddress: invoice.order.deliveryAddress,
    orderNotes: invoice.order.notes,
    items: Object.freeze(
      invoice.order.items.map((item) =>
        Object.freeze({
          id: item.id,
          menuId: item.menuId,
          menuName: item.menuName,
          unitPrice: item.unitPrice,
          portion: item.portion,
          subtotal: item.subtotal,
          notes: item.notes,
        }),
      ),
    ),
    payments: Object.freeze(invoice.payments.map(toPaymentDto)),
  });
}

function generateInvoiceNumber(now: Date): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `INV-${year}${month}-${suffix}`;
}

export class FinanceService {
  private readonly repository: FinanceRepository;
  private readonly config: FinanceConfig;
  private readonly now: () => Date;

  public constructor(options: FinanceServiceOptions = {}) {
    this.repository = options.repository ?? new PrismaFinanceRepository();
    this.config = resolveFinanceConfig(options.envOverride, options.config);
    this.now = options.now ?? (() => new Date());
  }

  public getConfig(): FinanceConfig {
    return this.config;
  }

  public async listInvoices(
    pagination: PaginationQuery,
    filters: ListInvoicesFilters = {},
  ): Promise<ListInvoicesResult> {
    if (
      filters.dateFrom !== undefined &&
      filters.dateTo !== undefined &&
      filters.dateFrom.getTime() > filters.dateTo.getTime()
    ) {
      throw createValidationError(
        [{ path: 'dateFrom', code: 'invalid_value', message: 'Invalid value' }],
        'dateFrom must be earlier than or equal to dateTo.',
      );
    }

    const { items, total } = await this.repository.listInvoices({
      offset: pagination.offset,
      limit: pagination.limit,
      paymentStatus: filters.paymentStatus,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
    });

    return Object.freeze({
      items: Object.freeze(items.map(toInvoiceSummaryDto)),
      pagination: createPaginationMeta({
        page: pagination.page,
        limit: pagination.limit,
        total,
      }),
    });
  }

  public async getInvoiceById(id: string): Promise<InvoiceDetailDto> {
    const invoice = await this.repository.findInvoiceById(id.trim());
    if (!invoice) {
      throw createNotFoundError('Invoice not found.');
    }
    return toInvoiceDetailDto(invoice);
  }

  public async createInvoice(input: CreateInvoiceInput): Promise<CreateInvoiceResult> {
    const orderId = input.orderId.trim();
    const existing = await this.repository.findInvoiceByOrderId(orderId);
    if (existing) {
      return Object.freeze({
        invoice: toInvoiceDetailDto(existing),
        created: false,
      });
    }

    const order = await this.repository.findOrderById(orderId);
    if (!order) {
      throw createNotFoundError('Order not found.');
    }

    if (order.status === 'CANCELLED') {
      throw createConflictError('Cannot issue an invoice for a cancelled order.');
    }

    if (order.status !== 'DRAFT') {
      throw createConflictError('Invoices can only be issued for orders in DRAFT status.');
    }

    if (!Number.isSafeInteger(order.totalAmount) || order.totalAmount <= 0) {
      throw createValidationError(
        [{ path: 'orderId', code: 'invalid_value', message: 'Invalid value' }],
        'Order total amount must be greater than zero to issue an invoice.',
      );
    }

    const minDpPercentage = input.minDpPercentage ?? this.config.defaultMinDpPercentage;
    const minDpAmount = calculateMinDpAmount(order.totalAmount, minDpPercentage);
    const dueDate =
      input.dueDate !== undefined && input.dueDate !== null ? new Date(input.dueDate) : null;

    const result = await this.repository.createInvoiceForOrder({
      orderId: order.id,
      invoiceNumber: generateInvoiceNumber(this.now()),
      totalAmount: order.totalAmount,
      minDpPercentage,
      minDpAmount,
      dueDate,
    });

    return Object.freeze({
      invoice: toInvoiceDetailDto(result.invoice),
      created: result.created,
    });
  }

  public async recordPayment(input: CreatePaymentInput): Promise<RecordPaymentResultDto> {
    const invoice = await this.repository.findInvoiceById(input.invoiceId.trim());
    if (!invoice) {
      throw createNotFoundError('Invoice not found.');
    }

    if (invoice.paymentStatus === 'PAID') {
      throw createConflictError('Invoice is already fully paid and locked.');
    }

    if (invoice.order.status === 'CANCELLED') {
      throw createConflictError('Cannot record payment for a cancelled order.');
    }

    const remainingBalance = invoice.totalAmount - invoice.paidAmount;
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
      throw createValidationError(
        [{ path: 'amount', code: 'invalid_value', message: 'Invalid value' }],
        'Payment amount must be greater than zero.',
      );
    }

    if (input.amount > remainingBalance) {
      throw createValidationError(
        [{ path: 'amount', code: 'invalid_value', message: 'Invalid value' }],
        `Payment amount (${formatRupiah(input.amount)}) exceeds remaining balance (${formatRupiah(remainingBalance)}).`,
      );
    }

    const nextPaidAmount = invoice.paidAmount + input.amount;
    let dpOverrideApplied = false;
    let warning: string | undefined;

    if (input.paymentType === 'DOWN_PAYMENT' && nextPaidAmount < invoice.minDpAmount) {
      const trimmedReason = input.overrideReason?.trim() ?? '';
      if (
        this.config.allowAdminDpOverride &&
        input.allowBelowMinDp === true &&
        trimmedReason.length >= 3
      ) {
        dpOverrideApplied = true;
        warning = `DP tercatat di bawah batas minimum (${Math.round(invoice.minDpPercentage * 100)}% / ${formatRupiah(invoice.minDpAmount)}) dengan override ADMIN.`;
      } else {
        throw createValidationError(
          [{ path: 'amount', code: 'invalid_value', message: 'Invalid value' }],
          `Down payment amount is below the minimum DP requirement of ${Math.round(invoice.minDpPercentage * 100)}% (${formatRupiah(invoice.minDpAmount)}).`,
        );
      }
    }

    const nextPaymentStatus: PaymentStatus =
      nextPaidAmount >= invoice.totalAmount ? 'PAID' : 'PARTIALLY_PAID';

    const shouldConfirmOrder =
      invoice.order.status === 'DRAFT' &&
      (nextPaidAmount >= invoice.minDpAmount ||
        dpOverrideApplied ||
        nextPaidAmount >= invoice.totalAmount);

    const baseNotes = input.notes !== undefined && input.notes !== null ? input.notes.trim() : '';
    const finalNotes = dpOverrideApplied
      ? [baseNotes, `[ADMIN OVERRIDE DP: ${input.overrideReason!.trim()}]`]
          .filter((part) => part.length > 0)
          .join(' ')
      : baseNotes.length > 0
        ? baseNotes
        : null;

    const paidAt = input.paidAt !== undefined ? new Date(input.paidAt) : this.now();
    const nextDpPaidAt = invoice.dpPaidAt ?? (input.paymentType === 'DOWN_PAYMENT' ? paidAt : null);
    const nextPaidOffAt = invoice.paidOffAt ?? (nextPaymentStatus === 'PAID' ? paidAt : null);

    const txResult = await this.repository.recordPaymentTransaction({
      invoiceId: invoice.id,
      paymentType: input.paymentType,
      amount: input.amount,
      method: input.method.trim(),
      paidAt,
      notes: finalNotes,
      receiptUrl: input.receiptUrl ?? null,
      nextPaidAmount,
      nextPaymentStatus,
      nextDpPaidAt,
      nextPaidOffAt,
      shouldConfirmOrder,
    });

    const updatedRemaining = Math.max(
      0,
      txResult.invoice.totalAmount - txResult.invoice.paidAmount,
    );

    return Object.freeze({
      paymentId: txResult.payment.id,
      invoiceId: txResult.invoice.id,
      orderId: txResult.invoice.orderId,
      orderStatus: txResult.orderStatus,
      paymentType: txResult.payment.paymentType,
      amountPaid: txResult.payment.amount,
      totalPaid: txResult.invoice.paidAmount,
      remainingBalance: updatedRemaining,
      invoiceStatus: txResult.invoice.paymentStatus,
      dpPaidAt: txResult.invoice.dpPaidAt ? txResult.invoice.dpPaidAt.toISOString() : null,
      paidOffAt: txResult.invoice.paidOffAt ? txResult.invoice.paidOffAt.toISOString() : null,
      ...(dpOverrideApplied ? { dpOverrideApplied: true, warning } : {}),
    });
  }

  public async generateInvoicePdf(id: string): Promise<InvoicePdfResult> {
    const invoice = await this.getInvoiceById(id);
    const buffer = await renderInvoicePdfBuffer(invoice, this.config);
    return Object.freeze({
      buffer,
      filename: sanitizeInvoiceFilename(invoice.invoiceNumber),
      invoiceNumber: invoice.invoiceNumber,
    });
  }
}
