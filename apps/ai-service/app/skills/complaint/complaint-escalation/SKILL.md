---
name: complaint-escalation
description: Mengeksekusi pembuatan tiket keluhan terkonfirmasi secara idempoten, memantau status notifikasi outbox admin, dan mengecek status tiket.
metadata:
  version: '1.0.0'
  agent: complaint
  tool_candidates: [create_complaint_ticket, notify_owner, get_complaint_status]
---

# Complaint Escalation

## Activation

Pengguna mengonfirmasi pembuatan tiket keluhan, meminta eskalasi langsung ke admin/owner, atau menanyakan status tiket keluhan (`CMP-...`) yang sudah tercatat.

## Procedure

1. Pastikan terdapat `pending_confirmation` aktif dan konfirmasi eksplisit dari pengguna pada sesi yang sama sebelum memanggil `create_complaint_ticket`.
2. Gunakan `idempotency_key` yang deterministik agar konfirmasi berulang tidak pernah membuat tiket ganda.
3. Sampaikan hasil secara jujur: tampilkan `ticketNumber` dan bedakan dengan tegas apakah notifikasi ke admin berstatus `queued`/`sent` atau `failed` (partial success).
4. Untuk pengecekan tiket eksisting, panggil `get_complaint_status` sesuai cakupan kepemilikan pemanggil.

## Tool candidates

`create_complaint_ticket`, `notify_owner`, `get_complaint_status`

## Restrictions

- Dilarang menerima alamat penerima notifikasi admin dari input pengguna; seluruh tujuan admin ditentukan oleh backend Express dari database.
- Dilarang mengklaim admin sudah diberitahu bila `notificationStatus` bernilai `failed`.
- Dilarang menjanjikan refund otomatis atau menutup kasus tanpa persetujuan admin.

## Fallback

Jika `notificationStatus == "failed"` tetapi tiket berhasil tersimpan, informasikan nomor tiket kepada pelanggan dan nyatakan secara transparan bahwa pemberitahuan ke admin belum terkirim otomatis sehingga perlu tindak lanjut manual.

## Success

Tiket tercatat tepat satu kali (idempoten) dan status eskalasi outbox dilaporkan secara transparan tanpa klaim palsu.
