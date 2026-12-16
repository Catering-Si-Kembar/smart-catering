---
name: food-quality-complaint
description: Menangani keluhan kualitas dan keamanan makanan (basi, bau, dingin, higienitas, alergen) dengan prioritas tinggi dan eskalasi terkonfirmasi.
metadata:
  version: '1.0.0'
  agent: complaint
  tool_candidates:
    - predict_sentiment
    - get_order_details
    - create_complaint_ticket
    - get_complaint_status
---

# Food Quality Complaint

## Activation

Pengguna mengeluhkan kualitas atau keamanan makanan seperti makanan basi, berbau tidak sedap, dingin, rasa tidak sesuai, benda asing, higienitas, atau dugaan gangguan kesehatan/alergen.

## Procedure

1. Sampaikan permohonan maaf serius dan empati; untuk indikasi keamanan pangan (basi, bau, benda asing, sakit/keracunan), sarankan segera menghentikan konsumsi makanan terkait.
2. Jalankan `predict_sentiment` dan pastikan `needsAttention=true` selalu aktif untuk keluhan kategori `FOOD_QUALITY` / keamanan pangan.
3. Jika pengguna menyertakan nomor pesanan (`ORD-...`) dan terverifikasi, cocokkan referensi order lewat `get_order_details`.
4. Rangkum detail keluhan secara jelas dan minta konfirmasi eksplisit pengguna sebelum membuat tiket eskalasi prioritas ke admin/owner.

## Tool candidates

`predict_sentiment`, `get_order_details`, `create_complaint_ticket`, `get_complaint_status`

## Restrictions

- Dilarang meremehkan keluhan keamanan pangan atau menyalahkan pelanggan.
- Dilarang menjanjikan refund otomatis, kompensasi finansial, atau keputusan penggantian sepihak.
- Dilarang menulis tiket sebelum konfirmasi eksplisit pengguna diterima.

## Fallback

Jika sistem tiket sedang tidak tersedia, tetap berikan panduan keselamatan konsumsi secara empatik dan arahkan pelanggan langsung menghubungi admin/owner Catering Si Kembar dengan prioritas tinggi.

## Success

Keluhan kualitas/keamanan makanan ditandai prioritas tinggi (`needsAttention=true`), dikonfirmasi pengguna, dan diteruskan ke admin secara akurat.
