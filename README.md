<p align="center">
  <img src="docs/assets/logo-katering-si-kembar.png" alt="Logo resmi Catering Si Kembar" width="180" height="180">
</p>

<h1 align="center">Smart Catering</h1>

<p align="center">
  <em>Fondasi platform manajemen katering untuk Catering Si Kembar — Capstone Project Asah led by Dicoding dengan layanan operasional dan AI yang terpisah secara modular.</em>
</p>

<p align="center">
  <a href="#deskripsi-proyek"><img src="https://img.shields.io/badge/Capstone-Asah%20led%20by%20Dicoding-2563eb?style=flat-square" alt="Capstone Asah led by Dicoding"></a>
  <a href="#status-pengembangan"><img src="https://img.shields.io/badge/Milestone-M2%20Core%20%26%20AI%20Active%20on%20dev-2563eb?style=flat-square" alt="Milestone M2 Core dan AI Aktif di dev"></a>
</p>

<p align="center">
  <a href="#arsitektur"><img src="https://img.shields.io/badge/Monorepo-6%20workspaces-7c3aed?style=flat-square" alt="Monorepo enam workspace"></a>
  <a href="docs/environment.md"><img src="https://img.shields.io/badge/Environment-2%20sources-0f766e?style=flat-square" alt="Dua sumber environment"></a>
  <a href=".github/workflows/ci.yml"><img src="https://img.shields.io/badge/CI%20workflow-branch%20dev-0969da?style=flat-square&amp;logo=githubactions" alt="Konfigurasi CI branch dev, bukan status passing"></a>
  <a href="#kontribusi"><img src="https://img.shields.io/badge/PRs-welcome-16a34a?style=flat-square" alt="Kontribusi melalui pull request"></a>
</p>

<p align="center">
  <a href="#deskripsi-proyek">Tentang</a> ·
  <a href="#fitur">Fitur</a> ·
  <a href="#arsitektur">Arsitektur</a> ·
  <a href="#usage">Usage</a> ·
  <a href="#pengujian-dan-ci">Pengujian &amp; CI</a> ·
  <a href="#kontribusi">Kontribusi</a> ·
  <a href="docs/README.md">Dokumentasi</a>
</p>

<p align="center">
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="https://github.com/Catering-Si-Kembar/smart-catering/issues/new?title=%5BBug%5D%20">Report Bug</a> ·
  <a href="https://github.com/Catering-Si-Kembar/smart-catering/issues/new?title=%5BFeature%5D%20">Request Feature</a>
</p>

> **Status: M2 — Fondasi Monorepo, Auth/RBAC, Database Prisma, dan Layanan AI (`AI-01`–`AI-06`) Aktif di `dev`.** Modul bisnis lanjutan (`FS-04`–`FS-09`), integrasi Data Science (`DS-01`–`DS-06`), serta bring-up produksi live (VPS, Vercel, Modal GPU) sedang diselesaikan menuju M3–M4. Klaim di README ini hanya mencerminkan fitur yang telah tergabung di branch `dev`.

## Deskripsi proyek

**Smart Catering** adalah proyek capstone program **Asah led by Dicoding** yang dikembangkan untuk mendukung transformasi operasional mitra **Catering Si Kembar**.

Usaha katering dengan volume pesanan harian dan acara membutuhkan koordinasi yang presisi antara pencatatan pesanan pelanggan, penjadwalan dapur serta pengantaran, ketersediaan bahan baku, pencatatan pembayaran bertahap (uang muka/DP hingga pelunasan), serta komunikasi pengingat yang tepat waktu. Pengelolaan manual yang terpisah-pisah berisiko menimbulkan selisih kalkulasi bahan dapur, keterlambatan tindak lanjut pesanan, dan rekapitulasi kas yang lambat.

**Visi produk Smart Catering** adalah membangun platform manajemen katering terpadu bagi **Catering Si Kembar** yang mencakup lima pilar kapabilitas pada fase pengembangan berikutnya (sesuai kebutuhan dan persetujuan mitra):

1. **Manajemen Pesanan & Penjadwalan (`orders`):** pencatatan siklus pesanan pelanggan, konfigurasi paket menu katering, jadwal acara/pengantaran, dan pemantauan status produksi.
2. **Katalog Menu, Resep & Kalkulasi Bahan Baku (`menus`):** pengelolaan katalog menu katering, standarisasi resep dan porsi, kalkulator kebutuhan bahan baku per pesanan, serta estimasi biaya produksi.
3. **Manajemen Keuangan (`finance`):** pencatatan tagihan pesanan, status pembayaran uang muka (DP) maupun pelunasan, arus kas pesanan, dan ringkasan transaksi keuangan.
4. **Bantuan AI & Analitik Bisnis (`ai-service` + `analytics`):** pencarian konteks menu, FAQ, dan pengetahuan internal berbasis Retrieval-Augmented Generation (LangChain + ChromaDB), analitik performa menu dan penjualan (`analytics`, `insight`), serta proyeksi permintaan menu dan analisis review berbasis Machine Learning (scikit-learn).
5. **Reminder & Integrasi Pesan (`worker` + `waha` + `email`):** eksekusi pengingat pesanan, jadwal produksi, dan tindak lanjut pembayaran melalui background worker mandiri serta adapter WhatsApp HTTP API (WAHA) dan email.

Repository menggunakan **Hybrid Minimal Monorepo** agar frontend, backend operasional, layanan AI, dan proses background dapat dikembangkan bersama tanpa mencampurkan tanggung jawab maupun ruang lingkup rahasianya. Ekosistem Node.js dikelola dengan **npm Workspaces + Turborepo**, sedangkan layanan Python dikelola dengan **uv**.

### Status pengembangan

