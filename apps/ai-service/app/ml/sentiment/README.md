# Sub-modul `sentiment` (`apps/ai-service/app/ml/sentiment`)

Modul Machine Learning untuk klasifikasi sentimen feedback pelanggan Catering Si Kembar (`AI-03` /
Issue `#18`, M2 Side Quest).

## 1. Struktur Modul

- `preprocess.py`: Utilitas normalisasi teks dan tokenisasi bahasa Indonesia (deterministic &
  idempotent, ekspansi singkatan ulasan chat seperti `bgt` → `sangat`, `ga`/`gak` → `tidak`, dll.).
- `train.py`: Pipeline pelatihan scikit-learn, generator dataset sintetis, penanganan _class
  imbalance_, hyperparameter tuning (`GridSearchCV` 5-fold `StratifiedKFold`), pencatatan _error
  analysis_, dan generator notebook eksperimen.
- `inference.py`: `SentimentClassifierService` dengan dukungan _dual-artifact_ (Pipeline lokal
  `.joblib` dan fallback _pure-Python_ `.json`), verifikasi ambang batas `needsAttention >= 0.75`,
  serta inferensi batch (maks. 100 item).
- `artifacts/`:
  - `sentiment_model.joblib`: Pipeline scikit-learn penuh (`TfidfVectorizer` + `LogisticRegression`).
  - `sentiment_model_weights.json`: Bobot matematis model pemenang untuk inferensi CI minimal tanpa
    dependensi ML tambahan.
  - `sentiment_metadata.json`: Metrik evaluasi holdout, perbandingan model, confusion matrix, dan
    analisis error.

## 2. Cara Pelatihan Ulang (Re-Train)

Jalankan perintah berikut dari direktori `apps/ai-service`:

```bash
uv run --no-sync python -m app.ml.sentiment.train
```

Perintah di atas akan:

1. Memperbarui dataset ulasan di `data/synthetic/sentiment_dataset.csv`.
2. Melatih dan membandingkan model `MultinomialNB` vs `LogisticRegression`.
3. Menjalankan hyperparameter tuning 5-fold Stratified CV.
4. Mengekspor ketiga artefak di folder `artifacts/`.
5. Menghasilkan notebook eksperimen tereksekusi di `notebooks/05_sentiment_analysis.ipynb`.

## 3. Hasil Evaluasi Model Aktual (v2.0 — Holdout + Unseen Challenge Set)

- **Dataset:** 420 ulasan dasar (`336` train / `84` holdout test) + `85` suplemen latih campuran/WA slang (`is_synthetic=true`, 0 overlap) + `80` ulasan uji _challenge_ unseen (komplain campuran, WA slang, jebakan negasi positif).
- **Akurasi Holdout:** 98.81% (`0.9881`)
- **F1-Score Holdout (Keluhan/Negative):** 98.46% (`0.9846`)
- **Challenge Accuracy / Macro F1 (n=80 unseen):** 87.50% (`0.8750`) / 86.98% (`0.8698`)
- **Mixed-Complaint `needsAttention` Recall (n=30):** 93.33% (`0.9333`, naik dari `0.0000` di baseline v1.0)
- **Rata-rata Latensi Inferensi Portable:** 0.534 ms (jauh di bawah SLA target < 50 ms).

### Perbandingan Model

| Model                                                | Holdout F1 | Challenge Acc | Challenge F1 | Mixed `needsAttn` Rec |
| ---------------------------------------------------- | ---------- | ------------- | ------------ | --------------------- |
| S1 Word TF-IDF + LR (base only, baseline)            | 0.9677     | 0.6375        | 0.6305       | 0.0000                |
| S3 Word+Char TF-IDF + LR (base + mixed supplement)   | 0.9688     | 0.8250        | 0.8210       | 0.4333                |
| S4 Word+Char TF-IDF + Calibrated LinearSVC           | 0.9846     | 0.8375        | 0.8298       | 0.7333                |
| S7 Word+Char TF-IDF + LR + Contrast-Aware Guard (v2) | 0.9846     | 0.8750        | 0.8698       | 0.9333                |

#### Alasan Pemilihan Model & Kalibrasi Probabilitas

`S7 (Negation-Aware Word+Char TF-IDF + LogisticRegression + Contrast-Aware Guard)` dipilih untuk produksi karena mempertahankan kalibrasi probabilitas `LogisticRegression` yang stabil (`Holdout F1 0.9846`, latensi `0.534 ms`), 100% portabel ke JSON pure-Python tanpa dependensi ML eksternal, serta menaikkan _recall_ eskalasi `needsAttention >= 0.75` pada ulasan campuran dari `0%` menjadi `93.33%`.

## 4. Error Analysis & Mixed Sentiment

- **Ulasan Campuran (_Mixed Sentiment_):** Model 2 kelas mengklasifikasikan sentimen berdasarkan
  bobot leksikal terkuat. Pada ulasan yang memuji rasa tetapi mengeluhkan keterlambatan atau kemasan
  penyok, model mendeteksi keluhan tersebut sebagai sinyal penting.
- **Indikator Prioritas (`needsAttention`):** Ditetapkan aktif (`true`) apabila sentimen bernilai
  `negative` dengan tingkat keyakinan skor `>= 0.75`, berguna untuk menyaring komplain darurat yang
  harus segera ditangani admin di Dasbor Analitik `FS-08`.

## 5. Kepatuhan Asah 2026

- Model dibangun mandiri menggunakan algoritma `scikit-learn` konvensional (TF-IDF +
  LogisticRegression).
- Tidak menggunakan AutoML, TensorFlow Hub, model pretrained HuggingFace, maupun API LLM berbayar.
- Seluruh data sintetis diberi label eksplisit `is_synthetic=true` tanpa data pribadi pelanggan (PII).
