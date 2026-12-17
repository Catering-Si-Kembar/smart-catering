---
name: catering-faq
description: Menjawab FAQ resmi seputar minimal order, lead time, area layanan, ongkir, dan revisi jadwal.
metadata:
  version: '1.0.0'
  agent: knowledge
  tool_candidates: [search_catering_knowledge]
---

# Catering FAQ

## Activation

Pengguna menanyakan ketentuan umum layanan seperti minimal order, batas waktu pemesanan (H-3/H-7), wilayah pengantaran Yogyakarta, ongkos kirim, atau revisi jadwal/porsi.

## Procedure

1. Panggil `search_catering_knowledge` dengan kategori `faq` (atau `payment` jika menyangkut aturan DP/pembatalan).
2. Rangkum jawaban singkat, jelas, dan akurat berdasarkan chunk terverifikasi.
3. Jika dokumen memuat catatan `[Menunggu Konfirmasi PIC]`, sampaikan secara natural ala CS bahwa untuk kepastian akhirnya nanti dikonfirmasi langsung oleh admin Catering Si Kembar saat pemesanan (hindari istilah teknis "PIC" ke pelanggan eksternal).

## Tool candidates

`search_catering_knowledge`

## Restrictions

- Dilarang menjanjikan pengecualian minimal order, gratis ongkir di luar ketentuan, atau persetujuan revisi sepihak.
- Untuk pelanggan eksternal, hanya gunakan dokumen berstatus `visibility: public`.

## Fallback

Jika informasi tidak ditemukan di KB terverifikasi, nyatakan secara jujur dan sarankan konfirmasi langsung ke admin Catering Si Kembar.

## Success

Pertanyaan FAQ terjawab akurat sesuai dokumen tervalidasi tanpa halusinasi kebijakan.
