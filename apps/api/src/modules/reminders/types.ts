import type {
  NotificationChannelValue,
  NotificationStatusValue,
  NotificationTypeValue,
  ScheduledReminderType,
} from '@smart-catering/types';
import type { EmailNotifier } from '../../integrations/email/types.js';
import type { WahaOutboundPort } from '../../integrations/waha/types.js';
import type { UserRole } from '../auth/types.js';

export type ReminderLogRecord = Readonly<{
  id: string;
  idempotencyKey: string;
  type: NotificationTypeValue;
  channel: NotificationChannelValue;
  recipient: string;
  title: string;
  message: string;
  status: NotificationStatusValue;
  retryCount: number;
  lastError: string | null;
  sentAt: Date | null;
  readAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}>;

export type ReminderPageQuery = Readonly<{
  offset: number;
  limit: number;
}>;

export type ReminderPage<T> = Readonly<{
  items: readonly T[];
  total: number;
}>;

export type ListRemindersFilter = Readonly<{
  types?: readonly NotificationTypeValue[] | undefined;
  channel?: NotificationChannelValue | undefined;
  status?: NotificationStatusValue | undefined;
  recipient?: string | undefined;
  unreadOnly?: boolean | undefined;
}>;

export type CreateNotificationLogInput = Readonly<{
  idempotencyKey: string;
  type: NotificationTypeValue;
  channel: NotificationChannelValue;
  recipient: string;
  title: string;
  message: string;
  status: NotificationStatusValue;
  retryCount: number;
  lastError: string | null;
  sentAt: Date | null;
}>;

export type UpdateNotificationDeliveryInput = Readonly<{
  status: NotificationStatusValue;
  retryCount: number;
  lastError: string | null;
  sentAt: Date | null;
}>;

export type RetryableFailedLogsFilter = Readonly<{
  maxRetries: number;
  types?: readonly ScheduledReminderType[] | undefined;
  channels?: readonly NotificationChannelValue[] | undefined;
}>;

export type ReminderStaffUserRecord = Readonly<{
  id: string;
  name: string;
  role: UserRole;
  whatsappNumber: string | null;
  isActive: boolean;
}>;

export type ReminderOrderItemSummary = Readonly<{
  menuName: string;
  portion: number;
}>;

export type ReminderUpcomingOrderRecord = Readonly<{
  id: string;
  orderNumber: string;
  customerName: string;
  eventDate: Date;
  eventTime: string;
  deliveryAddress: string;
  status: string;
  items: readonly ReminderOrderItemSummary[];
}>;

export type ReminderUnpaidInvoiceRecord = Readonly<{
  id: string;
  invoiceNumber: string;
  orderId: string;
  totalAmount: number;
  minDpAmount: number;
  paidAmount: number;
  paymentStatus: 'UNPAID' | 'PARTIALLY_PAID';
  dueDate: Date | null;
  order: Readonly<{
    orderNumber: string;
    customerName: string;
    eventDate: Date;
    status: string;
  }>;
}>;

export type ReminderRecipeIngredientRecord = Readonly<{
  id: string;
  name: string;
  baseUnit: string;
  shoppingUnit: string | null;
  conversionFactor: number | null;
}>;

export type ReminderRecipeItemRecord = Readonly<{
  quantityPerPortion: number;
  ingredient: ReminderRecipeIngredientRecord;
}>;

export type ReminderOrderWithRecipesRecord = Readonly<{
  id: string;
  orderNumber: string;
  eventDate: Date;
  items: readonly Readonly<{
    menuId: string;
    menuName: string;
    portion: number;
    menu: Readonly<{
      recipeItems: readonly ReminderRecipeItemRecord[];
    }>;
  }>[];
}>;

export type WeeklyFinanceMetricsRecord = Readonly<{
  activeOrderCount: number;
  totalOrderValue: number;
  paymentCount: number;
  totalCollected: number;
  unpaidInvoiceCount: number;
  totalOutstanding: number;
}>;

export interface RemindersRepository {
  listNotificationLogs(
    filter: ListRemindersFilter,
    page: ReminderPageQuery,
  ): Promise<ReminderPage<ReminderLogRecord>>;
  findNotificationLogById(id: string): Promise<ReminderLogRecord | null>;
  findNotificationLogByIdempotencyKey(idempotencyKey: string): Promise<ReminderLogRecord | null>;
  createNotificationLog(input: CreateNotificationLogInput): Promise<ReminderLogRecord | null>;
  updateNotificationLogDelivery(
    id: string,
    update: UpdateNotificationDeliveryInput,
  ): Promise<ReminderLogRecord>;
  markNotificationLogAsRead(id: string, readAt: Date): Promise<ReminderLogRecord>;
  findRetryableFailedLogs(filter: RetryableFailedLogsFilter): Promise<readonly ReminderLogRecord[]>;
  findPendingOutboxLogs?(
    filter: Readonly<{
      types: readonly NotificationTypeValue[];
      channels?: readonly NotificationChannelValue[] | undefined;
    }>,
  ): Promise<readonly ReminderLogRecord[]>;
  claimPendingOutboxLog?(
    log: ReminderLogRecord,
    staleBefore?: Date,
  ): Promise<ReminderLogRecord | null>;
  /**
   * Atomically claims an existing log for (re)delivery with compare-and-set on
   * status + updatedAt, so two concurrent runs can never deliver the same log.
   * A PENDING log is only claimable once its updatedAt is older than
   * `staleBefore` (its original run is presumed crashed). Returns the claimed
   * record, or null when another run changed it first.
   */
  claimNotificationLogForDelivery(
    log: ReminderLogRecord,
    staleBefore: Date,
  ): Promise<ReminderLogRecord | null>;
  findActiveStaffUsers(): Promise<readonly ReminderStaffUserRecord[]>;
  findUpcomingHMinus1Orders(
    windowStart: Date,
    windowEnd: Date,
  ): Promise<readonly ReminderUpcomingOrderRecord[]>;
  findDueUnpaidInvoices(
    windowStart: Date,
    windowEnd: Date,
  ): Promise<readonly ReminderUnpaidInvoiceRecord[]>;
  findOrdersWithRecipesForShoppingList(
    windowStart: Date,
    windowEnd: Date,
  ): Promise<readonly ReminderOrderWithRecipesRecord[]>;
  getWeeklyFinanceMetrics(periodStart: Date, periodEnd: Date): Promise<WeeklyFinanceMetricsRecord>;
}

export interface RemindersLogger {
  info(payload: Record<string, unknown>): void;
  warn(payload: Record<string, unknown>): void;
  error(payload: Record<string, unknown>): void;
}

export type ProcessDueActor =
  Readonly<{ source: 'INTERNAL_WORKER' }> | Readonly<{ source: 'ADMIN_USER'; userId: string }>;

export interface RemindersServiceDependencies {
  readonly repository?: RemindersRepository | undefined;
  readonly wahaClient?: WahaOutboundPort | undefined;
  readonly emailNotifier?: EmailNotifier | undefined;
  readonly logger?: RemindersLogger | undefined;
  readonly now?: (() => Date) | undefined;
  readonly maxRetries?: number | undefined;
  /** How long a PENDING log is treated as owned by another in-flight run. */
  readonly pendingClaimTimeoutMs?: number | undefined;
  readonly dpReminderWindowDays?: number | undefined;
  readonly weeklySummaryDayOfWeek?: number | undefined;
}
