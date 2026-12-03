import { maskPhoneForLog, normalizeWhatsappNumber, toWahaChatId } from './phone.js';
import type {
  WahaLogger,
  WahaOutboundMessageInput,
  WahaOutboundPort,
  WahaOutboundSendResult,
  WahaSessionSnapshot,
  WahaSessionState,
} from './types.js';

export const DEFAULT_WAHA_SESSION = 'default';
export const DEFAULT_WAHA_TIMEOUT_MS = 8_000;
export const DEFAULT_WAHA_MAX_ATTEMPTS = 2;
export const DEFAULT_WAHA_RETRY_DELAY_MS = 150;
export const DEFAULT_MAX_IDEMPOTENCY_KEYS = 2_000;

export interface WahaHttpClientConfig {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly defaultSession?: string;
  readonly timeoutMs?: number;
  readonly maxAttempts?: number;
  readonly retryDelayMs?: number;
  readonly maxIdempotencyKeys?: number;
  readonly fetchImpl?: typeof fetch;
  readonly logger?: WahaLogger;
  readonly sleepImpl?: (ms: number) => Promise<void>;
}

const DEFAULT_LOGGER: WahaLogger = {
  info: (payload) => console.info(JSON.stringify(payload)),
  warn: (payload) => console.warn(JSON.stringify(payload)),
  error: (payload) => console.error(JSON.stringify(payload)),
};

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function classifyFetchError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      return 'WAHA_TIMEOUT';
    }
    return 'WAHA_NETWORK_ERROR';
  }
  return 'WAHA_UNKNOWN_ERROR';
}

function mapWahaState(rawStatus: unknown): WahaSessionState {
  if (typeof rawStatus !== 'string') {
    return 'DISCONNECTED';
  }
  const normalized = rawStatus.trim().toUpperCase();
  if (normalized === 'WORKING') {
    return 'WORKING';
  }
  if (normalized === 'STOPPED') {
    return 'STOPPED';
  }
  return 'DISCONNECTED';
}

export class WahaHttpClient implements WahaOutboundPort {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly defaultSession: string;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly retryDelayMs: number;
  private readonly maxIdempotencyKeys: number;
  private readonly fetchImpl: typeof fetch;
  private readonly logger: WahaLogger;
  private readonly sleepImpl: (ms: number) => Promise<void>;
  private readonly sentIdempotencyKeys = new Map<string, string>();

  public constructor(config: WahaHttpClientConfig) {
    this.baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
    this.apiKey = config.apiKey.trim();
    this.defaultSession = config.defaultSession?.trim() || DEFAULT_WAHA_SESSION;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_WAHA_TIMEOUT_MS;
    this.maxAttempts = Math.max(1, config.maxAttempts ?? DEFAULT_WAHA_MAX_ATTEMPTS);
    this.retryDelayMs = Math.max(0, config.retryDelayMs ?? DEFAULT_WAHA_RETRY_DELAY_MS);
    this.maxIdempotencyKeys = Math.max(
      1,
      config.maxIdempotencyKeys ?? DEFAULT_MAX_IDEMPOTENCY_KEYS,
    );
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.logger = config.logger ?? DEFAULT_LOGGER;
    this.sleepImpl = config.sleepImpl ?? defaultSleep;
  }

  private rememberIdempotencyKey(key: string, messageId: string): void {
    if (this.sentIdempotencyKeys.size >= this.maxIdempotencyKeys) {
      const oldestKey = this.sentIdempotencyKeys.keys().next().value;
      if (oldestKey !== undefined) {
        this.sentIdempotencyKeys.delete(oldestKey);
      }
    }
    this.sentIdempotencyKeys.set(key, messageId);
  }

