import type { Server } from 'node:http';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '@smart-catering/db';
import type { ProblemDetails } from '@smart-catering/types';
import { createApiApp } from '../../app.js';
import { handleApiError, sendSuccess } from '../../lib/index.js';
import {
  AuthService,
  AuthTokenManager,
  InMemoryTokenRevocationStore,
  PrismaAuthRepository,
  createRequireAuth,
  extractBearerToken,
  getAuthContext,
  requireAdmin,
  requireAuthContext,
  requireRole,
  type AuthRepository,
  type CreateUserRecordInput,
  type ListUsersRepoQuery,
  type PublicUser,
  type UserRecord,
} from './index.js';

const mockPrismaUser = {
  findUnique: vi.fn(),
  create: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
};

vi.mock('@smart-catering/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@smart-catering/db')>();
  return {
    ...actual,
    getDb: () => ({ user: mockPrismaUser }),
  };
});

class InMemoryAuthRepository implements AuthRepository {
  private readonly users = new Map<string, UserRecord>();
  private counter = 0;

  public constructor(initialUsers: readonly UserRecord[] = []) {
    for (const user of initialUsers) {
      this.users.set(user.id, user);
    }
  }

  public setUser(user: UserRecord): void {
    this.users.set(user.id, user);
  }

  public async findByUsername(username: string): Promise<UserRecord | null> {
    for (const user of this.users.values()) {
      if (user.username === username) {
        return user;
      }
    }
    return null;
  }

  public async findById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  public async createUser(input: CreateUserRecordInput): Promise<UserRecord> {
    for (const user of this.users.values()) {
      if (user.username === input.username) {
        throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
      }
    }
    this.counter += 1;
    const now = new Date();
    const record: UserRecord = Object.freeze({
      id: `usr_new_${this.counter}`,
      username: input.username,
      passwordHash: input.passwordHash,
      name: input.name,
      role: input.role,
      whatsappNumber: input.whatsappNumber,
      isActive: input.isActive,
      createdAt: now,
      updatedAt: now,
    });
    this.users.set(record.id, record);
    return record;
  }

  public async listUsers(
    query: ListUsersRepoQuery,
  ): Promise<Readonly<{ items: readonly UserRecord[]; total: number }>> {
    let items = Array.from(this.users.values());
    if (query.role !== undefined) {
      items = items.filter((u) => u.role === query.role);
    }
    if (query.isActive !== undefined) {
      items = items.filter((u) => u.isActive === query.isActive);
    }
    if (query.hasWhatsapp !== undefined) {
      items = items.filter((u) => {
        const hasWa = typeof u.whatsappNumber === 'string' && u.whatsappNumber.trim().length > 0;
        return query.hasWhatsapp ? hasWa : !hasWa;
      });
    }
    if (query.search !== undefined && query.search.trim().length > 0) {
      const term = query.search.trim().toLowerCase();
      items = items.filter(
        (u) => u.username.toLowerCase().includes(term) || u.name.toLowerCase().includes(term),
      );
    }
    items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return Object.freeze({
      items: items.slice(query.offset, query.offset + query.limit),
      total: items.length,
    });
  }

  public async findByWhatsappVariants(
    variants: readonly string[],
    excludeUserId?: string,
  ): Promise<UserRecord | null> {
    for (const user of this.users.values()) {
      if (excludeUserId && user.id === excludeUserId) continue;
      if (user.whatsappNumber && variants.includes(user.whatsappNumber)) {
        return user;
      }
    }
    return null;
  }

  public async countActiveAdmins(): Promise<number> {
    let count = 0;
    for (const user of this.users.values()) {
      if (user.role === 'ADMIN' && user.isActive) count++;
    }
    return count;
  }

  public async updateUser(
    id: string,
    input: {
      name?: string | undefined;
      role?: 'ADMIN' | 'STAFF' | undefined;
      whatsappNumber?: string | null | undefined;
      isActive?: boolean | undefined;
    },
  ): Promise<UserRecord | null> {
    const existing = this.users.get(id);
    if (!existing) return null;
    const updated: UserRecord = Object.freeze({
      ...existing,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.role !== undefined ? { role: input.role } : {}),
      ...(input.whatsappNumber !== undefined ? { whatsappNumber: input.whatsappNumber } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      updatedAt: new Date(),
    });
    this.users.set(id, updated);
    return updated;
  }
}

let activeServer: Server | undefined;

