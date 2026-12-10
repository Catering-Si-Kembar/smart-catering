import { describe, expect, it, vi } from 'vitest';
import type { ApiSuccess, ProcessDueRemindersSummary } from '@smart-catering/types';
import {
  DEFAULT_API_BASE_URL,
  DEFAULT_WORKER_REQUEST_TIMEOUT_MS,
  WorkerProcessDueError,
  parseProcessDueCliArgs,
  readProcessDueConfig,
  runProcessDueCli,
  triggerProcessDueReminders,
} from './process-due.js';

const SAMPLE_SUMMARY: ProcessDueRemindersSummary = {
  referenceDate: '2026-12-08',
  dryRun: false,
  retryFailedOnly: false,
  emailConfigured: false,
  scanned: {
    hMinus1Orders: 1,
    unpaidInvoices: 1,
    shoppingListOrders: 1,
    weeklyFinanceSummaries: 1,
    retryableFailedLogs: 0,
  },
  counts: {
    candidates: 6,
    sent: 6,
    retriedSent: 0,
    failed: 0,
    skippedAlreadySent: 0,
    skippedMaxRetries: 0,
    skippedUnconfigured: 4,
  },
  byChannel: {
    IN_APP: {
      sent: 4,
      retriedSent: 0,
      failed: 0,
      skippedAlreadySent: 0,
      skippedMaxRetries: 0,
      skippedUnconfigured: 0,
    },
    WHATSAPP: {
      sent: 2,
      retriedSent: 0,
      failed: 0,
      skippedAlreadySent: 0,
      skippedMaxRetries: 0,
      skippedUnconfigured: 0,
    },
    EMAIL: {
      sent: 0,
      retriedSent: 0,
      failed: 0,
      skippedAlreadySent: 0,
      skippedMaxRetries: 0,
      skippedUnconfigured: 4,
    },
  },
};

describe('worker process-due configuration', () => {
  it('reads defaults and strips trailing slash from API_BASE_URL', () => {
    const config = readProcessDueConfig({
      INTERNAL_SERVICE_SECRET: 'internal-secret-value-123456',
      API_BASE_URL: 'http://api:3001///',
    });
    expect(config).toEqual({
      apiBaseUrl: 'http://api:3001',
      internalServiceSecret: 'internal-secret-value-123456',
      timeoutMs: DEFAULT_WORKER_REQUEST_TIMEOUT_MS,
    });

    const defaultUrlConfig = readProcessDueConfig({
      INTERNAL_SERVICE_SECRET: 'internal-secret-value-123456',
      WORKER_REQUEST_TIMEOUT_MS: '5000',
    });
    expect(defaultUrlConfig.apiBaseUrl).toBe(DEFAULT_API_BASE_URL);
    expect(defaultUrlConfig.timeoutMs).toBe(5000);
  });

  it('rejects missing secret, invalid URL, unsupported protocol, and invalid timeout', () => {
    expect(() => readProcessDueConfig({})).toThrow('INTERNAL_SERVICE_SECRET');
    expect(() => readProcessDueConfig({ INTERNAL_SERVICE_SECRET: 'bad\nsecret' })).toThrow(
      'INTERNAL_SERVICE_SECRET',
    );
    expect(() =>
      readProcessDueConfig({
        INTERNAL_SERVICE_SECRET: 'secret',
        API_BASE_URL: '   ',
      }),
    ).toThrow('API_BASE_URL');
    expect(() =>
      readProcessDueConfig({
        INTERNAL_SERVICE_SECRET: 'secret',
        API_BASE_URL: 'not-a-url',
      }),
    ).toThrow('API_BASE_URL');
    expect(() =>
      readProcessDueConfig({
        INTERNAL_SERVICE_SECRET: 'secret',
        API_BASE_URL: 'ftp://api:3001',
      }),
    ).toThrow('http: or https:');
    expect(() =>
      readProcessDueConfig({
        INTERNAL_SERVICE_SECRET: 'secret',
        WORKER_REQUEST_TIMEOUT_MS: '50',
      }),
    ).toThrow('WORKER_REQUEST_TIMEOUT_MS');
    expect(() =>
      readProcessDueConfig({
        INTERNAL_SERVICE_SECRET: 'secret',
        WORKER_REQUEST_TIMEOUT_MS: 'abc',
      }),
    ).toThrow('WORKER_REQUEST_TIMEOUT_MS');
  });
});

