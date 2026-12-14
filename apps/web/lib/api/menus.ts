import type { ApiSuccess, PaginationMeta } from '@smart-catering/types';
import { apiClient } from './client';

export interface MenuRecipeItemDto {
  readonly id: string;
  readonly ingredientId: string;
  readonly name: string;
  readonly quantityPerPortion: number;
  readonly baseUnit: string;
  readonly shoppingUnit: string | null;
  readonly conversionFactor: number | null;
  readonly notes: string | null;
}

export interface MenuDto {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly price: number;
  readonly description: string | null;
  readonly isActive: boolean;
  readonly hasRecipe: boolean;
  readonly recipeCount: number;
  readonly isConfirmedByPic?: boolean;
  readonly recipeItems: readonly MenuRecipeItemDto[];
  readonly createdAt?: string;
  readonly updatedAt?: string;
}

export interface CalculatedIngredientDto {
  readonly ingredientId: string;
  readonly name: string;
  readonly baseAmount: number;
  readonly baseUnit: string;
  readonly displayAmount: number;
  readonly displayUnit: string;
}

export interface MenuCalculationWarningDto {
  readonly menuId?: string;
  readonly menuName?: string;
  readonly message: string;
}

export interface CalculateIngredientsSummaryDto {
  readonly totalPortions: number;
  readonly uniqueIngredientsCount: number;
}

export interface CalculateIngredientsResultDto {
  readonly ingredients: readonly CalculatedIngredientDto[];
  readonly warnings: readonly MenuCalculationWarningDto[];
  readonly summary: CalculateIngredientsSummaryDto;
}

export interface ListMenusParams {
  readonly page?: number;
  readonly limit?: number;
  readonly search?: string;
  readonly category?: string;
  readonly isActive?: boolean;
  readonly hasRecipe?: boolean;
}

export interface CreateMenuPayload {
  readonly name: string;
  readonly category: string;
  readonly price: number;
  readonly description?: string | null;
  readonly isActive?: boolean;
}

export interface UpdateMenuPayload {
  readonly name?: string;
  readonly category?: string;
  readonly price?: number;
  readonly description?: string | null;
  readonly isActive?: boolean;
  /** ADMIN only. Marks the current recipe as verified by the PIC; resets when the recipe changes. */
  readonly isConfirmedByPic?: boolean;
}

export interface UpsertRecipeItemPayload {
  readonly ingredientId?: string;
  readonly name: string;
  readonly quantityPerPortion: number;
  readonly baseUnit: string;
  readonly shoppingUnit?: string | null;
  readonly conversionFactor?: number | null;
  readonly notes?: string | null;
}

export interface CalculateIngredientItemPayload {
  readonly menuId: string;
  readonly portion: number;
}

export interface PaginatedResult<TItem> {
  readonly items: readonly TItem[];
  readonly pagination: PaginationMeta;
}

interface RawRecipeItem {
  readonly id?: string;
  readonly ingredientId?: string;
  readonly name?: string;
  readonly ingredientName?: string;
  readonly quantityPerPortion?: number | string;
  readonly baseUnit?: string;
  readonly shoppingUnit?: string | null;
  readonly conversionFactor?: number | null;
  readonly notes?: string | null;
  readonly ingredient?: {
    readonly id?: string;
    readonly name?: string;
    readonly baseUnit?: string;
    readonly shoppingUnit?: string | null;
    readonly conversionFactor?: number | null;
  };
}

interface RawMenu {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly price: number | string;
  readonly description?: string | null;
  readonly isActive?: boolean;
  readonly hasRecipe?: boolean;
  readonly recipeCount?: number;
  readonly isConfirmedByPic?: boolean;
  readonly recipeItems?: readonly RawRecipeItem[];
  readonly recipe?: readonly RawRecipeItem[];
  readonly createdAt?: string;
  readonly updatedAt?: string;
}

