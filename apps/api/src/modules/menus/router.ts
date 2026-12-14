import { Router, type RequestHandler } from 'express';
import { createMethodNotAllowedError } from '../../lib/errors.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import { sendCreated, sendPaginated, sendSuccess } from '../../lib/responses.js';
import {
  getValidatedBody,
  getValidatedParams,
  getValidatedQuery,
  validateBody,
  validateParams,
  validateQueryMiddleware,
} from '../../lib/validation.js';
import { createRequireAuth, requireRole } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import {
  calculateIngredientsBodySchema,
  createMenuBodySchema,
  listMenusQuerySchema,
  menuIdParamsSchema,
  updateMenuBodySchema,
  upsertMenuRecipeBodySchema,
  type ListMenusQueryInput,
  type MenuIdParamsInput,
} from './schemas.js';
import type { MenusService } from './service.js';
import type {
  CalculateIngredientsInput,
  CreateMenuInput,
  UpdateMenuInput,
  UpsertMenuRecipeInput,
} from './types.js';

export function createMenusRouter(menusService: MenusService, authService: AuthService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const requireReadRole = requireRole('ADMIN', 'STAFF');
  const requireAdminRole = requireRole('ADMIN');

  const handleListMenus: RequestHandler = async (req, res) => {
    const pagination = parsePaginationQuery(req);
    const query = getValidatedQuery<ListMenusQueryInput>(req);

    const result = await menusService.listMenus(pagination, {
      search: query.search,
      category: query.category,
      isActive: query.isActive === undefined ? undefined : query.isActive === 'true',
      hasRecipe: query.hasRecipe === undefined ? undefined : query.hasRecipe === 'true',
    });

    sendPaginated(res, result.items, result.pagination);
  };

  const handleCreateMenu: RequestHandler = async (req, res) => {
    const payload = getValidatedBody<CreateMenuInput>(req);
    const created = await menusService.createMenu(payload);
    sendCreated(res, created, {
      location: `/api/v1/menus/${created.id}`,
    });
  };

  const handleCalculateIngredients: RequestHandler = async (req, res) => {
    const payload = getValidatedBody<CalculateIngredientsInput>(req);
    const result = await menusService.calculateIngredients(payload);
    sendSuccess(res, result);
  };

  const handleGetMenuById: RequestHandler = async (req, res) => {
    const params = getValidatedParams<MenuIdParamsInput>(req);
    const menu = await menusService.getMenuById(params.id);
    sendSuccess(res, menu);
  };

  const handleUpdateMenu: RequestHandler = async (req, res) => {
    const params = getValidatedParams<MenuIdParamsInput>(req);
    const payload = getValidatedBody<UpdateMenuInput>(req);
    const updated = await menusService.updateMenu(params.id, payload);
    sendSuccess(res, updated);
  };

  const handleReplaceMenuRecipe: RequestHandler = async (req, res) => {
    const params = getValidatedParams<MenuIdParamsInput>(req);
    const payload = getValidatedBody<UpsertMenuRecipeInput>(req);
    const updated = await menusService.replaceMenuRecipe(params.id, payload);
    sendSuccess(res, updated);
  };

  router
    .route('/')
    .get(
      requireAuth,
      requireReadRole,
      validateQueryMiddleware(listMenusQuerySchema),
      handleListMenus,
    )
    .head(
      requireAuth,
      requireReadRole,
      validateQueryMiddleware(listMenusQuerySchema),
      handleListMenus,
    )
    .post(requireAuth, requireAdminRole, validateBody(createMenuBodySchema), handleCreateMenu)
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD', 'POST']));
    });

  // IMPORTANT: /calculate-ingredients MUST be registered before /:id.
  router
    .route('/calculate-ingredients')
    .post(
      requireAuth,
      requireReadRole,
      validateBody(calculateIngredientsBodySchema),
      handleCalculateIngredients,
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['POST']));
    });

  router
    .route('/:id/recipe')
    .put(
      requireAuth,
      requireAdminRole,
      validateParams(menuIdParamsSchema),
      validateBody(upsertMenuRecipeBodySchema),
      handleReplaceMenuRecipe,
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['PUT']));
    });

  router
    .route('/:id')
    .get(requireAuth, requireReadRole, validateParams(menuIdParamsSchema), handleGetMenuById)
    .head(requireAuth, requireReadRole, validateParams(menuIdParamsSchema), handleGetMenuById)
    .patch(
      requireAuth,
      requireAdminRole,
      validateParams(menuIdParamsSchema),
      validateBody(updateMenuBodySchema),
      handleUpdateMenu,
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD', 'PATCH']));
    });

  return router;
}
