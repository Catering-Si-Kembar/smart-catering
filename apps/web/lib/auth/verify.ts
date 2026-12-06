import type { ApiSuccess, PublicUser } from '@smart-catering/types';
import { resolveServerApiBaseUrl } from '../api/server';

export type ServerSessionResult =
  | Readonly<{ status: 'authenticated'; user: PublicUser }>
  | Readonly<{ status: 'unauthenticated' }>
  | Readonly<{ status: 'api_unavailable'; detail: string }>;

export type VerifySessionTokenOptions = Readonly<{
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}>;

const DEFAULT_ME_TIMEOUT_MS = 5_000;

function isValidPublicUser(value: unknown): value is PublicUser {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.username === 'string' &&
    typeof candidate.name === 'string' &&
    (candidate.role === 'ADMIN' || candidate.role === 'STAFF') &&
    typeof candidate.isActive === 'boolean'
  );
}

export async function verifySessionTokenWithApi(
  token: string | null | undefined,
  options: VerifySessionTokenOptions = {},
): Promise<ServerSessionResult> {
  const trimmedToken = token?.trim();
  if (!trimmedToken) {
    return { status: 'unauthenticated' };
  }

  const baseUrl = options.fetchImpl
    ? (options.baseUrl ?? 'http://127.0.0.1:3001').replace(/\/+$/, '')
    : (options.baseUrl ?? resolveServerApiBaseUrl()).replace(/\/+$/, '');
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_ME_TIMEOUT_MS;

  try {
    const response = await fetchFn(`${baseUrl}/api/v1/auth/me`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${trimmedToken}`,
        'X-Request-Id': crypto.randomUUID(),
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (response.status === 401 || response.status === 403) {
      return { status: 'unauthenticated' };
    }

    if (!response.ok) {
      return {
        status: 'api_unavailable',
        detail: `Server autentikasi merespons dengan status HTTP ${response.status}.`,
      };
    }

    const body = (await response.json()) as Partial<ApiSuccess<PublicUser>>;
    if (!body || !isValidPublicUser(body.data) || !body.data.isActive) {
      return { status: 'unauthenticated' };
    }

    return { status: 'authenticated', user: body.data };
  } catch {
    return {
      status: 'api_unavailable',
      detail: 'Layanan backend belum dapat dihubungi untuk memverifikasi sesi Anda.',
    };
  }
}
