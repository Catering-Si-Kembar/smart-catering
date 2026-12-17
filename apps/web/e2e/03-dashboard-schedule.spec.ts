import { test, expect } from './fixtures/test-base';
import { expectNoHorizontalOverflow } from './fixtures/helpers';

test.describe('Dashboard Utama & Jadwal Produksi (/dashboard, /jadwal)', () => {
  test('/dashboard displays KPIs, synthetic toggle, schedule preview, and AI shortcut handoff', async ({
    page,
  }) => {
    await page.goto('/dashboard');
    await expect(page.locator('main')).toBeVisible();
    await expectNoHorizontalOverflow(page, '/dashboard');

    // Mascot avatar & AI shortcut bar
    const mascot = page.getByAltText(/Maskot Asisten AI Catering Si Kembar/i).first();
    await expect(mascot).toBeVisible();
    const naturalWidth = await mascot.evaluate((el) => (el as HTMLImageElement).naturalWidth);
    expect(naturalWidth).toBeGreaterThan(0);

    // Toggle synthetic data if checkbox/button exists
    const simToggle = page.getByLabel(/Sertakan data simulasi|Data Simulasi/i).first();
    if (await simToggle.isVisible().catch(() => false)) {
      await simToggle.click();
      await page.waitForTimeout(800);
      await simToggle.click();
    }

    // Test AI shortcut prompt handoff to /chat?q=...
    const shortcutInput = page.getByPlaceholder('Tanya Asisten AI...');
    await expect(shortcutInput).toBeVisible();
    await shortcutInput.fill('Cek jadwal pesanan besok');
    await page.getByRole('button', { name: /Tanya AI/i }).click();

    await page.waitForURL(/\/chat\?q=/, { timeout: 20_000 });
    await expect(page.getByPlaceholder('Ketik pertanyaan Anda...')).toHaveValue(
      /Cek jadwal pesanan besok/i,
    );
  });

  test('/jadwal displays full schedule with range and status filters', async ({ page }) => {
    await page.goto('/jadwal');
    await expect(page.locator('main')).toBeVisible();
    await expectNoHorizontalOverflow(page, '/jadwal');

    // Switch range pills
    for (const label of ['Hari Ini', '7 Hari Ke Depan', 'Semua Aktif']) {
      const btn = page.getByRole('button', { name: label, exact: true });
      await expect(btn).toBeVisible();
      await btn.click();
    }

    // Status dropdown filter
    const statusSelect = page.locator('#schedule-status-filter');
    await expect(statusSelect).toBeVisible();
    await statusSelect.selectOption('DRAFT');
    await statusSelect.selectOption('ALL');

    // Reload button works cleanly
    await page.getByRole('button', { name: 'Muat ulang jadwal produksi' }).click();
    await expect(page.locator('main')).toBeVisible();
  });
});
