/**
 * Pure KPI calculations for the analytics dashboard.
 *
 * Every formula follows data/dictionary/kpi_definitions.md (status LOCKED,
 * DS-02). Section numbers in the comments refer to that document so DS-06 can
 * audit this file line by line. No database access happens here.
 */
import {
  VALID_ORDER_STATUSES,
  type AnalyticsFeedbackRecord,
  type AnalyticsFilter,
  type AnalyticsOrderRecord,
  type AnalyticsOverviewDto,
  type PaymentStatusValue,
  type SentimentGroupDto,
  type TopMenuDto,
  type TrendGranularity,
  type TrendPointDto,
} from './types.js';

const TOP_MENU_LIMIT = 5;
const VALID_STATUS_SET: ReadonlySet<string> = new Set(VALID_ORDER_STATUSES);

export function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Percentage of part/whole with `decimals` places; 0 when whole is 0 (no NaN/Infinity). */
export function percentage(part: number, whole: number, decimals = 2): number {
  return whole > 0 ? roundTo((part / whole) * 100, decimals) : 0;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
  return roundTo(value, 2);
}

/** An order without an invoice has no payment recorded, so it counts as UNPAID (§2 KPI #6). */
export function effectivePaymentStatus(order: AnalyticsOrderRecord): PaymentStatusValue {
  return order.invoice?.paymentStatus ?? 'UNPAID';
}

function orderPortions(order: AnalyticsOrderRecord): number {
  return order.items.reduce((sum, item) => sum + item.portion, 0);
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function toWibDate(date: Date): Date {
  return new Date(date.getTime() + WIB_OFFSET_MS);
}

/** Same day boundary as the dateFrom/dateTo filter (WIB, UTC+7), so a period never disagrees with the filter. */
function eventMonth(date: Date): string {
  return toWibDate(date).toISOString().slice(0, 7);
}

function eventDay(date: Date): string {
  return toWibDate(date).toISOString().slice(0, 10);
}

/** Monday (YYYY-MM-DD) of the WIB week containing date, matching the forecast week key. */
export function trendWeekKey(date: Date): string {
  const wib = toWibDate(date);
  const day = wib.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(
    Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate() + diffToMonday),
  );
  return monday.toISOString().slice(0, 10);
}

/** Bucket key for a trend point; every granularity groups on the WIB event date. */
export function trendBucketKey(date: Date, granularity: TrendGranularity): string {
  if (granularity === 'day') return eventDay(date);
  if (granularity === 'week') return trendWeekKey(date);
  return eventMonth(date);
}

function formatDateOnly(date: Date | undefined): string | null {
  return date ? toWibDate(date).toISOString().slice(0, 10) : null;
}

/** §1: valid status, synthetic rule, and the optional status / payment-status narrowing. */
export function selectValidOrders(
  orders: readonly AnalyticsOrderRecord[],
  filter: AnalyticsFilter,
): AnalyticsOrderRecord[] {
  return orders
    .filter((order) => VALID_STATUS_SET.has(order.status))
    .filter((order) => filter.includeSynthetic || !order.isSynthetic)
    .filter((order) => filter.status === undefined || order.status === filter.status)
    .filter(
      (order) =>
        filter.paymentStatus === undefined ||
        effectivePaymentStatus(order) === filter.paymentStatus,
    )
    .sort((a, b) => a.eventDate.getTime() - b.eventDate.getTime() || a.id.localeCompare(b.id));
}

