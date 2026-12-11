import type {
  NextFunction,
  Request as ExpressRequest,
  RequestHandler,
  Response as ExpressResponse,
} from 'express';
import { constantTimeEqualUtf8, type RuntimeEnvironment } from './docs-security.js';
import { createInternalServerError, createUnauthorizedError } from './errors.js';
import { INTERNAL_TOKEN_HEADER, evaluateInternalToken } from './internal-auth.js';

export const BACKEND_API_KEY_HEADER = 'X-API-Key';

const WHITESPACE_REGEX = /\s/;
const WAHA_WEBHOOK_PATH = '/api/v1/integrations/whatsapp/webhook';
const REMINDERS_PROCESS_DUE_PATH = '/api/v1/reminders/process-due';
const INTERNAL_ROUTE_PREFIX = '/api/v1/internal';

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function normalizePath(rawPath: string): string {
  const withoutTrailing = rawPath.replace(/\/+$/, '');
  return withoutTrailing.length > 0 ? withoutTrailing : '/';
}

function resolveFullRequestPath(req: ExpressRequest): string {
  return normalizePath(`${req.baseUrl ?? ''}${req.path ?? ''}`);
}

function extractBackendApiKeyHeader(target: unknown): string | undefined {
  if (target instanceof Request) {
    return target.headers.get(BACKEND_API_KEY_HEADER) ?? undefined;
  }
  if (typeof target === 'object' && target !== null) {
    const candidate = target as Record<string, unknown>;
    if (typeof candidate['get'] === 'function') {
      return (candidate['get'] as (name: string) => string | undefined)(BACKEND_API_KEY_HEADER);
    }
    if (candidate['headers'] && typeof candidate['headers'] === 'object') {
      const headers = candidate['headers'] as Record<string, unknown>;
      const raw = headers['x-api-key'] ?? headers[BACKEND_API_KEY_HEADER];
      return typeof raw === 'string' ? raw : undefined;
    }
  }
  return undefined;
}

function isInternalTokenEligibleRoute(method: string, fullPath: string): boolean {
  if (fullPath === INTERNAL_ROUTE_PREFIX || fullPath.startsWith(`${INTERNAL_ROUTE_PREFIX}/`)) {
    return true;
  }
  return method === 'POST' && fullPath === REMINDERS_PROCESS_DUE_PATH;
}

function hasValidInternalToken(req: ExpressRequest, envOverride?: RuntimeEnvironment): boolean {
  if (req.get(INTERNAL_TOKEN_HEADER) === undefined) {
    return false;
  }
  try {
    evaluateInternalToken(req, envOverride);
    return true;
  } catch {
    return false;
  }
}

export function isBackendApiKeyExemptRequest(
  req: ExpressRequest,
  envOverride?: RuntimeEnvironment,
): boolean {
  const method = req.method.toUpperCase();
  const fullPath = resolveFullRequestPath(req);

  if ((method === 'GET' || method === 'HEAD') && fullPath === '/health') {
    return true;
  }

  if (method === 'POST' && fullPath === WAHA_WEBHOOK_PATH) {
    return true;
  }

  if (isInternalTokenEligibleRoute(method, fullPath) && hasValidInternalToken(req, envOverride)) {
    return true;
  }

  return false;
}

export function evaluateBackendApiKey(request: unknown, envOverride?: RuntimeEnvironment): void {
  const env = envOverride ?? process.env;
  const rawNodeEnv = env['NODE_ENV']?.trim() ?? 'development';
  const isProduction = rawNodeEnv === 'production';
  const isDevOrTest = rawNodeEnv === 'development' || rawNodeEnv === 'test';

  if (!isProduction && !isDevOrTest) {
    throw createInternalServerError();
  }

  const rawConfiguredKey = env['BACKEND_API_KEY'];
  if (rawConfiguredKey !== undefined && hasControlCharacters(rawConfiguredKey)) {
    throw createInternalServerError();
  }

  const configuredKey = rawConfiguredKey?.trim() ?? '';
  if (configuredKey.length === 0) {
    if (isProduction) {
      throw createInternalServerError();
    }
    return;
  }

  if (WHITESPACE_REGEX.test(configuredKey)) {
    throw createInternalServerError();
  }

  const suppliedKey = extractBackendApiKeyHeader(request);
  if (
    typeof suppliedKey !== 'string' ||
    suppliedKey.trim().length === 0 ||
    hasControlCharacters(suppliedKey) ||
    !constantTimeEqualUtf8(suppliedKey, configuredKey)
  ) {
    throw createUnauthorizedError('Valid API key is required.');
  }
}

export function requireBackendApiKey(envOverride?: RuntimeEnvironment): RequestHandler {
  return (req: ExpressRequest, _res: ExpressResponse, next: NextFunction): void => {
    try {
      if (isBackendApiKeyExemptRequest(req, envOverride)) {
        next();
        return;
      }
      evaluateBackendApiKey(req, envOverride);
      next();
    } catch (error) {
      next(error);
    }
  };
}
