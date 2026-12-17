import { Router, type Request, type Response } from 'express';
import Joi from 'joi';
import {
  PROBLEM_CONTENT_TYPE,
  REQUEST_ID_HEADER,
  constantTimeEqualUtf8,
  createForbiddenError,
  createMethodNotAllowedError,
  createUnauthorizedError,
  createValidationError,
  formatJoiIssues,
  parseJsonBody,
  resolveRequestContext,
  sendSuccess,
  type DocsEnvironment,
} from '../../lib/index.js';
import type { AuthService } from '../../modules/auth/service.js';
import { extractBearerToken } from '../../modules/auth/token.js';
import { createAiServiceClient } from '../ai-service/client.js';
import { DEFAULT_WAHA_SESSION, WahaHttpClient } from './client.js';
import { WhatsappIdentityResolver } from './identity-resolver.js';
import { PrismaWahaChatStore, PrismaWahaUserDirectory } from './prisma-adapters.js';
import {
  HttpWahaRagClient,
  InMemoryWahaChatLogStore,
  InMemoryWahaUserDirectory,
  WahaIntegrationService,
  parseWhitelistUsersFromEnv,
} from './service.js';
import { DatabaseBackedWahaUserDirectory } from './user-directory.js';
import type {
  WahaAgentClientPort,
  WahaAudience,
  WahaChatLogPort,
  WahaDatabaseUserLookupPort,
  WahaInboundWebhookPayload,
  WahaLogger,
  WahaOutboundPort,
  WahaRagClientPort,
  WahaUserDirectoryPort,
  WhatsappIdentityResolverPort,
} from './types.js';

export interface WhatsappRouterOptions {
  readonly env?: DocsEnvironment;
  readonly authService?: AuthService;
  readonly service?: WahaIntegrationService;
  readonly wahaClient?: WahaOutboundPort;
  readonly identityResolver?: WhatsappIdentityResolverPort;
  readonly userDirectory?: WahaUserDirectoryPort;
  readonly dbUserLookup?: WahaDatabaseUserLookupPort;
  readonly chatLogStore?: WahaChatLogPort;
  readonly ragClient?: WahaRagClientPort;
  readonly agentClient?: WahaAgentClientPort;
  readonly aiV2Enabled?: boolean;
  readonly externalChatEnabled?: boolean;
  readonly sessionAudienceOverrides?: Readonly<Record<string, WahaAudience>>;
  readonly debugFooterEnabled?: boolean;
  readonly debugIncludeExternal?: boolean;
  readonly logger?: WahaLogger;
}

export function parseWahaBotDebugFlag(rawValue: string | undefined): boolean {
  if (typeof rawValue !== 'string') {
    return false;
  }
  const normalized = rawValue.trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes' || normalized === 'on';
}

const DEFAULT_LOGGER: WahaLogger = {
  info: (payload) => console.info(JSON.stringify(payload)),
  warn: (payload) => console.warn(JSON.stringify(payload)),
  error: (payload) => console.error(JSON.stringify(payload)),
};

const WAHA_SESSION_REGEX = /^[a-zA-Z0-9._-]+$/;

const wahaWebhookEnvelopeSchema = Joi.object<{
  readonly event: string;
  readonly session: string;
  readonly payload?: unknown;
}>({
  event: Joi.string().trim().min(1).max(64).required(),
  session: Joi.string()
    .trim()
    .min(1)
    .max(64)
    .pattern(WAHA_SESSION_REGEX)
    .default(DEFAULT_WAHA_SESSION),
  payload: Joi.object().unknown(true).optional(),
}).unknown(true);

const wahaMessageWebhookBodySchema = Joi.object<WahaInboundWebhookPayload>({
  event: Joi.string().valid('message').required(),
  session: Joi.string()
    .trim()
    .min(1)
    .max(64)
    .pattern(WAHA_SESSION_REGEX)
    .default(DEFAULT_WAHA_SESSION),
  payload: Joi.object({
    id: Joi.string().trim().min(1).max(128).required(),
    from: Joi.string().trim().min(1).max(128).required(),
    body: Joi.string().allow('').max(4000).default(''),
    fromMe: Joi.boolean().optional(),
    timestamp: Joi.number().optional(),
  })
    .unknown(true)
    .required(),
}).unknown(true);

