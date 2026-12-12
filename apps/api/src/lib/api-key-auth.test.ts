import type { Server } from 'node:http';
import express, { type Express } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProblemDetails } from '@smart-catering/types';
import { createApiApp } from '../app.js';
import {
  AuthService,
  AuthTokenManager,
  type AuthRepository,
  type UserRecord,
} from '../modules/auth/index.js';
import type { AgentToolsRepository } from '../modules/agent-tools/index.js';
import type { RemindersRepository } from '../modules/reminders/index.js';
import {
  BACKEND_API_KEY_HEADER,
  INTERNAL_TOKEN_HEADER,
  evaluateBackendApiKey,
  handleApiError,
  requireBackendApiKey,
  sendSuccess,
} from './index.js';

const TEST_API_KEY = 'bff-server-to-server-api-key-64-chars-example-0123456789abcdef';
const TEST_INTERNAL_SECRET = 'internal-service-shared-secret-32-chars-minimum!!';
const TEST_AUTH_SECRET = 'auth-jwt-signing-secret-minimum-32-characters!!';
const TEST_WAHA_SECRET = 'waha-webhook-dedicated-secret-value';

let activeServer: Server | undefined;

afterEach(async () => {
  if (activeServer) {
    await new Promise<void>((resolveClose) => activeServer!.close(() => resolveClose()));
    activeServer = undefined;
  }
  vi.restoreAllMocks();
});

async function startApp(app: Express): Promise<{ port: number; origin: string }> {
  return new Promise((resolveListening) => {
    activeServer = app.listen(0, '127.0.0.1', () => {
      const address = activeServer!.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolveListening({ port, origin: `http://127.0.0.1:${port}` });
    });
  });
}

class StubAuthRepository implements AuthRepository {
  private readonly users = new Map<string, UserRecord>();

