import { Router } from 'express';
import { createMethodNotAllowedError } from '../../lib/errors.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import { sendCreated, sendPaginated, sendSuccess } from '../../lib/responses.js';
import {
  getValidatedBody,
  getValidatedQuery,
  validateBody,
  validateQueryMiddleware,
} from '../../lib/validation.js';
import { createRequireAuth, requireAuthContext, requireRole } from './middleware.js';
import {
  createUserBodySchema,
  listUsersQuerySchema,
  loginBodySchema,
  type ListUsersQueryInput,
} from './schemas.js';
import type { AuthService } from './service.js';
import type { CreateUserInput, LoginInput } from './types.js';

export function createAuthRouter(authService: AuthService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);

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
    .post(requireAuth, requireRole('ADMIN', 'STAFF'), (req, res) => {
      const auth = requireAuthContext(req);
      const result = authService.logout(auth.token);
      sendSuccess(res, result);
    })
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['POST']));
    });

  router
    .route('/me')
    .get(requireAuth, requireRole('ADMIN', 'STAFF'), (req, res) => {
      const auth = requireAuthContext(req);
      sendSuccess(res, auth.user);
    })
    .head(requireAuth, requireRole('ADMIN', 'STAFF'), (req, res) => {
      const auth = requireAuthContext(req);
      sendSuccess(res, auth.user);
    })
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD']));
    });

  router
    .route('/users')
    .post(
      requireAuth,
      requireRole('ADMIN'),
      validateBody(createUserBodySchema),
      async (req, res) => {
        const payload = getValidatedBody<CreateUserInput>(req);
        const createdUser = await authService.createUser(payload);
        sendCreated(res, createdUser, {
          location: `/api/v1/auth/users/${createdUser.id}`,
        });
      },
    )
    .get(
      requireAuth,
      requireRole('ADMIN'),
      validateQueryMiddleware(listUsersQuerySchema),
      async (req, res) => {
        const pagination = parsePaginationQuery(req);
        const query = getValidatedQuery<ListUsersQueryInput>(req);
        const result = await authService.listUsers(pagination, {
          role: query.role,
          isActive: query.isActive === undefined ? undefined : query.isActive === 'true',
          search: query.search,
        });
        sendPaginated(res, result.items, result.pagination);
      },
    )
    .head(
      requireAuth,
      requireRole('ADMIN'),
      validateQueryMiddleware(listUsersQuerySchema),
      async (req, res) => {
        const pagination = parsePaginationQuery(req);
        const query = getValidatedQuery<ListUsersQueryInput>(req);
        const result = await authService.listUsers(pagination, {
          role: query.role,
          isActive: query.isActive === undefined ? undefined : query.isActive === 'true',
          search: query.search,
        });
        sendPaginated(res, result.items, result.pagination);
      },
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD', 'POST']));
    });

  return router;
}
