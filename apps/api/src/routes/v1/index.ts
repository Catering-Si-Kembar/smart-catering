import { Router } from 'express';
import type { DocsEnvironment } from '../../lib/index.js';
import {
  createWhatsappIntegrationRouter,
  type WhatsappRouterOptions,
} from '../../integrations/waha/index.js';
import { createHealthRouter } from '../health.js';

export interface V1RouterOptions {
  readonly whatsapp?: Omit<WhatsappRouterOptions, 'env'>;
}

export function createV1Router(
  envOverride?: DocsEnvironment,
  options: V1RouterOptions = {},
): Router {
  const router = Router();

  router.use('/health', createHealthRouter());
  router.use(
    '/integrations/whatsapp',
    createWhatsappIntegrationRouter({
      ...(envOverride ? { env: envOverride } : {}),
      ...options.whatsapp,
    }),
  );

  return router;
}
