import Joi from 'joi';
import {
  MAX_LIMIT,
  MAX_SAFE_PAGINATION_INT,
  parseStrictSafeInteger,
} from '../../lib/pagination.js';
import type { CreateUserInput, LoginInput, UpdateUserInput, UserRole } from './types.js';

const MAX_PASSWORD_UTF8_BYTES = 1024;
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]+$/;
const WHATSAPP_PATTERN = /^\+?[0-9]{8,20}$/;
const NON_BLANK_PATTERN = /\S/;

function validatePasswordUtf8Bytes(
  value: string,
  helpers: Joi.CustomHelpers<string>,
): string | Joi.ErrorReport {
  if (Buffer.byteLength(value, 'utf8') > MAX_PASSWORD_UTF8_BYTES) {
    return helpers.error('string.max', { limit: MAX_PASSWORD_UTF8_BYTES });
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

export const loginBodySchema: Joi.Schema<LoginInput> = Joi.object<LoginInput>({
  username: Joi.string().min(1).max(64).pattern(NON_BLANK_PATTERN).required(),
  password: Joi.string().min(1).custom(validatePasswordUtf8Bytes).required(),
}).strict();

export const createUserBodySchema: Joi.Schema<CreateUserInput> = Joi.object<CreateUserInput>({
  username: Joi.string().min(3).max(64).pattern(USERNAME_PATTERN).required(),
  password: Joi.string().min(8).custom(validatePasswordUtf8Bytes).required(),
  name: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).required(),
  role: Joi.string().valid('ADMIN', 'STAFF').optional(),
  whatsappNumber: Joi.string().pattern(WHATSAPP_PATTERN).allow(null).optional(),
  isActive: Joi.boolean().optional(),
}).strict();

export type UserIdParams = Readonly<{
  id: string;
}>;

export const userIdParamsSchema: Joi.Schema<UserIdParams> = Joi.object<UserIdParams>({
  id: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).required(),
}).strict();

export const updateUserBodySchema: Joi.Schema<UpdateUserInput> = Joi.object<UpdateUserInput>({
  name: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).optional(),
  role: Joi.string().valid('ADMIN', 'STAFF').optional(),
  whatsappNumber: Joi.string().pattern(WHATSAPP_PATTERN).allow(null).optional(),
  isActive: Joi.boolean().optional(),
})
  .min(1)
  .strict();

export type ListUsersQueryInput = Readonly<{
  page?: string | undefined;
  limit?: string | undefined;
  role?: UserRole | undefined;
  isActive?: 'true' | 'false' | undefined;
  hasWhatsapp?: 'true' | 'false' | undefined;
  search?: string | undefined;
}>;

export const listUsersQuerySchema: Joi.Schema<ListUsersQueryInput> =
  Joi.object<ListUsersQueryInput>({
    page: Joi.string().custom(validatePageQueryParam).optional(),
    limit: Joi.string().custom(validateLimitQueryParam).optional(),
    role: Joi.string().valid('ADMIN', 'STAFF').optional(),
    isActive: Joi.string().valid('true', 'false').optional(),
    hasWhatsapp: Joi.string().valid('true', 'false').optional(),
    search: Joi.string().min(1).max(100).pattern(NON_BLANK_PATTERN).optional(),
  }).strict();
