import Joi from 'joi';
import { parseStrictSafeInteger } from '../../lib/pagination.js';
import {
  COMPLAINT_CATEGORY_VALUES,
  COMPLAINT_CHANNEL_VALUES,
  COMPLAINT_STATUS_VALUES,
  type ComplaintCategoryValue,
  type ComplaintChannelValue,
  type ComplaintStatusValue,
} from './types.js';

export const DEFAULT_COMPLAINTS_LIMIT = 10;
export const MAX_COMPLAINTS_LIMIT = 30;
const NON_BLANK_PATTERN = /\S/;

function createBoundedLimitValidator(maxLimit: number) {
  return (value: string, helpers: Joi.CustomHelpers<string>): string | Joi.ErrorReport => {
    const parsed = parseStrictSafeInteger(value);
    if (parsed === null || parsed < 1 || parsed > maxLimit) {
      return helpers.error('number.max', { limit: maxLimit });
    }
    return value;
  };
}

export type CreateComplaintBodyInput = Readonly<{
  idempotencyKey: string;
  customerName: string;
  customerPhone?: string | null | undefined;
  orderId?: string | null | undefined;
  orderNumber?: string | null | undefined;
  channel?: ComplaintChannelValue | undefined;
  category?: ComplaintCategoryValue | undefined;
  summary: string;
  sentiment?: 'positive' | 'negative' | 'POSITIVE' | 'NEGATIVE' | null | undefined;
  needsAttention?: boolean | undefined;
  isSynthetic?: boolean | undefined;
}>;

export const createComplaintBodySchema: Joi.Schema<CreateComplaintBodyInput> =
  Joi.object<CreateComplaintBodyInput>({
    idempotencyKey: Joi.string().min(8).max(128).pattern(NON_BLANK_PATTERN).required(),
    customerName: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).required(),
    customerPhone: Joi.string().max(32).allow(null, '').optional(),
    orderId: Joi.string().max(64).allow(null, '').optional(),
    orderNumber: Joi.string().max(64).allow(null, '').optional(),
    channel: Joi.string()
      .valid(...COMPLAINT_CHANNEL_VALUES)
      .optional(),
    category: Joi.string()
      .valid(...COMPLAINT_CATEGORY_VALUES)
      .optional(),
    summary: Joi.string().min(5).max(2000).pattern(NON_BLANK_PATTERN).required(),
    sentiment: Joi.string()
      .valid('positive', 'negative', 'POSITIVE', 'NEGATIVE')
      .allow(null)
      .optional(),
    needsAttention: Joi.boolean().optional(),
    isSynthetic: Joi.boolean().optional(),
  }).strict();

export type ListComplaintsQueryInput = Readonly<{
  ticketNumber?: string | undefined;
  status?: ComplaintStatusValue | undefined;
  category?: ComplaintCategoryValue | undefined;
  limit?: string | undefined;
}>;

export const listComplaintsQuerySchema: Joi.Schema<ListComplaintsQueryInput> =
  Joi.object<ListComplaintsQueryInput>({
    ticketNumber: Joi.string().min(1).max(64).pattern(NON_BLANK_PATTERN).optional(),
    status: Joi.string()
      .valid(...COMPLAINT_STATUS_VALUES)
      .optional(),
    category: Joi.string()
      .valid(...COMPLAINT_CATEGORY_VALUES)
      .optional(),
    limit: Joi.string().custom(createBoundedLimitValidator(MAX_COMPLAINTS_LIMIT)).optional(),
  }).strict();

export type AdminListComplaintsQueryInput = Readonly<{
  status?: ComplaintStatusValue | undefined;
  category?: ComplaintCategoryValue | undefined;
  needsAttention?: 'true' | 'false' | undefined;
  includeSynthetic?: 'true' | 'false' | undefined;
  search?: string | undefined;
  page?: string | undefined;
  limit?: string | undefined;
}>;

export const adminListComplaintsQuerySchema: Joi.Schema<AdminListComplaintsQueryInput> =
  Joi.object<AdminListComplaintsQueryInput>({
    status: Joi.string()
      .valid(...COMPLAINT_STATUS_VALUES)
      .optional(),
    category: Joi.string()
      .valid(...COMPLAINT_CATEGORY_VALUES)
      .optional(),
    needsAttention: Joi.string().valid('true', 'false').optional(),
    includeSynthetic: Joi.string().valid('true', 'false').optional(),
    search: Joi.string().max(120).allow('').optional(),
    page: Joi.string().custom(createBoundedLimitValidator(1000)).optional(),
    limit: Joi.string().custom(createBoundedLimitValidator(50)).optional(),
  }).strict();

export type ComplaintIdParams = Readonly<{
  id: string;
}>;

export const complaintIdParamsSchema: Joi.Schema<ComplaintIdParams> = Joi.object<ComplaintIdParams>(
  {
    id: Joi.string().min(1).max(64).pattern(NON_BLANK_PATTERN).required(),
  },
).strict();

export type UpdateComplaintBodyInput = Readonly<{
  status?: ComplaintStatusValue | undefined;
  needsAttention?: boolean | undefined;
}>;

export const updateComplaintBodySchema: Joi.Schema<UpdateComplaintBodyInput> =
  Joi.object<UpdateComplaintBodyInput>({
    status: Joi.string()
      .valid(...COMPLAINT_STATUS_VALUES)
      .optional(),
    needsAttention: Joi.boolean().optional(),
  })
    .min(1)
    .strict();
