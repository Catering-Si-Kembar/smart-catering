import type {
  IngredientRecord,
  IngredientRequirementDto,
  MenuWithRecipeRecord,
  RecipeWarningDto,
} from './types.js';

export type OrderIngredientPortionItem = Readonly<{
  menuId: string;
  menuName?: string | undefined;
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

function roundDisplayAmount(value: number): number {
  return Number(value.toFixed(6));
}

export function calculateOrderIngredients(
  items: readonly OrderIngredientPortionItem[],
  menuMap: ReadonlyMap<string, MenuWithRecipeRecord>,
): CalculatedOrderIngredients {
  const aggregatedMenus = new Map<string, AggregatedMenuPortion>();

  for (const item of items) {
    if (!Number.isFinite(item.portion) || item.portion <= 0) {
      continue;
    }
    const existing = aggregatedMenus.get(item.menuId);
    if (existing) {
      existing.totalPortion += item.portion;
    } else {
      aggregatedMenus.set(item.menuId, {
        menuId: item.menuId,
        menuName: item.menuName,
        totalPortion: item.portion,
      });
    }
  }

  const recipeWarnings: RecipeWarningDto[] = [];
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
    const hasValidConversion =
      ingredient.shoppingUnit !== null &&
      ingredient.shoppingUnit.trim().length > 0 &&
      ingredient.conversionFactor !== null &&
      ingredient.conversionFactor > 0 &&
      baseAmount >= ingredient.conversionFactor;

    const displayAmount = hasValidConversion
      ? roundDisplayAmount(baseAmount / (ingredient.conversionFactor as number))
      : baseAmount;
    const displayUnit = hasValidConversion
      ? (ingredient.shoppingUnit as string)
      : ingredient.baseUnit;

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
      a.menuId.localeCompare(b.menuId),
  );

  return Object.freeze({
    ingredients: Object.freeze(ingredients),
    recipeWarnings: Object.freeze(recipeWarnings),
  });
}
