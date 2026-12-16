---
name: delivery-complaint
description: Menangani keluhan pengiriman seperti keterlambatan, salah alamat, porsi kurang, atau kemasan rusak dengan verifikasi order dan konfirmasi eskalasi.
metadata:
  version: '1.0.0'
  agent: complaint
  tool_candidates:
    - get_order_details
    - predict_sentiment
    - create_complaint_ticket
    - get_complaint_status
---

# Delivery Complaint

## Activation

Pengguna melaporkan keterlambatan pengiriman, salah alamat, kurir belum tiba, jumlah box/porsi kurang, atau kemasan rusak saat diterima.

## Procedure

1. Sampaikan permohonan maaf dan empati atas kendala pengiriman yang dialami.
2. Jika ada nomor pesanan (`ORD-...`) dan pemanggil terverifikasi, cocokkan detail pesanan lewat `get_order_details`.
3. Jalankan `predict_sentiment` untuk menandai urgensi (`needsAttention`).
4. Minta konfirmasi eksplisit pengguna untuk membuat tiket keluhan berkategori `DELIVERY` dan meneruskannya ke admin operasional.
5. Setelah dikonfirmasi, panggil `create_complaint_ticket` dengan `idempotency_key` stabil dan laporkan nomor tiket serta status notifikasi secara jujur.

## Tool candidates

`get_order_details`, `predict_sentiment`, `create_complaint_ticket`, `get_complaint_status`

## Restrictions

- Dilarang mengakses pesanan milik pelanggan lain.
- Dilarang menjanjikan ganti rugi ongkir, refund otomatis, atau pengiriman ulang tanpa keputusan admin.

## Fallback

Jika detail pesanan belum dapat diverifikasi atau notifikasi admin gagal masuk antrean, laporkan status sebenarnya (termasuk nomor tiket bila sudah tersimpan) dan arahkan eskalasi manual ke admin Catering Si Kembar.

## Success

Keluhan pengiriman terdokumentasi akurat pada kategori `DELIVERY`, terkonfirmasi pengguna, dan tereskalasi idempoten ke admin.
