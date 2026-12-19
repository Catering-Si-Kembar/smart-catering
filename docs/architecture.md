# Arsitektur — Hybrid Minimal Monorepo

**Diperbarui:** 2026-12-16 (bagian AI V2) · **Keputusan:** diterima untuk Fondasi Arsitektur, Express + Joi + Rute /api/v1, dan Ruang Kerja Tim

## Diagram arsitektur

![Arsitektur Smart Catering: enam workspace, target Vercel dan VPS, kontrak REST, infrastruktur internal, dan CI branch dev](assets/smart-catering-architecture.png)

[PNG resolusi tinggi](assets/smart-catering-architecture.png) · [SVG vektor yang dapat diedit](assets/smart-catering-architecture.svg)

Garis putus-putus menunjukkan integrasi yang **belum aktif**, bukan alur bisnis yang sudah berjalan. Vercel dan VPS adalah target deployment; diagram tidak mengklaim deployment cloud atau runtime container sudah diverifikasi. Berkas diagram PNG dan SVG merupakan snapshot visual arsitektur Fase 0 dan akan diperbarui secara terpisah mengikuti topologi Express, Joi, dan ruang kerja tim. Port pada panel VPS adalah port internal container; hanya API dipetakan ke loopback host. Worker tetap independen dari internal API/AI.

## Topologi deployment

```text
Browser
  │ HTTPS
  ▼
apps/web — Vercel (satu project)
  │ future server-side HTTPS fetch melalui API_BASE_URL
  │ (belum ada fetch bisnis pada Fase 0)
  ▼
Reverse proxy TLS — VPS (dikelola operator)
  │ loopback host 127.0.0.1:3001
  ▼
apps/api — Express + TypeScript (:3001) ──────► PostgreSQL (internal :5432)
  │  (/health, /api/v1/health, /docs,          WAHA (internal :3000, profile opsional)
  │   /api/openapi)
  │
  │ future internal HTTP melalui AI_SERVICE_URL (http://ai-service:8001)
  │ (belum ada pemanggilan antar-layanan pada Fase 0)
  ▼
apps/ai-service — Python FastAPI/Uvicorn (:8001, internal VPS saja)
  │  (/health, /docs, /openapi.json)  ──────► Chroma (internal :8000)
  │
  │ future inference endpoint ke SLM di infra/modal/
  ▼
infra/modal/ — Target GPU serverless Modal (vLLM) untuk AI Business Insight

apps/worker — proses Node.js always-on independen pada VPS
  └─ liveness internal :3002 di jaringan container; belum ada job/koneksi eksternal
```

API, AI service, worker, PostgreSQL, dan Chroma ditargetkan ke VPS. WAHA disediakan sebagai layanan opt-in internal untuk fase integrasi berikutnya; konfigurasi container bukan integrasi WhatsApp aktif. Redis + BullMQ boleh dipertimbangkan kelak bila ada kebutuhan queue yang nyata; **tidak ada dependency, container, atau konsumennya pada Fase 0**. Tidak ada integrasi Telegram.

Hanya API (`127.0.0.1:3001`) yang dipetakan ke loopback host VPS untuk diteruskan oleh reverse proxy TLS eksternal. `ai-service` (`:8001`), `worker` (`:3002`), PostgreSQL (`:5432`), Chroma (`:8000`), dan WAHA (`:3000`) **tidak dipublikasikan ke host VPS** dan hanya berkomunikasi di dalam jaringan bridge Docker internal (`smart_catering_vps_net`). Browser maupun Vercel tidak mengakses layanan AI, database, vector store, atau WAHA secara langsung.

## Enam workspace dan arah dependency

```text
@smart-catering/web        ──► @smart-catering/types
@smart-catering/api        ──► @smart-catering/types
                           └─► @smart-catering/db ──► Prisma + pg
@smart-catering/worker     ──► @smart-catering/types
@smart-catering/ai-service ──► Python 3.12 / uv (FastAPI, Pydantic, Uvicorn, scalar-fastapi)
                               (terintegrasi ke Turbo melalui wrapper package.json tanpa Node deps)
```

