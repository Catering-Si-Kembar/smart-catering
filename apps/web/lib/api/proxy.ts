import { NextResponse } from 'next/server';
import type { ApiSuccess, BffAuthSession, ProblemDetails, PublicUser } from '@smart-catering/types';
import {
  BACKEND_API_KEY_HEADER,
  resolveServerApiBaseUrl,
  resolveServerBackendApiKey,
} from './server';
import {
  createClearedSessionCookieOptions,
  createSessionCookieOptions,
  isSecureCookieRequest,
  readSessionTokenFromRequest,
} from '../auth/session';

const DEFAULT_PROXY_TIMEOUT_MS = 15_000;
const LONG_PROXY_TIMEOUT_MS = 40_000;
const LONG_TIMEOUT_PATH_PREFIXES = [
  'analytics/insights',
  'analytics/report',
  'analytics/upload',
  'chat/messages',
  'chat/internal/messages',
  'chat/external/messages',
] as const;

export function resolveProxyTimeoutMs(relativePath: string): number {
  const normalized = relativePath.toLowerCase();
  if (
    LONG_TIMEOUT_PATH_PREFIXES.some(
      (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
    )
  ) {
    return LONG_PROXY_TIMEOUT_MS;
  }
  return DEFAULT_PROXY_TIMEOUT_MS;
}
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

const STRIPPED_REQUEST_HEADERS = new Set([
  'authorization',
  'connection',
  'content-length',
  'cookie',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-api-key',
  'x-client-ip',
  'x-internal-token',
]);

const FORWARDED_RESPONSE_HEADERS = [
  'allow',
  'content-disposition',
  'content-type',
  'location',
] as const;

export type BffProxyOptions = Readonly<{
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
}>;

type UpstreamAuthLoginPayload = ApiSuccess<
  BffAuthSession & {
    token?: string;
  }
>;

function resolveRequestId(request: Pick<Request, 'headers'>): string {
  const incoming = request.headers.get('x-request-id')?.trim();
  if (incoming && UUID_PATTERN.test(incoming)) {
    return incoming.toLowerCase();
  }
  return crypto.randomUUID();
}

export function validateProxyPathSegments(segments: readonly string[] | undefined): string | null {
  if (!segments || segments.length === 0) {
    return null;
  }

  const normalized: string[] = [];
  for (const segment of segments) {
    const trimmed = segment.trim();
    if (
      trimmed.length === 0 ||
      trimmed === '.' ||
      trimmed === '..' ||
      trimmed.includes('/') ||
      trimmed.includes('\\') ||
      trimmed.includes('?') ||
      trimmed.includes('#') ||
      CONTROL_CHAR_PATTERN.test(trimmed)
    ) {
      return null;
    }
    normalized.push(trimmed);
  }

  return normalized.join('/');
}

function buildProblemResponse(
  status: number,
  title: string,
  detail: string,
  instance: string,
  requestId: string,
): NextResponse {
  const problem: ProblemDetails = {
    type: 'about:blank',
    title,
    status,
    detail,
    instance,
    requestId,
  };

  return NextResponse.json(problem, {
    status,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'application/problem+json; charset=utf-8',
      'x-request-id': requestId,
    },
  });
}

const CLIENT_IP_PATTERN = /^[0-9a-fA-F:.]{3,64}$/;

function isPrivateOrLoopbackIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  return (
    lower === '::1' ||
    lower === '::ffff:127.0.0.1' ||
    lower.startsWith('127.') ||
    lower.startsWith('10.') ||
    lower.startsWith('192.168.') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80:') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)
  );
}

