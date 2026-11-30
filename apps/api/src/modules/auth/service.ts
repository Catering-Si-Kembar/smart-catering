import { hashPasswordAsync, verifyPasswordAsync } from '@smart-catering/db';
import { createConflictError, createUnauthorizedError } from '../../lib/errors.js';
import type { PaginationQuery } from '../../lib/pagination.js';
import { AuthTokenManager, BEARER_WWW_AUTHENTICATE } from './token.js';
import { PrismaAuthRepository } from './repository.js';
import type {
  AuthContext,
  AuthRepository,
  AuthSession,
  AuthTokenPayload,
  CreateUserInput,
  ListUsersFilters,
  LoginInput,
  PublicUser,
  UserRecord,
} from './types.js';

const DUMMY_PASSWORD_HASH = `scrypt:${'0'.repeat(32)}:${'0'.repeat(128)}`;

export function toPublicUser(record: UserRecord): PublicUser {
  return Object.freeze({
    id: record.id,
    username: record.username,
    name: record.name,
    role: record.role,
    whatsappNumber: record.whatsappNumber,
    isActive: record.isActive,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  });
}

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export interface AuthServiceDependencies {
  repository?: AuthRepository | undefined;
  tokenManager?: AuthTokenManager | undefined;
}

export class AuthService {
  private readonly repository: AuthRepository;
  private readonly tokenManager: AuthTokenManager;

  public constructor(dependencies: AuthServiceDependencies = {}) {
    this.repository = dependencies.repository ?? new PrismaAuthRepository();
    this.tokenManager = dependencies.tokenManager ?? new AuthTokenManager();
  }

  public async login(input: LoginInput): Promise<AuthSession> {
    const username = normalizeUsername(input.username);
    const user = await this.repository.findByUsername(username);

    if (!user) {
      await verifyPasswordAsync(input.password, DUMMY_PASSWORD_HASH);
      throw createUnauthorizedError('Invalid username or password.');
    }

    const passwordMatches = await verifyPasswordAsync(input.password, user.passwordHash);
    if (!passwordMatches || !user.isActive) {
      throw createUnauthorizedError('Invalid username or password.');
    }

    const signed = this.tokenManager.sign({
      sub: user.id,
      username: user.username,
      role: user.role,
    });

    return Object.freeze({
      token: signed.token,
      tokenType: 'Bearer' as const,
      expiresIn: signed.expiresIn,
      expiresAt: signed.expiresAt,
      user: toPublicUser(user),
    });
  }

  public async authenticateToken(token: string): Promise<AuthContext> {
    const payload = this.tokenManager.verify(token);
    const user = await this.repository.findById(payload.sub);

    if (!user || !user.isActive) {
      throw createUnauthorizedError('Invalid or expired authentication token.', {
        'WWW-Authenticate': BEARER_WWW_AUTHENTICATE,
      });
    }

    return Object.freeze({
      user: toPublicUser(user),
      token: payload,
    });
  }

  public logout(tokenPayload: AuthTokenPayload): Readonly<{ loggedOut: true }> {
    this.tokenManager.revoke(tokenPayload);
    return Object.freeze({ loggedOut: true as const });
  }

  public async createUser(input: CreateUserInput): Promise<PublicUser> {
    const username = normalizeUsername(input.username);
    const existing = await this.repository.findByUsername(username);
    if (existing) {
      throw createConflictError('A user with this username already exists.');
    }

    const passwordHash = await hashPasswordAsync(input.password);
    const created = await this.repository.createUser({
      username,
      passwordHash,
      name: input.name.trim(),
      role: input.role ?? 'STAFF',
      whatsappNumber: input.whatsappNumber ?? null,
      isActive: input.isActive ?? true,
    });

    return toPublicUser(created);
  }

  public async listUsers(
    pagination: PaginationQuery,
    filters: ListUsersFilters = {},
  ): Promise<
    Readonly<{
      items: readonly PublicUser[];
      pagination: Readonly<{ page: number; limit: number; total: number }>;
    }>
  > {
    const result = await this.repository.listUsers({
      offset: pagination.offset,
      limit: pagination.limit,
      role: filters.role,
      isActive: filters.isActive,
      search: filters.search,
    });

    return Object.freeze({
      items: Object.freeze(result.items.map(toPublicUser)),
      pagination: Object.freeze({
        page: pagination.page,
        limit: pagination.limit,
        total: result.total,
      }),
    });
  }
}
