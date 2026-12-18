import { describe, expect, it } from 'vitest';
import {
  canAccessRoute,
  getMobileBarItemsForRole,
  getNavItemsForRole,
  getPageMeta,
} from './navigation';

describe('navigation helpers', () => {
  it('returns full navigation list including finance and analytics for ADMIN', () => {
    const adminItems = getNavItemsForRole('ADMIN');
    const hrefs = adminItems.map((item) => item.href);

    expect(hrefs).toContain('/dashboard');
    expect(hrefs).toContain('/jadwal');
    expect(hrefs).toContain('/pesanan');
    expect(hrefs).toContain('/menu');
    expect(hrefs).toContain('/tagihan');
    expect(hrefs).toContain('/analitik');
    expect(hrefs).toContain('/keluhan');
    expect(hrefs).toContain('/chat');
    expect(hrefs).toContain('/notifikasi');
    expect(hrefs).toContain('/akun');
  });

  it('hides finance (/tagihan), analytics (/analitik), and accounts (/akun) navigation items for STAFF', () => {
    const staffItems = getNavItemsForRole('STAFF');
    const hrefs = staffItems.map((item) => item.href);

    expect(hrefs).toContain('/dashboard');
    expect(hrefs).toContain('/jadwal');
    expect(hrefs).toContain('/pesanan');
    expect(hrefs).toContain('/menu');
    expect(hrefs).toContain('/chat');
    expect(hrefs).toContain('/notifikasi');
    expect(hrefs).not.toContain('/tagihan');
    expect(hrefs).not.toContain('/analitik');
    expect(hrefs).not.toContain('/keluhan');
    expect(hrefs).not.toContain('/akun');
  });

  it('returns four concise mobile bar items per role with role-appropriate fourth slot', () => {
    const adminBar = getMobileBarItemsForRole('ADMIN');
    const staffBar = getMobileBarItemsForRole('STAFF');

    expect(adminBar).toHaveLength(4);
    expect(adminBar.map((item) => item.href)).toEqual([
      '/dashboard',
      '/pesanan',
      '/menu',
      '/tagihan',
    ]);

    expect(staffBar).toHaveLength(4);
    expect(staffBar.map((item) => item.href)).toEqual(['/dashboard', '/pesanan', '/menu', '/chat']);
  });

  it('enforces route access checks for ADMIN vs STAFF and allows non-restricted routes', () => {
    expect(canAccessRoute('ADMIN', '/tagihan')).toBe(true);
    expect(canAccessRoute('ADMIN', '/analitik')).toBe(true);
    expect(canAccessRoute('ADMIN', '/keluhan')).toBe(true);
    expect(canAccessRoute('ADMIN', '/akun')).toBe(true);
    expect(canAccessRoute('STAFF', '/tagihan')).toBe(false);
    expect(canAccessRoute('STAFF', '/tagihan/inv-01')).toBe(false);
    expect(canAccessRoute('STAFF', '/analitik')).toBe(false);
    expect(canAccessRoute('STAFF', '/keluhan')).toBe(false);
    expect(canAccessRoute('STAFF', '/akun')).toBe(false);
    expect(canAccessRoute('STAFF', '/dashboard')).toBe(true);
    expect(canAccessRoute('STAFF', '/pesanan')).toBe(true);
    expect(canAccessRoute('STAFF', '/login')).toBe(true);
  });

  it('resolves Indonesian page titles and fallback metadata for unknown routes', () => {
    expect(getPageMeta('/dashboard').title).toBe('Dashboard');
    expect(getPageMeta('/jadwal').title).toBe('Jadwal Produksi');
    expect(getPageMeta('/menu').title).toBe('Menu & Bahan');
    expect(getPageMeta('/akun').title).toBe('Akun Staf');
    expect(getPageMeta('/pesanan/baru').title).toBe('Pesanan');
    expect(getPageMeta('/rute-tidak-dikenal').title).toBe('Smart Catering');
  });
});
