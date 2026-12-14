import type { PaginationMeta } from '@smart-catering/types';

export interface MenuIngredientRecord {
  readonly id: string;
  readonly name: string;
  readonly baseUnit: string;
  readonly shoppingUnit: string | null;
  readonly conversionFactor: number | null;
  readonly notes?: string | null | undefined;
}

export interface MenuRecipeItemRecord {
  readonly id: string;
  readonly menuId: string;
  readonly ingredientId: string;
  readonly quantityPerPortion: number | string | { toString(): string };
  readonly notes: string | null;
  readonly ingredient: MenuIngredientRecord;
}

export interface MenuRecord {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly price: number;
  readonly description: string | null;
  readonly isActive: boolean;
  readonly recipeConfirmedByPic: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly recipeItems: readonly MenuRecipeItemRecord[];
}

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
  readonly isConfirmedByPic: boolean;
  readonly recipeItems: readonly MenuRecipeItemDto[];
  readonly createdAt: string;
  readonly updatedAt: string;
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
  readonly menuId: string;
  readonly menuName: string;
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

export interface ListMenusFilter {
  readonly search?: string | undefined;
  readonly category?: string | undefined;
  readonly isActive?: boolean | undefined;
  readonly hasRecipe?: boolean | undefined;
}

export interface ListMenusRepoQuery extends ListMenusFilter {
  readonly offset: number;
  readonly limit: number;
}

export interface ListMenusRepoResult {
  readonly items: readonly MenuRecord[];
  readonly total: number;
}

export interface PaginatedMenusResult {
  readonly items: readonly MenuDto[];
  readonly pagination: PaginationMeta;
}

export interface CreateMenuInput {
  readonly name: string;
  readonly category: string;
  readonly price: number;
  readonly description?: string | null | undefined;
  readonly isActive?: boolean | undefined;
}

export interface UpdateMenuInput {
  readonly name?: string | undefined;
  readonly category?: string | undefined;
  readonly price?: number | undefined;
  readonly description?: string | null | undefined;
  readonly isActive?: boolean | undefined;
  readonly isConfirmedByPic?: boolean | undefined;
}

export interface UpsertRecipeItemInput {
  readonly ingredientId?: string | undefined;
  readonly name: string;
  readonly quantityPerPortion: number;
  readonly baseUnit: string;
  readonly shoppingUnit?: string | null | undefined;
  readonly conversionFactor?: number | null | undefined;
  readonly notes?: string | null | undefined;
}

export interface UpsertMenuRecipeInput {
  readonly items: readonly UpsertRecipeItemInput[];
}

export interface CalculateIngredientItemInput {
  readonly menuId: string;
  readonly portion: number;
}

export interface CalculateIngredientsInput {
  readonly items: readonly CalculateIngredientItemInput[];
}

export interface MenusRepository {
  listMenus(query: ListMenusRepoQuery): Promise<ListMenusRepoResult>;
  findMenuById(menuId: string): Promise<MenuRecord | null>;
  findMenusByIds(menuIds: readonly string[]): Promise<readonly MenuRecord[]>;
  createMenu(input: CreateMenuInput): Promise<MenuRecord>;
  updateMenu(menuId: string, input: UpdateMenuInput): Promise<MenuRecord | null>;
  replaceMenuRecipe(
    menuId: string,
    items: readonly UpsertRecipeItemInput[],
  ): Promise<MenuRecord | null>;
}
