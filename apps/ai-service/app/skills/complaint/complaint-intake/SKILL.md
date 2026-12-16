---
name: complaint-intake
description: Menerima keluhan awal secara empatik, mengevaluasi sentimen AI-03, dan menyiapkan ringkasan konfirmasi sebelum membuat tiket.
metadata:
  version: '1.0.0'
  agent: complaint
  tool_candidates: [predict_sentiment, get_order_details]
---

# Complaint Intake

## Activation

Pengguna menyampaikan keluhan umum, pengalaman kurang baik, atau ketidakpuasan layanan tanpa atau dengan nomor pesanan.

## Procedure

1. Tunjukkan empati dan permohonan maaf secara singkat serta profesional.
2. Evaluasi sentimen keluhan menggunakan `predict_sentiment` (`AI-03`) untuk menentukan bendera prioritas `needsAttention`.
3. Jika pengguna menyebut nomor pesanan (`ORD-...`) dan memiliki identitas terverifikasi, panggil `get_order_details` secara aman sesuai kepemilikan; jika keluhan umum tanpa nomor pesanan, jangan memaksa lookup data privat.
4. Sajikan ringkasan keluhan (kategori, ringkasan, referensi pesanan jika ada) dan minta konfirmasi eksplisit pengguna sebelum membuat tiket eskalasi.

## Tool candidates

`predict_sentiment`, `get_order_details`

## Restrictions

- Dilarang membuat tiket atau mengirim eskalasi sebelum pengguna memberikan konfirmasi eksplisit.
- Dilarang menjanjikan refund otomatis, kompensasi nominal, atau penutupan kasus sepihak.

## Fallback

Jika layanan sentimen atau lookup pesanan tidak tersedia, tetap lanjutkan pencatatan ringkasan keluhan secara jujur dan minta konfirmasi pengguna untuk eskalasi ke admin.

## Success

Keluhan diterima dengan empati, terklasifikasi rapi, dan siap dikonfirmasi pengguna tanpa penulisan prematur ke database.
