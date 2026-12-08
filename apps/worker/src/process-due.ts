import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ApiSuccess,
  NotificationChannelValue,
  ProcessDueRemindersRequest,
  ProcessDueRemindersSummary,
  ScheduledReminderType,
} from '@smart-catering/types';

type Environment = Readonly<Record<string, string | undefined>>;

export const DEFAULT_API_BASE_URL = 'http://127.0.0.1:3001';
export const DEFAULT_WORKER_REQUEST_TIMEOUT_MS = 30_000;
const MIN_TIMEOUT_MS = 100;
const MAX_TIMEOUT_MS = 300_000;
const CRLF_REGEX = /[\r\n]/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const VALID_TYPES = new Set<ScheduledReminderType>([
  'H_MINUS_1',
  'DP_REMINDER',
  'SHOPPING_LIST',
  'WEEKLY_FINANCE_SUMMARY',
]);

const VALID_CHANNELS = new Set<NotificationChannelValue>(['IN_APP', 'WHATSAPP', 'EMAIL']);

export type ProcessDueWorkerConfig = Readonly<{
  apiBaseUrl: string;
  internalServiceSecret: string;
  timeoutMs: number;
}>;

export interface WorkerLogger {
  info(payload: Record<string, unknown>): void;
  error(payload: Record<string, unknown>): void;
}

const DEFAULT_LOGGER: WorkerLogger = {
  info: (payload) => console.info(JSON.stringify(payload)),
  error: (payload) => console.error(JSON.stringify(payload)),
};

export class WorkerProcessDueError extends Error {
  public readonly statusCode?: number | undefined;
  public readonly requestId?: string | undefined;

  public constructor(message: string, options?: { statusCode?: number; requestId?: string }) {
    super(message);
    this.name = 'WorkerProcessDueError';
    this.statusCode = options?.statusCode;
    this.requestId = options?.requestId;
  }
}

export function readProcessDueConfig(source: Environment = process.env): ProcessDueWorkerConfig {
  const rawBaseUrl = (source['API_BASE_URL'] ?? DEFAULT_API_BASE_URL).trim();
  if (rawBaseUrl.length === 0) {
    throw new WorkerProcessDueError('API_BASE_URL must not be blank.');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawBaseUrl);
  } catch {
    throw new WorkerProcessDueError('API_BASE_URL must be a valid HTTP(S) URL.');
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new WorkerProcessDueError('API_BASE_URL must use http: or https: protocol.');
  }

  const secret = (source['INTERNAL_SERVICE_SECRET'] ?? '').trim();
  if (secret.length === 0 || CRLF_REGEX.test(secret)) {
    throw new WorkerProcessDueError(
      'INTERNAL_SERVICE_SECRET is required and must not contain newline characters.',
    );
  }

  const rawTimeout = (
    source['WORKER_REQUEST_TIMEOUT_MS'] ?? String(DEFAULT_WORKER_REQUEST_TIMEOUT_MS)
  ).trim();
  if (!/^\d+$/.test(rawTimeout)) {
    throw new WorkerProcessDueError(
      `WORKER_REQUEST_TIMEOUT_MS must be an integer between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS}.`,
    );
  }
  const timeoutMs = Number(rawTimeout);
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < MIN_TIMEOUT_MS ||
    timeoutMs > MAX_TIMEOUT_MS
  ) {
    throw new WorkerProcessDueError(
      `WORKER_REQUEST_TIMEOUT_MS must be an integer between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS}.`,
    );
  }

  return Object.freeze({
    apiBaseUrl: parsedUrl.toString().replace(/\/+$/, ''),
    internalServiceSecret: secret,
    timeoutMs,
  });
}

function parseListFlag<T extends string>(
  raw: string,
  validSet: ReadonlySet<T>,
  flagName: string,
): readonly T[] {
  const values = raw
    .split(',')
    .map((item) => item.trim().toUpperCase())
    .filter((item) => item.length > 0);
  if (values.length === 0) {
    throw new WorkerProcessDueError(`${flagName} must specify at least one valid value.`);
  }
  const unique: T[] = [];
  for (const val of values) {
    if (!validSet.has(val as T)) {
      throw new WorkerProcessDueError(`Unsupported value "${val}" for ${flagName}.`);
    }
    if (!unique.includes(val as T)) {
      unique.push(val as T);
    }
  }
  return Object.freeze(unique);
}

