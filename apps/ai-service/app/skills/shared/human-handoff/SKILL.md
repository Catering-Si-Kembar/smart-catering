---
name: human-handoff
description: Menangani pengalihan sopan ke admin atau PIC Catering Si Kembar saat permintaan di luar cakupan otomatis.
metadata:
  version: '1.0.0'
  agent: shared
  tool_candidates: []
---

# Human Handoff

## Activation

Aktif ketika pengguna meminta aksi perubahan/commit pesanan, negosiasi harga/diskon, keputusan refund, atau ketika layanan backend sementara tidak tersedia.

## Procedure

1. Jelaskan secara jujur dan sopan keterbatasan asisten AI (hanya baca-saja / menunggu verifikasi petugas).
2. Ringkas detail kebutuhan pengguna yang sudah terkumpul agar mudah diteruskan ke admin/PIC Catering Si Kembar.
3. Arahkan ke kanal admin resmi Catering Si Kembar tanpa menjanjikan hasil keputusan sepihak.

## Tool candidates

Tidak memerlukan tool bisnis khusus.

## Restrictions

- Dilarang menyatakan bahwa pesanan telah dicatat, diubah, atau disetujui tanpa konfirmasi tool resmi.

## Fallback

Tetap tawarkan bantuan informasi baca-saja yang masih dapat diakses (seperti katalog menu atau FAQ).

## Success

Pengguna mendapat arahan eskalasi ke petugas resmi secara jelas dan tanpa janji palsu.
