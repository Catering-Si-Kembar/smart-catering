import { Router, type Request as ExpressRequest, type RequestHandler } from 'express';
import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import { createForbiddenError, createMethodNotAllowedError } from '../../lib/errors.js';
import { requireInternalToken } from '../../lib/internal-auth.js';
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
import type { UserRole } from '../auth/types.js';
import {
  agentToolScheduleQuerySchema,
  agentToolSearchQuerySchema,
  listChatSessionsQuerySchema,
  listSessionMessagesQuerySchema,
  sendChatMessageBodySchema,
  sessionIdParamsSchema,
  type AgentToolScheduleQueryInput,
  type AgentToolSearchQueryInput,
  type SessionIdParamsInput,
} from './schemas.js';
import type { AgentToolsService, ChatService } from './service.js';
import type { AgentActorContext, SendChatMessageInput } from './types.js';

const ACTOR_ROLE_HEADER = 'x-actor-role';
const ACTOR_ID_HEADER = 'x-actor-id';

const agentActorContextMap = new WeakMap<ExpressRequest, AgentActorContext>();

function extractAgentActorContext(req: ExpressRequest): AgentActorContext {
  const rawRole = req.get(ACTOR_ROLE_HEADER)?.trim().toUpperCase() ?? '';
  if (rawRole !== 'ADMIN' && rawRole !== 'STAFF') {
    throw createForbiddenError('Valid X-Actor-Role header (ADMIN or STAFF) is required.');
  }

  const rawActorId = req.get(ACTOR_ID_HEADER)?.trim();
  const context = resolveRequestContext(req);
  return {
    role: rawRole as UserRole,
    actorId: rawActorId && rawActorId.length > 0 ? rawActorId : undefined,
    requestId: context.requestId,
  };
}

function getAgentActorContext(req: ExpressRequest): AgentActorContext {
  const existing = agentActorContextMap.get(req);
  if (existing) {
    return existing;
  }
  const parsed = extractAgentActorContext(req);
  agentActorContextMap.set(req, parsed);
  return parsed;
}

export function createChatRouter(authService: AuthService, chatService: ChatService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const requireAnyRole = requireRole('ADMIN', 'STAFF');

  const handleListSessions: RequestHandler = async (req, res) => {
    const auth = requireAuthContext(req);
    const pagination = parsePaginationQuery(req);
    const result = await chatService.listSessions(auth.user, pagination);
    sendPaginated(res, result.items, result.pagination);
  };

  const handleListSessionMessages: RequestHandler = async (req, res) => {
    const auth = requireAuthContext(req);
    const params = getValidatedParams<SessionIdParamsInput>(req);
    const pagination = parsePaginationQuery(req);
    const context = resolveRequestContext(req);
    const result = await chatService.listSessionMessages(auth.user, params.sessionId, pagination, {
      requestId: context.requestId,
    });
    sendPaginated(res, result.items, result.pagination);
  };

  router
    .route('/messages')
    .post(
      requireAuth,
      requireAnyRole,
      validateBody(sendChatMessageBodySchema),
      async (req, res) => {
        const auth = requireAuthContext(req);
        const payload = getValidatedBody<SendChatMessageInput>(req);
        const context = resolveRequestContext(req);
        const result = await chatService.sendMessage(auth.user, payload, {
          requestId: context.requestId,
        });
        sendSuccess(res, result);
      },
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['POST']));
    });

  router
    .route('/sessions')
    .get(
      requireAuth,
      requireAnyRole,
      validateQueryMiddleware(listChatSessionsQuerySchema),
      handleListSessions,
    )
    .head(
      requireAuth,
      requireAnyRole,
      validateQueryMiddleware(listChatSessionsQuerySchema),
      handleListSessions,
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD']));
    });

  router
    .route('/sessions/:sessionId/messages')
    .get(
      requireAuth,
      requireAnyRole,
      validateParams(sessionIdParamsSchema),
      validateQueryMiddleware(listSessionMessagesQuerySchema),
      handleListSessionMessages,
    )
    .head(
      requireAuth,
      requireAnyRole,
      validateParams(sessionIdParamsSchema),
      validateQueryMiddleware(listSessionMessagesQuerySchema),
      handleListSessionMessages,
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD']));
    });

  return router;
}

export function createInternalAgentToolsRouter(
  agentToolsService: AgentToolsService,
  envOverride?: RuntimeEnvironment,
): Router {
  const router = Router();
  const requireInternal = requireInternalToken(envOverride);

  const requireValidActor: RequestHandler = (req, _res, next) => {
    try {
      agentActorContextMap.set(req, extractAgentActorContext(req));
      next();
    } catch (error) {
      next(error);
    }
  };

  router
    .route('/orders')
    .get(
      requireInternal,
      requireValidActor,
      validateQueryMiddleware(agentToolSearchQuerySchema),
      async (req, res) => {
        const actor = getAgentActorContext(req);
        const query = getValidatedQuery<AgentToolSearchQueryInput>(req);
        const orders = await agentToolsService.getOrders(actor, query.q);
        sendSuccess(res, orders);
      },
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET']));
    });

  router
    .route('/schedule')
    .get(
      requireInternal,
      requireValidActor,
      validateQueryMiddleware(agentToolScheduleQuerySchema),
      async (req, res) => {
        const query = getValidatedQuery<AgentToolScheduleQueryInput>(req);
        const schedule = await agentToolsService.getProductionSchedule(query);
        sendSuccess(res, schedule);
      },
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET']));
    });

  router
    .route('/invoices')
    .get(
      requireInternal,
      (req, _res, next) => {
        try {
          const actor = extractAgentActorContext(req);
          agentActorContextMap.set(req, actor);
          agentToolsService.assertInvoiceAccess(actor);
          next();
        } catch (error) {
          next(error);
        }
      },
      validateQueryMiddleware(agentToolSearchQuerySchema),
      async (req, res) => {
        const actor = getAgentActorContext(req);
        const query = getValidatedQuery<AgentToolSearchQueryInput>(req);
        const invoices = await agentToolsService.getInvoices(actor, query.q);
        sendSuccess(res, invoices);
      },
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET']));
    });

  return router;
}
