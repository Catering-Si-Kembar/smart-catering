import type {
  NextFunction,
  Request as ExpressRequest,
  RequestHandler,
  Response as ExpressResponse,
} from 'express';
import { constantTimeEqualUtf8, type RuntimeEnvironment } from './docs-security.js';
import { createInternalServerError, createUnauthorizedError } from './errors.js';

export const INTERNAL_TOKEN_HEADER = 'X-Internal-Token';

const CRLF_REGEX = /[\r\n]/;

function extractInternalTokenHeader(target: unknown): string | undefined {
  if (target instanceof Request) {
    return target.headers.get(INTERNAL_TOKEN_HEADER) ?? undefined;
  }
  if (typeof target === 'object' && target !== null) {
    const candidate = target as Record<string, unknown>;
    if (typeof candidate['get'] === 'function') {
      return (candidate['get'] as (name: string) => string | undefined)(INTERNAL_TOKEN_HEADER);
    }
    if (candidate['headers'] && typeof candidate['headers'] === 'object') {
      const headers = candidate['headers'] as Record<string, unknown>;
      const raw = headers['x-internal-token'] ?? headers[INTERNAL_TOKEN_HEADER];
      return typeof raw === 'string' ? raw : undefined;
    }
  }
  return undefined;
}

export function evaluateInternalToken(request: unknown, envOverride?: RuntimeEnvironment): void {
  const env = envOverride ?? process.env;
  const configuredSecret = env['INTERNAL_SERVICE_SECRET'] ?? '';

  if (configuredSecret.trim().length === 0 || CRLF_REGEX.test(configuredSecret)) {
    throw createInternalServerError();
  }

  const suppliedToken = extractInternalTokenHeader(request);
  if (
    typeof suppliedToken !== 'string' ||
    suppliedToken.trim().length === 0 ||
    CRLF_REGEX.test(suppliedToken)
  ) {
    throw createUnauthorizedError('Valid internal service token is required.');
  }

  if (!constantTimeEqualUtf8(suppliedToken, configuredSecret)) {
    throw createUnauthorizedError('Valid internal service token is required.');
  }
}

export function requireInternalToken(envOverride?: RuntimeEnvironment): RequestHandler {
  return (req: ExpressRequest, _res: ExpressResponse, next: NextFunction): void => {
    try {
      evaluateInternalToken(req, envOverride);
      next();
    } catch (error) {
      next(error);
    }
  };
}
