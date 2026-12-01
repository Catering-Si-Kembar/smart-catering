import { Router } from 'express';
import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import {
  AuthService,
  AuthTokenManager,
  createAuthRouter,
  type AuthRepository,
} from '../../modules/auth/index.js';
import {
  AgentToolsService,
  ChatService,
  createChatRouter,
  createInternalAgentToolsRouter,
  type AgentToolsRepository,
  type ChatRagClientPort,
  type ChatRepository,
  type SecurityAuditLogger,
} from '../../modules/chat/index.js';
import { createHealthRouter } from '../health.js';

export interface V1RouterOptions {
  envOverride?: RuntimeEnvironment | undefined;
  authService?: AuthService | undefined;
  authRepository?: AuthRepository | undefined;
  chatService?: ChatService | undefined;
  chatRepository?: ChatRepository | undefined;
  chatAiClient?: ChatRagClientPort | undefined;
  agentToolsService?: AgentToolsService | undefined;
  agentToolsRepository?: AgentToolsRepository | undefined;
  securityLogger?: SecurityAuditLogger | undefined;
}

export function createV1Router(options: V1RouterOptions = {}): Router {
  const router = Router();
  const authService =
    options.authService ??
    new AuthService({
      repository: options.authRepository,
      tokenManager: new AuthTokenManager({ envOverride: options.envOverride }),
    });

  const chatService =
    options.chatService ??
    new ChatService({
      repository: options.chatRepository,
      aiClient: options.chatAiClient,
      envOverride: options.envOverride,
      logger: options.securityLogger,
    });

  const agentToolsService =
    options.agentToolsService ??
    new AgentToolsService({
      repository: options.agentToolsRepository,
      logger: options.securityLogger,
    });

  router.use('/health', createHealthRouter());
  router.use('/auth', createAuthRouter(authService));
  router.use('/chat', createChatRouter(authService, chatService));
  router.use(
    '/internal/agent-tools',
    createInternalAgentToolsRouter(agentToolsService, options.envOverride),
  );

  return router;
}