- **Kepemilikan Domain & AI yang Terpisah**:
  - `@smart-catering/api` memiliki modul bisnis transaksional (`apps/api/modules/{auth,menus,orders,finance,analytics,chat,reminders}`) dan integrasi (`apps/api/integrations/{waha,email}`). API menyimpan variabel konfigurasi `AI_SERVICE_URL` untuk mendelegasikan operasi AI ke `@smart-catering/ai-service` pada fase mendatang, namun tidak memanggilnya dan tidak membutuhkan `ai-service` hidup saat startup/health Fase 0.
  - `@smart-catering/ai-service` memiliki seluruh boundary RAG (`app/rag`), Chroma (`app/chroma`), Business Insight (`app/insight`), serta model Machine Learning (`app/ml/{relevance,forecasting,sentiment}`), serta variabel `CHROMA_URL`. Direktori placeholder lama di dalam `apps/api` telah dihapus agar tidak ada arsitektur ganda. Untuk beban kerja inferensi model bahasa kecil (SLM) berkinerja tinggi, konfigurasi deployment GPU serverless disiapkan di `infra/modal/`.
  - Optional extras Python (`rag`: `langchain==1.4.8`, `chromadb==1.5.9`; `ml`: `scikit-learn==1.9.1`) dideklarasikan di `apps/ai-service/pyproject.toml` dan dikunci di `apps/ai-service/uv.lock`, tetapi tidak di-install pada `npm run ai:sync` default maupun image Docker produksi (`uv sync --frozen --no-dev`) sampai fitur RAG/ML diimplementasikan.
- **Independensi Worker**:
  - `@smart-catering/worker` dapat bergantung pada `db` ketika ada pekerjaan yang benar-benar membutuhkan DB kelak, tetapi **tidak boleh mengimpor `apps/api` maupun `apps/ai-service`**. Ia harus build/start/restart secara mandiri dan pada Fase 0 hanya menjalankan HTTP liveness internal (`:3002/health`) serta graceful shutdown handler.
- **Konvensi Paket & Build**:
  - Satu `package-lock.json` di root mengelola seluruh dependency Node.js; `apps/ai-service/uv.lock` mengelola seluruh dependency Python.
  - Packages `types` dan `db` dikompilasi ke `dist` sebagai ES modules dengan deklarasi TypeScript. Dependency internal Node adalah exact `0.0.0`.
  - Frontend web memakai layout `apps/web/app` langsung di root workspace tanpa lapisan `src`. Aplikasi API memakai lapisan source TypeScript `apps/api/src/` yang dikompilasi ke `dist/src/index.js`. Aplikasi FastAPI (`apps/ai-service/app`) tidak memakai lapisan `src`. `apps/worker/src`, `packages/db/src`, dan `packages/types/src` memakai `src`.

## Kontrak wire REST, OpenAPI 3.1.0, dan keamanan dokumentasi

Kedua backend REST (`@smart-catering/api` dan `@smart-catering/ai-service`) mematuhi kontrak protokol yang sama:

### 1. Envelope respons sukses dan pengecualian protokol

- **`200 OK` / `201 Created`**:
  ```json
  {
    "data": { "status": "ok", "service": "api" },
    "meta": { "requestId": "0192f0c8-7b3a-7000-8000-000000000001" }
  }
  ```
  Pada `@smart-catering/api`, endpoint `/health` dan `/api/v1/health` mengembalikan format ini. Pada `@smart-catering/ai-service`, `data.service` bernilai `"ai-service"`. Respons berpaginasi pada fase mendatang menambahkan `meta.pagination: { page, limit, total, totalPages }`.
- **`204 No Content`**: helper mengembalikan body kosong tanpa header `Content-Type` JSON, dengan tetap menyertakan header `X-Request-Id`.
- **Metode `HEAD`**: pada `/health`, `/api/v1/health`, `/docs`, dan endpoint skema OpenAPI mengikuti status HTTP, pemeriksaan autentikasi, dan header `GET` dengan body kosong.
- **Pengecualian eksplisit dari envelope `{ data, meta }`**:
  1. **Endpoint skema OpenAPI (`/api/openapi` pada API dan `/openapi.json` pada AI service)**: mengembalikan dokumen JSON OpenAPI `3.1.0` mentah agar dapat dikonsumsi langsung oleh Scalar dan validator OpenAPI.
  2. **Endpoint UI dokumentasi (`/docs`)**: mengembalikan dokumen HTML Scalar API Reference.
  3. **Endpoint liveness internal worker (`GET http://127.0.0.1:3002/health`)**: worker bukan backend REST bisnis dan tetap mengembalikan objek `HealthData` mentah `{"status":"ok","service":"worker"}`.

