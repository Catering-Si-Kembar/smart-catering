import { hashPasswordAsync, verifyPasswordAsync } from '@smart-catering/db';
import {
  createConflictError,
  createNotFoundError,
  createUnauthorizedError,
} from '../../lib/errors.js';
import type { PaginationQuery } from '../../lib/pagination.js';
import { AuthTokenManager, createInvalidTokenError } from './token.js';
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
  UpdateUserInput,
  UserRecord,
} from './types.js';

export function normalizeWhatsappNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  return digits;
}

export function getWhatsappVariants(canonical: string): readonly string[] {
  const variants = new Set<string>([canonical, `+${canonical}`]);
  if (canonical.startsWith('62')) {
    variants.add(`0${canonical.slice(2)}`);
  }
  return Array.from(variants);
}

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
      throw createInvalidTokenError();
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

    let normalizedWhatsapp: string | null = null;
    if (typeof input.whatsappNumber === 'string' && input.whatsappNumber.trim().length > 0) {
      normalizedWhatsapp = normalizeWhatsappNumber(input.whatsappNumber);
      const duplicate = await this.repository.findByWhatsappVariants(
        getWhatsappVariants(normalizedWhatsapp),
      );
      if (duplicate) {
        throw createConflictError('Nomor WhatsApp sudah terhubung ke akun lain.');
      }
    }

    const passwordHash = await hashPasswordAsync(input.password);
    const created = await this.repository.createUser({
      username,
      passwordHash,
      name: input.name.trim(),
      role: input.role ?? 'STAFF',
      whatsappNumber: normalizedWhatsapp,
      isActive: input.isActive ?? true,
    });

    return toPublicUser(created);
  }

  public async updateUser(
    actorUserId: string,
    targetUserId: string,
    input: UpdateUserInput,
  ): Promise<PublicUser> {
    const existing = await this.repository.findById(targetUserId);
    if (!existing) {
      throw createNotFoundError('Akun pengguna tidak ditemukan.');
    }

    const isSelf = actorUserId === targetUserId;
    if (isSelf && input.isActive === false) {
      throw createConflictError('Anda tidak dapat menonaktifkan akun Anda sendiri.');
    }
    if (isSelf && input.role === 'STAFF' && existing.role === 'ADMIN') {
      throw createConflictError('Anda tidak dapat menurunkan role akun Anda sendiri.');
    }

    const isRemovingAdminPrivilege =
      existing.role === 'ADMIN' &&
      existing.isActive &&
      (input.isActive === false || input.role === 'STAFF');
    if (isRemovingAdminPrivilege) {
      const activeAdminCount = await this.repository.countActiveAdmins();
      if (activeAdminCount <= 1) {
        throw createConflictError(
          'Tidak dapat menonaktifkan atau menurunkan role satu-satunya ADMIN aktif terakhir.',
        );
      }
    }

    let nextWhatsapp: string | null | undefined = undefined;
    if (input.whatsappNumber === null) {
      nextWhatsapp = null;
    } else if (typeof input.whatsappNumber === 'string') {
      nextWhatsapp = normalizeWhatsappNumber(input.whatsappNumber);
      const duplicate = await this.repository.findByWhatsappVariants(
        getWhatsappVariants(nextWhatsapp),
        targetUserId,
      );
      if (duplicate) {
        throw createConflictError('Nomor WhatsApp sudah terhubung ke akun lain.');
      }
    }

    const updated = await this.repository.updateUser(targetUserId, {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.role !== undefined ? { role: input.role } : {}),
      ...(nextWhatsapp !== undefined ? { whatsappNumber: nextWhatsapp } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    });

    if (!updated) {
      throw createNotFoundError('Akun pengguna tidak ditemukan.');
    }

    return toPublicUser(updated);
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
      hasWhatsapp: filters.hasWhatsapp,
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
