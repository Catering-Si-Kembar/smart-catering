import Joi from 'joi';
import {
  MAX_LIMIT,
  MAX_SAFE_PAGINATION_INT,
  parseStrictSafeInteger,
} from '../../lib/pagination.js';
import {
  ORDER_STATUSES,
  type CreateOrderInput,
  type OrderItemInput,
  type OrderSortBy,
  type OrderStatus,
  type SortOrder,
  type UpdateOrderInput,
  type UpdateOrderStatusInput,
} from './types.js';

const NON_BLANK_PATTERN = /\S/;
const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const PHONE_PATTERN = /^\+?[0-9]{8,20}$/;
export const EVENT_TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

const MAX_PORTION_PER_ITEM = 100_000;
const MAX_ITEMS_PER_ORDER = 100;

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function isValidIsoDateTimeString(value: string): boolean {
  const match = ISO_DATETIME_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] !== undefined ? Number(match[6]) : 0;

  if (!isValidCalendarDate(year, month, day)) {
    return false;
  }
  if (hour > 23 || minute > 59 || second > 59) {
    return false;
  }

  return Number.isFinite(Date.parse(value));
}

export function isValidDateOnlyString(value: string): boolean {
  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  return isValidCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

export function parseQueryDateBoundary(raw: string, boundary: 'start' | 'end'): Date | null {
  const trimmed = raw.trim();
  if (isValidDateOnlyString(trimmed)) {
    const suffix = boundary === 'start' ? 'T00:00:00.000Z' : 'T23:59:59.999Z';
    return new Date(`${trimmed}${suffix}`);
  }
  if (isValidIsoDateTimeString(trimmed)) {
    return new Date(trimmed);
  }
  return null;
}

function validateIsoDateTime(
  value: string,
  helpers: Joi.CustomHelpers<string>,
): string | Joi.ErrorReport {
  if (!isValidIsoDateTimeString(value)) {
    return helpers.error('string.isoDate');
  }
  return value;
}

function validateQueryDateParam(
  value: string,
  helpers: Joi.CustomHelpers<string>,
): string | Joi.ErrorReport {
  if (!isValidDateOnlyString(value) && !isValidIsoDateTimeString(value)) {
    return helpers.error('string.isoDate');
  }
  return value;
}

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

export type OrderIdParamsInput = Readonly<{
  id: string;
}>;

export const orderIdParamsSchema: Joi.Schema<OrderIdParamsInput> = Joi.object<OrderIdParamsInput>({
  id: Joi.string().min(1).max(64).pattern(ID_PATTERN).required(),
}).strict();

export type ListOrdersQueryInput = Readonly<{
  page?: string | undefined;
  limit?: string | undefined;
  status?: OrderStatus | undefined;
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
  search?: string | undefined;
  sortBy?: OrderSortBy | undefined;
  sortOrder?: SortOrder | undefined;
}>;

export const listOrdersQuerySchema: Joi.Schema<ListOrdersQueryInput> =
  Joi.object<ListOrdersQueryInput>({
    page: Joi.string().custom(validatePageQueryParam).optional(),
    limit: Joi.string().custom(validateLimitQueryParam).optional(),
    status: Joi.string()
      .valid(...ORDER_STATUSES)
      .optional(),
    dateFrom: Joi.string().custom(validateQueryDateParam).optional(),
    dateTo: Joi.string().custom(validateQueryDateParam).optional(),
    search: Joi.string().min(1).max(100).pattern(NON_BLANK_PATTERN).optional(),
    sortBy: Joi.string().valid('eventDate', 'createdAt', 'updatedAt', 'orderNumber').optional(),
    sortOrder: Joi.string().valid('asc', 'desc').optional(),
  }).strict();

export type OrderScheduleQueryInput = Readonly<{
  page?: string | undefined;
  limit?: string | undefined;
  status?: OrderStatus | undefined;
  includeCancelled?: 'true' | 'false' | undefined;
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
  search?: string | undefined;
}>;

export const orderScheduleQuerySchema: Joi.Schema<OrderScheduleQueryInput> =
  Joi.object<OrderScheduleQueryInput>({
    page: Joi.string().custom(validatePageQueryParam).optional(),
    limit: Joi.string().custom(validateLimitQueryParam).optional(),
    status: Joi.string()
      .valid(...ORDER_STATUSES)
      .optional(),
    includeCancelled: Joi.string().valid('true', 'false').optional(),
    dateFrom: Joi.string().custom(validateQueryDateParam).optional(),
    dateTo: Joi.string().custom(validateQueryDateParam).optional(),
    search: Joi.string().min(1).max(100).pattern(NON_BLANK_PATTERN).optional(),
  }).strict();

const catalogOrderItemSchema = Joi.object({
  menuId: Joi.string().min(1).max(64).pattern(ID_PATTERN).required(),
  portion: Joi.number().integer().min(1).max(MAX_PORTION_PER_ITEM).required(),
  notes: Joi.string().max(500).allow(null, '').optional(),
}).strict();

const manualOrderItemSchema = Joi.object({
  menuId: Joi.valid(null).optional(),
  menuName: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).required(),
  unitPrice: Joi.number().integer().min(0).max(2_147_483_647).required(),
  portion: Joi.number().integer().min(1).max(MAX_PORTION_PER_ITEM).required(),
  notes: Joi.string().max(500).allow(null, '').optional(),
}).strict();

