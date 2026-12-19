# Modul `ml` (`apps/ai-service/app/ml`)

Batas modul untuk model machine learning milik tim pada layanan Python AI (`@smart-catering/ai-service`). Seluruh model dilatih mandiri dengan `scikit-learn` (tanpa AutoML dan tanpa model pretrained) memakai data sintetis/terkurasi berlabel `is_synthetic = true`. Modul ini terdiri dari empat sub-modul:

| Sub-modul                               | Model aktif (versi)                                                  | Tugas                                                                          | Endpoint                                         |
| --------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------ |
| [`intent/`](intent/README.md)           | Intent Classifier V2.3 (`intent_v2.3.0`, B3 Word+Char TF-IDF + LR)   | Routing 6 kelas pesan untuk router AI V2 (`AI-10`)                             | `POST /api/v1/ml/predict-intent`                 |
| [`relevance/`](relevance/README.md)     | Relevance Classifier (`relevance_lr_v1.0`, TF-IDF + LR)              | Relevansi 2 kelas (`relevant` vs `out_of_domain`) untuk jalur RAG V1 (`AI-02`) | `POST /api/v1/ml/predict-relevance`              |
| [`sentiment/`](sentiment/README.md)     | Sentiment Classifier v2.0 (`sentiment_lr_v2.0`, S7 + Contrast Guard) | Sentimen ulasan pelanggan dan penanda `needsAttention` (`AI-03`)               | `POST /api/v1/ml/predict-sentiment` (+ `/batch`) |
| [`forecasting/`](forecasting/README.md) | Demand Forecasting v2.0 (`EWMA Top-Down`, `a=0.25`, `w=24`)          | Estimasi porsi mingguan per menu, horizon 1-4 minggu (`DS-04`/`DS-05`)         | `POST /api/v1/ml/forecast/demand`                |

Metrik evaluasi tiap model tercatat di file metadata pada folder `artifacts/` masing-masing dan dirangkum di [README utama](../../../../README.md#evaluasi-model-ai-dan-ood).

## Artefak dan cara memuat

| Sub-modul     | Di repo (dipakai produksi)                                | Git-ignored (unduh dari Drive)     |
| ------------- | --------------------------------------------------------- | ---------------------------------- |
| `intent`      | `intent_model_weights.json`, `intent_metadata.json`       | `intent_model.joblib`              |
| `relevance`   | `relevance_model_weights.json`, `relevance_metadata.json` | `relevance_model.joblib`           |
| `sentiment`   | `sentiment_model_weights.json`, `sentiment_metadata.json` | `sentiment_model.joblib`           |
| `forecasting` | `forecast_spec.json`, `metrics.json`                      | tidak ada (EWMA tidak perlu _fit_) |

- Setiap service (`IntentClassifierService`, `RelevanceClassifierService`, `SentimentClassifierService`) memakai pipeline `.joblib` bila file tersebut ada dan extra `ml` terpasang. Bila tidak, service otomatis memakai bobot JSON portabel pure-Python dengan probabilitas setara (diuji `tests/test_*_ml_pipeline.py`).
- Intent hanya memuat `.joblib` bila sha-nya sama dengan `joblibSha256` di metadata, dan bobot JSON diverifikasi dengan `weightsSha256`. Sentiment memeriksa `joblib_sha256`. Metadata relevance tidak menyimpan sha joblib.
- `DemandForecastingService` memuat `forecast_spec.json` dan `metrics.json`. Nilai EWMA dihitung saat inferensi dari riwayat pesanan pada request.
- Image Docker produksi (`infra/docker/ai-service.Dockerfile`) tidak melatih model dan hanya membawa file yang ada di checkout git, sehingga produksi memakai bobot JSON.

File `.joblib` hasil training commit `c620c4c` tersedia di folder Google Drive [Folder Model ML - Smart Catering A26-CS105](https://drive.google.com/drive/folders/1kT99ZFtLsFzGFACQ-8g07N7kDGYus15Y?usp=sharing) (dapat dibuka siapa pun yang memiliki tautan). Panduan unduh, checksum, dan contoh kode ada di [README utama](../../../../README.md#tautan-model-ml).

## Melatih ulang

Paket ML dideklarasikan sebagai extra opsional `ml` pada `apps/ai-service/pyproject.toml` (`scikit-learn==1.9.1`, `joblib`, `pandas`). Jalankan dari `apps/ai-service`:

```bash
uv sync --frozen --extra ml
uv run --extra ml python -m app.ml.intent.train train            # CV, validation, ekspor
uv run --extra ml python -m app.ml.intent.train evaluate-final   # metrik test + challenge v2 beku
uv run --extra ml python -m app.ml.relevance.train
uv run --extra ml python -m app.ml.sentiment.train_experiment --promote
uv run --extra ml python -m app.ml.forecasting.train_experiment --promote
```

Catatan:

- Model sentiment produksi (S7 v2.0) dihasilkan oleh `sentiment.train_experiment --promote`. Perintah lama `python -m app.ml.sentiment.train` masih menghasilkan baseline v1.0 dan akan menimpa artefak v2.0.
- Training menulis ulang bobot JSON, metadata, dan notebook. Periksa `git diff` sebelum commit: angka latensi dan waktu training akan berubah walau bobotnya identik.
- `forecasting.train_experiment --promote` menghasilkan `forecast_spec.json` yang sama, tetapi angka `metrics.json` berbeda dari versi yang di-commit karena benchmark `data/synthetic/forecast_benchmark_52w.csv` diubah di PR `#179` setelah metrik dibuat.
