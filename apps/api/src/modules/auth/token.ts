import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { DocsEnvironment } from '../../lib/docs-security.js';
import { createInternalServerError, createUnauthorizedError } from '../../lib/errors.js';
import {
  USER_ROLES,
  type AuthTokenPayload,
  type TokenRevocationStore,
  type UserRole,
} from './types.js';

export const DEFAULT_AUTH_TOKEN_TTL_SECONDS = 8 * 60 * 60; // 8 hours
export const MIN_AUTH_TOKEN_TTL_SECONDS = 60;
export const MAX_AUTH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
export const MIN_PRODUCTION_AUTH_SECRET_CODEPOINTS = 32;
export const BEARER_WWW_AUTHENTICATE = 'Bearer realm="Smart Catering API"';

const CRLF_REGEX = /[\r\n]/;
const BASE64URL_REGEX = /^[A-Za-z0-9_-]+$/;
const JWT_HEADER_ENCODED = Buffer.from(
  JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
  'utf8',
).toString('base64url');

function hasMinCodepoints(value: string, min: number): boolean {
  const iterator = value[Symbol.iterator]();
  for (let i = 0; i < min; i += 1) {
    if (iterator.next().done) {
      return false;
    }
  }
  return true;
}

function parseTtlSeconds(rawTtl: string | undefined): number {
  if (rawTtl === undefined || rawTtl.trim() === '') {
    return DEFAULT_AUTH_TOKEN_TTL_SECONDS;
  }
  const trimmed = rawTtl.trim();
  if (!/^[0-9]+$/.test(trimmed)) {
    throw createInternalServerError();
  }
  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < MIN_AUTH_TOKEN_TTL_SECONDS ||
    parsed > MAX_AUTH_TOKEN_TTL_SECONDS
  ) {
    throw createInternalServerError();
  }
  return parsed;
}

export class InMemoryTokenRevocationStore implements TokenRevocationStore {
  private readonly revoked = new Map<string, number>();
  private readonly now: () => number;

  public constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  public revoke(jti: string, expiresAtMs: number): void {
    this.pruneExpired();
    this.revoked.set(jti, expiresAtMs);
  }

  public isRevoked(jti: string): boolean {
    const expiresAtMs = this.revoked.get(jti);
    if (expiresAtMs === undefined) {
      return false;
    }
    if (this.now() >= expiresAtMs) {
      this.revoked.delete(jti);
      return false;
    }
    return true;
  }

  private pruneExpired(): void {
    const current = this.now();
    for (const [jti, expiresAtMs] of this.revoked.entries()) {
      if (current >= expiresAtMs) {
        this.revoked.delete(jti);
      }
    }
  }
}

export function extractBearerToken(rawHeader: string | null | undefined): string | null {
  if (typeof rawHeader !== 'string' || CRLF_REGEX.test(rawHeader)) {
    return null;
  }
  const trimmed = rawHeader.trim();
  if (trimmed.length < 8 || trimmed.slice(0, 7).toLowerCase() !== 'bearer ') {
    return null;
  }
  const token = trimmed.slice(7).trim();
  if (token.length === 0 || /\s/.test(token)) {
    return null;
  }
  return token;
}

export interface AuthTokenManagerOptions {
  envOverride?: DocsEnvironment | undefined;
  revocationStore?: TokenRevocationStore | undefined;
  now?: (() => number) | undefined;
}

export class AuthTokenManager {
  private readonly envOverride?: DocsEnvironment | undefined;
  private readonly revocationStore: TokenRevocationStore;
  private readonly now: () => number;
  private ephemeralDevSecret?: string;

  public constructor(options: AuthTokenManagerOptions = {}) {
    this.envOverride = options.envOverride;
    this.now = options.now ?? (() => Date.now());
    this.revocationStore = options.revocationStore ?? new InMemoryTokenRevocationStore(this.now);
  }

  private resolveConfig(): Readonly<{ secret: string; ttlSeconds: number }> {
    const env = this.envOverride ?? process.env;
    const rawNodeEnv = env['NODE_ENV']?.trim() ?? 'development';
    const isProduction = rawNodeEnv === 'production';
    const isDevOrTest = rawNodeEnv === 'development' || rawNodeEnv === 'test';

    if (!isProduction && !isDevOrTest) {
      throw createInternalServerError();
    }

    const ttlSeconds = parseTtlSeconds(env['AUTH_TOKEN_TTL_SECONDS']);
    const configuredSecret = env['AUTH_TOKEN_SECRET'] ?? '';

    if (isProduction) {
      if (
        CRLF_REGEX.test(configuredSecret) ||
        !hasMinCodepoints(configuredSecret, MIN_PRODUCTION_AUTH_SECRET_CODEPOINTS)
      ) {
        throw createInternalServerError();
      }
      return { secret: configuredSecret, ttlSeconds };
    }

    if (configuredSecret.trim().length > 0) {
      if (CRLF_REGEX.test(configuredSecret)) {
        throw createInternalServerError();
      }
      return { secret: configuredSecret, ttlSeconds };
    }

    if (!this.ephemeralDevSecret) {
      this.ephemeralDevSecret = randomBytes(32).toString('hex');
    }
    return { secret: this.ephemeralDevSecret, ttlSeconds };
  }