const orderItemInputSchema: Joi.Schema<OrderItemInput> = Joi.alternatives().try(
  catalogOrderItemSchema,
  manualOrderItemSchema,
) as Joi.Schema<OrderItemInput>;

export const createOrderBodySchema: Joi.Schema<CreateOrderInput> = Joi.object<CreateOrderInput>({
  customerId: Joi.string().min(1).max(64).pattern(ID_PATTERN).allow(null).optional(),
  customerName: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).required(),
  customerPhone: Joi.string().pattern(PHONE_PATTERN).allow(null).optional(),
  eventDate: Joi.string().custom(validateIsoDateTime).required(),
  eventTime: Joi.string().pattern(EVENT_TIME_PATTERN).optional(),
  deliveryAddress: Joi.string().min(1).max(500).pattern(NON_BLANK_PATTERN).required(),
  notes: Joi.string().max(1000).allow(null, '').optional(),
  items: Joi.array().items(orderItemInputSchema).min(1).max(MAX_ITEMS_PER_ORDER).required(),
}).strict();

export const updateOrderBodySchema: Joi.Schema<UpdateOrderInput> = Joi.object<UpdateOrderInput>({
  customerId: Joi.string().min(1).max(64).pattern(ID_PATTERN).allow(null).optional(),
  customerName: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).optional(),
  customerPhone: Joi.string().pattern(PHONE_PATTERN).allow(null).optional(),
  eventDate: Joi.string().custom(validateIsoDateTime).optional(),
  eventTime: Joi.string().pattern(EVENT_TIME_PATTERN).optional(),
  deliveryAddress: Joi.string().min(1).max(500).pattern(NON_BLANK_PATTERN).optional(),
  notes: Joi.string().max(1000).allow(null, '').optional(),
  items: Joi.array().items(orderItemInputSchema).min(1).max(MAX_ITEMS_PER_ORDER).optional(),
})
  .min(1)
  .strict();

export const updateOrderStatusBodySchema: Joi.Schema<UpdateOrderStatusInput> =
  Joi.object<UpdateOrderStatusInput>({
    status: Joi.string()
      .valid(...ORDER_STATUSES)
      .required(),
    allowWithoutDp: Joi.boolean().optional(),
    reason: Joi.string().min(3).max(500).pattern(NON_BLANK_PATTERN).optional(),
  }).strict();
