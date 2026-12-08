import {
  Router,
  type NextFunction,
  type Request as ExpressRequest,
  type RequestHandler,
  type Response as ExpressResponse,
} from 'express';
import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import {
  createForbiddenError,
  createMethodNotAllowedError,
  createUnauthorizedError,
} from '../../lib/errors.js';
import { INTERNAL_TOKEN_HEADER, evaluateInternalToken } from '../../lib/internal-auth.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import { resolveRequestContext } from '../../lib/request-context.js';
import { sendPaginated, sendSuccess } from '../../lib/responses.js';
import {
  getValidatedBody,
  getValidatedParams,
  getValidatedQuery,
  validateBody,
  validateParams,
  validateQueryMiddleware,
} from '../../lib/validation.js';
import { createRequireAuth, requireAuthContext, requireRole } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import { BEARER_WWW_AUTHENTICATE, extractBearerToken } from '../auth/token.js';
import {
  listRemindersQuerySchema,
  processDueRemindersBodySchema,
  reminderIdParamsSchema,
  type ListRemindersQueryInput,
  type ProcessDueRemindersBodyInput,
  type ReminderIdParams,
} from './schemas.js';
import type { RemindersService } from './service.js';
import type { ProcessDueActor } from './types.js';

const processDueActorMap = new WeakMap<ExpressRequest, ProcessDueActor>();

function createRequireInternalOrAdminAuth(
  authService: AuthService,
  envOverride?: RuntimeEnvironment,
): RequestHandler {
  return async (req: ExpressRequest, _res: ExpressResponse, next: NextFunction): Promise<void> => {
    try {
      const hasInternalHeader = req.get(INTERNAL_TOKEN_HEADER) !== undefined;
      if (hasInternalHeader) {
        evaluateInternalToken(req, envOverride);
        processDueActorMap.set(req, Object.freeze({ source: 'INTERNAL_WORKER' }));
        next();
        return;
      }

      const bearerToken = extractBearerToken(req.get('authorization'));
      if (!bearerToken) {
        throw createUnauthorizedError(
          'Valid internal service token or ADMIN Bearer token is required.',
          { 'WWW-Authenticate': BEARER_WWW_AUTHENTICATE },
        );
      }

      const authContext = await authService.authenticateToken(bearerToken);
      if (authContext.user.role !== 'ADMIN') {
        throw createForbiddenError('Only ADMIN users or internal workers can trigger reminders.');
      }

      processDueActorMap.set(
        req,
        Object.freeze({ source: 'ADMIN_USER', userId: authContext.user.id }),
      );
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function createRemindersRouter(
  authService: AuthService,
  remindersService: RemindersService,
  envOverride?: RuntimeEnvironment,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const requireAnyAuthenticatedRole = requireRole('ADMIN', 'STAFF');
  const requireInternalOrAdmin = createRequireInternalOrAdminAuth(authService, envOverride);

  const handleListReminders: RequestHandler = async (req, res) => {
    const auth = requireAuthContext(req);
    const query = getValidatedQuery<ListRemindersQueryInput>(req);
    const pagination = parsePaginationQuery(req);
    const result = await remindersService.listReminders(auth.user, query, pagination);
    sendPaginated(res, result.items, {
      page: pagination.page,
      limit: pagination.limit,
      total: result.total,
    });
  };

  router
    .route('/')
    .get(
      requireAuth,
      requireAnyAuthenticatedRole,
      validateQueryMiddleware(listRemindersQuerySchema),
      handleListReminders,
    )
    .head(
      requireAuth,
      requireAnyAuthenticatedRole,
      validateQueryMiddleware(listRemindersQuerySchema),
      handleListReminders,
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD']));
    });

  router
    .route('/process-due')
    .post(requireInternalOrAdmin, validateBody(processDueRemindersBodySchema), async (req, res) => {
      const actor = processDueActorMap.get(req) ?? Object.freeze({ source: 'INTERNAL_WORKER' });
      const payload = getValidatedBody<ProcessDueRemindersBodyInput>(req);
      const context = resolveRequestContext(req);
      const summary = await remindersService.processDueReminders(payload, {
        actor,
        requestId: context.requestId,
      });
      sendSuccess(res, summary);
    })
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['POST']));
    });

  router
    .route('/:id/read')
    .patch(
      requireAuth,
      requireAnyAuthenticatedRole,
      validateParams(reminderIdParamsSchema),
      async (req, res) => {
        const auth = requireAuthContext(req);
        const params = getValidatedParams<ReminderIdParams>(req);
        const updated = await remindersService.markAsRead(auth.user, params.id);
        sendSuccess(res, updated);
      },
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['PATCH']));
    });

  return router;
}
