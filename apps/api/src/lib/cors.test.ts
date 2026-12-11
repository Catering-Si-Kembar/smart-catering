import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApiApp } from '../app.js';
import { createCorsOptions, parseAllowedCorsOrigins } from './cors.js';

describe('Express CORS allowlist configuration', () => {
  const servers: Array<ReturnType<ReturnType<typeof createApiApp>['listen']>> = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const server = servers.pop();
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });

  async function startTestServer(envOverride: Record<string, string | undefined>): Promise<string> {
    const app = createApiApp(envOverride);
    const server = app.listen(0, '127.0.0.1');
    servers.push(server);
    await once(server, 'listening');
    const address = server.address() as AddressInfo;
    return `http://127.0.0.1:${address.port}`;
  }

  it('defaults to an empty allowlist and fail-closed origin: false when CORS_ALLOWED_ORIGINS is unset', () => {
    expect(parseAllowedCorsOrigins({}).size).toBe(0);
    expect(parseAllowedCorsOrigins({ CORS_ALLOWED_ORIGINS: '   ,  ' }).size).toBe(0);
    expect(createCorsOptions({})).toEqual({ origin: false });
  });

  it('parses comma-separated explicit origins and trims trailing slashes', () => {
    const allowed = parseAllowedCorsOrigins({
      NODE_ENV: 'production',
      CORS_ALLOWED_ORIGINS:
        ' https://smart-catering.vercel.app/ , https://smart-catering-git-dev.vercel.app ',
    });
    expect([...allowed]).toEqual([
      'https://smart-catering.vercel.app',
      'https://smart-catering-git-dev.vercel.app',
    ]);
  });

  it('allows http origins in development/test but rejects non-HTTPS origins in production', () => {
    expect([
      ...parseAllowedCorsOrigins({
        NODE_ENV: 'development',
        CORS_ALLOWED_ORIGINS: 'http://localhost:3000',
      }),
    ]).toEqual(['http://localhost:3000']);

    expect(() =>
      parseAllowedCorsOrigins({
        NODE_ENV: 'production',
        CORS_ALLOWED_ORIGINS: 'http://smart-catering.vercel.app',
      }),
    ).toThrow('CORS_ALLOWED_ORIGINS entries must use https: in production.');
  });

  it('rejects wildcards, invalid URLs, non-HTTP protocols, paths, and credentials', () => {
    expect(() => parseAllowedCorsOrigins({ CORS_ALLOWED_ORIGINS: '*' })).toThrow(/wildcards/);
    expect(() => parseAllowedCorsOrigins({ CORS_ALLOWED_ORIGINS: 'https://*.vercel.app' })).toThrow(
      /wildcards/,
    );
    expect(() => parseAllowedCorsOrigins({ CORS_ALLOWED_ORIGINS: 'not-a-url' })).toThrow(
      'CORS_ALLOWED_ORIGINS contains an invalid URL origin.',
    );
    expect(() =>
      parseAllowedCorsOrigins({ CORS_ALLOWED_ORIGINS: 'ftp://files.example.com' }),
    ).toThrow('CORS_ALLOWED_ORIGINS entries must use http: or https: protocol.');
    expect(() =>
      parseAllowedCorsOrigins({
        CORS_ALLOWED_ORIGINS: 'https://smart-catering.vercel.app/dashboard',
      }),
    ).toThrow(/bare origins/);
    expect(() =>
      parseAllowedCorsOrigins({
        CORS_ALLOWED_ORIGINS: 'https://user:pass@smart-catering.vercel.app',
      }),
    ).toThrow(/bare origins/);
  });

  it('omits Access-Control-Allow-Origin by default when CORS_ALLOWED_ORIGINS is empty', async () => {
    const apiKey = 'cors-test-backend-api-key';
    const origin = await startTestServer({
      NODE_ENV: 'production',
      CORS_ALLOWED_ORIGINS: '',
      BACKEND_API_KEY: apiKey,
    });
    const response = await fetch(`${origin}/api/v1/health`, {
      headers: {
        Origin: 'https://smart-catering.vercel.app',
        'X-API-Key': apiKey,
      },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('echoes exact allowed Vercel origin on GET/OPTIONS and denies unlisted origins', async () => {
    const apiKey = 'cors-test-backend-api-key';
    const origin = await startTestServer({
      NODE_ENV: 'production',
      CORS_ALLOWED_ORIGINS:
        'https://smart-catering.vercel.app,https://smart-catering-preview.vercel.app',
      BACKEND_API_KEY: apiKey,
    });

    const allowedGet = await fetch(`${origin}/api/v1/health`, {
      headers: {
        Origin: 'https://smart-catering.vercel.app',
        'X-API-Key': apiKey,
      },
    });
    expect(allowedGet.status).toBe(200);
    expect(allowedGet.headers.get('access-control-allow-origin')).toBe(
      'https://smart-catering.vercel.app',
    );
    expect(allowedGet.headers.get('access-control-expose-headers')).toContain('X-Request-Id');
    expect(allowedGet.headers.get('vary')).toContain('Origin');

    const allowedPreflight = await fetch(`${origin}/api/v1/health`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://smart-catering-preview.vercel.app',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'Content-Type,X-Request-Id',
      },
    });
    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers.get('access-control-allow-origin')).toBe(
      'https://smart-catering-preview.vercel.app',
    );

    const deniedGet = await fetch(`${origin}/api/v1/health`, {
      headers: {
        Origin: 'https://untrusted.example.com',
        'X-API-Key': apiKey,
      },
    });
    expect(deniedGet.status).toBe(200);
    expect(deniedGet.headers.get('access-control-allow-origin')).toBeNull();

    const serverToServerGet = await fetch(`${origin}/api/v1/health`, {
      headers: { 'X-API-Key': apiKey },
    });
    expect(serverToServerGet.status).toBe(200);
  });
});
