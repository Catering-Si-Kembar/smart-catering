import type { CorsOptions } from 'cors';
import type { DocsEnvironment } from './docs-security.js';

export function parseAllowedCorsOrigins(envOverride?: DocsEnvironment): ReadonlySet<string> {
  const env = envOverride ?? process.env;
  const rawOrigins = env['CORS_ALLOWED_ORIGINS']?.trim() ?? '';

  if (rawOrigins.length === 0) {
    return new Set<string>();
  }

  const isProduction = (env['NODE_ENV']?.trim() ?? 'development') === 'production';
  const origins = new Set<string>();

  for (const rawEntry of rawOrigins.split(',')) {
    const trimmed = rawEntry.trim();
    if (trimmed.length === 0) {
      continue;
    }

    if (trimmed.includes('*')) {
      throw new Error(
        'CORS_ALLOWED_ORIGINS must list explicit origins and must not use wildcards (*).',
      );
    }

    const normalized = trimmed.replace(/\/+$/, '');
    let parsed: URL;
    try {
      parsed = new URL(normalized);
    } catch {
      throw new Error('CORS_ALLOWED_ORIGINS contains an invalid URL origin.');
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('CORS_ALLOWED_ORIGINS entries must use http: or https: protocol.');
    }

    if (parsed.origin !== normalized || parsed.username.length > 0 || parsed.password.length > 0) {
      throw new Error(
        'CORS_ALLOWED_ORIGINS entries must be bare origins without paths, query strings, or credentials.',
      );
    }

    if (isProduction && parsed.protocol !== 'https:') {
      throw new Error('CORS_ALLOWED_ORIGINS entries must use https: in production.');
    }

    origins.add(parsed.origin);
  }

  return origins;
}

export function createCorsOptions(envOverride?: DocsEnvironment): CorsOptions {
  const allowedOrigins = parseAllowedCorsOrigins(envOverride);

  if (allowedOrigins.size === 0) {
    return { origin: false };
  }

  return {
    origin(requestOrigin, callback) {
      if (!requestOrigin) {
        callback(null, true);
        return;
      }
      callback(null, allowedOrigins.has(requestOrigin));
    },
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
  };
}