### 2. Penanganan error RFC 9457 (`application/problem+json`)

Semua respons error (`400`, `401`, `403`, `404`, `405`, `422`, `500`) pada API dan AI service menggunakan `Content-Type: application/problem+json`:

```json
{
  "type": "about:blank",
  "title": "Unprocessable Content",
  "status": 422,
  "detail": "Request validation failed.",
  "instance": "/api/v1/health",
  "requestId": "0192f0c8-7b3a-7000-8000-000000000001",
  "errors": [
    {
      "path": "page",
      "code": "invalid_value",
      "message": "Invalid value"
    }
  ]
}
```

- `instance` hanya memuat pathname URL tanpa query string.
- JSON body yang rusak (malformed) menghasilkan `400 Bad Request`; struktur JSON valid dengan nilai/tipe field tidak sah menghasilkan `422 Unprocessable Content` beserta array `errors` (prefix lokasi FastAPI `body`/`query`/`path`/`header` dihapus sehingga path field selaras antara Node dan Python).
- Error tak terduga (`500 Internal Server Error`) selalu mengembalikan `"detail": "An unexpected error occurred."` tanpa membocorkan exception message, stack trace, input pengguna, SQL, atau variabel environment.

### 3. Korelasi `X-Request-Id` dan kontrak paginasi

- **RequestId**: setiap request membaca header `X-Request-Id`. Bila nilainya berupa UUID RFC kanonis (versi 1–8), nilai tersebut dipertahankan dalam huruf kecil (lowercase). Bila kosong, terlalu panjang, atau bukan UUID kanonis, backend membangkitkan UUIDv4 baru tanpa menolak request. Nilai yang sama selalu dikirim pada header `X-Request-Id` dan body JSON.
- **Paginasi reusable**: `page` (default `1`), `limit` (default `20`, maksimum `100`), `total` (integer aman non-negatif `<= 9007199254740991`), `totalPages = ceil(total / limit)` (`0` jika `total === 0`). Helper menolak boolean, pecahan, angka negatif/nol, string non-desimal (seperti heksadesimal/notasi ilmiah), integer di luar `Number.MAX_SAFE_INTEGER`, serta overflow perhitungan offset.

### 4. Gerbang keamanan OpenAPI 3.1.0 & Scalar (`/docs`)

- Spesifikasi OpenAPI **3.1.0** dihasilkan dari skema kode (Joi 18.3.2 + generator OpenAPI 3.1.0 di `apps/api/src/lib/` pada Node API; Pydantic + FastAPI di Python AI service).
- UI Scalar memakai bundle klasik yang dipin ke **`https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.76.4`** dengan AI agent, telemetry, persistensi auth, remote proxy, dan font default dinonaktifkan. Browser memerlukan akses internet ke `cdn.jsdelivr.net` saat merender `/docs`.
- Kebijakan `DOCS_ENABLED`:
  - Default `true` saat development/test (`NODE_ENV` != `production` / `APP_ENV` != `production`).
  - Default **`false`** saat produksi (`NODE_ENV=production` / `APP_ENV=production`); hanya menerima string `"true"` atau `"false"` (nilai lain gagal tertutup).
  - Saat nonaktif, request ke `/docs` maupun endpoint skema (`/api/openapi` atau `/openapi.json`) mengembalikan `404` Problem Details.
  - Saat diaktifkan di produksi (`DOCS_ENABLED=true`), backend mewajibkan `DOCS_USERNAME` terisi dan `DOCS_PASSWORD` minimal **32 karakter**. Bila kredensial env belum dikonfigurasi dengan benar, backend mengembalikan `500` Problem Details generik (fail-closed). Bila header `Authorization: Basic ...` tidak ada atau salah, backend mengembalikan `401` Problem Details beserta `WWW-Authenticate: Basic realm="Smart Catering Docs", charset="UTF-8"`.
  - Seluruh respons `/docs` dan skema OpenAPI menyertakan `Cache-Control: private, no-store` dan `Vary: Authorization`.

## Boundary server dan browser

