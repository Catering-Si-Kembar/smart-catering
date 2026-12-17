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
import { createRequireAuth, requireAdmin, requireAuthContext, requireRole } from './middleware.js';
import {
  createUserBodySchema,
  listUsersQuerySchema,
  loginBodySchema,
  updateUserBodySchema,
  userIdParamsSchema,
  type ListUsersQueryInput,
  type UserIdParams,
} from './schemas.js';
import type { AuthService } from './service.js';
import type { CreateUserInput, LoginInput, UpdateUserInput } from './types.js';

export function createAuthRouter(authService: AuthService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const requireAdminRole = requireAdmin();
  const requireAnyAuthenticatedRole = requireRole('ADMIN', 'STAFF');

  const handleGetMe: RequestHandler = (req, res) => {
    const auth = requireAuthContext(req);
    sendSuccess(res, auth.user);
  };

  const handleListUsers: RequestHandler = async (req, res) => {
    const pagination = parsePaginationQuery(req);
    const query = getValidatedQuery<ListUsersQueryInput>(req);
    const result = await authService.listUsers(pagination, {
      role: query.role,
      isActive: query.isActive === undefined ? undefined : query.isActive === 'true',
      hasWhatsapp: query.hasWhatsapp === undefined ? undefined : query.hasWhatsapp === 'true',
      search: query.search,
    });
    sendPaginated(res, result.items, result.pagination);
  };

  router
    .route('/login')
    .post(validateBody(loginBodySchema), async (req, res) => {
      const payload = getValidatedBody<LoginInput>(req);
      const session = await authService.login(payload);
      sendSuccess(res, session);
    })
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['POST']));
    });

  router
    .route('/logout')
    .post(requireAuth, requireAnyAuthenticatedRole, (req, res) => {
      const auth = requireAuthContext(req);
      const result = authService.logout(auth.token);
      sendSuccess(res, result);
    })
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['POST']));
    });

  router
    .route('/me')
    .get(requireAuth, requireAnyAuthenticatedRole, handleGetMe)
    .head(requireAuth, requireAnyAuthenticatedRole, handleGetMe)
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD']));
    });

  router
    .route('/users')
    .post(requireAuth, requireAdminRole, validateBody(createUserBodySchema), async (req, res) => {
      const payload = getValidatedBody<CreateUserInput>(req);
      const createdUser = await authService.createUser(payload);
      sendCreated(res, createdUser, {
        location: `/api/v1/auth/users/${createdUser.id}`,
      });
    })
    .get(
      requireAuth,
      requireAdminRole,
      validateQueryMiddleware(listUsersQuerySchema),
      handleListUsers,
    )
    .head(
      requireAuth,
      requireAdminRole,
      validateQueryMiddleware(listUsersQuerySchema),
      handleListUsers,
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD', 'POST']));
    });

  router
    .route('/users/:id')
    .patch(
      requireAuth,
      requireAdminRole,
      validateParams(userIdParamsSchema),
      validateBody(updateUserBodySchema),
      async (req, res) => {
        const auth = requireAuthContext(req);
        const { id } = getValidatedParams<UserIdParams>(req);
        const payload = getValidatedBody<UpdateUserInput>(req);
        const updatedUser = await authService.updateUser(auth.user.id, id, payload);
        sendSuccess(res, updatedUser);
      },
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['PATCH']));
    });

  return router;
}
