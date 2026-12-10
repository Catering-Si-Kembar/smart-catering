import { Router } from 'express';
import { createAiServiceClient } from '../../integrations/ai-service/index.js';
import {
  createWhatsappIntegrationRouter,
  type WhatsappRouterOptions,
} from '../../integrations/waha/index.js';
import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import {
  AgentToolsService,
  createAgentToolsRouter,
  type AgentToolsRepository,
  type SecurityAuditLogger,
} from '../../modules/agent-tools/index.js';
import {
  AuthService,
  AuthTokenManager,
  createAuthRouter,
  type AuthRepository,
} from '../../modules/auth/index.js';
import {
  ChatService,
  createChatRouter,
  type ChatAiClient,
  type ChatRateLimiter,
  type ChatRepository,
} from '../../modules/chat/index.js';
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
  chatService?: ChatService | undefined;
  chatRepository?: ChatRepository | undefined;
  chatAiClient?: ChatAiClient | undefined;
  chatRateLimiter?: ChatRateLimiter | undefined;
  agentToolsService?: AgentToolsService | undefined;
  agentToolsRepository?: AgentToolsRepository | undefined;
  agentToolsAuditLogger?: SecurityAuditLogger | undefined;
  agentToolsNow?: (() => Date) | undefined;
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

  const aiClient =
    options.chatAiClient ??
    createAiServiceClient(options.envOverride ? { env: options.envOverride } : undefined);

  const chatService =
    options.chatService ??
    new ChatService({
      repository: options.chatRepository,
      aiClient,
      rateLimiter: options.chatRateLimiter,
    });

  const agentToolsService =
    options.agentToolsService ??
    new AgentToolsService({
      repository: options.agentToolsRepository,
      securityAuditLogger: options.agentToolsAuditLogger,
      now: options.agentToolsNow,
    });

  router.use('/health', createHealthRouter());
  router.use('/auth', createAuthRouter(authService));
  router.use('/orders', createOrdersRouter(ordersService, authService));
  router.use('/chat', createChatRouter(authService, chatService));
  router.use(
    '/internal/agent-tools',
    createAgentToolsRouter(agentToolsService, options.envOverride),
  );
  router.use(
    '/integrations/whatsapp',
    createWhatsappIntegrationRouter({
      ...(options.envOverride ? { env: options.envOverride } : {}),
      ...options.whatsapp,
    }),
  );

  return router;
}
