import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  createServiceEnvironment,
  readBackendEnvironment,
  readServiceListener,
} from './service-environment.mjs';

const backendValues = Object.freeze({
  DATABASE_URL: 'postgresql://private-db',
  DOCS_PASSWORD: 'private-docs-password',
  DOCS_USERNAME: 'private-docs-user',
  DOCS_ENABLED: 'true',
  WAHA_API_KEY: 'private-whatsapp-key',
  WAHA_WEBHOOK_SECRET: 'private-waha-webhook-secret',
  WAHA_SESSION_NAME: 'default',
  WAHA_WHITELIST_NUMBERS: '6281200000001:ADMIN',
  WAHA_BOT_DEBUG: 'true',
  CHROMA_URL: 'http://private-chroma:8000',
  BACKEND_API_URL: 'http://private-api:3001',
  CHROMA_COLLECTION_NAME: 'catering_knowledge',
  CHROMA_MAX_DISTANCE: '0.55',
  RAG_TIMEOUT_SECONDS: '15',
  AI_SERVICE_URL: 'http://private-ai:8001',
  API_BASE_URL: 'http://must-not-reach-web',
  NEXT_PUBLIC_APP_NAME: 'must-not-reach-web',
  UNKNOWN_SECRET: 'private-unknown-value',
  API_PORT: '3101',
  AI_PORT: '8101',
  WORKER_PORT: '3102',
  INTERNAL_SERVICE_SECRET: 'private-internal-secret',
  BACKEND_API_KEY: 'private-backend-api-key',
  AUTH_TOKEN_SECRET: 'private-auth-token-secret',
  AUTH_TOKEN_TTL_SECONDS: '3600',
  CORS_ALLOWED_ORIGINS: 'https://smart-catering.vercel.app',
  LLM_API_KEY: 'private-llm-key',
  LLM_BASE_URL: 'https://api.openai.com/v1',
  LLM_MODEL: 'gpt-4o',
  EMBEDDING_MODEL: 'text-embedding-3-small',
  EMBEDDING_BASE_URL: 'https://api.openai.com/v1',
  EMBEDDING_API_KEY: 'private-embedding-key',
  MODAL_SLM_BASE_URL: 'https://modal.run/v1',
  MODAL_API_KEY: 'private-modal-key',
  MODAL_SLM_MODEL: 'qwen-2.5-7b',
  MODAL_SLM_FALLBACK_MODEL: 'qwen-2.5-3b-awq',
  MODAL_TIMEOUT_SECONDS: '18',
  MODAL_MAX_TOKENS: '1024',
  MODAL_DISABLE_THINKING: 'true',
  AI_V2_ENABLED: 'true',
  AI_V2_PROMPT_VERSION: '2.0.0',
  AI_V2_GENERATION_PROFILE: 'auto',
  AI_V2_COMPLAINT_WRITES_ENABLED: 'false',
  WAHA_EXTERNAL_CHAT_ENABLED: 'false',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '587',
  SMTP_USER: 'user@example.com',
  SMTP_PASS: 'private-smtp-pass',
  SMTP_FROM: 'noreply@example.com',
});

const inherited = Object.freeze({
  PATH: '/runtime/bin',
  SystemRoot: 'C:\\Windows',
  HOSTNAME: 'shell-machine-name',
  PORT: '9999',
  DATABASE_URL: 'postgresql://injected-db',
  DOCS_PASSWORD: 'injected-docs-password',
  WAHA_API_KEY: 'injected-whatsapp-key',
  UNRELATED_SECRET: 'injected-unrelated-secret',
  API_BASE_URL: 'http://frontend-api:3101',
  NEXT_PUBLIC_APP_NAME: 'Frontend name',
  UV_CACHE_DIR: '/uv-cache',
  INTERNAL_SERVICE_SECRET: 'injected-internal-secret',
  BACKEND_API_KEY: 'injected-backend-api-key',
  AUTH_TOKEN_SECRET: 'injected-auth-token-secret',
  LLM_API_KEY: 'injected-llm-key',
  MODAL_API_KEY: 'injected-modal-key',
  SMTP_PASS: 'injected-smtp-pass',
});