  public constructor(records: readonly UserRecord[]) {
    for (const user of records) {
      this.users.set(user.id, user);
    }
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

  public async createUser(): Promise<UserRecord> {
    throw new Error('Not implemented in stub');
  }

  public async listUsers(): Promise<Readonly<{ items: readonly UserRecord[]; total: number }>> {
    const items = [...this.users.values()];
    return { items, total: items.length };
  }
}

function createStubAgentToolsRepo(): AgentToolsRepository {
  return {
    findOrders: vi.fn(async () => []),
    findScheduleOrders: vi.fn(async () => []),
    findInvoices: vi.fn(async () => []),
  };
}

function createStubRemindersRepo(): RemindersRepository {
  return {
    listNotificationLogs: vi.fn(async () => ({ items: [], total: 0 })),
    findNotificationLogById: vi.fn(async () => null),
    findNotificationLogByIdempotencyKey: vi.fn(async () => null),
    createNotificationLog: vi.fn(async () => null),
    updateNotificationLogDelivery: vi.fn(async () => {
      throw new Error('Not expected in empty due run');
    }),
    markNotificationLogAsRead: vi.fn(async () => {
      throw new Error('Not expected in empty due run');
    }),
    findRetryableFailedLogs: vi.fn(async () => []),
    findActiveStaffUsers: vi.fn(async () => []),
    findUpcomingHMinus1Orders: vi.fn(async () => []),
    findDueUnpaidInvoices: vi.fn(async () => []),
    findOrdersWithRecipesForShoppingList: vi.fn(async () => []),
    getWeeklyFinanceMetrics: vi.fn(async () => ({
      activeOrderCount: 0,
      totalOrderValue: 0,
      paymentCount: 0,
      totalCollected: 0,
      unpaidInvoiceCount: 0,
      totalOutstanding: 0,
    })),
  };
}

describe('X-API-Key middleware (server-to-server BFF -> Express auth)', () => {
  it('validates keys via constant-time comparison and rejects missing/wrong/CRLF values', () => {
    const validRequest = new Request('http://127.0.0.1/api/v1/health', {
      headers: { [BACKEND_API_KEY_HEADER]: TEST_API_KEY },
    });
    expect(() =>
      evaluateBackendApiKey(validRequest, {
        NODE_ENV: 'production',
        BACKEND_API_KEY: TEST_API_KEY,
      }),
    ).not.toThrow();

    expect(() =>
      evaluateBackendApiKey(
        { headers: { 'x-api-key': TEST_API_KEY } },
        { NODE_ENV: 'test', BACKEND_API_KEY: TEST_API_KEY },
      ),
    ).not.toThrow();

    expect(() =>
      evaluateBackendApiKey(
        { headers: { 'x-api-key': 'wrong-key' } },
        { NODE_ENV: 'production', BACKEND_API_KEY: TEST_API_KEY },
      ),
    ).toThrow(/Valid API key is required/);

    expect(() =>
      evaluateBackendApiKey(
        { headers: { 'x-api-key': `${TEST_API_KEY}\r\n` } },
        { NODE_ENV: 'production', BACKEND_API_KEY: TEST_API_KEY },
      ),
    ).toThrow(/Valid API key is required/);

    expect(() =>
      evaluateBackendApiKey(null, { NODE_ENV: 'production', BACKEND_API_KEY: TEST_API_KEY }),
    ).toThrow(/Valid API key is required/);
  });

  it('skips explicitly when BACKEND_API_KEY is empty in development/test and fails closed 500 in production or invalid format', () => {
    expect(() =>
      evaluateBackendApiKey({ headers: {} }, { NODE_ENV: 'development', BACKEND_API_KEY: '' }),
    ).not.toThrow();
    expect(() =>
      evaluateBackendApiKey({ headers: {} }, { NODE_ENV: 'test', BACKEND_API_KEY: '   ' }),
    ).not.toThrow();

    expect(() =>
      evaluateBackendApiKey({ headers: {} }, { NODE_ENV: 'production', BACKEND_API_KEY: '' }),
    ).toThrow(/unexpected error/i);
    expect(() =>
      evaluateBackendApiKey(
        { headers: { 'x-api-key': TEST_API_KEY } },
        { NODE_ENV: 'staging', BACKEND_API_KEY: TEST_API_KEY },
      ),
    ).toThrow(/unexpected error/i);
    expect(() =>
      evaluateBackendApiKey(
        { headers: { 'x-api-key': TEST_API_KEY } },
        { NODE_ENV: 'test', BACKEND_API_KEY: `${TEST_API_KEY}\n` },
      ),
    ).toThrow(/unexpected error/i);
    expect(() =>
      evaluateBackendApiKey(
        { headers: { 'x-api-key': 'bad key' } },
        { NODE_ENV: 'production', BACKEND_API_KEY: 'bad key with space' },
      ),
    ).toThrow(/unexpected error/i);
  });

  it('allows direct GET /health when mounted at app root and rejects unauthorized /api/v1/* with RFC 9457 401', async () => {
    const app = express();
    app.use(requireBackendApiKey({ NODE_ENV: 'production', BACKEND_API_KEY: TEST_API_KEY }));
    app.get('/health', (_req, res) => sendSuccess(res, { status: 'ok' }));
    app.get('/api/v1/protected', (_req, res) => sendSuccess(res, { ok: true }));
    app.use(
      (err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
        handleApiError(err, req, res, next);
      },
    );

    const { origin } = await startApp(app);

    const healthRes = await fetch(`${origin}/health`);
    expect(healthRes.status).toBe(200);

    const missingKeyRes = await fetch(`${origin}/api/v1/protected`);
    expect(missingKeyRes.status).toBe(401);
    expect(missingKeyRes.headers.get('content-type')).toContain('application/problem+json');
    const missingBody = (await missingKeyRes.json()) as ProblemDetails;
    expect(missingBody.status).toBe(401);
    expect(missingBody.title).toBe('Unauthorized');
    expect(missingBody.instance).toBe('/api/v1/protected');
    expect(JSON.stringify(missingBody)).not.toContain(TEST_API_KEY);

    const wrongKeyRes = await fetch(`${origin}/api/v1/protected`, {
      headers: { [BACKEND_API_KEY_HEADER]: 'attacker-supplied-wrong-key' },
    });
    expect(wrongKeyRes.status).toBe(401);
    const wrongBody = (await wrongKeyRes.json()) as ProblemDetails;
    expect(JSON.stringify(wrongBody)).not.toContain(TEST_API_KEY);
    expect(JSON.stringify(wrongBody)).not.toContain('attacker-supplied-wrong-key');

    const validKeyRes = await fetch(`${origin}/api/v1/protected`, {
      headers: { [BACKEND_API_KEY_HEADER]: TEST_API_KEY },
    });
    expect(validKeyRes.status).toBe(200);
  });

  it('fails closed with 500 in production when BACKEND_API_KEY is missing while keeping GET /health available', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = createApiApp({
      NODE_ENV: 'production',
      BACKEND_API_KEY: '',
      AUTH_TOKEN_SECRET: TEST_AUTH_SECRET,
    });
    const { origin } = await startApp(app);

    const healthRes = await fetch(`${origin}/health`);
    expect(healthRes.status).toBe(200);

    const v1Res = await fetch(`${origin}/api/v1/health`, {
      headers: { [BACKEND_API_KEY_HEADER]: TEST_API_KEY },
    });
    expect(v1Res.status).toBe(500);
    expect(v1Res.headers.get('content-type')).toContain('application/problem+json');
    const problem = (await v1Res.json()) as ProblemDetails;
    expect(problem.status).toBe(500);
    expect(problem.detail).toBe('An unexpected error occurred.');
    expect(errorSpy).toHaveBeenCalled();
  });

  it('exempts GET /health, WAHA webhook, and valid X-Internal-Token routes while enforcing X-API-Key and RBAC separation', async () => {
    const now = new Date('2026-12-01T00:00:00.000Z');
    const adminRecord: UserRecord = Object.freeze({
      id: 'usr_admin',
      username: 'admin_catering',
      passwordHash: 'unused-for-token-test',
      name: 'Admin Catering',
      role: 'ADMIN',
      whatsappNumber: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    const staffRecord: UserRecord = Object.freeze({
      id: 'usr_staff',
      username: 'staff_dapur',
      passwordHash: 'unused-for-token-test',
      name: 'Staff Dapur',
      role: 'STAFF',
      whatsappNumber: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const env = {
      NODE_ENV: 'production',
      BACKEND_API_KEY: TEST_API_KEY,
      INTERNAL_SERVICE_SECRET: TEST_INTERNAL_SECRET,
      AUTH_TOKEN_SECRET: TEST_AUTH_SECRET,
      WAHA_WEBHOOK_SECRET: TEST_WAHA_SECRET,
    };

    const tokenManager = new AuthTokenManager({ envOverride: env });
    const authService = new AuthService({
      repository: new StubAuthRepository([adminRecord, staffRecord]),
      tokenManager,
    });
    const adminToken = tokenManager.sign({
      sub: adminRecord.id,
      username: adminRecord.username,
      role: adminRecord.role,
    }).token;
    const staffToken = tokenManager.sign({
      sub: staffRecord.id,
      username: staffRecord.username,
      role: staffRecord.role,
    }).token;

    const app = createApiApp(env, {
      authService,
      agentToolsRepository: createStubAgentToolsRepo(),
      remindersRepository: createStubRemindersRepo(),
    });
    const { origin } = await startApp(app);

    // 1. Root GET /health remains exempt without X-API-Key
    const rootHealth = await fetch(`${origin}/health`);
    expect(rootHealth.status).toBe(200);

    // 2. Direct /api/v1/health and /api/v1/auth/me without X-API-Key rejected with 401
    const v1HealthNoKey = await fetch(`${origin}/api/v1/health`);
    expect(v1HealthNoKey.status).toBe(401);
    expect(v1HealthNoKey.headers.get('content-type')).toContain('application/problem+json');

    const directAdminNoKey = await fetch(`${origin}/api/v1/auth/users`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(directAdminNoKey.status).toBe(401);

    // 3. Valid X-Internal-Token does NOT bypass X-API-Key on non-internal routes
    const internalOnPublicRoute = await fetch(`${origin}/api/v1/health`, {
      headers: { [INTERNAL_TOKEN_HEADER]: TEST_INTERNAL_SECRET },
    });
    expect(internalOnPublicRoute.status).toBe(401);

    // 4. WAHA webhook POST /api/v1/integrations/whatsapp/webhook bypasses BACKEND_API_KEY and uses X-WAHA-Token
    const wahaWebhookRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-WAHA-Token': TEST_WAHA_SECRET,
      },
      body: JSON.stringify({
        event: 'message',
        session: 'default',
        payload: { id: 'msg_1', from: '6281200000001@c.us', body: 'halo', fromMe: true },
      }),
    });
    expect(wahaWebhookRes.status).toBe(200);

    // 5. Internal agent tools route accepts valid X-Internal-Token without X-API-Key, rejects invalid token
    const internalToolsValid = await fetch(`${origin}/api/v1/internal/agent-tools/orders`, {
      headers: {
        [INTERNAL_TOKEN_HEADER]: TEST_INTERNAL_SECRET,
        'X-Actor-Role': 'ADMIN',
      },
    });
    expect(internalToolsValid.status).toBe(200);

    const internalToolsInvalid = await fetch(`${origin}/api/v1/internal/agent-tools/orders`, {
      headers: {
        [INTERNAL_TOKEN_HEADER]: 'wrong-internal-token',
        'X-Actor-Role': 'ADMIN',
      },
    });
    expect(internalToolsInvalid.status).toBe(401);

    // 6. POST /api/v1/reminders/process-due accepts valid X-Internal-Token without X-API-Key (worker cron)
    const workerProcessDue = await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [INTERNAL_TOKEN_HEADER]: TEST_INTERNAL_SECRET,
      },
      body: JSON.stringify({}),
    });
    expect(workerProcessDue.status).toBe(200);

    // 7. POST /api/v1/reminders/process-due via BFF requires X-API-Key + ADMIN RBAC (STAFF gets 403)
    const adminBffProcessDue = await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [BACKEND_API_KEY_HEADER]: TEST_API_KEY,
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({}),
    });
    expect(adminBffProcessDue.status).toBe(200);