/** §2 KPI #5: order count and portion volume ranked separately, with menu revenue alongside. */
export function computeTopMenus(validOrders: readonly AnalyticsOrderRecord[]): {
  byOrderCount: TopMenuDto[];
  byPortionVolume: TopMenuDto[];
} {
  const byMenu = new Map<
    string,
    { menuName: string; orderIds: Set<string>; portions: number; revenue: number }
  >();
  for (const order of validOrders) {
    for (const item of order.items) {
      const menuKey = item.menuId ?? `manual:${item.menuName.trim().toLowerCase()}`;
      const entry = byMenu.get(menuKey) ?? {
        menuName: item.menuName,
        orderIds: new Set<string>(),
        portions: 0,
        revenue: 0,
      };
      entry.orderIds.add(order.id);
      entry.portions += item.portion;
      entry.revenue += item.subtotal;
      byMenu.set(menuKey, entry);
    }
  }

  const rows: TopMenuDto[] = [...byMenu.entries()].map(([menuId, entry]) => ({
    menuId,
    menuName: entry.menuName,
    orderCount: entry.orderIds.size,
    portions: entry.portions,
    revenue: entry.revenue,
  }));

  const byName = (a: TopMenuDto, b: TopMenuDto) =>
    a.menuName.localeCompare(b.menuName) || a.menuId.localeCompare(b.menuId);

  return {
    byOrderCount: [...rows]
      .sort((a, b) => b.orderCount - a.orderCount || b.portions - a.portions || byName(a, b))
      .slice(0, TOP_MENU_LIMIT),
    byPortionVolume: [...rows]
      .sort((a, b) => b.portions - a.portions || b.orderCount - a.orderCount || byName(a, b))
      .slice(0, TOP_MENU_LIMIT),
  };
}

/** §2 KPI #7: 2-class sentiment share, 1 decimal, kept separate per isSynthetic. */
export function computeSentimentGroup(
  feedbacks: readonly AnalyticsFeedbackRecord[],
): SentimentGroupDto {
  let positive = 0;
  let negative = 0;
  for (const feedback of feedbacks) {
    const label = feedback.sentiment?.trim().toLowerCase();
    if (label === 'positive') positive += 1;
    else if (label === 'negative') negative += 1;
  }
  const total = positive + negative;
  if (total === 0) {
    return { total, positive, negative, positiveRate: null, negativeRate: null };
  }
  const positiveRate = percentage(positive, total, 1);
  return {
    total,
    positive,
    negative,
    positiveRate,
    negativeRate: roundTo(100 - positiveRate, 1),
  };
}

export function computeTrend(
  validOrders: readonly AnalyticsOrderRecord[],
  granularity: TrendGranularity = 'month',
): TrendPointDto[] {
  const buckets = new Map<string, { orders: number; portions: number; revenue: number }>();
  for (const order of validOrders) {
    const key = trendBucketKey(order.eventDate, granularity);
    const bucket = buckets.get(key) ?? { orders: 0, portions: 0, revenue: 0 };
    bucket.orders += 1;
    bucket.portions += orderPortions(order);
    bucket.revenue += order.totalAmount;
    buckets.set(key, bucket);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, bucket]) => ({ period, ...bucket }));
}

