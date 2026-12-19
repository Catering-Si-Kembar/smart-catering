# Ringkasan Eksperimen Multi-Model ML & Production Readiness — Smart Catering

Laporan ini merangkum seluruh eksperimen komparatif multi-algoritma, pengayaan data simulasi 52 minggu (`is_synthetic = true`), promosi artefak pemenang portabel (CPU-only, <5 ms), dan pengujian ML _best-practice_ pada `apps/ai-service`.

---

## 1. Pengayaan Data Simulasi Realistis (Demo & Benchmark)

- **Generator:** `data/synthetic/generate_demo_orders_52w.py` (`RANDOM_SEED = 42`, deterministik, 100% `is_synthetic = true`, zero PII)
- **Output:**
  - `data/synthetic/forecast_benchmark_52w.csv` — **265 pesanan / 340 item / 52 minggu unik** (Jan–Des 2026) dengan pola mingguan (korporat Tue–Thu, acara keluarga Fri–Sun) dan musiman Jogja (Syawal, wisuda, akhir tahun), konsentrasi 72% pada 6 menu favorit yang lengkap 6–9 item resep baku.
  - `data/synthetic/demo_upload_rekap_12_bulan.csv` — format identik `template-rekap-pesanan.csv`, tervalidasi **0 error** lewat parser backend `readUploadTable` + `buildUploadPlan`, siap diunggah di `/analitik` dengan _"Tandai sebagai data simulasi"_ aktif.

---

## 2. Hasil Eksperimen & Promosi Per Model

| Model                       | Kandidat Diuji                                                                                                 | Pemenang / Keputusan                                                                 | Metrik Sebelum (v1)                                                            | Metrik Sesudah (v2)                                                                                                                                                        | Laporan Lengkap                                                  |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| **Demand Forecasting**      | 19 model (Direct & Top-Down: MA, EWMA, Croston, SBA, TSB, HGB Poisson, Tweedie, RF, Ridge)                     | **Promoted v2.0:** `EWMA Top-Down (a=0.25, w=24)` (portable pure-Python)             | `MA-4 (direct)`: WAPE `171,14%` (sparse), `winner_beats_zero=false`            | **52w Realistic:** Total Volume WAPE **`22,60%`**, Per-Menu WAPE **`0,9480`** (`winner_beats_zero=true`, mengalahkan `MA-4` di rezim padat & sparse)                       | [`forecasting_benchmark.md`](forecasting_benchmark.md)           |
| **Sentiment Classifier**    | 7 model (Word, Word+Char, LR, Calibrated SVC, ComplementNB, SGD, Contrast Guard)                               | **Promoted v2.0:** `S7: Negation-Aware Word+Char TF-IDF + LR + Contrast-Aware Guard` | Holdout F1 `0,9677`, Challenge Acc `47,50%`, **Mixed `needsAttn` Rec `0,00%`** | Holdout F1 **`0,9846`**, Challenge Acc **`87,50%`** (+40.0 pp), **Mixed `needsAttn` Rec `93,33%`** (28/30), Latensi **`0,534 ms`**                                         | [`sentiment_benchmark.md`](sentiment_benchmark.md)               |
| **Intent Classifier V2**    | 7 model (LR, Sublinear Balanced LR, Calibrated SVC, SGD, ComplementNB, Soft-Voting Ensemble) + Confidence-Gate | **Keep `B3` (`intent_v2.2.0`) + Confidence-Gated SLM Escalation**                    | Test F1 `0,908`, Challenge F1 `0,705` (tanpa gate)                             | Fast-path (`conf>=0.65, margin>=0.15`) di Challenge Set: Akurasi jalur cepat **`85,9%–88,7%`**; `I5 (SGD)` unggul raw Challenge F1 (`0,734`) namun kalibrasi lebih longgar | [`intent_relevance_benchmark.md`](intent_relevance_benchmark.md) |
| **Relevance Classifier V1** | Audit adversarial 60 pesan WA-slang _unseen_ (`relevance_v1` vs `intent_v2`)                                   | **Konsolidasi routing chat utama ke Intent V2** (V1 legacy fallback)                 | Holdout sintetis `100%` (over-optimistic pada 97 sampel)                       | Pada 60 pesan WA-slang _unseen_: `relevance_v1` turun ke **`83,33%`**, sedangkan **`intent_v2` mencapai `100,0%` (60/60)**                                                 | [`intent_relevance_benchmark.md`](intent_relevance_benchmark.md) |

---

## 3. Cakupan Suite Testing Best-Practice (`apps/ai-service/tests/test_ml_best_practices.py`)

1. **Data Integrity & Anti-Leakage Gate:** pembuktian `0` overlap baris antara train, holdout, dan challenge set + validasi label `is_synthetic = true` + validasi katalog 52 minggu.
2. **Time-Series Causality Proof:** mutasi ekstrem (+99.999 porsi) pada minggu masa depan `t+1` dibuktikan tidak mengubah satu bit pun fitur pada minggu `<= t`.
3. **Behavioral, Directional & Invariance Tests (Forecasting):** menguji seluruh 10 konfigurasi portable engine (`ma`, `ewma`, `croston`, `sba`, `tsb`, `seasonal_naive`, `topdown_*`) atas determinisme, non-negativitas, skalabilitas monotonik (2× permintaan → prediksi meningkat), dan SLA latensi 52 minggu `< 100 ms`.
4. **CheckList-Style NLP Tests (Sentiment v2.0):**
   - _Minimum Functionality Test (MFT)_: 5 kasus komplain campuran (_"enak tapi telat 40 menit"_, _"lupa sambal"_, _"dus penyok"_) wajib `negative` & `needsAttention = True`.
   - _Negation Invariance Traps_: 5 pujian bernegasi (_"tidak terlambat"_, _"tidak ada yang kurang"_, _"tidak mengecewakan"_) wajib tetap `positive` & `needsAttention = False`.
   - _Perturbation Invariance_: huruf kapital, spasi ekstra, dan tanda baca tidak mengubah prediksi.
   - _Unseen Challenge Regression Gate_: akurasi ≥ `80%`, recall eskalasi campuran ≥ `85%`, latensi portable `< 10 ms`.
5. **Adversarial WA-Slang Gate (Intent V2 vs Relevance V1):** memverifikasi determinisme, latensi `< 15 ms`, dan keunggulan `intent_v2` atas `relevance_v1` pada 60 pesan WA informal _unseen_.
