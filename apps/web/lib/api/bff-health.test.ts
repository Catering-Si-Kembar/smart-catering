import { describe, expect, it, vi } from 'vitest';
import type { AxiosInstance } from 'axios';
import {
  BFF_UNAVAILABLE_DETAIL,
  handleBffHealthRequest,
  normalizeBffRequestId,
} from './bff-health';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SAMPLE_UUID = '0192f0c8-7b3a-7000-8000-000000000001';

describe('bff-health handler', () => {
  it('normalizes canonical UUID request IDs and regenerates invalid values', () => {
    expect(normalizeBffRequestId(`  ${SAMPLE_UUID.toUpperCase()}  `)).toBe(SAMPLE_UUID);
    expect(normalizeBffRequestId('not-a-uuid')).toMatch(UUID_REGEX);
    expect(normalizeBffRequestId(null)).toMatch(UUID_REGEX);
    expect(normalizeBffRequestId(undefined)).toMatch(UUID_REGEX);
  });

  it('returns 200 JSON envelope and propagates X-Request-Id when upstream Express API is healthy', async () => {
    const getMock = vi.fn().mockResolvedValue({
      status: 200,
      data: {
        data: { status: 'ok', service: 'api' },
        meta: { requestId: SAMPLE_UUID },
      },
    });
    const clientFactory = vi.fn().mockReturnValue({ get: getMock } as unknown as AxiosInstance);

    const request = new Request('https://smart-catering.vercel.app/api/health', {
      method: 'GET',
      headers: { 'X-Request-Id': SAMPLE_UUID.toUpperCase() },
    });

    const response = await handleBffHealthRequest(request, {
      env: { VERCEL: '1', API_BASE_URL: 'https://api.example.com' },
      clientFactory,
    });

    expect(clientFactory).toHaveBeenCalledWith(SAMPLE_UUID, {
      VERCEL: '1',
      API_BASE_URL: 'https://api.example.com',
    });
    expect(getMock).toHaveBeenCalledWith('/api/v1/health');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-request-id')).toBe(SAMPLE_UUID);
    expect(await response.json()).toEqual({
      data: {
        status: 'ok',
        service: 'web',
        upstream: { api: 'ok' },
      },
      meta: {
        requestId: SAMPLE_UUID,
      },
    });
  });

  it('returns 200 empty body on HEAD request when upstream Express API is healthy', async () => {
    const getMock = vi.fn().mockResolvedValue({
      status: 200,
      data: {
        data: { status: 'ok', service: 'api' },
        meta: { requestId: SAMPLE_UUID },
      },
    });
    const clientFactory = vi.fn().mockReturnValue({ get: getMock } as unknown as AxiosInstance);

    const request = new Request('https://smart-catering.vercel.app/api/health', {
      method: 'HEAD',
    });

    const response = await handleBffHealthRequest(request, { clientFactory });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-request-id')).toMatch(UUID_REGEX);
    expect(await response.text()).toBe('');
  });

  it('returns RFC 9457 503 without crashing or leaking internal URLs when backend or DB is down', async () => {
    const getMock = vi
      .fn()
      .mockRejectedValue(
        new Error(
          'connect ECONNREFUSED https://secret-internal-api.example.com:3001 postgresql://secret',
        ),
      );
    const clientFactory = vi.fn().mockReturnValue({ get: getMock } as unknown as AxiosInstance);

    const request = new Request('https://smart-catering.vercel.app/api/v1/health', {
      method: 'GET',
      headers: { 'X-Request-Id': 'invalid-request-id' },
    });

    const response = await handleBffHealthRequest(request, {
      instancePath: '/api/v1/health',
      clientFactory,
    });

    expect(response.status).toBe(503);
    expect(response.headers.get('content-type')).toContain('application/problem+json');
    expect(response.headers.get('cache-control')).toBe('no-store');

    const body = await response.json();
    expect(body).toEqual({
      type: 'about:blank',
      title: 'Service Unavailable',
      status: 503,
      detail: BFF_UNAVAILABLE_DETAIL,
      instance: '/api/v1/health',
      requestId: response.headers.get('x-request-id'),
    });
    expect(body.requestId).toMatch(UUID_REGEX);
    expect(JSON.stringify(body)).not.toContain('secret-internal-api');
    expect(JSON.stringify(body)).not.toContain('postgresql://');
  });

  it('returns 503 when upstream responds with degraded or unexpected payload', async () => {
    const getMock = vi.fn().mockResolvedValue({
      status: 200,
      data: {
        data: { status: 'degraded', service: 'api' },
        meta: { requestId: SAMPLE_UUID },
      },
    });
    const clientFactory = vi.fn().mockReturnValue({ get: getMock } as unknown as AxiosInstance);

    const getRes = await handleBffHealthRequest(
      new Request('https://smart-catering.vercel.app/api/health', { method: 'GET' }),
      { clientFactory },
    );
    expect(getRes.status).toBe(503);

    const headRes = await handleBffHealthRequest(
      new Request('https://smart-catering.vercel.app/api/health', { method: 'HEAD' }),
      { clientFactory },
    );
    expect(headRes.status).toBe(503);
    expect(await headRes.text()).toBe('');
  });

  it('returns sanitized 503 when Vercel API_BASE_URL or BACKEND_API_KEY configuration is missing or invalid', async () => {
    const request = new Request('https://smart-catering.vercel.app/api/health', {
      method: 'GET',
      headers: { 'X-Request-Id': SAMPLE_UUID },
    });

    const invalidUrlRes = await handleBffHealthRequest(request, {
      env: { VERCEL: '1', API_BASE_URL: 'http://127.0.0.1:3001', BACKEND_API_KEY: 'valid-key' },
    });

    expect(invalidUrlRes.status).toBe(503);
    const invalidUrlBody = await invalidUrlRes.json();
    expect(invalidUrlBody.status).toBe(503);
    expect(invalidUrlBody.detail).toBe(BFF_UNAVAILABLE_DETAIL);
    expect(JSON.stringify(invalidUrlBody)).not.toContain('127.0.0.1');

    const missingKeyRes = await handleBffHealthRequest(request, {
      env: { VERCEL: '1', API_BASE_URL: 'https://api.example.com' },
    });
    expect(missingKeyRes.status).toBe(503);
    const missingKeyBody = await missingKeyRes.json();
    expect(missingKeyBody.status).toBe(503);
    expect(missingKeyBody.detail).toBe(BFF_UNAVAILABLE_DETAIL);
  });

  it('injects X-API-Key header through default createServerApiClient when BACKEND_API_KEY is configured', async () => {
    const { createServerApiClient } = await import('./server');
    const serverKey = 'bff-health-server-key';
    let capturedApiKey: string | undefined;

    const response = await handleBffHealthRequest(
      new Request('https://smart-catering.vercel.app/api/v1/health', {
        method: 'GET',
        headers: {
          'X-Request-Id': SAMPLE_UUID,
          'X-API-Key': 'spoofed-browser-key',
        },
      }),
      {
        instancePath: '/api/v1/health',
        env: {
          VERCEL: '1',
          API_BASE_URL: 'https://api.example.com',
          BACKEND_API_KEY: serverKey,
        },
        clientFactory: (reqId, env) => {
          const realClient = createServerApiClient(reqId, env);
          capturedApiKey = realClient.defaults.headers['X-API-Key'] as string | undefined;
          realClient.defaults.adapter = async (config) => ({
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              data: { status: 'ok', service: 'api' },
              meta: { requestId: SAMPLE_UUID },
            },
          });
          return realClient;
        },
      },
    );

    expect(capturedApiKey).toBe(serverKey);
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain(serverKey);
  });
});
