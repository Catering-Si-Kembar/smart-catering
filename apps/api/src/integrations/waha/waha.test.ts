import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentChatData, AgentChatRequest } from '@smart-catering/types';
import { hashPassword } from '@smart-catering/db';
import { createApiApp } from '../../app.js';
import {
  AuthService,
  AuthTokenManager,
  type AuthRepository,
  type UserRecord,
} from '../../modules/auth/index.js';
import {
  AI_QUOTA_FALLBACK_REPLY,
  AI_TIMEOUT_FALLBACK_REPLY,
  AI_UNAVAILABLE_FALLBACK_REPLY,
  AiServiceUpstreamError,
  EXTERNAL_V2_DISABLED_REPLY,
  DatabaseBackedWahaUserDirectory,
  HttpWahaRagClient,
  InMemoryWahaChatLogStore,
  InMemoryWahaUserDirectory,
  MAX_RAG_MESSAGE_LENGTH,
  WahaHttpClient,
  WahaIntegrationService,
  WhatsappIdentityResolver,
  formatMarkdownForWhatsapp,
  formatWahaDebugFooter,
  isWhatsappLid,
  maskPhoneForLog,
  normalizeWhatsappLid,
  normalizeWhatsappNumber,
  parseWahaBotDebugFlag,
  parseWhatsappSenderIdentity,
  parseWhitelistUsersFromEnv,
  toWahaChatId,
  type WahaAgentClientPort,
  type WahaDatabaseUserLookupPort,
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
      expect(result.sources).toEqual([]);

      const sourcesClient = new HttpWahaRagClient({
        baseUrl: 'http://ai-service:8001',
        internalToken: 'internal-secret',
        fetchImpl: vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                data: {
                  reply: 'Invoice INV-20261125-001 sudah DP 60%.',
                  is_relevant: true,
                  tools_called: ['get_invoice_and_payment_status', 'search_catering_knowledge'],
                  sources: [
                    {
                      source: 'postgresql:invoices',
                      category: 'operational_db',
                      reference_id: 'INV-20261125-001',
                    },
                    {
                      source: 'payment_policy.md',
                      category: 'payment',
                      version: '1.0',
                      validated_at: '2026-11-27',
                      validation_status: 'verified',
                    },
                  ],
                  tokens_used: 312,
                  is_fallback: false,
                },
                meta: { requestId: 'req-src' },
              }),
              { status: 200 },
            ),
        ),
      });
      const withSources = await sourcesClient.chat({
        message: 'Cek invoice dan aturan DP',
        conversationId: 'wa_usr_1',
        userId: 'usr_1',
        userRole: 'ADMIN',
        history: [],
        requestId: 'req-src',
      });
      expect(withSources.sources).toEqual([
        {
          source: 'postgresql:invoices',
          category: 'operational_db',
          referenceId: 'INV-20261125-001',
        },
        {
          source: 'payment_policy.md',
          category: 'payment',
          version: '1.0',
          validatedAt: '2026-11-27',
          validationStatus: 'verified',
        },
      ]);
      expect(withSources.tokensUsed).toBe(312);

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

      // Point 6: Unresolved @lid webhook is rejected fail-closed (0 outbound sends to bogus @c.us)
      const lidRes = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'lid_1', from: '246813579024680@lid', body: 'Halo' },
        },
        'req-lid',
      );
      expect(lidRes.action).toBe('rejected_identity_unresolved');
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

  describe('WAHA @lid identity resolution, bounded TTL cache, DB RBAC, and session.status handling', () => {
    it('never treats @lid as a phone number in phone.ts, validates formats, supports @lid chatId, and masks LIDs', () => {
      expect(normalizeWhatsappNumber('10000000000001@lid')).toBeNull();
      expect(normalizeWhatsappNumber('10000000000001@LID')).toBeNull();
      expect(normalizeWhatsappNumber('6281200000001@s.whatsapp.net')).toBe('6281200000001');
      expect(normalizeWhatsappNumber('6281200000001@newsletter')).toBeNull();
      expect(normalizeWhatsappNumber('abc6281200000001@c.us')).toBeNull();
      expect(normalizeWhatsappNumber('6281200000001@c.us@extra')).toBeNull();

      expect(isWhatsappLid('10000000000001@lid')).toBe(true);
      expect(normalizeWhatsappLid(' 10000000000001@LID ')).toBe('10000000000001@lid');
      expect(normalizeWhatsappLid('abc@lid')).toBeNull();
      expect(normalizeWhatsappLid('@lid')).toBeNull();
      expect(normalizeWhatsappLid('123@lid')).toBeNull();
      expect(normalizeWhatsappLid('6281200000001@c.us')).toBeNull();

      expect(parseWhatsappSenderIdentity('10000000000001@lid')).toEqual({
        kind: 'lid',
        lid: '10000000000001@lid',
        chatId: '10000000000001@lid',
      });
      expect(parseWhatsappSenderIdentity('6281200000001@c.us')).toEqual({
        kind: 'phone',
        normalizedPhone: '6281200000001',
        chatId: '6281200000001@c.us',
      });
      expect(parseWhatsappSenderIdentity('120363000000@g.us')).toEqual({ kind: 'invalid' });
      expect(parseWhatsappSenderIdentity('bad@lid')).toEqual({ kind: 'invalid' });

      expect(toWahaChatId('10000000000001@lid')).toBe('10000000000001@lid');
      expect(toWahaChatId('6281200000001@c.us')).toBe('6281200000001@c.us');
      expect(toWahaChatId('bad@lid')).toBeNull();

      expect(maskPhoneForLog('10000000000001@lid')).toBe('lid:****0001');
      expect(maskPhoneForLog('10000000000001@lid')).not.toContain('10000000000001');

      // Env whitelist parsing must also reject @lid entries
      expect(
        parseWhitelistUsersFromEnv('10000000000001@lid:ADMIN, 081200000001:ADMIN:usr_1'),
      ).toEqual([{ userId: 'usr_1', role: 'ADMIN', whatsappNumber: '6281200000001' }]);
    });

    it('WahaHttpClient.resolveLid resolves @lid via GET /api/{session}/lids/{lid} and handles 404, null pn, timeout, and HTTP errors safely', async () => {
      const logger = createSilentLogger();
      const capturedUrls: string[] = [];
      const capturedHeaders: Array<HeadersInit | undefined> = [];

      const okFetch: typeof fetch = vi.fn(async (input, init) => {
        capturedUrls.push(String(input));
        capturedHeaders.push(init?.headers);
        return new Response(
          JSON.stringify({ lid: '10000000000001@lid', pn: '6281200000001@c.us' }),
          { status: 200 },
        );
      });

      const client = new WahaHttpClient({
        baseUrl: 'http://waha:3000/',
        apiKey: 'super-secret-waha-key',
        defaultSession: 'default',
        maxAttempts: 2,
        retryDelayMs: 0,
        fetchImpl: okFetch,
        logger,
        sleepImpl: async () => undefined,
      });

      const resolved = await client.resolveLid({
        lid: '10000000000001@lid',
        session: 'staging-main',
        requestId: 'req-lid-1',
      });
      expect(resolved).toEqual({
        status: 'resolved',
        lid: '10000000000001@lid',
        pn: '6281200000001@c.us',
        normalizedPhone: '6281200000001',
      });
      expect(capturedUrls[0]).toBe('http://waha:3000/api/staging-main/lids/10000000000001%40lid');
      expect(capturedHeaders[0]).toMatchObject({
        Accept: 'application/json',
        'X-Api-Key': 'super-secret-waha-key',
        'X-Request-Id': 'req-lid-1',
      });

      // Invalid LID or path-traversal session -> rejected without HTTP calls
      expect(await client.resolveLid({ lid: 'not-a-lid' })).toEqual({
        status: 'invalid',
        lid: '',
        errorCode: 'INVALID_LID_FORMAT',
      });
      expect(await client.resolveLid({ lid: '10000000000001@lid', session: '../other' })).toEqual({
        status: 'invalid',
        lid: '10000000000001@lid',
        errorCode: 'INVALID_WAHA_SESSION',
      });
      expect(okFetch).toHaveBeenCalledTimes(1);

      // 404 or null pn -> not_found without retry
      const notFoundFetch: typeof fetch = vi.fn(
        async () => new Response('not found', { status: 404 }),
      );
      const notFoundClient = new WahaHttpClient({
        baseUrl: 'http://waha:3000',
        apiKey: 'secret-key',
        maxAttempts: 2,
        retryDelayMs: 0,
        fetchImpl: notFoundFetch,
        logger,
        sleepImpl: async () => undefined,
      });
      expect(await notFoundClient.resolveLid({ lid: '10000000000009@lid' })).toEqual({
        status: 'not_found',
        lid: '10000000000009@lid',
        errorCode: 'WAHA_LID_NOT_FOUND',
      });
      expect(notFoundFetch).toHaveBeenCalledTimes(1);

      const nullPnClient = new WahaHttpClient({
        baseUrl: 'http://waha:3000',
        apiKey: 'secret-key',
        fetchImpl: vi.fn(
          async () =>
            new Response(JSON.stringify({ lid: '10000000000009@lid', pn: null }), { status: 200 }),
        ),
        logger,
      });
      expect(await nullPnClient.resolveLid({ lid: '10000000000009@lid' })).toEqual({
        status: 'not_found',
        lid: '10000000000009@lid',
        errorCode: 'WAHA_LID_NOT_FOUND',
      });

      // Timeout -> retries up to maxAttempts, returns failed without leaking secret or full LID
      const timeoutFetch: typeof fetch = vi.fn(async () => {
        const err = new Error('signal timed out');
        err.name = 'TimeoutError';
        throw err;
      });
      const timeoutClient = new WahaHttpClient({
        baseUrl: 'http://waha:3000',
        apiKey: 'super-secret-waha-key',
        maxAttempts: 2,
        retryDelayMs: 0,
        fetchImpl: timeoutFetch,
        logger,
        sleepImpl: async () => undefined,
      });
      expect(
        await timeoutClient.resolveLid({
          lid: '10000000000099@lid',
          session: 'default',
          requestId: 'req-to',
        }),
      ).toEqual({
        status: 'failed',
        lid: '10000000000099@lid',
        errorCode: 'WAHA_TIMEOUT',
      });
      expect(timeoutFetch).toHaveBeenCalledTimes(2);
      const serializedErrors = JSON.stringify(logger.errors);
      expect(serializedErrors).not.toContain('super-secret-waha-key');
      expect(serializedErrors).not.toContain('10000000000099');
    });

    it('WhatsappIdentityResolver caches resolved LIDs with TTL expiry and bounded FIFO eviction', async () => {
      let now = 1_000_000;
      const logger = createSilentLogger();
      const resolveLidMock = vi.fn(async ({ lid }: { lid: string }) => ({
        status: 'resolved' as const,
        lid,
        pn: lid === '10000000000001@lid' ? '6281200000001@c.us' : '6281200000002@c.us',
        normalizedPhone: lid === '10000000000001@lid' ? '6281200000001' : '6281200000002',
      }));

      const resolver = new WhatsappIdentityResolver({
        lidLookup: { resolveLid: resolveLidMock },
        ttlMs: 5_000,
        maxEntries: 1,
        nowImpl: () => now,
        logger,
      });

      // First lookup misses cache and calls WAHA
      const first = await resolver.resolve('10000000000001@lid', 'default', 'req-1');
      expect(first).toEqual({
        status: 'resolved',
        senderKind: 'lid',
        normalizedPhone: '6281200000001',
        replyChatId: '10000000000001@lid',
        lid: '10000000000001@lid',
        cacheHit: false,
      });
      expect(resolveLidMock).toHaveBeenCalledTimes(1);

      // Second lookup within TTL hits cache
      now += 2_000;
      const second = await resolver.resolve('10000000000001@lid', 'default', 'req-2');
      expect(second).toMatchObject({
        status: 'resolved',
        normalizedPhone: '6281200000001',
        cacheHit: true,
      });
      expect(resolveLidMock).toHaveBeenCalledTimes(1);

      // Lookup after TTL expiry re-queries WAHA
      now += 4_000;
      const third = await resolver.resolve('10000000000001@lid', 'default', 'req-3');
      expect(third).toMatchObject({ status: 'resolved', cacheHit: false });
      expect(resolveLidMock).toHaveBeenCalledTimes(2);

      // Bounded maxEntries = 1 evicts first entry when second LID is cached
      await resolver.resolve('10000000000002@lid', 'default', 'req-4');
      expect(resolver.getCacheSize()).toBe(1);
      const evicted = await resolver.resolve('10000000000001@lid', 'default', 'req-5');
      expect(evicted).toMatchObject({ status: 'resolved', cacheHit: false });
      expect(resolveLidMock).toHaveBeenCalledTimes(4);

      // Ensure logs never contain full phone or full LID
      const serializedInfos = JSON.stringify(logger.infos);
      expect(serializedInfos).not.toContain('6281200000001');
      expect(serializedInfos).not.toContain('10000000000001');
    });

    it('enforces whitelist + authoritative database RBAC and rejects inactive DB users or DB failures', async () => {
      const logger = createSilentLogger();
      const dbUserLookup: WahaDatabaseUserLookupPort = {
        findAllWithWhatsappNumber: vi.fn(async () => [
          {
            id: 'db_admin_01',
            role: 'ADMIN' as const,
            whatsappNumber: '+62 812-0000-0001',
            isActive: true,
            name: 'Pengelola Utama',
          },
          {
            id: 'db_staff_inactive',
            role: 'STAFF' as const,
            whatsappNumber: '081200000002',
            isActive: false,
            name: 'Staf Nonaktif',
          },
          {
            id: 'db_staff_not_whitelisted',
            role: 'STAFF' as const,
            whatsappNumber: '6281200000003',
            isActive: true,
            name: 'Staf Belum Whitelist',
          },
        ]),
      };

      // Env whitelist lists phone1 as STAFF (default) and phone2 as ADMIN, plus phone4 without DB row
      const directory = new DatabaseBackedWahaUserDirectory({
        whitelistUsers: parseWhitelistUsersFromEnv(
          '6281200000001:STAFF, 6281200000002:ADMIN, 6281200000004:STAFF:env_user_4',
        ),
        dbUserLookup,
        requireWhitelist: true,
        logger,
      });

      // DB role (ADMIN) and DB userId override env whitelist role (STAFF)
      expect(await directory.findByWhatsappNumber('6281200000001')).toEqual({
        userId: 'db_admin_01',
        role: 'ADMIN',
        whatsappNumber: '6281200000001',
        name: 'Pengelola Utama',
      });

      // Deactivated DB user is rejected even though present in WAHA_WHITELIST_NUMBERS
      expect(await directory.findByWhatsappNumber('6281200000002')).toBeNull();

      // Active DB user NOT in WAHA_WHITELIST_NUMBERS is rejected while requireWhitelist = true
      expect(await directory.findByWhatsappNumber('6281200000003')).toBeNull();

      // Whitelisted prototype number with no DB row falls back to whitelist entry
      expect(await directory.findByWhatsappNumber('6281200000004')).toEqual({
        userId: 'env_user_4',
        role: 'STAFF',
        whatsappNumber: '6281200000004',
      });

      // DB outage fails closed (returns null) instead of bypassing DB RBAC
      const failingDirectory = new DatabaseBackedWahaUserDirectory({
        whitelistUsers: parseWhitelistUsersFromEnv('6281200000001:ADMIN'),
        dbUserLookup: {
          findAllWithWhatsappNumber: vi.fn(async () => {
            throw new Error('db connection lost');
          }),
        },
        requireWhitelist: true,
        logger,
      });
      expect(await failingDirectory.findByWhatsappNumber('6281200000001')).toBeNull();
      expect(JSON.stringify(logger.errors)).not.toContain('6281200000001');
    });

    it('handles end-to-end @lid inbound webhook, replies via verified @lid chatId, enforces fail-closed on errors, and returns 200 for session.status', async () => {
      const logger = createSilentLogger();
      const chatLogStore = new InMemoryWahaChatLogStore();
      const sentBodies: Array<Record<string, unknown>> = [];
      let lidApiMode: 'ok' | 'unregistered_pn' | 'not_found' | 'timeout' | 'http_500' = 'ok';

      const wahaFetchMock: typeof fetch = vi.fn(async (input, init) => {
        const url = String(input);
        if (url.includes('/lids/')) {
          if (lidApiMode === 'timeout') {
            const err = new Error('request timed out');
            err.name = 'TimeoutError';
            throw err;
          }
          if (lidApiMode === 'http_500') {
            return new Response('internal error', { status: 500 });
          }
          if (lidApiMode === 'not_found') {
            return new Response('not found', { status: 404 });
          }
          if (lidApiMode === 'unregistered_pn') {
            return new Response(
              JSON.stringify({ lid: '10000000000077@lid', pn: '6289999999999@c.us' }),
              { status: 200 },
            );
          }
          return new Response(
            JSON.stringify({ lid: '10000000000001@lid', pn: '6281200000001@c.us' }),
            { status: 200 },
          );
        }

        if (url.endsWith('/api/sendText')) {
          sentBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
          return new Response(JSON.stringify({ id: `waha_sent_${sentBodies.length}` }), {
            status: 201,
          });
        }

        return new Response(JSON.stringify({ status: 'WORKING' }), { status: 200 });
      });

      const wahaClient = new WahaHttpClient({
        baseUrl: 'http://waha:3000',
        apiKey: 'staging-waha-secret',
        defaultSession: 'default',
        maxAttempts: 1,
        retryDelayMs: 0,
        fetchImpl: wahaFetchMock,
        logger,
        sleepImpl: async () => undefined,
      });

      const dbUserLookup: WahaDatabaseUserLookupPort = {
        findAllWithWhatsappNumber: vi.fn(async () => [
          {
            id: 'usr_db_admin',
            role: 'ADMIN' as const,
            whatsappNumber: '+6281200000001',
            isActive: true,
            name: 'Admin Katering',
          },
        ]),
      };

      const ragChatMock = vi.fn(async (input) => ({
        reply: `Halo ${input.userRole}, pesanan Anda sedang dicek.`,
        isRelevant: true,
        toolsCalled: ['get_order_details'],
        isFallback: false,
      }));

      const origin = await startServer(
        {
          NODE_ENV: 'test',
          WAHA_WEBHOOK_SECRET: 'hook-secret',
          WAHA_WHITELIST_NUMBERS: '6281200000001:STAFF',
        },
        {
          whatsapp: {
            wahaClient,
            dbUserLookup,
            chatLogStore,
            ragClient: { chat: ragChatMock },
            logger,
          },
        },
      );

      // 1. session.status event -> authenticated webhook returns HTTP 200 (not 422!)
      const sessionStatusRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({
          event: 'session.status',
          session: 'default',
          payload: { name: 'default', status: 'WORKING' },
        }),
      });
      expect(sessionStatusRes.status).toBe(200);
      expect(((await sessionStatusRes.json()) as { data: { action: string } }).data).toEqual({
        action: 'ignored',
        isFallback: false,
      });

      // Unauthenticated session.status still fails with 401
      const unauthStatusRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'session.status',
          session: 'default',
          payload: { name: 'default', status: 'WORKING' },
        }),
      });
      expect(unauthStatusRes.status).toBe(401);

      // 2. Registered sender via @lid -> resolved via WAHA Identity API, mapped to DB ADMIN role, replied via @lid
      const lidRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: {
            id: 'msg_lid_001',
            from: '10000000000001@lid',
            body: 'Cek pesanan terbaru hari ini',
            fromMe: false,
          },
        }),
      });
      expect(lidRes.status).toBe(200);
      const lidBody = (await lidRes.json()) as { data: Record<string, unknown> };
      expect(lidBody.data).toMatchObject({
        action: 'replied',
        eventId: 'msg_lid_001',
        userId: 'usr_db_admin',
        userRole: 'ADMIN',
        deliveryStatus: 'SENT',
      });
      expect(ragChatMock).toHaveBeenCalledTimes(1);
      expect(ragChatMock).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'usr_db_admin',
          userRole: 'ADMIN',
          conversationId: 'wa_usr_db_admin',
        }),
      );
      expect(sentBodies).toHaveLength(1);
      expect(sentBodies[0]).toMatchObject({
        session: 'default',
        chatId: '10000000000001@lid',
      });

      // 3. Duplicate @lid webhook -> skipped without calling RAG or sendText again
      const dupLidRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: {
            id: 'msg_lid_001',
            from: '10000000000001@lid',
            body: 'Cek pesanan terbaru hari ini',
          },
        }),
      });
      expect(dupLidRes.status).toBe(200);
      expect(((await dupLidRes.json()) as { data: { action: string } }).data.action).toBe(
        'duplicate_skipped',
      );
      expect(ragChatMock).toHaveBeenCalledTimes(1);

      // 4. fromMe message from @lid -> ignored before identity resolution
      const fromMeLidRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: {
            id: 'msg_lid_self',
            from: '10000000000001@lid',
            body: 'Balasan saya sendiri',
            fromMe: true,
          },
        }),
      });
      expect(fromMeLidRes.status).toBe(200);
      expect(((await fromMeLidRes.json()) as { data: { action: string } }).data.action).toBe(
        'ignored',
      );

      // 5. Invalid identity format -> ignored with 0 RAG calls
      const invalidIdRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: {
            id: 'msg_bad_sender',
            from: 'invalid-lid@lid',
            body: 'Halo',
          },
        }),
      });
      expect(invalidIdRes.status).toBe(200);
      expect(((await invalidIdRes.json()) as { data: { action: string } }).data.action).toBe(
        'ignored',
      );
      expect(ragChatMock).toHaveBeenCalledTimes(1);

      // 6. Resolved @lid whose phone is NOT registered/whitelisted -> rejected_unregistered
      lidApiMode = 'unregistered_pn';
      const unregLidRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: {
            id: 'msg_lid_unreg',
            from: '10000000000077@lid',
            body: 'Halo saya luar',
          },
        }),
      });
      expect(unregLidRes.status).toBe(200);
      expect(((await unregLidRes.json()) as { data: { action: string } }).data.action).toBe(
        'rejected_unregistered',
      );
      expect(ragChatMock).toHaveBeenCalledTimes(1);

      // 7. Unresolved @lid (404) -> fail closed, rejected_identity_unresolved, 0 RAG/outbound calls
      lidApiMode = 'not_found';
      const unresolvedRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: {
            id: 'msg_lid_404',
            from: '10000000000088@lid',
            body: 'Halo',
          },
        }),
      });
      expect(unresolvedRes.status).toBe(200);
      expect(((await unresolvedRes.json()) as { data: { action: string } }).data.action).toBe(
        'rejected_identity_unresolved',
      );
      expect(ragChatMock).toHaveBeenCalledTimes(1);

      // 8. WAHA timeout & HTTP 500 during LID lookup -> fail closed (never grant internal access)
      lidApiMode = 'timeout';
      const timeoutRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: {
            id: 'msg_lid_timeout',
            from: '10000000000091@lid',
            body: 'Cek jadwal',
          },
        }),
      });
      expect(timeoutRes.status).toBe(200);
      expect(((await timeoutRes.json()) as { data: { action: string } }).data.action).toBe(
        'rejected_identity_unresolved',
      );

      lidApiMode = 'http_500';
      const apiFailRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: {
            id: 'msg_lid_500',
            from: '10000000000092@lid',
            body: 'Cek jadwal',
          },
        }),
      });
      expect(apiFailRes.status).toBe(200);
      expect(((await apiFailRes.json()) as { data: { action: string } }).data.action).toBe(
        'rejected_identity_unresolved',
      );
      expect(ragChatMock).toHaveBeenCalledTimes(1);
      expect(sentBodies).toHaveLength(1);

      // 9. Registered sender via @c.us still replies with @c.us
      const cusRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: {
            id: 'msg_cus_001',
            from: '6281200000001@c.us',
            body: 'Cek pesanan via c.us',
          },
        }),
      });
      expect(cusRes.status).toBe(200);
      expect(sentBodies).toHaveLength(2);
      expect(sentBodies[1]).toMatchObject({
        session: 'default',
        chatId: '6281200000001@c.us',
      });

      // Verify zero PII or secret leaks across all captured logs
      const allLogs = JSON.stringify([...logger.infos, ...logger.warns, ...logger.errors]);
      expect(allLogs).not.toContain('staging-waha-secret');
      expect(allLogs).not.toContain('hook-secret');
      expect(allLogs).not.toContain('6281200000001');
      expect(allLogs).not.toContain('6289999999999');
      expect(allLogs).not.toContain('10000000000001');
      expect(allLogs).not.toContain('10000000000077');
      expect(allLogs).not.toContain('10000000000088');
      expect(allLogs).not.toContain('10000000000091');
      expect(allLogs).not.toContain('10000000000092');
    });
  });

  describe('WhatsApp Markdown formatter (formatMarkdownForWhatsapp)', () => {
    it('converts headings, double-asterisk bold, inline code, bullets, links, and strikethrough to native WhatsApp syntax', () => {
      const input = [
        'Saya **Asisten Operasional Catering Si Kembar** siap membantu.',
        '',
        '### 📋 Fitur Utama',
        '- **Cek jadwal produksi** dapur',
        '* **Lihat status** `DRAFT` dan ~~dibatalkan~~',
        '  - Sub-catatan [Panduan](https://example.com/sop)',
        '---',
        'Catatan: total sisa **Rp2.977.000**.',
      ].join('\n');

      const formatted = formatMarkdownForWhatsapp(input);
      expect(formatted).toBe(
        [
          'Saya *Asisten Operasional Catering Si Kembar* siap membantu.',
          '',
          '*📋 Fitur Utama*',
          '• *Cek jadwal produksi* dapur',
          '• *Lihat status* DRAFT dan ~dibatalkan~',
          '  • Sub-catatan Panduan (https://example.com/sop)',
          '',
          'Catatan: total sisa *Rp2.977.000*.',
        ].join('\n'),
      );
      expect(formatted).not.toContain('**');
      expect(formatted).not.toContain('###');
      expect(formatted).not.toContain('`');
    });

    it('converts 2-column Markdown tables into compact WhatsApp key-value bullets', () => {
      const input = [
        'Berikut estimasi kebutuhan bahan baku untuk **100 box Ayam Goreng Lengkuas**:',
        '',
        '| Bahan | Kebutuhan |',
        '|---|---|',
        '| Ayam Potong | 12,5 kg |',
        '| Beras Putih | 15 kg |',
        '| Tahu Putih | 10 pack (100 butir) |',
      ].join('\n');

      const formatted = formatMarkdownForWhatsapp(input);
      expect(formatted).toBe(
        [
          'Berikut estimasi kebutuhan bahan baku untuk *100 box Ayam Goreng Lengkuas*:',
          '',
          '• *Ayam Potong*: 12,5 kg',
          '• *Beras Putih*: 15 kg',
          '• *Tahu Putih*: 10 pack (100 butir)',
        ].join('\n'),
      );
      expect(formatted).not.toContain('|---|');
    });

    it('converts multi-column order and invoice tables into scannable numbered WhatsApp cards', () => {
      const input = [
        'Berikut tagihan yang belum lunas:',
        '',
        '**🔴 Belum dibayar (UNPAID)**',
        '',
        '| Invoice | Pesanan | Pemesan | Tanggal Acara | Total | Sisa Tagihan |',
        '|---|---|---|---|---|---|',
        '| INV-20261125-003 | ORD-20261125-003 | Ibu Siti (Warga Kotagede) | 2026-11-28 | Rp840.000 | Rp840.000 |',
        '| INV-202601-A05E | ORD-202601-279C | Hendra Wijaya | 2026-01-29 | Rp650.000 | Rp650.000 |',
        '',
        '### 📋 Pesanan terbaru (2 data)',
        '| Kode | Pemesan | Tanggal Acara | Porsi | Menu | Status |',
        '|---|---|---|---|---|---|',
        '| ORD-20261125-001 | Bu Rina | 2026-11-25, 09:30 | 100 | Nasi Box Ayam Goreng Lengkuas | `IN_PREPARATION` |',
      ].join('\n');

      const formatted = formatMarkdownForWhatsapp(input);
      expect(formatted).toBe(
        [
          'Berikut tagihan yang belum lunas:',
          '',
          '*🔴 Belum dibayar (UNPAID)*',
          '',
          '1. *INV-20261125-003* - Ibu Siti (Warga Kotagede)',
          '   • Pesanan: ORD-20261125-003',
          '   • Tanggal Acara: 2026-11-28',
          '   • Total: Rp840.000',
          '   • Sisa Tagihan: Rp840.000',
          '',
          '2. *INV-202601-A05E* - Hendra Wijaya',
          '   • Pesanan: ORD-202601-279C',
          '   • Tanggal Acara: 2026-01-29',
          '   • Total: Rp650.000',
          '   • Sisa Tagihan: Rp650.000',
          '',
          '*📋 Pesanan terbaru (2 data)*',
          '',
          '1. *ORD-20261125-001* - Bu Rina',
          '   • Tanggal Acara: 2026-11-25, 09:30',
          '   • Porsi: 100',
          '   • Menu: Nasi Box Ayam Goreng Lengkuas',
          '   • Status: IN_PREPARATION',
        ].join('\n'),
      );
      expect(formatted).not.toContain('|');
      expect(formatted).not.toContain('**');
    });

    it('applies WhatsApp formatting automatically to outbound RAG replies in WahaIntegrationService while preserving raw ChatLog reply', async () => {
      const logger = createSilentLogger();
      const chatLogStore = new InMemoryWahaChatLogStore();
      const userDirectory = new InMemoryWahaUserDirectory([
        { userId: 'usr_admin_01', role: 'ADMIN', whatsappNumber: '6281200000001' },
      ]);
      const rawMarkdownReply = [
        '### 💳 Tagihan belum lunas',
        '| Invoice | Pemesan | Sisa |',
        '|---|---|---|',
        '| INV-20261125-001 | Bu Rina | **Rp1.000.000** |',
      ].join('\n');

      const sentTexts: string[] = [];
      const wahaClient: WahaOutboundPort = {
        sendTextMessage: vi.fn(async (input) => {
          sentTexts.push(input.text);
          return {
            status: 'SENT' as const,
            normalizedPhone: '6281200000001',
            attempts: 1,
            messageId: 'sent_fmt_1',
          };
        }),
        getSessionStatus: vi.fn(async () => ({
          connected: true,
          state: 'WORKING' as const,
          session: 'default',
        })),
      };

      const service = new WahaIntegrationService({
        wahaClient,
        userDirectory,
        chatLogStore,
        ragClient: {
          chat: vi.fn(async () => ({
            reply: rawMarkdownReply,
            isRelevant: true,
            toolsCalled: ['get_invoice_and_payment_status'],
            isFallback: false,
          })),
        },
        logger,
      });

      const result = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: {
            id: 'msg_fmt_001',
            from: '6281200000001@c.us',
            body: 'tagihan belum lunas',
          },
        },
        'req-fmt-1',
      );

      expect(result.action).toBe('replied');
      expect(sentTexts).toEqual([
        [
          '*💳 Tagihan belum lunas*',
          '',
          '1. *INV-20261125-001* - Bu Rina',
          '   • Sisa: *Rp1.000.000*',
        ].join('\n'),
      ]);
      expect(chatLogStore.listEntries()[0]?.assistantReply).toBe(rawMarkdownReply);
    });
  });

  describe('WAHA_BOT_DEBUG RAG debug footer (Style C)', () => {
    it('parses WAHA_BOT_DEBUG fail-closed (false by default)', () => {
      expect(parseWahaBotDebugFlag(undefined)).toBe(false);
      expect(parseWahaBotDebugFlag('')).toBe(false);
      expect(parseWahaBotDebugFlag('false')).toBe(false);
      expect(parseWahaBotDebugFlag('0')).toBe(false);
      expect(parseWahaBotDebugFlag('random')).toBe(false);
      expect(parseWahaBotDebugFlag('true')).toBe(true);
      expect(parseWahaBotDebugFlag(' TRUE ')).toBe(true);
      expect(parseWahaBotDebugFlag('1')).toBe(true);
      expect(parseWahaBotDebugFlag('yes')).toBe(true);
      expect(parseWahaBotDebugFlag('on')).toBe(true);
    });

    it('renders compact Style C debug footer for RAG Live, OOD Rejected, AI Fallback, and truncated sources', () => {
      expect(
        formatWahaDebugFooter({
          userRole: 'ADMIN',
          isRelevant: true,
          isFallback: false,
          toolsCalled: [
            'get_invoice_and_payment_status',
            'search_catering_knowledge',
            'get_invoice_and_payment_status',
          ],
          sources: [
            { source: 'postgresql:invoices', referenceId: 'INV-20261125-001' },
            { source: 'payment_policy.md', version: '1.0', validationStatus: 'verified' },
            { source: 'payment_policy.md', version: '1.0', validationStatus: 'verified' },
          ],
          latencyMs: 4820,
          requestId: '9a0d46da-3621-4752-8c29-ff8aa0f5dcea',
        }),
      ).toBe(
        [
          '──────────',
          '_🛠️ Debug RAG_',
          '• Tool: get_invoice_and_payment_status, search_catering_knowledge',
          '• Sumber: postgresql:invoices (INV-20261125-001), payment_policy.md (v1.0, verified)',
          '• Info: ADMIN · RAG Live · 4,8 dtk · #9a0d46da',
        ].join('\n'),
      );

      expect(
        formatWahaDebugFooter({
          userRole: 'STAFF',
          isRelevant: false,
          isFallback: false,
          toolsCalled: [],
          sources: [],
          latencyMs: 412,
          requestId: 'abcd1234-9999',
        }),
      ).toBe(
        [
          '──────────',
          '_🛠️ Debug RAG_',
          '• Tool: - (disaring AI-02, 0 panggilan LLM)',
          '• Sumber: -',
          '• Info: STAFF · OOD Rejected · 412 ms · #abcd1234',
        ].join('\n'),
      );

      const fallbackFooter = formatWahaDebugFooter({
        userRole: 'ADMIN',
        isRelevant: true,
        isFallback: true,
        fallbackErrorCode: 'AI_TIMEOUT',
        toolsCalled: [],
        sources: [
          { source: 's1.md' },
          { source: 's2.md' },
          { source: 's3.md' },
          { source: 's4.md' },
          { source: 's5.md' },
        ],
        latencyMs: 18000,
        requestId: 'timeout99',
      });
      expect(fallbackFooter).toContain('• Sumber: s1.md, s2.md, s3.md, s4.md (+1 lainnya)');
      expect(fallbackFooter).toContain(
        '• Info: ADMIN · Fallback (AI_TIMEOUT) · 18,0 dtk · #timeout9',
      );
    });

    it('appends debug footer to outbound WhatsApp reply only when WAHA_BOT_DEBUG=true and never pollutes ChatLog', async () => {
      const userDirectory = new InMemoryWahaUserDirectory([
        { userId: 'usr_admin_01', role: 'ADMIN', whatsappNumber: '6281200000001' },
      ]);

      const ragOutput = {
        reply: 'Minimal DP adalah **60%** dari total tagihan.',
        isRelevant: true,
        toolsCalled: ['search_catering_knowledge'],
        sources: [{ source: 'payment_policy.md', version: '1.0', validationStatus: 'verified' }],
        isFallback: false,
      };

      // Case 1: WAHA_BOT_DEBUG=true -> debug footer appended to outbound message, ChatLog stays clean
      const debugSentTexts: string[] = [];
      const debugChatLog = new InMemoryWahaChatLogStore();
      const debugOrigin = await startServer(
        {
          NODE_ENV: 'test',
          WAHA_WEBHOOK_SECRET: 'hook-secret',
          WAHA_BOT_DEBUG: 'true',
        },
        {
          whatsapp: {
            userDirectory,
            chatLogStore: debugChatLog,
            ragClient: { chat: vi.fn(async () => ragOutput) },
            wahaClient: {
              sendTextMessage: vi.fn(async (input) => {
                debugSentTexts.push(input.text);
                return {
                  status: 'SENT' as const,
                  normalizedPhone: '6281200000001',
                  attempts: 1,
                  messageId: 'dbg_1',
                };
              }),
              getSessionStatus: vi.fn(async () => ({
                connected: true,
                state: 'WORKING' as const,
                session: 'default',
              })),
            },
            logger: createSilentLogger(),
          },
        },
      );

      const debugRes = await fetch(`${debugOrigin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: { id: 'msg_dbg_on', from: '6281200000001@c.us', body: 'Aturan DP?' },
        }),
      });
      expect(debugRes.status).toBe(200);
      expect(debugSentTexts).toHaveLength(1);
      expect(debugSentTexts[0]).toContain('Minimal DP adalah *60%* dari total tagihan.');
      expect(debugSentTexts[0]).toContain('_🛠️ Debug RAG_');
      expect(debugSentTexts[0]).toContain('• Tool: search_catering_knowledge');
      expect(debugSentTexts[0]).toContain('• Sumber: payment_policy.md (v1.0, verified)');
      expect(debugSentTexts[0]).toContain('ADMIN · RAG Live');
      // ChatLog must store raw reply without debug footer
      expect(debugChatLog.listEntries()[0]?.assistantReply).toBe(ragOutput.reply);
      expect(debugChatLog.listEntries()[0]?.assistantReply).not.toContain('Debug RAG');

      // Case 2: WAHA_BOT_DEBUG=false -> clean reply without debug footer
      const cleanSentTexts: string[] = [];
      const cleanOrigin = await startServer(
        {
          NODE_ENV: 'test',
          WAHA_WEBHOOK_SECRET: 'hook-secret',
          WAHA_BOT_DEBUG: 'false',
        },
        {
          whatsapp: {
            userDirectory,
            chatLogStore: new InMemoryWahaChatLogStore(),
            ragClient: { chat: vi.fn(async () => ragOutput) },
            wahaClient: {
              sendTextMessage: vi.fn(async (input) => {
                cleanSentTexts.push(input.text);
                return {
                  status: 'SENT' as const,
                  normalizedPhone: '6281200000001',
                  attempts: 1,
                  messageId: 'clean_1',
                };
              }),
              getSessionStatus: vi.fn(async () => ({
                connected: true,
                state: 'WORKING' as const,
                session: 'default',
              })),
            },
            logger: createSilentLogger(),
          },
        },
      );

      const cleanRes = await fetch(`${cleanOrigin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WAHA-Token': 'hook-secret' },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: { id: 'msg_dbg_off', from: '6281200000001@c.us', body: 'Aturan DP?' },
        }),
      });
      expect(cleanRes.status).toBe(200);
      expect(cleanSentTexts).toEqual(['Minimal DP adalah *60%* dari total tagihan.']);
    });

    it('never leaks WAHA_BOT_DEBUG tool/source footer to EXTERNAL customers even when enabled', async () => {
      const sentTexts: string[] = [];
      const agentClient: WahaAgentClientPort = {
        agentChat: vi.fn(async () => ({
          reply: 'Harga paket **Nasi Box** mulai Rp25.000.',
          conversation_id: 'wa_ext_1',
          route: 'knowledge_agent' as const,
          status: 'answered' as const,
          agent_id: 'knowledge_agent' as const,
          intent_prediction: {
            intent: 'product_inquiry' as const,
            confidence: 0.95,
            needs_clarification: false,
            model_version: 'intent_v2.2.0',
            top_k: [{ intent: 'product_inquiry' as const, probability: 0.95 }],
          },
          override_reason: null,
          selected_skills: ['menu-inquiry@1.0.0'],
          tools_called: ['get_menu_catalog'],
          sources: [
            {
              source: 'menus.md',
              category: 'menu',
              version: '1.0',
              validated_at: '2026-12-01',
              validation_status: 'validated',
            },
          ],
          is_fallback: false,
          tokens_used: 120,
          pending_confirmation: null,
          trace_id: 'trace-ext-debug',
        })),
      };
      const service = new WahaIntegrationService({
        wahaClient: {
          sendTextMessage: vi.fn(async (input) => {
            sentTexts.push(input.text);
            return {
              status: 'SENT' as const,
              normalizedPhone: '6281999888777',
              attempts: 1,
              messageId: 'ext_dbg_1',
            };
          }),
          getSessionStatus: vi.fn(async () => ({
            connected: true,
            state: 'WORKING' as const,
            session: 'default',
          })),
        },
        userDirectory: new InMemoryWahaUserDirectory([]),
        chatLogStore: new InMemoryWahaChatLogStore(),
        ragClient: { chat: vi.fn() },
        agentClient,
        aiV2Enabled: true,
        externalChatEnabled: true,
        debugFooterEnabled: true,
        logger: createSilentLogger(),
      });

      const res = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'ext_dbg_in_1', from: '6281999888777@c.us', body: 'Harga nasi box?' },
        },
        'req-ext-dbg',
      );
      expect(res.action).toBe('replied');
      expect(res.audience).toBe('EXTERNAL');
      expect(sentTexts).toEqual(['Harga paket *Nasi Box* mulai Rp25.000.']);
      expect(sentTexts[0]).not.toContain('get_menu_catalog');
      expect(sentTexts[0]).not.toContain('Debug RAG');
    });
  });

  describe('@lid identity resolution for AI V2 dual-chat & non-message webhooks', () => {
    it('resolves @lid for INTERNAL staff and EXTERNAL customers with TTL caching and fails closed when unresolved', async () => {
      const logger = createSilentLogger();
      const lookupCalls: string[] = [];
      let nowMs = 1_700_000_000_000;
      let failTransient = true;

      const sentMessages: Array<{ to: string; normalizedPhone?: string; text: string }> = [];
      const agentCalls: AgentChatRequest[] = [];

      const wahaClient: WahaOutboundPort = {
        sendTextMessage: vi.fn(async (input) => {
          sentMessages.push({
            to: input.to,
            ...(input.normalizedPhone ? { normalizedPhone: input.normalizedPhone } : {}),
            text: input.text,
          });
          return {
            status: 'SENT' as const,
            normalizedPhone: input.normalizedPhone ?? normalizeWhatsappNumber(input.to) ?? '',
            attempts: 1,
            messageId: `sent_${input.idempotencyKey}`,
          };
        }),
        getSessionStatus: vi.fn(async () => ({
          connected: true,
          state: 'WORKING' as const,
          session: 'default',
        })),
        resolveLid: vi.fn(async (input) => {
          lookupCalls.push(input.lid);
          if (input.lid === '275054067748924@lid') {
            return {
              status: 'resolved' as const,
              lid: input.lid,
              pn: '6281200000001@c.us',
              normalizedPhone: '6281200000001',
            };
          }
          if (input.lid === '333333333333333@lid') {
            return {
              status: 'resolved' as const,
              lid: input.lid,
              pn: '6289900000099@c.us',
              normalizedPhone: '6289900000099',
            };
          }
          if (input.lid === '444444444444444@lid') {
            if (failTransient) {
              failTransient = false;
              return { status: 'failed' as const, lid: input.lid, errorCode: 'WAHA_TIMEOUT' };
            }
            return {
              status: 'resolved' as const,
              lid: input.lid,
              pn: '6289900000099@c.us',
              normalizedPhone: '6289900000099',
            };
          }
          return { status: 'not_found' as const, lid: input.lid, errorCode: 'WAHA_LID_NOT_FOUND' };
        }),
      };

      const identityResolver = new WhatsappIdentityResolver({
        lidLookup: { resolveLid: (input) => wahaClient.resolveLid!(input) },
        ttlMs: 60_000,
        nowImpl: () => nowMs,
        logger,
      });

      const userDirectory = new InMemoryWahaUserDirectory(
        [{ userId: 'usr_admin_01', role: 'ADMIN', whatsappNumber: '6281200000001' }],
        [{ customerId: 'cust_01', name: 'Budi', phone: '6289900000099' }],
      );
      const chatLogStore = new InMemoryWahaChatLogStore();
      const ragClient: WahaRagClientPort = { chat: vi.fn() };
      const agentClient: WahaAgentClientPort = {
        agentChat: vi.fn(async (payload): Promise<AgentChatData> => {
          agentCalls.push(payload);
          const agent =
            payload.actor.audience === 'internal' ? 'operations_agent' : 'knowledge_agent';
          const intent =
            payload.actor.audience === 'internal' ? 'business_operations' : 'product_inquiry';
          return {
            reply: `Balasan ${payload.actor.audience}:${payload.actor.role}`,
            conversation_id: payload.conversation_id,
            route: agent,
            status: 'answered',
            agent_id: agent,
            intent_prediction: {
              intent,
              confidence: 0.95,
              needs_clarification: false,
              model_version: 'intent_v2.2.0',
              top_k: [{ intent, probability: 0.95 }],
            },
            override_reason: null,
            selected_skills: [],
            tools_called: [],
            sources: [],
            is_fallback: false,
            tokens_used: 50,
            pending_confirmation: null,
            trace_id: 'trace-lid-test',
          };
        }),
      };

      const service = new WahaIntegrationService({
        wahaClient,
        userDirectory,
        chatLogStore,
        ragClient,
        agentClient,
        identityResolver,
        aiV2Enabled: true,
        externalChatEnabled: true,
        logger,
      });

      // 1. @lid resolving to ADMIN -> INTERNAL route + reply sent to @lid chatId
      const adminRes = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'msg_lid_admin_1', from: '275054067748924@lid', body: 'Berapa omzet?' },
        },
        'req-lid-admin-1',
      );
      expect(adminRes).toMatchObject({
        action: 'replied',
        audience: 'INTERNAL',
        userId: 'usr_admin_01',
        userRole: 'ADMIN',
      });
      expect(sentMessages[0]).toEqual({
        to: '275054067748924@lid',
        normalizedPhone: '6281200000001',
        text: 'Balasan internal:ADMIN',
      });

      // 2. Second message from same @lid within TTL hits cache
      await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'msg_lid_admin_2', from: '275054067748924@lid', body: 'Jadwal besok?' },
        },
        'req-lid-admin-2',
      );
      expect(lookupCalls.filter((l) => l === '275054067748924@lid')).toHaveLength(1);

      // 3. @lid resolving to external customer -> EXTERNAL CUSTOMER with verified_phone
      const customerRes = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'msg_lid_ext_1', from: '333333333333333@lid', body: 'Ada ayam lengkuas?' },
        },
        'req-lid-ext-1',
      );
      expect(customerRes).toMatchObject({
        action: 'replied',
        audience: 'EXTERNAL',
        userRole: 'CUSTOMER',
      });
      expect(agentCalls.at(-1)?.actor).toMatchObject({
        audience: 'external',
        role: 'CUSTOMER',
        verified_phone: '6289900000099',
      });
      expect(sentMessages.at(-1)).toEqual({
        to: '333333333333333@lid',
        normalizedPhone: '6289900000099',
        text: 'Balasan external:CUSTOMER',
      });

      // 4. Transient lookup failure does NOT mark messageId processed -> retry succeeds
      const failedOnce = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'msg_lid_retry_1', from: '444444444444444@lid', body: 'Halo' },
        },
        'req-lid-retry-1',
      );
      expect(failedOnce.action).toBe('rejected_identity_unresolved');

      const retryOk = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'msg_lid_retry_1', from: '444444444444444@lid', body: 'Halo' },
        },
        'req-lid-retry-2',
      );
      expect(retryOk.action).toBe('replied');

      // 5. Permanent not_found fails closed without AI or WAHA send
      const countBefore = agentCalls.length;
      const missingRes = await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'msg_lid_missing', from: '555555555555555@lid', body: 'Siapa ini' },
        },
        'req-lid-missing',
      );
      expect(missingRes.action).toBe('rejected_identity_unresolved');
      expect(agentCalls.length).toBe(countBefore);

      // 6. Advance clock past TTL -> cache expires
      nowMs += 65_000;
      await service.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'msg_lid_admin_3', from: '275054067748924@lid', body: 'Cek lagi' },
        },
        'req-lid-admin-3',
      );
      expect(lookupCalls.filter((l) => l === '275054067748924@lid')).toHaveLength(2);
    });
  });

  describe('AI V2 Debug Footer (Agent, Intent, Skill, Tool, Sumber)', () => {
    it('formats AI V2 debug footer with agent display name, intent+confidence, skills, tools, sources, and audience', () => {
      const footer = formatWahaDebugFooter({
        aiVersion: 'v2',
        audience: 'INTERNAL',
        userRole: 'ADMIN',
        aiStatus: 'completed',
        agentId: 'transaction_agent',
        intent: 'transaction',
        confidence: 0.944,
        skillsUsed: ['price-estimation@1.0.0', 'order-consultation@1.0.0'],
        isRelevant: true,
        isFallback: false,
        toolsCalled: ['get_menu_catalog', 'calculate_order_estimate'],
        sources: [{ source: 'menus.md', version: '1.0', validationStatus: 'validated' }],
        latencyMs: 1420,
        requestId: 'a432f651-fa09',
      });

      expect(footer).toContain('_🛠️ Debug AI V2_');
      expect(footer).toContain('• Agent: Transaction Agent (transaction · 94%)');
      expect(footer).toContain('• Skill: price-estimation@1.0.0, order-consultation@1.0.0');
      expect(footer).toContain('• Tool: get_menu_catalog, calculate_order_estimate');
      expect(footer).toContain('• Sumber: menus.md (v1.0, validated)');
      expect(footer).toContain('• Info: INTERNAL (ADMIN) · AI V2 · 1,4 dtk · #a432f651');

      const rbacFooter = formatWahaDebugFooter({
        aiVersion: 'v2',
        audience: 'EXTERNAL',
        userRole: 'GUEST',
        aiStatus: 'access_denied',
        agentId: null,
        intent: 'business_operations',
        confidence: 0.91,
        skillsUsed: [],
        isRelevant: true,
        isFallback: false,
        toolsCalled: [],
        sources: [],
        latencyMs: 22,
        requestId: 'deny-1234',
      });
      expect(rbacFooter).toContain('• Agent: RBAC Guard (business_operations · 91%)');
      expect(rbacFooter).toContain('• Tool: - (ditolak RBAC, 0 panggilan tool)');
      expect(rbacFooter).toContain('• Info: EXTERNAL (GUEST) · Access Denied · 22 ms · #deny1234');
    });

    it('appends AI V2 debug footer for INTERNAL by default and only for EXTERNAL when debugIncludeExternal is enabled with sanitized sources', async () => {
      const sentTexts: string[] = [];
      const agentClient: WahaAgentClientPort = {
        agentChat: vi.fn(async (payload) => ({
          reply: 'Estimasi **100 box** Ayam Lengkuas adalah Rp2.500.000.',
          conversation_id: payload.conversation_id,
          route: 'transaction_agent' as const,
          status: 'completed' as const,
          agent_id: 'transaction_agent' as const,
          intent_prediction: {
            intent: 'transaction' as const,
            confidence: 0.96,
            top_candidates: [{ intent: 'transaction' as const, confidence: 0.96 }],
            needs_clarification: false,
            model_version: 'intent_v2.1.0',
          },
          override_reason: null,
          selected_skills: ['price-estimation@1.0.0'],
          tools_called: ['calculate_order_estimate'],
          sources: [
            {
              source: 'menus.md',
              category: 'menu',
              version: '1.0',
              validated_at: '2026-12-01',
              validation_status: 'validated',
            },
            {
              source: 'sop.md',
              category: 'sop',
              version: '1.0',
              validated_at: '2026-12-01',
              validation_status: 'validated',
            },
          ],
          is_fallback: false,
          tokens_used: 150,
          pending_confirmation: null,
          workflow: null,
          trace_id: 'trace-v2-debug',
        })),
      };

      const wahaClient: WahaOutboundPort = {
        sendTextMessage: vi.fn(async (input) => {
          sentTexts.push(input.text);
          return {
            status: 'SENT' as const,
            normalizedPhone: input.normalizedPhone ?? '6281200000001',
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

      const userDirectory = new InMemoryWahaUserDirectory([
        { userId: 'usr_admin_01', role: 'ADMIN', whatsappNumber: '6281200000001' },
      ]);

      // 1. INTERNAL with debugFooterEnabled=true -> receives _🛠️ Debug AI V2_
      const svcDefault = new WahaIntegrationService({
        wahaClient,
        userDirectory,
        chatLogStore: new InMemoryWahaChatLogStore(),
        ragClient: { chat: vi.fn() },
        agentClient,
        aiV2Enabled: true,
        externalChatEnabled: true,
        debugFooterEnabled: true,
        logger: createSilentLogger(),
      });

      await svcDefault.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'v2_dbg_int_1', from: '6281200000001@c.us', body: '100 box berapa?' },
        },
        'req-v2-int',
      );
      expect(sentTexts[0]).toContain('Estimasi *100 box* Ayam Lengkuas adalah Rp2.500.000.');
      expect(sentTexts[0]).toContain('_🛠️ Debug AI V2_');
      expect(sentTexts[0]).toContain('• Agent: Transaction Agent (transaction · 96%)');
      expect(sentTexts[0]).toContain('• Skill: price-estimation@1.0.0');
      expect(sentTexts[0]).toContain('• Tool: calculate_order_estimate');
      expect(sentTexts[0]).toContain('INTERNAL (ADMIN) · AI V2');

      // 2. EXTERNAL with debugIncludeExternal=true -> shows AI V2 debug footer with sanitized sources (no sop.md)
      const svcExtQa = new WahaIntegrationService({
        wahaClient,
        userDirectory,
        chatLogStore: new InMemoryWahaChatLogStore(),
        ragClient: { chat: vi.fn() },
        agentClient,
        aiV2Enabled: true,
        externalChatEnabled: true,
        debugFooterEnabled: true,
        debugIncludeExternal: true,
        logger: createSilentLogger(),
      });

      await svcExtQa.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'v2_dbg_ext_1', from: '6281999888777@c.us', body: '100 box berapa?' },
        },
        'req-v2-ext',
      );
      expect(sentTexts[1]).toContain('_🛠️ Debug AI V2_');
      expect(sentTexts[1]).toContain('• Agent: Transaction Agent (transaction · 96%)');
      expect(sentTexts[1]).toContain('EXTERNAL (GUEST) · AI V2');
      expect(sentTexts[1]).toContain('menus.md');
      expect(sentTexts[1]).not.toContain('sop.md');
    });

    it('P1-3 & P1-9: requires dedicated WAHA_WEBHOOK_SECRET in production and supports JWT ADMIN BearerAuth on /status', async () => {
      const now = new Date('2026-12-17T04:00:00.000Z');
      const users: UserRecord[] = [
        {
          id: 'usr_waha_admin',
          username: 'waha_admin',
          passwordHash: await hashPassword('AdminPass123!'),
          name: 'Owner WAHA',
          role: 'ADMIN',
          whatsappNumber: '6281200000001',
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'usr_waha_staff',
          username: 'waha_staff',
          passwordHash: await hashPassword('StaffPass123!'),
          name: 'Staff WAHA',
          role: 'STAFF',
          whatsappNumber: '6281200000002',
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      ];
      const authRepository: AuthRepository = {
        findByUsername: async (username) => users.find((u) => u.username === username) ?? null,
        findById: async (id) => users.find((u) => u.id === id) ?? null,
        createUser: async () => {
          throw new Error('Not used');
        },
        listUsers: async () => ({ items: users, total: users.length }),
      };
      const authService = new AuthService({
        repository: authRepository,
        tokenManager: new AuthTokenManager({
          envOverride: { AUTH_TOKEN_SECRET: 'waha-p1-jwt-test-secret-0123456789' },
        }),
      });
      const adminLogin = await authService.login({
        username: 'waha_admin',
        password: 'AdminPass123!',
      });
      const staffLogin = await authService.login({
        username: 'waha_staff',
        password: 'StaffPass123!',
      });

      const wahaClient: WahaOutboundPort = {
        sendTextMessage: vi.fn(),
        getSessionStatus: vi.fn(async () => ({
          connected: true,
          state: 'WORKING' as const,
          session: 'default',
        })),
      };

      const origin = await startServer(
        {
          NODE_ENV: 'production',
          BACKEND_API_KEY: 'waha-p1-prod-api-key-0123456789',
          WAHA_API_KEY: 'only-api-key-not-webhook-secret',
          WAHA_WEBHOOK_SECRET: '',
          AUTH_TOKEN_SECRET: 'waha-p1-jwt-test-secret-0123456789',
        },
        {
          authService,
          whatsapp: {
            wahaClient,
            userDirectory: new InMemoryWahaUserDirectory([]),
            chatLogStore: new InMemoryWahaChatLogStore(),
            ragClient: { chat: vi.fn() },
            logger: createSilentLogger(),
          },
        },
      );

      // P1-3: In production, webhook must reject with 503 when WAHA_WEBHOOK_SECRET is unset
      // (never silently fall back to WAHA_API_KEY).
      const webhookRes = await fetch(`${origin}/api/v1/integrations/whatsapp/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-WAHA-Token': 'only-api-key-not-webhook-secret',
        },
        body: JSON.stringify({
          event: 'message',
          session: 'default',
          payload: { id: 'prod_no_secret_1', from: '6281200000001@c.us', body: 'Halo' },
        }),
      });
      expect(webhookRes.status).toBe(503);

      // P1-9: JWT BearerAuth works for ADMIN (200) and blocks STAFF (403) on /status.
      const adminRes = await fetch(`${origin}/api/v1/integrations/whatsapp/status`, {
        headers: {
          'X-API-Key': 'waha-p1-prod-api-key-0123456789',
          Authorization: `Bearer ${adminLogin.token}`,
        },
      });
      expect(adminRes.status).toBe(200);

      const staffRes = await fetch(`${origin}/api/v1/integrations/whatsapp/status`, {
        headers: {
          'X-API-Key': 'waha-p1-prod-api-key-0123456789',
          Authorization: `Bearer ${staffLogin.token}`,
        },
      });
      expect(staffRes.status).toBe(403);
    });

    it('sends sendSeen, startTyping, and stopTyping around AI processing and never fails reply if presence fails', async () => {
      const order: string[] = [];
      const presenceUrls: string[] = [];

      const client = new WahaHttpClient({
        baseUrl: 'http://waha:3000',
        apiKey: 'secret-key',
        logger: createSilentLogger(),
        fetchImpl: async (input) => {
          presenceUrls.push(String(input));
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
      });
      await client.sendSeen({ to: '275054067748924@lid', session: 'default' });
      await client.startTyping({ to: '275054067748924@lid', session: 'default' });
      await client.stopTyping({ to: '275054067748924@lid', session: 'default' });
      expect(presenceUrls).toEqual([
        'http://waha:3000/api/sendSeen',
        'http://waha:3000/api/startTyping',
        'http://waha:3000/api/stopTyping',
      ]);

      const wahaClient: WahaOutboundPort = {
        sendSeen: vi.fn(async () => {
          order.push('sendSeen');
        }),
        startTyping: vi.fn(async () => {
          order.push('startTyping');
        }),
        stopTyping: vi.fn(async () => {
          order.push('stopTyping');
          throw new Error('transient typing error');
        }),
        sendTextMessage: vi.fn(async (input) => {
          order.push('sendTextMessage');
          return {
            status: 'SENT' as const,
            normalizedPhone: input.normalizedPhone ?? '6281999888777',
            attempts: 1,
            messageId: 'typing_msg_1',
          };
        }),
        getSessionStatus: vi.fn(async () => ({
          connected: true,
          state: 'WORKING' as const,
          session: 'default',
        })),
      };

      const agentClient: WahaAgentClientPort = {
        agentChat: vi.fn(async (payload) => {
          order.push('agentChat');
          return {
            reply: 'Halo Kak, siap dibantu!',
            conversation_id: payload.conversation_id,
            route: 'knowledge_agent' as const,
            status: 'completed' as const,
            agent_id: 'knowledge_agent' as const,
            intent_prediction: {
              intent: 'product_inquiry' as const,
              confidence: 0.92,
              top_candidates: [{ intent: 'product_inquiry' as const, confidence: 0.92 }],
              needs_clarification: false,
              model_version: 'intent_v2.1.0',
            },
            override_reason: null,
            selected_skills: [],
            tools_called: [],
            sources: [],
            is_fallback: false,
            tokens_used: 40,
            pending_confirmation: null,
            workflow: null,
            trace_id: 'trace-typing',
          };
        }),
      };

      const svc = new WahaIntegrationService({
        wahaClient,
        userDirectory: new InMemoryWahaUserDirectory([]),
        chatLogStore: new InMemoryWahaChatLogStore(),
        ragClient: { chat: vi.fn() },
        agentClient,
        aiV2Enabled: true,
        externalChatEnabled: true,
        typingRefreshMs: 0,
        logger: createSilentLogger(),
      });

      const res = await svc.handleInboundWebhook(
        {
          event: 'message',
          session: 'default',
          payload: { id: 'typing_1', from: '6281999888777@c.us', body: 'Ada menu nasi box?' },
        },
        'req-typing-1',
      );
      expect(res.action).toBe('replied');
      expect(order).toEqual([
        'sendSeen',
        'startTyping',
        'agentChat',
        'stopTyping',
        'sendTextMessage',
      ]);
    });
  });
});
