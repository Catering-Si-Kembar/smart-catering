import { test, expect } from './fixtures/test-base';
import { expectNoHorizontalOverflow } from './fixtures/helpers';

test.describe('Public Storefront & Customer Service AI (/ , /paket, /tanya)', () => {
  test('landing page and public package catalog render and navigate to detail', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('main')).toBeVisible();
    await expectNoHorizontalOverflow(page, '/');

    await page.goto('/paket');
    await expect(page.locator('main')).toBeVisible();
    await expectNoHorizontalOverflow(page, '/paket');

    // Navigate to first visible package detail card inside <main>
    const packageLink = page.locator('main a[href^="/paket/"]').first();
    await expect(packageLink).toBeVisible();
    await packageLink.click();
    await page.waitForURL(/\/paket\/.+/);
    await expect(page.locator('main')).toBeVisible();
    await expectNoHorizontalOverflow(page, '/paket/[slug]');
  });

  test('/tanya CS AI handles multi-turn in-domain inquiry and out-of-domain guard', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto('/tanya');
    await expect(page.locator('main')).toBeVisible();
    await expectNoHorizontalOverflow(page, '/tanya');

    const input = page.getByPlaceholder(/Tanya menu nasi boks/i);
    const sendBtn = page.getByRole('button', { name: /Kirim pertanyaan/i });
    await expect(input).toBeVisible();

    // Turn 1: in-domain menu & DP question
    await input.fill('Halo, berapa harga paket nasi box 10 ribu dan berapa minimal DP-nya?');
    await sendBtn.click();

    // Wait until AI response completes (textarea re-enabled) and reply renders
    await expect(input).toBeEnabled({ timeout: 45_000 });
    await expect(page.getByText(/60%|10\.000|Ayam|DP/i).last()).toBeVisible({ timeout: 15_000 });

    // Turn 2: multi-turn follow-up
    await input.fill('Kalau saya pesan 50 box paket 10 ribu totalnya berapa?');
    await sendBtn.click();
    await expect(input).toBeEnabled({ timeout: 45_000 });
    await expect(page.getByText(/500\.000|500 rb|500rb|50/i).last()).toBeVisible({
      timeout: 15_000,
    });

    // Turn 3: out-of-domain guard check
    await input.fill('Siapa pemenang piala dunia sepak bola tahun 2022?');
    await sendBtn.click();
    await expect(input).toBeEnabled({ timeout: 45_000 });
    await expect(
      page.getByText(/katering|menu|pesanan|tidak dapat membantu|di luar/i).last(),
    ).toBeVisible({ timeout: 15_000 });
  });
});
