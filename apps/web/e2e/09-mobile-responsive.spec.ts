import { test, expect } from './fixtures/test-base';
import { expectNoHorizontalOverflow } from './fixtures/helpers';

test.describe('Mobile Responsive & Tap-Target Audit (390x844)', () => {
  const routes = ['/dashboard', '/chat', '/jadwal', '/pesanan', '/menu', '/tagihan', '/analitik'];

  for (const route of routes) {
    test(`mobile viewport renders ${route} cleanly with zero horizontal overflow`, async ({
      page,
    }) => {
      await page.goto(route);
      await expect(page.locator('main')).toBeVisible();
      await expectNoHorizontalOverflow(page, `mobile:${route}`);
    });
  }
});
