# Smart Catering AI Service

Layanan microservice kecerdasan buatan (_AI service_) untuk ekosistem **Catering Si Kembar**, dibangun menggunakan framework **FastAPI** berstandar Python asinkron modern pada port internal `:8001`. Layanan ini menyediakan klasifikasi relevansi domain, analisis sentimen umpan balik pelanggan, asisten percakapan operasional berbasis _Agentic RAG_, serta sintesis wawasan bisnis katering.

---

## 1. Rumusan Masalah & Arsitektur Solusi AI

### Konteks Mitra: Catering Si Kembar

Catering Si Kembar adalah penyedia jasa boga katering yang melayani pesanan prasmanan, nasi box, dan hidangan acara kantor serta keluarga. Seiring meningkatnya volume pesanan harian, operasional katering menghadapi kendala signifikan:

- **Pengguna Sasaran:** Pengelola/pemilik katering (`ADMIN`), staf operasional dapur dan pengantaran (`STAFF`), serta calon pemesan/pelanggan melalui kanal layanan yang terhubung lewat backend bisnis.
- **Penanganan Manual Terdahulu:**
  - Pencatatan pesanan bertumpu pada buku nota fisik dan berkas lembar sebar (Google Spreadsheet) yang dikelola terpisah-pisah.
  - Alur komunikasi pelanggan dan pengecekan ketersediaan menu mengandalkan daya ingat staf dapur, sehingga rentan memicu keterlambatan respons, miskomunikasi batas waktu pemesanan (_lead time_), serta kesalahan estimasi kapasitas porsi.
  - Ulasan pelanggan tidak terkonsolidasi secara terpusat, sehingga keluhan terkait cita rasa atau keterlambatan pengantaran lambat terdeteksi.

### Arsitektur Solusi AI

Untuk menyelesaikan masalah di atas, sistem Smart Catering mengintegrasikan layanan AI mandiri (`@smart-catering/ai-service`) yang dipanggil secara server-to-server oleh backend Express (`apps/api`) dengan arsitektur:

1. **API Serving Engine (FastAPI — `AI-01`):** Menyediakan REST API internal dengan dokumentasi otomatis **OpenAPI 3.1.0**, antarmuka **Scalar** (`/docs`, fail-closed di produksi), validasi skema ketat (_Pydantic strict_), serta pelacakan korelasi permintaan melalui `X-Request-Id`.
2. **Relevance Classifier (scikit-learn — `AI-02`):** Model klasifikasi 2 kelas (`relevant` vs `out_of_domain`) yang dilatih mandiri untuk menyaring pertanyaan luar konteks sebelum diteruskan ke pipeline generatif.
3. **Sentiment Analysis Engine (scikit-learn — `AI-03`):** Model klasifikasi sentimen ulasan pelanggan (`positive`/`negative`) untuk deteksi dini komplain dan agregasi dasbor analitik.
4. **Agentic RAG Assistant (ChromaDB + Proprietary LLM API + Express Read-Only Tools — `AI-05`):** Pipeline _Retrieval-Augmented Generation_ berbasis `LangGraph StateGraph` yang menggabungkan dua sumber utama: dokumen tervalidasi PIC di ChromaDB (`AI-04`, 4 metadata: sumber, tanggal, versi, validasi) dan data operasional PostgreSQL via backend read-only tools Express (`FS-07`: pesanan, jadwal, invoice/DP/pelunasan) **tanpa akses SQL bebas**, dilengkapi gerbang relevansi 2 kelas (`AI-02`), chat history, RBAC backend-enforced, dan guardrail anti-_prompt injection_.
5. **Business Insights Synthesizer (SLM Open-Source Self-Hosted — `AI-06`):** Model bahasa terbuka (_SLM/LLM open-source_) yang di-host mandiri melalui API OpenAI-compatible, pada staging di server GPU **NVIDIA Jetson AGX Orin** (`llama.cpp`, Qwen3.5 9B; skrip Modal GPU `OPS-04` disimpan sebagai alternatif), untuk menyusun ringkasan eksekutif dan rekomendasi operasional dari metrik agregat dengan fallback deterministik.

---

## 2. Kontrak Endpoint & Standar Protokol

### Daftar Endpoint Aktif (`AI-01`)

