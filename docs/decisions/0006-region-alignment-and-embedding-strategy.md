# ADR-0006: Penyelarasan Wilayah Operasional Yogyakarta & Strategi Embedding ChromaDB Staging (`AI-08`)

- **Status:** accepted
- **Tanggal:** 2026-12-02
- **Issue Terkait:** `#53` (`AI-08`), `#19` (`AI-04`), `#10` (`DS-01`), `#50` (`OPS-06`)
- **Konteks Audit:** Sinkronisasi lintas tim menjelang bring-up Staging End-to-End.

---

## 1. Keputusan Wilayah Operasional UMKM

### Latar Belakang

Dataset primer historis UMKM hasil wrangling `DS-01` (`data/processed/orders_clean.csv`, 883 transaksi, `is_synthetic = False`) sepenuhnya berlokasi di **Kota Yogyakarta** (kecamatan teratas: Kraton, Mergangsan, Tegalrejo, Umbulharjo, Gondokusuman, Jetis, Gondomanan, Mantrijeron, Kotagede, Ngampilan). Sebelumnya, `data/knowledge/faq.md` (`AI-04`) dan `packages/db/prisma/seed.ts` (`FS-02`) masih memakai contoh wilayah **Bandung Raya**, sehingga berpotensi membuat jawaban chatbot RAG bertentangan dengan data transaksi dasbor.

### Keputusan

- Menetapkan **Kota Yogyakarta & wilayah DIY sekitar (Kabupaten Sleman, Kabupaten Bantul)** sebagai satu-satunya wilayah operasional resmi Catering Si Kembar pada seluruh artefak staging:
  - `data/knowledge/faq.md` (`version: '1.1'`, `validated_at: '2026-12-02'`) dan `data/knowledge/README.md`
  - `packages/db/prisma/seed.ts` (3 pelanggan sintetis `isSynthetic = true` menggunakan alias kecamatan aktual `DS-01`: Gondokusuman, Umbulharjo, Kotagede — 0 PII riil)
  - Query evaluasi dan pengujian `apps/ai-service/app/chroma/ingest.py`, `apps/ai-service/app/chroma/README.md`, `apps/ai-service/app/rag/README.md`, dan suite Pytest terkait.
- Re-ingest ulang pada `data/knowledge/` pasca-penyelarasan tetap menghasilkan **20 chunk idempoten**, **Hit@3 = `1.0000` (16/16)**, **Chunk Hit@3 = `1.0000` (16/16)**, **Metadata Complete = `1.0000`**, dan **Negative Rejection = `1.0000` (4/4)** (termasuk hard negative _"Jadwal keberangkatan kereta api Argo Dwipangga Yogyakarta Jakarta"_).

---

## 2. Evaluasi & Keputusan Strategi Embedding ChromaDB Staging

### Metodologi Benchmark (`apps/ai-service/app/chroma/paraphrase_eval.py`)

Selain 16 query formal `DEFAULT_EVAL_SAMPLES` (`AI-04`), dilakukan evaluasi terpisah terhadap **16 query parafrase bahasa Indonesia alami / gaya WhatsApp** (4 query per domain: `menus.md`, `faq.md`, `sop.md`, `payment_policy.md` — mis. _"uang tanda jadi"_, _"nasi dus"_, _"jajanan ringan"_, _"bebas micin"_, _"kirim ke Sleman/Bantul di Jogja"_) + **4 hard negative OOD** bertema Yogyakarta/IT (_hotel Malioboro_, _kereta Taksaka Stasiun Tugu_, _cuaca Sleman/Bantul_, _Nginx Ubuntu_).

Perintah reproduksi offline:

```bash
uv run --project apps/ai-service --frozen --isolated python -m app.chroma.paraphrase_eval --json
```

### Hasil Kuantitatif Benchmark Offline (Unfiltered Cross-KB)

