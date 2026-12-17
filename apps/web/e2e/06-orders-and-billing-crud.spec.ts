import { test, expect } from './fixtures/test-base';
import {
  expectNoHorizontalOverflow,
  futureDateIso,
  getE2eConfig,
  uniqueE2eTag,
} from './fixtures/helpers';

test.describe('Pesanan & Tagihan End-to-End CRUD Lifecycle (/pesanan, /tagihan)', () => {
  test('Order Create -> Search -> Edit -> Invoice DP <60% Rule -> Record DP 60% -> PDF -> Pelunasan -> Cancel Cleanup', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const cfg = getE2eConfig();

    await page.goto('/pesanan');
    await expect(page.locator('main')).toBeVisible();
    await expectNoHorizontalOverflow(page, '/pesanan');

    // Read-only filter check
    const draftTab = page.getByRole('button', { name: 'Menunggu DP', exact: true });
    await expect(draftTab).toBeVisible({ timeout: 25_000 });
    await draftTab.click();
    await page.getByRole('button', { name: 'Semua', exact: true }).click();

    if (!cfg.allowMutations) return;

    const tag = uniqueE2eTag('E2E-PW-ORD');
    const customerName = `Pelanggan ${tag}`;
    const eventDate = futureDateIso(14);

    // 1. CREATE Order in /pesanan
    await page
      .getByRole('button', { name: /Buat Pesanan Baru/i })
      .first()
      .click();
    const createDialog = page.getByRole('dialog');
    await expect(createDialog).toBeVisible();

    await createDialog.locator('#order-cust-name').fill(customerName);
    await createDialog.locator('#order-cust-phone').fill('081200009999');
    await createDialog.locator('input[type="number"]').first().fill('30');
    await createDialog.locator('#order-event-date').fill(eventDate);
    await createDialog.locator('#order-event-time').fill('11:30');
    await createDialog.locator('#order-address').fill('Jl. Simulasi Playwright No. 1, Sleman');
    await createDialog.locator('#order-notes').fill(`Pesanan uji otomatis ${tag}`);
    await createDialog.getByRole('button', { name: /Simpan Pesanan/i }).click();

    await expect(createDialog).toBeHidden({ timeout: 20_000 });

    // 2. READ / Search created order
    const searchOrder = page.getByPlaceholder(/Cari/i).first();
    await searchOrder.fill(tag);
    await searchOrder.press('Enter');
    await expect(page.getByText(customerName).first()).toBeVisible({ timeout: 15_000 });

    // 3. UPDATE order while DRAFT (open Detail & Bahan -> Ubah Pesanan -> change to 40 Box)
    await page
      .getByRole('button', { name: /Detail & Bahan/i })
      .first()
      .click();
    const detailDialog = page.getByRole('dialog');
    await expect(detailDialog).toBeVisible();
    const editOrderBtn = detailDialog.getByRole('button', { name: /Ubah Pesanan/i });
    if (await editOrderBtn.isVisible().catch(() => false)) {
      await editOrderBtn.click();
      const editDialog = page.getByRole('dialog');
      await expect(editDialog).toBeVisible();
      await editDialog.locator('input[type="number"]').first().fill('40');
      await editDialog.locator('#order-notes').fill(`Updated by Playwright ${tag}`);
      await editDialog.getByRole('button', { name: /Simpan Perubahan/i }).click();
      await expect(editDialog).toBeHidden({ timeout: 20_000 });
      await expect(page.getByText(/40 Box/i).first()).toBeVisible({ timeout: 15_000 });
    } else {
      await page.keyboard.press('Escape');
    }

    // 4. Click "Catat DP" link on the order card inside <main> to jump directly to /tagihan?invoiceId=...
    const catatDpLink = page.locator('main a[href^="/tagihan?invoiceId="]').first();
    await expect(catatDpLink).toBeVisible({ timeout: 15_000 });
    await catatDpLink.click();
    await page.waitForURL(/\/tagihan\?invoiceId=/, { timeout: 25_000 });
    await expect(page.locator('main')).toBeVisible();
    await expectNoHorizontalOverflow(page, '/tagihan');

    const invoiceDetail = page.locator('#invoice-detail-panel');
    await expect(invoiceDetail).toBeVisible({ timeout: 20_000 });
    await expect(invoiceDetail.getByText(customerName)).toBeVisible({ timeout: 20_000 });

    // Locate the matching invoice card on the left list (holds Catat DP 60% / Catat Pelunasan)
    const invoiceCard = page
      .locator('main [class*="rounded-"]')
      .filter({ has: page.getByRole('heading', { name: customerName }) })
      .first();
    await expect(invoiceCard).toBeVisible({ timeout: 20_000 });

    // 5. Verify DP < 60% warning & record valid DP 60%
    const dpBtn = invoiceCard.getByRole('button', { name: /Catat DP 60%/i }).first();
    await expect(dpBtn).toBeVisible({ timeout: 15_000 });
    await dpBtn.click();

    const payDialog = page.getByRole('dialog');
    await expect(payDialog).toBeVisible();

    const amountInput = payDialog.locator('input[type="number"]').first();
    const defaultMinDp = await amountInput.inputValue();

    // Enter amount clearly below 60% DP -> verify warning banner appears inside modal
    await amountInput.fill('10000');
    await expect(payDialog.getByText(/di bawah batas DP minimal/i)).toBeVisible();

    // Restore valid 60% DP amount and submit
    await amountInput.fill(defaultMinDp);
    await payDialog.locator('#payment-notes').fill(`DP 60% Playwright ${tag}`);
    await payDialog.getByRole('button', { name: /Simpan Pembayaran/i }).click();
    await expect(payDialog).toBeHidden({ timeout: 20_000 });

    // Confirm status updates to DP Sudah Masuk
    await expect(invoiceCard.getByText(/DP Sudah Masuk|DP Masuk/i).first()).toBeVisible({
      timeout: 15_000,
    });

    // 6. Test Invoice PDF download from detail panel
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 25_000 }),
      invoiceDetail.getByRole('button', { name: /Unduh PDF Invoice/i }).click(),
    ]);
    expect(download.suggestedFilename().toLowerCase()).toMatch(/\.pdf$/);

    // 7. Record Final Payment (Pelunasan) -> status becomes Lunas
    const finalBtn = invoiceCard.getByRole('button', { name: /Catat Pelunasan/i }).first();
    await expect(finalBtn).toBeVisible({ timeout: 15_000 });
    await finalBtn.click();
    const finalDialog = page.getByRole('dialog');
    await expect(finalDialog).toBeVisible();
    await finalDialog.locator('#payment-notes').fill(`Pelunasan Playwright ${tag}`);
    await finalDialog.getByRole('button', { name: /Simpan Pembayaran/i }).click();
    await expect(finalDialog).toBeHidden({ timeout: 20_000 });
    await expect(invoiceCard.getByText(/Lunas/i).first()).toBeVisible({ timeout: 15_000 });

    // 8. Cleanup: return to /pesanan and cancel the test order so it doesn't pollute kitchen schedule
    await page.goto('/pesanan');
    const cleanupSearch = page.getByPlaceholder(/Cari/i).first();
    await expect(cleanupSearch).toBeVisible({ timeout: 20_000 });
    await cleanupSearch.fill(tag);
    await cleanupSearch.press('Enter');
    await expect(page.getByText(customerName).first()).toBeVisible({ timeout: 15_000 });

    const orderCard = page
      .locator('main div.rounded-xl')
      .filter({ has: page.getByRole('heading', { name: new RegExp(customerName) }) })
      .first();
    const cancelBtn = orderCard.getByRole('button', { name: /^Batalkan/i }).first();
    if (await cancelBtn.isVisible().catch(() => false)) {
      await cancelBtn.click();
      const cancelDialog = page.getByRole('dialog');
      await expect(cancelDialog).toBeVisible();
      await cancelDialog.getByRole('button', { name: /Ya, Batalkan Pesanan/i }).click();
      await expect(cancelDialog).toBeHidden({ timeout: 20_000 });
      await expect(orderCard.getByText(/Dibatalkan/i).first()).toBeVisible({ timeout: 15_000 });
    }
  });
});
