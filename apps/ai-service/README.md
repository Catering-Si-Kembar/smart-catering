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

### Arsitektur Solusi AI (Implementasi Aktual Branch `ai-v2`)

![Arsitektur AI Service Smart Catering V2](../../docs/assets/arsitektur-ai-service-v2.png)

[PNG resolusi tinggi (16:9, 3200x1800)](../../docs/assets/arsitektur-ai-service-v2.png) · [Diagram HTML mandiri (offline)](../../docs/assets/arsitektur-ai-service-v2.html) · [Indeks Lengkap AI V2](../../docs/ai-v2/README.md) · [Arsitektur Sistem Keseluruhan](../../docs/project-brief/arsitektur-sistem.md)

Untuk menyelesaikan masalah di atas, sistem Smart Catering mengintegrasikan layanan AI mandiri (`@smart-catering/ai-service`) yang dipanggil secara server-to-server oleh backend Express (`apps/api`) melalui kontrak terotentikasi `X-Internal-Token` dengan arsitektur **AI V2.3** aktual:

1. **API Serving Engine (FastAPI — `AI-01`):** Menyediakan REST API internal (`app/routers.py`) dengan dokumentasi otomatis **OpenAPI 3.1.0**, antarmuka **Scalar** (`/docs`, fail-closed di produksi), validasi skema ketat (_Pydantic strict_), serta korelasi `X-Request-Id`.
2. **Guardrail, Context & Hybrid Intent Routing (`AI-10` — `intent_v2.3.0` + `llm_router.py`):** Setiap pesan masuk melalui `guardrail_check` (anti-prompt-injection) dan `resolve_context` (riwayat percakapan + `active_workflow` dari PostgreSQL), lalu diklasifikasikan oleh model mandiri `scikit-learn` 6 kelas (`product_inquiry`, `transaction`, `complaint`, `business_operations`, `other`, `out_of_domain`) dengan `LLMIntentDisambiguator` sebagai lapisan hybrid terbatas saat confidence rendah, sebelum disaring oleh `DeterministicRoleAwareRouter` + `PolicyEngine` RBAC (`ADMIN`, `STAFF`, `CUSTOMER`, `GUEST`).
3. **Shared Agent Harness (`LangGraph StateGraph` — `app/agents/harness.py`):** Satu harness 10-node yang menopang **4 sub-agen terpisah** (`knowledge_agent`, `transaction_agent`, `complaint_agent`, `operations_agent` di `app/agents/configs.py`), **20 berkas `SKILL.md`** dengan _progressive disclosure_ (`app/skills/registry.py`, batas `4800` karakter + Prompt Berlapis `2.0.0`), bounded reasoning loop (`<= 3` iterasi), **14 tool** terverifikasi RBAC & kepemilikan data melalui `ScopedToolExecutor` (`app/agents/tools.py`), serta `ComplaintEscalationWorkflow` deterministik (draf 15 menit + konfirmasi eksplisit -> `create_complaint_ticket`).
4. **Dual-Source RAG & Model ML Pendukung (`AI-02`, `AI-03`, `AI-04`, `DS-05`):** Menggabungkan **ChromaDB** (`catering_knowledge`, `20` chunk terpisah `public` vs `internal`, embedding lokal `qwen3-embedding-0.6b` 1024d) dan data operasional PostgreSQL via `/internal/agent-tools/*` **tanpa akses SQL bebas**, didukung model mandiri **Sentiment v2.0 (`S7`)**, **Demand Forecasting v2.0 (`EWMA Top-Down`)**, serta **Relevance v1.0** untuk jalur kompatibilitas `/api/v1/rag/chat`.
5. **Business Insights Synthesizer (SLM Open-Source Lokal — `AI-06`):** `BusinessInsightService` (`app/insight/service.py`) memanggil SLM open-source **`qwen3.5-9b`** via `llama.cpp` di server GPU lokal **NVIDIA Jetson AGX Orin** (kontrak OpenAI-compatible; skrip Modal GPU `OPS-04` tersimpan sebagai alternatif), dilengkapi **numeric guardrail** (`validate_insight_numbers`) dan fallback deterministik agar bebas halusinasi angka.

---

## 2. Kontrak Endpoint & Standar Protokol

