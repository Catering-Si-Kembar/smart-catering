import { getDb, type Prisma } from '@smart-catering/db';
import { createConflictError } from '../../lib/errors.js';
import type {
  AuthRepository,
  CreateUserRecordInput,
  ListUsersRepoQuery,
  UserRecord,
} from './types.js';

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'P2002'
  );
}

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
      if (isUniqueConstraintError(error)) {
        throw createConflictError('A user with this username already exists.');
      }
      throw error;
    }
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
