import { Router, type RequestHandler } from 'express';
import Joi from 'joi';
import multer from 'multer';
import {
  createMethodNotAllowedError,
  createValidationError,
  type ApiHttpError,
} from '../../lib/errors.js';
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
  analyticsForecastIngredientsQuerySchema,
  analyticsInsightBodySchema,
  analyticsQuerySchema,
  analyticsReportQuerySchema,
  toAnalyticsFilter,
  type AnalyticsForecastIngredientsQueryInput,
  type AnalyticsInsightBodyInput,
  type AnalyticsQueryInput,
  type AnalyticsReportQueryInput,
} from './schemas.js';
import type { AnalyticsService } from './service.js';

/** Matches the BFF / Vercel request-body ceiling (apps/web MAX_ANALYTICS_UPLOAD_BYTES). */
export const MAX_ANALYTICS_UPLOAD_BYTES = 4 * 1024 * 1024;
export const ANALYTICS_UPLOAD_FIELD = 'file';

const uploadFieldsSchema = Joi.object({
  isSynthetic: Joi.string().valid('true', 'false').default('false'),
}).unknown(false);

function uploadValidationError(path: string, detail: string): ApiHttpError {
  return createValidationError([{ path, code: 'invalid_value', message: 'Invalid value' }], detail);
}

/** Multer in memory, one file, with its errors turned into RFC 9457 422 responses. */
function createUploadMiddleware(): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    defParamCharset: 'utf8',
    limits: { fileSize: MAX_ANALYTICS_UPLOAD_BYTES, files: 1, fields: 5, parts: 6 },
  }).single(ANALYTICS_UPLOAD_FIELD);

  return (req, res, next) => {
    if (!req.is('multipart/form-data')) {
      next(
        uploadValidationError(
          ANALYTICS_UPLOAD_FIELD,
          'Kirim file sebagai multipart/form-data dengan field "file".',
        ),
      );
      return;
    }
    upload(req, res, (error: unknown) => {
      if (!error) {
        next();
        return;
      }
      if (error instanceof multer.MulterError) {
        const detail =
          error.code === 'LIMIT_FILE_SIZE'
            ? 'Ukuran file melebihi batas 4 MB.'
            : error.code === 'LIMIT_UNEXPECTED_FILE' || error.code === 'LIMIT_FILE_COUNT'
              ? 'Kirim tepat satu file pada field "file".'
              : 'Permintaan unggah tidak valid.';
        next(uploadValidationError(error.field ?? ANALYTICS_UPLOAD_FIELD, detail));
        return;
      }
      next(uploadValidationError(ANALYTICS_UPLOAD_FIELD, 'Permintaan unggah tidak dapat dibaca.'));
    });
  };
}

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

  const handleUpload: RequestHandler = async (req, res) => {
    const file = req.file;
    if (!file) {
      throw uploadValidationError(
        ANALYTICS_UPLOAD_FIELD,
        'Pilih file .csv atau .xlsx untuk diunggah.',
      );
    }
    const fields = uploadFieldsSchema.validate(req.body ?? {});
    if (fields.error) {
      throw uploadValidationError(
        'isSynthetic',
        'Field isSynthetic hanya boleh "true" atau "false"; field lain tidak diterima.',
      );
    }
    const result = await analyticsService.importUpload({
      buffer: file.buffer,
      fileName: file.originalname,
      isSynthetic: (fields.value as { isSynthetic: string }).isSynthetic === 'true',
    });
    sendSuccess(res, result, { status: 201 });
  };

  const handleForecastIngredients: RequestHandler = async (req, res) => {
    const query = getValidatedQuery<AnalyticsForecastIngredientsQueryInput>(req);
    const result = await analyticsService.getForecastIngredients(
      {
        horizonDays: query.horizonDays ? Number(query.horizonDays) : undefined,
        includeSynthetic: query.includeSynthetic === 'true',
      },
      { request: req },
    );
    sendSuccess(res, result);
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
    .route('/upload')
    .post(...guard, createUploadMiddleware(), handleUpload)
    .all((_req, _res, next) => next(createMethodNotAllowedError(['POST'])));

  router
    .route('/forecast-ingredients')
    .get(
      ...guard,
      validateQueryMiddleware(analyticsForecastIngredientsQuerySchema),
      handleForecastIngredients,
    )
    .all((_req, _res, next) => next(createMethodNotAllowedError(['GET'])));

  return router;
}
