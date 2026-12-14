import type { ValidationIssue } from '@smart-catering/types';
import { createNotFoundError, createValidationError } from '../../lib/errors.js';
import { createPaginationMeta, type PaginationQuery } from '../../lib/pagination.js';
import { calculateIngredientsForMenuItems } from './calculator.js';
import { PrismaMenusRepository } from './repository.js';
import type {
  CalculateIngredientsInput,
  CalculateIngredientsResultDto,
  CreateMenuInput,
  ListMenusFilter,
  MenuDto,
  MenuRecipeItemDto,
  MenuRecord,
  MenusRepository,
  PaginatedMenusResult,
  UpdateMenuInput,
  UpsertMenuRecipeInput,
} from './types.js';

export interface MenusServiceOptions {
  readonly repository?: MenusRepository | undefined;
}

export function toMenuDto(record: MenuRecord): MenuDto {
  const recipeItems: readonly MenuRecipeItemDto[] = Object.freeze(
    record.recipeItems.map((item) =>
      Object.freeze({
        id: item.id,
        ingredientId: item.ingredientId,
        name: item.ingredient.name,
        quantityPerPortion: Number(item.quantityPerPortion),
        baseUnit: item.ingredient.baseUnit,
        shoppingUnit: item.ingredient.shoppingUnit,
        conversionFactor: item.ingredient.conversionFactor,
        notes: item.notes,
      }),
    ),
  );
  const recipeCount = recipeItems.length;
  const hasRecipe = recipeCount > 0;

  return Object.freeze({
    id: record.id,
    name: record.name,
    category: record.category,
    price: record.price,
    description: record.description,
    isActive: record.isActive,
    hasRecipe,
    recipeCount,
    isConfirmedByPic: hasRecipe && record.recipeConfirmedByPic,
    recipeItems,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  });
}

export class MenusService {
  private readonly repository: MenusRepository;

  public constructor(options: MenusServiceOptions = {}) {
    this.repository = options.repository ?? new PrismaMenusRepository();
  }

  public async listMenus(
    pagination: PaginationQuery,
    filter: ListMenusFilter,
  ): Promise<PaginatedMenusResult> {
    const result = await this.repository.listMenus({
      offset: pagination.offset,
      limit: pagination.limit,
      search: filter.search,
      category: filter.category,
      isActive: filter.isActive,
      hasRecipe: filter.hasRecipe,
    });

    return Object.freeze({
      items: Object.freeze(result.items.map(toMenuDto)),
      pagination: createPaginationMeta({
        page: pagination.page,
        limit: pagination.limit,
        total: result.total,
      }),
    });
  }

  public async getMenuById(menuId: string): Promise<MenuDto> {
    const menu = await this.repository.findMenuById(menuId);
    if (!menu) {
      throw createNotFoundError('Menu was not found.');
    }
    return toMenuDto(menu);
  }

  public async createMenu(input: CreateMenuInput): Promise<MenuDto> {
    const created = await this.repository.createMenu(input);
    return toMenuDto(created);
  }

  public async updateMenu(menuId: string, input: UpdateMenuInput): Promise<MenuDto> {
    if (input.isConfirmedByPic === true) {
      const current = await this.repository.findMenuById(menuId);
      if (!current) {
        throw createNotFoundError('Menu was not found.');
      }
      if (current.recipeItems.length === 0) {
        throw createValidationError(
          [{ path: 'isConfirmedByPic', code: 'invalid_value', message: 'Invalid value' }],
          'A menu without a recipe cannot be marked as confirmed by the PIC.',
        );
      }
    }

    const updated = await this.repository.updateMenu(menuId, input);
    if (!updated) {
      throw createNotFoundError('Menu was not found.');
    }
    return toMenuDto(updated);
  }

  public async replaceMenuRecipe(menuId: string, input: UpsertMenuRecipeInput): Promise<MenuDto> {
    const seenNames = new Set<string>();
    const seenIds = new Set<string>();
    const duplicateIssues: ValidationIssue[] = [];

    input.items.forEach((item, index) => {
      const normalizedName = item.name.trim().toLowerCase();
      if (seenNames.has(normalizedName)) {
        duplicateIssues.push({
          path: `items[${index}].name`,
          code: 'invalid_value',
          message: 'Invalid value',
        });
      } else {
        seenNames.add(normalizedName);
      }

      if (item.ingredientId) {
        if (seenIds.has(item.ingredientId)) {
          duplicateIssues.push({
            path: `items[${index}].ingredientId`,
            code: 'invalid_value',
            message: 'Invalid value',
          });
        } else {
          seenIds.add(item.ingredientId);
        }
      }
    });

    if (duplicateIssues.length > 0) {
      throw createValidationError(duplicateIssues, 'Duplicate ingredients in recipe payload.');
    }

    const updated = await this.repository.replaceMenuRecipe(menuId, input.items);
    if (!updated) {
      throw createNotFoundError('Menu was not found.');
    }
    return toMenuDto(updated);
  }

  public async calculateIngredients(
    input: CalculateIngredientsInput,
  ): Promise<CalculateIngredientsResultDto> {
    const requestedIds = Array.from(new Set(input.items.map((item) => item.menuId)));
    const foundMenus = await this.repository.findMenusByIds(requestedIds);
    const menuMap = new Map(foundMenus.map((menu) => [menu.id, menu]));

    const missingIds = requestedIds.filter((id) => !menuMap.has(id));
    if (missingIds.length > 0) {
      throw createNotFoundError(`Menu not found: ${missingIds.join(', ')}.`);
    }

    return calculateIngredientsForMenuItems(input.items, menuMap);
  }
}
