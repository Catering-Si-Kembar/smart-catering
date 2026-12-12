import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

const ALLOWED_WEB_ENV_KEYS = new Set(['NEXT_PUBLIC_APP_NAME', 'API_BASE_URL', 'BACKEND_API_KEY']);
const FORBIDDEN_NEXT_PUBLIC_REGEX = /\bNEXT_PUBLIC_(?!APP_NAME\b)[A-Z0-9_]+\b/g;
const FORBIDDEN_DIRECT_PORT_REGEX = /\bhttps?:\/\/[^\s'"`]+:(?:5432|8000|8001)\b/g;
const FORBIDDEN_IMPORT_PATTERNS = [
  {
    pattern: /from\s+['"]@smart-catering\/db(?:\/[^'"]*)?['"]/,
    message: 'Frontend source must not import @smart-catering/db.',
  },
  {
    pattern: /from\s+['"]@prisma\/[^'"]+['"]/,
    message: 'Frontend source must not import @prisma/* packages.',
  },
  {
    pattern: /from\s+['"]pg['"]/,
    message: 'Frontend source must not import PostgreSQL driver "pg".',
  },
  {
    pattern: /from\s+['"][^'"]*(?:apps\/api|apps\/ai-service|apps\/worker)[^'"]*['"]/,
    message: 'Frontend source must not import backend/worker app internals.',
  },
];

export function validateVercelJson(vercelJsonText) {
  const findings = [];
  let parsed;
  try {
    parsed = JSON.parse(vercelJsonText);
  } catch {
    return ['apps/web/vercel.json must contain valid JSON.'];
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return ['apps/web/vercel.json root must be a JSON object.'];
  }

  if (parsed.framework !== 'nextjs') {
    findings.push('apps/web/vercel.json must set "framework": "nextjs".');
  }

  if (parsed.installCommand !== 'cd ../.. && npx --yes npm@12.1.0 ci') {
    findings.push(
      'apps/web/vercel.json must set "installCommand": "cd ../.. && npx --yes npm@12.1.0 ci".',
    );
  }

  if (parsed.buildCommand !== 'cd ../.. && npm run build -- --filter=@smart-catering/web...') {
    findings.push(
      'apps/web/vercel.json must scope "buildCommand" to "--filter=@smart-catering/web...".',
    );
  }

  if ('outputDirectory' in parsed && parsed.outputDirectory !== '.next') {
    findings.push(
      'apps/web/vercel.json must not override outputDirectory away from Next.js default.',
    );
  }

  if ('crons' in parsed) {
    findings.push('apps/web/vercel.json must not define Vercel Cron jobs (use VPS worker cron).');
  }

  if ('functions' in parsed) {
    findings.push('apps/web/vercel.json must not deploy backend serverless functions on Vercel.');
  }

  return findings;
}

export function validateNextConfig(nextConfigText) {
  const findings = [];
  const requiredChecks = [
    [
      'poweredByHeader: false',
      'apps/web/next.config.ts must disable X-Powered-By ("poweredByHeader: false").',
    ],
    [
      'async headers()',
      'apps/web/next.config.ts must define async headers() for baseline security headers.',
    ],
    ['X-Content-Type-Options', 'apps/web/next.config.ts must set X-Content-Type-Options header.'],
    ['nosniff', 'apps/web/next.config.ts must set X-Content-Type-Options to "nosniff".'],
    ['X-Frame-Options', 'apps/web/next.config.ts must set X-Frame-Options header.'],
    ['DENY', 'apps/web/next.config.ts must set X-Frame-Options to "DENY".'],
    ['Referrer-Policy', 'apps/web/next.config.ts must set Referrer-Policy header.'],
    ['Permissions-Policy', 'apps/web/next.config.ts must set Permissions-Policy header.'],
    ['Content-Security-Policy', 'apps/web/next.config.ts must set Content-Security-Policy header.'],
    [
      "frame-ancestors 'none'",
      'apps/web/next.config.ts CSP must include "frame-ancestors \'none\'".',
    ],
    ["connect-src 'self'", "apps/web/next.config.ts CSP must restrict connect-src to 'self'."],
  ];

  for (const [snippet, message] of requiredChecks) {
    if (!nextConfigText.includes(snippet)) {
      findings.push(message);
    }
  }

  return findings;
}

export function validateWebEnvTemplate(envTemplateText) {
  const findings = [];
  const parsed = parseEnv(envTemplateText);

  for (const key of Object.keys(parsed)) {
    if (!ALLOWED_WEB_ENV_KEYS.has(key)) {
      if (key.startsWith('NEXT_PUBLIC_')) {
        findings.push(
          `apps/web/.env.example must not expose disallowed browser variable "${key}".`,
        );
      } else {
        findings.push(`apps/web/.env.example must not declare backend/server variable "${key}".`);
      }
    }
  }

  for (const requiredKey of ALLOWED_WEB_ENV_KEYS) {
    if (!Object.hasOwn(parsed, requiredKey)) {
      findings.push(`apps/web/.env.example missing required variable "${requiredKey}".`);
    }
  }

  return findings;
}

export function scanWebSourceFile(relativePath, sourceText) {
  const findings = [];

  for (const match of sourceText.matchAll(FORBIDDEN_NEXT_PUBLIC_REGEX)) {
    findings.push(
      `${relativePath}: forbidden browser env variable "${match[0]}" (keep API URLs and secrets server-only).`,
    );
  }

  for (const match of sourceText.matchAll(FORBIDDEN_DIRECT_PORT_REGEX)) {
    findings.push(
      `${relativePath}: direct call to internal infrastructure port "${match[0]}" is forbidden in apps/web.`,
    );
  }

  for (const rule of FORBIDDEN_IMPORT_PATTERNS) {
    if (rule.pattern.test(sourceText)) {
      findings.push(`${relativePath}: ${rule.message}`);
    }
  }

  return findings;
}

function collectWebSourceFiles(dirPath) {
  if (!existsSync(dirPath)) {
    return [];
  }

  const results = [];
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectWebSourceFiles(fullPath));
      continue;
    }
    if (!/\.(?:ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      continue;
    }
    if (/\.test\.(?:ts|tsx|js|mjs)$/.test(entry.name)) {
      continue;
    }
    results.push(fullPath);
  }
  return results;
}

export function runVercelDeployCheck(rootDir = REPO_ROOT) {
  const findings = [];
  const vercelJsonPath = resolve(rootDir, 'apps/web/vercel.json');
  const nextConfigPath = resolve(rootDir, 'apps/web/next.config.ts');
  const webEnvExamplePath = resolve(rootDir, 'apps/web/.env.example');
  const bffHealthRoutePath = resolve(rootDir, 'apps/web/app/api/health/route.ts');

  if (!existsSync(vercelJsonPath)) {
    findings.push('Missing apps/web/vercel.json monorepo configuration.');
  } else {
    findings.push(...validateVercelJson(readFileSync(vercelJsonPath, 'utf8')));
  }

  if (!existsSync(nextConfigPath)) {
    findings.push('Missing apps/web/next.config.ts configuration.');
  } else {
    findings.push(...validateNextConfig(readFileSync(nextConfigPath, 'utf8')));
  }

  if (!existsSync(webEnvExamplePath)) {
    findings.push('Missing apps/web/.env.example template.');
  } else {
    findings.push(...validateWebEnvTemplate(readFileSync(webEnvExamplePath, 'utf8')));
  }

  if (!existsSync(bffHealthRoutePath)) {
    findings.push('Missing BFF health route handler apps/web/app/api/health/route.ts.');
  } else {
    const routeText = readFileSync(bffHealthRoutePath, 'utf8');
    if (
      !routeText.includes('export async function GET') ||
      !routeText.includes('export async function HEAD')
    ) {
      findings.push('apps/web/app/api/health/route.ts must export GET and HEAD handlers.');
    }
  }

  for (const subDir of ['apps/web/app', 'apps/web/components', 'apps/web/lib']) {
    for (const filePath of collectWebSourceFiles(resolve(rootDir, subDir))) {
      const relPath = relative(rootDir, filePath).replaceAll('\\', '/');
      findings.push(...scanWebSourceFile(relPath, readFileSync(filePath, 'utf8')));
    }
  }

  return findings;
}

const isDirectRun =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const findings = runVercelDeployCheck();
  if (findings.length > 0) {
    console.error(`Vercel & BFF preflight FAILED with ${findings.length} finding(s):`);
    for (const finding of findings) {
      console.error(`  - ${finding}`);
    }
    process.exit(1);
  }
  console.log('Vercel monorepo & BFF security preflight PASSED (0 findings).');
}
