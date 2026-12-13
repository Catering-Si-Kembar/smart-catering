import { getDb, type Prisma } from '@smart-catering/db';
import type { ValidationIssue } from '@smart-catering/types';
import {
  createConflictError,
  createValidationError,
  getPrismaErrorCode,
} from '../../lib/errors.js';
import type {
  CreateMenuInput,
  ListMenusRepoQuery,
  ListMenusRepoResult,
  MenuRecord,
  MenusRepository,
  UpdateMenuInput,
  UpsertRecipeItemInput,
} from './types.js';

const MENU_WITH_RECIPE_INCLUDE = {
  recipeItems: {
    include: {
      ingredient: true,
    },
    orderBy: { createdAt: 'asc' as const },
  },
} as const;

const INGREDIENT_MASTER_SELECT = {
  id: true,
  baseUnit: true,
  shoppingUnit: true,
} as const;

function sameUnit(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function invalidValue(path: string): ValidationIssue {
  return { path, code: 'invalid_value', message: 'Invalid value' };
}

function normalizeOptionalText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export class PrismaMenusRepository implements MenusRepository {
  public async listMenus(query: ListMenusRepoQuery): Promise<ListMenusRepoResult> {
    const db = getDb();
    const where: Prisma.MenuWhereInput = {};

    if (query.category) {
      where.category = { equals: query.category, mode: 'insensitive' };
    }

    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }

    if (query.hasRecipe === true) {
      where.recipeItems = { some: {} };
    } else if (query.hasRecipe === false) {
      where.recipeItems = { none: {} };
    }

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
        { category: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await db.$transaction([
      db.menu.findMany({
        where,
        include: MENU_WITH_RECIPE_INCLUDE,
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
        skip: query.offset,
        take: query.limit,
      }),
      db.menu.count({ where }),
    ]);

    return Object.freeze({ items, total });
  }

  public async findMenuById(menuId: string): Promise<MenuRecord | null> {
    const db = getDb();
    return db.menu.findUnique({
      where: { id: menuId },
      include: MENU_WITH_RECIPE_INCLUDE,
    });
  }

  public async findMenusByIds(menuIds: readonly string[]): Promise<readonly MenuRecord[]> {
    if (menuIds.length === 0) {
      return Object.freeze([]);
    }
    const db = getDb();
    return db.menu.findMany({
      where: { id: { in: Array.from(new Set(menuIds)) } },
      include: MENU_WITH_RECIPE_INCLUDE,
    });
  }

  public async createMenu(input: CreateMenuInput): Promise<MenuRecord> {
    const db = getDb();
    try {
      return await db.menu.create({
        data: {
          name: input.name.trim(),
          category: input.category.trim(),
          price: input.price,
          description: normalizeOptionalText(input.description) ?? null,
          isActive: input.isActive ?? true,
        },
        include: MENU_WITH_RECIPE_INCLUDE,
      });
    } catch (error) {
      if (getPrismaErrorCode(error) === 'P2002') {
        throw createConflictError('A menu with the same unique identifier already exists.');
      }
      throw error;
    }
  }

  public async updateMenu(menuId: string, input: UpdateMenuInput): Promise<MenuRecord | null> {
    const db = getDb();
    const data: Prisma.MenuUpdateInput = {};
    if (input.name !== undefined) {
      data.name = input.name.trim();
    }
    if (input.category !== undefined) {
      data.category = input.category.trim();
    }
    if (input.price !== undefined) {
      data.price = input.price;
    }
    if (input.description !== undefined) {
      data.description = normalizeOptionalText(input.description) ?? null;
    }
    if (input.isActive !== undefined) {
      data.isActive = input.isActive;
    }
    if (input.isConfirmedByPic !== undefined) {
      data.recipeConfirmedByPic = input.isConfirmedByPic;
    }

    try {
      return await db.menu.update({
        where: { id: menuId },
        data,
        include: MENU_WITH_RECIPE_INCLUDE,
      });
    } catch (error) {
      if (getPrismaErrorCode(error) === 'P2025') {
        return null;
      }
      throw error;
    }
  }

  /**
   * Replaces a menu's recipe without mutating shared ingredient master data.
   *
   * Ingredients are shared by every menu, so a recipe edit for one menu must
   * never change another menu's units. Existing ingredients are resolved by id
   * or by case-insensitive name and are only reused; a base unit that differs
   * from the master record is rejected with 422. The only master write allowed
   * is filling in a shopping unit that was never set. New names create a new
   * ingredient. Any change to the recipe resets the PIC confirmation flag.
   */
  public async replaceMenuRecipe(
    menuId: string,
    items: readonly UpsertRecipeItemInput[],
  ): Promise<MenuRecord | null> {
    const db = getDb();

    try {
      return await db.$transaction(async (tx) => {
        const existingMenu = await tx.menu.findUnique({
          where: { id: menuId },
          select: { id: true },
        });
        if (!existingMenu) {
          return null;
        }

        const issues: ValidationIssue[] = [];
        const seenIngredientIds = new Set<string>();
        const resolvedItems: Array<{
          ingredientId: string;
          quantityPerPortion: number;
          notes: string | null;
        }> = [];

        for (const [index, item] of items.entries()) {
          const trimmedName = item.name.trim();
          const trimmedBaseUnit = item.baseUnit.trim();
          const shoppingUnit = normalizeOptionalText(item.shoppingUnit) ?? null;
          const conversionFactor = shoppingUnit !== null ? (item.conversionFactor ?? null) : null;
          const notes = normalizeOptionalText(item.notes) ?? null;

          const existingIngredient = item.ingredientId
            ? await tx.ingredient.findUnique({
                where: { id: item.ingredientId },
                select: INGREDIENT_MASTER_SELECT,
              })
            : await tx.ingredient.findFirst({
                where: { name: { equals: trimmedName, mode: 'insensitive' } },
                select: INGREDIENT_MASTER_SELECT,
              });

          let ingredientId: string;
          if (existingIngredient) {
            if (!sameUnit(existingIngredient.baseUnit, trimmedBaseUnit)) {
              issues.push(invalidValue(`items[${index}].baseUnit`));
              continue;
            }
            if (existingIngredient.shoppingUnit === null && shoppingUnit !== null) {
              await tx.ingredient.update({
                where: { id: existingIngredient.id },
                data: { shoppingUnit, conversionFactor },
              });
            }
            ingredientId = existingIngredient.id;
          } else if (item.ingredientId) {
            issues.push(invalidValue(`items[${index}].ingredientId`));
            continue;
          } else {
            const created = await tx.ingredient.create({
              data: {
                name: trimmedName,
                baseUnit: trimmedBaseUnit,
                shoppingUnit,
                conversionFactor,
              },
              select: { id: true },
            });
            ingredientId = created.id;
          }

          if (seenIngredientIds.has(ingredientId)) {
            issues.push(invalidValue(`items[${index}].name`));
            continue;
          }
          seenIngredientIds.add(ingredientId);

          resolvedItems.push({
            ingredientId,
            quantityPerPortion: item.quantityPerPortion,
            notes,
          });
        }

        if (issues.length > 0) {
          // Throwing rolls back any ingredient created earlier in this transaction.
          throw createValidationError(
            issues,
            'Recipe items conflict with existing ingredient master data or with each other.',
          );
        }

        await tx.recipeItem.deleteMany({ where: { menuId } });

        if (resolvedItems.length > 0) {
          await tx.recipeItem.createMany({
            data: resolvedItems.map((entry) => ({
              menuId,
              ingredientId: entry.ingredientId,
              quantityPerPortion: entry.quantityPerPortion,
              notes: entry.notes,
            })),
          });
        }

        return tx.menu.update({
          where: { id: menuId },
          data: { recipeConfirmedByPic: false },
          include: MENU_WITH_RECIPE_INCLUDE,
        });
      });
    } catch (error) {
      const code = getPrismaErrorCode(error);
      if (code === 'P2002') {
        throw createConflictError(
          'The recipe was changed concurrently. Reload the menu and try again.',
        );
      }
      if (code === 'P2025') {
        return null;
      }
      throw error;
    }
  }
}