function extractClientIp(request: Pick<Request, 'headers'>): string | null {
  // Prefer edge-set headers that upstream proxies overwrite (cannot be spoofed by clients).
  for (const headerName of ['x-vercel-forwarded-for', 'cf-connecting-ip', 'x-real-ip']) {
    const candidate = request.headers.get(headerName)?.split(',')[0]?.trim();
    if (candidate && CLIENT_IP_PATTERN.test(candidate)) {
      return candidate;
    }
  }

  // Fallback to X-Forwarded-For: walk right-to-left skipping internal proxy hops so a spoofed
  // leftmost X-Forwarded-For header cannot bypass downstream rate limits.
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const hops = forwardedFor
      .split(',')
      .map((part) => part.trim())
      .filter((part) => CLIENT_IP_PATTERN.test(part));
    for (let idx = hops.length - 1; idx >= 0; idx -= 1) {
      const hop = hops[idx];
      if (hop && !isPrivateOrLoopbackIp(hop)) {
        return hop;
      }
    }
    if (hops.length > 0 && hops[0]) {
      return hops[0];
    }
  }
  return null;
}

function isExternalPublicChatPath(relativePath: string): boolean {
  return relativePath === 'chat/external/messages' || relativePath.startsWith('chat/external/');
}

function buildForwardedHeaders(
  request: Request,
  requestId: string,
  sessionToken: string | null,
  backendApiKey?: string,
  clientIp?: string | null,
): Headers {
  const headers = new Headers();

  request.headers.forEach((value, key) => {
    const lowerKey = key.toLowerCase();
    if (STRIPPED_REQUEST_HEADERS.has(lowerKey) || lowerKey.startsWith('x-forwarded-')) {
      return;
    }
    headers.set(key, value);
  });

  headers.set('x-request-id', requestId);
  if (!headers.has('accept')) {
    headers.set('accept', 'application/json');
  }
  if (sessionToken) {
    headers.set('authorization', `Bearer ${sessionToken}`);
  }
  if (backendApiKey) {
    headers.set(BACKEND_API_KEY_HEADER, backendApiKey);
  }
  if (clientIp) {
    headers.set('x-client-ip', clientIp);
  }

  return headers;
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.name === 'TimeoutError' || error.name === 'AbortError';
}

function isLoginPayload(payload: unknown): payload is UpstreamAuthLoginPayload {
  if (typeof payload !== 'object' || payload === null) {
    return false;
  }
  const candidate = payload as { data?: unknown };
  if (typeof candidate.data !== 'object' || candidate.data === null) {
    return false;
  }
  const data = candidate.data as {
    token?: unknown;
    expiresIn?: unknown;
    expiresAt?: unknown;
    user?: PublicUser;
  };
  return (
    typeof data.token === 'string' &&
    data.token.length > 0 &&
    typeof data.user === 'object' &&
    data.user !== null
  );
}