- `packages/types` hanya kontrak type TypeScript; tidak memuat DB, secret, atau client provider.
- `packages/db` server-only. Browser condition pada export bernilai `null`; lint melarang dependency DB/API/worker dari web.
- **Isolasi dua sumber `.env`:** `apps/web` hanya membaca `apps/web/.env` (`NEXT_PUBLIC_APP_NAME` dan `API_BASE_URL` server-only) dan tidak pernah membaca root `.env`. Sebaliknya, root `.env` dipakai untuk backend (`api`, `ai-service`, `worker`), Prisma CLI, dan Docker Compose dengan penyaringan allowlist per layanan melalui `scripts/service-environment.mjs`, `scripts/run-service.mjs`, serta `apps/ai-service/app/config.py` (tanpa workspace `.env` tambahan di `apps/api`, `apps/ai-service`, `apps/worker`, atau `packages/db`).
- `API_BASE_URL` adalah env **server-only** web untuk future SSR/server action. Jangan menggantinya dengan env `NEXT_PUBLIC_*` atau meneruskan secret ke props/HTML/client bundle.
- `AI_SERVICE_URL` adalah env **server-only** pada `apps/api` untuk komunikasi backend-ke-AI internal di masa depan; browser dan Vercel tidak memanggil `ai-service` secara langsung.

## AI V2 (branch `ai-v2`)

Bagian ini menjelaskan kode di branch `ai-v2`, yang belum dipromosikan ke `dev`. Bagian lain dokumen ini masih menggambarkan fondasi awal. Rancangan lengkapnya ada di [paket AI V2](ai-v2/README.md).

### Alur satu pesan

```mermaid
flowchart TD
    WEBI["Web internal: /chat"] --> API
    WEBE["Web pelanggan: /tanya"] --> API
    WA["WhatsApp lewat WAHA"] --> API
    API["apps/api<br/>menentukan identitas, peran, dan riwayat"] -->|POST /api/v1/agents/chat| GUARD

    subgraph AI["apps/ai-service"]
        GUARD["Guardrail"] --> CTX["Gabungkan dengan konteks percakapan"]
        CTX --> INTENT["Classifier 6 intent"]
        INTENT --> ROUTE["Router dan pemeriksaan hak akses"]
        ROUTE -->|ditolak, sapaan, di luar domain, atau belum jelas| FIXED["Balasan tetap, tanpa LLM"]
        ROUTE --> AGENT["Satu dari empat agen<br/>skill dan tool sesuai peran"]
        AGENT --> LLM["LLM memilih tool dan menyusun jawaban"]
        AGENT --> FLOW["Alur keluhan, tanpa LLM"]
    end

    LLM -->|dokumen| CHROMA["ChromaDB<br/>publik atau internal"]
    LLM -->|data operasional| TOOLS["apps/api: /internal/agent-tools"]
    FLOW -->|buat tiket setelah konfirmasi| TOOLS
    TOOLS --> DB["PostgreSQL"]
```

### Agen dan hak akses

| Agen                | Menangani                                          | Pengguna                    |
| ------------------- | -------------------------------------------------- | --------------------------- |
| `knowledge_agent`   | Menu, harga satuan, kebijakan, dan pertanyaan umum | Internal dan pelanggan      |
| `transaction_agent` | Estimasi harga, status pesanan, dan tagihan        | Internal dan pelanggan      |
| `complaint_agent`   | Keluhan dan status tiket                           | Internal dan pelanggan      |
| `operations_agent`  | Produksi, KPI, penjualan, dan insight bisnis       | Internal (`ADMIN`, `STAFF`) |

- **Identitas ditentukan `apps/api`**, bukan oleh isi pesan. Peran diperiksa di router, saat memilih tool, dan sekali lagi di endpoint `/internal/agent-tools`.
- `STAFF` tidak bisa membuka omzet, KPI, tagihan, dan insight bisnis.
- Pelanggan hanya bisa melihat pesanan dan tagihan miliknya, setelah identitasnya terverifikasi: lewat nomor pengirim di WhatsApp, atau lewat nomor pesanan dan nomor telepon di web.
- Pelanggan hanya mendapat dokumen ChromaDB dengan `visibility: public`. SOP internal tidak ikut dicari.
- LLM tidak mengakses database. Total harga dan DP dihitung server lewat tool `calculate_order_estimate`.

### Percakapan dan tiket keluhan

