import { getDb, type Prisma } from '@smart-catering/db';
import { createConflictError, getPrismaErrorCode } from '../../lib/errors.js';
import type {
  AuthRepository,
  CreateUserRecordInput,
  ListUsersRepoQuery,
  UpdateUserRecordInput,
  UserRecord,
} from './types.js';

export class PrismaAuthRepository implements AuthRepository {
  public async findByUsername(username: string): Promise<UserRecord | null> {
    const db = getDb();
    return db.user.findUnique({
      where: { username },
    });
  }

  public async findById(id: string): Promise<UserRecord | null> {
    const db = getDb();
    return db.user.findUnique({
      where: { id },
    });
  }

  public async findByWhatsappVariants(
    variants: readonly string[],
    excludeUserId?: string,
  ): Promise<UserRecord | null> {
    if (variants.length === 0) return null;
    const db = getDb();
    return db.user.findFirst({
      where: {
        whatsappNumber: { in: [...variants] },
        ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
      },
    });
  }

  public async countActiveAdmins(): Promise<number> {
    const db = getDb();
    return db.user.count({
      where: { role: 'ADMIN', isActive: true },
    });
  }

  public async createUser(input: CreateUserRecordInput): Promise<UserRecord> {
    const db = getDb();
    try {
      return await db.user.create({
        data: {
          username: input.username,
          passwordHash: input.passwordHash,
          name: input.name,
          role: input.role,
          whatsappNumber: input.whatsappNumber,
          isActive: input.isActive,
        },
      });
    } catch (error) {
      if (getPrismaErrorCode(error) === 'P2002') {
        throw createConflictError('A user with this username already exists.');
      }
      throw error;
    }
  }

  public async updateUser(id: string, input: UpdateUserRecordInput): Promise<UserRecord | null> {
    const db = getDb();
    const existing = await db.user.findUnique({ where: { id } });
    if (!existing) return null;

    return db.user.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.whatsappNumber !== undefined ? { whatsappNumber: input.whatsappNumber } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
  }

  public async listUsers(
    query: ListUsersRepoQuery,
  ): Promise<Readonly<{ items: readonly UserRecord[]; total: number }>> {
    const db = getDb();
    const where: Prisma.UserWhereInput = {};

    if (query.role !== undefined) {
      where.role = query.role;
    }
    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }
    if (query.hasWhatsapp === true) {
      where.whatsappNumber = { not: null };
    } else if (query.hasWhatsapp === false) {
      where.whatsappNumber = null;
    }
    if (query.search !== undefined && query.search.trim().length > 0) {
      const term = query.search.trim();
      where.OR = [
        { username: { contains: term, mode: 'insensitive' } },
        { name: { contains: term, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      db.user.findMany({
        where,
        skip: query.offset,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      db.user.count({ where }),
    ]);

    return Object.freeze({ items, total });
  }
}