export async function handleBffProxyRequest(
  request: Request,
  rawSegments: readonly string[] | undefined,
  options: BffProxyOptions = {},
): Promise<NextResponse> {
  const requestId = resolveRequestId(request);
  const relativePath = validateProxyPathSegments(rawSegments);

  if (!relativePath) {
    return buildProblemResponse(
      400,
      'Bad Request',
      'Jalur permintaan API tidak valid.',
      '/api/v1',
      requestId,
    );
  }

  const instancePath = `/api/v1/${relativePath}`;
  const env = options.env ?? process.env;
  const secureCookie = isSecureCookieRequest(request, env);

  let baseUrl: string;
  let backendApiKey: string | undefined;
  try {
    baseUrl = (options.baseUrl ?? resolveServerApiBaseUrl(env)).replace(/\/+$/, '');
    backendApiKey = resolveServerBackendApiKey(env);
  } catch {
    return buildProblemResponse(
      503,
      'Service Unavailable',
      'Konfigurasi alamat server API belum tersedia.',
      instancePath,
      requestId,
    );
  }

  const incomingUrl = new URL(request.url);
  const upstreamUrl = `${baseUrl}${instancePath}${incomingUrl.search}`;
  const method = request.method.toUpperCase();
  const isExternalChat = isExternalPublicChatPath(relativePath);
  // Defense in depth: never leak a staff session cookie into public external chat endpoints.
  const sessionToken = isExternalChat ? null : readSessionTokenFromRequest(request);
  const clientIp = isExternalChat ? extractClientIp(request) : null;
  const headers = buildForwardedHeaders(request, requestId, sessionToken, backendApiKey, clientIp);
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? resolveProxyTimeoutMs(relativePath);

  let requestBody: ArrayBuffer | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    const rawBody = await request.arrayBuffer();
    if (rawBody.byteLength > 0) {
      requestBody = rawBody;
    }
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetchFn(upstreamUrl, {
      method,
      headers,
      ...(requestBody !== undefined ? { body: requestBody } : {}),
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (isTimeoutError(error)) {
      return buildProblemResponse(
        504,
        'Gateway Timeout',
        'Layanan API tidak merespons tepat waktu. Silakan coba lagi.',
        instancePath,
        requestId,
      );
    }

    return buildProblemResponse(
      503,
      'Service Unavailable',
      'Layanan API backend sedang tidak dapat dijangkau.',
      instancePath,
      requestId,
    );
  }

  const responseRequestId = upstreamResponse.headers.get('x-request-id')?.trim() || requestId;
  const responseHeaders = new Headers();
  responseHeaders.set('cache-control', 'no-store');
  responseHeaders.set('x-request-id', responseRequestId);

  for (const headerName of FORWARDED_RESPONSE_HEADERS) {
    const headerValue = upstreamResponse.headers.get(headerName);
    if (headerValue) {
      responseHeaders.set(headerName, headerValue);
    }
  }

  const isAuthLogin = method === 'POST' && relativePath === 'auth/login';
  const isAuthLogout = method === 'POST' && relativePath === 'auth/logout';

  if (isAuthLogin && upstreamResponse.ok) {
    let parsed: unknown;
    try {
      parsed = await upstreamResponse.json();
    } catch {
      return buildProblemResponse(
        502,
        'Bad Gateway',
        'Respons autentikasi dari server API tidak valid.',
        instancePath,
        responseRequestId,
      );
    }

    if (!isLoginPayload(parsed)) {
      return buildProblemResponse(
        502,
        'Bad Gateway',
        'Format sesi autentikasi dari server API tidak lengkap.',
        instancePath,
        responseRequestId,
      );
    }

    const { token, tokenType, expiresIn, expiresAt, user } = parsed.data;
    const sanitizedBody: ApiSuccess<BffAuthSession> = {
      data: {
        tokenType: tokenType ?? 'Bearer',
        expiresIn,
        expiresAt,
        user,
      },
      meta: parsed.meta ?? { requestId: responseRequestId },
    };

    const nextResponse = NextResponse.json(sanitizedBody, {
      status: upstreamResponse.status,
      headers: responseHeaders,
    });
    nextResponse.cookies.set(createSessionCookieOptions(token ?? '', expiresIn, secureCookie));
    return nextResponse;
  }

  if (isAuthLogout) {
    if (upstreamResponse.status === 401) {
      const nextResponse = NextResponse.json(
        {
          data: { loggedOut: true },
          meta: { requestId: responseRequestId },
        },
        {
          status: 200,
          headers: responseHeaders,
        },
      );
      nextResponse.cookies.set(createClearedSessionCookieOptions(secureCookie));
      return nextResponse;
    }

    const bodyBuffer = await upstreamResponse.arrayBuffer();
    const nextResponse = new NextResponse(bodyBuffer, {
      status: upstreamResponse.status,
      headers: responseHeaders,
    });
    nextResponse.cookies.set(createClearedSessionCookieOptions(secureCookie));
    return nextResponse;
  }

  const bodyBuffer = method === 'HEAD' ? null : await upstreamResponse.arrayBuffer();
  const nextResponse = new NextResponse(bodyBuffer, {
    status: upstreamResponse.status,
    headers: responseHeaders,
  });

  if (upstreamResponse.status === 401 && !isAuthLogin && !isExternalChat) {
    nextResponse.cookies.set(createClearedSessionCookieOptions(secureCookie));
  }

  return nextResponse;
}
