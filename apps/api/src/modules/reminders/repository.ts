import { getDb, Prisma } from '@smart-catering/db';
import type { NotificationChannelValue, NotificationTypeValue } from '@smart-catering/types';
import type {
  CreateNotificationLogInput,
  ListRemindersFilter,
  ReminderLogRecord,
  ReminderOrderWithRecipesRecord,
  ReminderPage,
  ReminderPageQuery,
  ReminderStaffUserRecord,
  RemindersRepository,
  ReminderUnpaidInvoiceRecord,
  ReminderUpcomingOrderRecord,
  RetryableFailedLogsFilter,
  UpdateNotificationDeliveryInput,
  WeeklyFinanceMetricsRecord,
} from './types.js';

const ACTIVE_SCHEDULED_ORDER_STATUSES = ['CONFIRMED', 'IN_PREPARATION', 'READY'] as const;

function isUniqueConstraintError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    return true;
  }
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

export class PrismaRemindersRepository implements RemindersRepository {
  public async listNotificationLogs(
    filter: ListRemindersFilter,
    page: ReminderPageQuery,
  ): Promise<ReminderPage<ReminderLogRecord>> {
    const db = getDb();
    const where: Prisma.NotificationLogWhereInput = {};

    if (filter.types !== undefined && filter.types.length > 0) {
      where.type = { in: [...filter.types] };
    }
    if (filter.channel !== undefined) {
      where.channel = filter.channel;
    }
    if (filter.status !== undefined) {
      where.status = filter.status;
    }
    if (filter.recipient !== undefined) {
      where.recipient = filter.recipient;
    }
    if (filter.unreadOnly === true) {
      where.readAt = null;
    }

    const [items, total] = await Promise.all([
      db.notificationLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: page.offset,
        take: page.limit,
      }),
      db.notificationLog.count({ where }),
    ]);

    return Object.freeze({ items, total });
  }

  public async findNotificationLogById(id: string): Promise<ReminderLogRecord | null> {
    const db = getDb();
    return db.notificationLog.findUnique({ where: { id } });
  }

  public async findNotificationLogByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<ReminderLogRecord | null> {
    const db = getDb();
    return db.notificationLog.findUnique({ where: { idempotencyKey } });
  }

  public async createNotificationLog(
    input: CreateNotificationLogInput,
  ): Promise<ReminderLogRecord | null> {
    const db = getDb();
    try {
      return await db.notificationLog.create({
        data: {
          idempotencyKey: input.idempotencyKey,
          type: input.type,
          channel: input.channel,
          recipient: input.recipient,
          title: input.title,
          message: input.message,
          status: input.status,
          retryCount: input.retryCount,
          lastError: input.lastError,
          sentAt: input.sentAt,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return null;
      }
      throw error;
    }
  }

  public async updateNotificationLogDelivery(
    id: string,
    update: UpdateNotificationDeliveryInput,
  ): Promise<ReminderLogRecord> {
    const db = getDb();
    return db.notificationLog.update({
      where: { id },
      data: {
        status: update.status,
        retryCount: update.retryCount,
        lastError: update.lastError,
        sentAt: update.sentAt,
      },
    });
  }

  public async markNotificationLogAsRead(id: string, readAt: Date): Promise<ReminderLogRecord> {
    const db = getDb();
    return db.notificationLog.update({
      where: { id },
      data: { readAt },
    });
  }

  public async findRetryableFailedLogs(
    filter: RetryableFailedLogsFilter,
  ): Promise<readonly ReminderLogRecord[]> {
    const db = getDb();
    const where: Prisma.NotificationLogWhereInput = {
      status: 'FAILED',
      retryCount: { lt: filter.maxRetries },
    };

    if (filter.types !== undefined && filter.types.length > 0) {
      where.type = { in: [...filter.types] };
    }
    if (filter.channels !== undefined && filter.channels.length > 0) {
      where.channel = { in: [...filter.channels] };
    }

    return db.notificationLog.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  public async findPendingOutboxLogs(
    filter: Readonly<{
      types: readonly NotificationTypeValue[];
      channels?: readonly NotificationChannelValue[] | undefined;
    }>,
  ): Promise<readonly ReminderLogRecord[]> {
    const db = getDb();
    const where: Prisma.NotificationLogWhereInput = {
      status: 'PENDING',
      type: { in: [...filter.types] },
    };
    if (filter.channels !== undefined && filter.channels.length > 0) {
      where.channel = { in: [...filter.channels] };
    }
    return db.notificationLog.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  public async claimPendingOutboxLog(
    log: ReminderLogRecord,
    staleBefore?: Date,
  ): Promise<ReminderLogRecord | null> {
    if (log.status !== 'PENDING') {
      return null;
    }
    // P0-7: Prevent concurrent process-due runs from double-sending the same outbox alert.
    // A freshly queued row has updatedAt === createdAt; once claimed, updatedAt > createdAt
    // and another run may only reclaim it after the staleBefore lease expires.
    const isFreshlyQueued = log.updatedAt.getTime() === log.createdAt.getTime();
    if (!isFreshlyQueued && staleBefore !== undefined && log.updatedAt >= staleBefore) {
      return null;
    }
    const db = getDb();
    const claimedAt = new Date(Math.max(Date.now(), log.updatedAt.getTime() + 1_000));
    const result = await db.notificationLog.updateMany({
      where: { id: log.id, status: 'PENDING', updatedAt: log.updatedAt },
      data: { updatedAt: claimedAt },
    });
    if (result.count !== 1) {
      return null;
    }
    return Object.freeze({ ...log, updatedAt: claimedAt });
  }

  public async claimNotificationLogForDelivery(
    log: ReminderLogRecord,
    staleBefore: Date,
  ): Promise<ReminderLogRecord | null> {
    if (log.status === 'SENT') {
      return null;
    }
    if (log.status === 'PENDING' && log.updatedAt >= staleBefore) {
      return null;
    }

    const db = getDb();
    const claimedAt = new Date();
    const result = await db.notificationLog.updateMany({
      where: { id: log.id, status: log.status, updatedAt: log.updatedAt },
      data: { status: 'PENDING', updatedAt: claimedAt },
    });
    if (result.count !== 1) {
      return null;
    }
    return { ...log, status: 'PENDING', updatedAt: claimedAt };
  }

  public async findActiveStaffUsers(): Promise<readonly ReminderStaffUserRecord[]> {
    const db = getDb();
    return db.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        role: true,
        whatsappNumber: true,
        isActive: true,
      },
      orderBy: [{ role: 'asc' }, { id: 'asc' }],
    });
  }

  public async findUpcomingHMinus1Orders(
    windowStart: Date,
    windowEnd: Date,
  ): Promise<readonly ReminderUpcomingOrderRecord[]> {
    const db = getDb();
    return db.order.findMany({
      where: {
        eventDate: { gte: windowStart, lte: windowEnd },
        status: { in: [...ACTIVE_SCHEDULED_ORDER_STATUSES] },
      },
      select: {
        id: true,
        orderNumber: true,
        customerName: true,
        eventDate: true,
        eventTime: true,
        deliveryAddress: true,
        status: true,
        items: {
          select: {
            menuName: true,
            portion: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ eventDate: 'asc' }, { eventTime: 'asc' }, { id: 'asc' }],
    });
  }

  public async findDueUnpaidInvoices(
    windowStart: Date,
    windowEnd: Date,
  ): Promise<readonly ReminderUnpaidInvoiceRecord[]> {
    const db = getDb();
    const rows = await db.invoice.findMany({
      where: {
        paymentStatus: { in: ['UNPAID', 'PARTIALLY_PAID'] },
        order: {
          status: { not: 'CANCELLED' },
        },
        OR: [
          {
            order: {
              eventDate: { gte: windowStart, lte: windowEnd },
            },
          },
          {
            dueDate: { lte: windowEnd },
          },
        ],
      },
      select: {
        id: true,
        invoiceNumber: true,
        orderId: true,
        totalAmount: true,
        minDpAmount: true,
        paidAmount: true,
        paymentStatus: true,
        dueDate: true,
        order: {
          select: {
            orderNumber: true,
            customerName: true,
            eventDate: true,
            status: true,
          },
        },
      },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
    });

    return rows.map((row) =>
      Object.freeze({
        ...row,
        paymentStatus: row.paymentStatus as 'UNPAID' | 'PARTIALLY_PAID',
      }),
    );
  }

  public async findOrdersWithRecipesForShoppingList(
    windowStart: Date,
    windowEnd: Date,
  ): Promise<readonly ReminderOrderWithRecipesRecord[]> {
    const db = getDb();
    const rows = await db.order.findMany({
      where: {
        eventDate: { gte: windowStart, lte: windowEnd },
        status: { in: [...ACTIVE_SCHEDULED_ORDER_STATUSES] },
      },
      select: {
        id: true,
        orderNumber: true,
        eventDate: true,
        items: {
          select: {
            menuId: true,
            menuName: true,
            portion: true,
            menu: {
              select: {
                recipeItems: {
                  select: {
                    quantityPerPortion: true,
                    ingredient: {
                      select: {
                        id: true,
                        name: true,
                        baseUnit: true,
                        shoppingUnit: true,
                        conversionFactor: true,
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ eventDate: 'asc' }, { id: 'asc' }],
    });

    return rows.map((order) =>
      Object.freeze({
        id: order.id,
        orderNumber: order.orderNumber,
        eventDate: order.eventDate,
        items: order.items.flatMap((item) => {
          if (item.menuId === null || item.menu === null) return [];
          return [
            Object.freeze({
              menuId: item.menuId,
              menuName: item.menuName,
              portion: item.portion,
              menu: Object.freeze({
                recipeItems: item.menu.recipeItems.map((recipeItem) =>
                  Object.freeze({
                    quantityPerPortion: Number(recipeItem.quantityPerPortion),
                    ingredient: Object.freeze({ ...recipeItem.ingredient }),
                  }),
                ),
              }),
            }),
          ];
        }),
      }),
    );
  }

  public async getWeeklyFinanceMetrics(
    periodStart: Date,
    periodEnd: Date,
  ): Promise<WeeklyFinanceMetricsRecord> {
    const db = getDb();
    const [orderAggregate, paymentAggregate, unpaidInvoices] = await Promise.all([
      db.order.aggregate({
        where: {
          eventDate: { gte: periodStart, lte: periodEnd },
          status: { not: 'CANCELLED' },
        },
        _count: { _all: true },
        _sum: { totalAmount: true },
      }),
      db.payment.aggregate({
        where: {
          paidAt: { gte: periodStart, lte: periodEnd },
        },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      db.invoice.findMany({
        where: {
          paymentStatus: { in: ['UNPAID', 'PARTIALLY_PAID'] },
          order: { status: { not: 'CANCELLED' } },
        },
        select: {
          totalAmount: true,
          paidAmount: true,
        },
      }),
    ]);

    const totalOutstanding = unpaidInvoices.reduce(
      (sum, invoice) => sum + Math.max(0, invoice.totalAmount - invoice.paidAmount),
      0,
    );

    return Object.freeze({
      activeOrderCount: orderAggregate._count._all,
      totalOrderValue: orderAggregate._sum.totalAmount ?? 0,
      paymentCount: paymentAggregate._count._all,
      totalCollected: paymentAggregate._sum.amount ?? 0,
      unpaidInvoiceCount: unpaidInvoices.length,
      totalOutstanding,
    });
  }
}
