import axios, { type AxiosInstance } from 'axios';

export const BACKEND_API_KEY_HEADER = 'X-API-Key';

const FORBIDDEN_VERCEL_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '[::1]',
  'api',
  'ai-service',
  'postgres',
  'chroma',
  'waha',
  'worker',
]);

const IPV4_HOST_REGEX = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function isVercelDeploymentEnv(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const vercelEnv = env.VERCEL_ENV?.trim();
  if (vercelEnv === 'development') {
    return false;
  }
  const vercelFlag = env.VERCEL?.trim();
  return vercelFlag === '1' || vercelEnv === 'production' || vercelEnv === 'preview';
}

export function resolveServerApiBaseUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  if (typeof window !== 'undefined') {
    throw new Error('resolveServerApiBaseUrl must only be called on the server');
  }

  const vercelHosted = isVercelDeploymentEnv(env);
  const rawUrl = env.API_BASE_URL?.trim();

  if (!rawUrl) {
    if (vercelHosted) {
      throw new Error('API_BASE_URL must be explicitly configured on Vercel deployments.');
    }
    return 'http://127.0.0.1:3001';
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('API_BASE_URL must be a valid HTTP or HTTPS URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('API_BASE_URL must use http: or https: protocol.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('API_BASE_URL must not embed URL credentials.');
  }

  if (vercelHosted) {
    if (parsed.protocol !== 'https:') {
      throw new Error('API_BASE_URL on Vercel must use https: protocol.');
    }

    const hostname = parsed.hostname.toLowerCase();
    if (
      FORBIDDEN_VERCEL_HOSTS.has(hostname) ||
      IPV4_HOST_REGEX.test(hostname) ||
      !hostname.includes('.')
    ) {
      throw new Error(
        'API_BASE_URL on Vercel must point to a public HTTPS domain, not loopback, raw IP, or internal container host.',
      );
    }
  }

  return rawUrl.replace(/\/+$/, '');
}

export function resolveServerBackendApiKey(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  if (typeof window !== 'undefined') {
    throw new Error('resolveServerBackendApiKey must only be called on the server');
  }

  const rawKey = env.BACKEND_API_KEY;
  if (rawKey !== undefined && hasControlCharacters(rawKey)) {
    throw new Error('BACKEND_API_KEY must not contain control characters or line breaks.');
  }

  const trimmedKey = rawKey?.trim() ?? '';
  if (trimmedKey.length === 0) {
    if (isVercelDeploymentEnv(env)) {
      throw new Error('BACKEND_API_KEY must be explicitly configured on Vercel deployments.');
    }
    return undefined;
  }

  if (/\s/.test(trimmedKey)) {
    throw new Error('BACKEND_API_KEY must not contain whitespace.');
  }

  return trimmedKey;
}

export function createServerApiClient(
  requestId?: string | null,
  env: Record<string, string | undefined> = process.env,
): AxiosInstance {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  const trimmedRequestId = requestId?.trim();
  if (trimmedRequestId) {
    headers['X-Request-Id'] = trimmedRequestId;
  }

  const backendApiKey = resolveServerBackendApiKey(env);
  if (backendApiKey) {
    headers[BACKEND_API_KEY_HEADER] = backendApiKey;
  }

  return axios.create({
    baseURL: resolveServerApiBaseUrl(env),
    timeout: 10_000,
    headers,
  });
}
