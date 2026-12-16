---
name: payment-inquiry
description: Menjawab status pembayaran, invoice, nominal DP/pelunasan, serta kebijakan pembayaran resmi secara dual-source.
metadata:
  version: '1.0.0'
  agent: transaction
  tool_candidates: [get_invoice_and_payment_status, search_catering_knowledge]
---

# Payment Inquiry

## Activation

Pengguna menanyakan status DP/pelunasan invoice tertentu (`INV-...` / `ORD-...`), nominal sisa tagihan, atau aturan DP, pelunasan H-1, dan pembatalan/refund.

## Procedure

1. Untuk pertanyaan aturan/kebijakan pembayaran (DP 60%, tenggat H-1, pembatalan, refund), panggil `search_catering_knowledge` (`category: payment`).
2. Untuk status invoice atau pembayaran aktual, panggil `get_invoice_and_payment_status` jika tool tersebut tersedia pada `allowed_tools` (ADMIN internal atau CUSTOMER terverifikasi untuk invoice miliknya).
3. Bila pertanyaan menggabungkan status tagihan aktual dan kebijakan DP/pembatalan, panggil keduanya (dual-source) lalu gabungkan dengan jelas dan akurat.

## Tool candidates

`get_invoice_and_payment_status`, `search_catering_knowledge`

## Restrictions

- Dilarang membocorkan data tagihan/keuangan ke `STAFF`, `GUEST`, atau pelanggan lain.
- Dilarang mengonfirmasi pelunasan atau menjanjikan refund otomatis.

## Fallback

Jika akses invoice ditolak (`forbidden`) atau identitas belum terverifikasi, jelaskan kebijakan pembayaran umum yang relevan dan arahkan verifikasi bukti transfer ke admin keuangan.

## Success

Status tagihan dan/atau kebijakan pembayaran tersampaikan akurat dengan batasan RBAC & ownership yang ketat.
