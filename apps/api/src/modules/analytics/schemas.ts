import Joi from 'joi';
import { createValidationError } from '../../lib/errors.js';
import {
  PAYMENT_STATUSES,
  TREND_GRANULARITIES,
  VALID_ORDER_STATUSES,
  type AnalyticsFilter,
  type PaymentStatusValue,
  type TrendGranularity,
  type ValidOrderStatus,
} from './types.js';

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function validateDateOnly(value: string, helpers: Joi.CustomHelpers<string>) {
  if (!DATE_ONLY_PATTERN.test(value)) {
    return helpers.error('date.format');
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    return helpers.error('date.base');
  }
  return value;
}

const dateOnly = () => Joi.string().custom(validateDateOnly);

export type AnalyticsQueryInput = Readonly<{
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
  includeSynthetic?: 'true' | 'false' | undefined;
  status?: ValidOrderStatus | undefined;
  paymentStatus?: PaymentStatusValue | undefined;
  groupBy?: TrendGranularity | undefined;
}>;

export type AnalyticsReportQueryInput = AnalyticsQueryInput &
  Readonly<{ includeInsight?: 'true' | 'false' | undefined }>;

export type AnalyticsInsightBodyInput = Readonly<{
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
  includeSynthetic?: boolean | undefined;
  status?: ValidOrderStatus | undefined;
  paymentStatus?: PaymentStatusValue | undefined;
}>;

export type AnalyticsForecastIngredientsQueryInput = Readonly<{
  horizonDays?: string | undefined;
  includeSynthetic?: 'true' | 'false' | undefined;
}>;

function validateHorizonDays(value: string, helpers: Joi.CustomHelpers<string>) {
  if (!/^\d+$/.test(value)) {
    return helpers.error('number.base');
  }
  const num = Number(value);
  if (!Number.isSafeInteger(num) || num < 1 || num > 30) {
    return helpers.error('number.range');
  }
  return value;
}

export const analyticsForecastIngredientsQuerySchema: Joi.Schema<AnalyticsForecastIngredientsQueryInput> =
  Joi.object<AnalyticsForecastIngredientsQueryInput>({
    horizonDays: Joi.string().custom(validateHorizonDays).optional(),
    includeSynthetic: Joi.string().valid('true', 'false').optional(),
  }).strict();

const filterFields = {
  dateFrom: dateOnly().optional(),
  dateTo: dateOnly().optional(),
  status: Joi.string()
    .valid(...VALID_ORDER_STATUSES)
    .optional(),
  paymentStatus: Joi.string()
    .valid(...PAYMENT_STATUSES)
    .optional(),
};

const groupByField = Joi.string()
  .valid(...TREND_GRANULARITIES)
  .optional();

export const analyticsQuerySchema: Joi.Schema<AnalyticsQueryInput> =
  Joi.object<AnalyticsQueryInput>({
    ...filterFields,
    includeSynthetic: Joi.string().valid('true', 'false').optional(),
    groupBy: groupByField,
  }).strict();

export const analyticsReportQuerySchema: Joi.Schema<AnalyticsReportQueryInput> =
  Joi.object<AnalyticsReportQueryInput>({
    ...filterFields,
    includeSynthetic: Joi.string().valid('true', 'false').optional(),
    includeInsight: Joi.string().valid('true', 'false').optional(),
    groupBy: groupByField,
  }).strict();

export const analyticsInsightBodySchema: Joi.Schema<AnalyticsInsightBodyInput> =
  Joi.object<AnalyticsInsightBodyInput>({
    ...filterFields,
    includeSynthetic: Joi.boolean().strict().optional(),
  }).strict();

/**
 * Builds the service filter in Asia/Jakarta (WIB, UTC+7). dateFrom starts at
 * 00:00:00.000+07:00 and dateTo ends at 23:59:59.999+07:00 of the given day (inclusive).
 * A reversed range is rejected with 422 on `dateTo`.
 */
export function toAnalyticsFilter(
  input: AnalyticsQueryInput | AnalyticsInsightBodyInput,
): AnalyticsFilter {
  const dateFrom = input.dateFrom ? new Date(`${input.dateFrom}T00:00:00.000+07:00`) : undefined;
  const dateTo = input.dateTo ? new Date(`${input.dateTo}T23:59:59.999+07:00`) : undefined;
  if (dateFrom && dateTo && dateFrom.getTime() > dateTo.getTime()) {
    throw createValidationError(
      [{ path: 'dateTo', code: 'invalid_value', message: 'Invalid value' }],
      'dateTo must be on or after dateFrom.',
    );
  }
  const includeSynthetic =
    typeof input.includeSynthetic === 'boolean'
      ? input.includeSynthetic
      : input.includeSynthetic === 'true';
  return {
    dateFrom,
    dateTo,
    includeSynthetic,
    status: input.status,
    paymentStatus: input.paymentStatus,
    groupBy: 'groupBy' in input ? input.groupBy : undefined,
  };
}