interface RawCalculateResponse {
  readonly ingredients?: readonly CalculatedIngredientDto[];
  readonly warnings?: readonly (string | MenuCalculationWarningDto)[];
  readonly summary?: Partial<CalculateIngredientsSummaryDto>;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function normalizeMenuRecipeItem(raw: RawRecipeItem, index: number): MenuRecipeItemDto {
  const ingredient = raw.ingredient;
  const ingredientId = raw.ingredientId ?? ingredient?.id ?? `ing-${index + 1}`;
  const name = raw.name ?? raw.ingredientName ?? ingredient?.name ?? 'Bahan Tanpa Nama';
  const baseUnit = raw.baseUnit ?? ingredient?.baseUnit ?? 'gram';
  const shoppingUnit = raw.shoppingUnit ?? ingredient?.shoppingUnit ?? null;
  const rawFactor = raw.conversionFactor ?? ingredient?.conversionFactor;
  const conversionFactor =
    rawFactor !== undefined && rawFactor !== null && Number.isFinite(Number(rawFactor))
      ? Number(rawFactor)
      : null;

  return {
    id: raw.id ?? `rec-${ingredientId}-${index}`,
    ingredientId,
    name,
    quantityPerPortion: toFiniteNumber(raw.quantityPerPortion, 0),
    baseUnit,
    shoppingUnit,
    conversionFactor,
    notes: raw.notes ?? null,
  };
}

export function normalizeMenuDto(raw: RawMenu): MenuDto {
  const rawRecipes = Array.isArray(raw.recipeItems)
    ? raw.recipeItems
    : Array.isArray(raw.recipe)
      ? raw.recipe
      : [];
  const recipeItems = rawRecipes.map((item, idx) => normalizeMenuRecipeItem(item, idx));
  const recipeCount = typeof raw.recipeCount === 'number' ? raw.recipeCount : recipeItems.length;
  const hasRecipe =
    typeof raw.hasRecipe === 'boolean' ? raw.hasRecipe : recipeCount > 0 || recipeItems.length > 0;

  return {
    id: raw.id,
    name: raw.name,
    category: raw.category,
    price: toFiniteNumber(raw.price, 0),
    description: raw.description ?? null,
    isActive: raw.isActive ?? true,
    hasRecipe,
    recipeCount,
    ...(typeof raw.isConfirmedByPic === 'boolean'
      ? { isConfirmedByPic: raw.isConfirmedByPic }
      : {}),
    recipeItems,
    ...(raw.createdAt ? { createdAt: raw.createdAt } : {}),
    ...(raw.updatedAt ? { updatedAt: raw.updatedAt } : {}),
  };
}

export function normalizeCalculationWarnings(
  rawWarnings: readonly (string | MenuCalculationWarningDto)[] | undefined,
): readonly MenuCalculationWarningDto[] {
  if (!Array.isArray(rawWarnings)) {
    return [];
  }
  return rawWarnings
    .map((entry): MenuCalculationWarningDto | null => {
      if (typeof entry === 'string') {
        const trimmed = entry.trim();
        return trimmed ? { message: trimmed } : null;
      }
      if (entry && typeof entry.message === 'string' && entry.message.trim()) {
        return {
          ...(entry.menuId ? { menuId: entry.menuId } : {}),
          ...(entry.menuName ? { menuName: entry.menuName } : {}),
          message: entry.message.trim(),
        };
      }
      return null;
    })
    .filter((entry): entry is MenuCalculationWarningDto => entry !== null);
}

export async function listMenus(params: ListMenusParams = {}): Promise<PaginatedResult<MenuDto>> {
  const query: Record<string, string | number> = {};
  if (params.page !== undefined) query.page = params.page;
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.search?.trim()) query.search = params.search.trim();
  if (params.category?.trim()) query.category = params.category.trim();
  if (params.isActive !== undefined) query.isActive = String(params.isActive);
  if (params.hasRecipe !== undefined) query.hasRecipe = String(params.hasRecipe);

  const response = await apiClient.get<ApiSuccess<readonly RawMenu[]>>('/v1/menus', {
    params: query,
  });

