import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReminderScheduler, readWorkerScheduleConfig } from './scheduler.js';

function makeOkFetch() {
  return vi.fn<typeof fetch>().mockImplementation(async () => {
    return new Response(
      JSON.stringify({
        data: {
          referenceDate: '2026-12-17',
          dryRun: false,
          retryFailedOnly: false,
          counts: {
            sent: 1,
            retriedSent: 0,
            failed: 0,
            skippedAlreadySent: 0,
            skippedMaxRetries: 0,
            skippedUnconfigured: 0,
          },
        },
        meta: { requestId: '01941234-5678-7abc-8def-0123456789ab' },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('worker built-in reminder scheduler', () => {
  it('defaults to disabled when WORKER_SCHEDULE_INTERVAL_MS is omitted or 0', () => {
    expect(readWorkerScheduleConfig({})).toEqual({
      enabled: false,
      intervalMs: 0,
      startupDelayMs: 15_000,
    });
    expect(readWorkerScheduleConfig({ WORKER_SCHEDULE_INTERVAL_MS: '0' }).enabled).toBe(false);
  });

  it('validates WORKER_SCHEDULE_INTERVAL_MS and WORKER_SCHEDULE_STARTUP_DELAY_MS bounds', () => {
    expect(() => readWorkerScheduleConfig({ WORKER_SCHEDULE_INTERVAL_MS: '5000' })).toThrow(
      'WORKER_SCHEDULE_INTERVAL_MS',
    );
    expect(() => readWorkerScheduleConfig({ WORKER_SCHEDULE_INTERVAL_MS: 'abc' })).toThrow(
      'WORKER_SCHEDULE_INTERVAL_MS',
    );
    expect(() =>
      readWorkerScheduleConfig({
        WORKER_SCHEDULE_INTERVAL_MS: '60000',
        WORKER_SCHEDULE_STARTUP_DELAY_MS: '999999',
      }),
    ).toThrow('WORKER_SCHEDULE_STARTUP_DELAY_MS');
  });

  it('disables safely and logs an error when INTERNAL_SERVICE_SECRET is missing', () => {
    const logger = { info: vi.fn(), error: vi.fn() };
    const handle = createReminderScheduler({
      env: { WORKER_SCHEDULE_INTERVAL_MS: '900000', API_BASE_URL: 'http://api:3001' },
      logger,
    });
    expect(handle.enabled).toBe(false);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'worker_scheduler_disabled_invalid_config' }),
    );
  });

  it('runs startup and interval ticks, skips overlapping ticks, and stops cleanly', async () => {
    vi.useFakeTimers();
    const fetchImpl = makeOkFetch();
    const logger = { info: vi.fn(), error: vi.fn() };
    const handle = createReminderScheduler({
      env: {
        API_BASE_URL: 'http://api:3001',
        INTERNAL_SERVICE_SECRET: 'test-internal-secret-1234',
        WORKER_SCHEDULE_INTERVAL_MS: '60000',
        WORKER_SCHEDULE_STARTUP_DELAY_MS: '5000',
      },
      fetchImpl,
      logger,
    });

    expect(handle.enabled).toBe(true);
    handle.start();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    handle.stop();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('prevents overlapping in-flight ticks and survives transient API failures', async () => {
    let releaseFirst!: () => void;
    let callCount = 0;
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise<Response>((resolve) => {
          releaseFirst = () => resolve(new Response('{"detail":"boom"}', { status: 503 }));
        });
      }
      return makeOkFetch()('http://api:3001/api/v1/reminders/process-due');
    });
    const logger = { info: vi.fn(), error: vi.fn() };

    const handle = createReminderScheduler({
      env: {
        API_BASE_URL: 'http://api:3001',
        INTERNAL_SERVICE_SECRET: 'test-internal-secret-1234',
        WORKER_SCHEDULE_INTERVAL_MS: '60000',
      },
      fetchImpl,
      logger,
    });

    const first = handle.runOnce();
    const overlapped = await handle.runOnce();
    expect(overlapped).toBe(false);
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'worker_scheduler_tick_skipped_in_flight' }),
    );

    releaseFirst();
    expect(await first).toBe(false);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'worker_scheduler_tick_failed', statusCode: 503 }),
    );

    // Subsequent tick recovers cleanly
    expect(await handle.runOnce()).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
