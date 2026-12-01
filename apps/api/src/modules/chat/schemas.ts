import Joi from 'joi';
import {
  MAX_LIMIT,
  MAX_SAFE_PAGINATION_INT,
  parseStrictSafeInteger,
} from '../../lib/pagination.js';
import type { OrderStatusValue, SendChatMessageInput } from './types.js';

const NON_BLANK_PATTERN = /\S/;
const SESSION_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const MAX_CHAT_MESSAGE_LENGTH = 2_000;

export const VALID_ORDER_STATUSES: readonly OrderStatusValue[] = Object.freeze([
  'DRAFT',
  'CONFIRMED',
  'IN_PREPARATION',
  'READY',
  'DELIVERED',
  'CANCELLED',
]);

function validatePageQueryParam(
  value: string,
  helpers: Joi.CustomHelpers<string>,
): string | Joi.ErrorReport {
  const parsed = parseStrictSafeInteger(value);
  if (parsed === null || parsed < 1 || parsed > MAX_SAFE_PAGINATION_INT) {
    return helpers.error('number.min', { limit: 1 });
  }
  return value;
}

function validateLimitQueryParam(
  value: string,
  helpers: Joi.CustomHelpers<string>,
): string | Joi.ErrorReport {
  const parsed = parseStrictSafeInteger(value);
  if (parsed === null || parsed < 1 || parsed > MAX_LIMIT) {
    return helpers.error('number.max', { limit: MAX_LIMIT });
  }
  return value;
}

function validateIsoCalendarDate(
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
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return helpers.error('date.format');
  }
  return value;
}

export const sendChatMessageBodySchema: Joi.Schema<SendChatMessageInput> =
  Joi.object<SendChatMessageInput>({
    message: Joi.string().min(1).max(MAX_CHAT_MESSAGE_LENGTH).pattern(NON_BLANK_PATTERN).required(),
    sessionId: Joi.string().min(1).max(64).pattern(SESSION_ID_PATTERN).optional(),
  }).strict();

export type PaginationOnlyQueryInput = Readonly<{
  page?: string | undefined;
  limit?: string | undefined;
}>;

export const listChatSessionsQuerySchema: Joi.Schema<PaginationOnlyQueryInput> =
  Joi.object<PaginationOnlyQueryInput>({
    page: Joi.string().custom(validatePageQueryParam).optional(),
    limit: Joi.string().custom(validateLimitQueryParam).optional(),
  }).strict();

export const listSessionMessagesQuerySchema: Joi.Schema<PaginationOnlyQueryInput> =
  Joi.object<PaginationOnlyQueryInput>({
    page: Joi.string().custom(validatePageQueryParam).optional(),
    limit: Joi.string().custom(validateLimitQueryParam).optional(),
  }).strict();

export type SessionIdParamsInput = Readonly<{
  sessionId: string;
}>;

export const sessionIdParamsSchema: Joi.Schema<SessionIdParamsInput> =
  Joi.object<SessionIdParamsInput>({
    sessionId: Joi.string().min(1).max(64).pattern(SESSION_ID_PATTERN).required(),
  }).strict();

export type AgentToolSearchQueryInput = Readonly<{
  q: string;
}>;

export const agentToolSearchQuerySchema: Joi.Schema<AgentToolSearchQueryInput> =
  Joi.object<AgentToolSearchQueryInput>({
    q: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).required(),
  }).strict();

export type AgentToolScheduleQueryInput = Readonly<{
  startDate?: string | undefined;
  endDate?: string | undefined;
  status?: OrderStatusValue | undefined;
}>;

export const agentToolScheduleQuerySchema: Joi.Schema<AgentToolScheduleQueryInput> =
  Joi.object<AgentToolScheduleQueryInput>({
    startDate: Joi.string().custom(validateIsoCalendarDate).optional(),
    endDate: Joi.string().custom(validateIsoCalendarDate).optional(),
    status: Joi.string()
      .valid(...VALID_ORDER_STATUSES)
      .optional(),
  })
    .custom((value: AgentToolScheduleQueryInput, helpers) => {
      if (value.startDate && value.endDate && value.startDate > value.endDate) {
        return helpers.error('any.invalid');
      }
      return value;
    })
    .strict();
