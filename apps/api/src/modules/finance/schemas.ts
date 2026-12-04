import Joi from 'joi';
import {
  MAX_LIMIT,
  MAX_SAFE_PAGINATION_INT,
  parseStrictSafeInteger,
} from '../../lib/pagination.js';
import type { CreateInvoiceInput, CreatePaymentInput, PaymentStatus } from './types.js';

const NON_BLANK_PATTERN = /\S/;
const ISO_DATE_PATTERN =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/;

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

function validateIsoDateString(
  value: string,
  helpers: Joi.CustomHelpers<string>,
): string | Joi.ErrorReport {
  if (!ISO_DATE_PATTERN.test(value)) {
    return helpers.error('date.format');
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return helpers.error('date.base');
  }
  return value;
}

export interface InvoiceIdParamsInput {
  readonly id: string;
}

export const invoiceIdParamsSchema: Joi.Schema<InvoiceIdParamsInput> =
  Joi.object<InvoiceIdParamsInput>({
    id: Joi.string().min(1).max(128).pattern(NON_BLANK_PATTERN).required(),
  }).strict();

export type ListInvoicesQueryInput = Readonly<{
  page?: string | undefined;
  limit?: string | undefined;
  paymentStatus?: PaymentStatus | undefined;
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
}>;

export const listInvoicesQuerySchema: Joi.Schema<ListInvoicesQueryInput> =
  Joi.object<ListInvoicesQueryInput>({
    page: Joi.string().custom(validatePageQueryParam).optional(),
    limit: Joi.string().custom(validateLimitQueryParam).optional(),
    paymentStatus: Joi.string().valid('UNPAID', 'PARTIALLY_PAID', 'PAID').optional(),
    dateFrom: Joi.string().custom(validateIsoDateString).optional(),
    dateTo: Joi.string().custom(validateIsoDateString).optional(),
  }).strict();

export const createInvoiceBodySchema: Joi.Schema<CreateInvoiceInput> =
  Joi.object<CreateInvoiceInput>({
    orderId: Joi.string().min(1).max(128).pattern(NON_BLANK_PATTERN).required(),
    minDpPercentage: Joi.number().greater(0).max(1).precision(2).optional(),
    dueDate: Joi.string().custom(validateIsoDateString).allow(null).optional(),
  }).strict();

export const createPaymentBodySchema: Joi.Schema<CreatePaymentInput> =
  Joi.object<CreatePaymentInput>({
    invoiceId: Joi.string().min(1).max(128).pattern(NON_BLANK_PATTERN).required(),
    paymentType: Joi.string().valid('DOWN_PAYMENT', 'FINAL_PAYMENT').required(),
    amount: Joi.number().integer().positive().max(Number.MAX_SAFE_INTEGER).required(),
    method: Joi.string().min(1).max(64).pattern(NON_BLANK_PATTERN).required(),
    paidAt: Joi.string().custom(validateIsoDateString).optional(),
    notes: Joi.string().max(500).allow(null, '').optional(),
    receiptUrl: Joi.string()
      .uri({ scheme: ['http', 'https'] })
      .max(500)
      .allow(null)
      .optional(),
    allowBelowMinDp: Joi.boolean().optional(),
    overrideReason: Joi.when('allowBelowMinDp', {
      is: true,
      then: Joi.string().min(3).max(500).pattern(NON_BLANK_PATTERN).required(),
      otherwise: Joi.string().max(500).optional(),
    }),
  }).strict();
