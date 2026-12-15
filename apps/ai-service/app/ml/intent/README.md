# Intent Classifier V2 (AI-10)

Classifier 6 kelas untuk router V2: `product_inquiry`, `transaction`, `complaint`, `business_operations`, `other`, dan `out_of_domain`. Classifier ini menggantikan relevance gate biner V1. Endpoint V1 `/api/v1/ml/predict-relevance` tetap dipertahankan untuk rollback.

## File

| File                                  | Isi                                                                                                                     |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `preprocess.py`                       | Normalisasi (NFKC, casefold, angka → `num`, ejaan WA), analyzer word (1-2) dan char_wb (3-5). Kata negasi dipertahankan |
| `train.py`                            | Eksperimen B1–B4, `StratifiedGroupKFold(5)`, kalibrasi threshold, ekspor, `evaluate-final`                              |
| `inference.py`                        | `IntentClassifierService`: joblib bila tersedia, fallback JSON pure-Python                                              |
| `artifacts/intent_model.joblib`       | Pipeline sklearn (git-ignored)                                                                                          |
| `artifacts/intent_model_weights.json` | Bobot portable (vocabulary, idf, coef, intercept, threshold)                                                            |
| `artifacts/intent_metadata.json`      | Versi, hash data, perbandingan model, metrik, kalibrasi, runtime, parity fixtures                                       |

## Perintah

```bash
# dari apps/ai-service
uv sync --extra ml
uv run --extra ml python -m app.ml.intent.train train           # CV + validation + ekspor
uv run --extra ml python -m app.ml.intent.train evaluate-final  # hanya setelah challenge set beku
```

`evaluate-final` menolak berjalan selama `data/intent/raw_manifest.json` belum mencatat `challenge_set.frozen: true`. Perintah ini juga tidak mengubah bobot model, hanya menambahkan metrik test dan challenge ke metadata.

## Kontrak

`POST /api/v1/ml/predict-intent` (dengan `X-Internal-Token`):

```json
{
  "intent": "transaction",
  "confidence": 0.8123,
  "top_candidates": [{ "intent": "transaction", "probability": 0.8123 }],
  "needs_clarification": false,
  "model_version": "intent_v2.0.0"
}
```

- `needs_clarification` bernilai true bila `confidence < confidenceThreshold` atau selisih top-1 dan top-2 `< marginThreshold`. Kedua nilai dipilih di validation.
- Confidence adalah skor model, bukan jaminan kebenaran.
- Intent bukan otorisasi. Router (M3) tetap wajib memeriksa role dan akses sebelum memanggil agent atau tool.

## Catatan

- Model ini text-only. Baris follow-up yang butuh `context` tidak dipakai untuk training. Follow-up ditangani router lewat state percakapan.
- Data training sebagian besar sintetis. Lihat `data/intent/README.md` dan evaluasi final di `apps/ai-service/README.md`.
- Di challenge set independen, macro-F1 0.779 dan recall `complaint` 0.55. Model cenderung membaca keluhan yang tidak biasa sebagai `out_of_domain`. Router jangan menolak hanya berdasarkan label ini.
