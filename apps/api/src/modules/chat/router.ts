import { Router, type RequestHandler } from 'express';
import { createMethodNotAllowedError } from '../../lib/errors.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import { sendPaginated, sendSuccess } from '../../lib/responses.js';
import {
  getValidatedBody,
  getValidatedParams,
  validateBody,
  validateParams,
  validateQueryMiddleware,
} from '../../lib/validation.js';
import { createRequireAuth, requireAuthContext, requireRole } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import {
  chatPaginationQuerySchema,
  chatSessionParamsSchema,
  sendChatMessageBodySchema,
  type ChatSessionParams,
  type SendChatMessageInput,
} from './schemas.js';
import type { ChatService } from './service.js';

export function createChatRouter(authService: AuthService, chatService: ChatService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const requireAnyAuthenticatedRole = requireRole('ADMIN', 'STAFF');

  const handleListSessions: RequestHandler = async (req, res) => {
    const auth = requireAuthContext(req);
    const pagination = parsePaginationQuery(req);
    const result = await chatService.listSessions(auth.user.id, pagination);
    sendPaginated(res, result.items, {
      page: pagination.page,
      limit: pagination.limit,
      total: result.total,
    });
  };

  const handleListMessages: RequestHandler = async (req, res) => {
    const auth = requireAuthContext(req);
    const params = getValidatedParams<ChatSessionParams>(req);
    const pagination = parsePaginationQuery(req);
    const result = await chatService.listSessionMessages(
      auth.user.id,
      params.sessionId,
      pagination,
    );
    sendPaginated(res, result.items, {
      page: pagination.page,
      limit: pagination.limit,
      total: result.total,
    });
  };

  router
    .route('/messages')
    .post(
      requireAuth,
      requireAnyAuthenticatedRole,
      validateBody(sendChatMessageBodySchema),
      async (req, res) => {
        const auth = requireAuthContext(req);
        const payload = getValidatedBody<SendChatMessageInput>(req);
        const data = await chatService.sendMessage({
          user: auth.user,
          message: payload.message,
          sessionId: payload.sessionId,
          request: req,
        });
        sendSuccess(res, data);
      },
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['POST']));
    });

  router
    .route('/sessions')
    .get(
      requireAuth,
      requireAnyAuthenticatedRole,
      validateQueryMiddleware(chatPaginationQuerySchema),
      handleListSessions,
    )
    .head(
      requireAuth,
      requireAnyAuthenticatedRole,
      validateQueryMiddleware(chatPaginationQuerySchema),
      handleListSessions,
    )
    .delete(requireAuth, requireAnyAuthenticatedRole, async (req, res, next) => {
      try {
        const auth = requireAuthContext(req);
        const result = await chatService.deleteAllSessions(auth.user.id);
        sendSuccess(res, result);
      } catch (error) {
        next(error);
      }
    })
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD', 'DELETE']));
    });

  router
    .route('/sessions/:sessionId')
    .delete(
      requireAuth,
      requireAnyAuthenticatedRole,
      validateParams(chatSessionParamsSchema),
      async (req, res, next) => {
        try {
          const auth = requireAuthContext(req);
          const { sessionId } = getValidatedParams<ChatSessionParams>(req);
          await chatService.deleteSession(auth.user.id, sessionId);
          sendSuccess(res, { deleted: true, sessionId });
        } catch (error) {
          next(error);
        }
      },
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['DELETE']));
    });

  router
    .route('/sessions/:sessionId/messages')
    .get(
      requireAuth,
      requireAnyAuthenticatedRole,
      validateParams(chatSessionParamsSchema),
      validateQueryMiddleware(chatPaginationQuerySchema),
      handleListMessages,
    )
    .head(
      requireAuth,
      requireAnyAuthenticatedRole,
      validateParams(chatSessionParamsSchema),
      validateQueryMiddleware(chatPaginationQuerySchema),
      handleListMessages,
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD']));
    });

  return router;
}
