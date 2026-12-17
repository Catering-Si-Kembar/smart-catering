import {
  isValidWahaSession,
  maskPhoneForLog,
  normalizeWhatsappNumber,
  parseWhatsappSenderIdentity,
} from './phone.js';
import type {
  WahaLidLookupPort,
  WahaLogger,
  WhatsappIdentityResolverPort,
  WhatsappResolvedIdentity,
} from './types.js';

export const DEFAULT_IDENTITY_CACHE_TTL_MS = 10 * 60 * 1_000;
export const DEFAULT_IDENTITY_CACHE_MAX_ENTRIES = 1_000;

interface CachedLidMapping {
  readonly normalizedPhone: string;
  readonly lid: string;
  readonly expiresAt: number;
}

export interface WhatsappIdentityResolverConfig {
  readonly lidLookup?: WahaLidLookupPort;
  readonly ttlMs?: number;
  readonly maxEntries?: number;
  readonly nowImpl?: () => number;
  readonly logger?: WahaLogger;
}

const DEFAULT_LOGGER: WahaLogger = {
  info: (payload) => console.info(JSON.stringify(payload)),
  warn: (payload) => console.warn(JSON.stringify(payload)),
  error: (payload) => console.error(JSON.stringify(payload)),
};

export class WhatsappIdentityResolver implements WhatsappIdentityResolverPort {
  private readonly lidLookup: WahaLidLookupPort | undefined;
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly nowImpl: () => number;
  private readonly logger: WahaLogger;
  private readonly cache = new Map<string, CachedLidMapping>();

  public constructor(config: WhatsappIdentityResolverConfig = {}) {
    this.lidLookup = config.lidLookup;
    this.ttlMs = Math.max(0, config.ttlMs ?? DEFAULT_IDENTITY_CACHE_TTL_MS);
    this.maxEntries = Math.max(1, config.maxEntries ?? DEFAULT_IDENTITY_CACHE_MAX_ENTRIES);
    this.nowImpl = config.nowImpl ?? (() => Date.now());
    this.logger = config.logger ?? DEFAULT_LOGGER;
  }

  private getCached(cacheKey: string, now: number): CachedLidMapping | null {
    const entry = this.cache.get(cacheKey);
    if (!entry) {
      return null;
    }
    if (now >= entry.expiresAt) {
      this.cache.delete(cacheKey);
      return null;
    }
    return entry;
  }

  private setCached(cacheKey: string, lid: string, normalizedPhone: string, now: number): void {
    if (this.ttlMs <= 0) {
      return;
    }

    // Evict expired entries first when approaching capacity.
    if (this.cache.size >= this.maxEntries) {
      for (const [key, entry] of this.cache.entries()) {
        if (now >= entry.expiresAt) {
          this.cache.delete(key);
        }
      }
    }

    // Enforce strict bounded cache size (FIFO eviction).
    while (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.cache.delete(oldestKey);
    }

    this.cache.set(cacheKey, {
      lid,
      normalizedPhone,
      expiresAt: now + this.ttlMs,
    });
  }

  public getCacheSize(): number {
    return this.cache.size;
  }

  public async resolve(
    rawSender: string,
    session: string,
    requestId?: string,
  ): Promise<WhatsappResolvedIdentity> {
    const parsed = parseWhatsappSenderIdentity(rawSender);

    if (parsed.kind === 'invalid') {
      return {
        status: 'invalid',
        senderKind: 'unknown',
        errorCode: 'INVALID_IDENTITY_FORMAT',
      };
    }

    if (parsed.kind === 'phone') {
      return {
        status: 'resolved',
        senderKind: 'phone',
        normalizedPhone: parsed.normalizedPhone,
        replyChatId: parsed.chatId,
        cacheHit: false,
      };
    }

    const trimmedSession = session.trim();
    if (!isValidWahaSession(trimmedSession)) {
      return {
        status: 'failed',
        senderKind: 'lid',
        lid: parsed.lid,
        errorCode: 'INVALID_WAHA_SESSION',
      };
    }

    const cacheKey = `${trimmedSession}:${parsed.lid}`;
    const now = this.nowImpl();
    const cached = this.getCached(cacheKey, now);
    if (cached) {
      return {
        status: 'resolved',
        senderKind: 'lid',
        normalizedPhone: cached.normalizedPhone,
        replyChatId: parsed.chatId,
        lid: parsed.lid,
        cacheHit: true,
      };
    }

    if (!this.lidLookup) {
      this.logger.warn({
        event: 'waha_lid_resolver_unavailable',
        sender: maskPhoneForLog(parsed.lid),
        session: trimmedSession,
        requestId: requestId ?? 'unknown',
      });
      return {
        status: 'failed',
        senderKind: 'lid',
        lid: parsed.lid,
        errorCode: 'WAHA_LID_RESOLVER_UNAVAILABLE',
      };
    }

    const lookupResult = await this.lidLookup.resolveLid({
      lid: parsed.lid,
      session: trimmedSession,
      ...(requestId ? { requestId } : {}),
    });

    if (lookupResult.status === 'resolved') {
      const normalizedPhone = normalizeWhatsappNumber(lookupResult.normalizedPhone);
      if (!normalizedPhone) {
        return {
          status: 'unresolved',
          senderKind: 'lid',
          lid: parsed.lid,
          errorCode: 'WAHA_LID_INVALID_PN',
        };
      }

      this.setCached(cacheKey, parsed.lid, normalizedPhone, this.nowImpl());
      this.logger.info({
        event: 'waha_lid_resolved',
        sender: maskPhoneForLog(parsed.lid),
        resolvedPhone: maskPhoneForLog(normalizedPhone),
        session: trimmedSession,
        requestId: requestId ?? 'unknown',
      });

      return {
        status: 'resolved',
        senderKind: 'lid',
        normalizedPhone,
        replyChatId: parsed.chatId,
        lid: parsed.lid,
        cacheHit: false,
      };
    }

    if (lookupResult.status === 'not_found' || lookupResult.status === 'invalid') {
      this.logger.warn({
        event: 'waha_lid_unresolved',
        sender: maskPhoneForLog(parsed.lid),
        session: trimmedSession,
        errorCode: lookupResult.errorCode,
        requestId: requestId ?? 'unknown',
      });
      return {
        status: 'unresolved',
        senderKind: 'lid',
        lid: parsed.lid,
        errorCode: lookupResult.errorCode,
      };
    }

    this.logger.error({
      event: 'waha_lid_resolution_failed',
      sender: maskPhoneForLog(parsed.lid),
      session: trimmedSession,
      errorCode: lookupResult.errorCode,
      requestId: requestId ?? 'unknown',
    });
    return {
      status: 'failed',
      senderKind: 'lid',
      lid: parsed.lid,
      errorCode: lookupResult.errorCode,
    };
  }
}
