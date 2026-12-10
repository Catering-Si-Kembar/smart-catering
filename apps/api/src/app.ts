import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import {
  REQUEST_ID_HEADER,
  createBadRequestError,
  createCorsOptions,
  createNotFoundError,
  handleApiError,
  resolveRequestContext,
  type RuntimeEnvironment,
} from './lib/index.js';
import { createHealthRouter } from './routes/health.js';
import { createDocsRouter } from './routes/docs.js';
import { createV1Router, type V1RouterOptions } from './routes/v1/index.js';

export type ApiAppOptions = Omit<V1RouterOptions, 'envOverride'>;

export function createApiApp(
  envOverride?: RuntimeEnvironment,
  options: ApiAppOptions = {},
): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    const context = resolveRequestContext(req);
    res.setHeader(REQUEST_ID_HEADER, context.requestId);
    next();
  });

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors(createCorsOptions(envOverride)));

  app.use(
    express.json({
      limit: '1mb',
      strict: false,
      verify: (_req, _res, buf) => {
        if (buf.length === 0 || buf.toString('utf8').trim().length === 0) {
          throw createBadRequestError('The request body contains malformed JSON.');
        }
      },
    }),
  );

  app.use('/health', createHealthRouter());
  app.use(createDocsRouter(envOverride));
  app.use('/api/v1', createV1Router({ ...options, envOverride }));

  app.use((_req, _res, next) => {
    next(createNotFoundError('The requested resource was not found.'));
  });

  app.use(
    (err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
      handleApiError(err, req, res, next);
    },
  );

  return app;
}

export default createApiApp;
