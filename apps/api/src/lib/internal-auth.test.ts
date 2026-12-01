import type { Server } from 'node:http';
import express, { type Express } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  INTERNAL_TOKEN_HEADER,
  evaluateInternalToken,
  handleApiError,
  requireInternalToken,
  sendSuccess,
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
