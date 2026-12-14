import { getDb, type Prisma } from '@smart-catering/db';
import { createConflictError, createNotFoundError, getPrismaErrorCode } from '../../lib/errors.js';
import type {
  CreateInvoiceRecordInput,
  FinanceRepository,
  InvoiceOrderRecord,
  InvoiceRecord,
  ListInvoicesRepoQuery,
  OrderStatus,
  PaymentRecord,
  PaymentStatus,
  PaymentType,
  RecordPaymentTransactionInput,
  RecordPaymentTransactionOutput,
} from './types.js';

const INVOICE_INCLUDE = {
  order: {
    include: {
      items: {
        orderBy: { createdAt: 'asc' as const },
      },
    },
  },
  payments: {
    orderBy: { paidAt: 'asc' as const },
  },
} as const;

type PrismaInvoiceWithRelations = Prisma.InvoiceGetPayload<{
  include: typeof INVOICE_INCLUDE;
}>;

type PrismaOrderWithItems = Prisma.OrderGetPayload<{
  include: { items: true };
}>;

function mapPayment(payment: {
  id: string;
  invoiceId: string;
  paymentType: string;
  amount: number;
  method: string;
  paidAt: Date;
  notes: string | null;
  receiptUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}): PaymentRecord {
  return Object.freeze({
    id: payment.id,
    invoiceId: payment.invoiceId,
    paymentType: payment.paymentType as PaymentType,
    amount: payment.amount,
    method: payment.method,
    paidAt: payment.paidAt,
    notes: payment.notes,
    receiptUrl: payment.receiptUrl,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  });
}

function mapOrder(order: PrismaOrderWithItems): InvoiceOrderRecord {
  return Object.freeze({
    id: order.id,
    orderNumber: order.orderNumber,
    customerId: order.customerId,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    eventDate: order.eventDate,
    eventTime: order.eventTime,
    deliveryAddress: order.deliveryAddress,
    notes: order.notes,
    status: order.status as OrderStatus,
    totalAmount: order.totalAmount,
    items: Object.freeze(
      order.items.map((item) =>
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
  });
}

function mapInvoice(invoice: PrismaInvoiceWithRelations): InvoiceRecord {
  return Object.freeze({
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    orderId: invoice.orderId,
    totalAmount: invoice.totalAmount,
    minDpPercentage: Number(invoice.minDpPercentage),
    minDpAmount: invoice.minDpAmount,
    paidAmount: invoice.paidAmount,
    paymentStatus: invoice.paymentStatus as PaymentStatus,
    issuedAt: invoice.issuedAt,
    dueDate: invoice.dueDate,
    dpPaidAt: invoice.dpPaidAt,
    paidOffAt: invoice.paidOffAt,
    createdAt: invoice.createdAt,
    updatedAt: invoice.updatedAt,
    order: mapOrder(invoice.order),
    payments: Object.freeze(invoice.payments.map(mapPayment)),
  });
}

export class PrismaFinanceRepository implements FinanceRepository {
  public async listInvoices(
    query: ListInvoicesRepoQuery,
  ): Promise<Readonly<{ items: readonly InvoiceRecord[]; total: number }>> {
    const db = getDb();
    const where: Prisma.InvoiceWhereInput = {};

    if (query.paymentStatus !== undefined) {
      where.paymentStatus = query.paymentStatus;
    }

    if (query.dateFrom !== undefined || query.dateTo !== undefined) {
      where.issuedAt = {
        ...(query.dateFrom !== undefined ? { gte: query.dateFrom } : {}),
        ...(query.dateTo !== undefined ? { lte: query.dateTo } : {}),
      };
    }

    const [rows, total] = await Promise.all([
      db.invoice.findMany({
        where,
        include: INVOICE_INCLUDE,
        skip: query.offset,
        take: query.limit,
        orderBy: { issuedAt: 'desc' },
      }),
      db.invoice.count({ where }),
    ]);

    return Object.freeze({
      items: Object.freeze(rows.map(mapInvoice)),
      total,
    });
  }

  public async findInvoiceById(id: string): Promise<InvoiceRecord | null> {
    const db = getDb();
    const row = await db.invoice.findUnique({
      where: { id },
      include: INVOICE_INCLUDE,
    });
    return row ? mapInvoice(row) : null;
  }

  public async findInvoiceByOrderId(orderId: string): Promise<InvoiceRecord | null> {
    const db = getDb();
    const row = await db.invoice.findUnique({
      where: { orderId },
      include: INVOICE_INCLUDE,
    });
    return row ? mapInvoice(row) : null;
  }

  public async findOrderById(orderId: string): Promise<InvoiceOrderRecord | null> {
    const db = getDb();
    const row = await db.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    return row ? mapOrder(row) : null;
  }

  public async createInvoiceForOrder(
    input: CreateInvoiceRecordInput,
  ): Promise<Readonly<{ invoice: InvoiceRecord; created: boolean }>> {
    const db = getDb();
    try {
      const created = await db.invoice.create({
        data: {
          invoiceNumber: input.invoiceNumber,
          orderId: input.orderId,
          totalAmount: input.totalAmount,
          minDpPercentage: input.minDpPercentage,
          minDpAmount: input.minDpAmount,
          paidAmount: 0,
          paymentStatus: 'UNPAID',
          dueDate: input.dueDate,
        },
        include: INVOICE_INCLUDE,
      });

      return Object.freeze({
        invoice: mapInvoice(created),
        created: true,
      });
    } catch (error) {
      if (getPrismaErrorCode(error) === 'P2002') {
        const existing = await this.findInvoiceByOrderId(input.orderId);
        if (existing) {
          return Object.freeze({
            invoice: existing,
            created: false,
          });
        }
        throw createConflictError('An invoice with this number or order already exists.');
      }
      throw error;
    }
  }

  public async recordPaymentTransaction(
    input: RecordPaymentTransactionInput,
  ): Promise<RecordPaymentTransactionOutput> {
    const db = getDb();

    return db.$transaction(async (tx) => {
      const current = await tx.invoice.findUnique({
        where: { id: input.invoiceId },
        include: { order: true },
      });

      if (!current) {
        throw createNotFoundError('Invoice not found.');
      }

      if (current.paymentStatus === 'PAID') {
        throw createConflictError('Invoice is already fully paid and locked.');
      }

      const payment = await tx.payment.create({
        data: {
          invoiceId: input.invoiceId,
          paymentType: input.paymentType,
          amount: input.amount,
          method: input.method,
          paidAt: input.paidAt,
          notes: input.notes,
          receiptUrl: input.receiptUrl,
        },
      });

      let orderStatus = current.order.status as OrderStatus;
      if (input.shouldConfirmOrder && current.order.status === 'DRAFT') {
        const updatedOrder = await tx.order.update({
          where: { id: current.orderId },
          data: { status: 'CONFIRMED' },
        });
        orderStatus = updatedOrder.status as OrderStatus;
      }

      const nextDpPaidAt = current.dpPaidAt ?? input.nextDpPaidAt;
      const nextPaidOffAt = current.paidOffAt ?? input.nextPaidOffAt;

      const updatedInvoice = await tx.invoice.update({
        where: { id: input.invoiceId },
        data: {
          paidAmount: input.nextPaidAmount,
          paymentStatus: input.nextPaymentStatus,
          dpPaidAt: nextDpPaidAt,
          paidOffAt: nextPaidOffAt,
        },
        include: INVOICE_INCLUDE,
      });

      return Object.freeze({
        payment: mapPayment(payment),
        invoice: mapInvoice(updatedInvoice),
        orderStatus,
      });
    });
  }
}
