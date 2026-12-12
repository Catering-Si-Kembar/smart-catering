# Sub-modul `forecasting` (`apps/ai-service/app/ml/forecasting`)

Batas modul estimasi permintaan menu dan kebutuhan bahan baku menggunakan baseline Moving Average dan Random Forest dengan fitur lag/rolling serta evaluasi kronologis MAE, RMSE, dan WAPE.

**Boundary:** Menyajikan hasil estimasi beserta batasan cakupan data historis yang dipakai, tanpa jaminan akurasi operasional penuh.

## Hasil Eksperimen Weekly Demand Forecasting (Side Quest DS)

Notebook: `notebooks/03_demand_forecasting.ipynb`. Artefak: `artifacts/metrics.json` (metadata & metrik) dan `artifacts/forecast_model.joblib` (spesifikasi model, riwayat 16 minggu terakhir, pemetaan menu; berkas `*.joblib` diabaikan Git).

- **Data:** 20 pesanan simulasi (18 valid, `is_synthetic = true`), 35 minggu `W-MON` (12 minggu aktif), 14 menu. Latih 28 minggu / uji 7 minggu, evaluasi _walk-forward_ horizon 1–4 minggu.
- **Sparsity:** per menu rata-rata 94,5% minggu bernilai nol.
- **Model terpilih:** MA-4 `direct_weekly` (WAPE 1,711; MAE 6,83; RMSE 24,93). MA-4 top-down setara.
- **Pembanding:** RF tanpa lag/rolling WAPE 2,494; RF dengan lag/rolling 2,667; RF tuned 2,935; RF top-down 3,371.
- **Temuan penting:** seluruh model, termasuk pemenang, **kalah dari referensi "selalu meramal 0" (WAPE 1,000)**. Dengan data sekecil dan seintermiten ini tidak ada kemampuan prediksi yang terbukti; artefak hanya menunjukkan kesiapan format untuk `DS-05`, bukan akurasi yang bisa diandalkan.
- **Anomali typo-10x:** kelima ID (`ORD-087`, `ORD-207`, `ORD-342`, `ORD-743`, `ORD-801`) tidak ada pada dataset ini; tidak ada data yang dikoreksi (`mitigated_anomalies = []`).
- **Batasan:** estimasi pendukung perencanaan berbasis data simulasi, bukan jaminan akurasi operasional. Latih ulang setelah data riil PIC tersedia.
