# Modul `chroma` (`apps/ai-service/app/chroma`)

Modul integrasi vector database ChromaDB dan retrieval knowledge base terkurasi tervalidasi PIC untuk layanan AI Catering Si Kembar (`@smart-catering/ai-service`), memenuhi deliverable **`AI-04`** (Issue `#19`).

---

## 1. Arsitektur & Batas Jaringan

- **Kepemilikan:** Integrasi Chroma berada sepenuhnya di `apps/ai-service` (bukan di `apps/api` atau `apps/worker`).
- **Topologi Jaringan:**
  - Pengembangan lokal: `CHROMA_URL=http://127.0.0.1:8000`
  - Topologi Docker Compose VPS: `CHROMA_URL=http://chroma:8000`
  - Nama koleksi default: `CHROMA_COLLECTION_NAME=catering_knowledge`
- **Abstraksi Adapter (`VectorStoreAdapter`):**
  - `InMemoryVectorStoreAdapter`: Implementasi pure-Python deterministik berbasis `LocalHashEmbeddingFunction` untuk eksekusi CI minimal `--isolated` tanpa dependensi eksternal.
  - `ChromaHttpVectorStoreAdapter`: Adapter HTTP client resmi ChromaDB dengan lazy import (`importlib.import_module("chromadb")`) sehingga instalasi dasar base/CI tetap ringan dan bebas error.

---

## 2. Kurasi Dokumen Knowledge Base & 4 Metadata PIC

Seluruh dokumen pengetahuan disimpan di folder `data/knowledge/` dalam format Markdown ber-frontmatter YAML terstruktur:

| File                | Kategori  | Domain Pengetahuan                                                                            | Status Kurasi   |
| ------------------- | --------- | --------------------------------------------------------------------------------------------- | --------------- |
| `menus.md`          | `menu`    | Katalog Nasi Box, Nasi Liwet Tampah, Tumpeng Kuning, Snack Box, Prasmanan Silver & Gold       | Tervalidasi PIC |
| `faq.md`            | `faq`     | Minimal order (20 box / 50 prasmanan), lead time H-3/H-7, area Yogyakarta & DIY, halal/alergi | Tervalidasi PIC |
| `sop.md`            | `sop`     | SOP pencatatan order, persiapan dapur H-1, standar kebersihan food safety, pengantaran        | Tervalidasi PIC |
| `payment_policy.md` | `payment` | Uang muka DP minimal 60%, pelunasan H-1, kebijakan pembatalan/reschedule, invoice             | Tervalidasi PIC |

### 4 Metadata Wajib PIC

Setiap chunk dokumen menyertakan metadata:

1. `source`: Nama file sumber (mis. `menus.md`)
2. `validated_at`: Tanggal validasi PIC (mis. `2026-11-27`)
3. `version`: Versi rilis dokumen kurasi (mis. `1.0`)
4. `validation_status` / `is_verified`: Status validasi (`verified` / `true`). Dokumen `draft` / `is_verified: false` secara ketat disaring dan ditolak dari query produksi.

Bebas PII nyata (tanpa nama pelanggan/rekening pribadi asli) dan bebas HPP rahasia. Nilai bisnis yang memerlukan verifikasi berkala ditandai dengan `[Menunggu Konfirmasi PIC]`.

---

## 3. Strategi Chunking & Embedding (CI vs Produksi)

- **Chunking:** Algoritma berbasis heading konteks (`##`) dan paragraf memecah dokumen menjadi potongan berukuran ideal 300–500 karakter (rentang ketat `min_chars=80` hingga 650 karakter) dengan overlap 50 karakter untuk paragraf panjang.
- **Mode CI / Test Offline (`LocalHashEmbeddingFunction`):**
  - Menggunakan hashing `hashlib.blake2b` signed projections ke vektor berdimensi 384 dengan normalisasi L2.
  - Memanfaatkan ekspansi sinonim domain boga katering (`dp` <-> uang muka down payment, `katering` <-> catering, `ongkir` <-> pengantaran) untuk eksekusi CI deterministik offline tanpa unduhan model.
  - Cosine distance threshold anti-halusinasi: `max_distance = 0.65`. Pertanyaan di luar domain menghasilkan `total_hits: 0` (`results: []`).