describe('service environment ownership', () => {
  test('frontend cannot receive backend file values or inherited backend secrets', () => {
    const environment = createServiceEnvironment('web', 'dev', backendValues, inherited);
    expect(environment.API_BASE_URL).toBe('http://frontend-api:3101');
    expect(environment.NEXT_PUBLIC_APP_NAME).toBe('Frontend name');
    expect(environment.BACKEND_API_KEY).toBe('injected-backend-api-key');
    for (const key of [
      'DATABASE_URL',
      'DOCS_PASSWORD',
      'WAHA_API_KEY',
      'WAHA_WEBHOOK_SECRET',
      'WAHA_WHITELIST_NUMBERS',
      'WAHA_BOT_DEBUG',
      'CHROMA_URL',
      'UNKNOWN_SECRET',
      'UNRELATED_SECRET',
      'UV_CACHE_DIR',
      'PORT',
      'HOSTNAME',
      'INTERNAL_SERVICE_SECRET',
      'AUTH_TOKEN_SECRET',
      'AUTH_TOKEN_TTL_SECONDS',
      'LLM_API_KEY',
      'MODAL_API_KEY',
      'SMTP_PASS',
      'SMTP_HOST',
      'CORS_ALLOWED_ORIGINS',
    ]) {
      expect(environment).not.toHaveProperty(key);
    }
    const rootOnly = createServiceEnvironment('web', 'dev', backendValues, {});
    expect(rootOnly).not.toHaveProperty('API_BASE_URL');
    expect(rootOnly).not.toHaveProperty('NEXT_PUBLIC_APP_NAME');
    expect(rootOnly).not.toHaveProperty('BACKEND_API_KEY');
  });

  test('worker receives listener, internal auth, reminder target and SMTP configuration without AI/DB credentials', () => {
    const environment = createServiceEnvironment('worker', 'start', backendValues, inherited);
    expect(environment.WORKER_PORT).toBe('3102');
    expect(environment.NODE_ENV).toBe('production');
    expect(environment.INTERNAL_SERVICE_SECRET).toBe('injected-internal-secret');
    expect(environment.API_BASE_URL).toBe('http://frontend-api:3101');
    expect(environment.SMTP_PASS).toBe('injected-smtp-pass');
    expect(environment.SMTP_HOST).toBe('smtp.example.com');
    for (const key of [
      'DATABASE_URL',
      'DOCS_PASSWORD',
      'DOCS_USERNAME',
      'DOCS_ENABLED',
      'WAHA_API_KEY',
      'WAHA_BOT_DEBUG',
      'AI_SERVICE_URL',
      'CHROMA_URL',
      'BACKEND_API_KEY',
      'AUTH_TOKEN_SECRET',
      'AUTH_TOKEN_TTL_SECONDS',
      'LLM_API_KEY',
      'LLM_BASE_URL',
      'LLM_MODEL',
      'EMBEDDING_MODEL',
      'EMBEDDING_BASE_URL',
      'EMBEDDING_API_KEY',
      'CHROMA_MAX_DISTANCE',
      'MODAL_SLM_BASE_URL',
      'MODAL_API_KEY',
      'MODAL_SLM_MODEL',
      'MODAL_SLM_FALLBACK_MODEL',
      'MODAL_TIMEOUT_SECONDS',
      'MODAL_MAX_TOKENS',
      'MODAL_DISABLE_THINKING',
      'UNKNOWN_SECRET',
      'UNRELATED_SECRET',
      'UV_CACHE_DIR',
      'CORS_ALLOWED_ORIGINS',
    ]) {
      expect(environment).not.toHaveProperty(key);
    }
  });

  test('API uses process overrides without receiving AI-only or arbitrary secrets', () => {
    const environment = createServiceEnvironment('api', 'dev', backendValues, inherited);
    expect(environment.DATABASE_URL).toBe('postgresql://injected-db');
    expect(environment.DOCS_PASSWORD).toBe('injected-docs-password');
    expect(environment.WAHA_API_KEY).toBe('injected-whatsapp-key');
    expect(environment.WAHA_WEBHOOK_SECRET).toBe('private-waha-webhook-secret');
    expect(environment.WAHA_SESSION_NAME).toBe('default');
    expect(environment.WAHA_WHITELIST_NUMBERS).toBe('6281200000001:ADMIN');
    expect(environment.WAHA_BOT_DEBUG).toBe('true');
    expect(environment.API_PORT).toBe('3101');
    expect(environment.NODE_ENV).toBe('development');
    expect(environment.INTERNAL_SERVICE_SECRET).toBe('injected-internal-secret');
    expect(environment.BACKEND_API_KEY).toBe('injected-backend-api-key');
    expect(environment.AUTH_TOKEN_SECRET).toBe('injected-auth-token-secret');
    expect(environment.AUTH_TOKEN_TTL_SECONDS).toBe('3600');
    expect(environment.CORS_ALLOWED_ORIGINS).toBe('https://smart-catering.vercel.app');
    expect(environment.SMTP_PASS).toBe('injected-smtp-pass');
    expect(environment.SMTP_HOST).toBe('smtp.example.com');
    expect(environment.AI_V2_ENABLED).toBe('true');
    expect(environment.AI_V2_COMPLAINT_WRITES_ENABLED).toBe('false');
    expect(environment.WAHA_EXTERNAL_CHAT_ENABLED).toBe('false');
    for (const key of [
      'AI_V2_PROMPT_VERSION',
      'AI_V2_GENERATION_PROFILE',
      'CHROMA_URL',
      'WORKER_PORT',
      'LLM_API_KEY',
      'LLM_BASE_URL',
      'LLM_MODEL',
      'EMBEDDING_MODEL',
      'EMBEDDING_BASE_URL',
      'EMBEDDING_API_KEY',
      'CHROMA_MAX_DISTANCE',
      'MODAL_SLM_BASE_URL',
      'MODAL_API_KEY',
      'MODAL_SLM_MODEL',
      'MODAL_SLM_FALLBACK_MODEL',
      'MODAL_TIMEOUT_SECONDS',
      'MODAL_MAX_TOKENS',
      'MODAL_DISABLE_THINKING',
      'UNKNOWN_SECRET',
      'UNRELATED_SECRET',
      'UV_CACHE_DIR',
      'PORT',
      'HOSTNAME',
    ]) {
      expect(environment).not.toHaveProperty(key);
    }
  });

  test('AI receives Chroma and uv settings without Node API secrets', () => {
    const environment = createServiceEnvironment('ai', 'start', backendValues, inherited);
    expect(environment.CHROMA_URL).toBe('http://private-chroma:8000');
    expect(environment.BACKEND_API_URL).toBe('http://private-api:3001');
    expect(environment.CHROMA_COLLECTION_NAME).toBe('catering_knowledge');
    expect(environment.CHROMA_MAX_DISTANCE).toBe('0.55');
    expect(environment.RAG_TIMEOUT_SECONDS).toBe('15');
    expect(environment.DOCS_PASSWORD).toBe('injected-docs-password');
    expect(environment.APP_ENV).toBe('production');
    expect(environment.AI_PORT).toBe('8101');
    expect(environment.UV_CACHE_DIR).toBe('/uv-cache');
    expect(environment.INTERNAL_SERVICE_SECRET).toBe('injected-internal-secret');
    expect(environment.LLM_API_KEY).toBe('injected-llm-key');
    expect(environment.LLM_MODEL).toBe('gpt-4o');
    expect(environment.EMBEDDING_MODEL).toBe('text-embedding-3-small');
    expect(environment.EMBEDDING_BASE_URL).toBe('https://api.openai.com/v1');
    expect(environment.EMBEDDING_API_KEY).toBe('private-embedding-key');
    expect(environment.MODAL_API_KEY).toBe('injected-modal-key');
    expect(environment.MODAL_SLM_MODEL).toBe('qwen-2.5-7b');
    expect(environment.MODAL_SLM_FALLBACK_MODEL).toBe('qwen-2.5-3b-awq');
    expect(environment.MODAL_TIMEOUT_SECONDS).toBe('18');
    expect(environment.MODAL_MAX_TOKENS).toBe('1024');
    expect(environment.MODAL_DISABLE_THINKING).toBe('true');
    expect(environment.AI_V2_ENABLED).toBe('true');
    expect(environment.AI_V2_PROMPT_VERSION).toBe('2.0.0');
    expect(environment.AI_V2_GENERATION_PROFILE).toBe('auto');
    for (const key of [
      'DATABASE_URL',
      'WAHA_API_KEY',
      'WAHA_BOT_DEBUG',
      'AI_SERVICE_URL',
      'BACKEND_API_KEY',
      'AUTH_TOKEN_SECRET',
      'AUTH_TOKEN_TTL_SECONDS',
      'SMTP_HOST',
      'SMTP_PORT',
      'SMTP_USER',
      'SMTP_PASS',
      'SMTP_FROM',
      'UNKNOWN_SECRET',
      'UNRELATED_SECRET',
      'API_BASE_URL',
      'CORS_ALLOWED_ORIGINS',
    ]) {
      expect(environment).not.toHaveProperty(key);
    }
  });

  test('preserves required OS variables without mutating its input objects', () => {
    const environment = createServiceEnvironment('api', 'build', backendValues, inherited);
    expect(environment.PATH).toBe('/runtime/bin');
    expect(environment.SystemRoot).toBe('C:\\Windows');
    expect(environment.NODE_ENV).toBe('production');
    expect(backendValues.DOCS_PASSWORD).toBe('private-docs-password');
    expect(inherited.DOCS_PASSWORD).toBe('injected-docs-password');
    expect(inherited.HOSTNAME).toBe('shell-machine-name');
  });

  test('allows an explicitly empty injected setting to override the file', () => {
    expect(
      createServiceEnvironment('api', 'dev', backendValues, { DOCS_ENABLED: '' }).DOCS_ENABLED,
    ).toBe('');
  });

  test.each([
    ['unknown', 'dev'],
    ['api', 'unknown'],
  ])('rejects unsupported service or mode %s/%s', (service, mode) => {
    expect(() => createServiceEnvironment(service, mode, {}, {})).toThrow();
  });
});

