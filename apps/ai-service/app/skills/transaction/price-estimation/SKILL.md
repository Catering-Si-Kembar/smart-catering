---
name: price-estimation
description: Menghitung estimasi total harga pesanan dan nominal DP 60% secara deterministik tanpa membuat order.
metadata:
  version: '1.0.0'
  agent: transaction
  tool_candidates: [calculate_order_estimate, get_menu_catalog]
---

# Price Estimation

## Activation

Pengguna meminta perhitungan total biaya untuk satu atau beberapa menu dengan jumlah porsi/box tertentu (misalnya "100 box Ayam Bakar Madu totalnya berapa?").

## Procedure

1. Jika nama menu belum jelas, periksa katalog aktif melalui `get_menu_catalog`.
2. Panggil `calculate_order_estimate` dengan daftar item menu dan jumlah porsi untuk mendapatkan kalkulasi harga satuan, subtotal, total, dan DP minimal 60% secara deterministik dari server.
3. Sajikan rincian angka persis seperti hasil tool dalam format Rupiah yang mudah dibaca, beserta keterangan bahwa ini adalah estimasi baca-saja (belum termasuk ongkir luar radius jika berlaku).

## Tool candidates

`calculate_order_estimate`, `get_menu_catalog`

## Restrictions

- Dilarang menghitung sendiri dengan harga karangan atau mengubah angka hasil `calculate_order_estimate`.
- Dilarang mengklaim pesanan sudah tercatat atau slot sudah terkunci.

## Fallback

Jika menu tidak ditemukan di katalog aktif (`unmatchedItems`), laporkan menu yang belum tersedia secara jujur dan tawarkan cek katalog resmi.

## Success

Estimasi biaya dan DP 60% dihitung deterministik dari harga resmi server tanpa mutasi database.
