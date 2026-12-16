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
import {
  getValidatedBody,
  getValidatedQuery,
  validateBody,
  validateQueryMiddleware,
} from '../../lib/validation.js';
import {
  createComplaintBodySchema,
  listComplaintsQuerySchema,
  type CreateComplaintBodyInput,
  type ListComplaintsQueryInput,
} from '../complaints/schemas.js';
import {
  agentIngredientsQuerySchema,
  agentInvoicesQuerySchema,
  agentKpiQuerySchema,
  agentMenusQuerySchema,
  agentOrderEstimateBodySchema,
  agentOrdersQuerySchema,
  agentScheduleQuerySchema,
  type AgentIngredientsQueryInput,
  type AgentInvoicesQueryInput,
  type AgentKpiQueryInput,
  type AgentMenusQueryInput,
  type AgentOrderEstimateBodyInput,
  type AgentOrdersQueryInput,
  type AgentScheduleQueryInput,
} from './schemas.js';
import type { AgentToolAuditName, AgentToolsService } from './service.js';
import type { AgentActorAudience, AgentActorContext, AgentActorRole } from './types.js';

export const ACTOR_ROLE_HEADER = 'X-Actor-Role';
export const ACTOR_ID_HEADER = 'X-Actor-Id';
export const ACTOR_AUDIENCE_HEADER = 'X-Actor-Audience';
export const CUSTOMER_ID_HEADER = 'X-Customer-Id';
export const VERIFIED_PHONE_HEADER = 'X-Verified-Phone';

const CRLF_REGEX = /[\r\n]/;
const actorContextMap = new WeakMap<ExpressRequest, AgentActorContext>();

