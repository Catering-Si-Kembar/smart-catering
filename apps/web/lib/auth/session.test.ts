import { describe, expect, it } from 'vitest';
import {
  AUTH_SESSION_COOKIE_NAME,
  DEFAULT_SESSION_MAX_AGE_SECONDS,
  createClearedSessionCookieOptions,
  createSessionCookieOptions,
  isSecureCookieRequest,
  readCookieFromHeader,
  readSessionTokenFromRequest,
  sanitizeNextPath,
} from './session';
import { verifySessionTokenWithApi } from './verify';

describe('auth session helpers', () => {
  it('determines secure cookie flag from forwarded proto, url, and vercel env', () => {
    expect(
      isSecureCookieRequest(
        new Request('http://localhost:3000/api/v1/auth/login', {
          headers: { 'x-forwarded-proto': 'https' },
        }),
      ),
    ).toBe(true);
    expect(
      isSecureCookieRequest(
        new Request('https://staging.example.com/api/v1/auth/login', {
          headers: { 'x-forwarded-proto': 'http' },
        }),
      ),
    ).toBe(false);
    expect(
      isSecureCookieRequest(new Request('https://staging.example.com/api/v1/auth/login')),
    ).toBe(true);
    expect(isSecureCookieRequest(new Request('http://127.0.0.1:3000/api/v1/auth/login'))).toBe(
      false,
    );
    expect(
      isSecureCookieRequest(
        { url: 'not-a-valid-url', headers: new Headers() },
        { VERCEL_ENV: 'production' },
      ),
    ).toBe(true);
    expect(
      isSecureCookieRequest({ url: 'not-a-valid-url', headers: new Headers() }, { VERCEL: '1' }),
    ).toBe(true);
    expect(isSecureCookieRequest({ url: 'not-a-valid-url', headers: new Headers() }, {})).toBe(
      false,
    );
  });

  it('reads and decodes session cookie safely', () => {
    expect(readCookieFromHeader(null, AUTH_SESSION_COOKIE_NAME)).toBeNull();
    expect(readCookieFromHeader('other=1; malformed', AUTH_SESSION_COOKIE_NAME)).toBeNull();
    expect(
      readCookieFromHeader(`${AUTH_SESSION_COOKIE_NAME}=   `, AUTH_SESSION_COOKIE_NAME),
    ).toBeNull();
    expect(
      readCookieFromHeader(
        `foo=bar; ${AUTH_SESSION_COOKIE_NAME}=abc%2Edef%2Eghi; baz=1`,
        AUTH_SESSION_COOKIE_NAME,
      ),
    ).toBe('abc.def.ghi');
    expect(
      readCookieFromHeader(`${AUTH_SESSION_COOKIE_NAME}=%E0%A4%A`, AUTH_SESSION_COOKIE_NAME),
    ).toBe('%E0%A4%A');

    const req = new Request('http://127.0.0.1:3000/api/v1/auth/me', {
      headers: { cookie: `${AUTH_SESSION_COOKIE_NAME}=tok_123` },
    });
    expect(readSessionTokenFromRequest(req)).toBe('tok_123');
  });

  it('builds HttpOnly session and cleared cookie options', () => {
    expect(createSessionCookieOptions('jwt_abc', 3600.9, true)).toEqual({
      name: AUTH_SESSION_COOKIE_NAME,
      value: 'jwt_abc',
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: true,
      maxAge: 3600,
    });

    expect(createSessionCookieOptions('jwt_abc', 0, false).maxAge).toBe(
      DEFAULT_SESSION_MAX_AGE_SECONDS,
    );

    expect(createClearedSessionCookieOptions(false)).toEqual({
      name: AUTH_SESSION_COOKIE_NAME,
      value: '',
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: false,
      maxAge: 0,
    });
  });

  it('sanitizes redirect next paths against open redirects and login loops', () => {
    expect(sanitizeNextPath(undefined)).toBe('/');
    expect(sanitizeNextPath('https://evil.example/phish')).toBe('/');
    expect(sanitizeNextPath('//evil.example')).toBe('/');
    expect(sanitizeNextPath('/\\evil')).toBe('/');
    expect(sanitizeNextPath('/login')).toBe('/');
    expect(sanitizeNextPath('/login?next=/')).toBe('/');
    expect(sanitizeNextPath('/pesanan?status=DRAFT')).toBe('/pesanan?status=DRAFT');
  });
});

describe('verifySessionTokenWithApi', () => {
  it('returns unauthenticated when token is missing', async () => {
    await expect(verifySessionTokenWithApi(null)).resolves.toEqual({ status: 'unauthenticated' });
    await expect(verifySessionTokenWithApi('   ')).resolves.toEqual({ status: 'unauthenticated' });
  });

  it('returns authenticated user when /api/v1/auth/me succeeds with active user', async () => {
    const mockUser = {
      id: 'usr_1',
      username: 'admin_catering',
      name: 'Pengelola Utama',
      role: 'ADMIN' as const,
      whatsappNumber: null,
      isActive: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };

    const result = await verifySessionTokenWithApi('valid-token', {
      baseUrl: 'http://127.0.0.1:3001/',
      fetchImpl: async (input, init) => {
        expect(String(input)).toBe('http://127.0.0.1:3001/api/v1/auth/me');
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer valid-token');
        return new Response(JSON.stringify({ data: mockUser, meta: { requestId: 'req-1' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      },
    });

    expect(result).toEqual({ status: 'authenticated', user: mockUser });
  });

  it('returns unauthenticated on 401/403 or inactive user payload', async () => {
    const unauth = await verifySessionTokenWithApi('expired', {
      fetchImpl: async () => new Response('{}', { status: 401 }),
    });
    expect(unauth).toEqual({ status: 'unauthenticated' });

    const inactive = await verifySessionTokenWithApi('inactive', {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            data: {
              id: 'usr_2',
              username: 'old',
              name: 'Old',
              role: 'STAFF',
              isActive: false,
            },
          }),
          { status: 200 },
        ),
    });
    expect(inactive).toEqual({ status: 'unauthenticated' });
  });

  it('returns api_unavailable on upstream 5xx or network error', async () => {
    const serverErr = await verifySessionTokenWithApi('tok', {
      fetchImpl: async () => new Response('err', { status: 503 }),
    });
    expect(serverErr.status).toBe('api_unavailable');

    const networkErr = await verifySessionTokenWithApi('tok', {
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    expect(networkErr.status).toBe('api_unavailable');
  });
});
