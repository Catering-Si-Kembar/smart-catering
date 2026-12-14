import type { InsightGenerateData, InsightGenerateRequest } from '@smart-catering/types';

/** Order statuses counted as valid by the locked KPI contract (data/dictionary/kpi_definitions.md §1.2). */
export const VALID_ORDER_STATUSES = ['CONFIRMED', 'IN_PREPARATION', 'READY', 'DELIVERED'] as const;
export type ValidOrderStatus = (typeof VALID_ORDER_STATUSES)[number];
export type OrderStatusValue = ValidOrderStatus | 'DRAFT' | 'CANCELLED';

export const PAYMENT_STATUSES = ['UNPAID', 'PARTIALLY_PAID', 'PAID'] as const;
export type PaymentStatusValue = (typeof PAYMENT_STATUSES)[number];
export type PaymentTypeValue = 'DOWN_PAYMENT' | 'FINAL_PAYMENT';

export interface AnalyticsFilter {
  /** Inclusive, compared against Order.eventDate (kpi_definitions §1.4). */
  readonly dateFrom?: Date | undefined;
  /** Inclusive end of day, compared against Order.eventDate. */
  readonly dateTo?: Date | undefined;
  /** Default false: KPIs count primary data only (§1.1). */
  readonly includeSynthetic: boolean;
  /** Narrows valid orders to one status; never widens to DRAFT/CANCELLED. */
  readonly status?: ValidOrderStatus | undefined;
  /** Narrows valid orders by invoice payment status. */
  readonly paymentStatus?: PaymentStatusValue | undefined;
}

export interface AnalyticsPaymentRecord {
  readonly paymentType: PaymentTypeValue;
  readonly amount: number;
  readonly paidAt: Date;
}

export interface AnalyticsInvoiceRecord {
  readonly totalAmount: number;
  readonly paidAmount: number;
  readonly paymentStatus: PaymentStatusValue;
  readonly dueDate: Date | null;
  readonly payments: readonly AnalyticsPaymentRecord[];
}

export interface AnalyticsOrderItemRecord {
  readonly menuId: string;
  readonly menuName: string;
  readonly portion: number;
  readonly subtotal: number;
}

export interface AnalyticsOrderRecord {
  readonly id: string;
  readonly status: OrderStatusValue;
  readonly eventDate: Date;
  readonly totalAmount: number;
  readonly isSynthetic: boolean;
  readonly items: readonly AnalyticsOrderItemRecord[];
  readonly invoice: AnalyticsInvoiceRecord | null;
}

export interface AnalyticsFeedbackRecord {
  readonly sentiment: string | null;
  readonly isSynthetic: boolean;
}

export interface AnalyticsRepository {
  /** Orders whose eventDate falls in the filter range, any status, synthetic or not. */
  findOrdersForPeriod(filter: AnalyticsFilter): Promise<readonly AnalyticsOrderRecord[]>;
  findFeedbacks(): Promise<readonly AnalyticsFeedbackRecord[]>;
}

export interface TopMenuDto {
  readonly menuId: string;
  readonly menuName: string;
  readonly orderCount: number;
  readonly portions: number;
  readonly revenue: number;
}

export interface TrendPointDto {
  /** YYYY-MM of Order.eventDate, on the same day boundary as the date filter. */
  readonly period: string;
  readonly orders: number;
  readonly portions: number;
  readonly revenue: number;
}

export interface SentimentGroupDto {
  readonly total: number;
  readonly positive: number;
  readonly negative: number;
  /** Percent with 1 decimal; null when total is 0. */
  readonly positiveRate: number | null;
  readonly negativeRate: number | null;
}

export interface AnalyticsOverviewDto {
  readonly filter: {
    readonly dateFrom: string | null;
    readonly dateTo: string | null;
    readonly includeSynthetic: boolean;
    readonly status: ValidOrderStatus | null;
    readonly paymentStatus: PaymentStatusValue | null;
  };
  readonly dataNotice: {
    readonly includesSyntheticData: boolean;
    readonly syntheticOrdersInPeriod: number;
    readonly ordersWithoutInvoice: number;
    readonly message: string;
  };
  readonly kpis: {
    readonly totalOrders: number;
    readonly totalPortions: number;
    readonly revenue: {
      /** KPI #3 primary: SUM(Order.totalAmount) of valid orders. */
      readonly orderBased: number;
      /** KPI #3 companion: SUM(Payment.amount) of valid orders. */
      readonly cashCollected: number;
    };
    readonly averagePortionsPerOrder: {
      readonly mean: number;
      readonly median: number;
    };
    readonly topMenus: {
      readonly byOrderCount: readonly TopMenuDto[];
      readonly byPortionVolume: readonly TopMenuDto[];
    };
    readonly payment: {
      readonly paidOrders: number;
      readonly partiallyPaidOrders: number;
      readonly unpaidOrders: number;
      readonly paidOrderRate: number;
      readonly receivableOrderRate: number;
      readonly outstandingReceivables: number;
      readonly collectionRate: number;
      readonly onTimeFinalPayment: {
        readonly onTime: number;
        readonly withDueDate: number;
        /** Null when no FINAL_PAYMENT has a due date. */
        readonly rate: number | null;
      };
    };
    readonly completedOrders: number;
    /** Down payments on CANCELLED orders, reported separately (§2 KPI #6). */
    readonly cancelledWithPayment: {
      readonly orders: number;
      readonly amount: number;
    };
  };
  readonly trend: readonly TrendPointDto[];
  readonly sentiment: {
    readonly primary: SentimentGroupDto;
    readonly synthetic: SentimentGroupDto;
  };
}

export interface AnalyticsInsightResultDto {
  readonly request: InsightGenerateRequest;
  readonly insight: InsightGenerateData;
}

export interface AnalyticsReportPdf {
  readonly filename: string;
  readonly buffer: Buffer;
}