function sanitizeHeaderValue(raw: string | undefined, maxLen = 64): string | null {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed.length === 0 || trimmed.length > maxLen || CRLF_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function extractActorContext(
  req: ExpressRequest,
  tool: AgentToolAuditName,
  service: AgentToolsService,
): AgentActorContext {
  const rawRole = req.get(ACTOR_ROLE_HEADER)?.trim();
  const rawAudience = req.get(ACTOR_AUDIENCE_HEADER)?.trim().toUpperCase();
  const actorId = sanitizeHeaderValue(req.get(ACTOR_ID_HEADER), 64);
  const customerId = sanitizeHeaderValue(req.get(CUSTOMER_ID_HEADER), 64);
  const verifiedPhone = sanitizeHeaderValue(req.get(VERIFIED_PHONE_HEADER), 32);

  const isInternalRole = rawRole === 'ADMIN' || rawRole === 'STAFF';
  const isExternalRole = rawRole === 'CUSTOMER' || rawRole === 'GUEST';

  let audience: AgentActorAudience | null = null;
  if (rawAudience === undefined || rawAudience === '') {
    audience = isInternalRole ? 'INTERNAL' : isExternalRole ? 'EXTERNAL' : null;
  } else if (rawAudience === 'INTERNAL' || rawAudience === 'EXTERNAL') {
    audience = rawAudience;
  }

  const validAlignment =
    (audience === 'INTERNAL' && isInternalRole) || (audience === 'EXTERNAL' && isExternalRole);

  if (!audience || !validAlignment) {
    const context = resolveRequestContext(req);
    service.logRbacDenial({
      event: 'agent_tool_rbac_denied',
      tool,
      actorRole: rawRole ?? null,
      actorId,
      requestId: context.requestId,
      instance: context.instance,
      reason: 'Missing or invalid X-Actor-Role / X-Actor-Audience header on agent tool request.',
    });
    throw createForbiddenError(
      'Valid X-Actor-Role and aligned X-Actor-Audience context headers are required.',
    );
  }

  return Object.freeze({
    audience,
    role: rawRole as AgentActorRole,
    actorId,
    customerId,
    verifiedPhone,
  });
}

function createRequireActorContext(
  tool: AgentToolAuditName,
  service: AgentToolsService,
  allowedRoles: readonly AgentActorRole[],
  allowedAudiences: readonly AgentActorAudience[] = ['INTERNAL'],
): RequestHandler {
  return (req: ExpressRequest, _res: ExpressResponse, next: NextFunction): void => {
    try {
      const actor = extractActorContext(req, tool, service);
      const actorAudience = actor.audience ?? 'INTERNAL';
      if (!allowedAudiences.includes(actorAudience) || !allowedRoles.includes(actor.role)) {
        const context = resolveRequestContext(req);
        service.logRbacDenial({
          event: 'agent_tool_rbac_denied',
          tool,
          actorRole: actor.role,
          actorId: actor.actorId,
          requestId: context.requestId,
          instance: context.instance,
          reason: `Role ${actor.role} (${actorAudience}) is not permitted to access agent tool "${tool}".`,
        });
        throw createForbiddenError(
          tool === 'invoices'
            ? 'Only ADMIN or verified CUSTOMER users are authorized to access invoice details.'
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
  const requireOrdersActor = createRequireActorContext(
    'orders',
    service,
    ['ADMIN', 'STAFF', 'CUSTOMER'],
    ['INTERNAL', 'EXTERNAL'],
  );
  const requireScheduleActor = createRequireActorContext(
    'schedule',
    service,
    ['ADMIN', 'STAFF'],
    ['INTERNAL'],
  );
  const requireInvoicesActor = createRequireActorContext(
    'invoices',
    service,
    ['ADMIN', 'CUSTOMER'],
    ['INTERNAL', 'EXTERNAL'],
  );
  const requireIngredientsActor = createRequireActorContext(
    'ingredients',
    service,
    ['ADMIN', 'STAFF'],
    ['INTERNAL'],
  );
  const requireMenusActor = createRequireActorContext(
    'menus',
    service,
    ['ADMIN', 'STAFF', 'CUSTOMER', 'GUEST'],
    ['INTERNAL', 'EXTERNAL'],
  );
  const requireOrderEstimateActor = createRequireActorContext(
    'order-estimate',
    service,
    ['ADMIN', 'STAFF', 'CUSTOMER', 'GUEST'],
    ['INTERNAL', 'EXTERNAL'],
  );
  const requireCreateComplaintActor = createRequireActorContext(
    'complaints',
    service,
    ['ADMIN', 'STAFF', 'CUSTOMER', 'GUEST'],
    ['INTERNAL', 'EXTERNAL'],
  );
  const requireListComplaintsActor = createRequireActorContext(
    'complaints',
    service,
    ['ADMIN', 'STAFF', 'CUSTOMER'],
    ['INTERNAL', 'EXTERNAL'],
  );
  const requireKpiActor = createRequireActorContext('kpi', service, ['ADMIN'], ['INTERNAL']);

  const handleOrders: RequestHandler = async (req, res) => {
    const actor = getActorContext(req);
    const context = resolveRequestContext(req);
    const query = getValidatedQuery<AgentOrdersQueryInput>(req);
    const items = await service.lookupOrders(actor, query, {
      requestId: context.requestId,
      instance: context.instance,
    });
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

  const handleMenus: RequestHandler = async (req, res) => {
    const actor = getActorContext(req);
    const query = getValidatedQuery<AgentMenusQueryInput>(req);
    const items = await service.lookupMenus(actor, query);
    sendSuccess(res, items);
  };

  const handleOrderEstimate: RequestHandler = async (req, res) => {
    const actor = getActorContext(req);
    const body = getValidatedBody<AgentOrderEstimateBodyInput>(req);
    const estimate = await service.calculateOrderEstimate(actor, body);
    sendSuccess(res, estimate);
  };

  const handleCreateComplaint: RequestHandler = async (req, res) => {
    const actor = getActorContext(req);
    const body = getValidatedBody<CreateComplaintBodyInput>(req);
    const result = await service.createComplaintTicket(actor, body);
    sendSuccess(res, result, { status: result.isDuplicate ? 200 : 201 });
  };

  const handleListComplaints: RequestHandler = async (req, res) => {
    const actor = getActorContext(req);
    const query = getValidatedQuery<ListComplaintsQueryInput>(req);
    const items = await service.listComplaintTickets(actor, query);
    sendSuccess(res, items);
  };

  const handleKpi: RequestHandler = async (req, res) => {
    const actor = getActorContext(req);
    const context = resolveRequestContext(req);
    const query = getValidatedQuery<AgentKpiQueryInput>(req);
    const result = await service.lookupBusinessKpi(actor, query, {
      requestId: context.requestId,
      instance: context.instance,
    });
    sendSuccess(res, result);
  };

  const rejectNonGet: RequestHandler = (
    _req: ExpressRequest,
    _res: ExpressResponse,
    next: NextFunction,
  ) => {
    next(createMethodNotAllowedError(['GET', 'HEAD']));
  };

  const rejectNonPost: RequestHandler = (
    _req: ExpressRequest,
    _res: ExpressResponse,
    next: NextFunction,
  ) => {
    next(createMethodNotAllowedError(['POST']));
  };

  const rejectNonGetOrPost: RequestHandler = (
    _req: ExpressRequest,
    _res: ExpressResponse,
    next: NextFunction,
  ) => {
    next(createMethodNotAllowedError(['GET', 'HEAD', 'POST']));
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
      requireInvoicesActor,
      validateQueryMiddleware(agentInvoicesQuerySchema),
      handleInvoices,
    )
    .head(
      verifyInternalToken,
      requireInvoicesActor,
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

  router
    .route('/menus')
    .get(
      verifyInternalToken,
      requireMenusActor,
      validateQueryMiddleware(agentMenusQuerySchema),
      handleMenus,
    )
    .head(
      verifyInternalToken,
      requireMenusActor,
      validateQueryMiddleware(agentMenusQuerySchema),
      handleMenus,
    )
    .all(rejectNonGet);

  router
    .route('/order-estimate')
    .post(
      verifyInternalToken,
      requireOrderEstimateActor,
      validateBody(agentOrderEstimateBodySchema),
      handleOrderEstimate,
    )
    .all(rejectNonPost);

  router
    .route('/complaints')
    .get(
      verifyInternalToken,
      requireListComplaintsActor,
      validateQueryMiddleware(listComplaintsQuerySchema),
      handleListComplaints,
    )
    .head(
      verifyInternalToken,
      requireListComplaintsActor,
      validateQueryMiddleware(listComplaintsQuerySchema),
      handleListComplaints,
    )
    .post(
      verifyInternalToken,
      requireCreateComplaintActor,
      validateBody(createComplaintBodySchema),
      handleCreateComplaint,
    )
    .all(rejectNonGetOrPost);

  router
    .route('/kpi')
    .get(
      verifyInternalToken,
      requireKpiActor,
      validateQueryMiddleware(agentKpiQuerySchema),
      handleKpi,
    )
    .head(
      verifyInternalToken,
      requireKpiActor,
      validateQueryMiddleware(agentKpiQuerySchema),
      handleKpi,
    )
    .all(rejectNonGet);

  return router;
}
