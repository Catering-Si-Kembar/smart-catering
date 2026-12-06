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
  OrdersService,
  createOrdersRouter,
  type OrdersConfigOverrides,
  type OrdersRepository,
} from '../../modules/orders/index.js';
import { createHealthRouter } from '../health.js';

export interface V1RouterOptions {
  envOverride?: RuntimeEnvironment | undefined;
  authService?: AuthService | undefined;
  authRepository?: AuthRepository | undefined;
  ordersService?: OrdersService | undefined;
  ordersRepository?: OrdersRepository | undefined;
  ordersConfig?: OrdersConfigOverrides | undefined;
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
  const ordersService =
    options.ordersService ??
    new OrdersService({
      repository: options.ordersRepository,
      envOverride: options.envOverride,
      config: options.ordersConfig,
    });

  router.use('/health', createHealthRouter());
  router.use('/auth', createAuthRouter(authService));
  router.use('/orders', createOrdersRouter(ordersService, authService));
  router.use(
    '/integrations/whatsapp',
    createWhatsappIntegrationRouter({
      ...(options.envOverride ? { env: options.envOverride } : {}),
      ...options.whatsapp,
    }),
  );

  return router;
}
