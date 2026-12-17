import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';

const ROOT_ENV_PATH = fileURLToPath(new URL('../.env', import.meta.url));
const DOCS_KEYS = ['DOCS_ENABLED', 'DOCS_USERNAME', 'DOCS_PASSWORD'];
const SMTP_KEYS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'];
const AI_KEYS = [
  'BACKEND_API_URL',
  'CHROMA_COLLECTION_NAME',
  'CHROMA_MAX_DISTANCE',
  'RAG_TIMEOUT_SECONDS',
  'LLM_API_KEY',
  'LLM_BASE_URL',
  'LLM_MODEL',
  'EMBEDDING_MODEL',
  'EMBEDDING_BASE_URL',
  'EMBEDDING_API_KEY',
  'MODAL_SLM_BASE_URL',
  'MODAL_API_KEY',
  'MODAL_SLM_MODEL',
  'MODAL_SLM_FALLBACK_MODEL',
  'MODAL_TIMEOUT_SECONDS',
  'MODAL_MAX_TOKENS',
  'MODAL_DISABLE_THINKING',
  'AI_V2_ENABLED',
  'AI_V2_PROMPT_VERSION',
  'AI_V2_GENERATION_PROFILE',
];
const SERVICE_KEYS = {
  web: ['API_BASE_URL', 'NEXT_PUBLIC_APP_NAME', 'BACKEND_API_KEY'],
  api: [
    'API_HOST',
    'API_PORT',
    'DATABASE_URL',
    'AI_SERVICE_URL',
    'WAHA_BASE_URL',
    'WAHA_API_KEY',
    'WAHA_WEBHOOK_SECRET',
    'WAHA_SESSION_NAME',
    'WAHA_WHITELIST_NUMBERS',
    'WAHA_BOT_DEBUG',
    'WAHA_BOT_DEBUG_INCLUDE_EXTERNAL',
    'INTERNAL_SERVICE_SECRET',
    'BACKEND_API_KEY',
    'AUTH_TOKEN_SECRET',
    'AUTH_TOKEN_TTL_SECONDS',
    'CORS_ALLOWED_ORIGINS',
    'AI_V2_ENABLED',
    'AI_V2_COMPLAINT_WRITES_ENABLED',
    'WAHA_EXTERNAL_CHAT_ENABLED',
    ...SMTP_KEYS,
    ...DOCS_KEYS,
  ],
  ai: ['AI_HOST', 'AI_PORT', 'CHROMA_URL', 'INTERNAL_SERVICE_SECRET', ...AI_KEYS, ...DOCS_KEYS],
  worker: ['WORKER_HOST', 'WORKER_PORT', 'INTERNAL_SERVICE_SECRET', 'API_BASE_URL', ...SMTP_KEYS],
};
const MODES = new Set(['dev', 'build', 'start']);
const SYSTEM_KEYS = new Set([
  'PATH',
  'PATHEXT',
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'TEMP',
  'TMP',
  'TMPDIR',
  'HOME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'PROGRAMDATA',
  'LANG',
  'TERM',
  'COLORTERM',
  'FORCE_COLOR',
  'NO_COLOR',
  'CI',
  'NODE_OPTIONS',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
]);
const LISTENERS = {
  api: { prefix: 'API', port: 3001 },
  ai: { prefix: 'AI', port: 8001 },
  worker: { prefix: 'WORKER', port: 3002 },
};

export function readBackendEnvironment(file = ROOT_ENV_PATH) {
  try {
    return parseEnv(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw new Error('Cannot read the root backend .env file.', { cause: error });
  }
}

export function createServiceEnvironment(service, mode, fileValues = {}, inherited = process.env) {
  if (!Object.hasOwn(SERVICE_KEYS, service) || !MODES.has(mode)) {
    throw new Error('Unsupported service or launch mode.');
  }
  const system = Object.fromEntries(
    Object.entries(inherited).filter(([key, value]) => {
      const name = key.toUpperCase();
      return (
        typeof value === 'string' &&
        (SYSTEM_KEYS.has(name) ||
          name.startsWith('LC_') ||
          (service === 'ai' && name.startsWith('UV_')) ||
          (service === 'web' && name.startsWith('NEXT_PUBLIC_')))
      );
    }),
  );
  const scoped = Object.fromEntries(
    SERVICE_KEYS[service].flatMap((key) => {
      const value = inherited[key] ?? (service === 'web' ? undefined : fileValues[key]);
      return typeof value === 'string' ? [[key, value]] : [];
    }),
  );
  const production = mode !== 'dev';
  return {
    ...system,
    ...scoped,
    NODE_ENV: production ? 'production' : 'development',
    ...(service === 'ai' ? { APP_ENV: production ? 'production' : 'development' } : {}),
    ...(service === 'api' || service === 'web' ? { NEXT_TELEMETRY_DISABLED: '1' } : {}),
  };
}

export function readServiceListener(service, environment) {
  const listener = LISTENERS[service];
  if (!listener) throw new Error('Unsupported listener service.');
  const hostKey = `${listener.prefix}_HOST`;
  const portKey = `${listener.prefix}_PORT`;
  const host = (environment[hostKey] ?? '127.0.0.1').trim();
  const rawPort = (environment[portKey] ?? String(listener.port)).trim();
  const port = Number(rawPort);
  if (!host) throw new Error(`${hostKey} must not be blank.`);
  if (!/^[0-9]+$/.test(rawPort) || !Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${portKey} must be an integer from 1 to 65535.`);
  }
  return { host, port };
}
