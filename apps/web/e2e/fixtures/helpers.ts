import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

export function getE2eConfig() {
  return {
    baseUrl: (process.env.PLAYWRIGHT_BASE_URL || 'https://cateringsikembar.web.id').replace(
      /\/+$/,
      '',
    ),
    adminUsername: process.env.E2E_ADMIN_USERNAME || 'admin_catering',
    adminPassword: process.env.E2E_ADMIN_PASSWORD || '',
    staffUsername: process.env.E2E_STAFF_USERNAME || 'staf_dapur',
    staffPassword: process.env.E2E_STAFF_PASSWORD || '',
    allowMutations: (process.env.E2E_ALLOW_MUTATIONS || 'false').toLowerCase() === 'true',
  };
}

export function uniqueE2eTag(prefix = 'E2E-PW'): string {
  const suffix = Date.now().toString(36).toUpperCase().slice(-6);
  return `${prefix}-${suffix}`;
}

/** Return an ISO date string (YYYY-MM-DD) N days in the future (UTC+7 safe). */
export function futureDateIso(daysAhead: number): string {
  const nowWibMs = Date.now() + 7 * 60 * 60 * 1000 + daysAhead * 24 * 60 * 60 * 1000;
  return new Date(nowWibMs).toISOString().slice(0, 10);
}

/** Assert the current viewport has zero horizontal overflow. */
export async function expectNoHorizontalOverflow(page: Page, contextLabel: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected on ${contextLabel}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 2);
}

/** Generate a valid 4-week synthetic CSV buffer matching template-rekap-pesanan.csv. */
export function buildSynthetic4WeekCsv(runTag: string): Buffer {
  const header =
    'no_pesanan,tanggal_acara,jam_acara,nama_pelanggan,alamat,nama_menu,porsi,harga_satuan,status_pesanan,jumlah_dibayar,tanggal_bayar,metode_bayar';
  const rows = [
    `${runTag}-W1,2026-10-05,11:30,Simulasi ${runTag} W1,"Jl. Kaliurang KM 6, Sleman",Paket Nasi Boks A - Ayam Crispy (Rp. 10.000),60,10000,SELESAI,600000,2026-10-05,TRANSFER_BCA`,
    `${runTag}-W2,2026-10-12,11:30,Simulasi ${runTag} W2,"Jl. Magelang KM 5, Sleman",Paket Nasi Boks B - Ayam Tongseng (Rp. 10.000),55,10000,SELESAI,550000,2026-10-12,TRANSFER_BCA`,
    `${runTag}-W3,2026-10-19,12:00,Simulasi ${runTag} W3,"Jl. Gejayan No. 10, Yogyakarta",Paket Nasi Boks A - Ayam Crispy (Rp. 10.000),70,10000,SELESAI,700000,2026-10-19,TRANSFER_BCA`,
    `${runTag}-W4,2026-10-26,12:00,Simulasi ${runTag} W4,"Jl. Palagan KM 7, Sleman",Paket Nasi Boks A - Ayam Crispy & Oseng Tempe (Rp. 13.000),50,13000,SELESAI,650000,2026-10-26,TRANSFER_BCA`,
  ];
  return Buffer.from([header, ...rows].join('\n') + '\n', 'utf8');
}