- Riwayat dan draf keluhan disimpan `apps/api` di PostgreSQL. `apps/ai-service` tidak menyimpan percakapan.
- Draf keluhan berlaku 15 menit. Tiket dibuat hanya setelah konfirmasi, dan konfirmasi berulang mengembalikan tiket yang sama.
- Pemberitahuan ke `ADMIN` ditulis ke `notification_logs`. Pesan WhatsApp-nya dikirim oleh worker pengingat, jadi bisa terlambat sesuai jadwal worker.

### Saat layanan terganggu

| Kondisi                       | Perilaku                                                               |
| ----------------------------- | ---------------------------------------------------------------------- |
| LLM mati atau melewati batas  | Balasan menyatakan layanan terganggu, dengan `is_fallback=true`        |
| ChromaDB atau `apps/api` mati | Tool berstatus `unavailable`, dan bot tidak mengarang datanya          |
| Model intent tidak tersedia   | Bot meminta penjelasan; hak akses tidak bertambah                      |
| Angka insight dari SLM salah  | Guardrail menolaknya dan memakai template dari KPI yang sudah dihitung |

### Menyalakan dan mematikan

| Variabel                          | Default     | Fungsi                                                    |
| --------------------------------- | ----------- | --------------------------------------------------------- |
| `AI_V2_ENABLED`                   | `false`     | Memakai agen V2. Bila `false`, `/chat` kembali ke alur V1 |
| `AI_V2_COMPLAINT_WRITES_ENABLED`  | `true`      | Mengizinkan pembuatan tiket keluhan                       |
| `WAHA_EXTERNAL_CHAT_ENABLED`      | `false`     | Melayani nomor WhatsApp pelanggan                         |
| `AI_V2_PROMPT_VERSION`            | `1.0.0`     | Versi prompt                                              |
| `AI_V2_GENERATION_PROFILE`        | `legacy_v1` | Parameter LLM                                             |
| `AI_V2_REASONING_HEADROOM_TOKENS` | `1024`      | Token tambahan untuk penalaran model pada profil `auto`   |

Pelanggan tidak pernah dialihkan ke alur V1, karena V1 dibuat untuk tim internal. Urutan mematikannya ada di [runbook rollback](ai-v2/e2e/rollback-runbook.md).

### Status bukti

Test otomatis mencakup router, hak akses, tool, alur keluhan, dan kanal WhatsApp. Evaluasi classifier dan percakapan ada di [README AI Service](../apps/ai-service/README.md). Uji end-to-end di staging CT 104 (E01-E24), uji rollback, dan uji insight di Jetson: `not run`.

## Lokal dibanding VPS

| Layanan       | Pengembangan & start native host                                     | VPS (Docker Compose)                                               |
| ------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Web           | `http://localhost:3000` (`apps/web/.env`)                            | Vercel, bukan Compose VPS                                          |
| API           | `http://localhost:3001` (`API_HOST`:`API_PORT` dari root `.env`)     | Container `:3001` → host `127.0.0.1:${API_PORT:-3001}` → TLS proxy |
| AI Service    | `http://127.0.0.1:8001` (`AI_HOST`:`AI_PORT` dari root `.env`)       | `0.0.0.0:8001` tetap di jaringan container internal saja           |
| Worker        | `http://127.0.0.1:3002` (`WORKER_HOST`:`WORKER_PORT` di root `.env`) | `0.0.0.0:3002` tetap di jaringan container internal saja           |
| PostgreSQL    | `127.0.0.1:5432` (`POSTGRES_PORT`)                                   | Jaringan container internal saja (`postgres:5432`)                 |
| Chroma        | `http://127.0.0.1:8000` (`CHROMA_PORT`)                              | Jaringan container internal saja (`chroma:8000`)                   |
| WAHA opsional | `http://127.0.0.1:3003` (`WAHA_PORT`)                                | Jaringan container internal saja (`waha:3000`, profile `waha`)     |

## Konsekuensi dan status bukti

Hybrid memisahkan lifecycle web serverless dari API Express, AI service, dan worker always-on di VPS, sekaligus memberikan ekosistem Python `uv` asli untuk beban kerja RAG/ML masa depan tanpa mengorbankan keseragaman kontrak REST/OpenAPI 3.1. Baca [ADR](decisions/README.md) dan [deployment VPS](deployment-vps.md). Status verifikasi mengikuti [batas bukti](README.md#status-dan-batas-bukti).
