import type { InsightGenerateData, InsightGenerateRequest } from '@smart-catering/types';

/** Order statuses counted as valid by the locked KPI contract (data/dictionary/kpi_definitions.md §1.2). */
export const VALID_ORDER_STATUSES = ['CONFIRMED', 'IN_PREPARATION', 'READY', 'DELIVERED'] as const;
export type ValidOrderStatus = (typeof VALID_ORDER_STATUSES)[number];
export type OrderStatusValue = ValidOrderStatus | 'DRAFT' | 'CANCELLED';

export const PAYMENT_STATUSES = ['UNPAID', 'PARTIALLY_PAID', 'PAID'] as const;
export type PaymentStatusValue = (typeof PAYMENT_STATUSES)[number];
export type PaymentTypeValue = 'DOWN_PAYMENT' | 'FINAL_PAYMENT';

export const TREND_GRANULARITIES = ['day', 'week', 'month'] as const;
export type TrendGranularity = (typeof TREND_GRANULARITIES)[number];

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
  /** Trend bucket size; defaults to month for backward compatibility. */
  readonly groupBy?: TrendGranularity | undefined;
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
  readonly menuId: string | null;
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

export interface AnalyticsMenuRecipeItemRecord {
  readonly ingredientId: string;
  readonly ingredientName: string;
  readonly quantityPerPortion: number;
  readonly baseUnit: string;
  readonly shoppingUnit: string | null;
  readonly conversionFactor: number | null;
}

export interface AnalyticsMenuRecipeRecord {
  readonly id: string;
  readonly name: string;
  readonly isActive: boolean;
  readonly recipeItems: readonly AnalyticsMenuRecipeItemRecord[];
}

export interface AnalyticsRepository {
  /** Orders whose eventDate falls in the filter range, any status, synthetic or not. */
  findOrdersForPeriod(filter: AnalyticsFilter): Promise<readonly AnalyticsOrderRecord[]>;
  findFeedbacks(): Promise<readonly AnalyticsFeedbackRecord[]>;
  findMenuRecipes?(): Promise<readonly AnalyticsMenuRecipeRecord[]>;
}

export interface ForecastMenuDemandSummaryDto {
  readonly menuId: string;
  readonly menuName: string;
  readonly predictedPortions: number;
  readonly hasRecipe: boolean;
}

export interface ForecastIngredientEstimateDto {
  readonly ingredientId: string;
  readonly ingredientName: string;
  readonly totalBaseQuantity: number;
  readonly baseUnit: string;
  readonly shoppingQuantity: number | null;
  readonly shoppingUnit: string | null;
  readonly formattedEstimate: string;
}

export interface ForecastWeeklySummaryDto {
  readonly weekStart: string;
  readonly weekEnd: string;
  readonly totalPredictedPortions: number;
}

export interface AnalyticsForecastIngredientsDto {
  readonly horizonDays: number;
  readonly horizonWeeks: number;
  readonly includeSynthetic: boolean;
  readonly historicalOrdersUsed: number;
  readonly uniqueWeeksUsed: number;
  readonly modelName: string;
  readonly modelVersion: string;
  readonly isSyntheticTrained: boolean;
  readonly dataDisclaimer: string;
  readonly totalPredictedPortions: number;
  readonly menuForecasts: readonly ForecastMenuDemandSummaryDto[];
  readonly ingredients: readonly ForecastIngredientEstimateDto[];
  readonly unmappedMenus: readonly string[];
  readonly weeklyBreakdown: readonly ForecastWeeklySummaryDto[];
}

export interface TopMenuDto {
  readonly menuId: string;
  readonly menuName: string;
  readonly orderCount: number;
  readonly portions: number;
  readonly revenue: number;
}

export interface TrendPointDto {
  /**
   * YYYY-MM for month buckets, YYYY-MM-DD for day buckets, and the Monday
   * (YYYY-MM-DD) for week buckets, all on the same day boundary as the filter.
   */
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
    readonly groupBy: TrendGranularity;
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

export interface AnalyticsUploadMenuRecord {
  readonly id: string;
  readonly name: string;
  readonly price: number;
}

export interface AnalyticsUploadOrderInput {
  readonly orderNumber: string;
  readonly invoiceNumber: string;
  readonly customerName: string;
  readonly eventDate: Date;
  readonly eventTime: string;
  readonly deliveryAddress: string;
  readonly status: OrderStatusValue;
  readonly totalAmount: number;
  readonly minDpPercentage: number;
  readonly minDpAmount: number;
  readonly paidAmount: number;
  readonly paymentStatus: PaymentStatusValue;
  readonly dpPaidAt: Date | null;
  readonly paidOffAt: Date | null;
  readonly items: readonly {
    readonly menuId: string;
    readonly menuName: string;
    readonly unitPrice: number;
    readonly portion: number;
    readonly subtotal: number;
  }[];
  readonly payment: {
    readonly paymentType: PaymentTypeValue;
    readonly amount: number;
    readonly method: string;
    readonly paidAt: Date;
  } | null;
}

export interface AnalyticsUploadInsertCounts {
  readonly orders: number;
  readonly orderItems: number;
  readonly invoices: number;
  readonly payments: number;
}

/** Write side of the analytics upload, kept apart from the read-only KPI repository. */
export interface AnalyticsUploadRepository {
  findMenusForUpload(): Promise<readonly AnalyticsUploadMenuRecord[]>;
  /** Existing order/invoice numbers that clash (case-insensitive) with the given ones. */
  findExistingDocumentNumbers(
    orderNumbers: readonly string[],
    invoiceNumbers: readonly string[],
  ): Promise<{
    readonly orderNumbers: readonly string[];
    readonly invoiceNumbers: readonly string[];
  }>;
  /** Inserts everything in one transaction: all rows or nothing. */
  insertUploadedOrders(
    orders: readonly AnalyticsUploadOrderInput[],
    isSynthetic: boolean,
  ): Promise<AnalyticsUploadInsertCounts>;
}

export interface AnalyticsUploadResultDto {
  readonly fileName: string;
  readonly format: 'csv' | 'xlsx';
  readonly isSynthetic: boolean;
  readonly rowsRead: number;
  readonly ordersCreated: number;
  readonly orderItemsCreated: number;
  readonly paymentsCreated: number;
  readonly totalPortions: number;
  readonly totalAmount: number;
  readonly eventDateRange: { readonly from: string; readonly to: string };
  readonly orderNumbers: readonly string[];
}
