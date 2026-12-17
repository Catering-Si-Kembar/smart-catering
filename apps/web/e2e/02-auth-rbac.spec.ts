import fs from 'node:fs';
import { test, expect } from './fixtures/test-base';
import { ADMIN_STORAGE_STATE, STAFF_STORAGE_STATE } from '../playwright.config';
import { getE2eConfig } from './fixtures/helpers';

function hasAuthCookies(filePath: string): boolean {
  if (!fs.existsSync(filePath)) return false;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
      cookies?: unknown[];
    };
    return Array.isArray(parsed.cookies) && parsed.cookies.length > 0;
  } catch {
    return false;
  }
}

test.describe('Authentication & RBAC Matrix', () => {
  test('unauthenticated users are redirected to /login from protected routes', async ({ page }) => {
    for (const protectedRoute of ['/dashboard', '/pesanan', '/analitik', '/akun']) {
      await page.goto(protectedRoute);
      await page.waitForURL(/\/login/, { timeout: 20_000 });
      await expect(page.getByPlaceholder('Masukkan nama pengguna')).toBeVisible();
    }
  });

  test('invalid credentials show clear Indonesian error message on /login', async ({ page }) => {
    await page.goto('/login');
    await page.getByPlaceholder('Masukkan nama pengguna').fill('admin_catering');
    await page.getByPlaceholder('Masukkan kata sandi').fill('SalahPassword#999!');
    await page.getByRole('button', { name: /Masuk/i }).click();

    await expect(page.getByText(/Nama pengguna atau kata sandi salah/i)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page).toHaveURL(/\/login/);
  });

  test('ADMIN has full access to admin-only routes (/analitik, /tagihan, /akun)', async ({
    browser,
  }) => {
    const cfg = getE2eConfig();
    const context = await browser.newContext({
      baseURL: cfg.baseUrl,
      storageState: ADMIN_STORAGE_STATE,
    });
    const page = await context.newPage();

    try {
      await page.goto('/analitik');
      await expect(page.getByRole('heading', { name: /Laporan & Ringkasan Usaha/i })).toBeVisible();

      await page.goto('/tagihan');
      await expect(page.getByRole('heading', { name: /Tagihan|Invoice/i }).first()).toBeVisible();

      await page.goto('/akun');
      await expect(page.getByRole('heading', { name: /Manajemen Akun Staf/i })).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('STAFF is restricted from admin-only routes but can access operational pages', async ({
    browser,
  }) => {
    test.skip(
      !hasAuthCookies(STAFF_STORAGE_STATE),
      'STAFF account credentials not active on target',
    );
    const cfg = getE2eConfig();
    const context = await browser.newContext({
      baseURL: cfg.baseUrl,
      storageState: STAFF_STORAGE_STATE,
    });
    const page = await context.newPage();

    try {
      for (const restrictedRoute of ['/analitik', '/tagihan', '/akun']) {
        await page.goto(restrictedRoute);
        await expect(
          page.getByText(/Khusus Pengelola|Akses Terbatas|hanya dapat diakses/i).first(),
        ).toBeVisible({ timeout: 15_000 });
      }

      for (const allowedRoute of [
        '/dashboard',
        '/jadwal',
        '/pesanan',
        '/menu',
        '/chat',
        '/notifikasi',
      ]) {
        await page.goto(allowedRoute);
        await expect(page.locator('main')).toBeVisible();
        await expect(page.getByText(/Akses Terbatas/i)).toHaveCount(0);
      }
    } finally {
      await context.close();
    }
  });
});
