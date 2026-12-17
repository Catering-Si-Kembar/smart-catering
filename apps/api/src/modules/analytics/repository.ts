import { getDb, type Prisma } from '@smart-catering/db';
import type {
  AnalyticsFeedbackRecord,
  AnalyticsFilter,
  AnalyticsMenuRecipeRecord,
  AnalyticsOrderRecord,
  AnalyticsRepository,
  AnalyticsUploadInsertCounts,
  AnalyticsUploadMenuRecord,
  AnalyticsUploadOrderInput,
  AnalyticsUploadRepository,
} from './types.js';

/** Large uploads insert a few thousand rows; the default 5 s interactive timeout is too short. */
const UPLOAD_TRANSACTION_TIMEOUT_MS = 60_000;

export class PrismaAnalyticsRepository implements AnalyticsRepository, AnalyticsUploadRepository {
  public async findOrdersForPeriod(
    filter: AnalyticsFilter,
  ): Promise<readonly AnalyticsOrderRecord[]> {
    const db = getDb();
    const where: Prisma.OrderWhereInput = {};
    if (filter.dateFrom || filter.dateTo) {
      where.eventDate = {
        ...(filter.dateFrom ? { gte: filter.dateFrom } : {}),
        ...(filter.dateTo ? { lte: filter.dateTo } : {}),
      };
    }

    return db.order.findMany({
      where,
      orderBy: [{ eventDate: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        status: true,
        eventDate: true,
        totalAmount: true,
        isSynthetic: true,
        items: {
          select: { menuId: true, menuName: true, portion: true, subtotal: true },
        },
        invoice: {
          select: {
            totalAmount: true,
            paidAmount: true,
            paymentStatus: true,
            dueDate: true,
            payments: {
              select: { paymentType: true, amount: true, paidAt: true },
            },
          },
        },
      },
    });
  }

  public async findFeedbacks(): Promise<readonly AnalyticsFeedbackRecord[]> {
    const db = getDb();
    return db.feedback.findMany({
      where: { sentiment: { not: null } },
      select: { sentiment: true, isSynthetic: true },
    });
  }

  public async findMenuRecipes(): Promise<readonly AnalyticsMenuRecipeRecord[]> {
    const db = getDb();
    const menus = await db.menu.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        isActive: true,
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
    });
    return menus.map((menu) => ({
      id: menu.id,
      name: menu.name,
      isActive: menu.isActive,
      recipeItems: menu.recipeItems.map((item) => ({
        ingredientId: item.ingredient.id,
        ingredientName: item.ingredient.name,
        quantityPerPortion: Number(item.quantityPerPortion),
        baseUnit: item.ingredient.baseUnit,
        shoppingUnit: item.ingredient.shoppingUnit,
        conversionFactor: item.ingredient.conversionFactor,
      })),
    }));
  }

  public async findMenusForUpload(): Promise<readonly AnalyticsUploadMenuRecord[]> {
    const db = getDb();
    return db.menu.findMany({ select: { id: true, name: true, price: true } });
  }

  public async findExistingDocumentNumbers(
    orderNumbers: readonly string[],
    invoiceNumbers: readonly string[],
  ): Promise<{
    readonly orderNumbers: readonly string[];
    readonly invoiceNumbers: readonly string[];
  }> {
    const db = getDb();
    const [orders, invoices] = await Promise.all([
      db.order.findMany({
        where: { orderNumber: { in: [...orderNumbers], mode: 'insensitive' } },
        select: { orderNumber: true },
      }),
      db.invoice.findMany({
        where: { invoiceNumber: { in: [...invoiceNumbers], mode: 'insensitive' } },
        select: { invoiceNumber: true },
      }),
    ]);
    return {
      orderNumbers: orders.map((order) => order.orderNumber),
      invoiceNumbers: invoices.map((invoice) => invoice.invoiceNumber),
    };
  }

  public async insertUploadedOrders(
    orders: readonly AnalyticsUploadOrderInput[],
    isSynthetic: boolean,
  ): Promise<AnalyticsUploadInsertCounts> {
    const db = getDb();
    return db.$transaction(
      async (tx) => {
        const createdOrders = await tx.order.createManyAndReturn({
          data: orders.map((order) => ({
            orderNumber: order.orderNumber,
            customerName: order.customerName,
            eventDate: order.eventDate,
            eventTime: order.eventTime,
            deliveryAddress: order.deliveryAddress,
            status: order.status,
            totalAmount: order.totalAmount,
            isSynthetic,
          })),
          select: { id: true, orderNumber: true },
        });
        const orderIds = new Map(createdOrders.map((order) => [order.orderNumber, order.id]));
        const orderIdFor = (orderNumber: string): string => {
          const id = orderIds.get(orderNumber);
          if (!id) throw new Error(`Inserted order ${orderNumber} was not returned.`);
          return id;
        };

        const orderItems = await tx.orderItem.createMany({
          data: orders.flatMap((order) =>
            order.items.map((item) => ({
              orderId: orderIdFor(order.orderNumber),
              menuId: item.menuId,
              menuName: item.menuName,
              unitPrice: item.unitPrice,
              portion: item.portion,
              subtotal: item.subtotal,
              isSynthetic,
            })),
          ),
        });

        const createdInvoices = await tx.invoice.createManyAndReturn({
          data: orders.map((order) => ({
            orderId: orderIdFor(order.orderNumber),
            invoiceNumber: order.invoiceNumber,
            totalAmount: order.totalAmount,
            minDpPercentage: order.minDpPercentage,
            minDpAmount: order.minDpAmount,
            paidAmount: order.paidAmount,
            paymentStatus: order.paymentStatus,
            issuedAt: order.eventDate,
            dpPaidAt: order.dpPaidAt,
            paidOffAt: order.paidOffAt,
            isSynthetic,
          })),
          select: { id: true, invoiceNumber: true },
        });
        const invoiceIds = new Map(
          createdInvoices.map((invoice) => [invoice.invoiceNumber, invoice.id]),
        );

        const payments = await tx.payment.createMany({
          data: orders.flatMap((order) => {
            const invoiceId = invoiceIds.get(order.invoiceNumber);
            if (!order.payment || !invoiceId) return [];
            return [
              {
                invoiceId,
                paymentType: order.payment.paymentType,
                amount: order.payment.amount,
                method: order.payment.method,
                paidAt: order.payment.paidAt,
                isSynthetic,
              },
            ];
          }),
        });

        return {
          orders: createdOrders.length,
          orderItems: orderItems.count,
          invoices: createdInvoices.length,
          payments: payments.count,
        };
      },
      { timeout: UPLOAD_TRANSACTION_TIMEOUT_MS },
    );
  }
}
