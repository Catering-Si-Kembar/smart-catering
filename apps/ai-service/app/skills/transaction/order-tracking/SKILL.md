---
name: order-tracking
description: Mengecek status pesanan aktual (ORD-...) sesuai hak akses internal atau kepemilikan pelanggan terverifikasi.
metadata:
  version: '1.0.0'
  agent: transaction
  tool_candidates: [get_order_details]
---

# Order Tracking

## Activation

Pengguna menanyakan status pesanan, jadwal pengantaran pesanan tertentu (`ORD-...`), atau daftar pesanan terbaru miliknya/operasional.

## Procedure

1. Panggil `get_order_details` jika tool tersebut tersedia pada `allowed_tools` pemanggil.
2. Untuk pelanggan eksternal, backend secara otomatis membatasi hasil hanya pada pesanan milik identitas terverifikasi (`customerId` / `verifiedPhone`).
3. Sajikan kode `ORD-...`, tanggal/jam acara, status pengerjaan, dan rincian porsi sesuai output tool.
4. Jika status hasil `forbidden` atau `not_found`, sampaikan dengan jujur dan arahkan verifikasi melalui admin tanpa menebak isi pesanan.

## Tool candidates

`get_order_details`

## Restrictions

- Dilarang membuka atau menebak rincian pesanan milik pelanggan lain.
- Dilarang mengubah status pesanan atau jadwal pengantaran.

## Fallback

Jika pemanggil belum terverifikasi (`GUEST`) atau tool tidak diizinkan, jelaskan bahwa pengecekan status pesanan memerlukan verifikasi nomor WhatsApp/akun pemesan atau bantuan admin.

## Success

Status pesanan disajikan akurat dan aman sesuai batas kepemilikan dan peran.
