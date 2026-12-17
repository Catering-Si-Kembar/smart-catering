import { describe, expect, it } from 'vitest';
import {
  buildOrderFormWhatsAppMessage,
  buildPackageInquiryWhatsAppMessage,
  buildQuickInquiryWhatsAppMessage,
  buildWhatsAppUrl,
  formatIndonesianDate,
  GALLERY_ITEMS,
  getServiceBySlug,
  SERVICE_CATEGORIES,
  WA_DISPLAY,
  WA_NUMBER,
} from './catalog-data';

describe('catalog-data', () => {
  it('exposes all 5 dedicated package categories with valid /paket/[slug] links', () => {
    expect(SERVICE_CATEGORIES).toHaveLength(5);
    const slugs = SERVICE_CATEGORIES.map((s) => s.slug);
    expect(slugs).toEqual(['prasmanan', 'nasi-snack', 'aqiqah', 'tasyakuran', 'ater-tumpeng']);

    for (const category of SERVICE_CATEGORIES) {
      expect(category.href).toBe(`/paket/${category.slug}`);
      expect(getServiceBySlug(category.slug)).toEqual(category);
    }
    expect(getServiceBySlug('tidak-ada')).toBeUndefined();
  });

  it('links every gallery photo to a valid dedicated package category route', () => {
    const validHrefs = new Set(SERVICE_CATEGORIES.map((s) => s.href));
    expect(GALLERY_ITEMS).toHaveLength(6);
    for (const item of GALLERY_ITEMS) {
      expect(validHrefs.has(item.href)).toBe(true);
    }
  });

  it('routes all WhatsApp deep links strictly to +62 838-4543-8372', () => {
    expect(WA_NUMBER).toBe('6283845438372');
    expect(WA_DISPLAY).toBe('+62 838-4543-8372');
    const url = buildWhatsAppUrl('Halo Catering Si Kembar Jogja');
    expect(url).toBe('https://wa.me/6283845438372?text=Halo%20Catering%20Si%20Kembar%20Jogja');
  });

  it('formats structured, professional WhatsApp messages for order form, quick inquiry, and package cards', () => {
    expect(formatIndonesianDate('2026-12-18')).toBe('18 Desember 2026');
    expect(formatIndonesianDate('')).toBe('Belum ditentukan');

    const orderMsg = buildOrderFormWhatsAppMessage({
      nama: 'Ibu Ratna',
      wa: '081234567890',
      paket: 'Nasi Boks (10rb-23rb)',
      tanggal: '2026-12-18',
      porsi: '100',
      alamat: 'Depok, Sleman',
      catatan: 'Tanpa sambal untuk 10 boks',
    });
    expect(orderMsg).toContain('*DATA PEMESAN*');
    expect(orderMsg).toContain('Nama Pemesan: Ibu Ratna');
    expect(orderMsg).toContain('Tanggal Acara: 18 Desember 2026');
    expect(orderMsg).toContain('Perkiraan Jumlah: 100 porsi');
    expect(orderMsg).toContain('Catatan Tambahan: Tanpa sambal untuk 10 boks');
    expect(orderMsg).not.toContain('—');

    const inquiryMsg = buildQuickInquiryWhatsAppMessage({
      paket: 'Prasmanan / Pernikahan',
      tanggal: '2026-12-25',
      porsi: '250',
      lokasi: 'Maguwoharjo',
    });
    expect(inquiryMsg).toContain('*CEK KETERSEDIAAN & REKOMENDASI*');
    expect(inquiryMsg).toContain('Tanggal Acara: 25 Desember 2026');
    expect(inquiryMsg).toContain('Perkiraan Jumlah: 250 porsi');

    const pkgMsg = buildPackageInquiryWhatsAppMessage(
      'Nasi Boks',
      'Paket Hemat 15K',
      'Rp 15.000 / boks',
    );
    expect(pkgMsg).toContain('*Nasi Boks*');
    expect(pkgMsg).toContain('Nama Paket: Paket Hemat 15K');
  });
});