Pengembangan telah melampaui fondasi Fase 0 dan saat ini berada di **Milestone M2** pada branch `dev`. Komponen yang telah diimplementasikan dan terverifikasi di `dev` meliputi struktur monorepo 6 workspace, App Shell responsif ramah staf senior (`FS-01`), skema & seed Prisma PostgreSQL 17 (`FS-02`), autentikasi JWT + RBAC (`ADMIN`/`STAFF`) & validasi Joi (`FS-03`), seluruh layanan AI offline di `apps/ai-service` (`AI-01` kontrak OpenAPI 3.1, `AI-02` klasifikasi relevansi 2 kelas, `AI-03` analisis sentimen 2 kelas, `AI-04` ChromaDB KB tervalidasi PIC, `AI-05` Agentic RAG dual-source, dan `AI-06` Business Insight + numeric guardrail), serta hardening Docker Compose VPS (`OPS-02`), secrets hygiene (`OPS-01`), dan kode deployment Modal GPU vLLM (`OPS-04`). Modul bisnis operasional (`FS-04`–`FS-09`), integrasi frontend live, dan pipeline Data Science (`DS-01`–`DS-06`) sedang dikembangkan menuju M3–M4. Belum ada layanan produksi publik live yang diklaim aktif melalui README ini; lihat [hasil validasi dan batas buktinya](docs/README.md#status-dan-batas-bukti).

## Fitur

### Tersedia pada branch `dev` (M1–M2)

| Area                                | Kapabilitas yang telah tergabung di `dev`                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo                            | Enam workspace, satu lockfile npm root + `uv.lock`, task development/build melalui Turborepo                                                                                                                                                                                                                                                                                                                                           |
| Frontend (`FS-01`)                  | Next.js App Router, Tailwind CSS v4, shadcn/ui, Axios BFF, dan App Shell responsif ramah staf senior (`1440×900` & `390×844`)                                                                                                                                                                                                                                                                                                          |
| Backend API (`FS-03`)               | Express 5.3.0, TypeScript, kontrak REST/Joi `/api/v1`, autentikasi JWT + RBAC (`ADMIN`/`STAFF`), dan `AiServiceClient` internal                                                                                                                                                                                                                                                                                                        |
| Database (`FS-02`)                  | Prisma 7 + PostgreSQL 17 (`User`, `Customer`, `Menu`, `Ingredient`, `RecipeItem`, `Order`, `Invoice`, `Payment`, `Feedback`, `ChatSession`, `ChatLog`) + seed bersih                                                                                                                                                                                                                                                                   |
| Layanan AI (`AI-01`–`AI-06`)        | FastAPI + OpenAPI 3.1/Scalar, model ML mandiri (`AI-02` relevansi 2 kelas, `AI-03` sentimen 2 kelas), ChromaDB KB (`AI-04`, Hit@3 `1.0`), Agentic RAG (`AI-05`), & Business Insight (`AI-06`) — lihat [README AI Service](apps/ai-service/README.md)                                                                                                                                                                                   |
| Kontrak REST                        | Success envelope `{ data, meta }`, RFC 9457 errors, UUID `X-Request-Id`, `X-Internal-Token`, pagination helpers, dan helper 204                                                                                                                                                                                                                                                                                                        |
| Dokumentasi API                     | Scalar + OpenAPI 3.1 pada kedua backend, dengan gerbang akses produksi fail-closed (`DOCS_ENABLED`)                                                                                                                                                                                                                                                                                                                                    |
| Worker & Infra (`OPS-01`/`02`/`04`) | Worker Node.js independen, Compose dev/VPS + Caddy TLS, `security:check`, serta kode serving SLM vLLM di [`infra/modal/`](infra/modal/README.md)                                                                                                                                                                                                                                                                                       |
| Data Science (`DS-01`–`DS-03`)      | Pipeline wrangling reproducible (`01_data_wrangling.ipynb`, 9 tabel raw → 8 tabel bersih di `data/processed/`, 0 PII), EDA 5 pertanyaan bisnis (`02_eda_business_questions.ipynb` + `reports/figures/`), kamus data (`data/dictionary/data_dictionary.md`), & draf kontrak KPI (`data/dictionary/kpi_definitions.md`) — seluruh baris ekspor saat ini berlabel `is_synthetic = True` (simulasi; data riil `[Menunggu Konfirmasi PIC]`) |
| Quality dan CI                      | Vitest, Pytest, coverage `>= 80%`, ESLint/Ruff, TypeScript/Mypy strict, build, smoke, dan validasi Compose pada workflow `dev`                                                                                                                                                                                                                                                                                                         |

### Sedang dikembangkan (Menuju M3–M4)

- Modul operasional lengkap menu/resep (`FS-04`), pesanan/jadwal (`FS-05`), keuangan/invoice DP 60% (`FS-06`), chat web/agent tools (`FS-07`), dasbor analitik (`FS-08`), dan pengingat otomatis (`FS-09`).
- Forecasting permintaan per menu & integrasi serving (`DS-04`–`DS-05`), verifikasi & audit akurasi akhir (`DS-06`), serta pembaruan pipeline `DS-01`/`DS-02` setelah ekspor data riil PIC tersedia.
- Integrasi kanal WhatsApp (`AI-07`) serta bring-up live Staging VPS, Vercel, dan Modal GPU (`OPS-03`–`OPS-06`).

### AI V2 (branch `ai-v2`, belum dipromosikan ke `dev`)

AI V2 mengubah asisten AI dari satu alur RAG menjadi beberapa agen yang dipilih berdasarkan maksud pesan. Kodenya sudah ada dan defaultnya **nonaktif** (`AI_V2_ENABLED=false`).

- **Maksud pesan:** classifier buatan sendiri dengan 6 kelas, yaitu info menu, transaksi, keluhan, operasional bisnis, sapaan, dan di luar domain.
- **Empat agen:** info menu, transaksi, keluhan, dan operasional. Tiap agen hanya mendapat tool yang diizinkan untuk peran penggunanya.
- **Dua jenis pengguna:** tim internal dan pelanggan, masing-masing lewat web dan WhatsApp. Pelanggan tidak bisa membuka omzet, SOP internal, atau pesanan orang lain.
- **Keluhan:** tiket dibuat hanya setelah pelanggan mengonfirmasi ringkasannya, lalu diteruskan ke pengelola.

Rancangan teknisnya ada di [Arsitektur](docs/architecture.md#ai-v2-branch-ai-v2), hasil evaluasinya di [README AI Service](apps/ai-service/README.md), dan rencana uji staging di [`docs/ai-v2/e2e`](docs/ai-v2/e2e/evidence-template.md). Uji end-to-end di staging: `not run`.

**Redis + BullMQ hanya opsi masa depan**, tidak diinstal atau dijalankan. Telegram tidak digunakan. Cakupan resmi dan batas fitur tercatat dalam [PRD Utama](docs/PRD.md) dan [27 spesifikasi issue](docs/spec/issues/README.md).

## Arsitektur

Frontend ditargetkan ke **Vercel**. API, AI service, worker, dan infrastruktur internal ditargetkan ke **VPS**. Pembagian ini tidak menjalankan worker terus-menerus di Vercel.

| Workspace         | Tanggung jawab                                                 | Target penggunaan          |
| ----------------- | -------------------------------------------------------------- | -------------------------- |
| `apps/web`        | Frontend Next.js; future server-side API fetch                 | Vercel                     |
| `apps/api`        | Backend operasional Express dan pemilik integrasi WAHA & email | VPS, Express + TypeScript  |
| `apps/ai-service` | Backend Python; pemilik boundary RAG, ML, Insight, dan Chroma  | VPS, FastAPI/Uvicorn       |
| `apps/worker`     | Proses background independen; saat ini liveness saja           | VPS, Node.js               |
| `packages/db`     | Prisma schema/config dan akses database lazy                   | Shared package server-only |
| `packages/types`  | Kontrak TypeScript bersama                                     | Web, API, dan worker       |

<details>
<summary><strong>Lihat diagram arsitektur lengkap</strong></summary>

![Arsitektur Smart Catering: workspace, target Vercel/VPS, infrastruktur, dan CI dev](docs/assets/smart-catering-architecture.png)

[PNG resolusi tinggi](docs/assets/smart-catering-architecture.png) · [SVG yang dapat diedit](docs/assets/smart-catering-architecture.svg)

Garis putus-putus menunjukkan integrasi yang belum aktif. Diagram menjelaskan fondasi Fase 0 dan target deployment, bukan klaim semua layanan sudah terhubung atau dideploy.

</details>

**Boundary utama:**

- Browser/web hanya membaca `apps/web/.env` (`NEXT_PUBLIC_APP_NAME` dan `API_BASE_URL` server-only) dan tidak mengakses root `.env`, database, Chroma, atau AI service secara langsung.
- API memiliki modul `auth`, `menus`, `orders`, `finance`, `analytics`, `chat`, `reminders`, serta integrasi `waha` dan `email`. `AI_SERVICE_URL` disiapkan untuk komunikasi internal, tetapi belum dipanggil pada Fase 0.
- AI service memiliki boundary `rag`, `insight`, `ml`, dan `chroma`. Extras LangChain/Chroma SDK dan scikit-learn dikunci dalam `uv.lock`, tetapi **tidak diinstal secara default**.
- Worker tidak mengimpor internal API/AI dan belum memiliki job, koneksi database, maupun queue.
- Di VPS, hanya API dipetakan ke host `127.0.0.1:3001` di belakang reverse proxy TLS. AI, worker, PostgreSQL, Chroma, dan WAHA tetap di jaringan container tanpa host port.

### Struktur repository

```text
./
├── apps/
│   ├── web/
│   │   ├── app/                         # Next.js frontend (Tailwind + shadcn/ui)
│   │   ├── components/
│   │   ├── lib/                         # Axios client dan helper UI
│   │   └── .env.example                 # Template env khusus frontend
│   ├── api/
│   │   ├── src/                         # Express app, rute /api/v1, kontrak REST Joi
│   │   ├── modules/                     # Boundary bisnis (menus, orders, finance, dll)
│   │   └── integrations/                # Boundary WAHA dan email
│   ├── ai-service/
│   │   ├── app/                         # FastAPI dan boundary AI (rag, ml, insight, chroma)
│   │   ├── tests/
│   │   ├── pyproject.toml
│   │   └── uv.lock
│   └── worker/src/                      # Node.js independen
├── packages/
│   ├── db/                              # Prisma, konfigurasi, src/
│   └── types/src/                       # Shared TypeScript types
├── data/                                # Riset dan kamus bahan katering
├── notebooks/                           # Eksperimen model data
├── infra/
│   ├── docker/                          # Compose dan Dockerfiles
│   └── modal/                           # Konfigurasi GPU serverless Modal (vLLM)
├── docs/                                # PRD, ADR, panduan, spec/ (27 issue)
├── scripts/                             # Launcher layanan, isolasi env, dan smoke test
├── .github/workflows/ci.yml
├── .env.example                         # Template env root (backend, Prisma, Compose)
├── package.json
├── package-lock.json
└── turbo.json
```

Aplikasi web memakai layout `app/` di root workspace; API memakai `src/` (`apps/api/src/` -> `dist/src/index.js`); worker dan shared packages tetap memakai `src`. Ruang kerja `data/`, `notebooks/`, `infra/modal/`, dan `docs/spec/` mendukung kegiatan tim engineering dan riset. Lihat [peta repository](docs/repository-structure.md) dan [keputusan arsitektur](docs/decisions/README.md) untuk detail.

## Teknologi

| Lapisan                   | Teknologi                                                            |
| ------------------------- | -------------------------------------------------------------------- |
| Workspace dan task runner | npm **12.1.0**, npm Workspaces, Turborepo **2.11.10**                |
| Runtime dan bahasa Node   | Node.js **24.15.0**, TypeScript **5.9.3**                            |
| Frontend Web              | Next.js **16.4.5**, React **19.3.1**, Tailwind CSS, shadcn/ui, Axios |
| Backend Operasional       | Express **5.3.0**, TypeScript, Node.js                               |
| Runtime dan backend AI    | Python **3.12**, uv **0.13.7**, FastAPI, Pydantic, Uvicorn           |
| Data                      | PostgreSQL **17**, Prisma **7.10.1** + adapter `pg`, ChromaDB        |
| Kontrak API               | Joi **18.3.2**, Pydantic, OpenAPI **3.1**, Scalar                    |
| Quality                   | ESLint, Prettier, Vitest/V8, Ruff, Mypy, Pytest/pytest-cov           |
| Deployment dan integrasi  | Vercel untuk web; Docker Compose/VPS untuk backend; WAHA opsional    |

Dependency Node dikunci pada `package-lock.json` root, dependency Python pada `apps/ai-service/uv.lock`. Jangan menggunakan pnpm/Yarn atau membuat lockfile npm per workspace. Detail versi Python/extras tersedia di [pyproject.toml](apps/ai-service/pyproject.toml).

## Usage

### Prasyarat

- Git dan checkout repository; jalankan semua command berikut dari **root repository**.
- **Node.js 24.15.0** dan **npm 12.1.0**, sesuai `.nvmrc` dan `packageManager`.
- **Python 3.12** dan **uv 0.13.7**; proyek mendukung Python `>=3.12,<3.14`.
- **Docker Engine/Desktop + Docker Compose v2** hanya jika menjalankan infrastruktur/container.

Landing, health, dokumentasi API, generation Prisma, test, dan build dapat dijalankan **tanpa PostgreSQL/Chroma/WAHA online**. UI Scalar memerlukan koneksi browser ke bundle jsDelivr yang dipin; endpoint skema mentah tidak membutuhkan CDN.

### Prasyarat singkat per OS

Pastikan **Node.js `24.15.0`** (sesuai `.nvmrc`), **npm `12.1.0`**, dan **`uv`** (mengelola Python 3.12 otomatis) sudah terpasang:

- **macOS / Linux:**

  ```sh
  # Node 24 (lewat nvm)
  nvm install && nvm use
  # uv (Python package manager) — macOS bisa juga: brew install uv
  curl -LsSf https://astral.sh/uv/install.sh | sh
  ```

- **Windows (PowerShell):**
  ```powershell
  # Pasang Node.js 24.15.0 (nvm-windows / fnm / installer resmi) lalu uv:
  powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
  ```

### Quick start

**1. Salin 2 file environment:**

- **macOS / Linux / Windows PowerShell:**
  ```sh
  cp .env.example .env
  cp apps/web/.env.example apps/web/.env
  ```
- **Windows Command Prompt (CMD):**
  ```bat
  copy .env.example .env
  copy apps\web\.env.example apps\web\.env
  ```

Hanya ada 2 file `.env` di repo ini (root `.env` untuk backend/Compose dan `apps/web/.env` untuk frontend). Jangan commit file `.env` nyata; detail seluruh variabel dan allowlist ada di [panduan environment](docs/environment.md).

**2. Install dependency & generate Prisma Client** (sama untuk Windows, macOS, & Linux):

```sh
npm ci
npm run ai:sync
npm run db:generate
```

`ai:sync` menyinkronkan virtualenv Python dari `uv.lock`. Extras RAG/ML (`langgraph`, `pandas`, `httpx`, dll.) sudah terkunci di `uv.lock` dan siap diinstal saat diperlukan.

**3. Jalankan layanan satu per satu** (buka terminal/tab terpisah sesuai area yang sedang dikerjakan — sama di Windows, macOS, & Linux):

```sh
npm run dev:web      # Frontend Next.js (http://localhost:3000)
npm run dev:api      # Backend Express /api/v1 (http://localhost:3001)
npm run dev:ai       # AI Service FastAPI (http://127.0.0.1:8001)
npm run dev:worker   # Background Worker (http://127.0.0.1:3002)
```

Atau jalankan bersama: `npm run dev` (`web` + `api`) atau `npm run dev:all` (semua 4 layanan sekaligus). Pilihan tambahan: `npm run dev:backend` (menjalankan `api` + `ai-service` + `worker`). Setiap command `dev*` menetapkan mode `development` secara otomatis (`NODE_ENV=development` untuk Node dan `APP_ENV=development` untuk AI service). Hentikan proses foreground dengan **Ctrl+C**.

### Akses lokal dan dokumentasi OpenAPI/Scalar

| Komponen                     | Alamat default                                                         |
| ---------------------------- | ---------------------------------------------------------------------- |
| Web                          | <http://localhost:3000>                                                |
| API health                   | <http://localhost:3001/health> · <http://localhost:3001/api/v1/health> |
| API Scalar / OpenAPI         | <http://localhost:3001/docs> · <http://localhost:3001/api/openapi>     |
| AI health                    | <http://127.0.0.1:8001/health>                                         |
| AI Scalar / OpenAPI          | <http://127.0.0.1:8001/docs> · <http://127.0.0.1:8001/openapi.json>    |
| Worker liveness              | <http://127.0.0.1:3002/health>                                         |
| PostgreSQL, jika infra aktif | `127.0.0.1:5432`                                                       |
| Chroma, jika infra aktif     | <http://127.0.0.1:8000>                                                |
| WAHA, jika profil aktif      | <http://127.0.0.1:3003>                                                |

Endpoint health hanya membuktikan **liveness proses**, bukan readiness database, vector store, atau WhatsApp. Port di tabel ini adalah port development host; port dan eksposur VPS berbeda.

### Menjalankan infrastruktur opsional

Pastikan Docker Engine berjalan. Isi root `.env` dengan `POSTGRES_PASSWORD` dan `WAHA_API_KEY` acak, kuat, dan berbeda **sebelum command Compose apa pun**. Key WAHA tetap diperlukan untuk interpolasi walaupun profilnya belum diaktifkan.

```sh
npm run infra:config
npm run infra:up
```

Defaultnya menjalankan PostgreSQL dan Chroma. WAHA tidak otomatis dinyalakan:

```sh
npm run infra:waha
```

Mengaktifkan container WAHA **tidak** membuat sesi WhatsApp atau mengirim pesan. Prototipe integrasi membutuhkan persetujuan mitra. Hentikan infrastruktur tanpa menghapus named volumes dengan:

```sh
npm run infra:down
```

### Build dan menjalankan hasil build

```sh
npm run db:validate
npm run build
npm run start
```

`start` secara default menjalankan built **web + API**. Gunakan command berikut untuk menjalankan seluruh aplikasi, khusus backend, atau layanan individual setelah `npm run build`:

```sh
npm run start:all
npm run start:backend
npm run start:web
npm run start:api
npm run start:ai
npm run start:worker
```

Launcher `start*` menjalankan proses dalam mode produksi (`NODE_ENV=production` untuk Node, `APP_ENV=production` untuk AI service). Built API dijalankan sebagai server Express Node.js dengan memetakan `API_HOST` dan `API_PORT` (default `127.0.0.1:3001`) ke `HOSTNAME`/`PORT` internal tanpa memercayai `HOSTNAME`/`PORT` warisan shell; `start:ai` menjalankan Uvicorn tanpa reload pada `AI_HOST`:`AI_PORT` (default `127.0.0.1:8001`); `start:worker` menjalankan worker pada `WORKER_HOST`:`WORKER_PORT` (default `127.0.0.1:3002`). Di container VPS, layanan hanya menerima variabel `environment` yang dideklarasikan secara eksplisit pada file Compose. Panduan ini bukan instruksi provisioning server; lihat [deployment VPS](docs/deployment-vps.md) untuk host, rahasia, TLS, dan container.

## Standar kontrak REST, OpenAPI 3.1, dan keamanan

Kedua backend menggunakan kontrak yang sama. Contoh envelope sukses:

```json
{
  "data": { "status": "ok", "service": "api" },
  "meta": { "requestId": "<uuid>" }
}
```

- **200/201:** envelope `data` dan `meta`; respons berpaginasi dapat menambahkan `meta.pagination`.
- **204:** body kosong, tanpa `Content-Type` JSON, tetap menyertakan `X-Request-Id`.
- **400/401/403/404/405/422/500:** RFC 9457 dengan `application/problem+json`. JSON rusak menghasilkan 400; validasi skema menghasilkan 422. Error 500 tidak mengekspos pesan exception internal, input, SQL, atau stack trace.
- **Request ID:** UUID kanonis v1–v8 dinormalisasi; nilai hilang/tidak valid diganti UUIDv4. ID tersedia pada header `X-Request-Id` dan body JSON.
- **Pagination:** helper dan skema reusable tersedia; belum ada endpoint list bisnis pada Fase 0.
- **Pengecualian envelope:** skema OpenAPI tetap JSON mentah, `/docs` berupa HTML, dan worker mengembalikan liveness internal `{"status":"ok","service":"worker"}`.

### Akses dokumentasi di produksi

Dokumentasi default aktif pada development/test, **nonaktif pada produksi** (`NODE_ENV=production` untuk API, `APP_ENV=production` untuk AI). Saat nonaktif, `/docs` **dan** endpoint skema mengembalikan 404.

Jika diaktifkan melalui `DOCS_ENABLED=true`, produksi mewajibkan `DOCS_USERNAME` dan `DOCS_PASSWORD` minimal 32 karakter melalui **HTTP Basic di belakang TLS**. Kredensial salah menghasilkan 401; konfigurasi tidak aman gagal tertutup dengan 500 generik. Respons dokumentasi menggunakan `private, no-store` dan `Vary: Authorization`.

Scalar memakai bundle yang dipin; AI agent, telemetry, persistensi auth, remote proxy, dan font eksternal dinonaktifkan. Kredensial tidak disisipkan ke HTML, URL, atau request CDN.

Kontrak helper berlaku pada request yang mencapai handler. Penolakan transport sebelum handler harus ditangani oleh kebijakan reverse proxy. Detail validasi, pagination, dan batas framework ada di [kontrak arsitektur](docs/architecture.md#kontrak-wire-rest-openapi-310-dan-keamanan-dokumentasi).

## Perintah utama

<details>
<summary><strong>Daftar script npm dari root repository</strong></summary>

| Command                                                                                 | Kegunaan                                                      |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `npm run ai:sync`                                                                       | Sinkronisasi environment Python dari uv.lock                  |
| `npm run build:packages`                                                                | Build shared db/types                                         |
| `npm run dev` / `npm run dev:all`                                                       | Development `web` + `api` (default) / keempat aplikasi        |
| `npm run dev:web` / `npm run dev:backend`                                               | Development frontend saja / ketiga layanan backend            |
| `npm run dev:api` / `npm run dev:ai` / `npm run dev:worker`                             | Development layanan backend individual                        |
| `npm run infra:config` / `npm run infra:up` / `npm run infra:down`                      | Validasi / start / stop infra                                 |
| `npm run infra:vps:check` / `npm run infra:vercel:check` / `npm run security:check`     | Preflight keamanan VPS Compose, Vercel BFF, dan rahasia Git   |
| `npm run infra:waha`                                                                    | Aktifkan profil WAHA opsional                                 |
| `npm run db:generate` / `npm run db:validate`                                           | Prisma Client generation / schema validation                  |
| `npm run lint` / `npm run typecheck`                                                    | ESLint/Ruff dan TypeScript/Mypy                               |
| `npm test` / `npm run test:coverage`                                                    | Test Node + Python, dengan/tanpa laporan coverage             |
| `npm run format` / `npm run format:check`                                               | Format / periksa format Prettier + Ruff                       |
| `npm run build`                                                                         | Build enam workspace termasuk distribusi Python               |
| `npm run start` / `npm run start:all`                                                   | Menjalankan built `web` + `api` (default) / keempat aplikasi  |
| `npm run start:backend`                                                                 | Menjalankan ketiga layanan backend hasil build                |
| `npm run start:web` / `npm run start:api` / `npm run start:ai` / `npm run start:worker` | Menjalankan masing-masing aplikasi hasil build secara mandiri |
| `npm run smoke`                                                                         | Periksa startup, kontrak HTTP/docs, dan shutdown empat proses |

</details>

Gunakan `npm install` untuk perubahan dependency Node dan `uv lock` dari `apps/ai-service` untuk perubahan dependency Python. File generated/cache seperti `.next/`, `.turbo/`, `coverage/`, dan `.venv/` diabaikan Git; dokumentasi proyek tetap dilacak.

## Pengujian dan CI

Jalankan pemeriksaan berikut setelah dependency dan environment disiapkan:

```sh
npm run format:check
npm run lint
npm run db:generate
npm run db:validate
npm run typecheck
npm run test:coverage
npm run build
npm run smoke
```

Bebaskan port `3000`, `3001`, `3002`, dan `8001` sebelum `smoke`. Vitest V8 memeriksa helper kontrak REST di `apps/api/src`, environment worker, dan loader environment layanan (`scripts/service-environment.mjs`); Pytest memeriksa `apps/ai-service/app`. Threshold minimum coverage **80% berlaku pada scope suite**, bukan klaim seluruh UI/repository sudah tercakup.

Workflow [CI Dev](.github/workflows/ci.yml) terpicu pada **push** dan **pull request** untuk branch `dev` dan `ai-v2`. Workflow mencakup test/coverage, quality checks, Prisma, build, smoke, validasi Compose, serta build image VPS tanpa deployment. Coverage diunggah sebagai artifact CI.

Skenario end-to-end **100 nasi box** bisa dijalankan dengan `npm run e2e:100-box` terhadap API lokal ber-data seed. Skrip ini membuat data sungguhan, jadi jangan arahkan ke database produksi. Hasil uji internal, kecocokan hitung bahan 10, 50, dan 100 porsi, serta formulir pengukuran waktu proses untuk demo PIC ada di [Pengukuran Waktu Proses & Uji E2E](docs/pengukuran-waktu-proses.md). Panduan pemakaian aplikasi untuk staf dan Pengelola ada di [Panduan Pengguna](docs/user-manual.md).

Hasil lokal tercatat pada [bukti validasi](docs/README.md#status-dan-batas-bukti). Build/start container dan koneksi infrastruktur memerlukan Docker Engine; konfigurasi workflow bukan bukti run GitHub, branch protection, atau deployment sudah berhasil. Tidak ada badge CI/deployment yang menyatakan keberhasilan belum terverifikasi.

## Deployment

| Target    | Cakupan                                                                                 | Panduan                                                   |
| --------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Vercel    | `apps/web` saja (`vercel.json`, security headers, BFF `/api/health` → `API_BASE_URL`)   | [Deployment Vercel (`OPS-03`)](docs/deployment-vercel.md) |
| VPS       | API (`CORS_ALLOWED_ORIGINS`), AI service, worker, PostgreSQL, Chroma, dan WAHA opsional | [Deployment VPS (`OPS-02`)](docs/deployment-vps.md)       |
| Modal GPU | Inference SLM/LLM open-source vLLM untuk AI Business Insight (`AI-06`)                  | [Deployment Modal GPU (`OPS-04`)](infra/modal/README.md)  |

### Catatan Hasil Build & Tautan Akses Publik (`OPS-03`)

| Aspek Deployment Frontend (`apps/web`)    | Status & Bukti Saat Ini                                                                                 |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Build Command Monorepo Vercel             | `cd ../.. && npm run build -- --filter=@smart-catering/web...` (terkunci di `apps/web/vercel.json`)     |
| Verifikasi Build, Header & BFF Lokal / CI | Lulus `npm run infra:vercel:check`, `npm run build`, Vitest (`>= 80%` coverage), dan `npm run smoke`    |
| Ketahanan BFF Saat Backend/DB Tidak Aktif | `/api/health` & `/api/v1/health` mengembalikan RFC 9457 `503` aman tanpa crash & tanpa bocor kredensial |
| Tautan URL Publik Vercel (`*.vercel.app`) | `[Menunggu Deploy Akun Vercel Tim]` — perbarui tabel ini setelah project diimpor ke akun Vercel tim     |

Reverse proxy, TLS, DNS, backup, rahasia, dan akses server dikelola operator. Scheduler/reminder fase berikutnya dapat berada di VPS; tidak memerlukan worker terus-menerus di Vercel atau ketergantungan pada Vercel Cron Hobby.

## Struktur dan dokumentasi

| Dokumen                                                                            | Isi                                                                                                 |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| [Indeks dokumentasi](docs/README.md)                                               | Navigasi dan bukti validasi                                                                         |
| [Dokumentasi AI Service (`AI-01`–`AI-06`)](apps/ai-service/README.md)              | Evaluasi ML (`AI-02`/`AI-03`), RAG/ChromaDB (`AI-04`/`AI-05`), Insight (`AI-06`), & atribusi sumber |
| [Tata Kelola Data (`data/README.md`)](data/README.md)                              | Pembagian `data/raw`, `data/processed` (8 tabel bersih `DS-01`), `data/synthetic`, `knowledge`      |
| [Kamus Data (`DS-03`)](data/dictionary/data_dictionary.md)                         | Skema lengkap 8 tabel bersih & dataset AI, enum `FS-02`, standar satuan bahan & faktor konversi     |
| [Kontrak Formula KPI (`DS-02`)](data/dictionary/kpi_definitions.md)                | Definisi matematis 8 KPI dasbor (`FS-08`/`AI-06`/`DS-06`), aturan filter, & baseline verifikasi     |
| [Notebook DS & AI (`notebooks/README.md`)](notebooks/README.md)                    | Wrangling (`DS-01`), EDA 5 pertanyaan bisnis (`DS-02`), relevansi (`AI-02`), & sentimen (`AI-03`)   |
| [PRD Utama](docs/PRD.md)                                                           | Master PRD Capstone A26-CS105                                                                       |
| [PRD Fase 0](docs/PRD_FASE_0.md)                                                   | Scope dan acceptance criteria fondasi awal                                                          |
| [Mockup UI & Desain Responsif (`FS-01`)](docs/spec/ui-mockup-fs-01.md)             | Wireframe alur layar, peta rute, dan alasan desain UI                                               |
| [Spesifikasi teknis & issues](docs/spec/README.md)                                 | Indeks spesifikasi teknis dan 27 issue untuk 4 area tim                                             |
| [Struktur repository](docs/repository-structure.md)                                | Pemilik source, entry point, dan artefak generated                                                  |
| [Arsitektur](docs/architecture.md)                                                 | Diagram, boundary, kontrak API, dan topologi                                                        |
| [Development](docs/development.md)                                                 | Setup lengkap, script, dan troubleshooting                                                          |
| [Environment](docs/environment.md)                                                 | File env, variabel, dan keamanan                                                                    |
| [Architecture Decision Records](docs/decisions/README.md)                          | Alasan keputusan arsitektur                                                                         |
| [Rencana implementasi](docs/superpowers/plans/2026-11-04-fase-0-setup-monorepo.md) | Rencana Fase 0 yang diterima                                                                        |
| [Changelog](CHANGELOG.md)                                                          | Riwayat perubahan                                                                                   |

### Evaluasi Data Science & Validasi Data Akhir M4 (`DS-01`–`DS-06`)

Pipeline wrangling ([`notebooks/01_data_wrangling.ipynb`](notebooks/01_data_wrangling.ipynb)), EDA ([`notebooks/02_eda_business_questions.ipynb`](notebooks/02_eda_business_questions.ipynb)), _demand forecasting_ ([`notebooks/03_demand_forecasting.ipynb`](notebooks/03_demand_forecasting.ipynb)), klasifikasi teks AI ([`notebooks/04_relevance_classification.ipynb`](notebooks/04_relevance_classification.ipynb), [`notebooks/05_sentiment_analysis.ipynb`](notebooks/05_sentiment_analysis.ipynb)), serta validasi & audit akhir M4 ([`notebooks/06_m4_validation_audit.ipynb`](notebooks/06_m4_validation_audit.ipynb)) menggunakan ekspor **`data/raw/` sebagai _single source of truth_** struktur data proyek dan menjadi sumber tunggal seluruh angka evaluasi di bawah ini, menghasilkan 8 tabel bersih di `data/processed/` serta artefak inferensi di `apps/ai-service/app/ml/forecasting/artifacts/`.

> **Status Data & Batas Klaim:** Seluruh baris pada `data/processed/`, `data/synthetic/`, dan `packages/db/prisma/seed.ts` saat ini berpenanda **`is_synthetic = true`** (data simulasi untuk pengembangan & demonstrasi sistem, bukan transaksi atau ulasan pelanggan riil Catering Si Kembar). Seluruh model ML dan proyeksi permintaan berfungsi sebagai **alat bantu kuantitatif pendukung keputusan berdasarkan data terbatas**, bukan klaim dampak bisnis komersial dan bukan jaminan akurasi operasional penuh.

#### 1. Ringkasan Kualitas Dataset & Distribusi Kelas

- **Data Transaksi (`DS-01`, `is_synthetic = true`):** `20` pesanan (`18` valid `DELIVERED`, `2` `CANCELLED`; total `3.580` box pada pesanan valid; omzet `Rp 49.690.000`; kas masuk valid `Rp 49.690.000`; `18` ulasan dengan rata-rata rating `4,39/5,00`), `30` item pesanan, `38` pembayaran, `10` pelanggan teranonimisasi (`CUST_001`–`CUST_010`), `14` menu, `18` bahan baku, dan `102` baris resep.
- **Dataset Klasifikasi Teks AI (`data/synthetic/`, `is_synthetic = true`):**
  - `relevance_dataset.csv` (`AI-02`): `481` baris (`305` `relevant`, `176` `out_of_domain`; split 80:20 `384` train / `97` test, `0` overlap) → LogisticRegression tuned `F1 = 1,00`, `Accuracy = 1,00`.
  - `sentiment_dataset.csv` (`AI-03`): `420` baris (`260` `positive`, `160` `negative`; split 80:20 `336` train / `84` test, `0` overlap) → LogisticRegression tuned `F1 = 0,9677`, `Accuracy = 0,9762`.

#### 2. Evaluasi Komparatif Model Forecasting (`DS-04` / `DS-05`)

Evaluasi _walk-forward_ kronologis (`28` minggu latih / `7` minggu uji dari `35` minggu `W-MON`, `12` minggu aktif, horizon 1–4 minggu, sparsity per menu `94,5%` minggu bernilai nol):

| Model & Skenario Uji                     | Strategi                | MAE   | RMSE  | WAPE      |
| ---------------------------------------- | ----------------------- | ----- | ----- | --------- |
| Nol (referensi pembanding)               | –                       | 3,99  | 22,44 | **1,000** |
| **MA-4 (model terpilih)**                | `direct_weekly`         | 6,83  | 24,93 | **1,711** |
| MA-4 top-down                            | `top_down_hierarchical` | 6,83  | 24,43 | 1,711     |
| Random Forest tanpa lag/rolling (ablasi) | `direct_weekly`         | 9,96  | 27,78 | 2,494     |
| Random Forest dengan lag/rolling         | `direct_weekly`         | 10,65 | 28,03 | 2,667     |
| Random Forest tuned (`TimeSeriesSplit`)  | `direct_weekly`         | 11,72 | 25,64 | 2,935     |
| Random Forest top-down                   | `top_down_hierarchical` | 13,46 | 37,26 | 3,371     |

- **Analisis:** Pada riwayat 35 minggu simulasi yang sangat _intermittent_, Moving Average (MA-4) lebih stabil daripada Random Forest, dan penambahan fitur lag/rolling maupun _hyperparameter tuning_ belum meningkatkan akurasi dibanding MA-4; seluruh model juga masih kalah dari referensi nol (`WAPE 1,000`), sehingga artefak disiapkan sebagai fondasi integrasi `DS-05` dan wajib dilatih ulang setelah data historis riil PIC mencukupi.

#### 3. Ringkasan Audit Integritas & Privasi M4 (`DS-06`)

- **Audit Privasi & Kebersihan Repo:** `0` kebocoran PII (nama asli, telepon, email, alamat jalan), `0` data gaji/payroll, `0` berkas `data/raw/*.csv` terlacak di Git, `0` direktori `.ipynb_checkpoints`, dan `100%` data demo/seed bertanda `is_synthetic = true`.
- **Audit Kalkulator Bahan (`FS-04`) & `DS-05` × `FS-04`:** Skala linear `10`, `50`, dan `100` porsi terverifikasi eksak (`0%` selisih) pada seluruh `14` menu di [`notebooks/06_m4_validation_audit.ipynb`](notebooks/06_m4_validation_audit.ipynb); integrasi `POST /api/v1/ml/forecast/demand` (`horizonWeeks = 2`, total `68` porsi) ke resep standar menghasilkan proyeksi `7` bahan baku tanpa `NaN`/negatif.
- **Audit `AI-03` & `AI-06`:** `POST /api/v1/insight/generate` lulus _numeric guardrail_ (`unexpected_tokens = 0`, `0` halusinasi angka).
- **Temuan Lintas Track (`FS-08`):** Modul analitik `GET /api/v1/analytics/overview` (`FS-08`) belum diimplementasikan di `apps/api/src/modules/`, sehingga perbandingan langsung ke respons JSON `FS-08` ditandai sebagai item terbuka pra-demo PIC.

### Keputusan desain responsif ramah staf senior (`FS-01`)

App Shell di `apps/web` dirancang khusus untuk operasional dapur **Catering Si Kembar** agar mudah digunakan staf senior di desktop (`1440×900`) maupun ponsel (`390×844`):

- **Navigasi ≤ 2 ketukan:** Sidebar vertikal tetap pada desktop (`>= 1024px`) dan bottom bar 5 slot + laci menu pada mobile (`< 768px`), dengan label familiar (_Jadwal Hari Ini_, _Pesanan_, _Menu & Bahan_, _Tagihan_) dan tombol kata kerja lugas (_Simpan Pesanan_, _Hitung Bahan_, _Cetak Invoice_).
- **Aksesibilitas & keterbacaan dapur:** Area sentuh minimal **`44×44 px`**, teks isi `16px` dengan angka `tabular-nums`, tema terang ber-kontras tinggi **WCAG AA (≥ 4.5:1)** tanpa dark mode berlebih, dan indikator status jelas (_memuat_, _berhasil_, _gagal_, serta status koneksi jaringan).
- **Standar UI operasional anti-slop:** Antarmuka bebas dari kode isu developer internal, status model matematis, dan label "simulasi/mockup". Menggunakan badging editorial status dot tipis, menyatukan status pembayaran ke kolom finansial, dan tombol keluar akun langsung di pojok bawah sidebar.
- **Keterpisahan tampilan peran:** Menu _Tagihan_ dan _Analitik_ disembunyikan pada pratinjau peran `STAFF` (otorisasi resmi ditegakkan di backend `FS-03`). Rincian wireframe dan tabel alasan desain tersedia di [Mockup UI & Desain Responsif (`FS-01`)](docs/spec/ui-mockup-fs-01.md).

## Kontribusi

### Tim dan kontributor

**Smart Catering** dikembangkan oleh tim Capstone **Asah led by Dicoding** bekerja sama dengan mitra **Catering Si Kembar**.

[Kontributor GitHub](https://github.com/Catering-Si-Kembar/smart-catering/graphs/contributors) · [Pull requests](https://github.com/Catering-Si-Kembar/smart-catering/pulls) · [Repository resmi](https://github.com/Catering-Si-Kembar/smart-catering)

| Area kepemilikan                       | Cakupan workspace & artefak                                          |
| -------------------------------------- | -------------------------------------------------------------------- |
| Frontend Web                           | `@smart-catering/web` (`apps/web`)                                   |
| Backend Operasional & Kontrak Database | `@smart-catering/api` (`apps/api`), `@smart-catering/db`             |
| Layanan AI (RAG, ML & Chroma Boundary) | `@smart-catering/ai-service` (`apps/ai-service`)                     |
| Background Worker & Infrastruktur      | `@smart-catering/worker` (`apps/worker`), `infra/docker`, `scripts/` |
| Kontrak Tipe, Pengujian & Dokumentasi  | `@smart-catering/types` (`packages/types`), `docs/`, CI workflow     |

> Repository ini bersifat **private**. Daftar kontributor dan statistik dapat dilihat melalui halaman GitHub oleh pengguna yang memiliki akses; README tidak memakai generator avatar/statistik pihak ketiga yang tidak dapat membaca repository private.

### Pelaporan bug dan permintaan fitur

- **Report Bug (Laporan Bug):** Sertakan command yang dijalankan (misalnya `npm run dev:backend` atau `npm run smoke`), sistem operasi, output `node --version`, `npm --version`, dan `uv --version`, serta pesan error lengkap. **Jangan pernah** menyertakan isi file `.env`, password database, `WAHA_API_KEY`, atau `DOCS_PASSWORD` di dalam laporan.
- **Request Feature (Permintaan Fitur):** Jelaskan masalah operasional di **Catering Si Kembar** yang ingin diselesaikan, workspace yang terdampak (`web`, `api`, `ai-service`, `worker`, `db`, atau `types`), serta kesesuaiannya dengan boundary arsitektur di [PRD Fase 0](docs/PRD_FASE_0.md) dan [ADR](docs/decisions/README.md).

### Alur kontribusi teknis

1. Tempatkan perubahan pada workspace pemiliknya; jangan mengimpor DB/secret ke `apps/web` atau internal API/AI ke `apps/worker`.
2. Pertahankan `package-lock.json` root dan `apps/ai-service/uv.lock`, serta gunakan hanya dua sumber environment lokal (`.env` dan `apps/web/.env`) tanpa meng-commit secret, cache, atau laporan coverage.
3. Jalankan [pemeriksaan sebelum PR](docs/development.md#pemeriksaan-sebelum-pr), lalu ajukan PR ke branch `dev` sesuai template [.github/pull_request_template.md](.github/pull_request_template.md) dengan menyertakan `Closes #<nomor-issue>` merujuk [27 spesifikasi issue](docs/spec/issues/README.md) di [repository resmi](https://github.com/Catering-Si-Kembar/smart-catering).
4. Perbarui dokumentasi dan ADR bila kontrak wire, skrip, variabel environment, atau keputusan arsitektur berubah.

## Identitas mitra

Nama platform adalah **Smart Catering**, dengan **Catering Si Kembar** sebagai mitra proyek. Logo resmi pada header berasal dari aset yang diberikan mitra dan disimpan tanpa mengubah desainnya di [`docs/assets/logo-katering-si-kembar.png`](docs/assets/logo-katering-si-kembar.png). Penyertaan logo bukan penetapan lisensi kode atau izin penggunaan ulang merek di luar proyek.
