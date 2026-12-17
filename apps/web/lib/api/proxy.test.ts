import { describe, expect, it } from 'vitest';
import { AUTH_SESSION_COOKIE_NAME } from '../auth/session';
import { handleBffProxyRequest, resolveProxyTimeoutMs, validateProxyPathSegments } from './proxy';

const SAMPLE_UUID = '0192f0c8-7b3a-7000-8000-000000000010';

describe('BFF proxy handler', () => {
  it('validates proxy path segments and rejects traversal or empty paths', () => {
    expect(validateProxyPathSegments(undefined)).toBeNull();
    expect(validateProxyPathSegments([])).toBeNull();
    expect(validateProxyPathSegments(['auth', '..', 'users'])).toBeNull();
    expect(validateProxyPathSegments(['auth', '.'])).toBeNull();
    expect(validateProxyPathSegments(['auth\\users'])).toBeNull();
    expect(validateProxyPathSegments(['auth?foo=1'])).toBeNull();
    expect(validateProxyPathSegments(['auth', 'users'])).toBe('auth/users');
  });

  it('returns 400 RFC 9457 for invalid proxy path segments', async () => {
    const response = await handleBffProxyRequest(new Request('http://127.0.0.1:3000/api/v1/..'), [
      '..',
    ]);
    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toContain('application/problem+json');
    const body = await response.json();
    expect(body.status).toBe(400);
    expect(body.instance).toBe('/api/v1');
  });

  it('sets HttpOnly cookie and strips raw token on POST /api/v1/auth/login', async () => {
    const mockUser = {
      id: 'usr_1',
      username: 'admin_catering',
      name: 'Admin',
      role: 'ADMIN',
      whatsappNumber: null,
      isActive: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };

    const response = await handleBffProxyRequest(
      new Request('http://127.0.0.1:3000/api/v1/auth/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-request-id': SAMPLE_UUID,
        },
        body: JSON.stringify({ username: 'admin_catering', password: 'secret' }),
      }),
      ['auth', 'login'],
      {
        baseUrl: 'http://127.0.0.1:3001',
        fetchImpl: async (input, init) => {
          expect(String(input)).toBe('http://127.0.0.1:3001/api/v1/auth/login');
          const reqHeaders = new Headers(init?.headers);
          expect(reqHeaders.get('x-request-id')).toBe(SAMPLE_UUID);
          return new Response(
            JSON.stringify({
              data: {
                token: 'secret-jwt-token',
                tokenType: 'Bearer',
                expiresIn: 3600,
                expiresAt: '2026-12-01T10:00:00.000Z',
                user: mockUser,
              },
              meta: { requestId: SAMPLE_UUID },
            }),
            {
              status: 200,
              headers: {
                'content-type': 'application/json',
                'x-request-id': SAMPLE_UUID,
              },
            },
          );
        },
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('x-request-id')).toBe(SAMPLE_UUID);
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${AUTH_SESSION_COOKIE_NAME}=secret-jwt-token`);
    expect(setCookie.toLowerCase()).toContain('httponly');

    const json = await response.json();
    expect(json.data.token).toBeUndefined();
    expect(json.data.user).toEqual(mockUser);
  });

  it('forwards cookie session as Bearer token and strips spoofed client authorization/cookie', async () => {
    const response = await handleBffProxyRequest(
      new Request('http://127.0.0.1:3000/api/v1/auth/users?page=1&limit=10', {
        method: 'GET',
        headers: {
          authorization: 'Bearer spoofed-token',
          cookie: `${AUTH_SESSION_COOKIE_NAME}=real-cookie-token; other=1`,
        },
      }),
      ['auth', 'users'],
      {
        baseUrl: 'http://127.0.0.1:3001',
        fetchImpl: async (input, init) => {
          expect(String(input)).toBe('http://127.0.0.1:3001/api/v1/auth/users?page=1&limit=10');
          const reqHeaders = new Headers(init?.headers);
          expect(reqHeaders.get('authorization')).toBe('Bearer real-cookie-token');
          expect(reqHeaders.get('cookie')).toBeNull();
          return new Response(JSON.stringify({ data: [], meta: { requestId: SAMPLE_UUID } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        },
      },
    );

    expect(response.status).toBe(200);
  });

  it('clears session cookie on logout even if upstream reports 401', async () => {
    const response = await handleBffProxyRequest(
      new Request('http://127.0.0.1:3000/api/v1/auth/logout', {
        method: 'POST',
        headers: { cookie: `${AUTH_SESSION_COOKIE_NAME}=expired-token` },
      }),
      ['auth', 'logout'],
      {
        baseUrl: 'http://127.0.0.1:3001',
        fetchImpl: async () => new Response('{}', { status: 401 }),
      },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { loggedOut: true } });
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('clears session cookie when protected upstream endpoint returns 401', async () => {
    const response = await handleBffProxyRequest(
      new Request('http://127.0.0.1:3000/api/v1/auth/me', {
        method: 'GET',
        headers: { cookie: `${AUTH_SESSION_COOKIE_NAME}=revoked` },
      }),
      ['auth', 'me'],
      {
        baseUrl: 'http://127.0.0.1:3001',
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              type: 'about:blank',
              title: 'Unauthorized',
              status: 401,
              detail: 'Token revoked',
              instance: '/api/v1/auth/me',
              requestId: SAMPLE_UUID,
            }),
            { status: 401, headers: { 'content-type': 'application/problem+json' } },
          ),
      },
    );

    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('forwards multipart uploads byte-for-byte with the original boundary (FS-12 analytics upload)', async () => {
    const csv = 'tanggal,menu,porsi\n2026-12-01,Nasi Box Ayam,100\n';
    const form = new FormData();
    form.append('file', new Blob([csv], { type: 'text/csv' }), 'penjualan.csv');
    const incoming = new Request('http://127.0.0.1:3000/api/v1/analytics/upload', {
      method: 'POST',
      body: form,
      headers: {
        cookie: `${AUTH_SESSION_COOKIE_NAME}=session-token-abc`,
      },
    });
    const incomingContentType = incoming.headers.get('content-type') ?? '';
    const expectedBody = new Uint8Array(await incoming.clone().arrayBuffer());

    let forwardedContentType: string | null = null;
    let forwardedAuthorization: string | null = null;
    let forwardedBody: Uint8Array | null = null;
    const response = await handleBffProxyRequest(incoming, ['analytics', 'upload'], {
      baseUrl: 'http://127.0.0.1:3001',
      fetchImpl: async (_url, init) => {
        const headers = new Headers(init?.headers);
        forwardedContentType = headers.get('content-type');
        forwardedAuthorization = headers.get('authorization');
        forwardedBody = new Uint8Array(init?.body as ArrayBuffer);
        return new Response(
          JSON.stringify({ data: { accepted: true }, meta: { requestId: SAMPLE_UUID } }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        );
      },
    });

    expect(response.status).toBe(201);
    expect(incomingContentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(forwardedContentType).toBe(incomingContentType);
    expect(forwardedAuthorization).toBe('Bearer session-token-abc');
    expect(forwardedBody).toEqual(expectedBody);
    expect(new TextDecoder().decode(forwardedBody!)).toContain(csv);
  });

  it('preserves binary PDF responses and handles upstream timeouts and network errors', async () => {
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    const pdfResponse = await handleBffProxyRequest(
      new Request('http://127.0.0.1:3000/api/v1/finance/invoices/inv_1/pdf'),
      ['finance', 'invoices', 'inv_1', 'pdf'],
      {
        baseUrl: 'http://127.0.0.1:3001',
        fetchImpl: async () =>
          new Response(pdfBytes, {
            status: 200,
            headers: {
              'content-type': 'application/pdf',
              'content-disposition': 'inline; filename="invoice.pdf"',
            },
          }),
      },
    );
    expect(pdfResponse.status).toBe(200);
    expect(pdfResponse.headers.get('content-type')).toBe('application/pdf');
    expect(new Uint8Array(await pdfResponse.arrayBuffer())).toEqual(pdfBytes);

    const timeoutError = new Error('Timed out');
    timeoutError.name = 'TimeoutError';
    const timeoutResponse = await handleBffProxyRequest(
      new Request('http://127.0.0.1:3000/api/v1/auth/me'),
      ['auth', 'me'],
      {
        baseUrl: 'http://127.0.0.1:3001',
        fetchImpl: async () => {
          throw timeoutError;
        },
      },
    );
    expect(timeoutResponse.status).toBe(504);
    expect(timeoutResponse.headers.get('content-type')).toContain('application/problem+json');

    const unreachableResponse = await handleBffProxyRequest(
      new Request('http://127.0.0.1:3000/api/v1/auth/me'),
      ['auth', 'me'],
      {
        baseUrl: 'http://127.0.0.1:3001',
        fetchImpl: async () => {
          throw new Error('ECONNREFUSED');
        },
      },
    );
    expect(unreachableResponse.status).toBe(503);
    expect(unreachableResponse.headers.get('content-type')).toContain('application/problem+json');
  });

  it('strips spoofed client X-API-Key/X-Internal-Token and injects server BACKEND_API_KEY', async () => {
    const serverKey = 'official-vercel-server-api-key';
    const response = await handleBffProxyRequest(
      new Request('http://127.0.0.1:3000/api/v1/orders', {
        method: 'GET',
        headers: {
          'x-api-key': 'spoofed-browser-api-key',
          'x-internal-token': 'spoofed-internal-token',
          cookie: `${AUTH_SESSION_COOKIE_NAME}=staff-jwt`,
        },
      }),
      ['orders'],
      {
        env: {
          VERCEL: '1',
          API_BASE_URL: 'https://api.example.com',
          BACKEND_API_KEY: serverKey,
        },
        fetchImpl: async (input, init) => {
          expect(String(input)).toBe('https://api.example.com/api/v1/orders');
          const reqHeaders = new Headers(init?.headers);
          expect(reqHeaders.get('x-api-key')).toBe(serverKey);
          expect(reqHeaders.get('x-internal-token')).toBeNull();
          expect(reqHeaders.get('authorization')).toBe('Bearer staff-jwt');
          return new Response(JSON.stringify({ data: [], meta: { requestId: SAMPLE_UUID } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        },
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('x-api-key')).toBeNull();
    expect(await response.text()).not.toContain(serverKey);
  });

  it('strips spoofed client X-API-Key even when local BACKEND_API_KEY is unset and returns 503 if missing on Vercel', async () => {
    const localResponse = await handleBffProxyRequest(
      new Request('http://127.0.0.1:3000/api/v1/orders', {
        method: 'GET',
        headers: { 'X-API-Key': 'spoofed-local-key' },
      }),
      ['orders'],
      {
        env: {},
        fetchImpl: async (_input, init) => {
          const reqHeaders = new Headers(init?.headers);
          expect(reqHeaders.get('x-api-key')).toBeNull();
          return new Response(JSON.stringify({ data: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        },
      },
    );
    expect(localResponse.status).toBe(200);

    let fetchCalled = false;
    const missingVercelKeyResponse = await handleBffProxyRequest(
      new Request('http://127.0.0.1:3000/api/v1/orders'),
      ['orders'],
      {
        env: {
          VERCEL: '1',
          API_BASE_URL: 'https://api.example.com',
        },
        fetchImpl: async () => {
          fetchCalled = true;
          return new Response('{}', { status: 200 });
        },
      },
    );
    expect(fetchCalled).toBe(false);
    expect(missingVercelKeyResponse.status).toBe(503);
    expect(missingVercelKeyResponse.headers.get('content-type')).toContain(
      'application/problem+json',
    );
  });

  it('strips staff session cookie Authorization on /api/v1/chat/external/* while keeping X-API-Key and forwarding client IP (AI-14)', async () => {
    const response = await handleBffProxyRequest(
      new Request('http://127.0.0.1:3000/api/v1/chat/external/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `${AUTH_SESSION_COOKIE_NAME}=staff-secret-cookie`,
          'x-forwarded-for': '203.0.113.42, 10.0.0.1',
          'x-client-ip': '198.51.100.99',
        },
        body: JSON.stringify({ message: 'Berapa harga nasi box?' }),
      }),
      ['chat', 'external', 'messages'],
      {
        baseUrl: 'http://127.0.0.1:3001',
        env: { BACKEND_API_KEY: 'bff-server-key-123' },
        fetchImpl: async (input, init) => {
          expect(String(input)).toBe('http://127.0.0.1:3001/api/v1/chat/external/messages');
          const reqHeaders = new Headers(init?.headers);
          expect(reqHeaders.get('authorization')).toBeNull();
          expect(reqHeaders.get('cookie')).toBeNull();
          expect(reqHeaders.get('x-api-key')).toBe('bff-server-key-123');
          expect(reqHeaders.get('x-client-ip')).toBe('203.0.113.42');
          return new Response(
            JSON.stringify({
              data: {
                sessionId: 'ext_1234567890abcdef',
                reply: 'Mulai Rp 25.000 per box.',
              },
              meta: { requestId: SAMPLE_UUID },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        },
      },
    );

    expect(response.status).toBe(200);
  });

  it('uses extended 35s timeout for long AI/analytics routes and 15s default otherwise', () => {
    expect(resolveProxyTimeoutMs('analytics/insights')).toBe(40_000);
    expect(resolveProxyTimeoutMs('analytics/report')).toBe(40_000);
    expect(resolveProxyTimeoutMs('analytics/upload')).toBe(40_000);
    expect(resolveProxyTimeoutMs('chat/messages')).toBe(40_000);
    expect(resolveProxyTimeoutMs('chat/internal/messages')).toBe(40_000);
    expect(resolveProxyTimeoutMs('chat/external/messages')).toBe(40_000);
    expect(resolveProxyTimeoutMs('orders')).toBe(15_000);
    expect(resolveProxyTimeoutMs('menus')).toBe(15_000);
  });

  it('ignores spoofed leftmost X-Forwarded-For and prefers edge-set client IP headers (P0-5)', async () => {
    const capturedIps: Array<string | null> = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      capturedIps.push(new Headers(init?.headers).get('x-client-ip'));
      return new Response(
        JSON.stringify({ data: { ok: true }, meta: { requestId: SAMPLE_UUID } }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      );
    };

    // 1. Edge-set x-vercel-forwarded-for overrides spoofed x-forwarded-for
    await handleBffProxyRequest(
      new Request('http://127.0.0.1:3000/api/v1/chat/external/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '198.51.100.7, 203.0.113.55',
          'x-vercel-forwarded-for': '203.0.113.88',
        },
        body: JSON.stringify({ message: 'Halo' }),
      }),
      ['chat', 'external', 'messages'],
      {
        baseUrl: 'http://127.0.0.1:3001',
        env: { BACKEND_API_KEY: 'bff-server-key-123' },
        fetchImpl: mockFetch,
      },
    );

    // 2. Without edge header, rightmost non-private hop in X-Forwarded-For wins over spoofed leftmost
    await handleBffProxyRequest(
      new Request('http://127.0.0.1:3000/api/v1/chat/external/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '198.51.100.7, 203.0.113.55, 10.0.0.2',
        },
        body: JSON.stringify({ message: 'Halo' }),
      }),
      ['chat', 'external', 'messages'],
      {
        baseUrl: 'http://127.0.0.1:3001',
        env: { BACKEND_API_KEY: 'bff-server-key-123' },
        fetchImpl: mockFetch,
      },
    );

    expect(capturedIps).toEqual(['203.0.113.88', '203.0.113.55']);
  });
});
