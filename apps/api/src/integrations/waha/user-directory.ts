import { getDb } from '@smart-catering/db';
import { maskPhoneForLog, normalizeWhatsappNumber } from './phone.js';
import type {
  WahaDatabaseUserLookupPort,
  WahaDatabaseUserRecord,
  WahaLogger,
  WahaRegisteredUser,
  WahaUserDirectoryPort,
} from './types.js';

const DEFAULT_LOGGER: WahaLogger = {
  info: (payload) => console.info(JSON.stringify(payload)),
  warn: (payload) => console.warn(JSON.stringify(payload)),
  error: (payload) => console.error(JSON.stringify(payload)),
};

export class PrismaWahaUserLookup implements WahaDatabaseUserLookupPort {
  public async findAllWithWhatsappNumber(): Promise<readonly WahaDatabaseUserRecord[]> {
    const db = getDb();
    const users = await db.user.findMany({
      where: {
        whatsappNumber: {
          not: null,
        },
      },
      select: {
        id: true,
        role: true,
        whatsappNumber: true,
        isActive: true,
        name: true,
      },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    });

    return users.map((user) => ({
      id: user.id,
      role: user.role === 'ADMIN' ? 'ADMIN' : 'STAFF',
      whatsappNumber: user.whatsappNumber,
      isActive: user.isActive,
      name: user.name,
    }));
  }
}

export interface DatabaseBackedWahaUserDirectoryConfig {
  readonly whitelistUsers?: readonly WahaRegisteredUser[];
  readonly dbUserLookup?: WahaDatabaseUserLookupPort;
  /**
   * When true (default for prototype WAHA), incoming numbers MUST be present in
   * `WAHA_WHITELIST_NUMBERS`. Database lookup then provides authoritative userId,
   * role (RBAC), and active-account enforcement.
   */
  readonly requireWhitelist?: boolean;
  readonly logger?: WahaLogger;
}

export class DatabaseBackedWahaUserDirectory implements WahaUserDirectoryPort {
  private readonly whitelistUsers = new Map<string, WahaRegisteredUser>();
  private readonly dbUserLookup: WahaDatabaseUserLookupPort | undefined;
  private readonly requireWhitelist: boolean;
  private readonly logger: WahaLogger;

  public constructor(config: DatabaseBackedWahaUserDirectoryConfig = {}) {
    for (const user of config.whitelistUsers ?? []) {
      const normalized = normalizeWhatsappNumber(user.whatsappNumber);
      if (!normalized) {
        continue;
      }
      this.whitelistUsers.set(normalized, {
        ...user,
        whatsappNumber: normalized,
      });
    }
    this.dbUserLookup = config.dbUserLookup;
    this.requireWhitelist = config.requireWhitelist ?? true;
    this.logger = config.logger ?? DEFAULT_LOGGER;
  }

  public async findByWhatsappNumber(normalizedPhone: string): Promise<WahaRegisteredUser | null> {
    const normalized = normalizeWhatsappNumber(normalizedPhone);
    if (!normalized) {
      return null;
    }

    const whitelistEntry = this.whitelistUsers.get(normalized);
    if (this.requireWhitelist && !whitelistEntry) {
      return null;
    }
    if (!this.requireWhitelist && this.whitelistUsers.size > 0 && !whitelistEntry) {
      return null;
    }

    if (this.dbUserLookup) {
      let dbUsers: readonly WahaDatabaseUserRecord[];
      try {
        dbUsers = await this.dbUserLookup.findAllWithWhatsappNumber();
      } catch {
        this.logger.error({
          event: 'waha_user_directory_db_error',
          sender: maskPhoneForLog(normalized),
        });
        return null;
      }

      const matchingUsers = dbUsers.filter(
        (candidate) => normalizeWhatsappNumber(candidate.whatsappNumber) === normalized,
      );
      if (matchingUsers.length > 0) {
        const activeUser = matchingUsers.find((candidate) => candidate.isActive);
        if (!activeUser) {
          this.logger.warn({
            event: 'waha_inactive_db_user_rejected',
            sender: maskPhoneForLog(normalized),
          });
          return null;
        }
        return {
          userId: activeUser.id,
          role: activeUser.role,
          whatsappNumber: normalized,
          ...(activeUser.name ? { name: activeUser.name } : {}),
        };
      }
    }

    return whitelistEntry ?? null;
  }

  public async countWhitelistedUsers(): Promise<number> {
    if (this.whitelistUsers.size > 0 || this.requireWhitelist) {
      return this.whitelistUsers.size;
    }

    if (!this.dbUserLookup) {
      return 0;
    }

    try {
      const dbUsers = await this.dbUserLookup.findAllWithWhatsappNumber();
      const uniquePhones = new Set<string>();
      for (const user of dbUsers) {
        if (!user.isActive) {
          continue;
        }
        const normalized = normalizeWhatsappNumber(user.whatsappNumber);
        if (normalized) {
          uniquePhones.add(normalized);
        }
      }
      return uniquePhones.size;
    } catch {
      return 0;
    }
  }
}
