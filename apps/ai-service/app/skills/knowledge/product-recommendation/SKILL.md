---
name: product-recommendation
description: Memberikan rekomendasi paket menu Catering Si Kembar berdasarkan jenis acara, porsi, atau anggaran.
metadata:
  version: '1.0.0'
  agent: knowledge
  tool_candidates: [get_menu_catalog, search_catering_knowledge]
---

# Product Recommendation

## Activation

Pengguna meminta saran paket yang cocok untuk rapat kantor, syukuran, gathering, pernikahan, atau berdasarkan rentang anggaran per box.

## Procedure

1. Ambil daftar menu aktif & harga aktual lewat `get_menu_catalog` dan lengkapi deskripsi paket lewat `search_catering_knowledge` (`category: menu`).
2. Cocokkan 2–3 pilihan paket paling relevan dengan jenis acara dan kisaran anggaran pengguna.
3. Jelaskan alasan singkat tiap rekomendasi beserta harga satuan resmi dan minimal order.
4. Tawarkan langkah lanjut untuk menghitung estimasi total bila pengguna sudah memiliki jumlah porsi.

## Tool candidates

`get_menu_catalog`, `search_catering_knowledge`

## Restrictions

- Dilarang merekomendasikan menu yang tidak ada di katalog resmi atau mengarang harga paket.
- Tidak membuat pesanan otomatis dari rekomendasi.

## Fallback

Jika kebutuhan acara belum jelas (misalnya belum menyebut jenis acara/anggaran), berikan 2–3 pilihan populer dari katalog dan ajukan 1 pertanyaan singkat untuk mempersempit pilihan.

## Success

Pengguna mendapat rekomendasi paket yang relevan, realistis, dan 100% berbasis katalog resmi.
