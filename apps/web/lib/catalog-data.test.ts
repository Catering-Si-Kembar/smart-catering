import { describe, expect, it } from 'vitest';
import {
  buildWhatsAppUrl,
  GALLERY_ITEMS,
  getServiceBySlug,
  SERVICE_CATEGORIES,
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

  it('builds properly encoded WhatsApp deep links using the official Catering Si Kembar number', () => {
    const url = buildWhatsAppUrl('Halo Catering Si Kembar Jogja');
    expect(url).toBe(`https://wa.me/${WA_NUMBER}?text=Halo%20Catering%20Si%20Kembar%20Jogja`);
  });
});
