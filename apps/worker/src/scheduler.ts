import {
  WorkerProcessDueError,
  readProcessDueConfig,
  triggerProcessDueReminders,
  type ProcessDueWorkerConfig,
  type WorkerLogger,
} from './process-due.js';

type Environment = Readonly<Record<string, string | undefined>>;

export const MIN_SCHEDULE_INTERVAL_MS = 60_000;
export const MAX_SCHEDULE_INTERVAL_MS = 86_400_000;
export const DEFAULT_SCHEDULE_STARTUP_DELAY_MS = 15_000;
export const MAX_SCHEDULE_STARTUP_DELAY_MS = 300_000;

export type WorkerScheduleConfig = Readonly<{
  enabled: boolean;
  intervalMs: number;
  startupDelayMs: number;
}>;

export interface ReminderSchedulerHandle {
  readonly enabled: boolean;
  readonly intervalMs: number;
  start(): void;
  stop(): void;
  runOnce(): Promise<boolean>;
}

const DEFAULT_LOGGER: WorkerLogger = {
  info: (payload) => console.info(JSON.stringify(payload)),
  error: (payload) => console.error(JSON.stringify(payload)),
};

function parseNonNegativeInteger(raw: string, varName: string): number {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`${varName} must be a non-negative integer.`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${varName} must be a safe integer.`);
  }
  return value;
}

export function readWorkerScheduleConfig(source: Environment = process.env): WorkerScheduleConfig {
  const rawInterval = source['WORKER_SCHEDULE_INTERVAL_MS'];
  const intervalMs =
    rawInterval === undefined || rawInterval.trim().length === 0
      ? 0
      : parseNonNegativeInteger(rawInterval, 'WORKER_SCHEDULE_INTERVAL_MS');

  if (
    intervalMs !== 0 &&
    (intervalMs < MIN_SCHEDULE_INTERVAL_MS || intervalMs > MAX_SCHEDULE_INTERVAL_MS)
  ) {
    throw new Error(
      `WORKER_SCHEDULE_INTERVAL_MS must be 0 (disabled) or between ${MIN_SCHEDULE_INTERVAL_MS} and ${MAX_SCHEDULE_INTERVAL_MS}.`,
    );
  }

  const rawStartupDelay = source['WORKER_SCHEDULE_STARTUP_DELAY_MS'];
  const startupDelayMs =
    rawStartupDelay === undefined || rawStartupDelay.trim().length === 0
      ? DEFAULT_SCHEDULE_STARTUP_DELAY_MS
      : parseNonNegativeInteger(rawStartupDelay, 'WORKER_SCHEDULE_STARTUP_DELAY_MS');

  if (startupDelayMs > MAX_SCHEDULE_STARTUP_DELAY_MS) {
    throw new Error(
      `WORKER_SCHEDULE_STARTUP_DELAY_MS must be between 0 and ${MAX_SCHEDULE_STARTUP_DELAY_MS}.`,
    );
  }

  return Object.freeze({
    enabled: intervalMs > 0,
    intervalMs,
    startupDelayMs,
  });
}

export interface CreateReminderSchedulerOptions {
  readonly env?: Environment | undefined;
  readonly fetchImpl?: typeof fetch | undefined;
  readonly logger?: WorkerLogger | undefined;
}

export function createReminderScheduler(
  options: CreateReminderSchedulerOptions = {},
): ReminderSchedulerHandle {
  const env = options.env ?? process.env;
  const logger = options.logger ?? DEFAULT_LOGGER;
  const schedule = readWorkerScheduleConfig(env);

  if (!schedule.enabled) {
    return {
      enabled: false,
      intervalMs: 0,
      start: () => undefined,
      stop: () => undefined,
      runOnce: async () => false,
    };
  }

  let processDueConfig: ProcessDueWorkerConfig;
  try {
    processDueConfig = readProcessDueConfig(env);
  } catch (error) {
    logger.error({
      event: 'worker_scheduler_disabled_invalid_config',
      error: error instanceof Error ? error.message : 'Invalid process-due configuration.',
    });
    return {
      enabled: false,
      intervalMs: 0,
      start: () => undefined,
      stop: () => undefined,
      runOnce: async () => false,
    };
  }

  let startupTimer: ReturnType<typeof setTimeout> | null = null;
  let intervalTimer: ReturnType<typeof setInterval> | null = null;
  let inFlight = false;
  let stopped = false;

  const runOnce = async (): Promise<boolean> => {
    if (stopped) {
      return false;
    }
    if (inFlight) {
      logger.info({
        event: 'worker_scheduler_tick_skipped_in_flight',
        intervalMs: schedule.intervalMs,
      });
      return false;
    }
    inFlight = true;
    try {
      const result = await triggerProcessDueReminders(
        processDueConfig,
        {},
        {
          fetchImpl: options.fetchImpl,
        },
      );
      logger.info({
        event: 'worker_scheduler_tick_succeeded',
        requestId: result.requestId,
        referenceDate: result.summary.referenceDate,
        counts: result.summary.counts,
      });
      return true;
    } catch (error) {
      logger.error({
        event: 'worker_scheduler_tick_failed',
        error: error instanceof Error ? error.message : 'Unknown scheduler error.',
        ...(error instanceof WorkerProcessDueError && error.statusCode !== undefined
          ? { statusCode: error.statusCode }
          : {}),
        ...(error instanceof WorkerProcessDueError && error.requestId !== undefined
          ? { requestId: error.requestId }
          : {}),
      });
      return false;
    } finally {
      inFlight = false;
    }
  };

  return {
    enabled: true,
    intervalMs: schedule.intervalMs,
    start: () => {
      if (stopped || startupTimer !== null || intervalTimer !== null) {
        return;
      }
      startupTimer = setTimeout(() => {
        startupTimer = null;
        void runOnce();
      }, schedule.startupDelayMs);
      intervalTimer = setInterval(() => {
        void runOnce();
      }, schedule.intervalMs);
    },
    stop: () => {
      stopped = true;
      if (startupTimer !== null) {
        clearTimeout(startupTimer);
        startupTimer = null;
      }
      if (intervalTimer !== null) {
        clearInterval(intervalTimer);
        intervalTimer = null;
      }
    },
    runOnce,
  };
}
