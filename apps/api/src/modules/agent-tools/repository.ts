import { getDb, type Prisma } from '@smart-catering/db';
import type {
  AgentToolsRepository,
  InvoiceToolRecord,
  MenuRecipeToolRecord,
  OrderToolRecord,
  QueryIngredientsFilter,
  QueryInvoicesFilter,
  QueryOrdersFilter,
  QueryScheduleFilter,
} from './types.js';

const GENERIC_MENU_QUERY_TOKENS = new Set([
  'paket',
  'menu',
  'nasi',
  'box',
  'boks',
  'kotak',
  'porsi',
  'rp',
]);

function extractMenuQueryTokens(rawQuery: string): readonly string[] {
  const cleaned = rawQuery
    .toLowerCase()
    .replace(/[^0-9a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2);
  const specific = cleaned.filter((token) => !GENERIC_MENU_QUERY_TOKENS.has(token));
  return specific.length > 0 ? specific : cleaned;
}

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

  public async findMenusWithRecipesByQuery(
    filter: QueryIngredientsFilter,
  ): Promise<readonly MenuRecipeToolRecord[]> {
    const db = getDb();
    const term = filter.menuQuery.trim();
    const menuSelect = {
      id: true,
      name: true,
      category: true,
      recipeConfirmedByPic: true,
      isSynthetic: true,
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
        orderBy: { ingredient: { name: 'asc' as const } },
      },
    };

    let rows = await db.menu.findMany({
      where: {
        isActive: true,
        name: { contains: term, mode: 'insensitive' },
      },
      select: menuSelect,
      orderBy: [{ name: 'asc' }],
      take: filter.limit,
    });

    if (rows.length === 0) {
      const tokens = extractMenuQueryTokens(term);
      if (tokens.length > 0) {
        rows = await db.menu.findMany({
          where: {
            isActive: true,
            AND: tokens.map((token) => ({
              name: { contains: token, mode: 'insensitive' as const },
            })),
          },
          select: menuSelect,
          orderBy: [{ name: 'asc' }],
          take: filter.limit,
        });
      }
    }

    return rows.map((row) =>
      Object.freeze({
        id: row.id,
        name: row.name,
        category: row.category,
        recipeConfirmedByPic: row.recipeConfirmedByPic,
        isSynthetic: row.isSynthetic,
        recipeItems: Object.freeze(
          row.recipeItems.map((item) =>
            Object.freeze({
              quantityPerPortion: Number(item.quantityPerPortion),
              ingredient: Object.freeze({
                id: item.ingredient.id,
                name: item.ingredient.name,
                baseUnit: item.ingredient.baseUnit,
                shoppingUnit: item.ingredient.shoppingUnit,
                conversionFactor: item.ingredient.conversionFactor,
              }),
            }),
          ),
        ),
      }),
    );
  }
}
