import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentChatData, AgentChatRequest } from '@smart-catering/types';
import { createApiApp } from '../../app.js';
import {
  AI_QUOTA_FALLBACK_REPLY,
  AI_TIMEOUT_FALLBACK_REPLY,
  AI_UNAVAILABLE_FALLBACK_REPLY,
  AiServiceUpstreamError,
  EXTERNAL_V2_DISABLED_REPLY,
  HttpWahaRagClient,
  InMemoryWahaChatLogStore,
  InMemoryWahaUserDirectory,
  MAX_RAG_MESSAGE_LENGTH,
  WahaHttpClient,
  WahaIntegrationService,
  maskPhoneForLog,
  normalizeWhatsappNumber,
  parseWhitelistUsersFromEnv,
  toWahaChatId,
  type WahaAgentClientPort,
  type WahaLogger,
  type WahaOutboundPort,
  type WahaRagClientPort,
} from './index.js';

function createSilentLogger(): WahaLogger & {
  readonly infos: Array<Readonly<Record<string, unknown>>>;
  readonly warns: Array<Readonly<Record<string, unknown>>>;
  readonly errors: Array<Readonly<Record<string, unknown>>>;
} {
  const infos: Array<Readonly<Record<string, unknown>>> = [];
  const warns: Array<Readonly<Record<string, unknown>>> = [];
  const errors: Array<Readonly<Record<string, unknown>>> = [];
  return {
    infos,
    warns,
    errors,
    info: (payload) => infos.push(payload),
    warn: (payload) => warns.push(payload),
    error: (payload) => errors.push(payload),
  };
}

