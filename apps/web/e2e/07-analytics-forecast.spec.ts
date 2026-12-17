import { test, expect } from './fixtures/test-base';
import {
  buildSynthetic4WeekCsv,
  expectNoHorizontalOverflow,
  getE2eConfig,
  uniqueE2eTag,
} from './fixtures/helpers';

test.describe('Analitik, Upload CSV Simulasi, Forecasting v2 & Export PDF (/analitik)', () => {
  test('tabs, synthetic CSV upload, Forecasting v2 calculation, AI summary, and PDF export', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const cfg = getE2eConfig();

    await page.goto('/analitik');
    await expect(page.getByRole('heading', { name: /Laporan & Ringkasan Usaha/i })).toBeVisible();
    await expectNoHorizontalOverflow(page, '/analitik');

    // 1. Switch across all 3 Analytics tabs cleanly
    for (const tabLabel of [/Menu & Tren/i, /Pembayaran/i, /Ringkasan/i]) {
      const tab = page.getByRole('tab', { name: tabLabel }).first();
      if (await tab.isVisible().catch(() => false)) {
        await tab.click();
      }
    }

    // 2. Upload 4-week synthetic CSV if mutations enabled (ensures >= 4 unique weeks for forecasting)
    if (cfg.allowMutations) {
      const openUploadBtn = page.getByRole('button', { name: /Unggah Rekap CSV\/Excel/i });
      await expect(openUploadBtn).toBeVisible();
      await openUploadBtn.click();

      const markSimCheckbox = page.getByLabel(/Tandai sebagai data simulasi/i);
      if (await markSimCheckbox.isVisible().catch(() => false)) {
        if (!(await markSimCheckbox.isChecked())) {
          await markSimCheckbox.check();
        }
      }

      const runTag = uniqueE2eTag('PWFC');
      const csvBuffer = buildSynthetic4WeekCsv(runTag);
      await page.locator('input[type="file"]').setInputFiles({
        name: `${runTag}.csv`,
        mimeType: 'text/csv',
        buffer: csvBuffer,
      });

      await page.getByRole('button', { name: /Unggah File/i }).click();
      await expect(
        page.getByText(/berhasil diimpor|berhasil diunggah|pesanan/i).first(),
      ).toBeVisible({ timeout: 25_000 });
    }

    // 3. Enable "Sertakan data simulasi" filter on top bar so synthetic history is included
    const includeSimCheckbox = page.getByLabel(/Sertakan data simulasi/i).first();
    if (await includeSimCheckbox.isVisible().catch(() => false)) {
      if (!(await includeSimCheckbox.isChecked())) {
        await includeSimCheckbox.check();
      }
    }

    // 4. Trigger Forecasting Bahan Baku v2
    const forecastBtn = page.getByRole('button', { name: /Hitung Perkiraan/i });
    await expect(forecastBtn).toBeVisible();
    await forecastBtn.click();

    // Wait for either forecast success cards or a friendly Indonesian 422 message (NEVER raw 'recentMenuOrders')
    await expect(
      page.getByText(/Total Prediksi Porsi|Data historis belum cukup/i).first(),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('recentMenuOrders')).toHaveCount(0);

    if (
      await page
        .getByText(/Total Prediksi Porsi/i)
        .isVisible()
        .catch(() => false)
    ) {
      await expect(page.getByText(/Menu Diprediksi/i)).toBeVisible();
      await expect(page.getByText(/Jenis Bahan Belanja/i)).toBeVisible();
    }

    // 5. Trigger on-demand AI Business Summary (Ringkasan AI)
    const aiSummaryBtn = page.getByRole('button', { name: /Buat Ringkasan|Buat Ulang/i }).first();
    if (await aiSummaryBtn.isVisible().catch(() => false)) {
      await aiSummaryBtn.click();
      await expect(page.getByText(/SOROTAN UTAMA|Ringkasan/i).first()).toBeVisible({
        timeout: 45_000,
      });
    }

    // 6. Export Analytics PDF Report
    const [pdfDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.getByRole('button', { name: /Unduh Laporan PDF/i }).click(),
    ]);
    expect(pdfDownload.suggestedFilename().toLowerCase()).toMatch(/\.pdf$/);
  });
});
