import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  runVercelDeployCheck,
  scanWebSourceFile,
  validateNextConfig,
  validateVercelJson,
  validateWebEnvTemplate,
} from './check-vercel-deploy.mjs';

describe('Vercel monorepo & BFF preflight guard (OPS-03)', () => {
  it('passes against the real repository workspace with zero findings', () => {
    expect(runVercelDeployCheck()).toEqual([]);
  });

  it('validates apps/web/vercel.json structure and rejects unsafe overrides', () => {
    expect(validateVercelJson('{bad json')).toEqual([
      'apps/web/vercel.json must contain valid JSON.',
    ]);
    expect(validateVercelJson('[]')).toEqual(['apps/web/vercel.json root must be a JSON object.']);

    const badFindings = validateVercelJson(
      JSON.stringify({
        framework: 'vite',
        installCommand: 'npm install',
        buildCommand: 'npm run build',
        outputDirectory: 'out',
        crons: [],
        functions: {},
      }),
    );
    expect(badFindings.length).toBe(6);
  });

  it('validates Next.js security headers in next.config.ts', () => {
    const missingHeaders = validateNextConfig('export default { reactStrictMode: true };');
    expect(missingHeaders.length).toBeGreaterThanOrEqual(8);
  });

  it('enforces strict three-variable contract in apps/web/.env.example', () => {
    expect(
      validateWebEnvTemplate(
        'NEXT_PUBLIC_APP_NAME="Smart Catering"\nAPI_BASE_URL="http://localhost:3001"\nBACKEND_API_KEY=\n',
      ),
    ).toEqual([]);

    const leakedFindings = validateWebEnvTemplate(
      'NEXT_PUBLIC_API_BASE_URL="https://api.example.com"\nNEXT_PUBLIC_BACKEND_API_KEY="leaked"\nDATABASE_URL="postgresql://db"\n',
    );
    expect(leakedFindings).toContain(
      'apps/web/.env.example must not expose disallowed browser variable "NEXT_PUBLIC_API_BASE_URL".',
    );
    expect(leakedFindings).toContain(
      'apps/web/.env.example must not expose disallowed browser variable "NEXT_PUBLIC_BACKEND_API_KEY".',
    );
    expect(leakedFindings).toContain(
      'apps/web/.env.example must not declare backend/server variable "DATABASE_URL".',
    );
    expect(leakedFindings).toContain(
      'apps/web/.env.example missing required variable "NEXT_PUBLIC_APP_NAME".',
    );
    expect(leakedFindings).toContain(
      'apps/web/.env.example missing required variable "BACKEND_API_KEY".',
    );
  });

  it('detects forbidden NEXT_PUBLIC_* secrets, internal ports, and server imports in web source', () => {
    const code = [
      "import { prisma } from '@smart-catering/db';",
      "import { Pool } from 'pg';",
      'const url = process.env.NEXT_PUBLIC_API_BASE_URL;',
      "const ai = 'http://127.0.0.1:8001/api/v1/rag/chat';",
    ].join('\n');

    const findings = scanWebSourceFile('apps/web/app/bad.tsx', code);
    expect(findings.some((item) => item.includes('NEXT_PUBLIC_API_BASE_URL'))).toBe(true);
    expect(findings.some((item) => item.includes(':8001'))).toBe(true);
    expect(findings.some((item) => item.includes('@smart-catering/db'))).toBe(true);
    expect(findings.some((item) => item.includes('"pg"'))).toBe(true);
  });

  it('reports missing files when run against an incomplete temporary directory', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'vercel-check-'));
    try {
      const missingAll = runVercelDeployCheck(tempRoot);
      expect(missingAll).toContain('Missing apps/web/vercel.json monorepo configuration.');
      expect(missingAll).toContain('Missing apps/web/next.config.ts configuration.');
      expect(missingAll).toContain('Missing apps/web/.env.example template.');
      expect(missingAll).toContain(
        'Missing BFF health route handler apps/web/app/api/health/route.ts.',
      );

      mkdirSync(join(tempRoot, 'apps/web/app/api/health'), { recursive: true });
      writeFileSync(
        join(tempRoot, 'apps/web/app/api/health/route.ts'),
        'export async function GET() {}\n',
      );
      const missingHead = runVercelDeployCheck(tempRoot);
      expect(missingHead).toContain(
        'apps/web/app/api/health/route.ts must export GET and HEAD handlers.',
      );
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
