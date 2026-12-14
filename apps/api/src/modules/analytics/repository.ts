import { getDb, type Prisma } from '@smart-catering/db';
import type {
  AnalyticsFeedbackRecord,
  AnalyticsFilter,
  AnalyticsOrderRecord,
  AnalyticsRepository,
} from './types.js';

export class PrismaAnalyticsRepository implements AnalyticsRepository {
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
}
