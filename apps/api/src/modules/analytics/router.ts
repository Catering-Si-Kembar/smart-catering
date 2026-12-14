import { Router, type RequestHandler } from 'express';
import { createMethodNotAllowedError } from '../../lib/errors.js';
import { REQUEST_ID_HEADER, resolveRequestContext } from '../../lib/request-context.js';
import { sendSuccess } from '../../lib/responses.js';
import {
  getValidatedBody,
  getValidatedQuery,
  validateBody,
  validateQueryMiddleware,
} from '../../lib/validation.js';
import {
  createRequireAuth,
  requireAdmin,
  requireAuthContext,
  type AuthService,
} from '../auth/index.js';
import {
  analyticsInsightBodySchema,
  analyticsQuerySchema,
  analyticsReportQuerySchema,
  toAnalyticsFilter,
  type AnalyticsInsightBodyInput,
  type AnalyticsQueryInput,
  type AnalyticsReportQueryInput,
} from './schemas.js';
import type { AnalyticsService } from './service.js';

export function createAnalyticsRouter(
  analyticsService: AnalyticsService,
  authService: AuthService,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const requireAdminRole = requireAdmin();
  const guard = [requireAuth, requireAdminRole];

  const handleOverview: RequestHandler = async (req, res) => {
    const filter = toAnalyticsFilter(getValidatedQuery<AnalyticsQueryInput>(req));
    sendSuccess(res, await analyticsService.getOverview(filter));
  };

  const handleInsights: RequestHandler = async (req, res) => {
    const auth = requireAuthContext(req);
    const filter = toAnalyticsFilter(getValidatedBody<AnalyticsInsightBodyInput>(req) ?? {});
    const result = await analyticsService.generateInsight(
      filter,
      { id: auth.user.id, role: auth.user.role },
      { request: req },
    );
    sendSuccess(res, result);
  };

  const handleReportPdf: RequestHandler = async (req, res) => {
    const auth = requireAuthContext(req);
    const query = getValidatedQuery<AnalyticsReportQueryInput>(req);
    const pdf = await analyticsService.generateReportPdf(
      toAnalyticsFilter(query),
      { id: auth.user.id, role: auth.user.role },
      { includeInsight: query.includeInsight !== 'false', call: { request: req } },
    );
    const context = resolveRequestContext(req);

    res.status(200);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
    res.setHeader('Content-Length', String(pdf.buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(REQUEST_ID_HEADER, context.requestId);
    res.send(pdf.buffer);
  };

  const handleForecastIngredients: RequestHandler = async () => {
    await analyticsService.getForecastIngredients();
  };

  router
    .route('/overview')
    .get(...guard, validateQueryMiddleware(analyticsQuerySchema), handleOverview)
    .all((_req, _res, next) => next(createMethodNotAllowedError(['GET'])));

  router
    .route('/insights')
    .post(...guard, validateBody(analyticsInsightBodySchema), handleInsights)
    .all((_req, _res, next) => next(createMethodNotAllowedError(['POST'])));

  router
    .route('/report/pdf')
    .get(...guard, validateQueryMiddleware(analyticsReportQuerySchema), handleReportPdf)
    .all((_req, _res, next) => next(createMethodNotAllowedError(['GET'])));

  router
    .route('/forecast-ingredients')
    .get(...guard, handleForecastIngredients)
    .all((_req, _res, next) => next(createMethodNotAllowedError(['GET'])));

  return router;
}
