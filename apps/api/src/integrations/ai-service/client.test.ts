import { describe, expect, it } from 'vitest';
import { ApiHttpError } from '../../lib/errors.js';
import { CANONICAL_UUID_REGEX } from '../../lib/request-context.js';
import {
  ACTOR_ID_HEADER,
  ACTOR_ROLE_HEADER,
  AiServiceClient,
  DEFAULT_AI_SERVICE_URL,
  INTERNAL_TOKEN_HEADER,
  createAiServiceClient,
} from './index.js';

type CapturedCall = {
  url: string;
  init: RequestInit;
  headers: Record<string, string>;
};

function makeStubFetch(responder: (call: CapturedCall) => Response | Promise<Response>): {
  fetchImpl: typeof fetch;
  calls: CapturedCall[];
} {
  const calls: CapturedCall[] = [];
  const fetchImpl: typeof fetch = async (input, init = {}) => {
    const rawHeaders = init.headers as Record<string, string> | undefined;
    const headers = Object.fromEntries(
      Object.entries(rawHeaders ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]),
    );
    const captured: CapturedCall = {
      url: String(input),
      init,
      headers,
    };
    calls.push(captured);
    return responder(captured);
  };
  return { fetchImpl, calls };
}

function jsonEnvelope(data: unknown, status = 200): Response {
  return new Response(
    JSON.stringify({
      data,
      meta: { requestId: '0192f0c8-7b3a-7000-8000-000000000099' },
    }),
    {
      status,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

describe('AiServiceClient internal integration bridge (Express -> FastAPI)', () => {
  it('validates AI_SERVICE_URL configuration and defaults to localhost:8001', () => {
    const defaultClient = createAiServiceClient({ env: {} });
    expect(defaultClient.baseUrl).toBe(DEFAULT_AI_SERVICE_URL);

    const trimmedClient = new AiServiceClient({
      env: { AI_SERVICE_URL: 'http://ai-service:8001///' },
    });
    expect(trimmedClient.baseUrl).toBe('http://ai-service:8001');

    expect(() => createAiServiceClient({ baseUrl: 'not-a-valid-url' })).toThrow(
      'AI_SERVICE_URL must be a valid HTTP or HTTPS URL.',
    );
    expect(() => createAiServiceClient({ baseUrl: 'ftp://ai-service:8001' })).toThrow(
      'AI_SERVICE_URL must use http: or https: protocol.',
    );
  });

  it('calls relevance, sentiment, chroma, RAG, insight, and forecast endpoints with internal auth headers', async () => {
    const secret = 'internal-shared-secret-value-xyz';
    const requestId = 'b4b3cfc5-5a7e-4d0a-9c6f-740078c5158b';
    const { fetchImpl, calls } = makeStubFetch(({ url }) => {
      if (url.endsWith('/api/v1/health')) {
        return jsonEnvelope({ status: 'ok', service: 'ai-service' });
      }
      if (url.endsWith('/api/v1/ml/predict-relevance')) {
        return jsonEnvelope({
          text: 'Paket nasi box 100 porsi',
          label: 'relevant',
          is_relevant: true,
          confidence: 0.96,
          model_version: 'relevance_lr_v1.0',
        });
      }
      if (url.endsWith('/api/v1/ml/relevance/metadata')) {
        return jsonEnvelope({
          modelName: 'relevance_classifier',
          version: '1.0.0',
          algorithm: 'LogisticRegression',
          classes: ['relevant', 'out_of_domain'],
          metrics: { f1Score: 0.98, accuracy: 0.97 },
          isSynthetic: true,
        });
      }
      if (url.endsWith('/api/v1/ml/predict-sentiment')) {
        return jsonEnvelope({
          text: 'Ayam bakar enak sekali!',
          sentiment: 'positive',
          score: 0.95,
          probabilities: { positive: 0.95, negative: 0.05 },
          needsAttention: false,
        });
      }
      if (url.endsWith('/api/v1/ml/predict-sentiment/batch')) {
        return jsonEnvelope([
          { id: 'rev_1', sentiment: 'negative', score: 0.88, needsAttention: true },
        ]);
      }
      if (url.endsWith('/api/v1/chroma/query')) {
        return jsonEnvelope({ query: 'aturan DP', total_hits: 0, results: [] });
      }
      if (url.endsWith('/api/v1/chroma/ingest')) {
        return jsonEnvelope({
          collection_name: 'catering_knowledge',
          files_processed: 4,
          chunks_upserted: 16,
          total_chunks: 16,
          idempotent: true,
        });
      }
      if (url.endsWith('/api/v1/rag/chat')) {
        return jsonEnvelope({
          reply: 'Minimal DP adalah 60%.',
          is_relevant: true,
          tools_called: ['search_catering_knowledge'],
          sources: [],
          tokens_used: 120,
          is_fallback: false,
        });
      }
      if (url.endsWith('/api/v1/insight/generate')) {
        return jsonEnvelope({
          period: 'November 2026',
          executive_summary: 'Tercatat 38 pesanan.',
          key_highlights: ['34 pesanan selesai.'],
          operational_recommendations: ['Tagih 4 invoice H-1.'],
          model_used: 'Qwen/Qwen2.5-7B-Instruct',
          latency_ms: 1450,
          is_fallback: false,
        });
      }
      if (url.endsWith('/api/v1/ml/forecast/demand')) {
        return jsonEnvelope({
          modelName: 'MovingAverageBaseline',
          modelVersion: '1.0.0',
          isSyntheticTrained: true,
          dataDisclaimer: 'Estimasi simulasi.',
          menuTotals: [{ menuId: 'menu_1', totalPredictedPortions: 350 }],
          dailyForecast: [{ date: '2026-12-01', menuId: 'menu_1', predictedPortions: 50 }],
        });
      }
      return jsonEnvelope({
        modelName: 'MovingAverageBaseline',
        modelVersion: '1.0.0',
        isSyntheticTrained: true,
        dataDisclaimer: 'Estimasi simulasi.',
        metrics: [{ model: 'MovingAverage', mae: 4.2, rmse: 5.5, wape: 0.12 }],
      });
    });

    const client = createAiServiceClient({
      baseUrl: 'http://ai-service:8001',
      internalServiceSecret: secret,
      fetchImpl,
    });

    expect((await client.checkHealth({ requestId })).service).toBe('ai-service');
    expect(
      (
        await client.predictRelevance(
          { text: 'Paket nasi box 100 porsi' },
          { request: { requestId, instance: '/chat' } },
        )
      ).is_relevant,
    ).toBe(true);
    expect((await client.getRelevanceMetadata()).isSynthetic).toBe(true);
    expect((await client.predictSentiment({ text: 'Ayam bakar enak sekali!' })).sentiment).toBe(
      'positive',
    );
    expect(
      (
        await client.predictSentimentBatch({
          items: [{ id: 'rev_1', text: 'Terlambat 1 jam dan dingin.' }],
        })
      )[0]?.needsAttention,
    ).toBe(true);
    expect(
      (await client.queryKnowledgeBase({ query: 'aturan DP', category: 'payment' })).total_hits,
    ).toBe(0);
    expect((await client.ingestKnowledgeBase()).idempotent).toBe(true);

    const ragRes = await client.ragChat({
      message: 'Berapa minimal DP?',
      conversation_id: 'conv_1',
      user_role: 'STAFF',
      user_id: 'usr_staff_1',
    });
    expect(ragRes.reply).toContain('60%');

    const insightRes = await client.generateBusinessInsight(
      {
        period: 'November 2026',
        metrics: {
          total_orders: 38,
          total_revenue: 24_500_000,
          completed_orders: 34,
          unpaid_invoices: 4,
        },
      },
      { actorRole: 'ADMIN', actorId: 'usr_admin_1' },
    );
    expect(insightRes.is_fallback).toBe(false);

    expect(
      (
        await client.forecastMenuDemand({
          horizonDays: 7,
          recentMenuOrders: [{ date: '2026-11-28', menuId: 'menu_1', portions: 50 }],
        })
      ).menuTotals[0]?.totalPredictedPortions,
    ).toBe(350);
    expect((await client.getForecastMetadata()).modelName).toBe('MovingAverageBaseline');

    expect(calls).toHaveLength(11);
    for (const c of calls) {
      expect(c.headers[INTERNAL_TOKEN_HEADER]).toBe(secret);
      expect(c.headers['x-request-id']).toMatch(CANONICAL_UUID_REGEX);
    }

    const ragCall = calls.find((c) => c.url.endsWith('/api/v1/rag/chat'))!;
    expect(ragCall.headers[ACTOR_ROLE_HEADER]).toBe('STAFF');
    expect(ragCall.headers[ACTOR_ID_HEADER]).toBe('usr_staff_1');

    const insightCall = calls.find((c) => c.url.endsWith('/api/v1/insight/generate'))!;
    expect(insightCall.headers[ACTOR_ROLE_HEADER]).toBe('ADMIN');
    expect(insightCall.headers[ACTOR_ID_HEADER]).toBe('usr_admin_1');
  });

  it('calls V2 intent prediction and metadata endpoints with internal auth headers', async () => {
    const secret = 'intent-internal-secret-for-tests-123456';
    const { fetchImpl, calls } = makeStubFetch(({ url }) => {
      if (url.endsWith('/api/v1/ml/predict-intent')) {
        return jsonEnvelope({
          intent: 'complaint',
          confidence: 0.91,
          top_candidates: [
            { intent: 'complaint', probability: 0.91 },
            { intent: 'transaction', probability: 0.06 },
            { intent: 'product_inquiry', probability: 0.02 },
          ],
          needs_clarification: false,
          model_version: 'intent_v2.0.0',
        });
      }
      return jsonEnvelope({
        modelName: 'intent_classifier_v2',
        version: '2.0.0',
        modelVersion: 'intent_v2.0.0',
        algorithm: 'Word (1-2) + Char_wb (3-5) TF-IDF + LogisticRegression',
        classes: ['complaint', 'other'],
        confidenceThreshold: 0.55,
        marginThreshold: 0.2,
        datasetVersion: '2.0.0',
        isSynthetic: true,
        backend: 'portable_json',
        evaluation: {
          status: 'validation_only_pending_frozen_challenge',
          cvMacroF1: 0.84,
          validationMacroF1: 0.88,
          validationAccuracy: 0.89,
          testMacroF1: null,
          challengeMacroF1: null,
        },
        comparison: [],
      });
    });
    const client = createAiServiceClient({
      baseUrl: 'http://ai-service:8001',
      internalServiceSecret: secret,
      fetchImpl,
    });

    const prediction = await client.predictIntent({ text: 'Nasi pesanan saya basi' });
    expect(prediction.intent).toBe('complaint');
    expect(prediction.top_candidates).toHaveLength(3);
    expect(prediction.needs_clarification).toBe(false);

    const metadata = await client.getIntentMetadata();
    expect(metadata.evaluation.testMacroF1).toBeNull();
    expect(metadata.confidenceThreshold).toBe(0.55);

    expect(calls.map((call) => [call.init.method, new URL(call.url).pathname])).toEqual([
      ['POST', '/api/v1/ml/predict-intent'],
      ['GET', '/api/v1/ml/intent/metadata'],
    ]);
    for (const call of calls) {
      expect(call.headers[INTERNAL_TOKEN_HEADER]).toBe(secret);
    }
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ text: 'Nasi pesanan saya basi' });
  });

  it('enforces fail-closed ADMIN role guard locally before calling generateBusinessInsight', async () => {
    const { fetchImpl, calls } = makeStubFetch(() => jsonEnvelope({}));
    const client = createAiServiceClient({ fetchImpl });
    const samplePayload = {
      period: 'November 2026',
      metrics: {
        total_orders: 10,
        total_revenue: 5_000_000,
        completed_orders: 9,
        unpaid_invoices: 1,
      },
    };

    await expect(
      client.generateBusinessInsight(samplePayload, { actorRole: 'STAFF' }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(client.generateBusinessInsight(samplePayload)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      client.generateBusinessInsight(samplePayload, { actorId: 'usr_1' }),
    ).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(0);
  });

  it.each([
    { upstreamStatus: 401, expectedStatus: 502 },
    { upstreamStatus: 403, expectedStatus: 403 },
    { upstreamStatus: 404, expectedStatus: 404 },
    { upstreamStatus: 422, expectedStatus: 422 },
    { upstreamStatus: 429, expectedStatus: 429 },
    { upstreamStatus: 500, expectedStatus: 502 },
    { upstreamStatus: 503, expectedStatus: 503 },
    { upstreamStatus: 504, expectedStatus: 504 },
  ])(
    'maps upstream HTTP $upstreamStatus safely to ApiHttpError $expectedStatus without leaking secrets',
    async ({ upstreamStatus, expectedStatus }) => {
      const secret = 'must-never-leak-token-999';
      const { fetchImpl } = makeStubFetch(
        () =>
          new Response(
            JSON.stringify({
              type: 'about:blank',
              title: 'Problem',
              status: upstreamStatus,
              detail: `Failure involving ${secret}`,
            }),
            { status: upstreamStatus, headers: { 'Content-Type': 'application/problem+json' } },
          ),
      );

      const client = createAiServiceClient({
        internalServiceSecret: secret,
        fetchImpl,
      });

      let caught: unknown;
      try {
        await client.predictRelevance({ text: 'Tes menu nasi box' });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(ApiHttpError);
      const apiErr = caught as ApiHttpError;
      expect(apiErr.status).toBe(expectedStatus);
      expect(apiErr.detail).not.toContain(secret);
    },
  );

  it('maps timeout, network outage, malformed JSON, and missing data envelope cleanly', async () => {
    const timeoutError = new Error('The operation was aborted due to timeout');
    timeoutError.name = 'TimeoutError';

    const timeoutClient = createAiServiceClient({
      fetchImpl: async () => {
        throw timeoutError;
      },
    });
    await expect(timeoutClient.checkHealth()).rejects.toMatchObject({ status: 504 });

    const networkClient = createAiServiceClient({
      fetchImpl: async () => {
        throw new TypeError('fetch failed: ECONNREFUSED');
      },
    });
    await expect(networkClient.checkHealth()).rejects.toMatchObject({ status: 503 });

    const badJsonClient = createAiServiceClient({
      fetchImpl: async () => new Response('not-json', { status: 200 }),
    });
    await expect(badJsonClient.checkHealth()).rejects.toMatchObject({ status: 502 });

    const missingEnvelopeClient = createAiServiceClient({
      fetchImpl: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    });
    await expect(missingEnvelopeClient.checkHealth()).rejects.toMatchObject({ status: 502 });
  });

  it('calls POST /api/v1/agents/chat with trusted actor context, internal token, and request ID', async () => {
    const secret = 'internal-v2-secret-token';
    const requestId = '9c0f3c91-5984-47f4-99f3-21b05d402901';
    const { fetchImpl, calls } = makeStubFetch(() =>
      jsonEnvelope({
        reply: 'Estimasi 100 porsi Nasi Box mulai Rp 2.500.000.',
        route: 'transaction_agent',
        agent_id: 'transaction_agent',
        status: 'completed',
        intent_prediction: {
          intent: 'transaction',
          confidence: 0.94,
          top_candidates: [{ intent: 'transaction', probability: 0.94 }],
          needs_clarification: false,
          model_version: 'intent_v2.1.0',
        },
        override_reason: null,
        selected_skills: ['order-consultation@1.0.0'],
        allowed_tools: ['estimate_order_price', 'search_menu_catalog'],
        tools_called: ['estimate_order_price'],
        sources: [],
        pending_confirmation: null,
        tokens_used: 180,
        is_fallback: false,
        trace_id: 'trace-abc-123',
      }),
    );

    const client = createAiServiceClient({
      baseUrl: 'http://ai-service:8001',
      internalServiceSecret: secret,
      fetchImpl,
    });

    const data = await client.agentChat(
      {
        message: 'Estimasi 100 nasi box',
        conversation_id: 'ext_session_01',
        actor: {
          audience: 'external',
          role: 'GUEST',
          channel: 'web',
          principal_id: null,
          verified_phone: null,
          permissions: [],
        },
        history: [],
        active_workflow: null,
      },
      { requestId },
    );

    expect(data.agent_id).toBe('transaction_agent');
    expect(data.intent_prediction?.intent).toBe('transaction');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://ai-service:8001/api/v1/agents/chat');
    expect(calls[0]?.headers[INTERNAL_TOKEN_HEADER]).toBe(secret);
    expect(calls[0]?.headers['x-request-id']).toBe(requestId);
    expect(calls[0]?.headers[ACTOR_ROLE_HEADER]).toBe('GUEST');
    expect(calls[0]?.headers[ACTOR_ID_HEADER]).toBeUndefined();
  });
});
