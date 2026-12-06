import type { HealthResponse, ProblemDetails } from '@smart-catering/types';
import { createServerApiClient } from './server';

const CANONICAL_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const BFF_UNAVAILABLE_DETAIL =
  'Layanan operasional sedang tidak dapat dijangkau. Silakan coba beberapa saat lagi.';

export interface BffHealthData {
  readonly status: 'ok';
  readonly service: 'web';
  readonly upstream: {
    readonly api: 'ok';
  };
}

export interface BffHealthResponse {
  readonly data: BffHealthData;
  readonly meta: {
    readonly requestId: string;
  };
}

export interface BffHealthOptions {
  readonly env?: Record<string, string | undefined>;
  readonly instancePath?: string;
  readonly clientFactory?: typeof createServerApiClient;
}

export function normalizeBffRequestId(rawHeader?: string | null): string {
  const trimmed = rawHeader?.trim();
  if (trimmed && CANONICAL_UUID_REGEX.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return crypto.randomUUID();
}

function buildUnavailableResponse(
  requestId: string,
  instancePath: string,
  isHead: boolean,
): Response {
  const headers = new Headers({
    'Content-Type': 'application/problem+json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Request-Id': requestId,
  });

  if (isHead) {
    return new Response(null, { status: 503, headers });
  }

  const problem: ProblemDetails = {
    type: 'about:blank',
    title: 'Service Unavailable',
    status: 503,
    detail: BFF_UNAVAILABLE_DETAIL,
    instance: instancePath,
    requestId,
  };

  return new Response(JSON.stringify(problem), { status: 503, headers });
}

export async function handleBffHealthRequest(
  request: Request,
  options: BffHealthOptions = {},
): Promise<Response> {
  const instancePath = options.instancePath ?? '/api/health';
  const requestId = normalizeBffRequestId(request.headers.get('x-request-id'));
  const isHead = request.method.toUpperCase() === 'HEAD';
  const clientFactory = options.clientFactory ?? createServerApiClient;

  try {
    const client = clientFactory(requestId, options.env);
    const upstreamResponse = await client.get<HealthResponse>('/api/v1/health');

    if (upstreamResponse.status !== 200 || upstreamResponse.data?.data?.status !== 'ok') {
      return buildUnavailableResponse(requestId, instancePath, isHead);
    }

    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Request-Id': requestId,
    });

    if (isHead) {
      return new Response(null, { status: 200, headers });
    }

    const payload: BffHealthResponse = {
      data: {
        status: 'ok',
        service: 'web',
        upstream: {
          api: 'ok',
        },
      },
      meta: {
        requestId,
      },
    };

    return new Response(JSON.stringify(payload), { status: 200, headers });
  } catch {
    return buildUnavailableResponse(requestId, instancePath, isHead);
  }
}
