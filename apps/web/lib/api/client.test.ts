import { afterEach, describe, expect, it, vi } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import {
  apiClient,
  formatProblemMessageId,
  handleUnauthorizedRedirect,
  normalizeApiError,
} from './client';
import {
  BACKEND_API_KEY_HEADER,
  createServerApiClient,
  isVercelDeploymentEnv,
  resolveServerApiBaseUrl,
  resolveServerBackendApiKey,
} from './server';

describe('client api utilities', () => {
  it('configures apiClient with /api baseURL, credentials, and JSON accept header', () => {
    expect(apiClient.defaults.baseURL).toBe('/api');
    expect(apiClient.defaults.timeout).toBe(10_000);
    expect(apiClient.defaults.withCredentials).toBe(true);
    expect(apiClient.defaults.headers.Accept).toBe('application/json');
  });

  describe('normalizeApiError', () => {
    it('extracts ProblemDetails from AxiosError response', () => {
      const error = new AxiosError('Bad Request', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 400,
        statusText: 'Bad Request',
        headers: { 'x-request-id': 'req-999' },
        config: { headers: new AxiosHeaders() },
        data: {
          type: 'about:blank',
          title: 'Validation Error',
          status: 400,
          detail: 'Invalid input',
          instance: '/api/v1/resource',
          requestId: 'req-123',
          errors: [
            { path: 'name', code: 'invalid_value' as const, message: 'Invalid value' as const },
          ],
        },
      });

      const normalized = normalizeApiError(error);
      expect(normalized).toEqual({
        type: 'about:blank',
        title: 'Validation Error',
        status: 400,
        detail: 'Invalid input',
        instance: '/api/v1/resource',
        requestId: 'req-123',
        errors: [{ path: 'name', code: 'invalid_value', message: 'Invalid value' }],
      });
    });

    it('handles AxiosError with non-ProblemDetails object data', () => {
      const error = new AxiosError('Not Found', 'ERR_NOT_FOUND', undefined, undefined, {
        status: 404,
        statusText: 'Not Found',
        headers: { 'x-request-id': 'header-req' },
        config: { headers: new AxiosHeaders() },
        data: 'Not found string',
      });

      const normalized = normalizeApiError(error, '/fallback');
      expect(normalized.title).toBe('Internal Server Error');
      expect(normalized.status).toBe(404);
      expect(normalized.detail).toBe('Not Found');
      expect(normalized.instance).toBe('/fallback');
      expect(normalized.requestId).toBe('header-req');
    });

    it('falls back to header requestId when data.requestId is missing in ProblemDetails', () => {
      const error = new AxiosError('Conflict', 'ERR_CONFLICT', undefined, undefined, {
        status: 409,
        statusText: 'Conflict',
        headers: { 'x-request-id': 'header-req-id' },
        config: { headers: new AxiosHeaders() },
        data: {
          title: 'Conflict Detected',
        },
      });

      const normalized = normalizeApiError(error);
      expect(normalized.title).toBe('Conflict Detected');
      expect(normalized.status).toBe(409);
      expect(normalized.requestId).toBe('header-req-id');
    });

    it('normalizes Axios timeout errors without response as 504 Gateway Timeout', () => {
      const timeoutError = new AxiosError('timeout of 20000ms exceeded', 'ECONNABORTED');
      const normalized = normalizeApiError(timeoutError, '/api/v1/chat/messages');
      expect(normalized).toEqual({
        type: 'about:blank',
        title: 'Gateway Timeout',
        status: 504,
        detail: 'timeout of 20000ms exceeded',
        instance: '/api/v1/chat/messages',
        requestId: 'unknown',
      });
    });

    it('normalizes standard Error objects', () => {
      const error = new Error('Network timeout');
      const normalized = normalizeApiError(error, '/custom/path');
      expect(normalized).toEqual({
        type: 'about:blank',
        title: 'Internal Server Error',
        status: 500,
        detail: 'Network timeout',
        instance: '/custom/path',
        requestId: 'unknown',
      });
    });

    it('normalizes non-error throwables', () => {
      const normalized = normalizeApiError('Something went wrong');
      expect(normalized).toEqual({
        type: 'about:blank',
        title: 'Internal Server Error',
        status: 500,
        detail: 'An unexpected error occurred',
        instance: '/api',
        requestId: 'unknown',
      });
    });
  });

  describe('formatProblemMessageId and handleUnauthorizedRedirect', () => {
    it('maps ProblemDetails statuses to clear Indonesian user messages', () => {
      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Unauthorized',
          status: 401,
          detail: 'Invalid credentials',
          instance: '/api/v1/auth/login',
          requestId: 'req-1',
        }),
      ).toContain('Nama pengguna atau kata sandi salah');

      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Forbidden',
          status: 403,
          detail: 'Forbidden',
          instance: '/api/v1/auth/users',
          requestId: 'req-2',
        }),
      ).toContain('tidak memiliki izin');

      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          detail: 'Duplicate',
          instance: '/api/v1/auth/users',
          requestId: 'req-3',
        }),
      ).toContain('bentrok');

      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Validation Error',
          status: 422,
          detail: 'Invalid input',
          instance: '/api/v1/auth/users',
          requestId: 'req-4',
          errors: [{ path: 'body.username', code: 'invalid_value', message: 'Invalid value' }],
        }),
      ).toContain('Nama pengguna');

      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Too Many Requests',
          status: 429,
          detail: 'Rate limit exceeded',
          instance: '/api/v1/chat/messages',
          requestId: 'req-429',
        }),
      ).toContain('Terlalu banyak permintaan');

      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Service Unavailable',
          status: 503,
          detail: 'Down',
          instance: '/api/v1/auth/me',
          requestId: 'req-5',
        }),
      ).toContain('Server sedang sibuk');

      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          detail: 'Invoice is already PAID',
          instance: '/api/v1/finance/payments',
          requestId: 'req-6',
        }),
      ).toContain('lunas');

      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          detail: 'Down payment required before confirming order',
          instance: '/api/v1/orders/ord-1/status',
          requestId: 'req-7',
        }),
      ).toContain('pembayaran DP belum tercatat');

      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          detail: 'Invalid status transition from DELIVERED',
          instance: '/api/v1/orders/ord-1/status',
          requestId: 'req-8',
        }),
      ).toContain('perubahan status');

      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Unprocessable Content',
          status: 422,
          detail: 'Payment exceeds remaining balance',
          instance: '/api/v1/finance/payments',
          requestId: 'req-9',
        }),
      ).toContain('melebihi sisa tagihan');

      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Unprocessable Content',
          status: 422,
          detail: 'Payment amount must be greater than zero.',
          instance: '/api/v1/finance/payments',
          requestId: 'req-10',
        }),
      ).toContain('lebih dari Rp 0');

      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Unprocessable Content',
          status: 422,
          detail: 'Event date cannot be in the past',
          instance: '/api/v1/orders',
          requestId: 'req-11',
        }),
      ).toContain('masa lalu');

      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Validation Error',
          status: 422,
          detail:
            'Data historis belum cukup untuk forecasting: ditemukan 2 minggu unik (minimal 4 minggu unik diperlukan). Aktifkan data simulasi atau tambahkan riwayat pesanan terlebih dahulu.',
          instance: '/api/v1/analytics/forecast-ingredients',
          requestId: 'req-forecast-422',
          errors: [{ path: 'recentMenuOrders', code: 'invalid_value', message: 'Invalid value' }],
        }),
      ).toBe(
        'Data historis belum cukup untuk forecasting: ditemukan 2 minggu unik (minimal 4 minggu unik diperlukan). Aktifkan data simulasi atau tambahkan riwayat pesanan terlebih dahulu.',
      );

      expect(
        formatProblemMessageId({
          type: 'about:blank',
          title: 'Validation Error',
          status: 422,
          detail: 'Invalid input',
          instance: '/api/v1/analytics/forecast-ingredients',
          requestId: 'req-forecast-fallback',
          errors: [{ path: 'recentMenuOrders', code: 'invalid_value', message: 'Invalid value' }],
        }),
      ).toBe('Periksa kembali isian berikut: Riwayat pesanan mingguan.');
    });

    it('redirects to /login on 401 except on login requests, /login, /tanya, or external chat', () => {
      const redirectSpy = vi.fn();

      expect(handleUnauthorizedRedirect(403, '/v1/auth/users', '/akun', redirectSpy)).toBe(false);
      expect(handleUnauthorizedRedirect(401, '/v1/auth/login', '/login', redirectSpy)).toBe(false);
      expect(handleUnauthorizedRedirect(401, '/v1/auth/me', '/login', redirectSpy)).toBe(false);
      expect(
        handleUnauthorizedRedirect(401, '/v1/chat/external/messages', '/tanya', redirectSpy),
      ).toBe(false);
      expect(handleUnauthorizedRedirect(401, '/v1/any', '/tanya', redirectSpy)).toBe(false);
      expect(redirectSpy).not.toHaveBeenCalled();

      expect(handleUnauthorizedRedirect(401, '/v1/auth/users', '/akun', redirectSpy)).toBe(true);
      expect(redirectSpy).toHaveBeenCalledWith('/login?next=%2Fakun');
    });
  });

  describe('server api utilities', () => {
    const originalWindow = (globalThis as unknown as { window?: unknown }).window;

    afterEach(() => {
      if (originalWindow === undefined) {
        delete (globalThis as unknown as { window?: unknown }).window;
      } else {
        (globalThis as unknown as { window?: unknown }).window = originalWindow;
      }
    });

    it('detects Vercel deployment environments accurately', () => {
      expect(isVercelDeploymentEnv({})).toBe(false);
      expect(isVercelDeploymentEnv({ VERCEL_ENV: 'development' })).toBe(false);
      expect(isVercelDeploymentEnv({ VERCEL: '1', VERCEL_ENV: 'development' })).toBe(false);
      expect(isVercelDeploymentEnv({ VERCEL: '1' })).toBe(true);
      expect(isVercelDeploymentEnv({ VERCEL_ENV: 'production' })).toBe(true);
      expect(isVercelDeploymentEnv({ VERCEL_ENV: 'preview' })).toBe(true);
    });

    it('resolves default server api base url when env is empty outside Vercel', () => {
      expect(resolveServerApiBaseUrl({})).toBe('http://127.0.0.1:3001');
      expect(resolveServerApiBaseUrl({ VERCEL: '1', VERCEL_ENV: 'development' })).toBe(
        'http://127.0.0.1:3001',
      );
    });

    it('resolves custom server api base url from env with trailing slash trimmed', () => {
      expect(resolveServerApiBaseUrl({ API_BASE_URL: 'http://api.internal:3001/' })).toBe(
        'http://api.internal:3001',
      );
      expect(resolveServerApiBaseUrl({ API_BASE_URL: '  https://custom-api.com/// ' })).toBe(
        'https://custom-api.com',
      );
    });

    it('rejects malformed URLs, non-http protocols, and embedded credentials without echoing secrets', () => {
      expect(() => resolveServerApiBaseUrl({ API_BASE_URL: 'not-a-valid-url' })).toThrow(
        'API_BASE_URL must be a valid HTTP or HTTPS URL.',
      );
      expect(() => resolveServerApiBaseUrl({ API_BASE_URL: 'ftp://api.example.com' })).toThrow(
        'API_BASE_URL must use http: or https: protocol.',
      );
      expect(() =>
        resolveServerApiBaseUrl({ API_BASE_URL: 'https://admin:supersecret@api.example.com' }),
      ).toThrow('API_BASE_URL must not embed URL credentials.');
    });

    it('enforces explicit HTTPS public domain when running on Vercel', () => {
      expect(() => resolveServerApiBaseUrl({ VERCEL: '1' })).toThrow(
        'API_BASE_URL must be explicitly configured on Vercel deployments.',
      );
      expect(() =>
        resolveServerApiBaseUrl({ VERCEL: '1', API_BASE_URL: 'http://api.example.com' }),
      ).toThrow('API_BASE_URL on Vercel must use https: protocol.');
      expect(() =>
        resolveServerApiBaseUrl({
          VERCEL_ENV: 'production',
          API_BASE_URL: 'https://localhost:3001',
        }),
      ).toThrow(/public HTTPS domain/);
      expect(() =>
        resolveServerApiBaseUrl({ VERCEL_ENV: 'preview', API_BASE_URL: 'https://127.0.0.1:3001' }),
      ).toThrow(/public HTTPS domain/);
      expect(() =>
        resolveServerApiBaseUrl({ VERCEL: '1', API_BASE_URL: 'https://203.0.113.10:3001' }),
      ).toThrow(/public HTTPS domain/);
      expect(() =>
        resolveServerApiBaseUrl({ VERCEL: '1', API_BASE_URL: 'https://ai-service:8001' }),
      ).toThrow(/public HTTPS domain/);
      expect(() =>
        resolveServerApiBaseUrl({ VERCEL: '1', API_BASE_URL: 'https://internalhost' }),
      ).toThrow(/public HTTPS domain/);

      expect(
        resolveServerApiBaseUrl({
          VERCEL: '1',
          VERCEL_ENV: 'production',
          API_BASE_URL: 'https://api.cateringsikembar.id/',
        }),
      ).toBe('https://api.cateringsikembar.id');
    });

    it('throws error when resolveServerApiBaseUrl or resolveServerBackendApiKey is called in browser environment', () => {
      (globalThis as unknown as { window: unknown }).window = {};
      expect(() => resolveServerApiBaseUrl({})).toThrow(
        'resolveServerApiBaseUrl must only be called on the server',
      );
      expect(() => resolveServerBackendApiKey({})).toThrow(
        'resolveServerBackendApiKey must only be called on the server',
      );
    });

    it('resolves BACKEND_API_KEY optionally in local dev/test and enforces it on Vercel without leaking secrets', () => {
      expect(resolveServerBackendApiKey({})).toBeUndefined();
      expect(resolveServerBackendApiKey({ BACKEND_API_KEY: '   ' })).toBeUndefined();
      expect(
        resolveServerBackendApiKey({ VERCEL: '1', VERCEL_ENV: 'development', BACKEND_API_KEY: '' }),
      ).toBeUndefined();
      expect(resolveServerBackendApiKey({ BACKEND_API_KEY: '  local-secret-key  ' })).toBe(
        'local-secret-key',
      );

      expect(() => resolveServerBackendApiKey({ VERCEL: '1' })).toThrow(
        'BACKEND_API_KEY must be explicitly configured on Vercel deployments.',
      );
      expect(() =>
        resolveServerBackendApiKey({ VERCEL_ENV: 'preview', BACKEND_API_KEY: '' }),
      ).toThrow('BACKEND_API_KEY must be explicitly configured on Vercel deployments.');
      expect(() =>
        resolveServerBackendApiKey({ VERCEL_ENV: 'production', BACKEND_API_KEY: '   ' }),
      ).toThrow('BACKEND_API_KEY must be explicitly configured on Vercel deployments.');

      const crlfKey = 'secret-with-crlf\r\n';
      let caughtMessage = '';
      try {
        resolveServerBackendApiKey({ BACKEND_API_KEY: crlfKey });
      } catch (error) {
        caughtMessage = error instanceof Error ? error.message : '';
      }
      expect(caughtMessage).toMatch(/control characters/);
      expect(caughtMessage).not.toContain('secret-with-crlf');

      expect(() => resolveServerBackendApiKey({ BACKEND_API_KEY: 'secret with space' })).toThrow(
        'BACKEND_API_KEY must not contain whitespace.',
      );
    });

    it('creates server api client with requestId, X-API-Key, and env override', () => {
      const clientWithId = createServerApiClient('custom-request-id', {
        BACKEND_API_KEY: 'local-api-key',
      });
      expect(clientWithId.defaults.baseURL).toBe('http://127.0.0.1:3001');
      expect(clientWithId.defaults.timeout).toBe(10_000);
      expect(clientWithId.defaults.headers['X-Request-Id']).toBe('custom-request-id');
      expect(clientWithId.defaults.headers[BACKEND_API_KEY_HEADER]).toBe('local-api-key');

      const vercelClient = createServerApiClient('req-vercel', {
        VERCEL: '1',
        API_BASE_URL: 'https://api.example.com/',
        BACKEND_API_KEY: 'vercel-server-api-key',
      });
      expect(vercelClient.defaults.baseURL).toBe('https://api.example.com');
      expect(vercelClient.defaults.headers[BACKEND_API_KEY_HEADER]).toBe('vercel-server-api-key');

      expect(() =>
        createServerApiClient('req-vercel-missing-key', {
          VERCEL: '1',
          API_BASE_URL: 'https://api.example.com/',
        }),
      ).toThrow('BACKEND_API_KEY must be explicitly configured on Vercel deployments.');

      const clientWithoutId = createServerApiClient(undefined, {});
      expect(clientWithoutId.defaults.headers['X-Request-Id']).toBeUndefined();
      expect(clientWithoutId.defaults.headers[BACKEND_API_KEY_HEADER]).toBeUndefined();

      const clientWithEmptyId = createServerApiClient('   ', {});
      expect(clientWithEmptyId.defaults.headers['X-Request-Id']).toBeUndefined();
    });
  });
});
