import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'apps/api/src/**/*.test.ts',
      'apps/worker/src/**/*.test.ts',
      'apps/web/lib/**/*.test.ts',
      'packages/db/src/**/*.test.ts',
      'scripts/**/*.test.mjs',
    ],
    coverage: {
      provider: 'v8',
      include: [
        'apps/api/src/**/*.ts',
        'apps/worker/src/environment.ts',
        'apps/worker/src/process-due.ts',
        'apps/web/lib/**/*.ts',
        'packages/db/src/client.ts',
        'packages/db/src/password.ts',
        'packages/db/src/seed-csv.ts',
        'scripts/service-environment.mjs',
        'scripts/check-secrets-hygiene.mjs',
        'scripts/check-vps-compose.mjs',
        'scripts/check-vercel-deploy.mjs',
      ],
      exclude: [
        'apps/api/src/**/*.test.ts',
        'apps/web/lib/**/*.test.ts',
        'packages/db/src/**/*.test.ts',
        'packages/db/src/generated/**',
      ],
      reporter: ['text', 'lcov', 'html'],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 },
    },
  },
});
