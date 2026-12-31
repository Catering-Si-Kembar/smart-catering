import { describe, expect, it } from 'vitest';
import {
  AQIQAH_BOKS_ITEMS,
  ATER_ATER_ITEMS,
  buildOrderFormWhatsAppMessage,
  buildPackageInquiryWhatsAppMessage,
  buildQuickInquiryWhatsAppMessage,
  buildWhatsAppUrl,
  DEFAULT_ORDER_PAKET,
  formatEventTime,
  formatIndonesianDate,
  GALLERY_ITEMS,
  getServiceBySlug,
  LEGACY_SERVICE_SLUG_REDIRECTS,
  MENU_PHOTO,
  NASI_BOKS_GROUPS,
  ORDER_SELECT_OPTIONS,
  PRASMANAN_100_ITEMS,
  PRASMANAN_150_ITEMS,
  SERVICE_CATEGORIES,
  SNACK_BOKS_GROUPS,
  TASYAKURAN_ITEMS,
  TUMPENG_ITEMS,
  WA_DISPLAY,
  WA_NUMBER,
  type PackageItem,
} from './catalog-data';

const ALL_PACKAGE_ITEMS: readonly PackageItem[] = [
  ...NASI_BOKS_GROUPS.flatMap((group) => group.items),
  ...SNACK_BOKS_GROUPS.flatMap((group) => group.items),
  ...PRASMANAN_100_ITEMS,
  ...PRASMANAN_150_ITEMS,
  ...AQIQAH_BOKS_ITEMS,
  ...TASYAKURAN_ITEMS,
  ...ATER_ATER_ITEMS,
  ...TUMPENG_ITEMS,
];

