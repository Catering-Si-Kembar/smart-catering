---
name: business-insight
description: Menghasilkan ringkasan eksekutif dan rekomendasi operasional bisnis khusus ADMIN berbasis KPI deterministik dan guardrail numerik AI-06.
metadata:
  version: '1.0.0'
  agent: operations
  tool_candidates: [generate_business_insight, get_business_kpi, get_demand_forecast]
---

# Business Insight

## Activation

Pengguna `INTERNAL` dengan peran `ADMIN` meminta insight bisnis, rekomendasi operasional, evaluasi performa, atau ringkasan eksekutif Catering Si Kembar.

## Procedure

1. Pastikan pemanggil berstatus `INTERNAL` dengan peran `ADMIN`.
2. Panggil `generate_business_insight` (yang mengambil KPI deterministik terbaru dari `get_business_kpi` dan meneruskannya ke `BusinessInsightService` `AI-06` lengkap dengan guardrail numerik).
3. Sajikan ringkasan eksekutif, sorotan KPI, rekomendasi operasional, serta catatan keterbatasan data.
4. Tandai secara transparan apabila hasil berasal dari mode deterministik (`fallback` / `is_fallback=true`) atau `llm_generated`.

## Tool candidates

`generate_business_insight`, `get_business_kpi`, `get_demand_forecast`

## Restrictions

- Ketat hanya untuk `ADMIN`; tolak permintaan dari `STAFF` maupun `EXTERNAL`.
- Dilarang mengubah angka KPI deterministik atau menyembunyikan status `is_fallback` saat guardrail numerik memicu fallback deterministik.

## Fallback

Jika LLM lokal tidak tersedia atau gagal validasi numerik, tampilkan hasil fallback deterministik `AI-06` yang jelas berlabel mode fallback tanpa mengarang angka baru.

## Success

`ADMIN` menerima business insight yang akurat secara numerik, transparan atas mode generasinya, dan aman dari kebocoran RBAC.
