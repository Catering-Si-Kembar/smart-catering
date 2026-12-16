import Joi from 'joi';
import { parseStrictSafeInteger } from '../../lib/pagination.js';
import {
  ORDER_STATUS_VALUES,
  PAYMENT_STATUS_VALUES,
  type OrderStatusValue,
  type PaymentStatusValue,
} from './types.js';

export const DEFAULT_AGENT_ORDERS_LIMIT = 10;
export const MAX_AGENT_ORDERS_LIMIT = 20;
export const DEFAULT_AGENT_SCHEDULE_LIMIT = 20;
export const MAX_AGENT_SCHEDULE_LIMIT = 50;
export const DEFAULT_AGENT_INVOICES_LIMIT = 10;
export const MAX_AGENT_INVOICES_LIMIT = 20;
export const DEFAULT_AGENT_INGREDIENTS_LIMIT = 3;
export const MAX_AGENT_INGREDIENTS_LIMIT = 5;
export const MAX_AGENT_INGREDIENTS_PORTIONS = 100_000;
export const DEFAULT_AGENT_MENUS_LIMIT = 10;
export const MAX_AGENT_MENUS_LIMIT = 30;
export const DEFAULT_ORDER_ESTIMATE_DP_PERCENTAGE = 60;

const DATE_YMD_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const NON_BLANK_PATTERN = /\S/;

export function isValidCalendarDate(ymd: string): boolean {
  const match = DATE_YMD_PATTERN.exec(ymd);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

export function parseStartOfUtcDay(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000Z`);
}

export function parseEndOfUtcDay(ymd: string): Date {
  return new Date(`${ymd}T23:59:59.999Z`);
}

function validateCalendarDateParam(
  value: string,
  helpers: Joi.CustomHelpers<string>,
): string | Joi.ErrorReport {
  if (!isValidCalendarDate(value)) {
    return helpers.error('any.invalid');
  }
  return value;
}

function createBoundedLimitValidator(maxLimit: number) {
  return (value: string, helpers: Joi.CustomHelpers<string>): string | Joi.ErrorReport => {
    const parsed = parseStrictSafeInteger(value);
    if (parsed === null || parsed < 1 || parsed > maxLimit) {
      return helpers.error('number.max', { limit: maxLimit });
    }
    return value;
  };
}

export type AgentOrdersQueryInput = Readonly<{
  q?: string | undefined;
  startDate?: string | undefined;
  endDate?: string | undefined;
  status?: OrderStatusValue | undefined;
  limit?: string | undefined;
}>;

export const agentOrdersQuerySchema: Joi.Schema<AgentOrdersQueryInput> =
  Joi.object<AgentOrdersQueryInput>({
    q: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).optional(),
    startDate: Joi.string().custom(validateCalendarDateParam).optional(),
    endDate: Joi.string().custom(validateCalendarDateParam).optional(),
    status: Joi.string()
      .valid(...ORDER_STATUS_VALUES)
      .optional(),
    limit: Joi.string().custom(createBoundedLimitValidator(MAX_AGENT_ORDERS_LIMIT)).optional(),
  }).strict();

export type AgentScheduleQueryInput = Readonly<{
  startDate?: string | undefined;
  endDate?: string | undefined;
  status?: OrderStatusValue | undefined;
  limit?: string | undefined;
}>;

export const agentScheduleQuerySchema: Joi.Schema<AgentScheduleQueryInput> =
  Joi.object<AgentScheduleQueryInput>({
    startDate: Joi.string().custom(validateCalendarDateParam).optional(),
    endDate: Joi.string().custom(validateCalendarDateParam).optional(),
    status: Joi.string()
      .valid(...ORDER_STATUS_VALUES)
      .optional(),
    limit: Joi.string().custom(createBoundedLimitValidator(MAX_AGENT_SCHEDULE_LIMIT)).optional(),
  }).strict();

export type AgentInvoicesQueryInput = Readonly<{
  q?: string | undefined;
  paymentStatus?: PaymentStatusValue | undefined;
  limit?: string | undefined;
}>;

export const agentInvoicesQuerySchema: Joi.Schema<AgentInvoicesQueryInput> =
  Joi.object<AgentInvoicesQueryInput>({
    q: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).optional(),
    paymentStatus: Joi.string()
      .valid(...PAYMENT_STATUS_VALUES)
      .optional(),
    limit: Joi.string().custom(createBoundedLimitValidator(MAX_AGENT_INVOICES_LIMIT)).optional(),
  }).strict();

export type AgentIngredientsQueryInput = Readonly<{
  menuQuery: string;
  portions: string;
  limit?: string | undefined;
}>;

export const agentIngredientsQuerySchema: Joi.Schema<AgentIngredientsQueryInput> =
  Joi.object<AgentIngredientsQueryInput>({
    menuQuery: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).required(),
    portions: Joi.string()
      .custom(createBoundedLimitValidator(MAX_AGENT_INGREDIENTS_PORTIONS))
      .required(),
    limit: Joi.string().custom(createBoundedLimitValidator(MAX_AGENT_INGREDIENTS_LIMIT)).optional(),
  }).strict();

export type AgentMenusQueryInput = Readonly<{
  q?: string | undefined;
  category?: string | undefined;
  isActive?: 'true' | 'false' | undefined;
  limit?: string | undefined;
}>;

export const agentMenusQuerySchema: Joi.Schema<AgentMenusQueryInput> =
  Joi.object<AgentMenusQueryInput>({
    q: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).optional(),
    category: Joi.string().min(1).max(60).pattern(NON_BLANK_PATTERN).optional(),
    isActive: Joi.string().valid('true', 'false').optional(),
    limit: Joi.string().custom(createBoundedLimitValidator(MAX_AGENT_MENUS_LIMIT)).optional(),
  }).strict();

export type AgentOrderEstimateItemInput = Readonly<{
  menuId?: string | undefined;
  menuQuery?: string | undefined;
  portions: number;
}>;

export type AgentOrderEstimateBodyInput = Readonly<{
  items: readonly AgentOrderEstimateItemInput[];
  minDpPercentage?: number | undefined;
}>;

export const agentOrderEstimateBodySchema: Joi.Schema<AgentOrderEstimateBodyInput> =
  Joi.object<AgentOrderEstimateBodyInput>({
    items: Joi.array()
      .items(
        Joi.object<AgentOrderEstimateItemInput>({
          menuId: Joi.string().min(1).max(64).pattern(NON_BLANK_PATTERN).optional(),
          menuQuery: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).optional(),
          portions: Joi.number().integer().min(1).max(MAX_AGENT_INGREDIENTS_PORTIONS).required(),
        })
          .or('menuId', 'menuQuery')
          .strict(),
      )
      .min(1)
      .max(20)
      .required(),
    minDpPercentage: Joi.number().integer().min(1).max(100).optional(),
  }).strict();

export type AgentKpiQueryInput = Readonly<{
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
  includeSynthetic?: 'true' | 'false' | undefined;
}>;

export const agentKpiQuerySchema: Joi.Schema<AgentKpiQueryInput> = Joi.object<AgentKpiQueryInput>({
  dateFrom: Joi.string().custom(validateCalendarDateParam).optional(),
  dateTo: Joi.string().custom(validateCalendarDateParam).optional(),
  includeSynthetic: Joi.string().valid('true', 'false').optional(),
}).strict();
