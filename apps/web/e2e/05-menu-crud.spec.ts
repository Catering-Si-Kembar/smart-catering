import { test, expect } from './fixtures/test-base';
import { expectNoHorizontalOverflow, getE2eConfig, uniqueE2eTag } from './fixtures/helpers';

test.describe('Katalog Menu, Resep & Kalkulator Bahan CRUD (/menu)', () => {
  test('recipe calculator, catalog filters, and full Menu CRUD (Create -> Read -> Update -> Deactivate)', async ({
    page,
  }) => {
    const cfg = getE2eConfig();
    await page.goto('/menu');
    await expect(
      page.getByRole('heading', { name: /Katalog Menu, Resep & Kalkulator Bahan/i }),
    ).toBeVisible();
    await expectNoHorizontalOverflow(page, '/menu');

    // 1. Test Kalkulator Bahan Baku on an existing menu with recipe
    const hitungMenuBtn = page.getByRole('button', { name: /Hitung Bahan Menu Ini/i }).first();
    await expect(hitungMenuBtn).toBeVisible();
    await hitungMenuBtn.click();
    await expect(page.getByText(/Jenis Bahan Baku/i).first()).toBeVisible({ timeout: 20_000 });

    // 2. Test recipe modal view/edit open, wait for async recipe load to settle, then close
    await page
      .getByRole('button', { name: /Kelola Resep|Lihat Resep/i })
      .first()
      .click();
    const recipeDialog = page.getByRole('dialog');
    await expect(recipeDialog).toBeVisible();
    await expect(recipeDialog.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
    await expect(recipeDialog.getByRole('button', { name: /Simpan Resep Standar/i })).toBeVisible({
      timeout: 15_000,
    });
    await recipeDialog.getByRole('button', { name: /Tutup modal resep/i }).click();
    await expect(recipeDialog).toBeHidden({ timeout: 10_000 });

    if (!cfg.allowMutations) return;

    // 3. CREATE new menu via modal
    const tag = uniqueE2eTag('E2E-PW-MENU');
    const menuName = `Paket Uji ${tag}`;
    const updatedName = `Paket Uji Edit ${tag}`;

    await page.getByRole('button', { name: /Tambah Menu Baru/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await dialog.locator('#menu-name').fill(menuName);
    await dialog.locator('#menu-price').fill('15000');
    await dialog
      .locator('#menu-desc')
      .fill('Menu uji otomatis Playwright E2E (akan dinonaktifkan).');
    await dialog.getByRole('button', { name: /Simpan Menu Baru/i }).click();

    await expect(page.getByText(/Menu baru berhasil ditambahkan/i)).toBeVisible({
      timeout: 15_000,
    });

    // 4. READ via catalog search
    const searchInput = page.getByLabel('Cari katalog menu');
    await searchInput.fill(tag);
    await expect(page.getByText(menuName)).toBeVisible({ timeout: 10_000 });

    // 5. UPDATE menu name, price & deactivate (cleanup so it doesn't appear as active orderable menu)
    await page
      .getByRole('button', { name: /Edit Menu/i })
      .first()
      .click();
    const editDialog = page.getByRole('dialog');
    await expect(editDialog).toBeVisible();

    await editDialog.locator('#menu-name').fill(updatedName);
    await editDialog.locator('#menu-price').fill('17500');
    const activeCheckbox = editDialog.locator('input[type="checkbox"]');
    if (await activeCheckbox.isChecked()) {
      await activeCheckbox.uncheck();
    }
    await editDialog.getByRole('button', { name: /Simpan Perubahan/i }).click();

    await expect(page.getByText(updatedName).first()).toBeVisible({ timeout: 15_000 });
  });
});
