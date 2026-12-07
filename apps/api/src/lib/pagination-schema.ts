import Joi from 'joi';
import { MAX_LIMIT, MAX_SAFE_PAGINATION_INT, parseStrictSafeInteger } from './pagination.js';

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

/** Joi keys for `page` / `limit` query strings (strict, no type coercion). */
export const paginationQueryKeys = {
  page: Joi.string().custom(validatePageQueryParam).optional(),
  limit: Joi.string().custom(validateLimitQueryParam).optional(),
} as const;