describe('backend dotenv reading', () => {
  test('reads quoted secrets literally without expanding another variable', () => {
    const directory = mkdtempSync(join(tmpdir(), 'smart-catering-env-'));
    try {
      const file = join(directory, '.env');
      writeFileSync(
        file,
        'DATABASE_URL="private-value"\nDOCS_PASSWORD="${DATABASE_URL}"\nDOCS_ENABLED=\n',
      );
      const environment = readBackendEnvironment(file);
      expect(environment.DOCS_PASSWORD).toBe('${DATABASE_URL}');
      expect(environment.DOCS_ENABLED).toBe('');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test('missing root dotenv does not block injected container configuration', () => {
    const directory = mkdtempSync(join(tmpdir(), 'smart-catering-env-'));
    try {
      const environment = createServiceEnvironment(
        'api',
        'start',
        readBackendEnvironment(join(directory, '.env')),
        { DATABASE_URL: 'postgresql://container-db' },
      );
      expect(environment.DATABASE_URL).toBe('postgresql://container-db');
      expect(environment.NODE_ENV).toBe('production');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test('does not silently ignore an unreadable non-file source', () => {
    const directory = mkdtempSync(join(tmpdir(), 'smart-catering-env-'));
    try {
      const invalidSource = join(directory, '.env');
      mkdirSync(invalidSource);
      expect(() => readBackendEnvironment(invalidSource)).toThrow();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('service listener configuration', () => {
  test.each([
    ['api', 3001],
    ['ai', 8001],
    ['worker', 3002],
  ])('uses an independent default listener for %s', (service, port) => {
    expect(readServiceListener(service, {})).toEqual({ host: '127.0.0.1', port });
  });

  test('reads distinct API/AI ports and never uses inherited generic PORT/HOSTNAME', () => {
    expect(
      readServiceListener('api', {
        API_HOST: ' localhost ',
        API_PORT: '3101',
        PORT: '9999',
        HOSTNAME: 'wrong-host',
      }),
    ).toEqual({ host: 'localhost', port: 3101 });
    expect(readServiceListener('ai', { AI_HOST: '127.0.0.2', AI_PORT: '8101' })).toEqual({
      host: '127.0.0.2',
      port: 8101,
    });
  });

  test.each(['0', '65536', '1.5', '1e3', '0x100', '', 'not-a-port'])(
    'rejects invalid port %s without echoing configuration',
    (port) => {
      expect(() => readServiceListener('api', { API_PORT: port })).toThrow(/API_PORT/);
    },
  );

  test('accepts TCP boundary ports', () => {
    expect(readServiceListener('worker', { WORKER_PORT: '1' }).port).toBe(1);
    expect(readServiceListener('ai', { AI_PORT: '65535' }).port).toBe(65535);
  });

  test('rejects an explicitly blank host', () => {
    expect(() => readServiceListener('worker', { WORKER_HOST: '  ' })).toThrow(/WORKER_HOST/);
  });
});
