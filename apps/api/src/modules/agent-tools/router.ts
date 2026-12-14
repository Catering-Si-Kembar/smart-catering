import {
  Router,
  type NextFunction,
  type Request as ExpressRequest,
  type RequestHandler,
  type Response as ExpressResponse,
} from 'express';
import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import { createForbiddenError, createMethodNotAllowedError } from '../../lib/errors.js';
import { requireInternalToken } from '../../lib/internal-auth.js';
import { resolveRequestContext } from '../../lib/request-context.js';
import { sendSuccess } from '../../lib/responses.js';
import { getValidatedQuery, validateQueryMiddleware } from '../../lib/validation.js';
import type { UserRole } from '../auth/types.js';
import {
  agentIngredientsQuerySchema,
  agentInvoicesQuerySchema,
  agentOrdersQuerySchema,
  agentScheduleQuerySchema,
  type AgentIngredientsQueryInput,
  type AgentInvoicesQueryInput,
  type AgentOrdersQueryInput,
  type AgentScheduleQueryInput,
} from './schemas.js';
import type { AgentToolsService } from './service.js';
import type { AgentActorContext } from './types.js';

export const ACTOR_ROLE_HEADER = 'X-Actor-Role';
export const ACTOR_ID_HEADER = 'X-Actor-Id';

const CRLF_REGEX = /[\r\n]/;
const actorContextMap = new WeakMap<ExpressRequest, AgentActorContext>();

function extractActorContext(
  req: ExpressRequest,
  tool: 'orders' | 'schedule' | 'invoices' | 'ingredients',
  service: AgentToolsService,
): AgentActorContext {
  const rawRole = req.get(ACTOR_ROLE_HEADER)?.trim();
  const rawActorId = req.get(ACTOR_ID_HEADER)?.trim();
  const actorId =
    rawActorId && rawActorId.length > 0 && rawActorId.length <= 64 && !CRLF_REGEX.test(rawActorId)
      ? rawActorId
      : null;

  if (rawRole !== 'ADMIN' && rawRole !== 'STAFF') {
    const context = resolveRequestContext(req);
    service.logRbacDenial({
      event: 'agent_tool_rbac_denied',
      tool,
      actorRole: rawRole ?? null,
      actorId,
      requestId: context.requestId,
      instance: context.instance,
      reason: 'Missing or invalid X-Actor-Role header on internal agent tool request.',
    });
    throw createForbiddenError('Valid X-Actor-Role context header (ADMIN or STAFF) is required.');
  }

  return Object.freeze({
    role: rawRole as UserRole,
    actorId,
  });
}

function createRequireActorContext(
  tool: 'orders' | 'schedule' | 'invoices' | 'ingredients',
  service: AgentToolsService,
  allowedRoles: readonly UserRole[],
): RequestHandler {
  return (req: ExpressRequest, _res: ExpressResponse, next: NextFunction): void => {
    try {
      const actor = extractActorContext(req, tool, service);
      if (!allowedRoles.includes(actor.role)) {
        const context = resolveRequestContext(req);
        service.logRbacDenial({
          event: 'agent_tool_rbac_denied',
          tool,
          actorRole: actor.role,
          actorId: actor.actorId,
          requestId: context.requestId,
          instance: context.instance,
          reason: `Role ${actor.role} is not permitted to access internal agent tool "${tool}".`,
        });
        throw createForbiddenError(
          tool === 'invoices'
            ? 'Only ADMIN users are authorized to access invoice and payment details.'
            : 'You do not have permission to access this internal tool.',
        );
      }
      actorContextMap.set(req, actor);
      next();
    } catch (error) {
      next(error);
    }
  };
}

function getActorContext(req: ExpressRequest): AgentActorContext {
  const actor = actorContextMap.get(req);
  if (!actor) {
    throw createForbiddenError('Valid X-Actor-Role context header (ADMIN or STAFF) is required.');
  }
  return actor;
}

export function createAgentToolsRouter(
  service: AgentToolsService,
  envOverride?: RuntimeEnvironment,
): Router {
  const router = Router();
  const verifyInternalToken = requireInternalToken(envOverride);
  const requireOrdersActor = createRequireActorContext('orders', service, ['ADMIN', 'STAFF']);
  const requireScheduleActor = createRequireActorContext('schedule', service, ['ADMIN', 'STAFF']);
  const requireInvoicesAdmin = createRequireActorContext('invoices', service, ['ADMIN']);
  const requireIngredientsActor = createRequireActorContext('ingredients', service, [
    'ADMIN',
    'STAFF',
  ]);

  const handleOrders: RequestHandler = async (req, res) => {
    const actor = getActorContext(req);
    const query = getValidatedQuery<AgentOrdersQueryInput>(req);
    const items = await service.lookupOrders(actor, query);
    sendSuccess(res, items);
  };

  const handleSchedule: RequestHandler = async (req, res) => {
    const query = getValidatedQuery<AgentScheduleQueryInput>(req);
    const items = await service.lookupSchedule(query);
    sendSuccess(res, items);
  };

  const handleInvoices: RequestHandler = async (req, res) => {
    const actor = getActorContext(req);
    const context = resolveRequestContext(req);
    const query = getValidatedQuery<AgentInvoicesQueryInput>(req);
    const items = await service.lookupInvoices(actor, query, {
      requestId: context.requestId,
      instance: context.instance,
    });
    sendSuccess(res, items);
  };

  const handleIngredients: RequestHandler = async (req, res) => {
    const query = getValidatedQuery<AgentIngredientsQueryInput>(req);
    const items = await service.calculateMenuIngredients(query);
    sendSuccess(res, items);
  };

  const rejectNonGet: RequestHandler = (
    _req: ExpressRequest,
    _res: ExpressResponse,
    next: NextFunction,
  ) => {
    next(createMethodNotAllowedError(['GET', 'HEAD']));
  };

  router
    .route('/orders')
    .get(
      verifyInternalToken,
      requireOrdersActor,
      validateQueryMiddleware(agentOrdersQuerySchema),
      handleOrders,
    )
    .head(
      verifyInternalToken,
      requireOrdersActor,
      validateQueryMiddleware(agentOrdersQuerySchema),
      handleOrders,
    )
    .all(rejectNonGet);

  router
    .route('/schedule')
    .get(
      verifyInternalToken,
      requireScheduleActor,
      validateQueryMiddleware(agentScheduleQuerySchema),
      handleSchedule,
    )
    .head(
      verifyInternalToken,
      requireScheduleActor,
      validateQueryMiddleware(agentScheduleQuerySchema),
      handleSchedule,
    )
    .all(rejectNonGet);

  router
    .route('/invoices')
    .get(
      verifyInternalToken,
      requireInvoicesAdmin,
      validateQueryMiddleware(agentInvoicesQuerySchema),
      handleInvoices,
    )
    .head(
      verifyInternalToken,
      requireInvoicesAdmin,
      validateQueryMiddleware(agentInvoicesQuerySchema),
      handleInvoices,
    )
    .all(rejectNonGet);

  router
    .route('/ingredients')
    .get(
      verifyInternalToken,
      requireIngredientsActor,
      validateQueryMiddleware(agentIngredientsQuerySchema),
      handleIngredients,
    )
    .head(
      verifyInternalToken,
      requireIngredientsActor,
      validateQueryMiddleware(agentIngredientsQuerySchema),
      handleIngredients,
    )
    .all(rejectNonGet);

  return router;
}
