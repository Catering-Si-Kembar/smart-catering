---
name: price-estimation
description: Menghitung estimasi total harga pesanan dan nominal DP 60% secara deterministik tanpa membuat order.
metadata:
  version: '1.1.0'
  agent: transaction
  tool_candidates: [calculate_order_estimate, get_menu_catalog]
---

# Price Estimation

## Activation

Pengguna meminta perhitungan total biaya untuk satu atau beberapa menu dengan jumlah porsi/box tertentu (misalnya "100 box Ayam Bakar Madu totalnya berapa?").

## Procedure

1. Jika pengguna sudah menyebut menu dan jumlah porsi, langsung panggil `calculate_order_estimate` dengan semua item yang disebut, termasuk yang mungkin tidak ada di katalog. Server mencocokkan nama menu dan mengembalikan yang tidak ditemukan pada `unmatchedItems`.
2. Pakai `get_menu_catalog` hanya bila menu belum disebut atau namanya terlalu umum (misalnya "ayam" saja). Setelah menunya jelas, tetap panggil `calculate_order_estimate` untuk mendapatkan harga satuan, subtotal, total, dan DP minimal 60%.
3. Sajikan rincian angka persis seperti hasil tool dalam format Rupiah yang ringkas dan mudah dibaca di ponsel, dengan catatan singkat yang natural bahwa ini perkiraan biaya (belum termasuk ongkir luar radius dan belum mengunci jadwal pesanan) — jangan pernah memakai kata teknis "baca-saja" ke pelanggan.
4. Akhiri dengan satu tawaran langkah lanjut yang relevan (mis. membandingkan dengan menu lain atau menyiapkan rincian tanggal & alamat untuk konfirmasi ke admin).

## Tool candidates

`calculate_order_estimate`, `get_menu_catalog`

## Restrictions

- Dilarang mengalikan atau menjumlahkan sendiri harga dari katalog, walaupun hanya satu menu. Total dan DP harus berasal dari `calculate_order_estimate`.
- Dilarang menghitung sendiri dengan harga karangan atau mengubah angka hasil `calculate_order_estimate`.
- Dilarang mengklaim pesanan sudah tercatat atau slot sudah terkunci.

## Fallback

Jika menu tidak ditemukan di katalog aktif (`unmatchedItems`), sampaikan total untuk menu yang ditemukan, laporkan menu yang belum tersedia secara jujur, dan tawarkan cek katalog resmi.

## Success

Estimasi biaya dan DP 60% dihitung deterministik dari harga resmi server tanpa mutasi database.