function extractHeader(req: Request, name: string): string | undefined {
  const value = req.get(name);
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function sendServiceUnavailableProblem(req: Request, res: Response, detail: string): void {
  const context = resolveRequestContext(req);
  res.setHeader(REQUEST_ID_HEADER, context.requestId);
  res.setHeader('Cache-Control', 'no-store');
  res
    .status(503)
    .type(PROBLEM_CONTENT_TYPE)
    .send(
      JSON.stringify({
        type: 'about:blank',
        title: 'Service Unavailable',
        status: 503,
        detail,
        instance: context.instance,
        requestId: context.requestId,
      }),
    );
}

async function resolveAuthenticatedActorRole(
  req: Request,
  env: DocsEnvironment,
  authService?: AuthService,
): Promise<'ADMIN' | 'STAFF'> {
  const attachedUser = (req as Request & { user?: { role?: string } }).user;
  if (attachedUser && typeof attachedUser.role === 'string') {
    const normalized = attachedUser.role.trim().toUpperCase();
    if (normalized === 'ADMIN' || normalized === 'STAFF') {
      return normalized;
    }
    throw createForbiddenError('You do not have permission to access this resource.');
  }

  const bearerToken = extractBearerToken(req.get('authorization'));
  if (bearerToken && authService) {
    const authContext = await authService.authenticateToken(bearerToken);
    if (authContext.user.role === 'ADMIN' || authContext.user.role === 'STAFF') {
      return authContext.user.role;
    }
    throw createForbiddenError('You do not have permission to access this resource.');
  }

  const configuredInternalSecret = env['INTERNAL_SERVICE_SECRET']?.trim() ?? '';
  const providedInternalToken = extractHeader(req, 'x-internal-token');
  if (!providedInternalToken) {
    throw createUnauthorizedError(
      'Administrator authentication is required to inspect WhatsApp status.',
    );
  }

  if (
    configuredInternalSecret.length === 0 ||
    !constantTimeEqualUtf8(providedInternalToken, configuredInternalSecret)
  ) {
    throw createForbiddenError('Invalid authentication credentials for WhatsApp status.');
  }

  const rawActorRole = extractHeader(req, 'x-actor-role')?.toUpperCase() ?? '';
  if (rawActorRole === 'ADMIN') {
    return 'ADMIN';
  }
  if (rawActorRole === 'STAFF') {
    return 'STAFF';
  }
  throw createForbiddenError('Administrator privileges are required to inspect WhatsApp status.');
}

function parseBooleanFlag(raw: string | undefined): boolean {
  return raw?.trim().toLowerCase() === 'true';
}

function buildDefaultWahaService(
  env: DocsEnvironment,
  options: WhatsappRouterOptions,
): WahaIntegrationService {
  const hasDatabaseUrl = Boolean(env['DATABASE_URL']?.trim());
  const wahaClient =
    options.wahaClient ??
    new WahaHttpClient({
      baseUrl: env['WAHA_BASE_URL'] ?? '',
      apiKey: env['WAHA_API_KEY'] ?? '',
      defaultSession: env['WAHA_SESSION_NAME']?.trim() || DEFAULT_WAHA_SESSION,
      ...(options.logger ? { logger: options.logger } : {}),
    });

  const clientResolveLid = wahaClient.resolveLid?.bind(wahaClient);
  const identityResolver =
    options.identityResolver ??
    new WhatsappIdentityResolver({
      ...(clientResolveLid ? { lidLookup: { resolveLid: clientResolveLid } } : {}),
      ...(options.logger ? { logger: options.logger } : {}),
    });

  const hasDatabaseConfigured = env['NODE_ENV']?.trim() !== 'test' && hasDatabaseUrl;

  const userDirectory =
    options.userDirectory ??
    (options.dbUserLookup
      ? new DatabaseBackedWahaUserDirectory({
          whitelistUsers: parseWhitelistUsersFromEnv(env['WAHA_WHITELIST_NUMBERS']),
          dbUserLookup: options.dbUserLookup,
          requireWhitelist: true,
          ...(options.logger ? { logger: options.logger } : {}),
        })
      : hasDatabaseConfigured
        ? new PrismaWahaUserDirectory()
        : new InMemoryWahaUserDirectory(parseWhitelistUsersFromEnv(env['WAHA_WHITELIST_NUMBERS'])));

  const chatLogStore =
    options.chatLogStore ??
    (hasDatabaseConfigured ? new PrismaWahaChatStore() : new InMemoryWahaChatLogStore());

  const ragClient =
    options.ragClient ??
    new HttpWahaRagClient({
      baseUrl: env['AI_SERVICE_URL'] ?? '',
      internalToken: env['INTERNAL_SERVICE_SECRET'] ?? '',
    });

  const agentClient =
    options.agentClient ??
    createAiServiceClient({
      env,
    });

  const aiV2Enabled = options.aiV2Enabled ?? parseBooleanFlag(env['AI_V2_ENABLED']);
  const externalChatEnabled =
    options.externalChatEnabled ?? parseBooleanFlag(env['WAHA_EXTERNAL_CHAT_ENABLED']);
  const debugFooterEnabled =
    options.debugFooterEnabled ?? parseWahaBotDebugFlag(env['WAHA_BOT_DEBUG']);
  const debugIncludeExternal =
    options.debugIncludeExternal ?? parseWahaBotDebugFlag(env['WAHA_BOT_DEBUG_INCLUDE_EXTERNAL']);

  return new WahaIntegrationService({
    wahaClient,
    identityResolver,
    userDirectory,
    chatLogStore,
    ragClient,
    agentClient,
    aiV2Enabled,
    externalChatEnabled,
    debugFooterEnabled,
    debugIncludeExternal,
    ...(options.sessionAudienceOverrides
      ? { sessionAudienceOverrides: options.sessionAudienceOverrides }
      : {}),
    ...(options.logger ? { logger: options.logger } : {}),
  });
}

export function createWhatsappIntegrationRouter(options: WhatsappRouterOptions = {}): Router {
  const router = Router();
  const env: DocsEnvironment = options.env ?? process.env;
  const logger = options.logger ?? DEFAULT_LOGGER;
  const service = options.service ?? buildDefaultWahaService(env, options);

  router
    .route('/webhook')
    .post(
      (req, res, next) => {
        const isProduction = env['NODE_ENV']?.trim().toLowerCase() === 'production';
        const expectedSecret = isProduction
          ? (env['WAHA_WEBHOOK_SECRET']?.trim() ?? '')
          : env['WAHA_WEBHOOK_SECRET']?.trim() || env['WAHA_API_KEY']?.trim() || '';
        if (expectedSecret.length === 0) {
          sendServiceUnavailableProblem(
            req,
            res,
            'WhatsApp webhook integration is not configured on this server.',
          );
          return;
        }

        const providedToken = extractHeader(req, 'x-waha-token') ?? extractHeader(req, 'x-api-key');
        if (!providedToken) {
          next(createUnauthorizedError('Missing WhatsApp webhook authentication token.'));
          return;
        }

        if (!constantTimeEqualUtf8(providedToken, expectedSecret)) {
          next(createForbiddenError('Invalid WhatsApp webhook authentication token.'));
          return;
        }

        next();
      },
      async (req, res, next) => {
        try {
          const context = resolveRequestContext(req);
          const rawBody = await parseJsonBody(req);
          const envelopeValidation = wahaWebhookEnvelopeSchema.validate(rawBody, {
            abortEarly: false,
            convert: false,
            allowUnknown: true,
          });
          if (envelopeValidation.error) {
            throw createValidationError(formatJoiIssues(envelopeValidation.error));
          }

          const envelope = envelopeValidation.value;
          if (envelope.event !== 'message') {
            logger.info({
              event: 'waha_webhook_unsupported_event_ignored',
              webhookEvent: envelope.event,
              session: envelope.session,
              requestId: context.requestId,
            });
            sendSuccess(res, {
              action: 'ignored',
              isFallback: false,
            });
            return;
          }

          const messageValidation = wahaMessageWebhookBodySchema.validate(rawBody, {
            abortEarly: false,
            convert: false,
            allowUnknown: true,
          });
          if (messageValidation.error) {
            throw createValidationError(formatJoiIssues(messageValidation.error));
          }

          const validatedPayload = messageValidation.value as WahaInboundWebhookPayload;
          const result = await service.handleInboundWebhook(validatedPayload, context.requestId);
          sendSuccess(res, result);
        } catch (error) {
          next(error);
        }
      },
    )
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['POST']));
    });

  const handleStatus = async (req: Request, res: Response, next: (err?: unknown) => void) => {
    try {
      const actorRole = await resolveAuthenticatedActorRole(req, env, options.authService);
      if (actorRole !== 'ADMIN') {
        throw createForbiddenError(
          'Administrator privileges are required to inspect WhatsApp status.',
        );
      }

      const status = await service.getStatus();
      if (!status.connected) {
        sendServiceUnavailableProblem(
          req,
          res,
          'WhatsApp WAHA session is currently disconnected or unreachable. Fallback In-App and Email channels remain active.',
        );
        return;
      }

      sendSuccess(res, status);
    } catch (error) {
      next(error);
    }
  };

  router
    .route('/status')
    .get((req, res, next) => {
      void handleStatus(req, res, next);
    })
    .head((req, res, next) => {
      void handleStatus(req, res, next);
    })
    .all((_req, _res, next) => {
      next(createMethodNotAllowedError(['GET', 'HEAD']));
    });

  return router;
}
