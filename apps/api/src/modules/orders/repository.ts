import { randomBytes } from 'node:crypto';
import { getDb, type Prisma } from '@smart-catering/db';
import { createConflictError, createNotFoundError, getPrismaErrorCode } from '../../lib/errors.js';
import type {
  CreateOrderRecordInput,
  ListOrdersRepoQuery,
  MenuWithRecipeRecord,
  OrderRecord,
  OrdersRepository,
  OrderStatus,
  UpdateOrderRecordInput,
} from './types.js';

export const MAX_DOCUMENT_NUMBER_ATTEMPTS = 3;

const ORDER_DETAIL_INCLUDE = {
  items: {
    orderBy: { createdAt: 'asc' as const },
  },
  invoice: true,
} as const;

export function formatYearMonthWib(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);

  const year = parts.find((part) => part.type === 'year')?.value ?? '1970';
  const month = parts.find((part) => part.type === 'month')?.value ?? '01';
  return `${year}${month}`;
}

export function generateDocumentNumber(prefix: 'ORD' | 'INV', date: Date): string {
  const suffix = randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-${formatYearMonthWib(date)}-${suffix}`;
}

export class PrismaOrdersRepository implements OrdersRepository {
  public async findMenusWithRecipesByIds(
    menuIds: readonly string[],
  ): Promise<readonly MenuWithRecipeRecord[]> {
    if (menuIds.length === 0) {
      return Object.freeze([]);
    }

    const db = getDb();
    const menus = await db.menu.findMany({
      where: {
        id: { in: Array.from(new Set(menuIds)) },
      },
      include: {
        recipeItems: {
          include: {
            ingredient: true,
          },
        },
      },
    });

    return menus;
  }

  public async customerExists(customerId: string): Promise<boolean> {
    const db = getDb();
    const customer = await db.customer.findUnique({
      where: { id: customerId },
      select: { id: true },
    });
    return customer !== null;
  }

  public async createOrderWithInvoice(input: CreateOrderRecordInput): Promise<OrderRecord> {
    const db = getDb();

    for (let attempt = 1; attempt <= MAX_DOCUMENT_NUMBER_ATTEMPTS; attempt += 1) {
      const orderNumber = generateDocumentNumber('ORD', input.invoice.issuedAt);
      const invoiceNumber = generateDocumentNumber('INV', input.invoice.issuedAt);

      try {
        const created = await db.$transaction(async (tx) =>
          tx.order.create({
            data: {
              orderNumber,
              customerId: input.customerId,
              customerName: input.customerName,
              customerPhone: input.customerPhone,
              eventDate: input.eventDate,
              eventTime: input.eventTime,
              deliveryAddress: input.deliveryAddress,
              notes: input.notes,
              status: 'DRAFT',
              totalAmount: input.totalAmount,
              items: {
                create: input.items.map((item) => ({
                  menuId: item.menuId,
                  menuName: item.menuName,
                  unitPrice: item.unitPrice,
                  portion: item.portion,
                  subtotal: item.subtotal,
                  notes: item.notes,
                })),
              },
              invoice: {
                create: {
                  invoiceNumber,
                  totalAmount: input.invoice.totalAmount,
                  minDpPercentage: input.invoice.minDpPercentage,
                  minDpAmount: input.invoice.minDpAmount,
                  paidAmount: 0,
                  paymentStatus: 'UNPAID',
                  issuedAt: input.invoice.issuedAt,
                  dueDate: input.invoice.dueDate,
                },
              },
            },
            include: ORDER_DETAIL_INCLUDE,
          }),
        );

        return created;
      } catch (error) {
        if (getPrismaErrorCode(error) === 'P2002') {
          if (attempt < MAX_DOCUMENT_NUMBER_ATTEMPTS) {
            continue;
          }
          throw createConflictError(
            'Unable to allocate a unique order or invoice number after retries. Please retry.',
          );
        }
        throw error;
      }
    }

    throw createConflictError('Unable to allocate a unique order or invoice number.');
  }

  public async findOrderById(id: string): Promise<OrderRecord | null> {
    const db = getDb();
    return db.order.findUnique({
      where: { id },
      include: ORDER_DETAIL_INCLUDE,
    });
  }

  public async listOrders(
    query: ListOrdersRepoQuery,
  ): Promise<Readonly<{ items: readonly OrderRecord[]; total: number }>> {
    const db = getDb();
    const where: Prisma.OrderWhereInput = {};

    if (query.status !== undefined) {
      where.status = query.status;
    } else if (query.excludeStatuses !== undefined && query.excludeStatuses.length > 0) {
      where.status = { notIn: [...query.excludeStatuses] };
    }

    if (query.dateFrom !== undefined || query.dateTo !== undefined) {
      const eventDateFilter: Prisma.DateTimeFilter = {};
      if (query.dateFrom !== undefined) {
        eventDateFilter.gte = query.dateFrom;
      }
      if (query.dateTo !== undefined) {
        eventDateFilter.lte = query.dateTo;
      }
      where.eventDate = eventDateFilter;
    }

    if (query.search !== undefined && query.search.trim().length > 0) {
      const term = query.search.trim();
      where.OR = [
        { orderNumber: { contains: term, mode: 'insensitive' } },
        { customerName: { contains: term, mode: 'insensitive' } },
        { customerPhone: { contains: term, mode: 'insensitive' } },
        { deliveryAddress: { contains: term, mode: 'insensitive' } },
      ];
    }

    let orderBy: Prisma.OrderOrderByWithRelationInput | Prisma.OrderOrderByWithRelationInput[];
    if (query.sortBy === 'eventDate') {
      orderBy = [
        { eventDate: query.sortOrder },
        { eventTime: query.sortOrder },
        { createdAt: 'asc' },
      ];
    } else if (query.sortBy === 'updatedAt') {
      orderBy = { updatedAt: query.sortOrder };
    } else if (query.sortBy === 'orderNumber') {
      orderBy = { orderNumber: query.sortOrder };
    } else {
      orderBy = { createdAt: query.sortOrder };
    }

    const [items, total] = await Promise.all([
      db.order.findMany({
        where,
        skip: query.offset,
        take: query.limit,
        orderBy,
        include: ORDER_DETAIL_INCLUDE,
      }),
      db.order.count({ where }),
    ]);

    return Object.freeze({ items, total });
  }

  public async updateDraftOrder(id: string, input: UpdateOrderRecordInput): Promise<OrderRecord> {
    const db = getDb();

    try {
      return await db.$transaction(async (tx) => {
        const current = await tx.order.findUnique({
          where: { id },
          include: { invoice: { select: { paidAmount: true } } },
        });
        if (!current) {
          throw createNotFoundError('Order was not found.');
        }
        if (current.status !== 'DRAFT') {
          throw createConflictError(
            `Only DRAFT orders can be edited. Current order status is ${current.status}.`,
          );
        }
        if ((current.invoice?.paidAmount ?? 0) > 0) {
          throw createConflictError('Orders with recorded payments cannot be edited.');
        }

        const orderUpdateData: Prisma.OrderUncheckedUpdateManyInput = {};

        if (input.customerId !== undefined) {
          orderUpdateData.customerId = input.customerId;
        }
        if (input.customerName !== undefined) {
          orderUpdateData.customerName = input.customerName;
        }
        if (input.customerPhone !== undefined) {
          orderUpdateData.customerPhone = input.customerPhone;
        }
        if (input.eventDate !== undefined) {
          orderUpdateData.eventDate = input.eventDate;
        }
        if (input.eventTime !== undefined) {
          orderUpdateData.eventTime = input.eventTime;
        }
        if (input.deliveryAddress !== undefined) {
          orderUpdateData.deliveryAddress = input.deliveryAddress;
        }
        if (input.notes !== undefined) {
          orderUpdateData.notes = input.notes;
        }
        if (input.totalAmount !== undefined) {
          orderUpdateData.totalAmount = input.totalAmount;
        }

        const updatedResult = await tx.order.updateMany({
          where: {
            id,
            status: 'DRAFT',
            OR: [{ invoice: { is: null } }, { invoice: { is: { paidAmount: 0 } } }],
          },
          data:
            Object.keys(orderUpdateData).length > 0 ? orderUpdateData : { updatedAt: new Date() },
        });

        if (updatedResult.count === 0) {
          throw createConflictError(
            'Order state changed concurrently and can no longer be edited.',
          );
        }

        if (input.items !== undefined) {
          await tx.orderItem.deleteMany({
            where: { orderId: id },
          });
          await tx.orderItem.createMany({
            data: input.items.map((item) => ({
              orderId: id,
              menuId: item.menuId,
              menuName: item.menuName,
              unitPrice: item.unitPrice,
              portion: item.portion,
              subtotal: item.subtotal,
              notes: item.notes,
            })),
          });
        }

        if (input.invoiceSync !== undefined) {
          const invoiceUpdateData: Prisma.InvoiceUpdateManyMutationInput = {};
          if (input.invoiceSync.totalAmount !== undefined) {
            invoiceUpdateData.totalAmount = input.invoiceSync.totalAmount;
          }
          if (input.invoiceSync.minDpPercentage !== undefined) {
            invoiceUpdateData.minDpPercentage = input.invoiceSync.minDpPercentage;
          }
          if (input.invoiceSync.minDpAmount !== undefined) {
            invoiceUpdateData.minDpAmount = input.invoiceSync.minDpAmount;
          }
          if (input.invoiceSync.dueDate !== undefined) {
            invoiceUpdateData.dueDate = input.invoiceSync.dueDate;
          }

          if (Object.keys(invoiceUpdateData).length > 0) {
            await tx.invoice.updateMany({
              where: { orderId: id, paidAmount: 0 },
              data: invoiceUpdateData,
            });
          }
        }

        return tx.order.findUniqueOrThrow({
          where: { id },
          include: ORDER_DETAIL_INCLUDE,
        });
      });
    } catch (error) {
      if (getPrismaErrorCode(error) === 'P2025') {
        throw createNotFoundError('Order was not found.');
      }
      throw error;
    }
  }

  public async updateOrderStatus(
    id: string,
    expectedStatus: OrderStatus,
    nextStatus: OrderStatus,
    notes?: string | null | undefined,
  ): Promise<OrderRecord> {
    const db = getDb();
    try {
      return await db.$transaction(async (tx) => {
        const result = await tx.order.updateMany({
          where: { id, status: expectedStatus },
          data: notes !== undefined ? { status: nextStatus, notes } : { status: nextStatus },
        });

        if (result.count === 0) {
          const current = await tx.order.findUnique({
            where: { id },
            select: { id: true, status: true },
          });
          if (!current) {
            throw createNotFoundError('Order was not found.');
          }
          throw createConflictError(
            `Order status changed concurrently (current status is ${current.status}). Please retry.`,
          );
        }

        return tx.order.findUniqueOrThrow({
          where: { id },
          include: ORDER_DETAIL_INCLUDE,
        });
      });
    } catch (error) {
      if (getPrismaErrorCode(error) === 'P2025') {
        throw createNotFoundError('Order was not found.');
      }
      throw error;
    }
  }
}
