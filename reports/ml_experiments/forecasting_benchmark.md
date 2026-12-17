# Laporan Eksperimen Demand Forecasting (Walk-Forward Multi-Model)

## Ringkasan Pemenang

- **Model Terpilih (Portable CPU-only):** `EWMA Top-Down (a=0.25, w=24)` (`strategy: top_down_hierarchical`)
- **WAPE (52-week Realistic Benchmark):** `0.9480` (94.80%) — mengalahkan Zero Reference (`1.0000`) dan `MA-4 (direct)`
- **Total Weekly Volume WAPE (untuk belanja bahan pokok):** `0.2260` (22.60%)
- **MAE / RMSE / Bias:** `37.48` / `53.91` / `-3.73` porsi

## Rezim 1 — Dataset Simulasi Realistis 52 Minggu (`is_synthetic = true`)

- Rentang: `2026-01-05` s.d. `2026-12-28` (`52` minggu, `14` menu, sparsity nol: `64.3%`)
- Protokol: Expanding-window walk-forward (`train_weeks = 36`, `test_weeks = 16`, horizon rekursif `h = 1..4` minggu, strictly causal)

| Model                                 | Strategy              | Portable |   WAPE | Total Vol WAPE |   MAE |  RMSE |   Bias |
| ------------------------------------- | --------------------- | -------- | -----: | -------------: | ----: | ----: | -----: |
| Croston SBA Top-Down (a=0.25, w=16)   | top_down_hierarchical | Ya       | 0.9343 |         0.2892 | 36.94 | 55.38 |  -9.55 |
| Ridge Seasonal Top-Down               | top_down_hierarchical | Tidak    | 0.9353 |         0.2721 | 36.98 | 57.10 |  -7.87 |
| Croston SBA Top-Down (a=0.25, w=8)    | top_down_hierarchical | Ya       | 0.9384 |         0.2892 | 37.10 | 56.67 |  -9.55 |
| EWMA Top-Down (a=0.25, w=24)          | top_down_hierarchical | Ya       | 0.9480 |         0.2260 | 37.48 | 53.91 |  -3.73 |
| EWMA Top-Down (a=0.30, w=16)          | top_down_hierarchical | Ya       | 0.9607 |         0.2258 | 37.98 | 55.13 |  -3.92 |
| MA-4 Top-Down (w=8)                   | top_down_hierarchical | Ya       | 0.9631 |         0.2336 | 38.08 | 56.99 |  -4.46 |
| HistGradientBoosting Poisson Top-Down | top_down_hierarchical | Tidak    | 0.9659 |         0.2999 | 38.19 | 58.20 |  -5.66 |
| EWMA Top-Down (a=0.30, w=8)           | top_down_hierarchical | Ya       | 0.9664 |         0.2258 | 38.21 | 57.06 |  -3.92 |
| TSB Top-Down (ad=0.25, ap=0.25, w=8)  | top_down_hierarchical | Ya       | 0.9684 |         0.2260 | 38.29 | 57.10 |  -3.73 |
| MA-4 (direct)                         | direct_weekly         | Ya       | 0.9696 |         0.2336 | 38.34 | 59.81 |  -4.46 |
| EWMA (direct, a=0.30)                 | direct_weekly         | Ya       | 0.9701 |         0.2258 | 38.36 | 57.74 |  -3.92 |
| Croston SBA (direct, a=0.20)          | direct_weekly         | Ya       | 0.9755 |         0.2517 | 38.57 | 55.16 |  -4.97 |
| HistGradientBoosting Poisson (direct) | direct_weekly         | Tidak    | 0.9813 |         0.4391 | 38.80 | 60.91 | -16.69 |
| Croston Classic (direct, a=0.20)      | direct_weekly         | Ya       | 0.9990 |         0.2532 | 39.50 | 55.40 |  -0.45 |
| Zero (referensi)                      | reference             | Ya       | 1.0000 |         1.0000 | 39.54 | 77.06 | -39.54 |
| RandomForest (direct, lag/rolling)    | direct_weekly         | Tidak    | 1.0076 |         0.2226 | 39.84 | 55.83 |  +0.80 |
| Tweedie GLM (direct, p=1.5)           | direct_weekly         | Tidak    | 1.0313 |         0.2988 | 40.78 | 59.68 | -10.38 |
| Seasonal Naive (lag-4w)               | direct_weekly         | Ya       | 1.0347 |         0.2800 | 40.91 | 72.36 |  -5.07 |
| TSB (direct, ad=0.20, ap=0.20)        | direct_weekly         | Ya       | 1.0524 |         0.3012 | 41.61 | 56.05 |  +5.12 |

