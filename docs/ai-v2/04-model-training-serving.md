# 04 — ML intent classifier training, calibration & serving

## Tujuan

Ganti binary relevance gate utama dengan classifier enam kelas yang dilatih sendiri (AI-02 V2). Pertahankan pipeline V1 dan model artifact untuk rollback, tetapi routing V2 harus terbukti menggunakan hasil model baru. Tidak perlu GPU untuk kandidat scikit-learn; jangan fine-tune LLM untuk menggantikan classifier.

## Eksperimen terkontrol

| ID            | Model/fitur                             | Kandidat tuning                      |
| ------------- | --------------------------------------- | ------------------------------------ |
| B1            | Word TF-IDF + MultinomialNB             | ngram (1,1)/(1,2), alpha             |
| B2            | Word TF-IDF + LogisticRegression        | C, class_weight, ngram               |
| B3            | Word + char TF-IDF + LogisticRegression | C, char ngram (3,5), min_df, weights |
| B4 (opsional) | Word + char TF-IDF + LinearSVC          | C, class_weight, calibration         |

Gunakan `Pipeline`/`FeatureUnion`, reproducible seed, versi dependency, dan group-aware stratified CV pada train saja. Pilih 5 fold bila jumlah kelompok per kelas mendukung; jika tidak, kurangi dan laporkan. `GridSearchCV(scoring='f1_macro')` atau pencarian setara, group IDs diteruskan ke splitter. Jangan fit TF-IDF sebelum split. Jangan hapus negasi (tidak/belum/bukan), gunakan Unicode normalization ringan dan uji preprocessing konsisten. class_weight/resampling hanya pada train folds, jika dibutuhkan; data v1 sudah seimbang.

```python
# Sketsa, sesuaikan dataset dan versi scikit-learn aktual.
from sklearn.pipeline import Pipeline, FeatureUnion
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GridSearchCV, StratifiedGroupKFold
pipe = Pipeline([
    ('features', FeatureUnion([
        ('word', TfidfVectorizer(ngram_range=(1, 2))),
        ('char', TfidfVectorizer(analyzer='char', ngram_range=(3, 5))),
    ])),
    ('clf', LogisticRegression(max_iter=2000, random_state=42))
])
cv = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42)
search = GridSearchCV(pipe, {'clf__C': [0.1, 1, 10]}, cv=cv,
                      scoring='f1_macro', refit=True)
# search.fit(train.text, train.intent, groups=train.group_id)
```

Contoh tersebut bukan training yang telah dijalankan. Tambahkan model pembanding, laporan validasi dan error analysis. Jangan memilih model hanya dari accuracy atau jumlah parameter. Evaluasi biaya inference CPU dan ukuran artifact. Jika menggunakan SVM untuk confidence, kalibrasi pada training/calibration groups yang independen dari fit; jangan gunakan decision score mentah sebagai probability. Logistic Regression juga perlu dicek reliability (Brier/ECE bila layak), validation threshold, coverage vs accuracy, top-1/top-2 margin; pisahkan calibration dari final test. Jika data terlalu sedikit untuk threshold per kelas, gunakan threshold global teruji dan laporkan batasannya.

## Model selection & reporting

Laporkan macro precision/recall/F1, accuracy, weighted F1, per-class report, confusion matrix 6×6, grouped CV score, validation, final held-out test dan independent challenge performance. Ukur inference latency p50/p95 di hardware target, warmup, ukuran artifact, training time; dokumentasikan hardware. Internal goals (bukan hasil): macro F1 ≥0,90 pada held-out, complaint recall ≥0,95, routing accuracy ≥0,90, OOD checklist 10/10. Laporkan uncertainty/coverage dan false rejection. Jika goal gagal, lakukan analisis kesalahan dan revisi dataset/model dengan versioning; jangan optimasi pada test. Final challenge hanya setelah freeze.

## Artifact & serving contract

Simpan artifact lengkap pipeline, model version, data hash/version, label order, training config, threshold/margin version, metrics report, environment lock. Joblib hanya dimuat dari artifact tepercaya (jangan menerima file model upload publik). Validasi checksum, schema label dan startup; fail safe jika rusak. Train offline, tidak saat request. Endpoint usulan (adaptasi route existing): `POST /api/v1/ml/predict-intent`, `GET /api/v1/ml/intent/metadata`. Preserve relevance endpoint V1 selama migrasi.

```json
{
  "intent": "complaint",
  "confidence": 0.91,
  "top_candidates": [
    { "intent": "complaint", "probability": 0.91 },
    { "intent": "transaction", "probability": 0.05 }
  ],
  "needs_clarification": false,
  "model_version": "intent-v2-example"
}
```

Nilai ilustratif. `confidence` adalah probabilitas kandidat teratas. Setiap item `top_candidates` memakai field `probability` (kontrak AI-10, PR #125), bukan `confidence`. Input tervalidasi, batas panjang, error typed, timeouts; tidak terima role dari user sebagai dasar route. Metadata tidak membuka dataset privat atau secret. Model dimuat sekali saat startup. Log versi model dan prediksi minimal, jangan simpan raw PII yang tidak diperlukan. Tambahkan unit test label mapping, artifact load, error path, serialization parity, inference latency benchmark, router integration. Contract changes disepakati dengan backend. Expose Swagger/OpenAPI sesuai konvensi repo.