    const staffBffProcessDue = await fetch(`${origin}/api/v1/reminders/process-due`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [BACKEND_API_KEY_HEADER]: TEST_API_KEY,
        Authorization: `Bearer ${staffToken}`,
      },
      body: JSON.stringify({}),
    });
    expect(staffBffProcessDue.status).toBe(403);

    // 8. Layer separation: valid X-API-Key still enforces JWT & ADMIN vs STAFF RBAC
    const adminUsers = await fetch(`${origin}/api/v1/auth/users`, {
      headers: {
        [BACKEND_API_KEY_HEADER]: TEST_API_KEY,
        Authorization: `Bearer ${adminToken}`,
      },
    });
    expect(adminUsers.status).toBe(200);

    const staffUsers = await fetch(`${origin}/api/v1/auth/users`, {
      headers: {
        [BACKEND_API_KEY_HEADER]: TEST_API_KEY,
        Authorization: `Bearer ${staffToken}`,
      },
    });
    expect(staffUsers.status).toBe(403);

    const staffMe = await fetch(`${origin}/api/v1/auth/me`, {
      headers: {
        [BACKEND_API_KEY_HEADER]: TEST_API_KEY,
        Authorization: `Bearer ${staffToken}`,
      },
    });
    expect(staffMe.status).toBe(200);
  });
});