  const items = response.data.data.map(normalizeMenuDto);
  const pagination: PaginationMeta = response.data.meta.pagination ?? {
    page: params.page ?? 1,
    limit: params.limit ?? Math.max(items.length, 1),
    total: items.length,
    totalPages: 1,
  };

  return { items, pagination };
}

export async function getMenuById(menuId: string): Promise<MenuDto> {
  const response = await apiClient.get<ApiSuccess<RawMenu>>(
    `/v1/menus/${encodeURIComponent(menuId)}`,
  );
  return normalizeMenuDto(response.data.data);
}

export async function createMenu(payload: CreateMenuPayload): Promise<MenuDto> {
  const response = await apiClient.post<ApiSuccess<RawMenu>>('/v1/menus', {
    name: payload.name.trim(),
    category: payload.category.trim(),
    price: Math.round(payload.price),
    description: payload.description?.trim() ? payload.description.trim() : null,
    isActive: payload.isActive ?? true,
  });
  return normalizeMenuDto(response.data.data);
}

export async function updateMenu(menuId: string, payload: UpdateMenuPayload): Promise<MenuDto> {
  const body: Record<string, unknown> = {};
  if (payload.name !== undefined) body.name = payload.name.trim();
  if (payload.category !== undefined) body.category = payload.category.trim();
  if (payload.price !== undefined) body.price = Math.round(payload.price);
  if (payload.description !== undefined) {
    body.description = payload.description?.trim() ? payload.description.trim() : null;
  }
  if (payload.isActive !== undefined) body.isActive = payload.isActive;
  if (payload.isConfirmedByPic !== undefined) body.isConfirmedByPic = payload.isConfirmedByPic;

  const response = await apiClient.patch<ApiSuccess<RawMenu>>(
    `/v1/menus/${encodeURIComponent(menuId)}`,
    body,
  );
  return normalizeMenuDto(response.data.data);
}

export async function updateMenuRecipe(
  menuId: string,
  items: readonly UpsertRecipeItemPayload[],
): Promise<MenuDto> {
  const response = await apiClient.put<ApiSuccess<RawMenu>>(
    `/v1/menus/${encodeURIComponent(menuId)}/recipe`,
    {
      items: items.map((item) => ({
        ...(item.ingredientId ? { ingredientId: item.ingredientId } : {}),
        name: item.name.trim(),
        quantityPerPortion: item.quantityPerPortion,
        baseUnit: item.baseUnit.trim(),
        shoppingUnit: item.shoppingUnit?.trim() ? item.shoppingUnit.trim() : null,
        conversionFactor:
          item.conversionFactor !== undefined && item.conversionFactor !== null
            ? item.conversionFactor
            : null,
        notes: item.notes?.trim() ? item.notes.trim() : null,
      })),
    },
  );
  return normalizeMenuDto(response.data.data);
}

export async function calculateMenuIngredients(
  items: readonly CalculateIngredientItemPayload[],
): Promise<CalculateIngredientsResultDto> {
  const response = await apiClient.post<ApiSuccess<RawCalculateResponse>>(
    '/v1/menus/calculate-ingredients',
    {
      items: items.map((item) => ({
        menuId: item.menuId,
        portion: item.portion,
      })),
    },
  );

  const data = response.data.data;
  const ingredients = Array.isArray(data.ingredients) ? data.ingredients : [];
  const warnings = normalizeCalculationWarnings(data.warnings);
  const totalPortions =
    typeof data.summary?.totalPortions === 'number'
      ? data.summary.totalPortions
      : items.reduce((acc, item) => acc + item.portion, 0);
  const uniqueIngredientsCount =
    typeof data.summary?.uniqueIngredientsCount === 'number'
      ? data.summary.uniqueIngredientsCount
      : ingredients.length;

  return {
    ingredients,
    warnings,
    summary: {
      totalPortions,
      uniqueIngredientsCount,
    },
  };
}