export function parseProcessDueCliArgs(argv: readonly string[]): ProcessDueRemindersRequest {
  let referenceDate: string | undefined;
  let types: readonly ScheduledReminderType[] | undefined;
  let channels: readonly NotificationChannelValue[] | undefined;
  let retryFailedOnly: boolean | undefined;
  let dryRun: boolean | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] ?? '';
    if (token === '--retry-failed-only') {
      retryFailedOnly = true;
      continue;
    }
    if (token === '--dry-run') {
      dryRun = true;
      continue;
    }

    const [flag, inlineValue] = token.includes('=') ? token.split(/=(.*)/s, 2) : [token, undefined];
    const readValue = (): string => {
      if (inlineValue !== undefined) {
        return inlineValue;
      }
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new WorkerProcessDueError(`Missing value for CLI option ${flag}.`);
      }
      i += 1;
      return next;
    };

    if (flag === '--reference-date') {
      const value = readValue().trim();
      if (!ISO_DATE_REGEX.test(value)) {
        throw new WorkerProcessDueError('--reference-date must use YYYY-MM-DD format.');
      }
      referenceDate = value;
      continue;
    }

    if (flag === '--types') {
      types = parseListFlag(readValue(), VALID_TYPES, '--types');
      continue;
    }

    if (flag === '--channels') {
      channels = parseListFlag(readValue(), VALID_CHANNELS, '--channels');
      continue;
    }

    throw new WorkerProcessDueError(`Unknown CLI option: ${token}`);
  }

  return Object.freeze({
    ...(referenceDate !== undefined ? { referenceDate } : {}),
    ...(types !== undefined ? { types } : {}),
    ...(channels !== undefined ? { channels } : {}),
    ...(retryFailedOnly !== undefined ? { retryFailedOnly } : {}),
    ...(dryRun !== undefined ? { dryRun } : {}),
  });
}

export interface TriggerProcessDueOptions {
  readonly fetchImpl?: typeof fetch | undefined;
  readonly requestId?: string | undefined;
}

export type TriggerProcessDueResult = Readonly<{
  requestId: string;
  status: number;
  summary: ProcessDueRemindersSummary;
}>;

export async function triggerProcessDueReminders(
  config: ProcessDueWorkerConfig,
  payload: ProcessDueRemindersRequest = {},
  options: TriggerProcessDueOptions = {},
): Promise<TriggerProcessDueResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const requestId = options.requestId ?? randomUUID();
  const endpoint = `${config.apiBaseUrl}/api/v1/reminders/process-due`;

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Internal-Token': config.internalServiceSecret,
        'X-Request-Id': requestId,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (error) {
    const isTimeout =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    const detail = isTimeout
      ? `Request to ${endpoint} timed out after ${config.timeoutMs}ms.`
      : `Failed to reach ${endpoint}: ${error instanceof Error ? error.message : 'network error'}`;
    throw new WorkerProcessDueError(detail, { requestId });
  }

  const resolvedRequestId = response.headers.get('x-request-id') ?? requestId;
  let body: unknown;
  try {
    body = (await response.json()) as unknown;
  } catch {
    throw new WorkerProcessDueError(`API returned non-JSON response (HTTP ${response.status}).`, {
      statusCode: response.status,
      requestId: resolvedRequestId,
    });
  }

  if (!response.ok) {
    const detail =
      typeof body === 'object' &&
      body !== null &&
      'detail' in body &&
      typeof (body as { detail?: unknown }).detail === 'string'
        ? (body as { detail: string }).detail
        : `API returned HTTP ${response.status}.`;
    throw new WorkerProcessDueError(detail, {
      statusCode: response.status,
      requestId: resolvedRequestId,
    });
  }

  const envelope = body as Partial<ApiSuccess<ProcessDueRemindersSummary>>;
  if (
    typeof envelope !== 'object' ||
    envelope === null ||
    typeof envelope.data !== 'object' ||
    envelope.data === null ||
    typeof envelope.data.counts !== 'object'
  ) {
    throw new WorkerProcessDueError('API returned an unexpected process-due response envelope.', {
      statusCode: response.status,
      requestId: resolvedRequestId,
    });
  }

  return Object.freeze({
    requestId: resolvedRequestId,
    status: response.status,
    summary: envelope.data,
  });
}

export async function runProcessDueCli(
  argv: readonly string[] = process.argv.slice(2),
  env: Environment = process.env,
  deps: Readonly<{
    fetchImpl?: typeof fetch | undefined;
    logger?: WorkerLogger | undefined;
    requestId?: string | undefined;
  }> = {},
): Promise<number> {
  const logger = deps.logger ?? DEFAULT_LOGGER;
  try {
    const config = readProcessDueConfig(env);
    const payload = parseProcessDueCliArgs(argv);
    const result = await triggerProcessDueReminders(config, payload, {
      fetchImpl: deps.fetchImpl,
      requestId: deps.requestId,
    });
    logger.info({
      event: 'worker_process_due_succeeded',
      requestId: result.requestId,
      referenceDate: result.summary.referenceDate,
      dryRun: result.summary.dryRun,
      retryFailedOnly: result.summary.retryFailedOnly,
      counts: result.summary.counts,
    });
    return 0;
  } catch (error) {
    logger.error({
      event: 'worker_process_due_failed',
      error: error instanceof Error ? error.message : 'Unknown worker error.',
      ...(error instanceof WorkerProcessDueError && error.statusCode !== undefined
        ? { statusCode: error.statusCode }
        : {}),
      ...(error instanceof WorkerProcessDueError && error.requestId !== undefined
        ? { requestId: error.requestId }
        : {}),
    });
    return 1;
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  runProcessDueCli().then((code) => {
    process.exitCode = code;
  });
}
