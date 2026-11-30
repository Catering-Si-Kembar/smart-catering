import Joi from 'joi';
import type { CreateUserInput, LoginInput, UserRole } from './types.js';

const USERNAME_PATTERN = /^[a-zA-Z0-9._-]+$/;
const WHATSAPP_PATTERN = /^\+?[0-9]{8,20}$/;
const NON_BLANK_PATTERN = /\S/;
const DECIMAL_DIGITS_PATTERN = /^[0-9]+$/;

export const loginBodySchema: Joi.Schema<LoginInput> = Joi.object<LoginInput>({
  username: Joi.string().min(1).max(64).pattern(NON_BLANK_PATTERN).required(),
  password: Joi.string().min(1).max(1024).required(),
}).strict();

export const createUserBodySchema: Joi.Schema<CreateUserInput> = Joi.object<CreateUserInput>({
  username: Joi.string().min(3).max(64).pattern(USERNAME_PATTERN).required(),
  password: Joi.string().min(8).max(1024).required(),
  name: Joi.string().min(1).max(120).pattern(NON_BLANK_PATTERN).required(),
  role: Joi.string().valid('ADMIN', 'STAFF').optional(),
  whatsappNumber: Joi.string().pattern(WHATSAPP_PATTERN).allow(null).optional(),
  isActive: Joi.boolean().optional(),
}).strict();

export type ListUsersQueryInput = Readonly<{
  page?: string | undefined;
  limit?: string | undefined;
  role?: UserRole | undefined;
  isActive?: 'true' | 'false' | undefined;
  search?: string | undefined;
}>;

export const listUsersQuerySchema: Joi.Schema<ListUsersQueryInput> =
  Joi.object<ListUsersQueryInput>({
    page: Joi.string().pattern(DECIMAL_DIGITS_PATTERN).optional(),
    limit: Joi.string().pattern(DECIMAL_DIGITS_PATTERN).optional(),
    role: Joi.string().valid('ADMIN', 'STAFF').optional(),
    isActive: Joi.string().valid('true', 'false').optional(),
    search: Joi.string().min(1).max(100).pattern(NON_BLANK_PATTERN).optional(),
  }).strict();