describe('catalog-data', () => {
  it('exposes 8 separate package categories with valid /paket/[slug] links', () => {
    expect(SERVICE_CATEGORIES).toHaveLength(8);
    const slugs = SERVICE_CATEGORIES.map((s) => s.slug);
    expect(slugs).toEqual([
      'prasmanan',
      'pernikahan',
      'nasi-boks',
      'snack-boks',
      'aqiqah',
      'tasyakuran',
      'ater-ater',
      'tumpeng',
    ]);
    expect(new Set(slugs).size).toBe(slugs.length);

    for (const category of SERVICE_CATEGORIES) {
      expect(category.href).toBe(`/paket/${category.slug}`);
      expect(getServiceBySlug(category.slug)).toEqual(category);
    }
    expect(getServiceBySlug('tidak-ada')).toBeUndefined();
  });

  it('keeps Prasmanan/Pernikahan, Nasi Boks/Snack Boks, and Ater-Ater/Tumpeng apart', () => {
    const pairs = [
      ['prasmanan', /pernikahan|wedding/i],
      ['pernikahan', /prasmanan/i],
      ['nasi-boks', /snack/i],
      ['snack-boks', /nasi boks/i],
      ['ater-ater', /tumpeng/i],
      ['tumpeng', /ater/i],
    ] as const;
    for (const [slug, otherCategory] of pairs) {
      const category = getServiceBySlug(slug);
      expect(category?.shortTitle).not.toMatch(otherCategory);
      expect(category?.selectValue).not.toMatch(otherCategory);
    }
  });

  it('builds the order form package options from the same categories', () => {
    expect(ORDER_SELECT_OPTIONS).toEqual(SERVICE_CATEGORIES.map((s) => s.selectValue));
    expect(new Set(ORDER_SELECT_OPTIONS).size).toBe(ORDER_SELECT_OPTIONS.length);
    expect(ORDER_SELECT_OPTIONS).toContain(DEFAULT_ORDER_PAKET);
  });

  it('redirects old combined slugs to existing categories only', () => {
    const slugs = new Set<string>(SERVICE_CATEGORIES.map((s) => s.slug));
    expect(LEGACY_SERVICE_SLUG_REDIRECTS).toEqual([
      { from: 'nasi-snack', to: 'nasi-boks' },
      { from: 'ater-tumpeng', to: 'ater-ater' },
    ]);
    for (const { from, to } of LEGACY_SERVICE_SLUG_REDIRECTS) {
      expect(slugs.has(from)).toBe(false);
      expect(slugs.has(to)).toBe(true);
    }
  });

  it('links every gallery photo to a valid dedicated package category route', () => {
    const validHrefs = new Set(SERVICE_CATEGORIES.map((s) => s.href));
    expect(GALLERY_ITEMS).toHaveLength(6);
    for (const item of GALLERY_ITEMS) {
      expect(validHrefs.has(item.href)).toBe(true);
    }
  });

  it('gives every package card a photo from an allowed image source', () => {
    expect(ALL_PACKAGE_ITEMS).toHaveLength(46);
    const allowedRemote = /^https:\/\/images\.unsplash\.com\/photo-[0-9a-f-]+\?/;
    for (const item of ALL_PACKAGE_ITEMS) {
      expect(item.image, item.name).toBeTruthy();
      expect(
        item.image.startsWith('/images/menu/') || allowedRemote.test(item.image),
        `${item.name}: ${item.image}`,
      ).toBe(true);
    }
    for (const url of Object.values(MENU_PHOTO)) {
      expect(allowedRemote.test(url)).toBe(true);
    }
  });

  it('splits the tumpeng page into kuning and putih options', () => {
    expect(TUMPENG_ITEMS.map((item) => item.name)).toEqual([
      'Nasi Tumpeng Kuning Hias',
      'Nasi Tumpeng Putih Hias',
    ]);
    expect(ATER_ATER_ITEMS.every((item) => item.name.startsWith('Ater-Ater'))).toBe(true);
  });

  it('routes all WhatsApp deep links strictly to +62 838-4543-8372', () => {
    expect(WA_NUMBER).toBe('6283845438372');
    expect(WA_DISPLAY).toBe('+62 838-4543-8372');
    const url = buildWhatsAppUrl('Halo Catering Si Kembar Jogja');
    expect(url).toBe('https://wa.me/6283845438372?text=Halo%20Catering%20Si%20Kembar%20Jogja');
  });

  it('formats the event time for the WhatsApp message', () => {
    expect(formatEventTime('10:30')).toBe('10:30 WIB');
    expect(formatEventTime('7:05')).toBe('07:05 WIB');
    expect(formatEventTime('18:00:00')).toBe('18:00 WIB');
    expect(formatEventTime('')).toBe('Belum ditentukan');
    expect(formatEventTime('   ')).toBe('Belum ditentukan');
    expect(formatEventTime('25:00')).toBe('25:00');
    expect(formatEventTime('sore')).toBe('sore');
  });

  it('formats structured, professional WhatsApp messages for order form, quick inquiry, and package cards', () => {
    expect(formatIndonesianDate('2026-12-18')).toBe('18 Desember 2026');
    expect(formatIndonesianDate('')).toBe('Belum ditentukan');

    const orderMsg = buildOrderFormWhatsAppMessage({
      nama: 'Ibu Ratna',
      wa: '081234567890',
      paket: 'Nasi Boks (10rb-23rb)',
      tanggal: '2026-12-18',
      jam: '10:30',
      porsi: '100',
      alamat: 'Depok, Sleman',
      catatan: 'Tanpa sambal untuk 10 boks',
    });
    expect(orderMsg).toContain('*DATA PEMESAN*');
    expect(orderMsg).toContain('Nama Pemesan: Ibu Ratna');
    expect(orderMsg).toContain('Tanggal Acara: 18 Desember 2026\nJam Acara: 10:30 WIB');
    expect(orderMsg).toContain('Perkiraan Jumlah: 100 porsi');
    expect(orderMsg).toContain('Catatan Tambahan: Tanpa sambal untuk 10 boks');
    expect(orderMsg).not.toContain('—');

    const noTimeMsg = buildOrderFormWhatsAppMessage({
      nama: 'Pak Budi',
      wa: '081200000000',
      paket: 'Nasi Tumpeng',
      tanggal: '',
      jam: '',
      porsi: '',
      alamat: '',
      catatan: '',
    });
    expect(noTimeMsg).toContain('Jam Acara: Belum ditentukan');

    const inquiryMsg = buildQuickInquiryWhatsAppMessage({
      paket: 'Prasmanan (min. 100 porsi)',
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
