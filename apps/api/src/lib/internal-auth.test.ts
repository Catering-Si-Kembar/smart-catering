import type { Server } from 'node:http';
import express, { type Express } from 'express';
import Joi from 'joi';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  INTERNAL_TOKEN_HEADER,
  createConflictError,
  evaluateInternalToken,
  getValidatedBody,
  getValidatedParams,
  getValidatedQuery,
  handleApiError,
  isProblemStatus,
  requireInternalToken,
  sendSuccess,
  validateBody,
  validateParams,
  validateQueryMiddleware,
} from './index.js';

let activeServer: Server | undefined;

afterEach(async () => {
  if (activeServer) {
    await new Promise<void>((resolveClose) => activeServer!.close(() => resolveClose()));
    activeServer = undefined;
  }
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

describe('X-Internal-Token middleware (service-to-service auth)', () => {
  const secret = 'internal-shared-secret-value-for-testing';

  it('allows requests with matching X-Internal-Token and rejects missing/wrong tokens with 401', async () => {
    const app = express();
    app.get(
      '/internal/ping',
      requireInternalToken({ INTERNAL_SERVICE_SECRET: secret }),
      (_req, res) => {
        sendSuccess(res, { internal: true });
      },
    );
    app.use(
      (err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
        handleApiError(err, req, res, next);
      },
    );

    const { origin } = await startApp(app);

    const validRes = await fetch(`${origin}/internal/ping`, {
      headers: { [INTERNAL_TOKEN_HEADER]: secret },
    });
    expect(validRes.status).toBe(200);
    const validBody = (await validRes.json()) as { data: { internal: boolean } };
    expect(validBody.data).toEqual({ internal: true });

    const missingRes = await fetch(`${origin}/internal/ping`);
    expect(missingRes.status).toBe(401);
    expect(missingRes.headers.get('content-type')).toContain('application/problem+json');

    const wrongRes = await fetch(`${origin}/internal/ping`, {
      headers: { [INTERNAL_TOKEN_HEADER]: 'wrong-token-value' },
    });
    expect(wrongRes.status).toBe(401);
    const wrongBody = (await wrongRes.json()) as { detail: string };
    expect(JSON.stringify(wrongBody)).not.toContain(secret);
    expect(JSON.stringify(wrongBody)).not.toContain('wrong-token-value');
  });

  it('fails closed with 500 when INTERNAL_SERVICE_SECRET is unconfigured or invalid', async () => {
    const capture = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const app = express();
      app.get(
        '/internal/unconfigured',
        requireInternalToken({ INTERNAL_SERVICE_SECRET: '' }),
        (_req, res) => {
          sendSuccess(res, { internal: true });
        },
      );
      app.use(
        (err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
          handleApiError(err, req, res, next);
        },
      );

      const { origin } = await startApp(app);
      const res = await fetch(`${origin}/internal/unconfigured`, {
        headers: { [INTERNAL_TOKEN_HEADER]: secret },
      });
      expect(res.status).toBe(500);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
    } finally {
      capture.mockRestore();
    }
  });

  it('evaluates Request and plain header objects directly and rejects CRLF values', () => {
    const webReq = new Request('http://127.0.0.1/internal', {
      headers: { [INTERNAL_TOKEN_HEADER]: secret },
    });
    expect(() => evaluateInternalToken(webReq, { INTERNAL_SERVICE_SECRET: secret })).not.toThrow();

    expect(() =>
      evaluateInternalToken(
        { headers: { 'x-internal-token': secret } },
        { INTERNAL_SERVICE_SECRET: secret },
      ),
    ).not.toThrow();

    expect(() =>
      evaluateInternalToken(
        { headers: { 'x-internal-token': `${secret}\r\n` } },
        { INTERNAL_SERVICE_SECRET: secret },
      ),
    ).toThrow();

    expect(() => evaluateInternalToken(null, { INTERNAL_SERVICE_SECRET: secret })).toThrow();

    expect(() =>
      evaluateInternalToken(webReq, { INTERNAL_SERVICE_SECRET: `${secret}\n` }),
    ).toThrow();
  });
});

describe('Joi Express validation middlewares (body, query, params) and 409/Prisma error mapping', () => {
  it('validates body, query, and params and returns 422 naming offending fields on invalid input', async () => {
    const bodySchema = Joi.object({
      title: Joi.string().min(1).required(),
      quantity: Joi.number().integer().min(1).required(),
    }).strict();
    const querySchema = Joi.object({
      status: Joi.string().valid('open', 'closed').optional(),
    }).strict();
    const paramsSchema = Joi.object({
      id: Joi.string()
        .pattern(/^[a-z0-9_-]+$/)
        .required(),
    }).strict();

    const app = express();
    app.use(express.json());
    app.post(
      '/items/:id',
      validateParams(paramsSchema),
      validateQueryMiddleware(querySchema),
      validateBody(bodySchema),
      (req, res) => {
        sendSuccess(res, {
          params: getValidatedParams<{ id: string }>(req),
          query: getValidatedQuery<{ status?: string }>(req),
          body: getValidatedBody<{ title: string; quantity: number }>(req),
        });
      },
    );
    app.use(
      (err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
        handleApiError(err, req, res, next);
      },
    );

    const { origin } = await startApp(app);

    const okRes = await fetch(`${origin}/items/item_01?status=open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Nasi Box', quantity: 50 }),
    });
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      data: {
        params: { id: string };
        query: { status: string };
        body: { title: string; quantity: number };
      };
    };
    expect(okJson.data).toEqual({
      params: { id: 'item_01' },
      query: { status: 'open' },
      body: { title: 'Nasi Box', quantity: 50 },
    });

    const badBodyRes = await fetch(`${origin}/items/item_01`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(badBodyRes.status).toBe(422);
    const badBody = (await badBodyRes.json()) as { errors: Array<{ path: string }> };
    expect(badBody.errors.map((e) => e.path).sort()).toEqual(['quantity', 'title']);

    const noBodyRes = await fetch(`${origin}/items/item_01`, { method: 'POST' });
    expect(noBodyRes.status).toBe(422);

    const badParamsRes = await fetch(`${origin}/items/INVALID!`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Nasi Box', quantity: 1 }),
    });
    expect(badParamsRes.status).toBe(422);
    const badParams = (await badParamsRes.json()) as { errors: Array<{ path: string }> };
    expect(badParams.errors.map((e) => e.path)).toEqual(['id']);

    const badQueryRes = await fetch(`${origin}/items/item_01?status=invalid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Nasi Box', quantity: 1 }),
    });
    expect(badQueryRes.status).toBe(422);
    const badQuery = (await badQueryRes.json()) as { errors: Array<{ path: string }> };
    expect(badQuery.errors.map((e) => e.path)).toEqual(['status']);
  });

  it('throws descriptive errors when validated accessors are called without middleware', () => {
    const emptyReq = {} as express.Request;
    expect(() => getValidatedBody(emptyReq)).toThrow();
    expect(() => getValidatedQuery(emptyReq)).toThrow();
    expect(() => getValidatedParams(emptyReq)).toThrow();
  });

  it('maps 409 Conflict and Prisma P2002/P2025/connectivity errors cleanly in handleApiError', async () => {
    expect(isProblemStatus(409)).toBe(true);
    expect(createConflictError().status).toBe(409);

    const capture = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const app = express();
      app.get('/conflict', () => {
        const err = Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        throw err;
      });
      app.get('/missing', () => {
        const err = Object.assign(new Error('Record not found'), { code: 'P2025' });
        throw err;
      });
      app.get('/db-down', () => {
        const err = Object.assign(
          new Error('Can not reach database postgresql://secret:pass@db:5432'),
          {
            code: 'P1001',
          },
        );
        throw err;
      });
      app.use(
        (err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
          handleApiError(err, req, res, next);
        },
      );

      const { origin } = await startApp(app);

      const conflictRes = await fetch(`${origin}/conflict`);
      expect(conflictRes.status).toBe(409);
      expect(conflictRes.headers.get('content-type')).toContain('application/problem+json');

      const missingRes = await fetch(`${origin}/missing`);
      expect(missingRes.status).toBe(404);

      const downRes = await fetch(`${origin}/db-down`);
      expect(downRes.status).toBe(500);
      const downBody = (await downRes.json()) as { detail: string };
      expect(downBody.detail).toBe('An unexpected error occurred.');
      expect(JSON.stringify(downBody)).not.toContain('postgresql://secret');
    } finally {
      capture.mockRestore();
    }
  });
});