export function computeOverview(
  ordersInPeriod: readonly AnalyticsOrderRecord[],
  feedbacks: readonly AnalyticsFeedbackRecord[],
  filter: AnalyticsFilter,
): AnalyticsOverviewDto {
  const granularity = filter.groupBy ?? 'month';
  const valid = selectValidOrders(ordersInPeriod, filter);
  const totalOrders = valid.length; // KPI #1: COUNT(DISTINCT orders.id)
  const portionsPerOrder = valid.map(orderPortions);
  const totalPortions = portionsPerOrder.reduce((sum, value) => sum + value, 0); // KPI #2

  // KPI #3
  const orderBasedRevenue = valid.reduce((sum, order) => sum + order.totalAmount, 0);
  const cashCollected = valid.reduce(
    (sum, order) =>
      sum + (order.invoice?.payments.reduce((paid, payment) => paid + payment.amount, 0) ?? 0),
    0,
  );

  // KPI #6
  let paidOrders = 0;
  let partiallyPaidOrders = 0;
  let unpaidOrders = 0;
  let outstandingReceivables = 0;
  let totalPaid = 0;
  let onTime = 0;
  let withDueDate = 0;
  for (const order of valid) {
    const status = effectivePaymentStatus(order);
    const paid = order.invoice?.paidAmount ?? 0;
    totalPaid += paid;
    if (status === 'PAID') {
      paidOrders += 1;
    } else {
      if (status === 'PARTIALLY_PAID') partiallyPaidOrders += 1;
      else unpaidOrders += 1;
      outstandingReceivables += Math.max(order.totalAmount - paid, 0);
    }
    // KPI #6c operational: FINAL_PAYMENT with paidAt <= Invoice.dueDate
    const dueDate = order.invoice?.dueDate ?? null;
    if (dueDate) {
      for (const payment of order.invoice?.payments ?? []) {
        if (payment.paymentType !== 'FINAL_PAYMENT') continue;
        withDueDate += 1;
        if (payment.paidAt.getTime() <= dueDate.getTime()) onTime += 1;
      }
    }
  }

  const cancelledWithPayment = ordersInPeriod
    .filter((order) => order.status === 'CANCELLED')
    .filter((order) => filter.includeSynthetic || !order.isSynthetic)
    .filter((order) => (order.invoice?.paidAmount ?? 0) > 0);

  const syntheticOrdersInPeriod = ordersInPeriod.filter((order) => order.isSynthetic).length;
  const ordersWithoutInvoice = valid.filter((order) => order.invoice === null).length;
  const includesSyntheticData = filter.includeSynthetic && valid.some((o) => o.isSynthetic);

  const notices: string[] = [];
  if (includesSyntheticData) {
    notices.push('Angka mencakup data simulasi dan bukan performa operasional nyata.');
  } else if (syntheticOrdersInPeriod > 0) {
    notices.push(
      `${syntheticOrdersInPeriod} pesanan simulasi pada periode ini tidak dihitung (aktifkan opsi Data simulasi untuk menyertakannya).`,
    );
  }
  if (ordersWithoutInvoice > 0) {
    notices.push(
      `${ordersWithoutInvoice} pesanan belum memiliki invoice dan dihitung sebagai belum bayar.`,
    );
  }

  return {
    filter: {
      dateFrom: formatDateOnly(filter.dateFrom),
      dateTo: formatDateOnly(filter.dateTo),
      includeSynthetic: filter.includeSynthetic,
      status: filter.status ?? null,
      paymentStatus: filter.paymentStatus ?? null,
      groupBy: granularity,
    },
    dataNotice: {
      includesSyntheticData,
      syntheticOrdersInPeriod,
      ordersWithoutInvoice,
      message: notices.join(' '),
    },
    kpis: {
      totalOrders,
      totalPortions,
      revenue: { orderBased: orderBasedRevenue, cashCollected },
      averagePortionsPerOrder: {
        mean: totalOrders > 0 ? roundTo(totalPortions / totalOrders, 2) : 0, // KPI #4
        median: median(portionsPerOrder),
      },
      topMenus: computeTopMenus(valid),
      payment: {
        paidOrders,
        partiallyPaidOrders,
        unpaidOrders,
        paidOrderRate: percentage(paidOrders, totalOrders),
        receivableOrderRate: percentage(partiallyPaidOrders + unpaidOrders, totalOrders),
        outstandingReceivables,
        collectionRate: percentage(totalPaid, orderBasedRevenue),
        onTimeFinalPayment: {
          onTime,
          withDueDate,
          rate: withDueDate > 0 ? percentage(onTime, withDueDate) : null,
        },
      },
      completedOrders: valid.filter((order) => order.status === 'DELIVERED').length,
      cancelledWithPayment: {
        orders: cancelledWithPayment.length,
        amount: cancelledWithPayment.reduce((sum, o) => sum + (o.invoice?.paidAmount ?? 0), 0),
      },
    },
    trend: computeTrend(valid, granularity),
    sentiment: {
      primary: computeSentimentGroup(feedbacks.filter((f) => !f.isSynthetic)),
      synthetic: computeSentimentGroup(feedbacks.filter((f) => f.isSynthetic)),
    },
  };
}