- **Strategi Embedding Semantik Produksi (`EMBEDDING_MODEL` & Kalibrasi `CHROMA_MAX_DISTANCE`):**
  - `build_embedding_function(settings)` pada `app/chroma/embedding.py` memilih provider secara dinamis dari environment:
    1. **Kosong atau `local-hash` (default CI/offline):** `LocalHashEmbeddingFunction` (384-dim, L2-normalized) dengan default threshold `0.65`.
    2. **API OpenAI-compatible (mis. `EMBEDDING_MODEL=text-embedding-3-small`, `gemini-embedding-001`, atau `nomic-embed-text`):** `OpenAICompatibleEmbeddingFunction` yang otomatis mewarisi `EMBEDDING_BASE_URL`/`EMBEDDING_API_KEY` atau fallback ke `LLM_BASE_URL`/`LLM_API_KEY`, menormalkan vektor (L2), dan memakai threshold terkalibrasi default `0.55`.
    3. **Model lokal multilingual (prefix `local:` / `hf:`, mis. `local:intfloat/multilingual-e5-small`):** `SentenceTransformerEmbeddingFunction` (lazy-import `sentence_transformers`) dengan threshold terkalibrasi default `0.55`.
  - Ambang batas kemiripan dapat ditimpa eksplisit lewat `CHROMA_MAX_DISTANCE` (rentang `(0.0, 2.0]`) atau flag CLI `--max-distance`.
  - Hasil benchmark parafrase Bahasa Indonesia (`app.chroma.paraphrase_eval`) dan keputusan resmi penggunaan Embedding API ramah RAM di Staging tercatat pada [ADR-0006](../../../../docs/decisions/0006-region-alignment-and-embedding-strategy.md).

---

## 4. Hasil Evaluasi Unfiltered Hit@3 & Negative Rejection

Evaluasi dijalankan lintas seluruh knowledge base **tanpa pra-filter kategori (`category=None`)** agar selaras dengan pola query bebas `AI-05`, baik pada mode CI offline (`--in-memory`) maupun **live terhadap HTTP server ChromaDB nyata (`chromadb==1.5.9`)**:

```bash
# Mode CI / offline terisolasi
uv run --project apps/ai-service --frozen --isolated python -m app.chroma.ingest --in-memory --eval

# Mode live terhadap server ChromaDB nyata (Docker `npm run infra:up` atau native `chroma run`)
uv run --project apps/ai-service --frozen --extra rag python -m app.chroma.ingest --chroma-url http://127.0.0.1:8000 --eval
```

> Untuk panduan langkah demi langkah melengkapi `.env` lokal, menyalakan server ChromaDB tanpa Docker (`chroma.exe run`), menjalankan full-Docker E2E lokal (`npm run e2e:docker:up` / `npm run e2e:docker:waha`), dan uji live Tahap A bersama Express API & webhook WAHA, lihat [Panduan Pengujian Manual AI Service](../../../../docs/manual-testing-ai-service.md).

### Metrik Evaluasi Aktual (In-Memory & Live ChromaDB HTTP Server)

- **Mode Evaluasi:** Unfiltered cross-KB (`category=None`), 2× ingest idempoten (`20` → `20` chunk, `Idempotent: True`)
- **Total Positive Queries:** 16 (4 query per domain dokumen)
- **Source Hits @ 3:** 16 / 16 (`hit_rate_at_3 = 1.0`, target `>= 0.85`)
- **Chunk-Level Hits @ 3 (`chunk_id`):** 16 / 16 (`chunk_hit_rate_at_3 = 1.0`)
- **Metadata Complete Ratio:** `1.0` (100.0%, 4 field PIC lengkap pada seluruh chunk terambil)
- **Total Negative Queries:** 4 (di luar domain: kernel Linux, sushi Jepang, jadwal kereta api, kurs valuta)
- **Negative Rejected:** 4 / 4
- **Negative Rejection Rate:** `1.0` (100.0% penolakan sempurna, `results: []`)

---

## 5. Kontrak Endpoint REST API

1. `POST /api/v1/chroma/query`:
   - Header: `X-Internal-Token`
   - Body: `{"query": "Berapa ketentuan minimal DP pembayaran katering?", "top_k": 3, "category": "payment"}`
   - Respons 200: Daftar hit chunk terurut jarak kemiripan terdekat.
   - Respons Error RFC 9457: `401` (Unauthorized), `404` (Collection Not Found / belum ingest), `422` (Query kosong), `503` (ChromaDB service unavailable).

2. `POST /api/v1/chroma/ingest`:
   - Header: `X-Internal-Token`
   - Body: `{"knowledge_dir": null}`
   - Respons 200: Ringkasan idempoten ingest (`files_processed: 4`, `chunks_upserted: 20`, `total_chunks: 20`, `idempotent: true`).
   - Respons Error RFC 9457: `401` (Unauthorized), `422` (Path traversal `..` / direktori tidak valid), `503` (ChromaDB service unavailable).
