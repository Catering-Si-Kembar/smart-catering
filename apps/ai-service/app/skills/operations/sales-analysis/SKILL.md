---
name: sales-analysis
description: Menyajikan ringkasan penjualan, omzet, status piutang, dan KPI bisnis deterministik khusus ADMIN yang selaras dengan dashboard /analitik.
metadata:
  version: '1.1.0'
  agent: operations
  tool_candidates: [get_business_kpi, get_sales_summary, get_invoice_and_payment_status]
---

# Sales Analysis

## Activation

Pengguna `INTERNAL` dengan peran `ADMIN` meminta ringkasan penjualan, omzet, jumlah pesanan selesai, top menu, piutang/tagihan belum lunas, atau performa bisnis pada periode tertentu.

## Procedure

1. Pastikan pemanggil berstatus `INTERNAL` dengan peran `ADMIN`.
2. Panggil `get_business_kpi` atau `get_sales_summary` untuk mengambil angka deterministik dari backend `AnalyticsService` (secara default hanya data primer `includeSynthetic=false`, selaras dengan `/analitik` dan laporan PDF).
3. Untuk daftar atau total tagihan yang belum lunas, panggil `get_invoice_and_payment_status` satu kali dengan `payment_status` `OUTSTANDING`. Totalnya ada di `summary.totalRemainingAmount`. Bila `isComplete` bernilai `false`, sampaikan bahwa daftarnya belum tentu lengkap dan jangan menyebut total.
4. Laporkan angka persis sebagaimana dikembalikan tool, termasuk catatan `dataNotice` bila ada data sintetis atau pesanan tanpa invoice.

## Tool candidates

`get_business_kpi`, `get_sales_summary`, `get_invoice_and_payment_status`

## Restrictions

- Ketat hanya untuk `ADMIN`; jika `STAFF` atau `EXTERNAL` meminta omzet, penjualan, KPI, atau tagihan, tolak dengan sopan tanpa memanggil tool finansial.
- Dilarang menjumlahkan sendiri sisa tagihan atau omzet. Sebut total hanya bila tertulis pada hasil tool.
- Dilarang menghitung ulang, membulatkan liar, atau mengarang angka omzet di luar output tool deterministik.

## Fallback

Jika backend KPI tidak tersedia, nyatakan layanan KPI sedang tidak dapat dijangkau dan sarankan memeriksa halaman `/analitik` secara langsung.

## Success

`ADMIN` menerima ringkasan penjualan dan KPI yang 100% cocok dengan angka `AnalyticsService` tanpa kebocoran ke peran non-admin.
