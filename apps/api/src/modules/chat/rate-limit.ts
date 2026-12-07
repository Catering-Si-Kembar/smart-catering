import { createTooManyRequestsError } from '../../lib/errors.js';

export type RateLimiterOptions = Readonly<{
  limit: number;
  windowMs: number;
  now?: (() => number) | undefined;
}>;

/**
 * Lightweight per-key sliding-window limiter (in-memory, single API process).
 * Protects the paid LLM quota behind POST /api/v1/chat/messages.
 */
export class SlidingWindowRateLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly hits = new Map<string, number[]>();

  public constructor(options: RateLimiterOptions) {
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.now = options.now ?? (() => Date.now());
  }

  public consume(key: string): void {
    const current = this.now();
    const cutoff = current - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((timestamp) => timestamp > cutoff);

    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      throw createTooManyRequestsError(
        'Terlalu banyak pertanyaan dalam waktu singkat. Mohon tunggu sebentar sebelum bertanya lagi.',
      );
    }

    recent.push(current);
    this.hits.set(key, recent);
    this.prune(cutoff);
  }

  private prune(cutoff: number): void {
    if (this.hits.size < 500) {
      return;
    }
    for (const [key, timestamps] of this.hits.entries()) {
      if (timestamps.every((timestamp) => timestamp <= cutoff)) {
        this.hits.delete(key);
      }
    }
  }
}

export const DEFAULT_CHAT_RATE_LIMIT = 20;
export const DEFAULT_CHAT_RATE_WINDOW_MS = 60_000;
