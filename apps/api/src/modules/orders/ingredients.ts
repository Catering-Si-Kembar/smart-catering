import { resolveIngredientDisplayConversion } from '../menus/calculator.js';
import type {
  IngredientRecord,
  IngredientRequirementDto,
  MenuWithRecipeRecord,
  RecipeWarningDto,
} from './types.js';

export type OrderIngredientPortionItem = Readonly<{
  menuId: string | null;
  menuName?: string | null | undefined;
  portion: number;
}>;

export type CalculatedOrderIngredients = Readonly<{
  ingredients: readonly IngredientRequirementDto[];
  recipeWarnings: readonly RecipeWarningDto[];
}>;

interface AggregatedMenuPortion {
  menuId: string;
  menuName?: string | undefined;
  totalPortion: number;
}

interface AccumulatedIngredient {
  ingredient: IngredientRecord;
  totalHundredths: number;
}

export function calculateOrderIngredients(
  items: readonly OrderIngredientPortionItem[],
  menuMap: ReadonlyMap<string, MenuWithRecipeRecord>,
): CalculatedOrderIngredients {
  const aggregatedMenus = new Map<string, AggregatedMenuPortion>();
  const recipeWarnings: RecipeWarningDto[] = [];
  const manualWarningNames = new Set<string>();

  for (const item of items) {
    if (!Number.isFinite(item.portion) || item.portion <= 0) {
      continue;
    }
    if (item.menuId === null) {
      const manualName = item.menuName?.trim() || 'Menu Manual';
      if (!manualWarningNames.has(manualName)) {
        manualWarningNames.add(manualName);
        recipeWarnings.push(
          Object.freeze({
            menuId: null,
            menuName: manualName,
            message: `Menu manual "${manualName}" tidak memiliki resep bahan baku sehingga tidak dihitung dalam kebutuhan bahan.`,
          }),
        );
      }
      continue;
    }
    const existing = aggregatedMenus.get(item.menuId);
    if (existing) {
      existing.totalPortion += item.portion;
    } else {
      aggregatedMenus.set(item.menuId, {
        menuId: item.menuId,
        menuName: item.menuName ?? undefined,
        totalPortion: item.portion,
      });
    }
  }

  const accumulatedIngredients = new Map<string, AccumulatedIngredient>();

  for (const aggregated of aggregatedMenus.values()) {
    const menu = menuMap.get(aggregated.menuId);
    if (!menu || menu.recipeItems.length === 0) {
      const resolvedMenuName = menu?.name ?? aggregated.menuName ?? aggregated.menuId;
      recipeWarnings.push(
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

      const current = accumulatedIngredients.get(ingredientId);
      if (current) {
        current.totalHundredths += contributionHundredths;
      } else {
        accumulatedIngredients.set(ingredientId, {
          ingredient: recipeItem.ingredient,
          totalHundredths: contributionHundredths,
        });
      }
    }
  }

  const ingredients: IngredientRequirementDto[] = [];
  for (const entry of accumulatedIngredients.values()) {
    const baseAmount = entry.totalHundredths / 100;
    const { ingredient } = entry;
    const { displayAmount, displayUnit } = resolveIngredientDisplayConversion(
      baseAmount,
      ingredient,
      { autoMetricFallback: false },
    );

    ingredients.push(
      Object.freeze({
        ingredientId: ingredient.id,
        name: ingredient.name,
        baseAmount,
        baseUnit: ingredient.baseUnit,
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

  recipeWarnings.sort(
    (a, b) =>
      a.menuName.localeCompare(b.menuName, 'id', { sensitivity: 'base' }) ||
      (a.menuId ?? '').localeCompare(b.menuId ?? ''),
  );

  return Object.freeze({
    ingredients: Object.freeze(ingredients),
    recipeWarnings: Object.freeze(recipeWarnings),
  });
}
