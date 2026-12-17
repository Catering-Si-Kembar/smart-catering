import { createTooManyRequestsError } from '../../lib/errors.js';

export type RateLimiterOptions = Readonly<{
  limit: number;
  windowMs: number;
  maxEntries?: number | undefined;
  now?: (() => number) | undefined;
}>;

export const DEFAULT_RATE_LIMITER_MAX_ENTRIES = 5_000;

/**
 * Lightweight bounded per-key sliding-window limiter (in-memory, single API process).
 * Protects paid LLM quota and verification endpoints with bounded memory and amortized O(1) cost.
 */
export class SlidingWindowRateLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;
  private readonly hits = new Map<string, number[]>();
  private lastPruneAt = 0;

  public constructor(options: RateLimiterOptions) {
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.maxEntries = Math.max(100, options.maxEntries ?? DEFAULT_RATE_LIMITER_MAX_ENTRIES);
    this.now = options.now ?? (() => Date.now());
  }

  public consume(key: string): void {
    const current = this.now();
    const cutoff = current - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((timestamp) => timestamp > cutoff);

    if (recent.length >= this.limit) {
      this.hits.delete(key);
      this.hits.set(key, recent);
      throw createTooManyRequestsError(
        'Terlalu banyak pertanyaan dalam waktu singkat. Mohon tunggu sebentar sebelum bertanya lagi.',
      );
    }

    recent.push(current);
    // Refresh insertion order so FIFO eviction removes the stalest keys first.
    this.hits.delete(key);
    this.hits.set(key, recent);
    this.pruneAndCap(current, cutoff);
  }

  public size(): number {
    return this.hits.size;
  }

  private pruneAndCap(current: number, cutoff: number): void {
    const pruneIntervalMs = Math.max(1_000, Math.floor(this.windowMs / 2));
    if (this.hits.size >= 500 && current - this.lastPruneAt >= pruneIntervalMs) {
      this.lastPruneAt = current;
      for (const [key, timestamps] of this.hits.entries()) {
        if (timestamps.every((timestamp) => timestamp <= cutoff)) {
          this.hits.delete(key);
        }
      }
    }

    while (this.hits.size > this.maxEntries) {
      const oldestKey = this.hits.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.hits.delete(oldestKey);
    }
  }
}

export const DEFAULT_CHAT_RATE_LIMIT = 20;
export const DEFAULT_CHAT_RATE_WINDOW_MS = 60_000;
