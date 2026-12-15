import Joi from 'joi';
import type {
  NotificationChannelValue,
  NotificationStatusValue,
  NotificationTypeValue,
  ScheduledReminderType,
} from '@smart-catering/types';
import { paginationQueryKeys } from '../../lib/pagination-schema.js';

export const NOTIFICATION_TYPES: readonly NotificationTypeValue[] = Object.freeze([
  'H_MINUS_1',
  'DP_REMINDER',
  'SHOPPING_LIST',
  'WEEKLY_FINANCE_SUMMARY',
  'COMPLAINT_ESCALATION',
  'GENERAL',
]);

export const SCHEDULED_REMINDER_TYPES: readonly ScheduledReminderType[] = Object.freeze([
  'H_MINUS_1',
  'DP_REMINDER',
  'SHOPPING_LIST',
  'WEEKLY_FINANCE_SUMMARY',
]);

export const NOTIFICATION_CHANNELS: readonly NotificationChannelValue[] = Object.freeze([
  'IN_APP',
  'WHATSAPP',
  'EMAIL',
]);

export const NOTIFICATION_STATUSES: readonly NotificationStatusValue[] = Object.freeze([
  'PENDING',
  'SENT',
  'FAILED',
]);

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function validateCalendarDate(
  value: string,
  helpers: Joi.CustomHelpers<string>,
): string | Joi.ErrorReport {
  if (!ISO_DATE_PATTERN.test(value)) {
    return helpers.error('string.pattern.base');
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day
  ) {
    return helpers.error('date.base');
  }
  return value;
}

export type ListRemindersQueryInput = Readonly<{
  page?: string | undefined;
  limit?: string | undefined;
  type?: NotificationTypeValue | undefined;
  channel?: NotificationChannelValue | undefined;
  status?: NotificationStatusValue | undefined;
  unreadOnly?: 'true' | 'false' | undefined;
}>;

export const listRemindersQuerySchema: Joi.Schema<ListRemindersQueryInput> =
  Joi.object<ListRemindersQueryInput>({
    ...paginationQueryKeys,
    type: Joi.string()
      .valid(...NOTIFICATION_TYPES)
      .optional(),
    channel: Joi.string()
      .valid(...NOTIFICATION_CHANNELS)
      .optional(),
    status: Joi.string()
      .valid(...NOTIFICATION_STATUSES)
      .optional(),
    unreadOnly: Joi.string().valid('true', 'false').optional(),
  }).strict();

export type ReminderIdParams = Readonly<{
  id: string;
}>;

export const reminderIdParamsSchema: Joi.Schema<ReminderIdParams> = Joi.object<ReminderIdParams>({
  id: Joi.string().min(1).max(64).pattern(ID_PATTERN).required(),
}).strict();

export type ProcessDueRemindersBodyInput = Readonly<{
  referenceDate?: string | undefined;
  types?: readonly ScheduledReminderType[] | undefined;
  channels?: readonly NotificationChannelValue[] | undefined;
  retryFailedOnly?: boolean | undefined;
  dryRun?: boolean | undefined;
}>;

export const processDueRemindersBodySchema: Joi.Schema<ProcessDueRemindersBodyInput> =
  Joi.object<ProcessDueRemindersBodyInput>({
    referenceDate: Joi.string().custom(validateCalendarDate).optional(),
    types: Joi.array()
      .items(Joi.string().valid(...SCHEDULED_REMINDER_TYPES))
      .min(1)
      .unique()
      .optional(),
    channels: Joi.array()
      .items(Joi.string().valid(...NOTIFICATION_CHANNELS))
      .min(1)
      .unique()
      .optional(),
    retryFailedOnly: Joi.boolean().optional(),
    dryRun: Joi.boolean().optional(),
  }).strict();
