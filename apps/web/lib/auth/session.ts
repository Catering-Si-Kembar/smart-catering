export const AUTH_SESSION_COOKIE_NAME = 'sc_session';
export const DEFAULT_SESSION_MAX_AGE_SECONDS = 28_800;

export type SessionCookieOptions = Readonly<{
  name: string;
  value: string;
  httpOnly: true;
  sameSite: 'lax';
  path: '/';
  secure: boolean;
  maxAge: number;
}>;

export function isSecureCookieRequest(
  request: Pick<Request, 'url' | 'headers'>,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto === 'https') {
    return true;
  }
  if (forwardedProto === 'http') {
    return false;
  }

  try {
    const parsedUrl = new URL(request.url);
    if (parsedUrl.protocol === 'https:') {
      return true;
    }
    if (parsedUrl.hostname === '127.0.0.1' || parsedUrl.hostname === 'localhost') {
      return false;
    }
  } catch {
    // Fallback to environment flags below.
  }

  const vercelEnv = env.VERCEL_ENV?.trim();
  if (vercelEnv === 'production' || vercelEnv === 'preview') {
    return true;
  }

  return env.VERCEL?.trim() === '1';
}

export function readCookieFromHeader(
  cookieHeader: string | null,
  cookieName: string,
): string | null {
  if (!cookieHeader) {
    return null;
  }

  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const separatorIndex = pair.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }
    const name = pair.slice(0, separatorIndex).trim();
    if (name !== cookieName) {
      continue;
    }
    const rawValue = pair.slice(separatorIndex + 1).trim();
    if (!rawValue) {
      return null;
    }
    try {
      const decoded = decodeURIComponent(rawValue).trim();
      return decoded.length > 0 ? decoded : null;
    } catch {
      return rawValue;
    }
  }

  return null;
}

export function readSessionTokenFromRequest(request: Pick<Request, 'headers'>): string | null {
  return readCookieFromHeader(request.headers.get('cookie'), AUTH_SESSION_COOKIE_NAME);
}

export function createSessionCookieOptions(
  token: string,
  maxAgeSeconds: number,
  secure: boolean,
): SessionCookieOptions {
  const normalizedMaxAge =
    Number.isFinite(maxAgeSeconds) && maxAgeSeconds > 0
      ? Math.floor(maxAgeSeconds)
      : DEFAULT_SESSION_MAX_AGE_SECONDS;

  return {
    name: AUTH_SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure,
    maxAge: normalizedMaxAge,
  };
}

export function createClearedSessionCookieOptions(secure: boolean): SessionCookieOptions {
  return {
    name: AUTH_SESSION_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure,
    maxAge: 0,
  };
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function sanitizeNextPath(rawPath: string | null | undefined, fallback = '/'): string {
  if (typeof rawPath !== 'string') {
    return fallback;
  }
  // Reject ASCII control characters (e.g. /%09/example.com -> /\t/example.com) that browsers strip
  // during URL parsing and turn into protocol-relative external redirects (Q-03).
  if (hasControlChar(rawPath)) {
    return fallback;
  }
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  try {
    const resolved = new URL(trimmed, 'http://localhost.invalid');
    if (resolved.origin !== 'http://localhost.invalid' || !resolved.pathname.startsWith('/')) {
      return fallback;
    }
  } catch {
    return fallback;
  }
  if (trimmed === '/login' || trimmed.startsWith('/login?')) {
    return fallback;
  }
  return trimmed;
}