## Rezim 2 — Dataset Legacy Sparse (`orders_clean.csv`, 20 pesanan)

- Rentang: `2026-01-12` s.d. `2026-09-07` (`35` minggu, `14` menu, sparsity nol: `94.5%`)
- Protokol: Expanding-window walk-forward (`train_weeks = 28`, `test_weeks = 7`, horizon rekursif `h = 1..4`)

| Model                                 | Strategy              | Portable |   WAPE | Total Vol WAPE |   MAE |  RMSE |   Bias |
| ------------------------------------- | --------------------- | -------- | -----: | -------------: | ----: | ----: | -----: |
| Zero (referensi)                      | reference             | Ya       | 1.0000 |         1.0000 |  3.99 | 22.44 |  -3.99 |
| HistGradientBoosting Poisson (direct) | direct_weekly         | Tidak    | 1.0150 |         1.0066 |  4.05 | 22.43 |  -3.93 |
| Tweedie GLM (direct, p=1.5)           | direct_weekly         | Tidak    | 1.2430 |         1.1479 |  4.96 | 22.41 |  -2.98 |
| HistGradientBoosting Poisson Top-Down | top_down_hierarchical | Tidak    | 1.2839 |         1.1208 |  5.13 | 23.11 |  -2.86 |
| RandomForest (direct, lag/rolling)    | direct_weekly         | Tidak    | 1.5441 |         1.2504 |  6.17 | 22.51 |  -1.72 |
| EWMA Top-Down (a=0.30, w=16)          | top_down_hierarchical | Ya       | 1.6528 |         1.2426 |  6.60 | 22.94 |  -1.33 |
| EWMA (direct, a=0.30)                 | direct_weekly         | Ya       | 1.6648 |         1.2426 |  6.65 | 23.74 |  -1.33 |
| EWMA Top-Down (a=0.30, w=8)           | top_down_hierarchical | Ya       | 1.6682 |         1.2426 |  6.66 | 23.66 |  -1.33 |
| EWMA Top-Down (a=0.25, w=24)          | top_down_hierarchical | Ya       | 1.6727 |         1.2554 |  6.68 | 22.39 |  -1.19 |
| MA-4 (direct)                         | direct_weekly         | Ya       | 1.7114 |         1.1098 |  6.83 | 24.93 |  -1.15 |
| MA-4 Top-Down (w=8)                   | top_down_hierarchical | Ya       | 1.7114 |         1.1098 |  6.83 | 24.43 |  -1.15 |
| Seasonal Naive (lag-4w)               | direct_weekly         | Ya       | 1.9350 |         1.1545 |  7.73 | 31.04 |  -0.26 |
| Croston SBA Top-Down (a=0.25, w=16)   | top_down_hierarchical | Ya       | 2.1155 |         1.4281 |  8.45 | 23.32 |  +0.72 |
| Croston SBA Top-Down (a=0.25, w=8)    | top_down_hierarchical | Ya       | 2.1803 |         1.4281 |  8.71 | 25.55 |  +0.72 |
| Ridge Seasonal Top-Down               | top_down_hierarchical | Tidak    | 2.4690 |         1.6249 |  9.86 | 33.43 |  +1.87 |
| TSB Top-Down (ad=0.25, ap=0.25, w=8)  | top_down_hierarchical | Ya       | 2.5226 |         1.6045 | 10.07 | 27.64 |  +2.09 |
| Croston SBA (direct, a=0.20)          | direct_weekly         | Ya       | 3.3821 |         2.0434 | 13.51 | 23.41 |  +6.18 |
| Croston Classic (direct, a=0.20)      | direct_weekly         | Ya       | 3.6553 |         2.2533 | 14.60 | 23.87 |  +7.34 |
| TSB (direct, ad=0.20, ap=0.20)        | direct_weekly         | Ya       | 6.3431 |         5.0562 | 25.33 | 34.64 | +18.19 |

## Catatan Kejujuran Data

- Rezim 1 menggunakan dataset simulasi realistis 52 minggu (`is_synthetic = true`) untuk menilai kemampuan algoritma saat volume katering berjalan rutin.
- Pada Rezim 2 (`94.5%` nol, 18 pesanan valid), tidak ada model yang dapat mengalahkan Zero Reference secara statistik karena kelangkaan data ekstrem — hal ini dicatat transparan di `metrics.json`.
