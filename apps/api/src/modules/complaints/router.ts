import { Router, type RequestHandler } from 'express';
import { createMethodNotAllowedError } from '../../lib/errors.js';
import { parsePaginationQuery } from '../../lib/pagination.js';
import { sendPaginated, sendSuccess } from '../../lib/responses.js';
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
  adminListComplaintsQuerySchema,
  complaintIdParamsSchema,
  updateComplaintBodySchema,
  type AdminListComplaintsQueryInput,
  type ComplaintIdParams,
  type UpdateComplaintBodyInput,
} from './schemas.js';
import type { ComplaintsService } from './service.js';

export function createComplaintsRouter(
  authService: AuthService,
  complaintsService: ComplaintsService,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const requireAdmin = requireRole('ADMIN');

  const handleListComplaints: RequestHandler = async (req, res) => {
    const query = getValidatedQuery<AdminListComplaintsQueryInput>(req);
    const pagination = parsePaginationQuery(req);
    const result = await complaintsService.listAdminComplaints(query, pagination);
    sendPaginated(
      res,
      {
        items: result.items,
        counts: result.counts,
      },
      {
        page: pagination.page,
        limit: pagination.limit,
        total: result.total,
      },
    );
  };

  router
    .route('/')
    .get(
      requireAuth,
      requireAdmin,
      validateQueryMiddleware(adminListComplaintsQuerySchema),
      handleListComplaints,
    )
    .head(
      requireAuth,
      requireAdmin,
      validateQueryMiddleware(adminListComplaintsQuerySchema),
      handleListComplaints,
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD']));
    });

  router
    .route('/:id')
    .patch(
      requireAuth,
      requireAdmin,
      validateParams(complaintIdParamsSchema),
      validateBody(updateComplaintBodySchema),
      async (req, res) => {
        const params = getValidatedParams<ComplaintIdParams>(req);
        const body = getValidatedBody<UpdateComplaintBodyInput>(req);
        const updated = await complaintsService.updateAdminComplaint(params.id, body);
        sendSuccess(res, updated);
      },
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['PATCH']));
    });

  return router;
}
