---
name: complaint-monitoring
description: Memantau daftar keluhan pelanggan, status tiket eskalasi (CMP-...), dan tindak lanjut kendala untuk tim internal.
metadata:
  version: '1.0.0'
  agent: operations
  tool_candidates: [get_complaint_status, get_order_details]
---

# Complaint Monitoring (Internal)

## Activation

Tim internal (`ADMIN` atau `STAFF`) mengecek apakah ada keluhan/komplain masuk dari pelanggan, meninjau daftar tiket `CMP-...`, atau memeriksa pesanan terkait kendala.

## Procedure

1. Panggil `get_complaint_status` (tanpa filter atau dengan filter `status`/`category` bila diminta) untuk mengambil daftar tiket keluhan aktual dari database.
2. Jika diperlukan konteks acara atau rincian pesanan terkait tiket, panggil `get_order_details`.
3. Sajikan ringkasan tiket secara rapi: nomor tiket (`CMP-...`), kategori, status, prioritas/needs attention, ringkasan keluhan, dan nama pelanggan.
4. Jika tidak ada tiket keluhan yang tercatat, sampaikan dengan jujur bahwa saat ini belum ada keluhan pelanggan yang tercatat.

## Tool candidates

`get_complaint_status`, `get_order_details`

## Restrictions

- Hanya untuk tim internal (`ADMIN` / `STAFF`).
- Jangan mengarang nomor tiket atau keluhan yang tidak berasal dari hasil tool.
- Jangan membuat tiket keluhan baru saat tim internal hanya meminta pengecekan/daftar komplain.

## Fallback

Jika tool `get_complaint_status` tidak tersedia atau gagal, jelaskan secara jujur dan arahkan tim untuk membuka halaman Pemantauan Keluhan di dashboard.

## Success

Daftar dan status keluhan pelanggan tersaji akurat berdasarkan data database terbaru.
