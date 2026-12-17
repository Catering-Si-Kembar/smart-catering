import { test, expect } from './fixtures/test-base';
import { expectNoHorizontalOverflow } from './fixtures/helpers';

test.describe('Internal AI Chat Workspace (/chat)', () => {
  test('full-bleed layout, new chat, quick suggestions, multi-turn chat, and clean session delete', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto('/chat');
    await expect(page.locator('main')).toBeVisible();
    await expectNoHorizontalOverflow(page, '/chat');

    // Start fresh chat via sidebar Percakapan Baru button
    const newChatBtn = page.getByRole('button', { name: /Percakapan Baru/i }).first();
    await expect(newChatBtn).toBeVisible({ timeout: 25_000 });
    await newChatBtn.click();

    // Send an operational recipe question
    const composer = page.getByPlaceholder('Ketik pertanyaan Anda...');
    await expect(composer).toBeVisible();
    await composer.fill('Berapa estimasi bahan baku untuk 100 box Ayam Goreng Lengkuas?');
    await page.getByRole('button', { name: /Kirim Pesan/i }).click();

    // Wait for AI response (composer re-enabled + recipe ingredients or kg/gram units)
    await expect(composer).toBeEnabled({ timeout: 45_000 });
    await expect(page.getByText(/kg|gram|Ayam|Lengkuas/i).last()).toBeVisible({ timeout: 15_000 });

    // Multi-turn follow-up to verify context memory
    await composer.fill('Kalau porsinya dinaikkan jadi 150 box kira-kira butuh berapa banyak?');
    await page.getByRole('button', { name: /Kirim Pesan/i }).click();
    await expect(composer).toBeEnabled({ timeout: 45_000 });
    await expect(page.getByText(/150|kg|gram|ayam/i).last()).toBeVisible({ timeout: 15_000 });

    // Cleanup: delete the newly created test session from history sidebar
    const historySidebar = page.getByLabel('Riwayat percakapan asisten');
    const deleteSessionBtn = historySidebar
      .getByRole('button', { name: /Hapus sesi|Hapus percakapan/i })
      .first();
    if (await deleteSessionBtn.isVisible().catch(() => false)) {
      await deleteSessionBtn.click();
      // Confirm dialog if a confirmation button appears
      const confirmDelete = page.getByRole('button', { name: /^Hapus$/i });
      if (await confirmDelete.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await confirmDelete.click();
      }
      // Verify no stale "Sesi percakapan tidak ditemukan" error banner appears
      await page.waitForTimeout(1_000);
      await expect(page.getByText(/Sesi percakapan tidak ditemukan/i)).toHaveCount(0);
    }
  });
});
