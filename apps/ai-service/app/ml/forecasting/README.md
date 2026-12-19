# Sub-modul `forecasting` (`apps/ai-service/app/ml/forecasting`)

Estimasi porsi mingguan per menu untuk horizon 1–4 minggu, lalu dikonversi menjadi perkiraan kebutuhan bahan baku di menu Analitik (`DS-04`/`DS-05`). Endpoint: `POST /api/v1/ml/forecast/demand` dan `GET /api/v1/ml/forecast/metadata` (dipanggil Express dengan `X-Internal-Token`).

**Boundary:** hasilnya estimasi pendukung perencanaan dari data simulasi, bukan jaminan permintaan pasti.

## Model aktif: Demand Forecasting v2.0

| Hal            | Nilai                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------- |
| Model terpilih | `EWMA Top-Down (a=0.25, w=24)`, strategi `top_down_hierarchical`                                              |
| Artefak        | `artifacts/forecast_spec.json` (spesifikasi model) dan `artifacts/metrics.json` (metrik dan batasan data)     |
| Fit            | Tidak ada file hasil fit. EWMA dihitung saat inferensi dari riwayat pesanan yang dikirim Express              |
| Data evaluasi  | `data/synthetic/forecast_benchmark_52w.csv` (267 pesanan, `is_synthetic=true`)                                |
| Protokol       | Walk-forward expanding window, 36 minggu latih / 16 minggu uji, horizon rekursif 1–4 minggu, refit per origin |

## Hasil evaluasi (`artifacts/metrics.json`)

19 konfigurasi dibandingkan. Cuplikan utamanya:

| Model                                      | WAPE per menu |       MAE |      RMSE | WAPE volume total |
| ------------------------------------------ | ------------: | --------: | --------: | ----------------: |
| **EWMA Top-Down (a=0.25, w=24), terpilih** |    **0,9480** | **37,48** | **53,91** |        **22,60%** |
| Croston SBA Top-Down (a=0.25, w=16)        |        0,9343 |     36,94 |     55,38 |            28,92% |
| Ridge Seasonal Top-Down                    |        0,9353 |     36,98 |     57,10 |            27,21% |
| MA-4 (direct)                              |        0,9696 |     38,34 |     59,81 |            23,36% |
| RandomForest (direct, lag/rolling)         |        1,0076 |     39,84 |     55,83 |            22,26% |
| Zero (referensi "selalu 0")                |        1,0000 |     39,54 |     77,06 |              100% |

**Alasan pemilihan:** Croston SBA Top-Down punya WAPE per menu sedikit lebih rendah, tetapi total volumenya meleset 28,9%. EWMA Top-Down dipilih karena RMSE-nya terendah (53,91) dan total volumenya paling dekat (22,6%). Total volume penting untuk belanja bahan baku. Random Forest tidak dipilih karena WAPE-nya kalah dari referensi nol.

**Catatan reproduksi:** `train_experiment --promote` menghasilkan `forecast_spec.json` yang sama. Angka `metrics.json` yang dihasilkan ulang sedikit berbeda dari versi yang di-commit, karena benchmark 52 minggu diperbarui di PR #179 (rentang tanggal dibatasi ke 2026). Model terpilih tetap sama. Angka di atas mengikuti artefak yang di-commit dan dipakai di Project Brief.

## Menjalankan ulang

```bash
# dari apps/ai-service
uv run --extra ml python -m app.ml.forecasting.train_experiment            # hanya evaluasi
uv run --extra ml python -m app.ml.forecasting.train_experiment --promote  # tulis spec dan metrics ke artifacts/
```

Notebook: `notebooks/03_demand_forecasting.ipynb`. Laporan lengkap: [`reports/ml_experiments/forecasting_benchmark.md`](../../../../../reports/ml_experiments/forecasting_benchmark.md) dan README utama bagian Evaluasi Data Science.

## Batasan

- Dievaluasi pada data simulasi 52 minggu karena transaksi riil belum terkumpul 12 bulan.
- Pada snapshot lama yang sangat jarang (20 pesanan, 94,5% minggu bernilai nol), akurasinya tetap terbatas.
- Kalibrasi ulang setelah minimal 12 minggu transaksi riil tersedia.