| Konfigurasi Embedding / Threshold                        | Suite Query                        |       Source Hit@3 |        Chunk Hit@3 | Negative Rejection | Avg Latency | Temuan Utama                                                               |
| -------------------------------------------------------- | ---------------------------------- | -----------------: | -----------------: | -----------------: | ----------: | -------------------------------------------------------------------------- |
| `LocalHashEmbeddingFunction` (`max_distance=0.65`)       | Formal `AI-04` (16 pos + 4 neg)    | **1.0000** (16/16) | **1.0000** (16/16) |   **1.0000** (4/4) |     `<1 ms` | Deterministik, ideal untuk CI offline                                      |
| `LocalHashEmbeddingFunction` (`max_distance=0.65`)       | Parafrase ID (16 pos + 4 hard neg) |  **0.2500** (4/16) |  **0.2500** (4/16) |   **1.0000** (4/4) |   `0.63 ms` | Gagal pada 12/16 parafrase alami (tidak masuk kamus sinonim statis)        |
| `LocalHashEmbeddingFunction` (`max_distance=0.75`)       | Parafrase ID (16 pos + 4 hard neg) |  **0.4375** (7/16) |  **0.3750** (6/16) |   **1.0000** (4/4) |   `0.64 ms` | Recall masih rendah (`< 0.85`)                                             |
| `LocalHashEmbeddingFunction` (`max_distance=0.85`)       | Parafrase ID (16 pos + 4 hard neg) | **0.7500** (12/16) | **0.6250** (10/16) |   **0.5000** (2/4) |   `0.61 ms` | Melonggarkan threshold merusak penolakan OOD (2/4 false positive)          |
| `PurePythonTfidfEmbeddingFunction` (`max_distance=0.85`) | Parafrase ID (16 pos + 4 hard neg) | **0.8125** (13/16) | **0.8125** (13/16) |   **0.2500** (1/4) |   `2.38 ms` | Token wilayah (`Yogyakarta`, `Sleman`, `Bantul`) membocorkan hard negative |

### Kesimpulan Teknis

`LocalHashEmbeddingFunction` dan metode leksikal murni **tidak memadai untuk Staging/Produksi**: pada threshold aman (`0.65`), Hit@3 pada parafrase bahasa Indonesia alami turun ke **25%**, sedangkan melonggarkan threshold ke `0.85` menyebabkan kebocoran false positive pada query OOD bertema Yogyakarta (`Negative Rejection` jatuh ke `0.50` / `0.25`).

### Perbandingan Opsi Provider untuk VPS Staging (`OPS-06`)

| Opsi Provider                          | Konfigurasi `EMBEDDING_MODEL`                                                     | Tambahan RAM VPS | Image Docker                   | Kualitas Parafrase ID          | Rekomendasi                                             |
| -------------------------------------- | --------------------------------------------------------------------------------- | ---------------- | ------------------------------ | ------------------------------ | ------------------------------------------------------- |
| **A. Local Hash**                      | `local-hash` (default)                                                            | `~0 MB`          | Minimal                        | Rendah (`0.25` @ `0.65`)       | **Khusus CI & unit test offline**                       |
| **B. OpenAI-Compatible Embedding API** | `gemini-embedding-001` atau `text-embedding-3-small` (`CHROMA_MAX_DISTANCE=0.55`) | **`~0 MB`**      | Minimal (tanpa PyTorch)        | Tinggi (semantik multilingual) | **DIPILIH untuk VPS Staging (`OPS-06`)**                |
| **C. Local SentenceTransformer**       | `local:intfloat/multilingual-e5-small` (`CHROMA_MAX_DISTANCE=0.55`)               | `~600 MB–1.2 GB` | Berat (`+1.5 GB` PyTorch/ONNX) | Tinggi (semantik multilingual) | Alternatif hanya jika VPS `>= 8 GB` RAM & wajib offline |

### Konfigurasi Environment Staging yang Direkomendasikan (Selaras PR #55)

Pada VPS Staging bersama (yang sudah menjalankan PostgreSQL 17, Express API, FastAPI, ChromaDB, Worker, dan WAHA):

```dotenv
# CI / test lokal tanpa kredensial eksternal:
EMBEDDING_MODEL=local-hash
CHROMA_MAX_DISTANCE=0.65

# Staging VPS (OPS-06) — ramah RAM (~0 MB overhead), memakai endpoint embedding OpenAI-compatible:
EMBEDDING_MODEL=gemini-embedding-001
# (atau EMBEDDING_MODEL=text-embedding-3-small sesuai provider LLM yang aktif)
EMBEDDING_BASE_URL= # opsional; default mewarisi LLM_BASE_URL
EMBEDDING_API_KEY=  # opsional; default mewarisi LLM_API_KEY
CHROMA_MAX_DISTANCE=0.55
```

### Aturan Operasional Re-Ingest ChromaDB

Mengganti `EMBEDDING_MODEL` mengubah ruang vektor dan dimensi embedding. Setiap perubahan `EMBEDDING_MODEL` di Staging wajib diikuti reset koleksi dan ingest ulang:

```bash
uv run --project apps/ai-service --frozen --extra rag python -m app.chroma.ingest --chroma-url http://chroma:8000 --eval
```