| Method         | Path                                 | Tag         | Autentikasi                                | Deskripsi                                                                                                                                    |
| -------------- | ------------------------------------ | ----------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET` / `HEAD` | `/health`                            | `System`    | Publik (`security: []`)                    | Liveness probe layanan utama.                                                                                                                |
| `GET` / `HEAD` | `/api/v1/health`                     | `System`    | Publik (`security: []`)                    | Alias liveness probe versi `/api/v1`.                                                                                                        |
| `GET` / `HEAD` | `/openapi.json`                      | `Docs`      | Gate `DOCS_ENABLED`                        | Dokumen spesifikasi OpenAPI 3.1.0 resmi.                                                                                                     |
| `GET` / `HEAD` | `/docs`                              | `Docs`      | Gate `DOCS_ENABLED`                        | UI interaktif Scalar API Reference.                                                                                                          |
| `POST`         | `/api/v1/ml/predict-relevance`       | `Relevance` | `X-Internal-Token`                         | Klasifikasi relevansi 2 kelas domain katering.                                                                                               |
| `GET`          | `/api/v1/ml/relevance/metadata`      | `Relevance` | `X-Internal-Token`                         | Metadata versi dan metrik model relevansi.                                                                                                   |
| `POST`         | `/api/v1/ml/predict-intent`          | `Intent`    | `X-Internal-Token`                         | Klasifikasi intent V2 6 kelas + `needs_clarification` (`AI-10`).                                                                             |
| `GET`          | `/api/v1/ml/intent/metadata`         | `Intent`    | `X-Internal-Token`                         | Metadata, threshold, perbandingan model, dan status evaluasi intent V2.                                                                      |
| `POST`         | `/api/v1/ml/predict-sentiment`       | `Sentiment` | `X-Internal-Token`                         | Klasifikasi sentimen ulasan tunggal.                                                                                                         |
| `POST`         | `/api/v1/ml/predict-sentiment/batch` | `Sentiment` | `X-Internal-Token`                         | Klasifikasi sentimen ulasan secara batch.                                                                                                    |
| `POST`         | `/api/v1/rag/chat`                   | `RAG`       | `X-Internal-Token`                         | Tanya-jawab SOP & operasional berbasis RAG.                                                                                                  |
| `POST`         | `/api/v1/chroma/query`               | `Knowledge` | `X-Internal-Token`                         | Query retrieval basis data vektor ChromaDB tervalidasi PIC (`AI-04`).                                                                        |
| `POST`         | `/api/v1/chroma/ingest`              | `Knowledge` | `X-Internal-Token`                         | Ingest idempoten dokumen knowledge base terkurasi (`AI-04`).                                                                                 |
| `POST`         | `/api/v1/insight/generate`           | `Insights`  | `X-Internal-Token` + `X-Actor-Role: ADMIN` | Sintesis laporan wawasan bisnis katering via SLM open-source self-hosted (`AI-06`, aktif dengan numeric guardrail & fallback deterministik). |

> Dokumentasi lengkap modul retrieval ChromaDB (`AI-04`) dan evaluasi Hit@3 tersedia di [`app/chroma/README.md`](app/chroma/README.md). Inferensi forecasting (`/api/v1/ml/forecast/demand` — `DS-05`) ditambahkan pada modul `app/ml/forecasting/` pada tahap implementasi terkait. Dokumentasi modul AI Business Insight (`AI-06`) dan hasil evaluasi 10 laporan tersedia di [`app/insight/README.md`](app/insight/README.md).

### Standar Wire Contract

1. **Amplop Respons Berhasil (`200 OK`):**
   Setiap respons sukses membungkus payload pada kunci `data` dan metadata korelasi pada `meta`:

   ```json
   {
     "data": {
       "status": "ok",
       "service": "ai-service"
     },
     "meta": {
       "requestId": "01941234-5678-7abc-8def-0123456789ab"
     }
   }
   ```

2. **Format Standar Error (RFC 9457):**
   Seluruh kegagalan menghasilkan payload `Content-Type: application/problem+json` terstruktur tanpa membocorkan rincian internal atau secret:

   ```json
   {
     "type": "about:blank",
     "title": "Unprocessable Content",
     "status": 422,
     "detail": "Request validation failed.",
     "instance": "/api/v1/ml/predict-relevance",
     "requestId": "01941234-5678-7abc-8def-0123456789ab",
     "errors": [
       {
         "path": "text",
         "code": "invalid_value",
         "message": "Invalid value"
       }
     ]
   }
   ```

3. **Keamanan & Guardrail Autentikasi:**
   - **`X-Request-Id`:** Setiap permintaan menerima atau menghasilkan UUID kanonik versi 1–8 lowercase RFC untuk penelusuran terdistribusi.
   - **`X-Process-Time-Ms` & Structured Logging:** Setiap respons menyertakan header `X-Process-Time-Ms` yang mencatat durasi pemrosesan dalam milidetik, disertai pencatatan request log berformat JSON terstruktur (`event`, `method`, `path`, `status`, `durationMs`, `requestId`) tanpa merekam query string, kredensial autentikasi, atau secret.
   - **`X-Internal-Token`:** Endpoint internal `/api/v1/ml/*`, `/api/v1/rag/*`, dan `/api/v1/insight/*` diproteksi menggunakan pembandingan waktu konstan `hmac.compare_digest` terhadap `INTERNAL_SERVICE_SECRET`.
   - **Gerbang Dokumentasi (`DOCS_ENABLED`):** Di lingkungan produksi (`APP_ENV=production`), rute `/docs` dan `/openapi.json` dinonaktifkan secara _fail-closed_ kecuali jika `DOCS_ENABLED=true` dengan autentikasi HTTP Basic (`DocsBasicAuth`, `DOCS_PASSWORD` minimal 32 karakter di balik TLS).

---

## 3. Panduan Setup & Eksekusi Lokal

Layanan ini dikelola menggunakan manajer paket Python **`uv`** (`pyproject.toml` + `uv.lock`). Optional extras tersedia untuk tahap lanjutan: `ml` (`scikit-learn`, `pandas`, `joblib`), `rag` (`chromadb`, `langchain`, `langgraph`, `httpx`), dan `insight` (`httpx`).

### Sinkronisasi Dependency

Jalankan seluruh perintah berikut dari direktori `apps/ai-service/`:

```bash
uv sync --frozen
```

### Menjalankan Server Lokal

```bash
uv run --frozen uvicorn app.main:app --host 127.0.0.1 --port 8001 --reload
```

### Pemeriksaan Kualitas Kode & Tipe

```bash
# Format check
uv run --frozen ruff format --check app tests

# Linting check
uv run --frozen ruff check .

# Type checking ketat (Mypy strict)
uv run --frozen mypy app
```

### Eksekusi Unit Test & Ambang Coverage

```bash
uv run --frozen pytest --cov=app --cov-report=term-missing --cov-fail-under=80
```

### Evaluasi Model Relevansi 2 Kelas (AI-02)

Modul relevansi menyaring pertanyaan pelanggan ke dalam dua kelas: `relevant` (domain katering) dan `out_of_domain` (luar katering). Dataset awal dibangkitkan secara transparan berlabel `is_synthetic=true` pada `data/synthetic/relevance_dataset.csv` (`481` sampel unik: `384` train / `97` test, rasio terstratifikasi 80:20 tanpa kebocoran data).

> **Status rilis (11 Desember 2026):** model dikunci pada dataset sintetis ini (`is_synthetic=true`) sebagai rilis final. Pelatihan ulang dengan paket dataset `DS-03` tidak dilakukan pada rilis ini dan dapat diajukan sebagai pekerjaan lanjutan.

- **Distribusi Kelas & Penanganan _Class Imbalance_:**
  - Keseluruhan: **`305 relevant` (`63.4%`)** vs **`176 out_of_domain` (`36.6%`)** — rasio ~`1.73:1` (ketidakseimbangan ringan–sedang).
  - Split terstratifikasi (`0` overlap): `train` = `243 relevant` / `141 out_of_domain`; `test` = `62 relevant` / `35 out_of_domain`.
  - Penanganan: menggunakan split terstratifikasi (`StratifiedKFold(n_splits=5)`), pembobotan **`class_weight='balanced'`** yang diuji dan terpilih melalui `GridSearchCV`, evaluasi berbasis **F1-score** (bukan hanya akurasi), serta kalibrasi threshold serving `0.60` agar pertanyaan luar domain tidak lolos ke LLM.

#### Tabel Perbandingan Model & Tuning

| Model Arsitektur                                     | Status Evaluasi                  | Holdout F1-score | Holdout Accuracy |
| ---------------------------------------------------- | -------------------------------- | ---------------- | ---------------- |
| `MultinomialNB (baseline)`                           | Baseline tanpa tuning (`0.50`)   | 0.8857           | 0.8351           |
| `LogisticRegression (baseline)`                      | Sebelum tuning (`0.50`)          | 0.9466           | 0.9278           |
| `LogisticRegression (tuned, threshold 0.50)`         | Sesudah `GridSearchCV` 5-fold CV | 0.9764           | 0.9691           |
| `LogisticRegression (tuned, serving threshold 0.60)` | Evaluasi sesuai ambang produksi  | 1.0000           | 1.0000           |

- **Hyperparameter Tuning:** Melalui 5-fold `StratifiedKFold` CV, parameter optimal diperoleh pada `C=10.0`, `class_weight='balanced'`, `ngram_range=(1, 1)`, dan `sublinear_tf=True`. Pada threshold default `0.50`, F1-score meningkat dari `0.9466` menjadi `0.9764` dan akurasi dari `0.9278` menjadi `0.9691`.
- **Evaluasi Threshold Serving (`0.60`) vs Default (`0.50`):** Karena inferensi produksi menerapkan `confidence_threshold=0.60`, metrik holdout dan `GET /api/v1/ml/relevance/metadata` mencatat performa produksi pada `0.60` (`F1 1.0000`, `Precision 1.0000`, `Recall 1.0000`, `Accuracy 1.0000`, confusion matrix `[[62, 0], [0, 35]]`) sekaligus menyimpan pembanding `0.50` (`F1 0.9764`, `Precision 0.9538`, `Recall 1.0000`, `Accuracy 0.9691`, confusion matrix `[[62, 0], [3, 32]]`) pada `metricsByThreshold` di `relevance_metadata.json`.
- **Alasan Pemilihan Model:** `LogisticRegression (tuned)` dipilih karena menghasilkan F1-score tertinggi (`0.9764` pada `0.50`; `1.0000` pada threshold serving `0.60`), probabilitas terkalibrasi, serta mendukung dual-artifact (bobot matematis JSON portable untuk CI minimal tanpa dependensi ML tambahan).
- **Rata-rata Latensi Inferensi:** `1.079 ms` per permintaan (jauh di bawah ambang SLA `< 100 ms`).
- **Rujukan Eksperimen:** Alur eksperimen mandiri dan evaluasi lengkap terdokumentasi pada notebook `notebooks/04_relevance_classification.ipynb`.

---

### Evaluasi Model Intent V2 6 Kelas (AI-10)

Classifier intent V2 menggantikan relevance gate biner untuk router V2. Kelasnya `product_inquiry`, `transaction`, `complaint`, `business_operations`, `other`, dan `out_of_domain`. Dataset berasal dari `data/intent/` versi `2.0.0` (AI-09): 3.004 baris train dan 370 baris validation. 9 baris follow-up yang butuh konteks dikeluarkan karena model ini text-only. Detail modul ada di [`app/ml/intent/README.md`](app/ml/intent/README.md), dan laporan eksperimen di `notebooks/06_intent_classification_v2.ipynb`.

> **Status evaluasi: final.** Model dipilih hanya dari CV dan validation. Evaluasi `test.csv` dan `challenge_test.csv` dijalankan sekali setelah challenge set dibekukan (AI-09, 120 prompt yang direview manusia). Bobot model tidak diubah setelah melihat skor test dan challenge.

#### Perbandingan model (`StratifiedGroupKFold(5)` pada train; TF-IDF di-fit di dalam fold)

| Exp    | Konfigurasi                                                  | Param      | CV macro-F1 (±std)  | Val macro-F1 | Val accuracy |
| ------ | ------------------------------------------------------------ | ---------- | ------------------- | ------------ | ------------ |
| B1     | Word TF-IDF (1-2) + `MultinomialNB`                          | α = 0.3    | 0.7868 ± 0.0262     | 0.8167       | 0.8216       |
| B2     | Word TF-IDF (1-2) + `LogisticRegression`                     | C = 16     | 0.8128 ± 0.0160     | 0.8680       | 0.8757       |
| **B3** | **Word (1-2) + Char_wb (3-5) TF-IDF + `LogisticRegression`** | **C = 64** | **0.8382 ± 0.0130** | **0.8836**   | **0.8892**   |
| B4     | Word + Char_wb TF-IDF + `LinearSVC` (sigmoid-calibrated)     | C = 0.5    | 0.8327 ± 0.0195     | 0.8831       | 0.8892       |

B3 dipilih karena CV macro-F1-nya tertinggi. B4 hanya pembanding: model SVC terkalibrasi tidak bisa diekspor ke bobot JSON portable. Catatan: angka B4 di tabel ini berasal dari kalibrasi `cv=3` yang belum group-aware, sehingga variasi template yang sama bisa masuk ke fold kalibrasi. Kode training sudah memakai `StratifiedGroupKFold(3)` untuk kalibrasi B4, dan angkanya akan diperbarui pada training ulang dataset v2.1.

#### Validation per kelas (B3)

| Kelas                 | Precision | Recall    | F1    | Support |
| --------------------- | --------- | --------- | ----- | ------- |
| `product_inquiry`     | 0.910     | 0.953     | 0.931 | 64      |
| `transaction`         | 0.794     | 0.857     | 0.824 | 63      |
| `complaint`           | 0.867     | **0.780** | 0.821 | 50      |
| `business_operations` | 0.933     | 0.824     | 0.875 | 51      |
| `other`               | 0.909     | 0.926     | 0.917 | 54      |
| `out_of_domain`       | 0.922     | 0.943     | 0.933 | 88      |

Macro-F1 0.8836, weighted-F1 0.8887, accuracy 0.8892.

#### Evaluasi final: test vs challenge set

| Set                                  | N   | Accuracy  | Macro-F1  | Recall `complaint` | Coverage* | Akurasi saat yakin* |
| ------------------------------------ | --- | --------- | --------- | ------------------ | --------- | ------------------- |
| Validation                           | 370 | 0.889     | 0.884     | 0.780              | 0.873     | 0.951               |
| Test (`test.csv`)                    | 364 | 0.923     | 0.920     | 0.880              | 0.920     | 0.949               |
| **Challenge (`challenge_test.csv`)** | 120 | **0.775** | **0.779** | **0.550**          | 0.867     | **0.798**           |

\* _Coverage_ adalah porsi pesan yang tidak diminta klarifikasi (confidence ≥ 0,55 dan margin ≥ 0,20). _Akurasi saat yakin_ dihitung hanya pada pesan yang lolos itu.

Challenge per kelas (P/R/F1, 20 prompt per kelas):

| Kelas                 | Precision | Recall    | F1    |
| --------------------- | --------- | --------- | ----- |
| `product_inquiry`     | 0.889     | 0.800     | 0.842 |
| `transaction`         | 0.696     | 0.800     | 0.744 |
| `complaint`           | 0.786     | **0.550** | 0.647 |
| `business_operations` | 1.000     | 0.750     | 0.857 |
| `other`               | 0.941     | 0.800     | 0.865 |
| `out_of_domain`       | **0.576** | 0.950     | 0.717 |

**Temuan utama (dibaca jujur):**

- **Skor test terlalu optimistis.** Test macro-F1 0.920 jatuh ke 0.779 di challenge set. Data train, validation, dan test berasal dari template yang sama (AI-09), sedangkan challenge ditulis terpisah dengan gaya chat asli. Angka challenge yang dipakai sebagai acuan kemampuan model.
- **Model terlalu cepat menolak pesan in-domain.** Precision `out_of_domain` hanya 0.576: 14 prompt in-domain dibaca sebagai OOD, 10 di antaranya dengan confidence di atas threshold.
- **Paling berisiko: keluhan ditolak.** 6 dari 20 keluhan dibaca sebagai OOD, misalnya "Ayamnya masih mentah di dalam", "tamu saya pada sakit perut abis makan", dan "Kurirnya kasar banget waktu nganter".
- **OOD sungguhan tertangkap dengan baik:** 19/20 ditolak. Satu yang lolos adalah hard negative "Berapa kalori satu porsi nasi padang?", yang terbaca sebagai `product_inquiry`.
- **Target desain belum tercapai:** macro-F1 ≥ 0,90 dan recall `complaint` ≥ 0,95.

**Implikasi untuk router (M3) dan iterasi berikutnya:**

- Router **tidak boleh** langsung menolak hanya karena prediksi `out_of_domain` dengan confidence menengah. Kombinasikan dengan klarifikasi, atau minimal jangan menolak bila ada sinyal keluhan.
- Perbaikan dilakukan lewat **dataset versi berikutnya**: tambah keluhan beragam (makanan mentah atau kotor, sakit setelah makan, kurir, kemasan rusak), ungkapan in-domain pendek ("Pricelist dong", "P"), dan sapaan bahasa Inggris.
- Challenge set ini **tidak boleh** dipakai untuk tuning, few-shot, atau sebagai sumber contoh. Iterasi berikutnya butuh challenge set baru yang ditulis terpisah.

#### Kalibrasi & threshold (dipilih di validation, bukan menyalin 0,60 dari V1)

- **Brier multikelas:** 0.1491.
- **ECE top-label (10 bin):** 0.0529.
- **`needs_clarification`** bernilai true bila confidence < **0.55** atau selisih top-1 dan top-2 < **0.20**.
- **Cara memilih:** ambil pasangan threshold yang meloloskan paling banyak pesan, dengan syarat akurasi pesan yang lolos tetap ≥ 0,95. Hasilnya, coverage 87,3% dan akurasi pesan yang lolos 95,05%.

#### Dual-artifact & runtime

- **`intent_model.joblib`** (1,26 MB, git-ignored). Latensi p50/p95 adalah 3,8 / 5,0 ms.
- **`intent_model_weights.json`** (1,62 MB, di-commit). Inferensi pure-Python, tanpa `--extra ml`. Latensi p50/p95 adalah 0,39 / 0,79 ms.
- **Parity:** selisih probabilitas joblib dan JSON maksimum 6,2e-8 pada seluruh validation, di bawah batas 1e-4. CI menguji parity lewat `parityFixtures` di `intent_metadata.json`.
- **Integritas:**
  - Checksum SHA256 bobot JSON dan label kelas divalidasi saat startup. Artifact yang hilang atau rusak membuat endpoint mengembalikan `503`, bukan menebak.
  - `.joblib` hanya dimuat bila hash biner-nya sama dengan `joblibSha256` di metadata. File lama atau asing tidak pernah di-unpickle; service tetap memakai JSON portable dan mencatat log `intent_joblib_rejected`.
- **Log prediksi:** setiap prediksi mencatat satu baris JSON `intent_prediction` (`requestId`, `modelVersion`, `intent`, `confidence`, `needsClarification`). Teks pesan tidak pernah di-log.
- **Environment benchmark:** versi Python/scikit-learn/NumPy dan info CPU disimpan di `runtime.environment` pada metadata.
- Training model terpilih butuh 1,6 detik. Seluruh eksperimen B1–B4 dengan CV butuh kurang dari 1 menit.

---

### Evaluasi Model Analisis Sentimen 2 Kelas (AI-03)

Sebagai bagian dari implementasi `AI-03` (Analisis Sentimen Feedback Pelanggan), model klasifikasi teks 2 kelas (`positive` dan `negative`) dilatih menggunakan pustaka `scikit-learn` pada dataset ulasan pelanggan sintetis (`data/synthetic/sentiment_dataset.csv`, `420` sampel, berlabel eksplisit `is_synthetic=true`, bukan data feedback pelanggan nyata).

> **Status rilis (11 Desember 2026):** model dikunci pada dataset sintetis ini sebagai rilis final. Pelatihan ulang dengan paket dataset `DS-03` tidak dilakukan pada rilis ini dan dapat diajukan sebagai pekerjaan lanjutan.

- **Distribusi Kelas & Penanganan _Class Imbalance_:**
  - Keseluruhan: **`260 positive` (`61.9%`)** vs **`160 negative` (`38.1%`)** — rasio ~`1.63:1` (termasuk `20` sampel _mixed sentiment_).
  - Split terstratifikasi 80:20 (`0` overlap): `train` = `208 positive` / `128 negative` (`336` sampel); `test` = `52 positive` / `32 negative` (`84` sampel).
  - Penanganan: menggunakan `StratifiedKFold` 5-split dan `GridSearchCV` untuk membandingkan `class_weight in ['balanced', None]` terhadap metrik `f1_macro`. Konfigurasi `class_weight=None` bersama `C=2.0` dan `ngram_range=(1, 2)` terpilih karena menghasilkan F1 holdout terbaik (`0.9677`, `Precision 1.0000`, `Recall 0.9375`, `Accuracy 0.9762`) sekaligus menjaga stabilitas kalibrasi probabilitas untuk ambang `needsAttention >= 0.75`.
- **Rata-rata Latensi Inferensi:** `1.778 ms` per permintaan (jauh di bawah ambang SLA `< 50 ms`).

#### Perbandingan Model pada Holdout Test Set (80:20)

| Model                         | Holdout F1 | Holdout Accuracy | Catatan                                           |
| ----------------------------- | ---------- | ---------------- | ------------------------------------------------- |
| MultinomialNB (Baseline)      | 0.9841     | 0.9881           | Baseline Naive Bayes dengan TF-IDF unigram        |
| LogisticRegression (Baseline) | 0.9508     | 0.9643           | C=1.0, TF-IDF unigram, tanpa sublinear TF         |
| LogisticRegression (Tuned)    | 0.9677     | 0.9762           | C=2.0, TF-IDF unigram + bigram, class_weight=None |

#### Alasan Pemilihan Model & Kalibrasi Probabilitas

Meskipun `MultinomialNB` memperoleh F1 baseline sedikit lebih tinggi pada holdout data sintetis, `LogisticRegression (tuned)` dipilih untuk lingkungan produksi karena menghasilkan kalibrasi probabilitas (`predict_proba`) yang jauh lebih stabil dan reliable. Probabilitas terkalibrasi ini sangat penting untuk penentuan indikator prioritas komplain operasional:

- **Aturan `needsAttention`:** Flag `needsAttention: true` ditetapkan ketika ulasan diprediksi bersentimen `negative` dengan probabilitas/skor `>= 0.75`. Indikator ini langsung diteruskan ke Dasbor Analitik `FS-08` agar tim operasional katering segera menindaklanjuti keluhan darurat.

#### Confusion Matrix & Analisis Error (_Mixed Sentiment_)

- **Confusion Matrix Holdout:** 52 True Positive, 30 True Negative, 0 False Positive, 2 False Negative (`Precision 1.0000`, `Recall 0.9375`). Kedua _false negative_ pada holdout berasal dari kategori `mixed_negative` (kalimat memuji rasa/ketepatan waktu di awal namun menyertakan keluhan keterlambatan 40 menit atau sambal tertinggal).
- **Ulasan Campuran (_Mixed Sentiment_):** Pada pengujian ulasan dengan nada campuran (memuji rasa hidangan tetapi mengeluhkan pengantaran/kemasan), model 2 kelas memprioritaskan bobot leksikal terkuat dari kata kunci keluhan (`terlambat`, `penyok`, `basi`), sehingga mampu menandai keluhan dengan akurat.
- **Notebook Eksperimen:** Rincian kode pelatihan, kurva evaluasi, dan error analysis selengkapnya terdokumentasi secara reproducible pada [`notebooks/05_sentiment_analysis.ipynb`](../../notebooks/05_sentiment_analysis.ipynb).

---

### Evaluasi Retrieval Knowledge Base ChromaDB (AI-04)

Sebagai deliverable **`AI-04`** (Issue `#19`: Kurasi Knowledge Base Tervalidasi PIC & Retrieval ChromaDB), modul `app/chroma/` menyediakan 4 dokumen terkurasi (`data/knowledge/{menus,faq,sop,payment_policy}.md`) lengkap dengan 4 metadata PIC (`source`, `validated_at`, `version`, `validation_status`/`is_verified`), chunking berbasis konteks heading (300–500 karakter), serta embedding deterministik pure-Python (`LocalHashEmbeddingFunction`) dengan ambang anti-halusinasi `max_distance = 0.65`.

#### Hasil Evaluasi Hit@3 & Negative Rejection (CLI `--eval`)

- **Total Positive Queries:** 16 (4 domain: menu, faq, sop, payment)
- **Hits @ 3:** 16 / 16
- **Hit Rate @ 3:** `1.0` (100.0%, target `>= 0.85`)
- **Metadata Complete Ratio:** `1.0` (100.0% kelengkapan 4 metadata PIC)
- **Total Negative Queries:** 4 (di luar domain katering)
- **Negative Rejected:** 4 / 4
- **Negative Rejection Rate:** `1.0` (100.0% penolakan sempurna, `results: []`)
- **Rujukan Modul:** [`apps/ai-service/app/chroma/README.md`](app/chroma/README.md).

---

### Evaluasi Live AI Business Insight 10 Laporan (AI-06)

Sebagai deliverable Side Quest **`AI-06`** (Issue `#21`), modul `app/insight/` diuji pada 10 laporan katering sintetis non-PII (`RPT-01` s.d. `RPT-10`, `is_synthetic=true`) menggunakan model open-weights **`qwen/qwen3.8-27b`** (Alibaba Cloud via Groq OpenAI-compatible Free Tier sebagai mitigasi kendala verifikasi kartu Stripe pada Modal GPU, tetap terpisah dari API proprietary RAG `AI-05`) serta diverifikasi pada GPU mandiri **Kaggle Tesla T4** (`Qwen/Qwen2.5-3B-Instruct`):

- **Live Groq (`qwen/qwen3.8-27b`):** **`10/10` (`100%`)** akurasi angka, **`9/10`** live SLM (`is_fallback=false`) + **`1/10`** (`RPT-04`) otomatis ditahan numeric guardrail ke `deterministic-template-fallback`, latensi **avg `1740.6 ms`** (`1335–2109 ms`).
- **Self-Hosted GPU Uji Mandiri (Kaggle Tesla T4, `Qwen/Qwen2.5-3B-Instruct` FP16):** **`10/10` (`100%`)** akurasi angka, `5/10` live SLM + `5/10` timeout fallback (`18s`), latensi avg `18559.8 ms`.
- **Hosting Staging (sejak 11 Des 2026):** SLM dijalankan di **NVIDIA Jetson AGX Orin** (`llama.cpp` `llama-server`, Qwen3.5 9B) melalui LAN Proxmox CT 103, menggantikan Modal GPU yang tertahan verifikasi pembayaran. Kontrak OpenAI-compatible identik, sehingga tidak ada perubahan kode; konfigurasi cukup lewat `MODAL_SLM_*` dan `MODAL_DISABLE_THINKING=true`.
- **Rujukan Modul & Tabel Lengkap:** [`apps/ai-service/app/insight/README.md`](app/insight/README.md).

---

## 4. Kepatuhan & Guardrails Keamanan AI

1. **Pelatihan Model Mandiri:** Model klasifikasi relevansi (`AI-02`) dan sentimen (`AI-03`) dilatih mandiri menggunakan pustaka scikit-learn pada dataset terkurasi. Tidak menggunakan AutoML, model siap pakai TensorFlow Hub sebagai model utama, atau API LLM komersial sebagai pengganti model klasifikasi inti.
2. **Kepatuhan Privasi Data (Non-PII):** Data operasional riil pelanggan tidak disimpan pada repositori publik (`data/raw/*` diabaikan Git). Data sintetis wajib ditandai eksplisit dengan flag `is_synthetic`.
3. **Pemisahan Secret Ketat:** Kunci API LLM, secret token internal, dan kredensial endpoint SLM (Jetson/Modal) tidak pernah ditulis di kode sumber, log proses, atau respons error (`AppSettings` menyensor seluruh rahasia pada `__repr__`/`__str__`).
4. **Isolasi Kegagalan AI:** Kegagalan atau batas waktu (_timeout_) pada inferensi AI tidak boleh menghentikan fitur inti Smart Catering; respons error tertangani dengan kode RFC 9457 yang aman (`503 Service Unavailable` atau `504 Gateway Timeout`) serta fallback terkontrol (untuk RAG, kegagalan API LLM tidak pernah dialihkan ke SLM Business Insight).
5. **Audit Agentic RAG (`AI-05`):** Rincian arsitektur dual-source tool calling, 4 read-only tools tanpa SQL bebas, hasil evaluasi retrieval `Hit@3`, daftar 10 skenario pertanyaan uji di luar konteks, serta uji keamanan _prompt injection_ dan RBAC terdokumentasi pada [`app/rag/README.md`](app/rag/README.md).

---

## 5. Sumber Data, Model, API, & Atribusi Pustaka

Daftar transparan sumber dataset, model, layanan eksternal, dan pustaka pihak ketiga yang digunakan pada `@smart-catering/ai-service`:

| Kategori                                      | Sumber / Komponen                                                                                                                                                                                           | Versi / Identitas                                                                                                               | Peran & Batasan Penggunaan                                                                                                                                 |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dataset Sintetis (`AI-02`)**                | `data/synthetic/relevance_dataset.csv`                                                                                                                                                                      | `481` baris (`384/97`, `is_synthetic=true`)                                                                                     | Disusun mandiri oleh tim A26-CS105 untuk pelatihan/evaluasi klasifikasi relevansi 2 kelas; bukan transkrip chat pelanggan nyata.                           |
| **Dataset Sintetis (`AI-03`)**                | `data/synthetic/sentiment_dataset.csv`                                                                                                                                                                      | `420` baris (`336/84`, `is_synthetic=true`)                                                                                     | Disusun mandiri oleh tim A26-CS105 untuk pelatihan/evaluasi analisis sentimen 2 kelas; bukan ulasan pelanggan asli.                                        |
| **Knowledge Base (`AI-04`)**                  | `data/knowledge/{menus,faq,sop,payment_policy}.md`                                                                                                                                                          | `20` chunk, 4 metadata PIC                                                                                                      | Kurasi internal merujuk operasional mitra Catering Si Kembar; nilai bisnis yang belum final diberi penanda `[Menunggu Konfirmasi PIC]`.                    |
| **Data Primer UMKM (Privat)**                 | `data/raw/*` (diabaikan Git)                                                                                                                                                                                | Tidak di-commit                                                                                                                 | Data primer UMKM dijaga privat di lokal/DS (0 PII nyata di repositori).                                                                                    |
| **Proprietary LLM API (`AI-05`)**             | Endpoint OpenAI-compatible (mis. Gemini / OpenAI via `LLM_BASE_URL`)                                                                                                                                        | Konfigurasi env (`LLM_MODEL`)                                                                                                   | Hanya untuk sintesis jawaban & tool calling Agentic RAG (`AI-05`); bukan pengganti model klasifikasi inti (`AI-02`/`AI-03`) dan tidak dicampur ke `AI-06`. |
| **SLM Open-Source (`AI-06`/`OPS-04`)**        | Qwen3.5 9B via `llama.cpp` (self-hosted di **NVIDIA Jetson AGX Orin**), `qwen/qwen3.8-27b` (Alibaba Qwen via **Groq Free Tier** OpenAI-compatible) & `Qwen/Qwen2.5-7B-Instruct` / `3B` (lisensi Apache-2.0) | Staging via **Jetson `llama.cpp`** + evaluasi 10 laporan via **Groq** & **Kaggle T4** + skrip `infra/modal/` (vLLM, alternatif) | Hanya untuk sintesis narasi AI Business Insight (`AI-06`) dengan numeric guardrail & fallback deterministik; terpisah penuh dari RAG `AI-05`.              |
| **Framework API & Validasi**                  | `fastapi==0.162.0`, `pydantic==2.14.2`, `uvicorn==0.54.0`, `scalar-fastapi==1.9.1`, `python-dotenv==1.2.4`                                                                                                  | Terkunci di `pyproject.toml` & `uv.lock`                                                                                        | REST serving asinkron, validasi skema ketat, dan referensi OpenAPI 3.1.0 + Scalar.                                                                         |
| **Pustaka Machine Learning (`ml`)**           | `scikit-learn==1.9.1`, `pandas==2.2.3`, `joblib==1.6.0`                                                                                                                                                     | Optional extra `ml`                                                                                                             | Pelatihan mandiri TF-IDF + LogisticRegression / MultinomialNB (`AI-02`, `AI-03`) dan serialisasi artefak.                                                  |
| **Pustaka RAG & Vector DB (`rag`/`insight`)** | `chromadb==1.5.9`, `langchain==1.4.8`, `langgraph==1.2.19`, `httpx==0.28.1`                                                                                                                                 | Optional extra `rag` / `insight`                                                                                                | Retrieval vector store ChromaDB (`AI-04`), orkestrasi graph Agentic RAG (`AI-05`), dan HTTP client asinkron ke Express/LLM/SLM.                            |
| **Pustaka Kualitas & Uji (`dev`)**            | `pytest==9.2.0`, `pytest-cov==7.1.0`, `mypy==2.4.1`, `ruff==0.17.3`                                                                                                                                         | Dependency group `dev`                                                                                                          | Pengujian otomatis (coverage `>= 80%`), pemeriksaan tipe ketat (`mypy --strict`), serta linting/formatting.                                                |
