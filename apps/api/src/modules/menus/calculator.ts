import type {
  CalculatedIngredientDto,
  CalculateIngredientItemInput,
  CalculateIngredientsResultDto,
  MenuCalculationWarningDto,
  MenuIngredientRecord,
  MenuRecipeItemRecord,
} from './types.js';

export interface CalculableMenuRecord {
  readonly id: string;
  readonly name: string;
  readonly recipeItems: readonly Pick<MenuRecipeItemRecord, 'quantityPerPortion' | 'ingredient'>[];
}

interface AggregatedMenuPortion {
  readonly menuId: string;
  totalPortion: number;
}

interface AccumulatedIngredient {
  readonly ingredient: MenuIngredientRecord;
  totalHundredths: number;
}

function roundDisplayAmount(value: number): number {
  return Number(value.toFixed(6));
}

export interface DisplayConversionOptions {
  readonly autoMetricFallback?: boolean | undefined;
}

export function resolveIngredientDisplayConversion(
  baseAmount: number,
  ingredient: Pick<MenuIngredientRecord, 'baseUnit' | 'shoppingUnit' | 'conversionFactor'>,
  options: DisplayConversionOptions = {},
): Readonly<{ displayAmount: number; displayUnit: string }> {
  const configuredShoppingUnit = ingredient.shoppingUnit?.trim() ?? '';
  const configuredFactor = ingredient.conversionFactor;

  if (
    configuredShoppingUnit.length > 0 &&
    configuredFactor !== null &&
    Number.isFinite(configuredFactor) &&
    configuredFactor > 0 &&
    baseAmount >= configuredFactor
  ) {
    return Object.freeze({
      displayAmount: roundDisplayAmount(baseAmount / configuredFactor),
      displayUnit: configuredShoppingUnit,
    });
  }

  if (options.autoMetricFallback !== false) {
    const normalizedBaseUnit = ingredient.baseUnit.trim().toLowerCase();
    if (
      (normalizedBaseUnit === 'gram' ||
        normalizedBaseUnit === 'gr' ||
        normalizedBaseUnit === 'g') &&
      baseAmount >= 1000
    ) {
      return Object.freeze({
        displayAmount: roundDisplayAmount(baseAmount / 1000),
        displayUnit: 'kg',
      });
    }

    if (
      (normalizedBaseUnit === 'ml' ||
        normalizedBaseUnit === 'mililiter' ||
        normalizedBaseUnit === 'milliliter') &&
      baseAmount >= 1000
    ) {
      return Object.freeze({
        displayAmount: roundDisplayAmount(baseAmount / 1000),
        displayUnit: 'liter',
      });
    }
  }

  return Object.freeze({
    displayAmount: baseAmount,
    displayUnit: ingredient.baseUnit,
  });
}

/**
 * Pure reusable domain calculator for ingredient aggregation and unit conversion (FS-04).
 * Designed to be reused by Orders (FS-05) and Analytics Forecasting (FS-08).
 */
export function calculateIngredientsForMenuItems(
  items: readonly CalculateIngredientItemInput[],
  menuMap: ReadonlyMap<string, CalculableMenuRecord>,
): CalculateIngredientsResultDto {
  const aggregatedMenus = new Map<string, AggregatedMenuPortion>();
  let totalPortions = 0;

  for (const item of items) {
    if (!Number.isFinite(item.portion) || item.portion <= 0) {
      continue;
    }
    totalPortions += item.portion;
    const existing = aggregatedMenus.get(item.menuId);
    if (existing) {
      existing.totalPortion += item.portion;
    } else {
      aggregatedMenus.set(item.menuId, {
        menuId: item.menuId,
        totalPortion: item.portion,
      });
    }
  }

  const warnings: MenuCalculationWarningDto[] = [];
  const accumulated = new Map<string, AccumulatedIngredient>();

  for (const aggregated of aggregatedMenus.values()) {
    const menu = menuMap.get(aggregated.menuId);
    if (!menu || menu.recipeItems.length === 0) {
      const resolvedMenuName = menu?.name ?? aggregated.menuId;
      warnings.push(
        Object.freeze({
          menuId: aggregated.menuId,
          menuName: resolvedMenuName,
          message: `Menu "${resolvedMenuName}" belum memiliki formulasi resep bahan baku.`,
        }),
      );
      continue;
    }

    for (const recipeItem of menu.recipeItems) {
      const qtyPerPortion = Number(recipeItem.quantityPerPortion);
      if (!Number.isFinite(qtyPerPortion) || qtyPerPortion <= 0) {
        continue;
      }

      const qtyHundredths = Math.round(qtyPerPortion * 100);
      const contributionHundredths = qtyHundredths * aggregated.totalPortion;
      const ingredientId = recipeItem.ingredient.id;

      const current = accumulated.get(ingredientId);
      if (current) {
        current.totalHundredths += contributionHundredths;
      } else {
        accumulated.set(ingredientId, {
          ingredient: recipeItem.ingredient,
          totalHundredths: contributionHundredths,
        });
      }
    }
  }

  const ingredients: CalculatedIngredientDto[] = [];
  for (const entry of accumulated.values()) {
    const baseAmount = entry.totalHundredths / 100;
    const { displayAmount, displayUnit } = resolveIngredientDisplayConversion(
      baseAmount,
      entry.ingredient,
    );

    ingredients.push(
      Object.freeze({
        ingredientId: entry.ingredient.id,
        name: entry.ingredient.name,
        baseAmount,
        baseUnit: entry.ingredient.baseUnit,
        displayAmount,
        displayUnit,
      }),
    );
  }

  ingredients.sort(
    (a, b) =>
      a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }) ||
      a.name.localeCompare(b.name) ||
      a.ingredientId.localeCompare(b.ingredientId),
  );

  warnings.sort(
    (a, b) =>
      a.menuName.localeCompare(b.menuName, 'id', { sensitivity: 'base' }) ||
      a.menuId.localeCompare(b.menuId),
  );

  return Object.freeze({
    ingredients: Object.freeze(ingredients),
    warnings: Object.freeze(warnings),
    summary: Object.freeze({
      totalPortions,
      uniqueIngredientsCount: ingredients.length,
    }),
  });
}