describe('worker process-due CLI argument parsing', () => {
  it('parses all supported flags with both = and space syntax', () => {
    const parsed = parseProcessDueCliArgs([
      '--reference-date=2026-12-08',
      '--types',
      'h_minus_1,dp_reminder,H_MINUS_1',
      '--channels=IN_APP,WHATSAPP',
      '--retry-failed-only',
      '--dry-run',
    ]);
    expect(parsed).toEqual({
      referenceDate: '2026-12-08',
      types: ['H_MINUS_1', 'DP_REMINDER'],
      channels: ['IN_APP', 'WHATSAPP'],
      retryFailedOnly: true,
      dryRun: true,
    });
  });

  it('rejects invalid dates, unsupported enum values, missing values, and unknown flags', () => {
    expect(() => parseProcessDueCliArgs(['--reference-date', '08-12-2026'])).toThrow(
      '--reference-date',
    );
    expect(() => parseProcessDueCliArgs(['--types', 'INVALID_TYPE'])).toThrow('--types');
    expect(() => parseProcessDueCliArgs(['--types='])).toThrow('--types');
    expect(() => parseProcessDueCliArgs(['--channels', 'SMS'])).toThrow('--channels');
    expect(() => parseProcessDueCliArgs(['--reference-date'])).toThrow('Missing value');
    expect(() => parseProcessDueCliArgs(['--unknown-flag'])).toThrow('Unknown CLI option');
  });
});

describe('triggerProcessDueReminders & runProcessDueCli', () => {
  it('calls POST /api/v1/reminders/process-due with X-Internal-Token and returns summary', async () => {
    const envelope: ApiSuccess<ProcessDueRemindersSummary> = {
      data: SAMPLE_SUMMARY,
      meta: { requestId: 'b4b3cfc5-5a7e-4d0a-9c6f-740078c5158b' },
    };

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(envelope), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'X-Request-Id': 'b4b3cfc5-5a7e-4d0a-9c6f-740078c5158b',
        },
      }),
    );

    const result = await triggerProcessDueReminders(
      {
        apiBaseUrl: 'http://127.0.0.1:3001',
        internalServiceSecret: 'super-secret-internal-token',
        timeoutMs: 5000,
      },
      { referenceDate: '2026-12-08' },
      { fetchImpl: fetchMock, requestId: 'b4b3cfc5-5a7e-4d0a-9c6f-740078c5158b' },
    );

    expect(result.status).toBe(200);
    expect(result.summary.counts.sent).toBe(6);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:3001/api/v1/reminders/process-due',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'X-Internal-Token': 'super-secret-internal-token',
          'X-Request-Id': 'b4b3cfc5-5a7e-4d0a-9c6f-740078c5158b',
        }),
      }),
    );
  });

  it('handles HTTP ProblemDetails, non-JSON responses, invalid envelopes, and timeouts cleanly', async () => {
    const config = {
      apiBaseUrl: 'http://127.0.0.1:3001',
      internalServiceSecret: 'secret',
      timeoutMs: 500,
    };

    const unauthorizedFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Valid internal service token is required.' }), {
        status: 401,
      }),
    );
    await expect(
      triggerProcessDueReminders(config, {}, { fetchImpl: unauthorizedFetch }),
    ).rejects.toThrow(WorkerProcessDueError);

    const nonJsonFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('<html>502</html>', { status: 502 }));
    await expect(
      triggerProcessDueReminders(config, {}, { fetchImpl: nonJsonFetch }),
    ).rejects.toThrow('non-JSON');

    const badEnvelopeFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ data: {} }), { status: 200 }));
    await expect(
      triggerProcessDueReminders(config, {}, { fetchImpl: badEnvelopeFetch }),
    ).rejects.toThrow('unexpected process-due response envelope');

    const timeoutFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
    await expect(
      triggerProcessDueReminders(config, {}, { fetchImpl: timeoutFetch }),
    ).rejects.toThrow('timed out');
  });

  it('returns exit code 0 on success and 1 on failure without logging secret token', async () => {
    const logger = { info: vi.fn(), error: vi.fn() };
    const secretValue = 'never-log-this-worker-secret-token';

    const okFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: SAMPLE_SUMMARY,
          meta: { requestId: 'req-1' },
        }),
        { status: 200 },
      ),
    );

    const okCode = await runProcessDueCli(
      ['--reference-date=2026-12-08'],
      { API_BASE_URL: 'http://127.0.0.1:3001', INTERNAL_SERVICE_SECRET: secretValue },
      { fetchImpl: okFetch, logger, requestId: 'req-1' },
    );
    expect(okCode).toBe(0);
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'worker_process_due_succeeded' }),
    );
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(secretValue);

    const failFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error('ECONNREFUSED'));
    const failCode = await runProcessDueCli(
      [],
      { API_BASE_URL: 'http://127.0.0.1:3001', INTERNAL_SERVICE_SECRET: secretValue },
      { fetchImpl: failFetch, logger, requestId: 'req-2' },
    );
    expect(failCode).toBe(1);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'worker_process_due_failed' }),
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(secretValue);
  });
});