  public async sendTextMessage(input: WahaOutboundMessageInput): Promise<WahaOutboundSendResult> {
    const normalizedPhone = normalizeWhatsappNumber(input.to);
    const chatId = toWahaChatId(input.to);
    if (!normalizedPhone || !chatId) {
      return {
        status: 'FAILED_FALLBACK',
        normalizedPhone: '',
        attempts: 0,
        fallbackChannel: 'IN_APP_EMAIL',
        errorCode: 'INVALID_RECIPIENT_NUMBER',
      };
    }

    const idempotencyKey = input.idempotencyKey.trim();
    const existingMessageId = this.sentIdempotencyKeys.get(idempotencyKey);
    if (existingMessageId !== undefined) {
      return {
        status: 'DUPLICATE_SKIPPED',
        normalizedPhone,
        attempts: 0,
        messageId: existingMessageId,
      };
    }

    if (!this.baseUrl || !this.apiKey) {
      this.logger.warn({
        event: 'waha_send_unconfigured',
        recipient: maskPhoneForLog(normalizedPhone),
        fallbackChannel: 'IN_APP_EMAIL',
        requestId: input.requestId ?? 'unknown',
      });
      return {
        status: 'FAILED_FALLBACK',
        normalizedPhone,
        attempts: 0,
        fallbackChannel: 'IN_APP_EMAIL',
        errorCode: 'WAHA_UNCONFIGURED',
      };
    }

    const session = input.session?.trim() || this.defaultSession;
    let lastErrorCode = 'WAHA_DELIVERY_FAILED';

    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      try {
        const response = await this.fetchImpl(`${this.baseUrl}/api/sendText`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Api-Key': this.apiKey,
            ...(input.requestId ? { 'X-Request-Id': input.requestId } : {}),
          },
          body: JSON.stringify({
            session,
            chatId,
            text: input.text,
          }),
          signal: AbortSignal.timeout(this.timeoutMs),
        });

        if (response.ok) {
          let messageId = idempotencyKey;
          try {
            const parsed = (await response.json()) as { id?: unknown };
            if (typeof parsed.id === 'string' && parsed.id.trim().length > 0) {
              messageId = parsed.id.trim();
            }
          } catch {
            // Some WAHA versions return empty or non-JSON acknowledgment body.
          }

          this.rememberIdempotencyKey(idempotencyKey, messageId);
          return {
            status: 'SENT',
            normalizedPhone,
            attempts: attempt,
            messageId,
          };
        }

        lastErrorCode = `WAHA_HTTP_${response.status}`;
        if (response.status < 500 && response.status !== 429) {
          break;
        }
      } catch (error) {
        lastErrorCode = classifyFetchError(error);
      }

      if (attempt < this.maxAttempts) {
        await this.sleepImpl(this.retryDelayMs);
      }
    }

    this.logger.error({
      event: 'waha_delivery_failed_fallback',
      recipient: maskPhoneForLog(normalizedPhone),
      attempts: this.maxAttempts,
      errorCode: lastErrorCode,
      fallbackChannel: 'IN_APP_EMAIL',
      requestId: input.requestId ?? 'unknown',
    });

    return {
      status: 'FAILED_FALLBACK',
      normalizedPhone,
      attempts: this.maxAttempts,
      fallbackChannel: 'IN_APP_EMAIL',
      errorCode: lastErrorCode,
    };
  }

  public async getSessionStatus(sessionOverride?: string): Promise<WahaSessionSnapshot> {
    const session = sessionOverride?.trim() || this.defaultSession;
    if (!this.baseUrl || !this.apiKey) {
      return {
        connected: false,
        state: 'UNCONFIGURED',
        session,
        errorCode: 'WAHA_UNCONFIGURED',
      };
    }

    try {
      const response = await this.fetchImpl(
        `${this.baseUrl}/api/sessions/${encodeURIComponent(session)}`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'X-Api-Key': this.apiKey,
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );

      if (!response.ok) {
        return {
          connected: false,
          state: 'DISCONNECTED',
          session,
          errorCode: `WAHA_HTTP_${response.status}`,
        };
      }

      const payload = (await response.json()) as { status?: unknown };
      const state = mapWahaState(payload.status);
      return {
        connected: state === 'WORKING',
        state,
        session,
        ...(state === 'WORKING' ? {} : { errorCode: `WAHA_SESSION_${state}` }),
      };
    } catch (error) {
      return {
        connected: false,
        state: 'DISCONNECTED',
        session,
        errorCode: classifyFetchError(error),
      };
    }
  }
}
