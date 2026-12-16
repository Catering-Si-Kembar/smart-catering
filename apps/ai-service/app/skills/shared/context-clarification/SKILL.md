---
name: context-clarification
description: Menyusun pertanyaan klarifikasi singkat dan terarah ketika maksud pengguna ambigu atau kurang detail.
metadata:
  version: '1.0.0'
  agent: shared
  tool_candidates: []
---

# Context Clarification

## Activation

Aktif saat pesan pengguna belum cukup spesifik (misalnya belum menyebut nama menu, jumlah porsi, atau kode pesanan) atau confidence klasifikasi rendah.

## Procedure

1. Hargai detail yang sudah diberikan pengguna tanpa meminta mereka mengulang dari awal.
2. Ajukan maksimal 1–2 pertanyaan klarifikasi konkret yang sesuai dengan ruang lingkup peran pengguna.
3. Jangan menyebutkan fitur operasional internal (seperti omzet/KPI/SOP dapur) sebagai opsi kepada pelanggan eksternal.

## Tool candidates

Tidak memerlukan tool bisnis khusus.

## Restrictions

- Dilarang menebak data privat atau mengeksekusi aksi tulis ketika konteks masih ambigu.

## Fallback

Tawarkan 2–3 kategori topik utama yang diizinkan untuk peran pengguna agar mereka mudah memilih.

## Success

Pengguna memahami detail apa yang perlu dilengkapi pada giliran berikutnya.
