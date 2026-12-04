import { Router } from 'express';
import {
  createWhatsappIntegrationRouter,
  type WhatsappRouterOptions,
} from '../../integrations/waha/index.js';
import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import {
  AuthService,
  AuthTokenManager,
  createAuthRouter,
  type AuthRepository,
} from '../../modules/auth/index.js';
import {
  FinanceService,
  createFinanceRouter,
  type FinanceConfig,
  type FinanceRepository,
} from '../../modules/finance/index.js';
import { createHealthRouter } from '../health.js';

export interface V1RouterOptions {
  envOverride?: RuntimeEnvironment | undefined;
  authService?: AuthService | undefined;
  authRepository?: AuthRepository | undefined;
  financeService?: FinanceService | undefined;
  financeRepository?: FinanceRepository | undefined;
  financeConfig?: Partial<FinanceConfig> | undefined;
  readonly whatsapp?: Omit<WhatsappRouterOptions, 'env'> | undefined;
}

export function createV1Router(options: V1RouterOptions = {}): Router {
  const router = Router();
  const authService =
    options.authService ??
    new AuthService({
      repository: options.authRepository,
      tokenManager: new AuthTokenManager({ envOverride: options.envOverride }),
    });
  const financeService =
    options.financeService ??
    new FinanceService({
      repository: options.financeRepository,
      envOverride: options.envOverride,
      config: options.financeConfig,
    });

  router.use('/health', createHealthRouter());
  router.use('/auth', createAuthRouter(authService));
  router.use('/finance', createFinanceRouter(financeService, authService));
  router.use(
    '/integrations/whatsapp',
    createWhatsappIntegrationRouter({
      ...(options.envOverride ? { env: options.envOverride } : {}),
      ...options.whatsapp,
    }),
  );

  return router;
}
