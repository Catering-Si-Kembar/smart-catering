import fs from 'node:fs';
import path from 'node:path';
import { test as setup, expect } from '@playwright/test';
import { ADMIN_STORAGE_STATE, STAFF_STORAGE_STATE } from '../playwright.config';
import { getE2eConfig } from './fixtures/helpers';

function ensureParentDir(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

setup('authenticate as ADMIN via /login UI', async ({ page }) => {
  const cfg = getE2eConfig();
  if (!cfg.adminPassword) {
    throw new Error('E2E_ADMIN_PASSWORD is required in apps/web/.env.e2e or environment.');
  }

  await page.goto('/login');
  await page.getByPlaceholder('Masukkan nama pengguna').fill(cfg.adminUsername);
  await page.getByPlaceholder('Masukkan kata sandi').fill(cfg.adminPassword);
  await page.getByRole('button', { name: /Masuk/i }).click();

  await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
  await expect(page.locator('main')).toBeVisible();

  ensureParentDir(ADMIN_STORAGE_STATE);
  await page.context().storageState({ path: ADMIN_STORAGE_STATE });
});

setup('authenticate as STAFF via /login UI (if credentials configured)', async ({ browser }) => {
  const cfg = getE2eConfig();
  ensureParentDir(STAFF_STORAGE_STATE);

  if (!cfg.staffPassword) {
    fs.writeFileSync(STAFF_STORAGE_STATE, JSON.stringify({ cookies: [], origins: [] }));
    return;
  }

  const context = await browser.newContext({
    baseURL: cfg.baseUrl,
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
  });
  const page = await context.newPage();

  try {
    await page.goto('/login');
    await page.getByPlaceholder('Masukkan nama pengguna').fill(cfg.staffUsername);
    await page.getByPlaceholder('Masukkan kata sandi').fill(cfg.staffPassword);
    await page.getByRole('button', { name: /Masuk/i }).click();

    await page.waitForURL(/\/(dashboard|jadwal|pesanan)/, { timeout: 25_000 });
    await context.storageState({ path: STAFF_STORAGE_STATE });
  } catch {
    // Gracefully write empty storage if staff account password differs on target environment
    fs.writeFileSync(STAFF_STORAGE_STATE, JSON.stringify({ cookies: [], origins: [] }));
  } finally {
    await context.close();
  }
});
