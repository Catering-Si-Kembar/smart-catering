// FS-09: Automated reminders & NotificationLog wire contracts (Express /api/v1/reminders/*).

export type NotificationTypeValue =
  | 'H_MINUS_1'
  | 'DP_REMINDER'
  | 'SHOPPING_LIST'
  | 'WEEKLY_FINANCE_SUMMARY'
  | 'COMPLAINT_ESCALATION'
  | 'GENERAL';

export type ScheduledReminderType = Exclude<
  NotificationTypeValue,
  'GENERAL' | 'COMPLAINT_ESCALATION'
>;

export type NotificationChannelValue = 'IN_APP' | 'WHATSAPP' | 'EMAIL';

export type NotificationStatusValue = 'PENDING' | 'SENT' | 'FAILED';

export type ReminderLogDto = Readonly<{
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
  sentAt: string | null;
  readAt: string | null;
  isRead: boolean;
  createdAt: string;
  updatedAt: string;
}>;

export type ProcessDueRemindersRequest = Readonly<{
  referenceDate?: string;
  types?: readonly ScheduledReminderType[];
  channels?: readonly NotificationChannelValue[];
  retryFailedOnly?: boolean;
  dryRun?: boolean;
}>;

export type ProcessDueChannelCounts = Readonly<{
  sent: number;
  retriedSent: number;
  failed: number;
  skippedAlreadySent: number;
  skippedMaxRetries: number;
  skippedUnconfigured: number;
}>;

export type ProcessDueRemindersSummary = Readonly<{
  referenceDate: string;
  dryRun: boolean;
  retryFailedOnly: boolean;
  emailConfigured: boolean;
  scanned: Readonly<{
    hMinus1Orders: number;
    unpaidInvoices: number;
    shoppingListOrders: number;
    weeklyFinanceSummaries: number;
    retryableFailedLogs: number;
  }>;
  counts: Readonly<{
    candidates: number;
    sent: number;
    retriedSent: number;
    failed: number;
    skippedAlreadySent: number;
    skippedMaxRetries: number;
    skippedUnconfigured: number;
  }>;
  byChannel: Readonly<{
    IN_APP: ProcessDueChannelCounts;
    WHATSAPP: ProcessDueChannelCounts;
    EMAIL: ProcessDueChannelCounts;
  }>;
}>;