  public sign(subject: Readonly<{ sub: string; username: string; role: UserRole }>): Readonly<{
    token: string;
    payload: AuthTokenPayload;
    expiresIn: number;
    expiresAt: string;
  }> {
    const { secret, ttlSeconds } = this.resolveConfig();
    const iat = Math.floor(this.now() / 1000);
    const exp = iat + ttlSeconds;
    const payload: AuthTokenPayload = Object.freeze({
      sub: subject.sub,
      username: subject.username,
      role: subject.role,
      jti: randomUUID(),
      iat,
      exp,
    });

    const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signingInput = `${JWT_HEADER_ENCODED}.${encodedPayload}`;
    const signature = createHmac('sha256', secret).update(signingInput, 'utf8').digest('base64url');

    return Object.freeze({
      token: `${signingInput}.${signature}`,
      payload,
      expiresIn: ttlSeconds,
      expiresAt: new Date(exp * 1000).toISOString(),
    });
  }

  public verify(token: string): AuthTokenPayload {
    const { secret } = this.resolveConfig();

    const segments = token.split('.');
    if (segments.length !== 3) {
      throw createUnauthorizedError('Invalid or expired authentication token.', {
        'WWW-Authenticate': BEARER_WWW_AUTHENTICATE,
      });
    }

    const [encodedHeader, encodedPayload, encodedSignature] = segments as [string, string, string];
    if (
      !BASE64URL_REGEX.test(encodedHeader) ||
      !BASE64URL_REGEX.test(encodedPayload) ||
      !BASE64URL_REGEX.test(encodedSignature)
    ) {
      throw createUnauthorizedError('Invalid or expired authentication token.', {
        'WWW-Authenticate': BEARER_WWW_AUTHENTICATE,
      });
    }

    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const expectedSignature = createHmac('sha256', secret).update(signingInput, 'utf8').digest();
    const suppliedSignature = Buffer.from(encodedSignature, 'base64url');

    if (
      suppliedSignature.length !== expectedSignature.length ||
      !timingSafeEqual(suppliedSignature, expectedSignature)
    ) {
      throw createUnauthorizedError('Invalid or expired authentication token.', {
        'WWW-Authenticate': BEARER_WWW_AUTHENTICATE,
      });
    }

    let headerObj: unknown;
    let payloadObj: unknown;
    try {
      headerObj = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8')) as unknown;
      payloadObj = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as unknown;
    } catch {
      throw createUnauthorizedError('Invalid or expired authentication token.', {
        'WWW-Authenticate': BEARER_WWW_AUTHENTICATE,
      });
    }

    if (
      typeof headerObj !== 'object' ||
      headerObj === null ||
      (headerObj as Record<string, unknown>)['alg'] !== 'HS256' ||
      (headerObj as Record<string, unknown>)['typ'] !== 'JWT'
    ) {
      throw createUnauthorizedError('Invalid or expired authentication token.', {
        'WWW-Authenticate': BEARER_WWW_AUTHENTICATE,
      });
    }

    if (typeof payloadObj !== 'object' || payloadObj === null) {
      throw createUnauthorizedError('Invalid or expired authentication token.', {
        'WWW-Authenticate': BEARER_WWW_AUTHENTICATE,
      });
    }

    const record = payloadObj as Record<string, unknown>;
    const sub = record['sub'];
    const username = record['username'];
    const role = record['role'];
    const jti = record['jti'];
    const iat = record['iat'];
    const exp = record['exp'];

    if (
      typeof sub !== 'string' ||
      sub.trim().length === 0 ||
      typeof username !== 'string' ||
      username.trim().length === 0 ||
      typeof role !== 'string' ||
      !USER_ROLES.includes(role as UserRole) ||
      typeof jti !== 'string' ||
      jti.trim().length === 0 ||
      typeof iat !== 'number' ||
      !Number.isSafeInteger(iat) ||
      typeof exp !== 'number' ||
      !Number.isSafeInteger(exp)
    ) {
      throw createUnauthorizedError('Invalid or expired authentication token.', {
        'WWW-Authenticate': BEARER_WWW_AUTHENTICATE,
      });
    }

    const nowSeconds = Math.floor(this.now() / 1000);
    if (exp <= nowSeconds) {
      throw createUnauthorizedError('Invalid or expired authentication token.', {
        'WWW-Authenticate': BEARER_WWW_AUTHENTICATE,
      });
    }

    if (this.revocationStore.isRevoked(jti)) {
      throw createUnauthorizedError('Invalid or expired authentication token.', {
        'WWW-Authenticate': BEARER_WWW_AUTHENTICATE,
      });
    }

    return Object.freeze({
      sub,
      username,
      role: role as UserRole,
      jti,
      iat,
      exp,
    });
  }

  public revoke(payload: AuthTokenPayload): void {
    this.revocationStore.revoke(payload.jti, payload.exp * 1000);
  }
}
