import { getDb, type Prisma } from '@smart-catering/db';
import { createConflictError, getPrismaErrorCode } from '../../lib/errors.js';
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
    const existing = await db.menu.findUnique({
      where: { id: menuId },
      select: { id: true },
    });
    if (!existing) {
      return null;
    }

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

    return db.menu.update({
      where: { id: menuId },
      data,
      include: MENU_WITH_RECIPE_INCLUDE,
    });
  }

  public async replaceMenuRecipe(
    menuId: string,
    items: readonly UpsertRecipeItemInput[],
  ): Promise<MenuRecord | null> {
    const db = getDb();

    return db.$transaction(async (tx) => {
      const existingMenu = await tx.menu.findUnique({
        where: { id: menuId },
        select: { id: true },
      });
      if (!existingMenu) {
        return null;
      }

      const resolvedItems: Array<{
        ingredientId: string;
        quantityPerPortion: number;
        notes: string | null;
      }> = [];

      for (const item of items) {
        const trimmedName = item.name.trim();
        const trimmedBaseUnit = item.baseUnit.trim();
        const shoppingUnit = normalizeOptionalText(item.shoppingUnit) ?? null;
        const conversionFactor = shoppingUnit !== null ? (item.conversionFactor ?? null) : null;
        const notes = normalizeOptionalText(item.notes) ?? null;

        let resolvedIngredientId: string | null = null;
        if (item.ingredientId) {
          const byId = await tx.ingredient.findUnique({
            where: { id: item.ingredientId },
            select: { id: true, name: true },
          });
          if (byId) {
            const nameOwner = await tx.ingredient.findUnique({
              where: { name: trimmedName },
              select: { id: true },
            });
            if (!nameOwner || nameOwner.id === byId.id) {
              await tx.ingredient.update({
                where: { id: byId.id },
                data: {
                  name: trimmedName,
                  baseUnit: trimmedBaseUnit,
                  shoppingUnit,
                  conversionFactor,
                },
              });
              resolvedIngredientId = byId.id;
            }
          }
        }

        if (resolvedIngredientId === null) {
          const upsertedIngredient = await tx.ingredient.upsert({
            where: { name: trimmedName },
            update: {
              baseUnit: trimmedBaseUnit,
              shoppingUnit,
              conversionFactor,
            },
            create: {
              name: trimmedName,
              baseUnit: trimmedBaseUnit,
              shoppingUnit,
              conversionFactor,
            },
            select: { id: true },
          });
          resolvedIngredientId = upsertedIngredient.id;
        }

        resolvedItems.push({
          ingredientId: resolvedIngredientId,
          quantityPerPortion: item.quantityPerPortion,
          notes,
        });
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

      return tx.menu.findUnique({
        where: { id: menuId },
        include: MENU_WITH_RECIPE_INCLUDE,
      });
    });
  }
}
