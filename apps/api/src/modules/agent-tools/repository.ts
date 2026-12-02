import { getDb, type Prisma } from '@smart-catering/db';
import type {
  AgentToolsRepository,
  InvoiceToolRecord,
  OrderToolRecord,
  QueryInvoicesFilter,
  QueryOrdersFilter,
  QueryScheduleFilter,
} from './types.js';

function buildEventDateFilter(startDate?: Date, endDate?: Date): Prisma.DateTimeFilter | undefined {
  if (startDate === undefined && endDate === undefined) {
    return undefined;
  }
  return {
    ...(startDate !== undefined ? { gte: startDate } : {}),
    ...(endDate !== undefined ? { lte: endDate } : {}),
  };
}

export class PrismaAgentToolsRepository implements AgentToolsRepository {
  public async findOrders(filter: QueryOrdersFilter): Promise<readonly OrderToolRecord[]> {
    const db = getDb();
    const where: Prisma.OrderWhereInput = {};

    if (filter.q !== undefined && filter.q.trim().length > 0) {
      const term = filter.q.trim();
      where.OR = [
        { orderNumber: { contains: term, mode: 'insensitive' } },
        { customerName: { contains: term, mode: 'insensitive' } },
      ];
    }

    const eventDateFilter = buildEventDateFilter(filter.startDate, filter.endDate);
    if (eventDateFilter !== undefined) {
      where.eventDate = eventDateFilter;
    }

    if (filter.status !== undefined) {
      where.status = filter.status;
    }

    const rows = await db.order.findMany({
      where,
      select: {
        id: true,
        orderNumber: true,
        customerName: true,
        eventDate: true,
        eventTime: true,
        deliveryAddress: true,
        notes: true,
        status: true,
        totalAmount: true,
        isSynthetic: true,
        items: {
          select: {
            menuName: true,
            unitPrice: true,
            portion: true,
            subtotal: true,
            notes: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ eventDate: 'desc' }, { createdAt: 'desc' }],
      take: filter.limit,
    });

    return rows;
  }

  public async findSchedule(filter: QueryScheduleFilter): Promise<readonly OrderToolRecord[]> {
    const db = getDb();
    const where: Prisma.OrderWhereInput = {};

    const eventDateFilter = buildEventDateFilter(filter.startDate, filter.endDate);
    if (eventDateFilter !== undefined) {
      where.eventDate = eventDateFilter;
    }

    if (filter.status !== undefined) {
      where.status = filter.status;
    } else {
      where.status = { not: 'CANCELLED' };
    }

    const rows = await db.order.findMany({
      where,
      select: {
        id: true,
        orderNumber: true,
        customerName: true,
        eventDate: true,
        eventTime: true,
        deliveryAddress: true,
        notes: true,
        status: true,
        totalAmount: true,
        isSynthetic: true,
        items: {
          select: {
            menuName: true,
            unitPrice: true,
            portion: true,
            subtotal: true,
            notes: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ eventDate: 'asc' }, { eventTime: 'asc' }],
      take: filter.limit,
    });

    return rows;
  }

  public async findInvoices(filter: QueryInvoicesFilter): Promise<readonly InvoiceToolRecord[]> {
    const db = getDb();
    const where: Prisma.InvoiceWhereInput = {};

    if (filter.q !== undefined && filter.q.trim().length > 0) {
      const term = filter.q.trim();
      where.OR = [
        { invoiceNumber: { contains: term, mode: 'insensitive' } },
        { order: { orderNumber: { contains: term, mode: 'insensitive' } } },
        { order: { customerName: { contains: term, mode: 'insensitive' } } },
      ];
    }

    if (filter.paymentStatus !== undefined) {
      where.paymentStatus = filter.paymentStatus;
    }

    const rows = await db.invoice.findMany({
      where,
      select: {
        id: true,
        invoiceNumber: true,
        orderId: true,
        totalAmount: true,
        minDpPercentage: true,
        minDpAmount: true,
        paidAmount: true,
        paymentStatus: true,
        issuedAt: true,
        dueDate: true,
        order: {
          select: {
            orderNumber: true,
            customerName: true,
            eventDate: true,
            status: true,
            isSynthetic: true,
          },
        },
        payments: {
          select: {
            id: true,
            paymentType: true,
            amount: true,
            method: true,
            paidAt: true,
            notes: true,
          },
          orderBy: { paidAt: 'asc' },
        },
      },
      orderBy: { issuedAt: 'desc' },
      take: filter.limit,
    });

    return rows.map((row) =>
      Object.freeze({
        ...row,
        minDpPercentage: Number(row.minDpPercentage),
      }),
    );
  }
}
