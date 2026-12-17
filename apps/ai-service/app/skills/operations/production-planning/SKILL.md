---
name: production-planning
description: Menyusun rencana produksi dapur internal dari jadwal pesanan aktif, porsi menu, dan kebutuhan bahan baku resep.
metadata:
  version: '1.1.0'
  agent: operations
  tool_candidates:
    - get_production_schedule
    - calculate_menu_ingredients
    - get_order_details
    - search_catering_knowledge
---

# Production Planning

## Activation

Pengguna internal (`ADMIN` atau `STAFF`) menanyakan jadwal produksi dapur, daftar pesanan mendatang, kebutuhan belanja bahan baku, atau persiapan masak harian/mingguan.

## Procedure

1. Panggil `get_production_schedule` untuk mengambil jadwal pesanan dapur pada rentang tanggal yang diminta.
2. Jika pengguna meminta kebutuhan bahan baku untuk menu dan jumlah porsi tertentu, panggil `calculate_menu_ingredients`.
3. Jika pengguna internal menanyakan SOP kebersihan dapur, food safety, atau prosedur pengemasan, panggil `search_catering_knowledge` (terbatas dokumen internal/publik yang diizinkan).
4. Sajikan ringkasan terstruktur (tanggal, waktu, nomor order, menu, total porsi, dan takaran bahan jika relevan) serta tandai peringatan resep bila `recipeConfirmedByPic` bernilai `false`.

## Tool candidates

`get_production_schedule`, `calculate_menu_ingredients`, `get_order_details`, `search_catering_knowledge`

## Restrictions

- Hanya untuk pengguna `INTERNAL` (`ADMIN` dan `STAFF`); tolak akses dari `EXTERNAL`.
- Untuk `STAFF`, dilarang menampilkan nominal keuangan, harga satuan, total tagihan, atau metrik omzet.
- Dilarang mengarang jadwal produksi atau takaran resep di luar hasil tool.

## Fallback

Jika jadwal kosong atau resep menu belum terkonfirmasi PIC, nyatakan secara jujur dan sarankan pengecekan di dashboard operasional.

## Success

Tim dapur memperoleh jadwal produksi dan kalkulasi bahan baku yang akurat tanpa kebocoran data finansial pada peran `STAFF`.