afterEach(async () => {
  vi.clearAllMocks();
  if (activeServer) {
    await new Promise<void>((resolveClose) => activeServer!.close(() => resolveClose()));
    activeServer = undefined;
  }
});

const TEST_ADMIN_PASS = 'AdminTestPass#2026';
const TEST_STAFF_PASS = 'StaffTestPass#2026';
const TEST_INACTIVE_PASS = 'InactivePass#2026';
const TEST_TOKEN_SECRET = '0123456789abcdef0123456789abcdef';

function createSeededRepo(): InMemoryAuthRepository {
  const baseTime = new Date('2026-11-25T08:00:00.000Z');
  return new InMemoryAuthRepository([
    {
      id: 'usr_admin_01',
      username: 'admin_catering',
      passwordHash: hashPassword(TEST_ADMIN_PASS),
      name: 'Pengelola Katering',
      role: 'ADMIN',
      whatsappNumber: '+6281234567890',
      isActive: true,
      createdAt: new Date(baseTime.getTime() + 1000),
      updatedAt: new Date(baseTime.getTime() + 1000),
    },
    {
      id: 'usr_staff_01',
      username: 'staf_dapur',
      passwordHash: hashPassword(TEST_STAFF_PASS),
      name: 'Staf Operasional Dapur',
      role: 'STAFF',
      whatsappNumber: '+6281298765432',
      isActive: true,
      createdAt: new Date(baseTime.getTime() + 2000),
      updatedAt: new Date(baseTime.getTime() + 2000),
    },
    {
      id: 'usr_inactive_01',
      username: 'staf_nonaktif',
      passwordHash: hashPassword(TEST_INACTIVE_PASS),
      name: 'Staf Nonaktif',
      role: 'STAFF',
      whatsappNumber: null,
      isActive: false,
      createdAt: new Date(baseTime.getTime() + 3000),
      updatedAt: new Date(baseTime.getTime() + 3000),
    },
  ]);
}

async function startAuthApi(
  repo = createSeededRepo(),
  envOverride: Record<string, string | undefined> = {
    NODE_ENV: 'test',
    DOCS_ENABLED: 'true',
    AUTH_TOKEN_SECRET: TEST_TOKEN_SECRET,
  },
): Promise<{ origin: string; repo: InMemoryAuthRepository }> {
  const app = createApiApp(envOverride, { authRepository: repo });
  return new Promise((resolveListening) => {
    activeServer = app.listen(0, '127.0.0.1', () => {
      const address = activeServer!.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolveListening({ origin: `http://127.0.0.1:${port}`, repo });
    });
  });
}

