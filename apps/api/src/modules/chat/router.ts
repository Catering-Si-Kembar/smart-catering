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
    .route('/messages/stream')
    .post(
      requireAuth,
      requireAnyAuthenticatedRole,
      validateBody(sendChatMessageBodySchema),
      async (req, res) => {
        const auth = requireAuthContext(req);
        const payload = getValidatedBody<SendChatMessageInput>(req);

        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();

        let clientClosed = false;
        req.on('close', () => {
          clientClosed = true;
        });

        const writeEvent = (event: string, data: unknown) => {
          if (clientClosed || res.writableEnded) return;
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };

        try {
          const data = await chatService.sendMessage({
            user: auth.user,
            message: payload.message,
            sessionId: payload.sessionId,
            request: req,
          });

          writeEvent('meta', {
            sessionId: data.sessionId,
            toolsCalled: data.toolsCalled,
            sources: data.sources,
            isFallback: data.isFallback,
          });

          const tokens = data.reply.match(/\S+\s*/g) ?? [data.reply];
          const chunkSize = tokens.length > 80 ? 3 : 2;
          for (let i = 0; i < tokens.length; i += chunkSize) {
            if (clientClosed) break;
            const delta = tokens.slice(i, i + chunkSize).join('');
            writeEvent('delta', { text: delta });
            await new Promise((resolve) => setTimeout(resolve, 16));
          }

          writeEvent('done', data);
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Gagal memproses pesan AI.';
          writeEvent('error', { message });
        } finally {
          if (!res.writableEnded) {
            res.end();
          }
        }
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
