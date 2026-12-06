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
import { createRequireAuth, requireAuthContext, requireRole } from '../auth/middleware.js';
import type { AuthService } from '../auth/service.js';
import {
  createOrderBodySchema,
  listOrdersQuerySchema,
  orderIdParamsSchema,
  orderScheduleQuerySchema,
  updateOrderBodySchema,
  updateOrderStatusBodySchema,
  type ListOrdersQueryInput,
  type OrderIdParamsInput,
  type OrderScheduleQueryInput,
} from './schemas.js';
import type { OrdersService } from './service.js';
import type { CreateOrderInput, UpdateOrderInput, UpdateOrderStatusInput } from './types.js';

export function createOrdersRouter(ordersService: OrdersService, authService: AuthService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const requireOrdersRole = requireRole('ADMIN', 'STAFF');

  const handleListOrders: RequestHandler = async (req, res) => {
    const auth = requireAuthContext(req);
    const pagination = parsePaginationQuery(req);
    const query = getValidatedQuery<ListOrdersQueryInput>(req);

    const result = await ordersService.listOrders(
      pagination,
      {
        status: query.status,
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        search: query.search,
        sortBy: query.sortBy,
        sortOrder: query.sortOrder,
      },
      auth.user,
    );

    sendPaginated(res, result.items, result.pagination);
  };

  const handleCreateOrder: RequestHandler = async (req, res) => {
    const auth = requireAuthContext(req);
    const payload = getValidatedBody<CreateOrderInput>(req);
    const created = await ordersService.createOrder(payload, auth.user);

    sendCreated(res, created, {
      location: `/api/v1/orders/${created.id}`,
    });
  };

  const handleGetSchedule: RequestHandler = async (req, res) => {
    const auth = requireAuthContext(req);
    const pagination = parsePaginationQuery(req);
    const query = getValidatedQuery<OrderScheduleQueryInput>(req);

    const result = await ordersService.getOrderSchedule(
      pagination,
      {
        status: query.status,
        includeCancelled:
          query.includeCancelled === undefined ? undefined : query.includeCancelled === 'true',
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        search: query.search,
      },
      auth.user,
    );

    sendPaginated(res, result.items, result.pagination);
  };

  const handleGetOrderById: RequestHandler = async (req, res) => {
    const auth = requireAuthContext(req);
    const params = getValidatedParams<OrderIdParamsInput>(req);
    const order = await ordersService.getOrderById(params.id, auth.user);

    sendSuccess(res, order);
  };

  const handleUpdateOrder: RequestHandler = async (req, res) => {
    const auth = requireAuthContext(req);
    const params = getValidatedParams<OrderIdParamsInput>(req);
    const payload = getValidatedBody<UpdateOrderInput>(req);
    const updated = await ordersService.updateOrder(params.id, payload, auth.user);

    sendSuccess(res, updated);
  };

  const handleUpdateOrderStatus: RequestHandler = async (req, res) => {
    const auth = requireAuthContext(req);
    const params = getValidatedParams<OrderIdParamsInput>(req);
    const payload = getValidatedBody<UpdateOrderStatusInput>(req);
    const updated = await ordersService.updateOrderStatus(params.id, payload, auth.user);

    sendSuccess(res, updated);
  };

  router
    .route('/')
    .get(
      requireAuth,
      requireOrdersRole,
      validateQueryMiddleware(listOrdersQuerySchema),
      handleListOrders,
    )
    .head(
      requireAuth,
      requireOrdersRole,
      validateQueryMiddleware(listOrdersQuerySchema),
      handleListOrders,
    )
    .post(requireAuth, requireOrdersRole, validateBody(createOrderBodySchema), handleCreateOrder)
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD', 'POST']));
    });

  // IMPORTANT: /schedule MUST be registered before /:id so Express does not match "schedule" as an order ID.
  router
    .route('/schedule')
    .get(
      requireAuth,
      requireOrdersRole,
      validateQueryMiddleware(orderScheduleQuerySchema),
      handleGetSchedule,
    )
    .head(
      requireAuth,
      requireOrdersRole,
      validateQueryMiddleware(orderScheduleQuerySchema),
      handleGetSchedule,
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD']));
    });

  router
    .route('/:id/status')
    .patch(
      requireAuth,
      requireOrdersRole,
      validateParams(orderIdParamsSchema),
      validateBody(updateOrderStatusBodySchema),
      handleUpdateOrderStatus,
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['PATCH']));
    });

  router
    .route('/:id')
    .get(requireAuth, requireOrdersRole, validateParams(orderIdParamsSchema), handleGetOrderById)
    .head(requireAuth, requireOrdersRole, validateParams(orderIdParamsSchema), handleGetOrderById)
    .patch(
      requireAuth,
      requireOrdersRole,
      validateParams(orderIdParamsSchema),
      validateBody(updateOrderBodySchema),
      handleUpdateOrder,
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD', 'PATCH']));
    });

  return router;
}