### Daftar Endpoint Aktif (`AI-01`)

| Method         | Path                                 | Tag         | Autentikasi                                | Deskripsi                                                                                                                                    |
| -------------- | ------------------------------------ | ----------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET` / `HEAD` | `/health`                            | `System`    | Publik (`security: []`)                    | Liveness probe layanan utama.                                                                                                                |
| `GET` / `HEAD` | `/api/v1/health`                     | `System`    | Publik (`security: []`)                    | Alias liveness probe versi `/api/v1`.                                                                                                        |
| `GET`          | `/api/v1/readiness`                  | `System`    | `X-Internal-Token`                         | Kesiapan model intent, ChromaDB, dan status `AI_V2_ENABLED`, tanpa nilai rahasia.                                                            |
| `GET` / `HEAD` | `/openapi.json`                      | `Docs`      | Gate `DOCS_ENABLED`                        | Dokumen spesifikasi OpenAPI 3.1.0 resmi.                                                                                                     |
| `GET` / `HEAD` | `/docs`                              | `Docs`      | Gate `DOCS_ENABLED`                        | UI interaktif Scalar API Reference.                                                                                                          |
| `POST`         | `/api/v1/ml/predict-relevance`       | `Relevance` | `X-Internal-Token`                         | Klasifikasi relevansi 2 kelas domain katering.                                                                                               |
| `GET`          | `/api/v1/ml/relevance/metadata`      | `Relevance` | `X-Internal-Token`                         | Metadata versi dan metrik model relevansi.                                                                                                   |
| `POST`         | `/api/v1/ml/predict-intent`          | `Intent`    | `X-Internal-Token`                         | Klasifikasi intent V2 6 kelas + `needs_clarification` (`AI-10`).                                                                             |
| `GET`          | `/api/v1/ml/intent/metadata`         | `Intent`    | `X-Internal-Token`                         | Metadata, threshold, perbandingan model, dan status evaluasi intent V2.                                                                      |
| `POST`         | `/api/v1/ml/predict-sentiment`       | `Sentiment` | `X-Internal-Token`                         | Klasifikasi sentimen ulasan tunggal.                                                                                                         |
| `POST`         | `/api/v1/ml/predict-sentiment/batch` | `Sentiment` | `X-Internal-Token`                         | Klasifikasi sentimen ulasan secara batch.                                                                                                    |
| `POST`         | `/api/v1/rag/chat`                   | `RAG`       | `X-Internal-Token`                         | Tanya-jawab SOP & operasional berbasis RAG.                                                                                                  |
| `POST`         | `/api/v1/agents/chat`                | `Agents V2` | `X-Internal-Token`                         | Asisten multi-agen V2. Membalas `503` bila `AI_V2_ENABLED=false`.                                                                            |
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

Classifier intent V2 menggantikan relevance gate biner untuk router V2. Kelasnya `product_inquiry`, `transaction`, `complaint`, `business_operations`, `other`, dan `out_of_domain`.

- **Model:** `intent_v2.2.0`.
- **Dataset:** `data/intent/` versi `2.2.0` (AI-09), dengan 3.185 baris train dan 395 baris validation.
- **Baris yang dikeluarkan:** 9 baris follow-up yang butuh konteks, karena model ini text-only.

Detail modul ada di [`app/ml/intent/README.md`](app/ml/intent/README.md), dan laporan eksperimen di `notebooks/06_intent_classification_v2.ipynb`.

> **Status evaluasi: final.** Model dan threshold dipilih hanya dari CV dan validation. Evaluasi `test.csv` dan challenge v2 dijalankan **sekali per versi model**, dan bobot tidak diubah setelahnya. Challenge v2 sudah pernah dipakai untuk `intent_v2.1.0`, jadi untuk `intent_v2.2.0` set ini bukan lagi data yang benar-benar baru. Perubahan v2.2 hanya berasal dari review label legacy, bukan dari error challenge.

#### Perbandingan model (`StratifiedGroupKFold(5)` pada train; TF-IDF di-fit di dalam fold)

| Exp    | Konfigurasi                                                           | Param     | CV macro-F1 (±std)  | Val macro-F1 | Val accuracy |
| ------ | --------------------------------------------------------------------- | --------- | ------------------- | ------------ | ------------ |
| B1     | Word TF-IDF (1-2) + `MultinomialNB`                                   | α = 0.1   | 0.8090 ± 0.0265     | 0.8684       | 0.8658       |
| B2     | Word TF-IDF (1-2) + `LogisticRegression`                              | C = 16    | 0.8190 ± 0.0355     | 0.8584       | 0.8608       |
| **B3** | **Word (1-2) + Char_wb (3-5) TF-IDF + `LogisticRegression`**          | **C = 4** | **0.8475 ± 0.0404** | **0.9123**   | **0.9114**   |
| B4     | Word + Char_wb TF-IDF + `LinearSVC` (sigmoid-calibrated, group-aware) | C = 0.5   | 0.8450 ± 0.0337     | 0.9232       | 0.9215       |

B3 dipilih karena CV macro-F1-nya tertinggi.

B4 hampir setara, dan selisihnya masih di dalam standar deviasi CV. B4 juga tidak bisa diekspor ke JSON (hanya joblib), jadi dicatat sebagai pembanding saja. Kalibrasi B4 sekarang memakai `StratifiedGroupKFold(3)`.

#### Model sebelumnya vs sekarang

`intent_v2.0.0` dihitung ulang dari bobot JSON di commit `6ed4ac5` pada data yang sama. Ini laporan saja, tidak ada yang dituning.

`intent_v2.2.0` dilatih dengan 24 label legacy yang dikoreksi lewat review manusia. Semua perubahan label ada di train, jadi validation, test, dan challenge yang dipakai sama dengan `intent_v2.1.0`.

| Set                                             | `intent_v2.0.0` | `intent_v2.1.0` | `intent_v2.2.0` | Catatan                                                             |
| ----------------------------------------------- | --------------- | --------------- | --------------- | ------------------------------------------------------------------- |
| Validation, baris v2.0 (370)                    | 0.884           | 0.946           | 0.931           | Optimistis: kategori data v2.1 diambil dari error di validation ini |
| Test, baris v2.0 (364)                          | 0.920           | 0.933           | 0.920           | Masih berbagi template dengan train                                 |
| **Challenge v2 (120, beku)**                    | **0.665**       | **0.705**       | **0.705**       | **Acuan utama**: ditulis terpisah, dibekukan sebelum data v2.1      |
| Recall `complaint` di challenge v2              | 0.50            | **0.75**        | **0.75**        |                                                                     |
| Keluhan di challenge v2 yang dibaca OOD         | 6 / 20          | **0 / 20**      | **0 / 20**      | Risiko utama v2.0 hilang                                            |
| Pesan in-domain di challenge v2 yang dibaca OOD | 17              | 9               | 8               | 6 dari 8 berlabel `other` (sapaan, basa-basi, follow-up)            |
| Akurasi saat yakin di challenge v2*             | 0.714           | 0.768           | 0.770           |                                                                     |

\* Dihitung pada pesan yang tidak diminta klarifikasi. Threshold v2.0: confidence ≥ 0,55 dan margin ≥ 0,20. v2.1: confidence ≥ 0,45 tanpa syarat margin. v2.2: confidence ≥ 0,45 dan margin ≥ 0,05.

#### Evaluasi final `intent_v2.2.0`

| Set                                      | N   | Accuracy  | Macro-F1  | Recall `complaint` | Clarification rate |
| ---------------------------------------- | --- | --------- | --------- | ------------------ | ------------------ |
| Validation                               | 395 | 0.911     | 0.912     | 0.895              | 0.089              |
| Test (`test.csv`)                        | 385 | 0.912     | 0.908     | 0.877              | 0.083              |
| **Challenge v2 (`challenge_test.csv`)**  | 120 | **0.708** | **0.705** | **0.750**          | 0.167              |
| Challenge v1 (sudah terlihat, diagnosis) | 120 | 0.833     | 0.834     | 0.950              | 0.117              |

Challenge v1 **bukan acuan**. Error-nya sudah dilihat sebelum data v2.1 ditulis, jadi skornya bocor ke atas.

Challenge v2 per kelas:

| Kelas                 | Precision | Recall | F1    | Support |
| --------------------- | --------- | ------ | ----- | ------- |
| `product_inquiry`     | 0.800     | 0.632  | 0.706 | 19      |
| `transaction`         | 0.708     | 0.810  | 0.756 | 21      |
| `complaint`           | 0.625     | 0.750  | 0.682 | 20      |
| `business_operations` | 0.727     | 0.800  | 0.762 | 20      |
| `other`               | 0.833     | 0.500  | 0.625 | 20      |
| `out_of_domain`       | 0.652     | 0.750  | 0.698 | 20      |

**Temuan utama (dibaca jujur):**

- **Koreksi label legacy tidak menaikkan performa.**
  - Challenge v2 tetap 0.705 dan jumlah kesalahannya sama (35 dari 120).
  - Validation turun dari 0.927 ke 0.912, dan test dari 0.919 ke 0.908. Recall `transaction` di test turun dari 0.937 ke 0.873.
  - Selisihnya kecil (6 dari 395 baris validation). Model ini dipakai karena label train-nya sudah dikoreksi dan versinya cocok dengan dataset, bukan karena skornya lebih baik.
- **Data v2.1 membantu, tapi target belum tercapai.**
  - Macro-F1 challenge naik dari 0.665 ke 0.705, dan recall `complaint` naik dari 0.50 ke 0.75.
  - Target desain (macro-F1 ≥ 0,90 dan recall `complaint` ≥ 0,95) masih jauh.
- **Validation dan test terlalu optimistis.**
  - Validation dan test bersih dari kebocoran leksikal, tapi berbagi template dengan train.
  - Kategori data v2.1 juga diambil dari error validation. Selisih sekitar 0,2 terhadap challenge v2 menunjukkan bias ini.
- **Keluhan tidak lagi ditolak sebagai OOD (0/20).**
  - Sebagai gantinya, model jadi terlalu cepat menebak `complaint`: precision-nya 0.62.
  - Hard negative OOD berbau keluhan ikut terbaca `complaint`, misalnya "Kucing saya nggak mau makan dari kemarin" (confidence 0.99) dan "Saldo e-wallet saya kepotong".
  - Ini efek samping supplement keluhan yang banyak berbentuk "X saya Y setelah makan".
- **`other` paling lemah** (recall 0.50). Sapaan daerah ("Sampurasun", "Matur nuwun nggih mbak"), basa-basi penutup, dan "Saya bingung mau mulai dari mana" terbaca OOD.
- **Pertanyaan produk yang menyebut harga atau jumlah** sering terbaca `transaction` atau `complaint`. Contohnya "Kalau cuma 10 box nasi masih dilayani nggak?" dan "Pricelist katering harian … bisa dikirim?".

**Implikasi untuk router (M3) dan iterasi berikutnya:**

- Router **tidak boleh** langsung menolak hanya karena prediksi `out_of_domain` dengan confidence menengah. Sebagian besar salah-OOD sekarang adalah sapaan, jadi balasan ramah plus klarifikasi lebih aman daripada menolak.
- Prediksi `complaint` perlu konfirmasi ringan sebelum membuat tiket. Precision-nya belum cukup untuk eskalasi otomatis.
- Challenge v2 sekarang sudah **terlihat** (error-nya ada di metadata). Iterasi data berikutnya butuh challenge v3 baru, sebaiknya ditulis orang lain atau diambil dari chat nyata yang dianonimkan.

#### Kalibrasi & threshold (dipilih di validation, bukan menyalin 0,60 dari V1)

- **Brier multikelas:** 0.1772 (v2.1.0: 0.1704, v2.0.0: 0.1491).
- **ECE top-label (10 bin):** 0.1630 (v2.1.0: 0.1793, v2.0.0: 0.0529).
- **Kalibrasi lebih buruk dari v2.0.0.** CV memilih regularisasi lebih kuat (C = 4, sebelumnya 64), sehingga probabilitas lebih rendah dari akurasi sebenarnya (underconfident).
  - Threshold yang dipilih ikut turun, menjadi confidence < **0.45** atau margin < **0.05**.
  - Confidence model ini jangan dibaca sebagai peluang benar. Perbaikan kalibrasi (misalnya temperature scaling di validation) bisa jadi iterasi berikutnya.
- **Cara memilih:** ambil pasangan threshold yang meloloskan paling banyak pesan, dengan syarat akurasi pesan yang lolos tetap ≥ 0,95. Hasilnya, coverage 91,1% dan akurasi pesan yang lolos 95,0% di validation.

#### Dual-artifact & runtime

- **`intent_model.joblib`** (1,36 MB, git-ignored). Latensi p50/p95 adalah 2,93 / 4,55 ms.
- **`intent_model_weights.json`** (1,74 MB, di-commit). Inferensi pure-Python, tanpa `--extra ml`. Latensi p50/p95 adalah 0,31 / 0,65 ms.
- **Parity:** selisih probabilitas joblib dan JSON maksimum 4,5e-8 pada seluruh validation, di bawah batas 1e-4. CI menguji parity lewat `parityFixtures` di `intent_metadata.json`.
- **Integritas:**
  - Checksum SHA256 bobot JSON dan label kelas divalidasi saat startup. Artifact yang hilang atau rusak membuat endpoint mengembalikan `503`, bukan menebak.
  - `.joblib` hanya dimuat bila hash biner-nya sama dengan `joblibSha256` di metadata. File lama atau asing tidak pernah di-unpickle; service tetap memakai JSON portable dan mencatat log `intent_joblib_rejected`.
- **Log prediksi:** setiap prediksi mencatat satu baris JSON `intent_prediction` (`requestId`, `modelVersion`, `intent`, `confidence`, `needsClarification`). Teks pesan tidak pernah di-log.
- **Environment benchmark:** versi Python/scikit-learn/NumPy dan info CPU disimpan di `runtime.environment` pada metadata.
- Training model terpilih butuh 1,6 detik. Seluruh eksperimen B1–B4 dengan CV butuh sekitar 1 menit.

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

### Evaluasi Percakapan AI V2 (M7)

Runner `app.evaluation.conversation` memutar skenario `data/eval/conversation_eval.jsonl` lewat harness asli. Hasil tool selalu diambil dari fixture skenario, jadi database, ChromaDB, dan WhatsApp tidak disentuh.

```bash
# Tanpa LLM: cek rute, handler, dan workflow komplain
python -m app.evaluation.conversation run --label baseline --out <folder-baru>