async function loginAs(
  origin: string,
  username: string,
  password: string,
): Promise<{ token: string; user: PublicUser }> {
  const res = await fetch(`${origin}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  expect(res.status).toBe(200);
  const body = (await res.json()) as {
    data: {
      token: string;
      tokenType: string;
      expiresIn: number;
      expiresAt: string;
      user: PublicUser;
    };
    meta: { requestId: string };
  };
  return { token: body.data.token, user: body.data.user };
}

describe('AuthTokenManager and extractBearerToken unit tests', () => {
  it('signs, verifies, revokes, and expires HS256 JWT tokens', () => {
    let nowMs = Date.parse('2026-11-25T10:00:00.000Z');
    const manager = new AuthTokenManager({
      envOverride: {
        NODE_ENV: 'production',
        AUTH_TOKEN_SECRET: TEST_TOKEN_SECRET,
        AUTH_TOKEN_TTL_SECONDS: '300',
      },
      now: () => nowMs,
    });

    const signed = manager.sign({ sub: 'usr_1', username: 'admin_catering', role: 'ADMIN' });
    expect(signed.expiresIn).toBe(300);

    const verified = manager.verify(signed.token);
    expect(verified.sub).toBe('usr_1');
    expect(verified.role).toBe('ADMIN');

    // Tampered token rejected
    const [h, p, s] = signed.token.split('.');
    const tamperedSig = `${h}.${p}.${s!.slice(0, -2)}aa`;
    expect(() => manager.verify(tamperedSig)).toThrow();
    expect(() => manager.verify('not-a-jwt')).toThrow();
    expect(() => manager.verify('a.b.!!!')).toThrow();

    // Revoked token rejected
    manager.revoke(verified);
    expect(() => manager.verify(signed.token)).toThrow();

    // Expired token rejected
    const signed2 = manager.sign({ sub: 'usr_1', username: 'admin_catering', role: 'ADMIN' });
    nowMs += 301 * 1000;
    expect(() => manager.verify(signed2.token)).toThrow();
  });

  it('prunes expired revocation entries and supports ephemeral dev/test secrets', () => {
    const store = new InMemoryTokenRevocationStore();
    store.revoke('expired-jti', Date.now() - 1000);
    expect(store.isRevoked('expired-jti')).toBe(false);
    store.revoke('active-jti', Date.now() + 60_000);
    expect(store.isRevoked('active-jti')).toBe(true);
    store.revoke('another-jti', Date.now() + 60_000);
    expect(store.isRevoked('another-jti')).toBe(true);

    const devManager = new AuthTokenManager({ envOverride: { NODE_ENV: 'test' } });
    const issued = devManager.sign({ sub: 'u1', username: 'staf_dapur', role: 'STAFF' });
    expect(devManager.verify(issued.token).sub).toBe('u1');
  });

  it('fails closed on invalid production secret, invalid NODE_ENV, or invalid TTL', () => {
    const shortProd = new AuthTokenManager({
      envOverride: { NODE_ENV: 'production', AUTH_TOKEN_SECRET: 'too-short' },
    });
    expect(() => shortProd.sign({ sub: 'u1', username: 'a', role: 'ADMIN' })).toThrow();

    const invalidEnv = new AuthTokenManager({
      envOverride: { NODE_ENV: 'staging', AUTH_TOKEN_SECRET: TEST_TOKEN_SECRET },
    });
    expect(() => invalidEnv.sign({ sub: 'u1', username: 'a', role: 'ADMIN' })).toThrow();

    const crlfSecret = new AuthTokenManager({
      envOverride: { NODE_ENV: 'test', AUTH_TOKEN_SECRET: 'line1\nline2' },
    });
    expect(() => crlfSecret.sign({ sub: 'u1', username: 'a', role: 'ADMIN' })).toThrow();

    const badTtl = new AuthTokenManager({
      envOverride: { NODE_ENV: 'test', AUTH_TOKEN_TTL_SECONDS: '10' },
    });
    expect(() => badTtl.sign({ sub: 'u1', username: 'a', role: 'ADMIN' })).toThrow();

    const nonNumericTtl = new AuthTokenManager({
      envOverride: { NODE_ENV: 'test', AUTH_TOKEN_TTL_SECONDS: 'abc' },
    });
    expect(() => nonNumericTtl.sign({ sub: 'u1', username: 'a', role: 'ADMIN' })).toThrow();
  });

  it('rejects alg:none and malformed payloads even with valid HMAC signature', async () => {
    const { createHmac } = await import('node:crypto');
    const manager = new AuthTokenManager({
      envOverride: { NODE_ENV: 'test', AUTH_TOKEN_SECRET: TEST_TOKEN_SECRET },
    });

    const badHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString(
      'base64url',
    );
    const goodPayload = Buffer.from(
      JSON.stringify({
        sub: 'u1',
        username: 'a',
        role: 'ADMIN',
        jti: 'j1',
        iat: 1,
        exp: 9999999999,
      }),
    ).toString('base64url');
    const sig1 = createHmac('sha256', TEST_TOKEN_SECRET)
      .update(`${badHeader}.${goodPayload}`)
      .digest('base64url');
    expect(() => manager.verify(`${badHeader}.${goodPayload}.${sig1}`)).toThrow();

    const validHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
      'base64url',
    );
    const badRolePayload = Buffer.from(
      JSON.stringify({
        sub: 'u1',
        username: 'a',
        role: 'SUPERADMIN',
        jti: 'j1',
        iat: 1,
        exp: 9999999999,
      }),
    ).toString('base64url');
    const sig2 = createHmac('sha256', TEST_TOKEN_SECRET)
      .update(`${validHeader}.${badRolePayload}`)
      .digest('base64url');
    expect(() => manager.verify(`${validHeader}.${badRolePayload}.${sig2}`)).toThrow();
  });

  it('parses Authorization Bearer headers strictly', () => {
    expect(extractBearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(extractBearerToken('bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(extractBearerToken(null)).toBeNull();
    expect(extractBearerToken('')).toBeNull();
    expect(extractBearerToken('Basic dXNlcjpwYXNz')).toBeNull();
    expect(extractBearerToken('Bearer   ')).toBeNull();
    expect(extractBearerToken('Bearer token with spaces')).toBeNull();
    expect(extractBearerToken('Bearer token\r\ninjected')).toBeNull();
  });
});

describe('PrismaAuthRepository unit tests (mocked Prisma client)', () => {
  it('delegates findByUsername, findById, createUser, and listUsers cleanly', async () => {
    const repo = new PrismaAuthRepository();
    const record: UserRecord = {
      id: 'usr_1',
      username: 'admin_catering',
      passwordHash: 'scrypt:aa:bb',
      name: 'Admin',
      role: 'ADMIN',
      whatsappNumber: null,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    mockPrismaUser.findUnique.mockResolvedValueOnce(record).mockResolvedValueOnce(record);
    expect(await repo.findByUsername('admin_catering')).toEqual(record);
    expect(await repo.findById('usr_1')).toEqual(record);

    mockPrismaUser.create.mockResolvedValueOnce(record);
    expect(
      await repo.createUser({
        username: 'admin_catering',
        passwordHash: 'scrypt:aa:bb',
        name: 'Admin',
        role: 'ADMIN',
        whatsappNumber: null,
        isActive: true,
      }),
    ).toEqual(record);

    mockPrismaUser.create.mockRejectedValueOnce(
      Object.assign(new Error('Unique violation'), { code: 'P2002' }),
    );
    await expect(
      repo.createUser({
        username: 'admin_catering',
        passwordHash: 'scrypt:aa:bb',
        name: 'Admin',
        role: 'ADMIN',
        whatsappNumber: null,
        isActive: true,
      }),
    ).rejects.toMatchObject({ status: 409 });

    mockPrismaUser.create.mockRejectedValueOnce(new Error('DB connection lost'));
    await expect(
      repo.createUser({
        username: 'admin_catering',
        passwordHash: 'scrypt:aa:bb',
        name: 'Admin',
        role: 'ADMIN',
        whatsappNumber: null,
        isActive: true,
      }),
    ).rejects.toThrow('DB connection lost');

    mockPrismaUser.findMany.mockResolvedValueOnce([record]);
    mockPrismaUser.count.mockResolvedValueOnce(1);
    const listResult = await repo.listUsers({
      offset: 0,
      limit: 10,
      role: 'ADMIN',
      isActive: true,
      search: 'admin',
    });
    expect(listResult).toEqual({ items: [record], total: 1 });
  });
});

describe('/api/v1/auth/* HTTP routes and RBAC enforcement', () => {
  it('authenticates valid credentials, rejects wrong/unknown/inactive credentials with 401, and never leaks passwordHash', async () => {
    const { origin } = await startAuthApi();

    const loginRes = await fetch(`${origin}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ADMIN_CATERING', password: TEST_ADMIN_PASS }),
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.headers.get('cache-control')).toBe('no-store');
    const loginText = await loginRes.text();
    expect(loginText).not.toContain('passwordHash');
    expect(loginText).not.toContain(TEST_ADMIN_PASS);

    const loginJson = JSON.parse(loginText) as {
      data: { token: string; tokenType: string; user: PublicUser };
      meta: { requestId: string };
    };
    expect(loginJson.data.tokenType).toBe('Bearer');
    expect(loginJson.data.user.username).toBe('admin_catering');
    expect(loginJson.data.user.role).toBe('ADMIN');
    expect(loginJson.meta.requestId).toBe(loginRes.headers.get('x-request-id'));

    // Wrong password -> 401
    const wrongPassRes = await fetch(`${origin}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin_catering', password: 'WrongPassword#123' }),
    });
    expect(wrongPassRes.status).toBe(401);
    expect(wrongPassRes.headers.get('content-type')).toContain('application/problem+json');
    const wrongPassBody = (await wrongPassRes.json()) as ProblemDetails;
    expect(wrongPassBody.status).toBe(401);

    // Unknown user -> 401
    const unknownRes = await fetch(`${origin}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'tidak_ada', password: TEST_ADMIN_PASS }),
    });
    expect(unknownRes.status).toBe(401);

    // Inactive user -> 401
    const inactiveRes = await fetch(`${origin}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'staf_nonaktif', password: TEST_INACTIVE_PASS }),
    });
    expect(inactiveRes.status).toBe(401);
  });

  it('rejects empty or invalid login/createUser payloads with 422 RFC 9457 naming offending field paths', async () => {
    const { origin } = await startAuthApi();
    const { token: adminToken } = await loginAs(origin, 'admin_catering', TEST_ADMIN_PASS);

    const emptyLoginRes = await fetch(`${origin}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(emptyLoginRes.status).toBe(422);
    expect(emptyLoginRes.headers.get('content-type')).toContain('application/problem+json');
    const emptyLoginProblem = (await emptyLoginRes.json()) as ProblemDetails;
    expect(emptyLoginProblem.errors?.map((e) => e.path).sort()).toEqual(['password', 'username']);

    const badTypeCreateRes = await fetch(`${origin}/api/v1/auth/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        username: 'ab',
        password: '123',
        name: 999,
        role: 'OWNER',
        whatsappNumber: 'not-a-phone',
      }),
    });
    expect(badTypeCreateRes.status).toBe(422);
    const badCreateProblem = (await badTypeCreateRes.json()) as ProblemDetails;
    expect(badCreateProblem.errors?.map((e) => e.path).sort()).toEqual([
      'name',
      'password',
      'role',
      'username',
      'whatsappNumber',
    ]);

    // Multibyte UTF-8 password > 1024 bytes returns 422 (never 500 from scrypt byte-length guard)
    const multibyteRes = await fetch(`${origin}/api/v1/auth/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        username: 'staf_utf8',
        password: '🔒'.repeat(300),
        name: 'Staf UTF8',
      }),
    });
    expect(multibyteRes.status).toBe(422);
    const multibyteProblem = (await multibyteRes.json()) as ProblemDetails;
    expect(multibyteProblem.errors?.map((e) => e.path)).toEqual(['password']);

    // Combined invalid pagination + role filter reported together in one Joi validation pass
    const badListQueryRes = await fetch(`${origin}/api/v1/auth/users?page=0&limit=500&role=BAD`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(badListQueryRes.status).toBe(422);
    const badListQueryProblem = (await badListQueryRes.json()) as ProblemDetails;
    expect(badListQueryProblem.errors?.map((e) => e.path).sort()).toEqual([
      'limit',
      'page',
      'role',
    ]);
  });

  it('supports GET/HEAD /api/v1/auth/me and POST /api/v1/auth/logout with immediate token revocation', async () => {
    const { origin, repo } = await startAuthApi();
    const { token: staffToken } = await loginAs(origin, 'staf_dapur', TEST_STAFF_PASS);

    // Missing token -> 401
    const unauthMe = await fetch(`${origin}/api/v1/auth/me`);
    expect(unauthMe.status).toBe(401);
    expect(unauthMe.headers.get('www-authenticate')).toContain('Bearer');

    // Valid GET /me
    const meRes = await fetch(`${origin}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(meRes.status).toBe(200);
    const meJson = (await meRes.json()) as { data: PublicUser };
    expect(meJson.data.username).toBe('staf_dapur');
    expect(meJson.data.role).toBe('STAFF');

    // Valid HEAD /me
    const headMe = await fetch(`${origin}/api/v1/auth/me`, {
      method: 'HEAD',
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(headMe.status).toBe(200);
    expect(await headMe.text()).toBe('');

    // Logout revokes token
    const logoutRes = await fetch(`${origin}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(logoutRes.status).toBe(200);
    const logoutJson = (await logoutRes.json()) as { data: { loggedOut: boolean } };
    expect(logoutJson.data.loggedOut).toBe(true);

    // Subsequent call with revoked token -> 401
    const afterLogoutMe = await fetch(`${origin}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(afterLogoutMe.status).toBe(401);

    // Deactivated account mid-session -> 401
    const { token: adminToken } = await loginAs(origin, 'admin_catering', TEST_ADMIN_PASS);
    const existingAdmin = (await repo.findById('usr_admin_01'))!;
    repo.setUser({ ...existingAdmin, isActive: false });
    const deactivatedMe = await fetch(`${origin}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(deactivatedMe.status).toBe(401);
  });

  it('enforces RBAC: STAFF receives 403 Forbidden on ADMIN-only endpoints even with forged role headers', async () => {
    const { origin } = await startAuthApi();
    const { token: staffToken } = await loginAs(origin, 'staf_dapur', TEST_STAFF_PASS);

    const listAsStaff = await fetch(`${origin}/api/v1/auth/users`, {
      headers: {
        Authorization: `Bearer ${staffToken}`,
        'X-User-Role': 'ADMIN',
      },
    });
    expect(listAsStaff.status).toBe(403);
    expect(listAsStaff.headers.get('content-type')).toContain('application/problem+json');
    const problem = (await listAsStaff.json()) as ProblemDetails;
    expect(problem.status).toBe(403);
    expect(problem.title).toBe('Forbidden');

    const createAsStaff = await fetch(`${origin}/api/v1/auth/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`,
        'X-User-Role': 'ADMIN',
      },
      body: JSON.stringify({
        username: 'staf_baru',
        password: 'NewStaffPass#2026',
        name: 'Staf Baru',
      }),
    });
    expect(createAsStaff.status).toBe(403);
  });

  it('allows ADMIN to create users (201, 409 duplicate) and list users with pagination and filters', async () => {
    const { origin } = await startAuthApi();
    const { token: adminToken } = await loginAs(origin, 'admin_catering', TEST_ADMIN_PASS);

    // Create new staff user
    const createRes = await fetch(`${origin}/api/v1/auth/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        username: 'staf_logistik',
        password: 'LogistikPass#2026',
        name: 'Staf Logistik',
        whatsappNumber: '+6281300011122',
      }),
    });
    expect(createRes.status).toBe(201);
    const createText = await createRes.text();
    expect(createText).not.toContain('passwordHash');
    expect(createText).not.toContain('LogistikPass#2026');
    const createdJson = JSON.parse(createText) as { data: PublicUser };
    expect(createdJson.data.username).toBe('staf_logistik');
    expect(createdJson.data.role).toBe('STAFF');
    expect(createdJson.data.whatsappNumber).toBe('6281300011122');
    expect(createRes.headers.get('location')).toBe(`/api/v1/auth/users/${createdJson.data.id}`);

    // Newly created user can log in immediately
    const newStaffLogin = await loginAs(origin, 'staf_logistik', 'LogistikPass#2026');
    expect(newStaffLogin.user.username).toBe('staf_logistik');

    // Duplicate username -> 409 Conflict
    const dupRes = await fetch(`${origin}/api/v1/auth/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        username: 'STAF_LOGISTIK',
        password: 'AnotherPass#2026',
        name: 'Duplicate User',
      }),
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.headers.get('content-type')).toContain('application/problem+json');

    // Paginated GET /users
    const listRes = await fetch(
      `${origin}/api/v1/auth/users?page=1&limit=2&role=STAFF&isActive=true`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      },
    );
    expect(listRes.status).toBe(200);
    const listText = await listRes.text();
    expect(listText).not.toContain('passwordHash');
    const listJson = JSON.parse(listText) as {
      data: PublicUser[];
      meta: { pagination: { page: number; limit: number; total: number; totalPages: number } };
    };
    expect(listJson.data).toHaveLength(2);
    expect(listJson.meta.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 2,
      totalPages: 1,
    });

    // HEAD /users
    const headList = await fetch(`${origin}/api/v1/auth/users`, {
      method: 'HEAD',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(headList.status).toBe(200);
    expect(await headList.text()).toBe('');
  });

  it('returns 405 Method Not Allowed with proper Allow headers on unsupported auth methods', async () => {
    const { origin } = await startAuthApi();

    const getLogin = await fetch(`${origin}/api/v1/auth/login`, { method: 'GET' });
    expect(getLogin.status).toBe(405);
    expect(getLogin.headers.get('allow')).toBe('POST');

    const getLogout = await fetch(`${origin}/api/v1/auth/logout`, { method: 'GET' });
    expect(getLogout.status).toBe(405);
    expect(getLogout.headers.get('allow')).toBe('POST');

    const postMe = await fetch(`${origin}/api/v1/auth/me`, { method: 'POST' });
    expect(postMe.status).toBe(405);
    expect(postMe.headers.get('allow')).toBe('GET, HEAD');

    const deleteUsers = await fetch(`${origin}/api/v1/auth/users`, { method: 'DELETE' });
    expect(deleteUsers.status).toBe(405);
    expect(deleteUsers.headers.get('allow')).toBe('GET, HEAD, POST');
  });

  it('handles database failures gracefully with 500 RFC 9457 without crashing or leaking credentials', async () => {
    const capture = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const failingRepo: AuthRepository = {
        findByUsername: async () => {
          throw new Error('ECONNREFUSED postgresql://dbuser:SuperSecretDbPass@postgres:5432/db');
        },
        findById: async () => null,
        createUser: async () => {
          throw new Error('DB unavailable');
        },
        listUsers: async () => {
          throw new Error('DB unavailable');
        },
      };
      const { origin } = await startAuthApi(failingRepo as unknown as InMemoryAuthRepository);

      const res = await fetch(`${origin}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin_catering', password: TEST_ADMIN_PASS }),
      });
      expect(res.status).toBe(500);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      const body = (await res.json()) as ProblemDetails;
      expect(body.detail).toBe('An unexpected error occurred.');
      expect(JSON.stringify(body)).not.toContain('SuperSecretDbPass');
    } finally {
      capture.mockRestore();
    }
  });

  it('protects business module endpoints (e.g., finance/analytics) using reusable requireAuth and requireAdmin middlewares', async () => {
    const repo = createSeededRepo();
    const tokenManager = new AuthTokenManager({
      envOverride: { NODE_ENV: 'test', AUTH_TOKEN_SECRET: TEST_TOKEN_SECRET },
    });
    const authService = new AuthService({ repository: repo, tokenManager });
    const requireAuth = createRequireAuth(authService);

    const app = express();
    app.get('/api/v1/finance/summary', requireAuth, requireAdmin(), (req, res) => {
      const ctx = getAuthContext(req);
      sendSuccess(res, { accessedBy: ctx?.user.username });
    });
    app.get('/api/v1/unauthenticated-guard', requireRole('ADMIN'), (req, res) => {
      sendSuccess(res, { user: requireAuthContext(req).user.username });
    });
    app.use(
      (err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
        handleApiError(err, req, res, next);
      },
    );

    const origin = await new Promise<string>((resolveListening) => {
      activeServer = app.listen(0, '127.0.0.1', () => {
        const address = activeServer!.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        resolveListening(`http://127.0.0.1:${port}`);
      });
    });

    const staffSession = await authService.login({
      username: 'staf_dapur',
      password: TEST_STAFF_PASS,
    });
    const adminSession = await authService.login({
      username: 'admin_catering',
      password: TEST_ADMIN_PASS,
    });

    const staffFinance = await fetch(`${origin}/api/v1/finance/summary`, {
      headers: { Authorization: `Bearer ${staffSession.token}` },
    });
    expect(staffFinance.status).toBe(403);

    const adminFinance = await fetch(`${origin}/api/v1/finance/summary`, {
      headers: { Authorization: `Bearer ${adminSession.token}` },
    });
    expect(adminFinance.status).toBe(200);

    // Calling requireRole without requireAuth fails closed with 401
    const unauthGuard = await fetch(`${origin}/api/v1/unauthenticated-guard`);
    expect(unauthGuard.status).toBe(401);
  });

  it('registers all 5 /api/v1/auth/* endpoints, security schemes, and 409 ConflictProblem in OpenAPI 3.1.0', async () => {
    const { origin } = await startAuthApi();
    const res = await fetch(`${origin}/api/openapi`);
    expect(res.status).toBe(200);

    const doc = (await res.json()) as {
      openapi: string;
      paths: Record<string, Record<string, unknown>>;
      components: {
        securitySchemes: Record<string, unknown>;
        responses: Record<string, unknown>;
      };
    };

    expect(doc.openapi).toBe('3.1.0');
    expect(doc.paths['/api/v1/auth/login']?.['post']).toBeDefined();
    expect(doc.paths['/api/v1/auth/logout']?.['post']).toBeDefined();
    expect(doc.paths['/api/v1/auth/me']?.['get']).toBeDefined();
    expect(doc.paths['/api/v1/auth/users']?.['post']).toBeDefined();
    expect(doc.paths['/api/v1/auth/users']?.['get']).toBeDefined();
    expect(doc.paths['/api/v1/auth/users/{id}']?.['patch']).toBeDefined();
    const listParams = (
      doc.paths['/api/v1/auth/users']?.['get'] as {
        parameters?: Array<{ name: string }>;
      }
    )?.parameters;
    expect(listParams?.some((param) => param.name === 'hasWhatsapp')).toBe(true);
    expect(doc.components.securitySchemes['BearerAuth']).toBeDefined();
    expect(doc.components.securitySchemes['InternalTokenAuth']).toBeDefined();
    expect(doc.components.responses['ConflictProblem']).toBeDefined();
  });

  it('updates users via PATCH /api/v1/auth/users/:id with WA normalization, duplicate 409, self-lockout guard, and hasWhatsapp filter (FS-18)', async () => {
    const { origin } = await startAuthApi();
    const adminLogin = await fetch(`${origin}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin_catering', password: TEST_ADMIN_PASS }),
    });
    const adminToken = ((await adminLogin.json()) as { data: { token: string } }).data.token;

    const staffLogin = await fetch(`${origin}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'staf_dapur', password: TEST_STAFF_PASS }),
    });
    const staffToken = ((await staffLogin.json()) as { data: { token: string } }).data.token;

    // 401 without valid token
    const unauthPatch = await fetch(`${origin}/api/v1/auth/users/usr_staff_01`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Anon' }),
    });
    expect(unauthPatch.status).toBe(401);

    // 403 for STAFF
    const staffPatch = await fetch(`${origin}/api/v1/auth/users/usr_staff_01`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hack' }),
    });
    expect(staffPatch.status).toBe(403);

    // 409 self-lockout & self-demotion
    const selfDeactivate = await fetch(`${origin}/api/v1/auth/users/usr_admin_01`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: false }),
    });
    expect(selfDeactivate.status).toBe(409);

    const selfDemote = await fetch(`${origin}/api/v1/auth/users/usr_admin_01`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'STAFF' }),
    });
    expect(selfDemote.status).toBe(409);

    // 409 guard for last active ADMIN (direct service call simulating another actor demoting the sole active admin)
    const soleAdminRepo = createSeededRepo();
    const soleAdminService = new AuthService({
      repository: soleAdminRepo,
      tokenManager: new AuthTokenManager({
        envOverride: { NODE_ENV: 'test', AUTH_TOKEN_SECRET: TEST_TOKEN_SECRET },
      }),
    });
    await expect(
      soleAdminService.updateUser('usr_other_actor', 'usr_admin_01', { isActive: false }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      soleAdminService.updateUser('usr_other_actor', 'usr_admin_01', { role: 'STAFF' }),
    ).rejects.toMatchObject({ status: 409 });

    // 409 duplicate WA across format variants
    const dupWa = await fetch(`${origin}/api/v1/auth/users/usr_staff_01`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ whatsappNumber: '081234567890' }),
    });
    expect(dupWa.status).toBe(409);

    // 200 normalize WA + unlink WA
    const okWa = await fetch(`${origin}/api/v1/auth/users/usr_staff_01`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ whatsappNumber: '081299998888' }),
    });
    expect(okWa.status).toBe(200);
    const okBody = (await okWa.json()) as { data: { whatsappNumber: string | null } };
    expect(okBody.data.whatsappNumber).toBe('6281299998888');

    const unlinkWa = await fetch(`${origin}/api/v1/auth/users/usr_staff_01`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ whatsappNumber: null }),
    });
    expect(unlinkWa.status).toBe(200);
    const unlinkBody = (await unlinkWa.json()) as { data: { whatsappNumber: string | null } };
    expect(unlinkBody.data.whatsappNumber).toBeNull();

    // GET /api/v1/auth/users?hasWhatsapp=true & hasWhatsapp=false
    const withWaRes = await fetch(`${origin}/api/v1/auth/users?hasWhatsapp=true`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(withWaRes.status).toBe(200);
    const withWaJson = (await withWaRes.json()) as { data: PublicUser[] };
    expect(withWaJson.data.map((u) => u.id)).toEqual(['usr_admin_01']);

    const withoutWaRes = await fetch(`${origin}/api/v1/auth/users?hasWhatsapp=false`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(withoutWaRes.status).toBe(200);
    const withoutWaJson = (await withoutWaRes.json()) as { data: PublicUser[] };
    expect(withoutWaJson.data.map((u) => u.id).sort()).toEqual(['usr_inactive_01', 'usr_staff_01']);

    // 404 & 422 (empty body, unknown field, invalid WA format)
    const notFound = await fetch(`${origin}/api/v1/auth/users/usr_missing`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test' }),
    });
    expect(notFound.status).toBe(404);

    const emptyBody = await fetch(`${origin}/api/v1/auth/users/usr_staff_01`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(emptyBody.status).toBe(422);

    const unknownField = await fetch(`${origin}/api/v1/auth/users/usr_staff_01`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Valid Name', unexpectedField: true }),
    });
    expect(unknownField.status).toBe(422);

    const invalidWa = await fetch(`${origin}/api/v1/auth/users/usr_staff_01`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ whatsappNumber: 'invalid-phone' }),
    });
    expect(invalidWa.status).toBe(422);
  });
});
