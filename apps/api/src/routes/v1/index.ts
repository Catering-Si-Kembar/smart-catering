import { Router } from 'express';
import { createAiServiceClient } from '../../integrations/ai-service/index.js';
import { createEmailNotifier, type EmailNotifier } from '../../integrations/email/index.js';
import {
  DEFAULT_WAHA_SESSION,
  WahaHttpClient,
  createWhatsappIntegrationRouter,
  type WahaOutboundPort,
  type WhatsappRouterOptions,
} from '../../integrations/waha/index.js';
import { requireBackendApiKey } from '../../lib/api-key-auth.js';
import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import {
  AgentToolsService,
  createAgentToolsRouter,
  type AgentToolsRepository,
  type SecurityAuditLogger,
} from '../../modules/agent-tools/index.js';
import {
  AnalyticsService,
  createAnalyticsRouter,
  type AnalyticsAiClient,
  type AnalyticsRepository,
  type AnalyticsUploadRepository,
} from '../../modules/analytics/index.js';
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
  ComplaintsService,
  createComplaintsRouter,
  type ComplaintsRepository,
} from '../../modules/complaints/index.js';
import {
  FinanceService,
  createFinanceRouter,
  type FinanceConfig,
  type FinanceRepository,
} from '../../modules/finance/index.js';
import {
  MenusService,
  createMenusRouter,
  type MenusRepository,
} from '../../modules/menus/index.js';
import {
  OrdersService,
  createOrdersRouter,
  type OrdersConfigOverrides,
  type OrdersRepository,
} from '../../modules/orders/index.js';
import {
  RemindersService,
  createRemindersRouter,
  type RemindersLogger,
  type RemindersRepository,
} from '../../modules/reminders/index.js';
import { createHealthRouter } from '../health.js';

export interface V1RouterOptions {
  envOverride?: RuntimeEnvironment | undefined;
  authService?: AuthService | undefined;
  authRepository?: AuthRepository | undefined;
  menusService?: MenusService | undefined;
  menusRepository?: MenusRepository | undefined;
  ordersService?: OrdersService | undefined;
  ordersRepository?: OrdersRepository | undefined;
  ordersConfig?: OrdersConfigOverrides | undefined;
  financeService?: FinanceService | undefined;
  financeRepository?: FinanceRepository | undefined;
  financeConfig?: Partial<FinanceConfig> | undefined;
  chatService?: ChatService | undefined;
  chatRepository?: ChatRepository | undefined;
  chatAiClient?: ChatAiClient | undefined;
  chatRateLimiter?: ChatRateLimiter | undefined;
  externalChatRateLimiter?: ChatRateLimiter | undefined;
  agentToolsService?: AgentToolsService | undefined;
  agentToolsRepository?: AgentToolsRepository | undefined;
  agentToolsAuditLogger?: SecurityAuditLogger | undefined;
  agentToolsNow?: (() => Date) | undefined;
  complaintsService?: ComplaintsService | undefined;
  complaintsRepository?: ComplaintsRepository | undefined;
  remindersService?: RemindersService | undefined;
  remindersRepository?: RemindersRepository | undefined;
  remindersWahaClient?: WahaOutboundPort | undefined;
  remindersEmailNotifier?: EmailNotifier | undefined;
  remindersLogger?: RemindersLogger | undefined;
  remindersNow?: (() => Date) | undefined;
  analyticsService?: AnalyticsService | undefined;
  analyticsRepository?: AnalyticsRepository | undefined;
  analyticsUploadRepository?: AnalyticsUploadRepository | undefined;
  analyticsAiClient?: AnalyticsAiClient | undefined;
  readonly whatsapp?: Omit<WhatsappRouterOptions, 'env'> | undefined;
}

export function createV1Router(options: V1RouterOptions = {}): Router {
  const router = Router();
  const env = options.envOverride ?? process.env;
  const authService =
    options.authService ??
    new AuthService({
      repository: options.authRepository,
      tokenManager: new AuthTokenManager({ envOverride: options.envOverride }),
    });
  const menusService =
    options.menusService ??
    new MenusService({
      repository: options.menusRepository,
    });
  const ordersService =
    options.ordersService ??
    new OrdersService({
      repository: options.ordersRepository,
      envOverride: options.envOverride,
      config: options.ordersConfig,
    });
  const financeService =
    options.financeService ??
    new FinanceService({
      repository: options.financeRepository,
      envOverride: options.envOverride,
      config: options.financeConfig,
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
      externalRateLimiter: options.externalChatRateLimiter,
      envOverride: options.envOverride,
    });

  const analyticsService =
    options.analyticsService ??
    new AnalyticsService({
      repository: options.analyticsRepository,
      uploadRepository: options.analyticsUploadRepository,
      aiClient:
        options.analyticsAiClient ??
        createAiServiceClient(options.envOverride ? { env: options.envOverride } : undefined),
    });

  const complaintsService =
    options.complaintsService ??
    new ComplaintsService({
      repository: options.complaintsRepository,
      envOverride: options.envOverride,
      now: options.agentToolsNow,
    });

  const agentToolsService =
    options.agentToolsService ??
    new AgentToolsService({
      repository: options.agentToolsRepository,
      analyticsService,
      complaintsService,
      securityAuditLogger: options.agentToolsAuditLogger,
      now: options.agentToolsNow,
    });

  const remindersWahaClient =
    options.remindersWahaClient ??
    options.whatsapp?.wahaClient ??
    new WahaHttpClient({
      baseUrl: env['WAHA_BASE_URL'] ?? '',
      apiKey: env['WAHA_API_KEY'] ?? '',
      defaultSession: env['WAHA_SESSION_NAME']?.trim() || DEFAULT_WAHA_SESSION,
    });

  const remindersEmailNotifier = options.remindersEmailNotifier ?? createEmailNotifier({ env });

  const remindersService =
    options.remindersService ??
    new RemindersService({
      repository: options.remindersRepository,
      wahaClient: remindersWahaClient,
      emailNotifier: remindersEmailNotifier,
      logger: options.remindersLogger,
      now: options.remindersNow,
    });

  router.use(requireBackendApiKey(options.envOverride));

  router.use('/health', createHealthRouter());
  router.use('/auth', createAuthRouter(authService));
  router.use('/menus', createMenusRouter(menusService, authService));
  router.use('/orders', createOrdersRouter(ordersService, authService));
  router.use('/finance', createFinanceRouter(financeService, authService));
  router.use('/chat', createChatRouter(authService, chatService));
  router.use('/analytics', createAnalyticsRouter(analyticsService, authService));
  router.use('/complaints', createComplaintsRouter(authService, complaintsService));
  router.use(
    '/reminders',
    createRemindersRouter(authService, remindersService, options.envOverride),
  );
  router.use(
    '/internal/agent-tools',
    createAgentToolsRouter(agentToolsService, options.envOverride),
  );
  const resolvedWahaAgentClient =
    options.whatsapp?.agentClient ??
    (typeof aiClient.agentChat === 'function'
      ? { agentChat: aiClient.agentChat.bind(aiClient) }
      : undefined);

  router.use(
    '/integrations/whatsapp',
    createWhatsappIntegrationRouter({
      authService,
      ...(options.envOverride ? { env: options.envOverride } : {}),
      ...(resolvedWahaAgentClient ? { agentClient: resolvedWahaAgentClient } : {}),
      ...options.whatsapp,
    }),
  );

  return router;
}
