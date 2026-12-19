import { test, expect } from './fixtures/test-base';
import { expectNoHorizontalOverflow, getE2eConfig, uniqueE2eTag } from './fixtures/helpers';

test.describe('Manajemen Akun Staf CRUD & Pengingat Operasional (/akun, /notifikasi)', () => {
  test('/akun Staff CRUD lifecycle: Create -> Search -> Edit -> Deactivate cleanup', async ({
    page,
  }) => {
    const cfg = getE2eConfig();
    await page.goto('/akun');
    await expect(page.getByRole('heading', { name: /Manajemen Akun Staf/i })).toBeVisible();
    await expectNoHorizontalOverflow(page, '/akun');

    // Verify WhatsApp Internal Allowlist summary card is visible
    await expect(page.getByText(/Allowlist WhatsApp Internal/i)).toBeVisible();

    if (!cfg.allowMutations) return;

    const tag = uniqueE2eTag('pw')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const username = `e2e_${tag}`;
    const staffName = `Staf Uji ${tag}`;
    const updatedName = `Staf Uji Edit ${tag}`;

    // 1. CREATE Staff account
    await page.getByRole('button', { name: /Tambah Akun Staf/i }).click();
    const createDialog = page.getByRole('dialog');
    await expect(createDialog).toBeVisible();

    await createDialog.locator('#new-name').fill(staffName);
    await createDialog.locator('#new-username').fill(username);
    await createDialog.locator('#new-role').selectOption('STAFF');
    await createDialog.locator('#new-password').fill('E2e-Akun#Uji-2026');
    await createDialog.getByRole('button', { name: /Simpan Akun Baru/i }).click();

    await expect(page.getByText(/Akun staf berhasil dibuat/i)).toBeVisible({ timeout: 15_000 });

    // 2. READ / Search created staff account
    const searchBox = page.getByLabel('Cari akun staf');
    await searchBox.fill(username);
    await page.getByRole('button', { name: 'Cari', exact: true }).click();
    await expect(page.getByText(`@${username}`).first()).toBeVisible({ timeout: 10_000 });

    // 3. UPDATE Staff account name
    await page
      .getByRole('button', { name: /Edit \/ Atur WA/i })
      .first()
      .click();
    const editDialog = page.getByRole('dialog');
    await expect(editDialog).toBeVisible();
    await editDialog.locator('input[type="text"]').first().fill(updatedName);
    await editDialog.getByRole('button', { name: /Simpan Perubahan/i }).click();
    await expect(editDialog).toBeHidden({ timeout: 15_000 });
    await expect(page.getByText(updatedName).first()).toBeVisible({ timeout: 10_000 });

    // 4. DEACTIVATE (cleanup so test account cannot login or use WA internal)
    await page.getByRole('button', { name: 'Nonaktifkan', exact: true }).first().click();
    const confirmDialog = page.getByRole('dialog');
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole('button', { name: /Ya, Lanjutkan/i }).click();
    await expect(confirmDialog).toBeHidden({ timeout: 15_000 });
    await expect(page.getByText(/Nonaktif/i).first()).toBeVisible({ timeout: 10_000 });
  });

  test('/notifikasi reminder list, category filters, reload, and admin Process Due trigger', async ({
    page,
  }) => {
    await page.goto('/notifikasi');
    await expect(page.getByRole('heading', { name: /Pengingat Operasional/i })).toBeVisible();
    await expectNoHorizontalOverflow(page, '/notifikasi');

    // Filter category toggle
    await page.getByRole('button', { name: /Semua Kategori/i }).click();
    await page.getByRole('button', { name: /Muat Ulang/i }).click();

    // Admin trigger "Proses Pengingat"
    const processBtn = page.getByRole('button', { name: /Proses Pengingat/i });
    await expect(processBtn).toBeVisible();
    await processBtn.click();
    await expect(page.locator('main')).toBeVisible();
  });
});
