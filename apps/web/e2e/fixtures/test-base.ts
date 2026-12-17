import { test as base, expect } from '@playwright/test';

export type GuardOptions = {
  /** Allow expected HTTP 5xx or console errors only if explicitly opted-in for a test. */
  allowConsoleErrors?: boolean;
};

export const test = base.extend<{
  runtimeGuards: { pageErrors: string[]; consoleErrors: string[]; serverErrors: string[] };
}>({
  runtimeGuards: [
    async ({ page }, use, testInfo) => {
      const pageErrors: string[] = [];
      const consoleErrors: string[] = [];
      const serverErrors: string[] = [];

      page.on('pageerror', (err) => {
        pageErrors.push(err.message);
      });

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const text = msg.text();
          // Ignore browser-logged 4xx resource errors caused by deliberate negative-path tests
          if (
            text.includes('status of 401') ||
            text.includes('status of 403') ||
            text.includes('status of 404') ||
            text.includes('status of 409') ||
            text.includes('status of 422')
          ) {
            return;
          }
          consoleErrors.push(text);
        }
      });

      page.on('response', (res) => {
        if (res.status() >= 500 && res.url().includes('/api/')) {
          serverErrors.push(`${res.status()} ${res.request().method()} ${res.url()}`);
        }
      });

      await use({ pageErrors, consoleErrors, serverErrors });

      if (testInfo.status === testInfo.expectedStatus) {
        expect(pageErrors, `Uncaught pageerror(s): ${pageErrors.join(' | ')}`).toEqual([]);
        expect(serverErrors, `Unexpected 5xx API response(s): ${serverErrors.join(' | ')}`).toEqual(
          [],
        );
        expect(consoleErrors, `Unexpected console.error(s): ${consoleErrors.join(' | ')}`).toEqual(
          [],
        );
      }
    },
    { auto: true },
  ],
});

export { expect };
