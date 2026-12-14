import Joi from 'joi';
import {
  MAX_LIMIT,
  MAX_SAFE_PAGINATION_INT,
  parseStrictSafeInteger,
} from '../../lib/pagination.js';
import type {
  CalculateIngredientItemInput,
  CalculateIngredientsInput,
  CreateMenuInput,
  UpdateMenuInput,
  UpsertMenuRecipeInput,
  UpsertRecipeItemInput,
} from './types.js';

const NON_BLANK_PATTERN = /\S/;
const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const MAX_MENU_PRICE = 100_000_000;
const MAX_PORTION_PER_ITEM = 100_000;
const MAX_CALCULATION_ITEMS = 100;
const MAX_RECIPE_ITEMS = 100;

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

export interface MenuIdParamsInput {
  readonly id: string;
}

export interface ListMenusQueryInput {
  readonly page?: string | undefined;
  readonly limit?: string | undefined;
  readonly search?: string | undefined;
  readonly category?: string | undefined;
  readonly isActive?: 'true' | 'false' | undefined;
  readonly hasRecipe?: 'true' | 'false' | undefined;
}

export const menuIdParamsSchema: Joi.ObjectSchema<MenuIdParamsInput> = Joi.object({
  id: Joi.string().trim().min(1).max(64).pattern(ID_PATTERN).required(),
});

export const listMenusQuerySchema: Joi.ObjectSchema<ListMenusQueryInput> = Joi.object({
  page: Joi.string().custom(validatePageQueryParam).optional(),
  limit: Joi.string().custom(validateLimitQueryParam).optional(),
  search: Joi.string().trim().min(1).max(120).optional(),
  category: Joi.string().trim().min(1).max(64).optional(),
  isActive: Joi.string().valid('true', 'false').optional(),
  hasRecipe: Joi.string().valid('true', 'false').optional(),
});

export const createMenuBodySchema: Joi.ObjectSchema<CreateMenuInput> = Joi.object({
  name: Joi.string().trim().min(2).max(150).pattern(NON_BLANK_PATTERN).required(),
  category: Joi.string().trim().min(2).max(64).pattern(NON_BLANK_PATTERN).required(),
  price: Joi.number().strict().integer().min(1).max(MAX_MENU_PRICE).required(),
  description: Joi.string().trim().max(500).allow(null, '').optional(),
  isActive: Joi.boolean().strict().optional(),
});

export const updateMenuBodySchema: Joi.ObjectSchema<UpdateMenuInput> = Joi.object({
  name: Joi.string().trim().min(2).max(150).pattern(NON_BLANK_PATTERN).optional(),
  category: Joi.string().trim().min(2).max(64).pattern(NON_BLANK_PATTERN).optional(),
  price: Joi.number().strict().integer().min(1).max(MAX_MENU_PRICE).optional(),
  description: Joi.string().trim().max(500).allow(null, '').optional(),
  isActive: Joi.boolean().strict().optional(),
  isConfirmedByPic: Joi.boolean().strict().optional(),
}).min(1);

const upsertRecipeItemSchema: Joi.ObjectSchema<UpsertRecipeItemInput> = Joi.object({
  ingredientId: Joi.string().trim().min(1).max(64).pattern(ID_PATTERN).optional(),
  name: Joi.string().trim().min(1).max(120).pattern(NON_BLANK_PATTERN).required(),
  quantityPerPortion: Joi.number().strict().greater(0).max(1_000_000).precision(2).required(),
  baseUnit: Joi.string().trim().min(1).max(32).pattern(NON_BLANK_PATTERN).required(),
  shoppingUnit: Joi.string().trim().min(1).max(32).allow(null, '').optional(),
  conversionFactor: Joi.number().strict().integer().min(1).max(1_000_000).allow(null).optional(),
  notes: Joi.string().trim().max(300).allow(null, '').optional(),
}).custom((item: UpsertRecipeItemInput, helpers) => {
  const hasShoppingUnit =
    typeof item.shoppingUnit === 'string' && item.shoppingUnit.trim().length > 0;
  const hasConversionFactor = item.conversionFactor !== undefined && item.conversionFactor !== null;
  if (hasShoppingUnit && !hasConversionFactor) {
    return helpers.error('any.invalid', {
      message: 'conversionFactor is required when shoppingUnit is provided',
    });
  }
  return item;
});

export const upsertMenuRecipeBodySchema: Joi.ObjectSchema<UpsertMenuRecipeInput> = Joi.object({
  items: Joi.array().items(upsertRecipeItemSchema).min(0).max(MAX_RECIPE_ITEMS).required(),
});

const calculateIngredientItemSchema: Joi.ObjectSchema<CalculateIngredientItemInput> = Joi.object({
  menuId: Joi.string().trim().min(1).max(64).pattern(ID_PATTERN).required(),
  portion: Joi.number().strict().integer().min(1).max(MAX_PORTION_PER_ITEM).required(),
});

export const calculateIngredientsBodySchema: Joi.ObjectSchema<CalculateIngredientsInput> =
  Joi.object({
    items: Joi.array()
      .items(calculateIngredientItemSchema)
      .min(1)
      .max(MAX_CALCULATION_ITEMS)
      .required(),
  });
