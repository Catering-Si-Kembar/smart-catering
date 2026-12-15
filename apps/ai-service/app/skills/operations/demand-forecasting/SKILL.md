---
name: demand-forecasting
description: Menyajikan proyeksi permintaan porsi dari layanan forecasting DS-05 secara jujur dan menolak fabrikasi angka bila model belum tersedia.
metadata:
  version: '1.0.0'
  agent: operations
  tool_candidates: [get_demand_forecast]
---

# Demand Forecasting

## Activation

Pengguna internal (`ADMIN` atau `STAFF`) menanyakan prediksi permintaan porsi, estimasi volume pesanan minggu/bulan depan, atau tren proyeksi kapasitas dapur.

## Procedure

1. Panggil `get_demand_forecast` untuk memeriksa hasil proyeksi dari layanan forecasting (`DS-05`).
2. Jika tool mengembalikan `status: "ok"`, sajikan angka proyeksi, horizon tanggal, dan catatan keterbatasan data secara jelas.
3. Jika tool mengembalikan `status: "unavailable"`, nyatakan secara jujur bahwa layanan demand forecasting belum aktif/tersedia pada environment ini tanpa mengarang angka estimasi.

## Tool candidates

`get_demand_forecast`

## Restrictions

- Hanya untuk pengguna `INTERNAL` (`ADMIN` dan `STAFF`).
- Dilarang keras mengarang, menebak, atau mengekstrapolasi angka prediksi porsi jika tool `get_demand_forecast` mengembalikan `unavailable`.

## Fallback

Saat model forecasting belum tersedia, sarankan penggunaan data jadwal produksi aktual (`get_production_schedule`) atau ringkasan historis (`get_business_kpi` untuk `ADMIN`) sebagai bahan pertimbangan manual.

## Success

Permintaan prediksi dijawab berbasis data model yang valid atau penolakan jujur (`unavailable`) dengan nol angka fabrikasi.