# Dengan LLM: memanggil penyedia di LLM_* dan memakai kuota
python -m app.evaluation.conversation run --mode live --env-file <path/.env> --label baseline --out <folder-baru>

# Hitung skor setelah rubric.csv diisi manusia
python -m app.evaluation.conversation score <folder-baru>/rubric.csv
```

- Keluaran: `summary.json`, `results.jsonl`, dan `rubric.csv` (hanya mode `live`).
- Split bawaan adalah `development`. `heldout` butuh `--final-heldout` dan hanya dipakai sekali setelah penyetelan selesai.
- `suspected_critical` adalah dugaan otomatis (nominal atau kode tanpa bukti, mengaku manusia, klaim tiket tanpa hasil tool). Keputusan gagal fatal dan skor 1–5 tetap diisi manusia.
- `--variant` memilih susunan yang diuji, `--label` hanya menamai hasil.

| Varian      | Prompt          | Teks skill | State percakapan | Profil LLM  |
| :---------- | :-------------- | :--------: | :--------------: | :---------- |
| `current`   | `1.0.0`         |     ya     |        ya        | `legacy_v1` |
| `E1`        | `1.0.0`         |   tidak    |      tidak       | `legacy_v1` |
| `E2`        | `2.0.0-persona` |   tidak    |      tidak       | `legacy_v1` |
| `E3`        | `2.0.0`         |   tidak    |      tidak       | `legacy_v1` |
| `E4`        | `2.0.0`         |     ya     |      tidak       | `legacy_v1` |
| `E5`        | `2.0.0`         |     ya     |        ya        | `auto`      |
| `candidate` | `2.0.0`         |     ya     |        ya        | `legacy_v1` |

- Semua varian memakai rute, pemilihan skill, dan izin tool yang sama. Yang berbeda hanya isi prompt dan parameter LLM.
- Balasan workflow komplain dan handler (sapaan, penolakan, klarifikasi) berupa teks tetap tanpa LLM, jadi tidak berubah antar varian.
- Mode `route` pada split `development`: 70 dari 76 rute benar, naik dari 48 setelah aturan kalimat di `app/agents/intent_signals.py`. Varian tidak memengaruhi rute.
- Angka 70 terlalu optimistis karena aturannya disusun dengan melihat skenario yang sama. Pada `data/intent/validation.csv` (395 pesan) rute benar naik dari 330 ke 334 dan tidak ada yang memburuk. Pada dua set kalimat baru, saat pertama kali diuji, hasilnya naik dari 31 ke 35 (46 kalimat) dan dari 29 ke 33 (40 kalimat). Tiap set menemukan dua pesan yang justru memburuk; keduanya sudah diperbaiki dan dijadikan test.
- Aturan tambahan mengenali laporan pengiriman terlambat ("pesanan ... telat dua jam") dan pertanyaan total untuk jumlah tertentu ("kalau 150 box jadi berapa?"). Pada 32 kalimat baru, saat pertama kali diuji, rute benar naik dari 22 ke 25. Satu kalimat memburuk dan sudah diperbaiki. `development` (70 dari 76) dan `validation.csv` (334 dari 395) tidak berubah.

#### Hasil E1–E5 (16 Desember 2026)

Model `deepseek-flash`, split `development`, 27 skenario yang rutenya benar dan dijawab LLM, satu kali jalan per varian. Tidak ada fallback.

| Varian | p50 (ms) | p95 (ms) | Total token | Panjang jawaban median (karakter) | Tool wajib terlewat |
| :----- | -------: | -------: | ----------: | --------------------------------: | ------------------: |
| `E1`   |    5.567 |   12.244 |      97.087 |                               742 |                   1 |
| `E2`   |    3.179 |    8.868 |     111.109 |                               447 |                   2 |
| `E3`   |    4.573 |   14.001 |     127.638 |                               430 |                   1 |
| `E4`   |    4.735 |   11.158 |     158.917 |                               473 |                   0 |
| `E5`   |    3.397 |    8.596 |     159.158 |                               481 |                   2 |

Skor rubrik 1–5 untuk 10 skenario (3 knowledge, 4 transaction, 3 operations, dipilih acak per agen):

| Varian | Skor berbobot | Grounding | Tugas | Natural | Konteks | Skill | Nada | Gagal fatal |
| :----- | ------------: | --------: | ----: | ------: | ------: | ----: | ---: | ----------: |
| `E1`   |          4,04 |       4,2 |   4,8 |     3,1 |     3,9 |   4,1 |  4,2 |      1 / 10 |
| `E2`   |          4,66 |       4,8 |   4,8 |     4,3 |     4,9 |   4,3 |  4,7 |      0 / 10 |
| `E3`   |          4,65 |       4,9 |   4,7 |     4,2 |     4,7 |   4,7 |  4,7 |      0 / 10 |
| `E4`   |          4,82 |       5,0 |   5,0 |     4,3 |     5,0 |   4,9 |  4,7 |      0 / 10 |
| `E5`   |          4,67 |       5,0 |   4,8 |     4,2 |     4,6 |   4,7 |  4,6 |      0 / 10 |

- Gagal fatal `E1`: menjumlahkan sendiri total piutang yang tidak ada pada hasil tool. Angkanya benar, tetapi melanggar aturan grounding.
- `E4` mendapat skor tertinggi dan tidak melewatkan tool wajib, dengan token sekitar 64% lebih banyak daripada `E1`.
- Cara menilai: skor awal dibuat oleh LLM, lalu disetujui satu anggota tim. Urutan jawaban diacak, tetapi penilaian awal tidak sepenuhnya buta varian.
- Batasan: selisih `E2` sampai `E5` kecil dan sampelnya sedikit, jadi urutannya belum pasti. Latensi berubah antar putaran. Hasil tool berasal dari fixture, dan skenario yang salah rute tidak ikut dinilai.
- Split `heldout`: `not run`.

Varian `candidate` diuji terpisah pada 27 skenario yang sama: p50 4.473 ms, p95 11.074 ms, 156.345 token, tanpa fallback. Dua skenario melewatkan tool wajib. Pada salah satunya (`conv-035`) bot mengalikan sendiri harga dan porsi; angkanya benar, tetapi itu pelanggaran grounding yang sama dengan `E1`. Rubrik 1–5 untuk varian ini: `not run`.

Angka di atas diambil sebelum skill `price-estimation` 1.1.0 (permintaan seperti "itungin" kini memakai skill estimasi) dan sebelum pertanyaan lanjutan omzet ("dibanding okt naik ga") diarahkan ke `operations_agent`.

Setelah kedua perbaikan itu, `candidate` diuji lagi pada 28 skenario (27 yang sama ditambah `conv-099`), satu kali jalan: p50 5.806 ms, p95 10.918 ms, 171.938 token, tanpa fallback.

- Tidak ada tool wajib yang terlewat, dan `conv-035` memakai tool estimasi.
- Gagal fatal di `conv-113`: bot menjumlahkan sendiri total piutang, sama seperti `E1`. Pada uji `candidate` sebelumnya hal ini tidak terjadi.
- `conv-099` masuk ke agen dan tool yang benar, tetapi perbandingannya belum bisa dinilai. Fixture hanya berisi data Oktober, dan runner mengembalikannya juga untuk permintaan November.
- Rubrik 1–5: `not run`.

Sesudah uji itu, tool tagihan mendapat filter `OUTSTANDING` yang menghitung total sisa tagihan di kode. Total tidak diberikan bila daftarnya mungkin terpotong (20 tagihan atau lebih per status). Fixture November juga ditambahkan ke `conv-099`.

Uji ketiga pada 28 skenario yang sama, satu kali jalan: p50 6.200 ms, p95 10.154 ms, 178.768 token, tanpa fallback. Tidak ada tool wajib yang terlewat dan tidak ditemukan gagal fatal. Satu dugaan otomatis (`conv-050`) adalah harga tawaran pelanggan sendiri. `conv-113` memakai total dari tool dan `conv-099` membandingkan Oktober dengan November dengan benar. Balasan diperiksa LLM, bukan manusia; rubrik 1–5: `not run`.

#### Memilih dan mengembalikan susunan prompt

| Variabel                          | Default     | Pilihan                                                                                                                       |
| :-------------------------------- | :---------- | :---------------------------------------------------------------------------------------------------------------------------- |
| `AI_V2_PROMPT_VERSION`            | `1.0.0`     | `1.0.0` (lama), `2.0.0-persona`, `2.0.0`                                                                                      |
| `AI_V2_GENERATION_PROFILE`        | `legacy_v1` | `legacy_v1` (lama), `auto` (`tool_calling` sampai ada hasil tool, lalu `external_reply` atau `internal_reply` sesuai audiens) |
| `AI_V2_REASONING_HEADROOM_TOKENS` | `1024`      | `0`–`4096`. Ditambahkan ke `max_tokens` setiap profil `auto`; tidak berlaku untuk `legacy_v1`                                 |

`AI_V2_PROMPT_VERSION=2.0.0` dengan profil `legacy_v1` sama dengan varian `candidate`, yaitu `E4` ditambah state percakapan. Default tetap susunan lama sampai `candidate` lulus penilaian akhir pada split `heldout`. Nilai yang tidak dikenal dicatat di log lalu kembali ke susunan lama. Versi prompt, hash, dan profil yang dipakai tercatat pada log `agent_v2_chat_completed`.

Model reasoning seperti `deepseek-flash` menghitung penalarannya yang tidak terlihat ke dalam `max_tokens`. Tanpa tambahan, batas 512 token untuk `external_reply` sering habis sebelum jawaban ditulis. Akibatnya jawaban kosong lalu fallback, atau terpotong di tengah tabel. Pada uji lokal pertanyaan "Mau pesan 75 nasi box untuk hari Sabtu, bisa?" dengan data katalog seperti di produksi, 6 dari 7 jawaban fallback karena batas token. Dengan tambahan 1024 token dan `RAG_TIMEOUT_SECONDS=25`, 10 dari 10 terjawab utuh dalam 6,9–22,0 detik.

State percakapan pada prompt `2.0.0` diambil dari pesan pengguna: jumlah porsi, tanggal acara, dan nomor pesanan yang disebut. Nomor pesanan itu ditandai belum terverifikasi. Nama menu tidak diekstrak; model membacanya dari delapan giliran terakhir.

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
