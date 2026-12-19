-- Data migration: deactivate the five demo menus created by prisma/seed.ts.
-- They are not part of the Catering Si Kembar catalog (data/knowledge/menus.md), but the AI
-- agent offered them to customers, e.g. "Prasmanan Tradisional Nusantara" at Rp65.000.
-- Only rows that still carry the seed id and name are touched, so a menu an admin has renamed
-- stays as it is. Rows are kept, so existing orders and recipes still resolve.
-- A fresh database is unaffected: migrations run before db:seed, which still creates these
-- menus active for local tests.
UPDATE "menus"
SET "isActive" = false, "updatedAt" = CURRENT_TIMESTAMP
WHERE "isActive" = true
  AND ("id", "name") IN (
    ('menu-ayam-lengkuas', 'Nasi Box Ayam Goreng Lengkuas'),
    ('menu-rendang', 'Nasi Box Rendang Daging Sapi'),
    ('menu-nasi-kuning', 'Nasi Kotak Kuning Komplit'),
    ('menu-prasmanan-nusantara', 'Prasmanan Tradisional Nusantara'),
    ('menu-kerupuk-udang', 'Kerupuk Udang Kaleng')
  );