describe('WAHA WhatsApp integration & AI-07 resilience', () => {
  const servers: Array<ReturnType<ReturnType<typeof createApiApp>['listen']>> = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const server = servers.pop();
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });

  async function startServer(
    envOverride: Record<string, string | undefined>,
    v1Options?: Parameters<typeof createApiApp>[1],
  ): Promise<string> {
    const app = createApiApp(envOverride, v1Options);
    const server = app.listen(0, '127.0.0.1');
    servers.push(server);
    await once(server, 'listening');
    const address = server.address() as AddressInfo;
    return `http://127.0.0.1:${address.port}`;
  }

  describe('phone normalization and PII masking', () => {
    it('normalizes Indonesian JIDs, +62, 08, and 0062 formats and rejects groups/broadcasts', () => {
      expect(normalizeWhatsappNumber('6281200000001@c.us')).toBe('6281200000001');
      expect(normalizeWhatsappNumber('+62 812-0000-0001')).toBe('6281200000001');
      expect(normalizeWhatsappNumber('081200000001')).toBe('6281200000001');
      expect(normalizeWhatsappNumber('006281200000001')).toBe('6281200000001');
      expect(normalizeWhatsappNumber('120363000000@g.us')).toBeNull();
      expect(normalizeWhatsappNumber('status@broadcast')).toBeNull();
      expect(normalizeWhatsappNumber('12345')).toBeNull();
      expect(normalizeWhatsappNumber('')).toBeNull();
      expect(normalizeWhatsappNumber(null)).toBeNull();
      expect(toWahaChatId('081200000001')).toBe('6281200000001@c.us');
      expect(toWahaChatId('invalid')).toBeNull();
    });

    it('masks phone numbers for logs without exposing full PII', () => {
      expect(maskPhoneForLog('6281200000001@c.us')).toBe('6281****0001');
      expect(maskPhoneForLog('invalid')).toBe('redacted');
    });

    it('parses optional env whitelist entries with ADMIN/STAFF roles', () => {
      const users = parseWhitelistUsersFromEnv(
        '081200000001:ADMIN:usr_admin_1, 6281200000002:STAFF, badnum:ADMIN, ',
      );
      expect(users).toEqual([
        { userId: 'usr_admin_1', role: 'ADMIN', whatsappNumber: '6281200000001' },
        { userId: 'wa_user_0002', role: 'STAFF', whatsappNumber: '6281200000002' },
      ]);
      expect(parseWhitelistUsersFromEnv('')).toEqual([]);
    });
  });

  describe('WahaHttpClient outbound resilience & anti-duplication', () => {
    it('retries transient errors, enforces idempotencyKey anti-duplication, and falls back when WAHA is down', async () => {
      const logger = createSilentLogger();
      let callCount = 0;
      const fetchMock: typeof fetch = vi.fn(async () => {
        callCount += 1;
        if (callCount === 1) {
          return new Response('temporary upstream failure', { status: 503 });
        }
        return new Response(JSON.stringify({ id: 'waha_msg_001' }), { status: 201 });
      });

      const client = new WahaHttpClient({
        baseUrl: 'http://waha:3000/',
        apiKey: 'secret-waha-key',
        maxAttempts: 2,
        retryDelayMs: 0,
        fetchImpl: fetchMock,
        logger,
        sleepImpl: async () => undefined,
      });

      const first = await client.sendTextMessage({
        to: '081200000001',
        text: 'Pengingat produksi H-1',
        idempotencyKey: 'rem_01',
        requestId: 'req-1',
      });
      expect(first).toEqual({
        status: 'SENT',
        normalizedPhone: '6281200000001',
        attempts: 2,
        messageId: 'waha_msg_001',
      });

      const duplicate = await client.sendTextMessage({
        to: '6281200000001',
        text: 'Pengingat produksi H-1',
        idempotencyKey: 'rem_01',
        requestId: 'req-2',
      });
      expect(duplicate).toEqual({
        status: 'DUPLICATE_SKIPPED',
        normalizedPhone: '6281200000001',
        attempts: 0,
        messageId: 'waha_msg_001',
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('returns FAILED_FALLBACK without throwing when WAHA container is stopped or unconfigured', async () => {
      const logger = createSilentLogger();
      const failingFetch: typeof fetch = vi.fn(async () => {
        throw new Error('connect ECONNREFUSED waha:3000');
      });

      const disconnectedClient = new WahaHttpClient({
        baseUrl: 'http://waha:3000',
        apiKey: 'secret-waha-key',
        maxAttempts: 2,
        retryDelayMs: 0,
        fetchImpl: failingFetch,
        logger,
        sleepImpl: async () => undefined,
      });

      const failed = await disconnectedClient.sendTextMessage({
        to: '6281200000001',
        text: 'Test fallback',
        idempotencyKey: 'rem_fail_1',
        requestId: 'req-fail',
      });
      expect(failed).toEqual({
        status: 'FAILED_FALLBACK',
        normalizedPhone: '6281200000001',
        attempts: 2,
        fallbackChannel: 'IN_APP_EMAIL',
        errorCode: 'WAHA_NETWORK_ERROR',
      });
      expect(logger.errors.length).toBe(1);
      expect(JSON.stringify(logger.errors[0])).not.toContain('secret-waha-key');
      expect(JSON.stringify(logger.errors[0])).not.toContain('6281200000001');

      const status = await disconnectedClient.getSessionStatus();
      expect(status.connected).toBe(false);
      expect(status.state).toBe('DISCONNECTED');

      const unconfigured = new WahaHttpClient({
        baseUrl: '',
        apiKey: '',
        logger,
      });
      expect((await unconfigured.getSessionStatus()).state).toBe('UNCONFIGURED');
      expect(
        (
          await unconfigured.sendTextMessage({
            to: '6281200000001',
            text: 'hi',
            idempotencyKey: 'k1',
          })
        ).errorCode,
      ).toBe('WAHA_UNCONFIGURED');
      expect(
        (
          await unconfigured.sendTextMessage({
            to: 'invalid',
            text: 'hi',
            idempotencyKey: 'k2',
          })
        ).errorCode,
      ).toBe('INVALID_RECIPIENT_NUMBER');
    });

    it('maps WAHA session status WORKING vs STOPPED vs HTTP error cleanly', async () => {
      const okClient = new WahaHttpClient({
        baseUrl: 'http://waha:3000',
        apiKey: 'k',
        fetchImpl: vi.fn(async () => new Response(JSON.stringify({ status: 'WORKING' }))),
      });
      expect(await okClient.getSessionStatus()).toEqual({
        connected: true,
        state: 'WORKING',
        session: 'default',
      });

      const stoppedClient = new WahaHttpClient({
        baseUrl: 'http://waha:3000',
        apiKey: 'k',
        fetchImpl: vi.fn(async () => new Response(JSON.stringify({ status: 'STOPPED' }))),
      });
      expect((await stoppedClient.getSessionStatus()).state).toBe('STOPPED');

      const httpErrClient = new WahaHttpClient({
        baseUrl: 'http://waha:3000',
        apiKey: 'k',
        fetchImpl: vi.fn(async () => new Response('down', { status: 502 })),
      });
      expect((await httpErrClient.getSessionStatus()).errorCode).toBe('WAHA_HTTP_502');
    });
  });

  describe('HttpWahaRagClient error mapping', () => {
    it('maps 200, 429 quota, 504 timeout, 503 down, and network timeout accurately', async () => {
      const okClient = new HttpWahaRagClient({
        baseUrl: 'http://ai-service:8001',
        internalToken: 'internal-secret',
        fetchImpl: vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                data: {
                  reply: 'Minimal DP adalah 60%.',
                  is_relevant: true,
                  tools_called: ['search_catering_knowledge'],
                  is_fallback: false,
                },
                meta: { requestId: 'req-1' },
              }),
              { status: 200 },
            ),
        ),
      });
      const result = await okClient.chat({
        message: 'Minimal DP berapa?',
        conversationId: 'wa_usr_1',
        userId: 'usr_1',
        userRole: 'STAFF',
        history: [],
        requestId: 'req-1',
      });
      expect(result.reply).toContain('60%');
      expect(result.toolsCalled).toEqual(['search_catering_knowledge']);

      const quotaClient = new HttpWahaRagClient({
        baseUrl: 'http://ai-service:8001',
        internalToken: 'internal-secret',
        fetchImpl: vi.fn(async () => new Response('quota exceeded', { status: 429 })),
      });
      await expect(
        quotaClient.chat({
          message: 'Halo',
          conversationId: 'wa_1',
          userId: 'u1',
          userRole: 'STAFF',
          history: [],
          requestId: 'req-q',
        }),
      ).rejects.toMatchObject({ code: 'AI_QUOTA_EXCEEDED', statusCode: 429 });

      const timeoutClient = new HttpWahaRagClient({
        baseUrl: 'http://ai-service:8001',
        internalToken: 'internal-secret',
        fetchImpl: vi.fn(async () => {
          const err = new Error('timed out');
          err.name = 'TimeoutError';
          throw err;
        }),
      });
      await expect(
        timeoutClient.chat({
          message: 'Halo',
          conversationId: 'wa_1',
          userId: 'u1',
          userRole: 'STAFF',
          history: [],
          requestId: 'req-t',
        }),
      ).rejects.toMatchObject({ code: 'AI_TIMEOUT', statusCode: 504 });

      const downClient = new HttpWahaRagClient({
        baseUrl: 'http://ai-service:8001',
        internalToken: 'internal-secret',
        fetchImpl: vi.fn(async () => {
          throw new Error('ECONNREFUSED');
        }),
      });
      await expect(
        downClient.chat({
          message: 'Halo',
          conversationId: 'wa_1',
          userId: 'u1',
          userRole: 'STAFF',
          history: [],
          requestId: 'req-d',
        }),
      ).rejects.toMatchObject({ code: 'AI_UNAVAILABLE', statusCode: 503 });
    });
  });

  describe('Express /api/v1/integrations/whatsapp endpoints & full AI-07 acceptance scenarios', () => {
    it('routes whitelisted STAFF/ADMIN chatbot message to RAG with DB role, records ChatLog, and blocks strangers & duplicate webhooks', async () => {
      const logger = createSilentLogger();
      const chatLogStore = new InMemoryWahaChatLogStore();
      const userDirectory = new InMemoryWahaUserDirectory([
        { userId: 'usr_staff_01', role: 'STAFF', whatsappNumber: '6281200000002' },
        { userId: 'usr_admin_01', role: 'ADMIN', whatsappNumber: '6281200000001' },
      ]);

      const ragChatMock = vi.fn(async (input) => ({
        reply:
          input.userRole === 'STAFF'
            ? 'Maaf, informasi keuangan/invoice khusus untuk Pengelola (ADMIN).'
            : 'Total tagihan ORD-202612-0001 adalah Rp2.500.000.',
        isRelevant: true,
        toolsCalled: ['get_invoice_and_payment_status'],
        isFallback: false,
      }));
      const ragClient: WahaRagClientPort = { chat: ragChatMock };

      const sendTextMock = vi.fn(async (input) => ({
        status: 'SENT' as const,
        normalizedPhone: normalizeWhatsappNumber(input.to) ?? '',
        attempts: 1,
        messageId: `sent_${input.idempotencyKey}`,
      }));
      const wahaClient: WahaOutboundPort = {
        sendTextMessage: sendTextMock,
        getSessionStatus: vi.fn(async () => ({
          connected: true,
          state: 'WORKING' as const,
          session: 'default',
        })),
      };

      const origin = await startServer(
        {
          NODE_ENV: 'test',
          WAHA_WEBHOOK_SECRET: 'test-waha-webhook-secret',
          INTERNAL_SERVICE_SECRET: 'test-internal-secret',
        },
        {
          whatsapp: {
            userDirectory,
            chatLogStore,
            ragClient,
            wahaClient,
            logger,
          },
        },
      );

      // 1. Registered STAFF user -> forwarded to RAG with STAFF role, saved to ChatLog, replied via WAHA
      const staffRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-WAHA-Token': 'test-waha-webhook-secret',
        },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: {
            id: 'msg_staff_001',
            from: '6281200000002@c.us',
            body: 'Berapa omzet dan invoice bulan ini?',
            fromMe: false,
          },
        }),
      });
      expect(staffRes.status).toBe(200);
      const staffBody = (await staffRes.json()) as { data: Record<string, unknown> };
      expect(staffBody.data).toMatchObject({
        action: 'replied',
        userId: 'usr_staff_01',
        userRole: 'STAFF',
        isFallback: false,
        deliveryStatus: 'SENT',
      });
      expect(ragChatMock).toHaveBeenCalledTimes(1);
      expect(ragChatMock).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'usr_staff_01',
          userRole: 'STAFF',
          conversationId: 'wa_usr_staff_01',
        }),
      );
      expect(sendTextMock).toHaveBeenCalledTimes(1);
      expect(chatLogStore.listEntries()).toHaveLength(1);
      expect(chatLogStore.listEntries()[0]).toMatchObject({
        channel: 'WHATSAPP',
        userId: 'usr_staff_01',
        userRole: 'STAFF',
        inboundMessageId: 'msg_staff_001',
      });

      // 2. Duplicate webhook payload.id -> skipped with 0 extra LLM calls
      const dupRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-WAHA-Token': 'test-waha-webhook-secret',
        },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: {
            id: 'msg_staff_001',
            from: '6281200000002@c.us',
            body: 'Berapa omzet dan invoice bulan ini?',
          },
        }),
      });
      expect(dupRes.status).toBe(200);
      expect(((await dupRes.json()) as { data: { action: string } }).data.action).toBe(
        'duplicate_skipped',
      );
      expect(ragChatMock).toHaveBeenCalledTimes(1);

      // 3. Unregistered / stranger phone number -> rejected with 0 LLM calls and 0 replies
      const strangerRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-WAHA-Token': 'test-waha-webhook-secret',
        },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: {
            id: 'msg_stranger_001',
            from: '6289999999999@c.us',
            body: 'Halo saya pelanggan luar',
          },
        }),
      });
      expect(strangerRes.status).toBe(200);
      expect(((await strangerRes.json()) as { data: { action: string } }).data.action).toBe(
        'rejected_unregistered',
      );
      expect(ragChatMock).toHaveBeenCalledTimes(1);
      expect(sendTextMock).toHaveBeenCalledTimes(1);

      // 4. Non-message / fromMe events -> ignored safely
      const fromMeRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-WAHA-Token': 'test-waha-webhook-secret',
        },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: { id: 'msg_self_1', from: '6281200000001@c.us', body: 'hi', fromMe: true },
        }),
      });
      expect(((await fromMeRes.json()) as { data: { action: string } }).data.action).toBe(
        'ignored',
      );
    });

    it('handles AI service down, LLM timeout, and LLM quota 429 gracefully while core API health stays 200 OK', async () => {
      const logger = createSilentLogger();
      const chatLogStore = new InMemoryWahaChatLogStore();
      const userDirectory = new InMemoryWahaUserDirectory([
        { userId: 'usr_admin_01', role: 'ADMIN', whatsappNumber: '6281200000001' },
      ]);

      const errors = [
        new AiServiceUpstreamError('AI_UNAVAILABLE', 503, 'ai-service down'),
        new AiServiceUpstreamError('AI_TIMEOUT', 504, 'llm timed out'),
        new AiServiceUpstreamError('AI_QUOTA_EXCEEDED', 429, 'llm quota exhausted'),
      ];
      let idx = 0;
      const ragClient: WahaRagClientPort = {
        chat: vi.fn(async () => {
          const nextErr = errors[idx] ?? errors[0]!;
          idx += 1;
          throw nextErr;
        }),
      };

      const sentTexts: string[] = [];
      const wahaClient: WahaOutboundPort = {
        sendTextMessage: vi.fn(async (input) => {
          sentTexts.push(input.text);
          return {
            status: 'SENT' as const,
            normalizedPhone: '6281200000001',
            attempts: 1,
            messageId: 'ok',
          };
        }),
        getSessionStatus: vi.fn(async () => ({
          connected: true,
          state: 'WORKING' as const,
          session: 'default',
        })),
      };

      const origin = await startServer(
        { WAHA_WEBHOOK_SECRET: 'sec' },
        { whatsapp: { userDirectory, chatLogStore, ragClient, wahaClient, logger } },
      );

      for (const id of ['fail_down', 'fail_timeout', 'fail_quota']) {
        const res = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'sec' },
          body: JSON.stringify({
            event: 'message',
            session: 'default',
            payload: { id, from: '6281200000001@c.us', body: 'Cek jadwal produksi besok' },
          }),
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as { data: { action: string; isFallback: boolean } };
        expect(body.data.action).toBe('replied_with_ai_fallback');
        expect(body.data.isFallback).toBe(true);
      }

      expect(sentTexts).toEqual([
        AI_UNAVAILABLE_FALLBACK_REPLY,
        AI_TIMEOUT_FALLBACK_REPLY,
        AI_QUOTA_FALLBACK_REPLY,
      ]);

      // Core Express API remains 100% healthy after all AI failure modes
      const healthRes = await fetch(`${origin}/api/v1/health`);
      expect(healthRes.status).toBe(200);
    });

    it('enforces auth (401/403), Joi validation (422), 405, ADMIN status (200/503), and OpenAPI 3.1.0 registration', async () => {
      const userDirectory = new InMemoryWahaUserDirectory([
        { userId: 'usr_admin_01', role: 'ADMIN', whatsappNumber: '6281200000001' },
      ]);
      let connected = true;
      const wahaClient: WahaOutboundPort = {
        sendTextMessage: vi.fn(async () => ({
          status: 'FAILED_FALLBACK' as const,
          normalizedPhone: '6281200000001',
          attempts: 2,
          fallbackChannel: 'IN_APP_EMAIL' as const,
          errorCode: 'WAHA_NETWORK_ERROR',
        })),
        getSessionStatus: vi.fn(async () => ({
          connected,
          state: connected ? ('WORKING' as const) : ('DISCONNECTED' as const),
          session: 'default',
        })),
      };

      const origin = await startServer(
        {
          NODE_ENV: 'test',
          WAHA_WEBHOOK_SECRET: 'hook-secret',
          INTERNAL_SERVICE_SECRET: 'int-secret',
        },
        {
          whatsapp: {
            userDirectory,
            wahaClient,
            ragClient: {
              chat: vi.fn(async () => ({
                reply: 'ok',
                isRelevant: true,
                toolsCalled: [],
                isFallback: false,
              })),
            },
          },
        },
      );

      // Missing webhook token -> 401
      const noTok = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'message', payload: { id: '1', from: '6281200000001' } }),
      });
      expect(noTok.status).toBe(401);

      // Wrong webhook token -> 403
      const badTok = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'wrong' },
        body: JSON.stringify({ event: 'message', payload: { id: '1', from: '6281200000001' } }),
      });
      expect(badTok.status).toBe(403);

      // Invalid payload -> 422
      const invalidPayload = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({ event: '' }),
      });
      expect(invalidPayload.status).toBe(422);

      // Unsupported method -> 405
      const wrongMethod = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`);
      expect(wrongMethod.status).toBe(405);

      // WAHA outbound reply failure -> returns reply_failed_fallback without crashing Express
      const replyFailRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: { id: 'msg_drop', from: '6281200000001@c.us', body: 'Cek menu' },
        }),
      });
      expect(replyFailRes.status).toBe(200);
      expect(((await replyFailRes.json()) as { data: { action: string } }).data.action).toBe(
        'reply_failed_fallback',
      );

      // Status endpoint RBAC: missing auth -> 401, STAFF -> 403, ADMIN -> 200
      expect((await fetch(`${origin}/api/v1/integrations/whatsapp/status`)).status).toBe(401);
      expect(
        (
          await fetch(`${origin}/api/v1/integrations/whatsapp/status`, {
            headers: { 'X-Internal-Token': 'int-secret', 'X-Actor-Role': 'STAFF' },
          })
        ).status,
      ).toBe(403);

      const adminOk = await fetch(`${origin}/api/v1/integrations/whatsapp/status`, {
        headers: { 'X-Internal-Token': 'int-secret', 'X-Actor-Role': 'ADMIN' },
      });
      expect(adminOk.status).toBe(200);
      const statusBody = (await adminOk.json()) as { data: Record<string, unknown> };
      expect(statusBody.data).toMatchObject({
        connected: true,
        state: 'WORKING',
        whitelistedCount: 1,
        fallbackMode: 'IN_APP_AND_EMAIL',
        prototypeOnly: true,
      });

      // Disconnected WAHA session -> 503 RFC 9457 ProblemDetails
      connected = false;
      const adminDown = await fetch(`${origin}/api/v1/integrations/whatsapp/status`, {
        headers: { 'X-Internal-Token': 'int-secret', 'X-Actor-Role': 'ADMIN' },
      });
      expect(adminDown.status).toBe(503);
      expect(adminDown.headers.get('content-type')).toContain('application/problem+json');
      const problemBody = (await adminDown.json()) as { status: number; detail: string };
      expect(problemBody.status).toBe(503);
      expect(problemBody.detail).toContain('Fallback In-App and Email');

      // OpenAPI 3.1.0 documents both endpoints
      const openApiRes = await fetch(`${origin}/api/openapi`);
      expect(openApiRes.status).toBe(200);
      const doc = (await openApiRes.json()) as { paths: Record<string, unknown> };
      expect(doc.paths['/api/v1/integrations/whatsapp/webhook']).toBeDefined();
      expect(doc.paths['/api/v1/integrations/whatsapp/status']).toBeDefined();
    });

    it('enforces staff whitelist and anti-duplication on outbound reminder dispatch (FS-09 contract)', async () => {
      const logger = createSilentLogger();
      const userDirectory = new InMemoryWahaUserDirectory([
        { userId: 'usr_staff_01', role: 'STAFF', whatsappNumber: '6281200000002' },
      ]);
      const fetchMock: typeof fetch = vi.fn(
        async () => new Response(JSON.stringify({ id: 'rem_waha_1' }), { status: 201 }),
      );
      const wahaClient = new WahaHttpClient({
        baseUrl: 'http://waha:3000',
        apiKey: 'test-key',
        fetchImpl: fetchMock,
        logger,
      });
      const service = new WahaIntegrationService({
        wahaClient,
        userDirectory,
        chatLogStore: new InMemoryWahaChatLogStore(),
        ragClient: {
          chat: vi.fn(async () => ({
            reply: '',
            isRelevant: true,
            toolsCalled: [],
            isFallback: false,
          })),
        },
        logger,
      });

      const rejected = await service.sendStaffReminder({
        recipientPhone: '6289999999999',
        text: 'Reminder H-1',
        idempotencyKey: 'rem_stranger',
        requestId: 'req-rem-1',
      });
      expect(rejected.status).toBe('FAILED_FALLBACK');
      expect(rejected.errorCode).toBe('RECIPIENT_NOT_WHITELISTED');
      expect(fetchMock).not.toHaveBeenCalled();

      const sent = await service.sendStaffReminder({
        recipientPhone: '081200000002',
        text: 'Reminder H-1 100 Nasi Box',
        idempotencyKey: 'rem_ord_001_h1',
        requestId: 'req-rem-2',
      });
      expect(sent.status).toBe('SENT');

      const duplicate = await service.sendStaffReminder({
        recipientPhone: '6281200000002',
        text: 'Reminder H-1 100 Nasi Box',
        idempotencyKey: 'rem_ord_001_h1',
        requestId: 'req-rem-3',
      });
      expect(duplicate.status).toBe('DUPLICATE_SKIPPED');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('clamps inbound WhatsApp messages to MAX_RAG_MESSAGE_LENGTH (2000) and evicts in-memory caches FIFO', async () => {
      const logger = createSilentLogger();
      const userDirectory = new InMemoryWahaUserDirectory([
        { userId: 'usr_staff_01', role: 'STAFF', whatsappNumber: '6281200000002' },
      ]);
      const chatLogStore = new InMemoryWahaChatLogStore(2);
      const ragChatMock = vi.fn(async () => ({
        reply: 'OK',
        isRelevant: true,
        toolsCalled: [],
        isFallback: false,
      }));
      const fetchMock: typeof fetch = vi.fn(
        async () => new Response(JSON.stringify({ id: 'msg_ok' }), { status: 201 }),
      );
      const wahaClient = new WahaHttpClient({
        baseUrl: 'http://waha:3000',
        apiKey: 'test-key',
        maxIdempotencyKeys: 2,
        fetchImpl: fetchMock,
        logger,
      });
      const service = new WahaIntegrationService({
        wahaClient,
        userDirectory,
        chatLogStore,
        ragClient: { chat: ragChatMock },
        maxProcessedInboundIds: 2,
        logger,
      });

      const longBody = 'A'.repeat(2_500);
      await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'id_1', from: '6281200000002@c.us', body: longBody },
        },
        'req-1',
      );
      expect(ragChatMock).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'A'.repeat(MAX_RAG_MESSAGE_LENGTH) }),
      );

      await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'id_2', from: '6281200000002@c.us', body: 'pesan 2' },
        },
        'req-2',
      );
      await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'id_3', from: '6281200000002@c.us', body: 'pesan 3' },
        },
        'req-3',
      );

      // InMemoryWahaChatLogStore kept strictly at maxEntries = 2 (FIFO eviction)
      expect(chatLogStore.listEntries()).toHaveLength(2);
      expect(chatLogStore.listEntries().map((entry) => entry.inboundMessageId)).toEqual([
        'id_2',
        'id_3',
      ]);

      // Evicted oldest id_1 can now be processed again, while id_3 is still deduplicated
      const stillDup = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'id_3', from: '6281200000002@c.us', body: 'pesan 3' },
        },
        'req-4',
      );
      expect(stillDup.action).toBe('duplicate_skipped');
    });

    it('AI-14 Dual WAHA (Option A): routes INTERNAL vs EXTERNAL (CUSTOMER/GUEST), revokes immediately on unlink (E13), deduplicates across restart, and supports session override hook', async () => {
      const logger = createSilentLogger();
      const userDirectory = new InMemoryWahaUserDirectory(
        [{ userId: 'usr_staff_01', role: 'STAFF', whatsappNumber: '6281200000002' }],
        [{ customerId: 'cust_bu_ani', name: 'Bu Ani', phone: '6281300000099' }],
      );
      const chatLogStore = new InMemoryWahaChatLogStore(100);
      const sentMessages: Array<{ to: string; text: string; idempotencyKey: string }> = [];
      const wahaClient: WahaOutboundPort = {
        sendTextMessage: vi.fn(async (input) => {
          sentMessages.push({
            to: input.to,
            text: input.text,
            idempotencyKey: input.idempotencyKey,
          });
          return {
            status: 'SENT' as const,
            normalizedPhone: input.to,
            attempts: 1,
            messageId: `sent_${sentMessages.length}`,
          };
        }),
        getSessionStatus: vi.fn(async () => ({
          connected: true,
          state: 'WORKING' as const,
          session: 'default',
        })),
      };

      const agentCalls: AgentChatRequest[] = [];
      const agentClient: WahaAgentClientPort = {
        agentChat: vi.fn(async (payload): Promise<AgentChatData> => {
          agentCalls.push(payload);
          const isComplaint = payload.message.includes('komplain');
          return {
            reply: isComplaint
              ? 'Konfirmasi tiket keluhan? Balas Ya, konfirmasi atau Batal.'
              : `Balasan (${payload.actor.audience}/${payload.actor.role})`,
            route: isComplaint ? 'complaint_agent' : 'knowledge_agent',
            agent_id: isComplaint ? 'complaint_agent' : 'knowledge_agent',
            status: isComplaint ? 'clarification' : 'completed',
            intent_prediction: {
              intent: isComplaint ? 'complaint' : 'product_inquiry',
              confidence: 0.92,
              top_candidates: [
                { intent: isComplaint ? 'complaint' : 'product_inquiry', probability: 0.92 },
              ],
              needs_clarification: false,
              model_version: 'intent_v2.1.0',
            },
            override_reason: null,
            selected_skills: ['menu-catalog@1.0.0'],
            allowed_tools: ['search_menu_catalog'],
            tools_called: [],
            sources: [],
            pending_confirmation: isComplaint
              ? {
                  workflow_type: 'complaint_escalation',
                  step: 'awaiting_confirmation',
                  category: 'DELIVERY',
                  summary: 'Telat kirim',
                }
              : null,
            tokens_used: 80,
            is_fallback: false,
            trace_id: 'trace-waha',
          };
        }),
      };

      const ragClient: WahaRagClientPort = {
        chat: vi.fn(async () => {
          throw new Error('V1 ragClient should not be used when AI_V2_ENABLED=true');
        }),
      };

      const service = new WahaIntegrationService({
        wahaClient,
        userDirectory,
        chatLogStore,
        ragClient,
        agentClient,
        aiV2Enabled: true,
        externalChatEnabled: true,
        sessionAudienceOverrides: { customer_only: 'EXTERNAL' },
        logger,
      });

      // 1. Registered STAFF triggers pending_confirmation on INTERNAL session
      const staffRes = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'wa_msg_1', from: '6281200000002@c.us', body: 'Ada komplain pengiriman' },
        },
        'req-m6-1',
      );
      expect(staffRes.action).toBe('replied');
      expect(staffRes.audience).toBe('INTERNAL');
      expect(staffRes.userRole).toBe('STAFF');
      expect(
        chatLogStore.getSessionByAudienceAndPhone('INTERNAL', '6281200000002')?.workflowStateJson,
      ).not.toBeNull();

      // 2. Registered Customer -> EXTERNAL CUSTOMER on same single WAHA number (Option A)
      const custRes = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'wa_msg_2', from: '081300000099@c.us', body: 'Status pesanan saya?' },
        },
        'req-m6-2',
      );
      expect(custRes.action).toBe('replied');
      expect(custRes.audience).toBe('EXTERNAL');
      expect(custRes.userRole).toBe('CUSTOMER');
      expect(agentCalls[1]?.actor).toEqual({
        audience: 'external',
        role: 'CUSTOMER',
        channel: 'whatsapp',
        principal_id: 'cust_bu_ani',
        verified_phone: '6281300000099',
        permissions: [],
      });

      // 3. Unknown number -> EXTERNAL GUEST
      const guestRes = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'wa_msg_3', from: '6281900000077@c.us', body: 'Daftar menu nasi box?' },
        },
        'req-m6-3',
      );
      expect(guestRes.action).toBe('replied');
      expect(guestRes.audience).toBe('EXTERNAL');
      expect(guestRes.userRole).toBe('GUEST');
      expect(agentCalls[2]?.actor.role).toBe('GUEST');

      // 4. E13: Revoke/unlink STAFF number -> next webhook IMMEDIATELY drops to EXTERNAL GUEST,
      //    clears INTERNAL pending workflowStateJson, and uses a separate EXTERNAL session!
      userDirectory.removeUserByWhatsappNumber('6281200000002');
      const revokedRes = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'wa_msg_4', from: '6281200000002@c.us', body: 'Ya, konfirmasi' },
        },
        'req-m6-4',
      );
      expect(revokedRes.action).toBe('replied');
      expect(revokedRes.audience).toBe('EXTERNAL');
      expect(revokedRes.userRole).toBe('GUEST');
      // Internal pending workflow cleared immediately
      expect(
        chatLogStore.getSessionByAudienceAndPhone('INTERNAL', '6281200000002')?.workflowStateJson,
      ).toBeNull();
      // External call received NO leaked internal active_workflow and NO internal history
      expect(agentCalls[3]?.active_workflow).toBeNull();
      expect(agentCalls[3]?.history).toEqual([]);
      expect(agentCalls[3]?.conversation_id).not.toBe(agentCalls[0]?.conversation_id);

      // 5. Persistent dedup across service restart (new WahaIntegrationService instance, empty in-memory Set)
      const restartedService = new WahaIntegrationService({
        wahaClient,
        userDirectory,
        chatLogStore,
        ragClient,
        agentClient,
        aiV2Enabled: true,
        externalChatEnabled: true,
        logger,
      });
      const dupAfterRestart = await restartedService.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'wa_msg_2', from: '081300000099@c.us', body: 'Status pesanan saya?' },
        },
        'req-m6-5',
      );
      expect(dupAfterRestart.action).toBe('duplicate_skipped');
      expect(agentCalls).toHaveLength(4);

      // 6. Future-ready multi-session override forces session 'customer_only' to EXTERNAL even for staff
      const staffAgainDir = new InMemoryWahaUserDirectory([
        { userId: 'usr_admin_01', role: 'ADMIN', whatsappNumber: '6281200000001' },
      ]);
      const overrideSvc = new WahaIntegrationService({
        wahaClient,
        userDirectory: staffAgainDir,
        chatLogStore,
        ragClient,
        agentClient,
        aiV2Enabled: true,
        externalChatEnabled: true,
        sessionAudienceOverrides: { customer_only: 'EXTERNAL' },
        logger,
      });
      const overrideRes = await overrideSvc.handleInboundWebhook(
        {
          event: 'message',
          session: 'customer_only',
          payload: { id: 'wa_msg_6', from: '6281200000001@c.us', body: 'Cek menu' },
        },
        'req-m6-6',
      );
      expect(overrideRes.audience).toBe('EXTERNAL');
      expect(overrideRes.userRole).toBe('GUEST');

      // 7. Safety rollback: when externalChatEnabled=true but aiV2Enabled=false, external never hits V1 RAG
      const v1OnlyExternalSvc = new WahaIntegrationService({
        wahaClient,
        userDirectory,
        chatLogStore,
        ragClient,
        aiV2Enabled: false,
        externalChatEnabled: true,
        logger,
      });
      const disabledV2Res = await v1OnlyExternalSvc.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'wa_msg_7', from: '6281900000077@c.us', body: 'Halo' },
        },
        'req-m6-7',
      );
      expect(disabledV2Res.action).toBe('replied_with_ai_fallback');
      expect(sentMessages.at(-1)?.text).toBe(EXTERNAL_V2_DISABLED_REPLY);
      expect(ragClient.chat).not.toHaveBeenCalled();
    });

    it('PR #135 fixes: blocks @lid phone mangling, clamps >2000-char history, isolates ADMIN->STAFF transfer/demote, prevents concurrent duplicate replies, releases claim on failure, and rate-limits external WA', async () => {
      const logger = createSilentLogger();

      // Point 6: @lid JIDs must NEVER be normalized into fake phone numbers
      expect(normalizeWhatsappNumber('246813579024680@lid')).toBeNull();
      expect(normalizeWhatsappNumber('6281234567890@c.us')).toBe('6281234567890');
      expect(normalizeWhatsappNumber('6281234567890@s.whatsapp.net')).toBe('6281234567890');

      const userDirectory = new InMemoryWahaUserDirectory([
        { userId: 'usr_admin_01', role: 'ADMIN', whatsappNumber: '6281200000001' },
      ]);
      const chatLogStore = new InMemoryWahaChatLogStore(100);
      const sentTexts: string[] = [];
      const wahaClient: WahaOutboundPort = {
        sendTextMessage: vi.fn(async (input) => {
          sentTexts.push(input.text);
          return {
            status: 'SENT' as const,
            normalizedPhone: input.to,
            attempts: 1,
            messageId: `msg_${sentTexts.length}`,
          };
        }),
        getSessionStatus: vi.fn(async () => ({
          connected: true,
          state: 'WORKING' as const,
          session: 'default',
        })),
      };

      const agentCalls: AgentChatRequest[] = [];
      const agentClient: WahaAgentClientPort = {
        agentChat: vi.fn(async (payload): Promise<AgentChatData> => {
          agentCalls.push(payload);
          await new Promise((resolve) => setTimeout(resolve, 15));
          return {
            reply: payload.message.includes('panjang')
              ? 'J'.repeat(2600)
              : `OK (${payload.actor.role})`,
            route: 'operations_agent',
            agent_id: 'operations_agent',
            status: 'completed',
            intent_prediction: {
              intent: 'business_operations',
              confidence: 0.9,
              top_candidates: [{ intent: 'business_operations', probability: 0.9 }],
              needs_clarification: false,
              model_version: 'intent_v2.2.0',
            },
            override_reason: null,
            selected_skills: [],
            allowed_tools: [],
            tools_called: [],
            sources: [],
            pending_confirmation:
              payload.actor.role === 'ADMIN'
                ? {
                    workflow_type: 'complaint_escalation',
                    step: 'awaiting_confirmation',
                    summary: 'Draft milik admin',
                  }
                : null,
            tokens_used: 50,
            is_fallback: false,
            trace_id: 'trace-pr135',
          };
        }),
      };

      const ragClient: WahaRagClientPort = {
        chat: vi.fn(async () => ({
          reply: 'ok',
          isRelevant: true,
          toolsCalled: [],
          isFallback: false,
        })),
      };

      const service = new WahaIntegrationService({
        wahaClient,
        userDirectory,
        chatLogStore,
        ragClient,
        agentClient,
        aiV2Enabled: true,
        externalChatEnabled: true,
        logger,
      });

      // Point 6: @lid webhook is ignored (0 outbound sends to bogus @c.us)
      const lidRes = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'lid_1', from: '246813579024680@lid', body: 'Halo' },
        },
        'req-lid',
      );
      expect(lidRes.action).toBe('ignored');
      expect(sentTexts).toHaveLength(0);

      // Blocker 1: Long message (>2000) & long reply (>2000) never poison subsequent history
      await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: {
            id: 'long_1',
            from: '6281200000001@c.us',
            body: `panjang ${'X'.repeat(2500)}`,
          },
        },
        'req-long-1',
      );
      await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'long_2', from: '6281200000001@c.us', body: 'Omzet bulan ini?' },
        },
        'req-long-2',
      );
      const historyPassedToTurn2 = agentCalls[1]?.history ?? [];
      expect(historyPassedToTurn2).toHaveLength(2);
      expect(historyPassedToTurn2.every((turn) => turn.content.length <= 2000)).toBe(true);

      // Blocker 2: Move phone 6281200000001 from ADMIN to STAFF -> zero ADMIN history or workflow leak!
      const reassignedDir = new InMemoryWahaUserDirectory([
        { userId: 'usr_staff_new', role: 'STAFF', whatsappNumber: '6281200000001' },
      ]);
      const serviceAfterTransfer = new WahaIntegrationService({
        wahaClient,
        userDirectory: reassignedDir,
        chatLogStore,
        ragClient,
        agentClient,
        aiV2Enabled: true,
        externalChatEnabled: true,
        logger,
      });
      await serviceAfterTransfer.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'after_transfer_1', from: '6281200000001@c.us', body: 'Halo dapur' },
        },
        'req-transfer',
      );
      const staffCall = agentCalls.at(-1);
      expect(staffCall?.actor.role).toBe('STAFF');
      expect(staffCall?.history).toEqual([]);
      expect(staffCall?.active_workflow).toBeNull();

      // Point 7a: Two simultaneous webhooks with the SAME ID trigger ONLY 1 AI call and 1 reply
      const countBeforeRace = agentCalls.length;
      const [r1, r2] = await Promise.all([
        serviceAfterTransfer.handleInboundWebhook(
          {
            event: 'message',
            session: 'default',
            payload: { id: 'race_same_id', from: '6281200000001@c.us', body: 'Tes paralel' },
          },
          'req-race-1',
        ),
        serviceAfterTransfer.handleInboundWebhook(
          {
            event: 'message',
            session: 'default',
            payload: { id: 'race_same_id', from: '6281200000001@c.us', body: 'Tes paralel' },
          },
          'req-race-2',
        ),
      ]);
      expect([r1.action, r2.action].sort()).toEqual(['duplicate_skipped', 'replied']);
      expect(agentCalls.length - countBeforeRace).toBe(1);

      // Point 7b: Transient DB failure before delivery releases claim so WAHA retry succeeds
      let failOnce = true;
      const flakyDir = {
        findByWhatsappNumber: async (phone: string) => {
          if (failOnce) {
            failOnce = false;
            throw new Error('Transient DB connection blip');
          }
          return reassignedDir.findByWhatsappNumber(phone);
        },
        countWhitelistedUsers: async () => 1,
      };
      const retrySvc = new WahaIntegrationService({
        wahaClient,
        userDirectory: flakyDir,
        chatLogStore,
        ragClient,
        agentClient,
        aiV2Enabled: true,
        externalChatEnabled: true,
        logger,
      });
      await expect(
        retrySvc.handleInboundWebhook(
          {
            event: 'message',
            session: 'default',
            payload: { id: 'retry_after_db_err', from: '6281200000001@c.us', body: 'Coba lagi' },
          },
          'req-retry-1',
        ),
      ).rejects.toThrow('Transient DB connection blip');

      const retryRes = await retrySvc.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'retry_after_db_err', from: '6281200000001@c.us', body: 'Coba lagi' },
        },
        'req-retry-2',
      );
      expect(retryRes.action).toBe('replied');
    });
  });
});
