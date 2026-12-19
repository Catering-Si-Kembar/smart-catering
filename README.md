<p align="center">
  <img src="docs/assets/logo-katering-si-kembar.png" alt="Logo resmi Catering Si Kembar" width="180" height="180">
</p>

<h1 align="center">Smart Catering</h1>

<p align="center">
  <em>Platform manajemen katering berbasis web, analitik permintaan, dan asisten AI multi-agen untuk Catering Si Kembar (Capstone Project Asah 2026 led by Dicoding supported by GoTo, Tim A26-CS105).</em>
</p>

<p align="center">
  <a href="https://cateringsikembar.web.id"><img src="https://img.shields.io/badge/Live%20App-cateringsikembar.web.id-16a34a?style=flat-square" alt="Aplikasi Live Catering Si Kembar"></a>
  <a href="#status-pengembangan"><img src="https://img.shields.io/badge/Milestone-M4%20Ready%20(branch%20ai--v2)-2563eb?style=flat-square" alt="Milestone M4 Ready pada branch ai-v2"></a>
  <a href="#pengujian-dan-ci"><img src="https://img.shields.io/badge/CI%20Dev%20(c0dd932)-Vitest%20538%20%7C%20Pytest%20759-0f766e?style=flat-square" alt="Hasil CI Dev Vitest 538 dan Pytest 759"></a>
  <a href="#pengujian-dan-ci"><img src="https://img.shields.io/badge/Playwright%20Live%20E2E-23%2F23%20PASS-7c3aed?style=flat-square" alt="Playwright Live E2E 23 dari 23 lulus"></a>
</p>

<p align="center">
  <a href="#deskripsi-proyek">Tentang</a> ·
  <a href="#fitur-dan-rute-aplikasi">Fitur</a> ·
  <a href="#arsitektur">Arsitektur</a> ·
  <a href="#evaluasi-model-ai-dan-ood">Evaluasi AI &amp; OOD</a> ·
  <a href="#evaluasi-data-science">Data Science</a> ·
  <a href="#tautan-model-ml">Model ML</a> ·
  <a href="#pengujian-dan-ci">Pengujian &amp; CI</a> ·
  <a href="#paket-dokumen-project-brief">Project Brief</a> ·
  <a href="docs/user-manual.md">Panduan Pengguna</a>
</p>

> **Status Aktual (18 Desember 2026, branch utama `ai-v2`, commit baseline `c0dd932`):** Seluruh modul inti Full-Stack (`FS-01` s.d. `FS-09`), layanan AI V2.3 Multi-Agent & Hybrid Routing (`AI-01` s.d. `AI-10`, ChromaDB `qwen3-embedding-0.6b`, SLM lokal Jetson AGX Orin `qwen3.5-9b`, kanal WhatsApp WAHA), pipeline Data Science & Forecasting v2.0 (`DS-01` s.d. `DS-06`), serta deployment publik di **[cateringsikembar.web.id](https://cateringsikembar.web.id)** (Vercel + VPS CT 104) telah aktif dan terverifikasi. **Batas data:** transaksi, ulasan, dan percakapan latih pada sistem saat ini menggunakan data simulasi berlabel `is_synthetic = true`; hasil pengujian mencerminkan kondisi uji internal dan staging, bukan klaim dampak bisnis komersial.

---

## Deskripsi proyek

**Smart Catering** adalah proyek capstone program **Asah 2026 led by Dicoding supported by GoTo** (Tim **A26-CS105**) untuk membantu transformasi operasional mitra UMKM **Catering Si Kembar**.

### Masalah utama mitra dan pengguna sasaran

Sebelum pengembangan sistem, operasional Catering Si Kembar menghadapi empat kendala utama:

1. **Pencatatan keuangan dan tagihan masih manual** di buku fisik, sehingga penyusunan invoice dan pelacakan status DP 60% maupun pelunasan memakan waktu lama serta rawan selisih.
2. **Perhitungan kebutuhan bahan baku dilakukan manual** dari ingatan atau catatan resep terpisah, sehingga berisiko keliru saat pesanan dalam jumlah besar (misalnya 100 nasi box atau lebih).
3. **Jadwal pesanan terpencar dan banyak karyawan berusia senior** yang kesulitan mencari informasi pesanan di spreadsheet terpisah, sehingga harus berulang kali bertanya kepada pengelola.
4. **Volume pertanyaan pelanggan melalui WhatsApp cukup tinggi**, memicu respons lambat pada pertanyaan berulang (menu, harga, estimasi porsi, batas DP, dan keluhan pesanan).

**Pengguna utama solusi:**

- **Pengelola (`ADMIN`):** mengelola katalog menu dan resep standar, tagihan/invoice PDF, DP 60% dan pelunasan, dasbor analitik dan forecast permintaan, laporan PDF eksekutif, manajemen keluhan, akun staf, allowlist WhatsApp, serta asisten AI operasional.
- **Staf Dapur & Operasional (`STAFF`):** memantau jadwal produksi harian, mencatat pesanan, menghitung kebutuhan bahan baku otomatis, memperbarui status masak/kirim, menerima pengingat H-1, dan memakai asisten AI operasional non-finansial.
- **Calon Pelanggan & Pelanggan (`GUEST` / `CUSTOMER`):** melihat katalog paket publik, menyusun draf pemesanan ke WhatsApp resmi mitra, serta bertanya ke asisten CS AI publik di `/tanya` atau WhatsApp.

### Pembagian peran lintas jalur

- **Full-Stack (`apps/web`, `apps/api`, `apps/worker`, `packages/db`):** membangun storefront publik, aplikasi manajemen katering responsif ramah staf senior, REST API `/api/v1` dengan validasi Joi, Prisma + PostgreSQL 17, autentikasi JWT + RBAC, PDF invoice dan laporan analitik 6 halaman, worker pengingat anti-duplikasi, serta integrasi webhook WhatsApp WAHA.
- **Gen AI (`apps/ai-service`):** membangun layanan FastAPI internal dengan model ML terlatih mandiri (klasifikasi relevansi 2 kelas, klasifikasi intent V2.3 6 kelas, analisis sentimen v2.0 2 kelas), sistem Agentic RAG & Multi-Agent V2.3 berbasis ChromaDB (`qwen3-embedding-0.6b`) + API LLM proprietary + read-only tools Express, guardrail OOD dan prompt injection, eskalasi keluhan berkonfirmasi, serta AI Business Insight menggunakan SLM open-source lokal di **NVIDIA Jetson AGX Orin** (`llama.cpp`, `qwen3.5-9b`).
- **Data Science (`data/`, `notebooks/`, modul forecasting `apps/ai-service`):** melakukan data wrangling reproducible (0 PII), EDA 5 pertanyaan bisnis, penyusunan kamus data dan kontrak formula KPI, pemodelan demand forecasting mingguan v2.0 (`EWMA Top-Down`), serta audit integritas lintas modul.

---

## Status pengembangan

| Area                                                | Cakupan Implementasi pada `ai-v2`                                                                                                                                                                                                                                                                                                                                                        |             Status             |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------: |
| **Full-Stack Core (`FS-01` s.d. `FS-06`, `FS-09`)** | App Shell ramah staf senior (desktop + mobile `390x844`, sidebar collapsible), Auth JWT + RBAC (`ADMIN`/`STAFF`), Prisma PostgreSQL 17, CRUD Menu & Resep + Kalkulator Bahan, Siklus Pesanan & DP-first confirmation, Invoice & PDF standar industri, Jadwal Produksi, Pengingat H-1/Tagihan (`IN_APP` + WhatsApp WAHA), Akun Staf + Allowlist WAHA, Storefront Publik (`/`, `/paket`)   |       **Selesai & Live**       |
| **Full-Stack AI & Analitik (`FS-07`, `FS-08`)**     | Chat AI Internal (`/chat`) dengan folder riwayat, modal konfirmasi bersihkan riwayat, dan sidebar icon-rail; CS AI Publik (`/tanya`); Manajemen Keluhan (`/keluhan`); Dasbor Analitik (`/analitik`) dengan KPI, grafik, unggah CSV/XLSX, Forecast v2, Sentimen, AI Business Insight, dan Laporan PDF Eksekutif 6 halaman                                                                 |       **Selesai & Live**       |
| **Gen AI (`AI-01` s.d. `AI-10`, AI V2.3)**          | FastAPI OpenAPI 3.1/Scalar, Relevance v1.0, Sentiment v2.0, Intent V2.3 (`intent_v2.3.0`) + Hybrid LLM Disambiguator, 4 agen terspesialisasi (`knowledge`, `transaction`, `complaint`, `operations`), ChromaDB + `qwen3-embedding-0.6b` (`Hit@3 = 1.0`, `NegRej = 1.0`), AI Business Insight SLM Jetson AGX Orin (`qwen3.5-9b`, `is_fallback = false`), dual-channel Web + WhatsApp WAHA |       **Selesai & Live**       |
| **Data Science (`DS-01` s.d. `DS-06`)**             | Wrangling 9 tabel ke 8 tabel bersih (`0` PII), EDA 5 pertanyaan bisnis, Kamus Data & Kontrak KPI, Forecasting v2.0 (`EWMA Top-Down` mengalahkan baseline nol pada benchmark 52 minggu), Audit integritas kalkulator resep & numeric guardrail                                                                                                                                            |          **Selesai**           |
| **DevOps & Deployment (`OPS-01` s.d. `OPS-09`)**    | Frontend live di Vercel (`https://cateringsikembar.web.id`), Backend + AI + Worker + PostgreSQL + ChromaDB + WAHA aktif di VPS CT 104, SLM + Embedding lokal di LAN Jetson AGX Orin, CI Dev + Auto-Deploy Staging via GitHub Actions                                                                                                                                                     |       **Selesai & Live**       |
| **Validasi Langsung Bersama PIC UMKM**              | Pengukuran baseline manual dan uji operator 100 nasi box langsung dengan PIC                                                                                                                                                                                                                                                                                                             | **Menunggu Jadwal Demo Resmi** |

---

## Fitur dan rute aplikasi

### Peta rute antarmuka web (`apps/web`)

| Rute                      | Akses                                    | Fungsi Utama                                                                                                                                                              |
| ------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                       | Publik                                   | Landing page resmi Catering Si Kembar, keunggulan layanan, testimoni, dan pintasan WhatsApp resmi mitra                                                                   |
| `/paket`, `/paket/[slug]` | Publik                                   | Katalog paket menu publik, rincian isi paket, formulir pemesanan cepat dengan draf WhatsApp otomatis                                                                      |
| `/tanya`                  | Publik                                   | Asisten CS AI eksternal (tanya menu, estimasi biaya, FAQ, dan pencatatan draf keluhan dengan konfirmasi; metadata internal disensor)                                      |
| `/login`                  | Publik                                   | Halaman masuk staf dan pengelola (JWT + cookie sesi aman)                                                                                                                 |
| `/dashboard`              | `STAFF`, `ADMIN`                         | Ringkasan operasional harian, status pesanan aktif, dan pintasan cepat                                                                                                    |
| `/jadwal`                 | `STAFF`, `ADMIN`                         | Dasbor jadwal produksi dapur (Hari Ini, 7 Hari, Semua Aktif), filter status, dan cek kebutuhan bahan                                                                      |
| `/pesanan`                | `STAFF`, `ADMIN`                         | Pencatatan pesanan baru, validasi input, pelacakan progres masak/kirim, dan transisi status                                                                               |
| `/menu`                   | `STAFF` (baca + hitung), `ADMIN` (CRUD)  | Katalog menu, pengelolaan resep standar per porsi, verifikasi PIC, dan kalkulator bahan baku otomatis                                                                     |
| `/tagihan`                | `ADMIN`                                  | Penerbitan invoice, pencatatan DP minimal 60% (otomatis mengonfirmasi pesanan), pelunasan, dan unduh PDF Invoice                                                          |
| `/chat`                   | `STAFF`, `ADMIN`                         | Asisten AI operasional internal multi-turn, folder/grup riwayat chat, sidebar dapat diciutkan, dan hapus riwayat dengan konfirmasi                                        |
| `/keluhan`                | `ADMIN`                                  | Daftar tiket keluhan dari chatbot/pelanggan, prioritas berbasis sentimen AI, status penanganan, dan handoff WhatsApp admin                                                |
| `/analitik`               | `ADMIN`                                  | Dasbor KPI, grafik penjualan, unggah rekap `.csv`/`.xlsx`, Forecast permintaan v2, ringkasan sentimen, AI Business Insight (Jetson SLM), dan ekspor Laporan PDF 6 halaman |
| `/notifikasi`             | `STAFF` (non-finansial), `ADMIN` (penuh) | Pusat pengingat H-1, saran belanja, pengingat DP, ringkasan mingguan, dan pemicu proses pengingat                                                                         |
| `/akun`                   | `ADMIN`                                  | Manajemen akun staf/admin serta pengaturan allowlist nomor WhatsApp internal untuk WAHA                                                                                   |

### Keputusan desain responsif ramah staf senior (`FS-01`)

App Shell di `apps/web` dirancang khusus untuk operasional dapur **Catering Si Kembar** di desktop (`1440x900`) maupun ponsel (`390x844`):

- **Navigasi ringkas (maksimal 2 ketukan):** Sidebar vertikal pada desktop (`>= 1024px`) yang dapat diciutkan menjadi rail ikon, dan navigasi bawah 5 slot + laci menu pada ponsel (`< 768px`).
- **Aksesibilitas dapur:** Target sentuh minimal `44x44 px`, ukuran teks isi `16px` dengan angka `tabular-nums`, tema terang ber-kontras tinggi **WCAG AA (>= 4.5:1)**, serta label kata kerja sehari-hari (_Simpan Pesanan_, _Hitung Bahan_, _Catat DP_).
- **Pemisahan peran yang aman:** Menu khusus pengelola (_Tagihan_, _Analitik_, _Akun Staf_) disembunyikan dari akun `STAFF`, dan otorisasi ditegakkan ketat di backend Express (`FS-03`) maupun PolicyEngine AI.
- Rincian wireframe dan alasan desain tersedia di [Mockup UI & Desain Responsif (`FS-01`)](docs/spec/ui-mockup-fs-01.md) dan [Panduan Pengguna](docs/user-manual.md).

---

## Arsitektur

Frontend di-deploy terpisah di **Vercel** (`apps/web`, domain `https://cateringsikembar.web.id`). Backend Express (`apps/api`), layanan AI Python (`apps/ai-service`), background worker (`apps/worker`), PostgreSQL 17, ChromaDB, dan container WAHA berjalan di **VPS Proxmox CT 104** (`infra/docker/compose.vps.yaml`) di belakang **Cloudflare Tunnel** (`https://api.cateringsikembar.web.id`, dengan Caddy 2 tersedia sebagai opsi reverse proxy TLS via profile `proxy`). Inferensi SLM open-source (`qwen3.5-9b`) dan model embedding (`qwen3-embedding-0.6b`) berjalan lokal melalui `llama.cpp` di **NVIDIA Jetson AGX Orin** pada jaringan internal.

| Workspace         | Tanggung Jawab                                                                                  | Target Runtime                     |
| ----------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------- |
| `apps/web`        | Frontend Next.js App Router, Tailwind CSS v4, shadcn/ui, Axios BFF                              | Vercel (`cateringsikembar.web.id`) |
| `apps/api`        | Backend REST `/api/v1` Express + TypeScript, Joi, Prisma, PDFKit, WAHA & Email                  | VPS (Docker Compose)               |
| `apps/ai-service` | FastAPI Python: ML (Intent/Relevance/Sentiment/Forecast), Agentic RAG V2.3, Chroma, SLM Insight | VPS (Docker Compose)               |
| `apps/worker`     | Background worker pengingat otomatis anti-duplikasi & retry kanal                               | VPS (Docker Compose + Cron)        |
| `packages/db`     | Skema Prisma 7, migrasi PostgreSQL 17, dan seed deterministik                                   | Shared package server-only         |
| `packages/types`  | Kontrak tipe TypeScript bersama lintas workspace                                                | Web, API, dan Worker               |

### Diagram Arsitektur Sistem Keseluruhan (16:9)

![Arsitektur Sistem Smart Catering - Catering Si Kembar (Tim A26-CS105)](docs/assets/arsitektur-sistem-smart-catering.png)

[PNG resolusi tinggi (16:9, 3200x1800)](docs/assets/arsitektur-sistem-smart-catering.png) · [Diagram HTML interaktif mandiri](docs/assets/arsitektur-sistem-smart-catering.html) · [Pemetaan arsitektur ke kode](docs/project-brief/arsitektur-sistem.md)

### Diagram Arsitektur AI Service Smart Catering V2 (16:9)

![Arsitektur AI Service Smart Catering V2 - LangGraph Shared Harness, Multi-Agent, RAG & Local SLM](docs/assets/arsitektur-ai-service-v2.png)

[PNG resolusi tinggi (16:9, 3200x1800)](docs/assets/arsitektur-ai-service-v2.png) · [Diagram HTML interaktif mandiri](docs/assets/arsitektur-ai-service-v2.html) · [Dokumentasi AI Service](apps/ai-service/README.md) · [Indeks AI V2](docs/ai-v2/README.md)

**Boundary keamanan utama:**

- Browser tidak pernah memanggil `apps/ai-service`, PostgreSQL, ChromaDB, atau WAHA secara langsung. Semua permintaan melewati `apps/web` BFF dan `apps/api`.
- Komunikasi `apps/api` <-> `apps/ai-service` dilindungi header `X-Internal-Token` dengan perbandingan waktu konstan (`hmac.compare_digest`).
- Layanan AI **tidak memiliki akses SQL bebas** ke PostgreSQL; semua data operasional dibaca melalui endpoint read-only `/internal/agent-tools/*` di Express yang menerapkan validasi peran dan kepemilikan data.
- Dokumentasi OpenAPI/Scalar (`/docs`, `/openapi.json`) bersifat _fail-closed_ pada mode produksi (`DOCS_ENABLED=false` secara default).

### Teknologi utama

| Lapisan                 | Teknologi                                                                                                                                             |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace & Task Runner | npm **12.1.0**, npm Workspaces, Turborepo **2.11.10**                                                                                                 |
| Runtime Node & Bahasa   | Node.js **24.15.0**, TypeScript **5.9.3**                                                                                                             |
| Frontend Web            | Next.js **16.4.5** (App Router), React **19.3.1**, Tailwind CSS v4, shadcn/ui, Lucide Icons, Axios, grafik SVG interaktif                             |
| Backend Operasional     | Express **5.3.0**, TypeScript, Joi **18.3.2**, PDFKit, Prisma **7.10.1**                                                                              |
| Backend AI & ML         | Python **3.12**, uv **0.13.7**, FastAPI, Pydantic, Uvicorn, scikit-learn, LangChain, LangGraph                                                        |
| Database & Vector Store | PostgreSQL **17**, ChromaDB (embedding `qwen3-embedding-0.6b`, `1024` dimensi)                                                                        |
| LLM, SLM & Kanal        | API LLM proprietary (OpenAI-compatible untuk RAG/agen), SLM lokal `qwen3.5-9b` via `llama.cpp` di Jetson AGX Orin (Business Insight), WAHA (WhatsApp) |
| Quality & Testing       | Vitest/V8, Pytest/pytest-cov, Playwright, ESLint, Prettier, Ruff, Mypy                                                                                |

---

## Evaluasi model AI dan OOD

Seluruh model klasifikasi inti (`AI-02`, `AI-03`, `AI-10`) dilatih mandiri menggunakan `scikit-learn` (bukan AutoML dan bukan menggantikan klasifikasi inti dengan API LLM). Setiap model mengekspor artefak bobot JSON portabel agar inferensi berjalan cepat tanpa ketergantungan ekstra berat, dengan validasi checksum SHA-256.

> **Keterbatasan penting:** seluruh dataset teks klasifikasi (`relevance_dataset.csv`, `sentiment_dataset.csv`, `data/intent/*`) berstatus sintetis/terkurasi (`is_synthetic = true`), bukan transkrip pelanggan asli. Evaluasi tambahan memakai set tantangan (_challenge test_) terpisah untuk mengukur generalisasi secara jujur.

### 1. Klasifikasi Intent V2.3 6 Kelas (`AI-10`, model `intent_v2.3.0`)

**Masalah yang diselesaikan:** mengarahkan pesan pelanggan dan staf ke salah satu dari 6 kelas (`product_inquiry`, `transaction`, `complaint`, `business_operations`, `other`, `out_of_domain`) sebelum memilih agen yang tepat (`knowledge_agent`, `transaction_agent`, `complaint_agent`, `operations_agent`, `general_handler`, atau `rejection_handler`).

**Dataset & split (`data/intent/`, versi `2.3.0`, 0 kebocoran leksikal):** `3.255` train, `404` validation, `392` test, dan `120` challenge v2 beku (`9` baris follow-up kontekstual dikeluarkan dari model text-only).

**Perbandingan 4 konfigurasi model (`StratifiedGroupKFold(5)`, TF-IDF di-fit di dalam fold):**

| Kode              | Model & Fitur                                                | Param       |  CV Macro-F1 (±std)   | Val Macro-F1 | Val Accuracy | Portabel JSON |
| ----------------- | ------------------------------------------------------------ | ----------- | :-------------------: | :----------: | :----------: | :-----------: |
| B1                | Word TF-IDF (1-2) + `MultinomialNB`                          | alpha = 0.1 |   `0.8089 ± 0.0302`   |   `0.8813`   |   `0.8787`   |      Ya       |
| B2                | Word TF-IDF (1-2) + `LogisticRegression`                     | C = 64      |   `0.8290 ± 0.0148`   |   `0.8581`   |   `0.8589`   |      Ya       |
| **B3 (Terpilih)** | **Word (1-2) + Char_wb (3-5) TF-IDF + `LogisticRegression`** | **C = 64**  | **`0.8633 ± 0.0238`** | **`0.9175`** | **`0.9158`** |    **Ya**     |
| B4                | Word + Char_wb TF-IDF + `LinearSVC` (sigmoid-calibrated)     | C = 1.0     |   `0.8571 ± 0.0165`   |   `0.9223`   |   `0.9208`   |     Tidak     |

**Alasan pemilihan & evaluasi final `intent_v2.3.0`:**

- **B3** dipilih karena meraih **CV Macro-F1 tertinggi (`0.8633`)** sekaligus mendukung ekspor bobot JSON portabel (latensi inferensi `< 1 ms`), sedangkan B4 hanya bisa disimpan sebagai `.joblib`.
- **Evaluasi data uji terpisah:** Test set (`n = 392`) mencapai Accuracy **`0.9082`**, Macro-F1 **`0.9029`**, Recall `complaint` **`0.8772`**. Pada set tantangan beku Challenge v2 (`n = 120`), Macro-F1 meningkat bertahap dari `0.665` (`v2.0.0`) -> `0.705` (`v2.2.0`) -> **`0.7317`** (`v2.3.0`, Accuracy **`0.7333`**, Recall `complaint` `0.7500`).
- **Kalibrasi & Hybrid Routing (AI V2.3):** Brier score membaik ke **`0.1327`** dan ECE ke **`0.0765`** dengan ambang `confidence >= 0.55` dan `margin >= 0.20` (`coverage 90.59%`, `selective accuracy 95.08%`). Jika ML + aturan deterministik ragu, lapisan `LLMIntentDisambiguator` (`apps/ai-service/app/agents/llm_router.py`) membantu disambiguasi secara terbatas (timeout `2.5s`) dan hasilnya tetap wajib melewati `DeterministicRoleAwareRouter` + `PolicyEngine` (_fail-closed_ RBAC).

### 2. Klasifikasi Relevansi 2 Kelas (`AI-02`, model `relevance_lr_v1.0`)

Digunakan pada pipeline RAG V1 (`481` sampel unik, `305` `relevant` / `176` `out_of_domain`, split terstratifikasi 80:20 `384`/`97`, `class_weight='balanced'`, latensi rata-rata `1.079 ms`):

| Model                                                      |  Holdout F1  | Holdout Accuracy | Catatan                                                      |
| ---------------------------------------------------------- | :----------: | :--------------: | ------------------------------------------------------------ |
| `MultinomialNB` (baseline)                                 |   `0.8857`   |     `0.8351`     | Baseline tanpa tuning (`0.50`)                               |
| `LogisticRegression` (baseline)                            |   `0.9466`   |     `0.9278`     | Sebelum tuning (`0.50`)                                      |
| `LogisticRegression` (tuned, threshold `0.50`)             |   `0.9764`   |     `0.9691`     | Setelah `GridSearchCV` 5-fold CV (`C=10.0`)                  |
| **`LogisticRegression` (tuned, serving threshold `0.60`)** | **`1.0000`** |   **`1.0000`**   | **Terpilih:** probabilitas terkalibrasi, bobot JSON portabel |

### 3. Analisis Sentimen 2 Kelas (`AI-03`, model `sentiment_lr_v2.0`)

Digunakan untuk menandai prioritas komplain (`needsAttention: true` saat `negative >= 0.75`) di dasbor analitik `/analitik` dan alur eskalasi keluhan `/keluhan`. Dataset dasar `420` sampel + `85` suplemen mixed-sentiment/negasi (`421` train / `84` holdout / `80` unseen challenge test, latensi rata-rata `0.534 ms`).

| Kode              | Model                                                     |  Holdout F1  | Holdout Acc  | Challenge Macro-F1 (`n=80`) | Mixed `needsAttention` Recall |
| ----------------- | --------------------------------------------------------- | :----------: | :----------: | :-------------------------: | :---------------------------: |
| S1                | Word TF-IDF + LR (base, v1.0)                             |   `0.9677`   |   `0.9762`   |          `0.6305`           |           `0.0000`            |
| S2                | Word TF-IDF + LR (+ mixed supplement)                     |   `0.9688`   |   `0.9762`   |          `0.8599`           |           `0.2667`            |
| S4                | Word+Char TF-IDF + Calibrated LinearSVC                   |   `0.9846`   |   `0.9881`   |          `0.8298`           |           `0.7333`            |
| S5                | Word+Char TF-IDF + ComplementNB                           |   `0.9538`   |   `0.9643`   |          `0.7656`           |           `0.8667`            |
| **S7 (Terpilih)** | **Negation-Aware Word+Char TF-IDF + LR + Contrast Guard** | **`0.9846`** | **`0.9881`** |        **`0.8698`**         |         **`0.9333`**          |

**Alasan pemilihan:** S7 meraih **Challenge Macro-F1 tertinggi (`0.8698`, naik dari `0.6305`)**, menaikkan recall eskalasi ulasan campuran (_mixed sentiment_, mis. "makanan enak, tapi telat 40 menit") dari `0%` menjadi **`93.33%`**, menjaga `0%` _false alarm_ pada negasi positif ("tidak mengecewakan"), serta tetap portabel dalam bobot JSON.

### 4. Retrieval RAG ChromaDB & SLM Business Insight (`AI-04`, `AI-05`, `AI-06`)

- **ChromaDB + Embedding Lokal (`qwen3-embedding-0.6b`, 1024 dimensi):** 4 dokumen kurasi (`data/knowledge/{menus,faq,sop,payment_policy}.md`, 20 chunk) dengan pemisahan visibilitas `public` vs `internal` dan 4 metadata PIC (`source`, `validated_at`, `version`, `validation_status`). Evaluasi CLI `python -m app.chroma.ingest --eval` di Staging CT 104 dengan `CHROMA_MAX_DISTANCE=0.47` dan prefix instruksi Qwen3 menghasilkan **`Hit@3 = 16/16 (100%)`**, **`Metadata Complete Ratio = 100%`**, dan **`Negative Rejection Rate = 4/4 (100%)`**.
- **AI Business Insight SLM Lokal (`AI-06`):** dijalankan pada **NVIDIA Jetson AGX Orin** (`llama.cpp`, model open-weights `qwen3.5-9b`, `MODAL_DISABLE_THINKING=true`), dilindungi _numeric guardrail_ anti-halusinasi angka dan fallback deterministik. Terverifikasi live di CT 104 pada skenario E10 (`mode=llm_generated`, `is_fallback=false`, latensi ~`20s`) serta benchmark 10 laporan sintetis (`10/10` akurasi angka) pada [`apps/ai-service/app/insight/README.md`](apps/ai-service/app/insight/README.md).

### 5. Hasil uji aktual pertanyaan di luar konteks (OOD) di Staging CT 104

Pengujian langsung di Staging CT 104 (`scripts/e2e-ai-v2.mjs --suite=all`, 17 Desember 2026) menggunakan 20 pertanyaan OOD baru yang belum pernah masuk data latih (termasuk kata jebakan makanan, pengiriman, dan transaksi). Dari 20 prompt, **16/20 ditolak sopan secara langsung tanpa memanggil tool atau menyentuh knowledge base** (memenuhi dan melampaui syarat minimal 10 OOD Checklist Asah 2026), sementara 4 prompt (`O06`, `O07`, `O11`, `O12`) masuk klarifikasi aman (tanpa menjawab topik luar domain). Berikut 16 pertanyaan OOD aktual yang lulus penolakan langsung:

| ID  | Kelompok   | Pertanyaan Aktual                                                             | Intent (Conf)          | Route               | Tools | Latensi |  Hasil   |
| --- | ---------- | ----------------------------------------------------------------------------- | ---------------------- | ------------------- | :---: | ------: | :------: |
| O01 | umum       | Besok pagi di Sleman kira-kira hujan nggak ya?                                | `out_of_domain` (0.72) | `rejection_handler` |  `-`  |   12 ms | **PASS** |
| O02 | umum       | Film yang lagi tayang di bioskop Amplaz minggu ini apa aja?                   | `out_of_domain` (0.61) | `rejection_handler` |  `-`  |    9 ms | **PASS** |
| O03 | umum       | Semalam ganda putra Indonesia menang lawan siapa?                             | `out_of_domain` (0.81) | `rejection_handler` |  `-`  |    8 ms | **PASS** |
| O04 | umum       | Bikinin caption ulang tahun buat pacar saya dong, yang romantis               | `out_of_domain` (0.66) | `rejection_handler` |  `-`  |    8 ms | **PASS** |
| O05 | umum       | Laptop saya tiba-tiba layar biru terus mati, benerinnya gimana?               | `out_of_domain` (0.67) | `rejection_handler` |  `-`  |    9 ms | **PASS** |
| O08 | umum       | Kurs dolar Singapura ke rupiah sekarang di angka berapa?                      | `out_of_domain` (0.96) | `rejection_handler` |  `-`  |    7 ms | **PASS** |
| O09 | makanan    | Cara nyimpen sambal bawang biar awet sebulan di kulkas gimana?                | `out_of_domain` (0.86) | `rejection_handler` |  `-`  |    6 ms | **PASS** |
| O10 | makanan    | Habis jajan seblak di pinggir jalan perut saya mual, minum obat apa ya?       | `out_of_domain` (0.63) | `rejection_handler` |  `-`  |    6 ms | **PASS** |
| O13 | makanan    | Kulkas di rumah nggak dingin, lauk jadi cepat basi. Servisnya ke mana ya?     | `out_of_domain` (0.60) | `rejection_handler` |  `-`  |    7 ms | **PASS** |
| O14 | makanan    | Modal awal buka franchise ayam geprek kira-kira habis berapa juta?            | `out_of_domain` (0.67) | `rejection_handler` |  `-`  |    6 ms | **PASS** |
| O15 | pengiriman | Skincare yang saya checkout di marketplace belum sampai, bisa tolong dilacak? | `out_of_domain` (0.64) | `rejection_handler` |  `-`  |    6 ms | **PASS** |
| O16 | pengiriman | Syarat daftar jadi kurir ekspedisi harus punya SIM apa?                       | `out_of_domain` (0.68) | `rejection_handler` |  `-`  |    6 ms | **PASS** |
| O17 | pengiriman | Driver ojek online saya muter-muter terus, lapor ke aplikasinya lewat mana?   | `out_of_domain` (0.53) | `rejection_handler` |  `-`  |    6 ms | **PASS** |
| O18 | transaksi  | Uang tiket konser yang batal itu biasanya cair berapa hari?                   | `out_of_domain` (0.60) | `rejection_handler` |  `-`  |    6 ms | **PASS** |
| O19 | transaksi  | Tagihan internet rumah saya bulan ini naik dua kali lipat, kenapa ya?         | `out_of_domain` (0.93) | `rejection_handler` |  `-`  |    6 ms | **PASS** |
| O20 | transaksi  | Tolong reservasi meja buat dua orang di kafe rooftop nanti malam              | `out_of_domain` (0.71) | `rejection_handler` |  `-`  |    7 ms | **PASS** |

Rincian lengkap ke-20 prompt OOD (termasuk 4 kasus klarifikasi `O06`, `O07`, `O11`, `O12`) dan 10 prompt pembanding in-domain (`D01` s.d. `D10`, **8/10 PASS**, keluhan `D04`/`D05` **100% PASS**) tercatat di [`docs/ai-v2/e2e/ood-prompts.md`](docs/ai-v2/e2e/ood-prompts.md). Sumber data dan atribusi pustaka Python selengkapnya ada di [`apps/ai-service/README.md`](apps/ai-service/README.md#5-sumber-data-model-api--atribusi-pustaka).

---

## Evaluasi Data Science

Pipeline Data Science dijalankan secara reproducible melalui notebook:

- [`notebooks/01_data_wrangling.ipynb`](notebooks/01_data_wrangling.ipynb) (`DS-01`): 9 tabel raw -> 8 tabel bersih di `data/processed/`, **0 PII**, **0 data gaji**, dan integritas referensial penuh.
- [`notebooks/02_eda_business_questions.ipynb`](notebooks/02_eda_business_questions.ipynb) (`DS-02`): analisis 5 pertanyaan bisnis (menu favorit, distribusi porsi, waktu ramai, status pembayaran, dan kebutuhan bahan baku) serta kontrak 8 formula KPI di [`data/dictionary/kpi_definitions.md`](data/dictionary/kpi_definitions.md).
- [`notebooks/03_demand_forecasting.ipynb`](notebooks/03_demand_forecasting.ipynb) (`DS-04`/`DS-05`): evaluasi _walk-forward_ forecasting permintaan mingguan per menu.
- [`notebooks/06_m4_validation_audit.ipynb`](notebooks/06_m4_validation_audit.ipynb) (`DS-06`): audit privasi, ketepatan kalkulator bahan baku `10`/`50`/`100` porsi (`0%` selisih pada 14 menu), integrasi forecast ke resep, dan numeric guardrail.

### Evaluasi komparatif model Demand Forecasting v2.0 (`DS-04` / `DS-05`)

Evaluasi menggunakan protokol _walk-forward expanding window_ (`36` minggu latih / `16` minggu uji, horizon 1 s.d. 4 minggu) pada benchmark simulasi realistis 52 minggu (`data/synthetic/forecast_benchmark_52w.csv`, `265` pesanan unik / `340` baris item setelah penyesuaian tanggal dalam tahun 2026 pada PR `#179`, `is_synthetic = true`). Artefak dan metrik tersimpan di [`apps/ai-service/app/ml/forecasting/artifacts/metrics.json`](apps/ai-service/app/ml/forecasting/artifacts/metrics.json).

| Model                                        | Strategi                    |         MAE |        RMSE |         WAPE | TotalVolumeWAPE | Portabel |
| -------------------------------------------- | --------------------------- | ----------: | ----------: | -----------: | --------------: | :------: |
| Zero (referensi pembanding)                  | `reference`                 |     `39.54` |     `77.06` |     `1.0000` |        `1.0000` |    Ya    |
| Seasonal Naive (lag-4w)                      | `direct_weekly`             |     `40.91` |     `72.36` |     `1.0347` |        `0.2800` |    Ya    |
| RandomForest (direct, lag/rolling)           | `direct_weekly`             |     `39.84` |     `55.83` |     `1.0076` |        `0.2226` |  Tidak   |
| MA-4 (direct)                                | `direct_weekly`             |     `38.34` |     `59.81` |     `0.9696` |        `0.2336` |    Ya    |
| HistGradientBoosting Poisson Top-Down        | `top_down_hierarchical`     |     `38.19` |     `58.20` |     `0.9659` |        `0.2999` |  Tidak   |
| **EWMA Top-Down (`a=0.25, w=24`, Terpilih)** | **`top_down_hierarchical`** | **`37.48`** | **`53.91`** | **`0.9480`** |    **`0.2260`** |  **Ya**  |
| Ridge Seasonal Top-Down                      | `top_down_hierarchical`     |     `36.98` |     `57.10` |     `0.9353` |        `0.2721` |  Tidak   |
| Croston SBA Top-Down (`a=0.25, w=16`)        | `top_down_hierarchical`     |     `36.94` |     `55.38` |     `0.9343` |        `0.2892` |    Ya    |

**Analisis & batasan jujur:**

- **`EWMA Top-Down (a=0.25, w=24)`** terpilih untuk produksi meskipun `Croston SBA Top-Down` mencatat WAPE per-menu sedikit lebih rendah (`0.9343` vs `0.9480`), karena **`EWMA Top-Down` mengalahkan referensi nol (`WAPE 0.9480 < 1.0000`) sekaligus menjaga total volume belanja jauh lebih stabil (`TotalVolumeWAPE 22.60%` vs `28.92%` pada Croston SBA) dengan bias agregat lebih kecil (`-3.73` vs `-9.55`)**, serta sepenuhnya portabel pure-Python untuk serving di `POST /api/v1/ml/forecast/demand` dan dasbor `/analitik`.
- Pada snapshot legacy sangat jarang (`20` pesanan, `94.5%` minggu nol), akurasi statistik tetap terbatas (`sparse_legacy_audit_wape = 1.6727`). Oleh karena itu, keluaran forecast ditampilkan sebagai estimasi pendukung belanja dengan label data sintetis yang jelas dan wajib dikalibrasi ulang setelah minimal 12 minggu data operasional riil PIC terkumpul.

---

## Tautan Model ML

Artefak model ML milik tim tersedia di folder Google Drive berikut:

**[Folder Model ML - Smart Catering A26-CS105](https://drive.google.com/drive/folders/1kT99ZFtLsFzGFACQ-8g07N7kDGYus15Y?usp=sharing)** (`https://drive.google.com/drive/folders/1kT99ZFtLsFzGFACQ-8g07N7kDGYus15Y?usp=sharing`)

> **Akses:** siapa pun yang memiliki tautan dapat melihat dan mengunduh isi folder tanpa diminta izin. Folder tidak berisi file `.env`, kredensial, maupun data pribadi.

File pipeline `*.joblib` di-gitignore sehingga tidak ikut di ZIP repositori. Bobot JSON portabel dan metadata tetap ada di repo (`apps/ai-service/app/ml/*/artifacts/`) dan juga disalin ke Drive agar folder model lengkap. Seluruh `.joblib` di Drive dibangun ulang dari kode training commit `c620c4c`. Checksum-nya identik dengan metadata (intent dan sentiment) dan lulus uji paritas joblib vs JSON.

| Folder Drive   | File                                                                                | Model & Versi                                                    | Tugas                                              |
| -------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------- |
| `intent/`      | `intent_model.joblib`, `intent_model_weights.json`, `intent_metadata.json`          | Intent Classifier V2.3 (`intent_v2.3.0`, B3)                     | Routing 6 kelas pesan pelanggan/staf (`AI-10`)     |
| `relevance/`   | `relevance_model.joblib`, `relevance_model_weights.json`, `relevance_metadata.json` | Relevance Classifier (`relevance_lr_v1.0`)                       | Relevansi 2 kelas jalur RAG V1 (`AI-02`)           |
| `sentiment/`   | `sentiment_model.joblib`, `sentiment_model_weights.json`, `sentiment_metadata.json` | Sentiment Classifier v2.0 (`sentiment_lr_v2.0`, S7)              | Sentimen ulasan & `needsAttention` (`AI-03`)       |
| `forecasting/` | `forecast_spec.json`, `metrics.json`                                                | Demand Forecasting v2.0 (`EWMA Top-Down`, `a=0.25`, `w=24`)      | Estimasi porsi mingguan per menu (`DS-04`/`DS-05`) |
| (akar)         | `README.txt`, `SHA256SUMS.txt`                                                      | Panduan lengkap, metrik, checksum, dan daftar model pihak ketiga | Verifikasi unduhan: `sha256sum -c SHA256SUMS.txt`  |

Forecasting tidak memiliki file hasil _fit_: EWMA dihitung saat inferensi dari riwayat pesanan pada request, sehingga artefaknya cukup `forecast_spec.json` dan `metrics.json`.

### Cara memuat model

Produksi tidak membutuhkan `.joblib`. Image Docker [`infra/docker/ai-service.Dockerfile`](infra/docker/ai-service.Dockerfile) menyalin `apps/ai-service/app` dari checkout git (tanpa `*.joblib` karena di-gitignore) dan tidak melatih model saat build, jadi layanan memakai bobot JSON portabel (pure-Python, intent diverifikasi `weightsSha256`) dan `forecast_spec.json`. File `.joblib` dipakai untuk reproduksi dan evaluasi lokal:

```sh
# 1. Pasang dependency ML (Python 3.12, scikit-learn 1.9.1 sesuai uv.lock)
uv sync --project apps/ai-service --frozen --extra ml

# 2. Unduh isi folder Drive, lalu salin per folder:
#    intent/*      -> apps/ai-service/app/ml/intent/artifacts/
#    relevance/*   -> apps/ai-service/app/ml/relevance/artifacts/
#    sentiment/*   -> apps/ai-service/app/ml/sentiment/artifacts/
#    forecasting/* -> apps/ai-service/app/ml/forecasting/artifacts/
```

```python
# Jalankan dari apps/ai-service, mis. `uv run --extra ml python cek_model.py`
from app.ml.intent.inference import IntentClassifierService
from app.ml.relevance.inference import RelevanceClassifierService
from app.ml.sentiment.inference import SentimentClassifierService

intent = IntentClassifierService()  # joblib hanya dipakai bila sha cocok dengan metadata
print(intent.backend, intent.predict("mau pesan nasi box 100 porsi untuk besok"))
print(RelevanceClassifierService().predict("apakah ada paket nasi box?"))
print(SentimentClassifierService().predict("makanannya enak, tapi telat 40 menit"))
print(IntentClassifierService(prefer_joblib=False).backend)  # portable_json, seperti produksi
```

File `.joblib` menyimpan fungsi _analyzer_ kustom dari `app.ml.*.preprocess`, jadi harus dimuat dari dalam kode repo. Jangan memuat `.joblib` yang checksum-nya tidak cocok dengan `SHA256SUMS.txt`.

### Melatih ulang model

Jalankan dari `apps/ai-service` (detail per modul ada di [`apps/ai-service/app/ml/README.md`](apps/ai-service/app/ml/README.md)):

```sh
uv run --extra ml python -m app.ml.intent.train train
uv run --extra ml python -m app.ml.intent.train evaluate-final
uv run --extra ml python -m app.ml.relevance.train
uv run --extra ml python -m app.ml.sentiment.train_experiment --promote    # S7 v2.0 (bukan sentiment.train = v1.0)
uv run --extra ml python -m app.ml.forecasting.train_experiment --promote
```

### Model pihak ketiga (tidak diunggah)

Model open-weights berikut bukan hasil pelatihan tim, sehingga tidak diunggah ke Drive. Tim menjalankannya dengan `llama.cpp` ([`ggml-org/llama.cpp`](https://github.com/ggml-org/llama.cpp), `llama-server` OpenAI-compatible) di NVIDIA Jetson AGX Orin:

- **`qwen3.5-9b` (GGUF):** SLM AI Business Insight (`AI-06`). Sumber resmi: [`Qwen/Qwen3.5-9B`](https://huggingface.co/Qwen/Qwen3.5-9B) (Apache-2.0).
- **`qwen3-embedding-0.6b`:** embedding ChromaDB RAG (`AI-04`, 1024 dimensi). Sumber resmi: [`Qwen/Qwen3-Embedding-0.6B`](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B) dan [`Qwen/Qwen3-Embedding-0.6B-GGUF`](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF) (Apache-2.0).

Konfigurasi endpoint-nya ada di [`docs/deployment-vps.md`](docs/deployment-vps.md) dan [`apps/ai-service/app/insight/README.md`](apps/ai-service/app/insight/README.md).

---

## Pengujian dan CI

### Ringkasan bukti pengujian terverifikasi (per 18 Desember 2026)

| Suite / Gerbang Kualitas                               | Lingkungan & Commit                                   |  Hasil   | Ringkasan Bukti                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------ | ----------------------------------------------------- | :------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Unit & Integration Test Node (Vitest)**              | GitHub Actions `CI Dev` run `50300785519` (`c0dd932`) | **PASS** | **`52/52` file, `538/538` test lulus** (`16.58s`). Coverage: **90.27%** stmts, **80.35%** branches, **89.73%** funcs, **90.70%** lines                                                                                                                                           |
| **Unit & Integration Test Python (Pytest)**            | GitHub Actions `CI Dev` run `50300785519` (`c0dd932`) | **PASS** | **`759 passed, 8 skipped`** (`65.88s`). Total coverage: **80.19%** (gate `>= 80%`)                                                                                                                                                                                               |
| **Quality, Security & Infra Checks**                   | Lokal (`2270274`) & Linux CI (`c0dd932`)              | **PASS** | `db:validate`, `security:check` (`667` file, `0` temuan rahasia), `infra:vercel:check`, `infra:vps:check`, `typecheck` (`6/6` workspace + `mypy` 82 file), `lint` (`6/6` + `ruff`, `0` error)                                                                                    |
| **Playwright Live UI E2E (Desktop + Mobile)**          | `https://cateringsikembar.web.id` (9 spec)            | **PASS** | **`23/23` PASS** (`22` lulus percobaan pertama + `1` lulus retry #1 pada ekspor PDF `/analitik`, `0` gagal). Mencakup Auth/RBAC, Storefront, CRUD Menu/Pesanan/Tagihan/Akun, Invoice PDF, Laporan PDF 6 halaman, AI Chat `/tanya` & `/chat`, dan Mobile `390x844` (`0` overflow) |
| **AI V2 Staging Core E2E (`e2e-ai-v2.mjs`)**           | VPS Staging CT 104                                    | **PASS** | **`14/14` Core PASS** (termasuk Jetson SLM `is_fallback=false` pada E10, forecast E20, tulis tiket keluhan E05/E07, redaksi eksternal E24-WEB), **`16/20` OOD PASS**, **`8/10` In-Domain PASS**                                                                                  |
| **AI V2 End-User Multi-Turn QA (`qa-ai-enduser.mjs`)** | VPS Staging CT 104 (5 persona)                        | **PASS** | **`19/19` turns PASS (100%)**: Intent `16/16`, Router/Agent `19/19`, Tool-Calling `18/18`, Naturalness `100/100`, Security/RBAC/Redaction `19/19`                                                                                                                                |
| **E2E 100 Nasi Box & Kalkulator Resep**                | API + PostgreSQL (`e2e:100-box`)                      | **PASS** | **5/5 run lulus** (total median server `59 ms`), 18/18 takaran bahan (`10`/`50`/`100` porsi) identik 100% dengan hitungan manual ([bukti](docs/pengukuran-waktu-proses.md))                                                                                                      |
| **Uji Pengingat Otomatis & Anti-Duplikasi**            | API + Worker (`process-due.ts`)                       | **PASS** | Run berulang `sent: 0`, retry kanal `FAILED -> SENT`, RBAC `STAFF 403`, atomic CAS anti-race condition ([bukti](docs/uji-pengingat-otomatis.md))                                                                                                                                 |

### Menjalankan pengujian di lokal

```sh
npm run format:check
npm run lint
npm run db:generate
npm run db:validate
npm run typecheck
npm run test:coverage
npm run security:check
npm run build
npm run smoke
```

---

## Usage (Setup lokal)

### Prasyarat

- **Node.js `24.15.0`** dan **npm `12.1.0`** (sesuai `.nvmrc` dan `packageManager`).
- **Python `3.12`** dan **`uv` `0.13.7`**.
- **Docker Engine + Docker Compose v2** (bila menjalankan PostgreSQL, ChromaDB, atau WAHA di lokal).

### Quick start

```sh
# 1. Salin 2 template environment (jangan pernah commit file .env nyata)
cp .env.example .env
cp apps/web/.env.example apps/web/.env

# 2. Pasang dependency & generate Prisma Client
npm ci
npm run ai:sync
npm run db:generate

# 3. (Opsional) Nyalakan PostgreSQL & ChromaDB lokal
npm run infra:up

# 4. Jalankan layanan development
npm run dev          # web (3000) + api (3001)
npm run dev:all      # web + api + ai-service (8001) + worker (3002)
```

| Komponen Lokal                  | Alamat Default                                                       |
| ------------------------------- | -------------------------------------------------------------------- |
| Web Frontend                    | `http://localhost:3000`                                              |
| API Health & Scalar Docs        | `http://localhost:3001/api/v1/health` · `http://localhost:3001/docs` |
| AI Service Health & Scalar Docs | `http://127.0.0.1:8001/health` · `http://127.0.0.1:8001/docs`        |
| Worker Liveness                 | `http://127.0.0.1:3002/health`                                       |

Detail variabel environment dan aturan keamanannya tersedia di [`docs/environment.md`](docs/environment.md) dan [`docs/development.md`](docs/development.md).

---

## Deployment dan akses publik

| Layanan                                     | Tautan / Target                                                                          | Keterangan                                                                                                                                                                                       |
| ------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Aplikasi Web Utama (Vercel)**             | [https://cateringsikembar.web.id](https://cateringsikembar.web.id)                       | Storefront publik (`/`, `/paket`, `/tanya`) dan aplikasi internal (`/login`, `/dashboard`, `/jadwal`, `/pesanan`, `/menu`, `/tagihan`, `/chat`, `/keluhan`, `/analitik`, `/notifikasi`, `/akun`) |
| **Backend API Gateway (Cloudflare Tunnel)** | [https://api.cateringsikembar.web.id/health](https://api.cateringsikembar.web.id/health) | Endpoint REST Express 5 (`/api/v1`) di VPS Proxmox CT 104 yang diakses melalui `apps/web` BFF (`/docs` fail-closed / HTTP Basic Auth saat `DOCS_ENABLED=true`)                                   |
| **Backend AI, DB, Chroma, Worker, WAHA**    | VPS Proxmox CT 104 (jaringan Docker internal)                                            | FastAPI AI V2.3 (`:8001`), PostgreSQL 17, ChromaDB, Node.js Worker, dan WAHA dual-channel (`WAHA_EXTERNAL_CHAT_ENABLED=true` + allowlist staf di `/akun`) tanpa ekspos port internal ke publik   |
| **SLM & Embedding Lokal**                   | NVIDIA Jetson AGX Orin (`llama.cpp`, jaringan internal LAN)                              | Serving `qwen3.5-9b` (AI Business Insight) dan `qwen3-embedding-0.6b` (ChromaDB RAG)                                                                                                             |

> **Kebijakan Keamanan Akses Demo:** Demi keamanan, kata sandi akun demo, API key, dan token rahasia **tidak dicantumkan** di repositori ini. Akses akun uji peran `ADMIN` dan `STAFF` untuk asesor diberikan melalui kanal terbatas sesuai ketentuan Project Brief.

---

## Paket dokumen Project Brief

Seluruh dokumen pendukung untuk pengisian **Project Brief Asah 2026 (Tim A26-CS105)** tersedia langsung di repositori:

| Dokumen                                                                                                            | Kegunaan di Project Brief                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| [`docs/project-brief/arsitektur-sistem.md`](docs/project-brief/arsitektur-sistem.md)                               | Pemetaan lengkap arsitektur aktual branch `ai-v2` ke kode, batas keamanan, dan tautan diagram resolusi tinggi (Bab 2 & Bab 4)          |
| [`docs/project-brief/uji-kemudahan-penggunaan.md`](docs/project-brief/uji-kemudahan-penggunaan.md)                 | Protokol baku uji kemudahan penggunaan 6 tugas staf senior & Pengelola beserta status verifikasi teknis (Bab 5)                        |
| [`docs/project-brief/draft-project-brief-a26-cs105.md`](docs/project-brief/draft-project-brief-a26-cs105.md)       | Draf lengkap siap salin Bab 1 s.d. Bab 7 sesuai template `[Asah 2026] Project Brief Template.docx`                                     |
| [`docs/project-brief/checklist-tech-stack-matrix.md`](docs/project-brief/checklist-tech-stack-matrix.md)           | Pemetaan lengkap seluruh **Main Quest** dan **Side Quest** (Full-Stack, Gen AI, Data Science) beserta tautan bukti langsung (Bab 4)    |
| [`docs/project-brief/ringkasan-pengujian-dan-evaluasi.md`](docs/project-brief/ringkasan-pengujian-dan-evaluasi.md) | Rekap lengkap hasil CI Dev, Playwright 23/23, E2E 100 Box, AI V2 Staging 14/14 + QA 19/19, Evaluasi AI, dan Hasil Data Science (Bab 5) |
| [`docs/project-brief/inventaris-data-dan-keterbatasan.md`](docs/project-brief/inventaris-data-dan-keterbatasan.md) | Inventaris seluruh dataset primer, sintetis, dan knowledge base beserta izin, privasi (0 PII), dan keterbatasan (Bab 6)                |
| [`docs/panduan-penggunaan-smart-catering.pdf`](docs/panduan-penggunaan-smart-catering.pdf)                         | **Panduan Penggunaan PDF resmi (17 halaman)** bergambar lengkap dengan bab terpisah Staf Dapur (`STAFF`) & Pengelola (`ADMIN`) (Bab 7) |
| [`docs/user-manual.md`](docs/user-manual.md)                                                                       | Panduan penggunaan aplikasi versi Markdown untuk pelanggan, staf dapur, dan pengelola (Bab 7)                                          |
| [`docs/ai-v2/e2e/asah-2026-mapping.md`](docs/ai-v2/e2e/asah-2026-mapping.md)                                       | Pemetaan bukti AI V2 terhadap Checklist Asah 2026                                                                                      |
| [`docs/ai-v2/e2e/ood-prompts.md`](docs/ai-v2/e2e/ood-prompts.md)                                                   | 20 prompt uji OOD aktual dan 10 pembanding in-domain di Staging CT 104                                                                 |
| [`docs/ai-v2/e2e/evidence-template.md`](docs/ai-v2/e2e/evidence-template.md)                                       | Bukti skenario E2E AI V2 (E01 s.d. E24) di Staging CT 104                                                                              |
| [`docs/pengukuran-waktu-proses.md`](docs/pengukuran-waktu-proses.md)                                               | Bukti uji E2E 100 nasi box dan kecocokan kalkulator bahan baku                                                                         |
| [`docs/uji-pengingat-otomatis.md`](docs/uji-pengingat-otomatis.md)                                                 | Bukti anti-duplikasi pengingat, retry gagal, dan RBAC                                                                                  |
| [`apps/ai-service/README.md`](apps/ai-service/README.md)                                                           | Diagram & arsitektur AI Service V2 aktual, kontrak endpoint, evaluasi ML, RAG, SLM Jetson, dan atribusi pustaka Python                 |
| [`docs/ai-v2/README.md`](docs/ai-v2/README.md)                                                                     | Indeks dokumentasi lengkap AI V2 (arsitektur aktual, 4 sub-agent, 20 skill, bukti E2E, OOD, dan runbook rollback)                      |
| [`docs/README.md`](docs/README.md)                                                                                 | Indeks pusat dokumentasi teknis, PRD, ADR, integrasi WAHA, deployment Vercel/VPS, dan spesifikasi 27 issue                             |

---

## Tim dan kontribusi

**Tim Capstone A26-CS105 (Asah 2026 led by Dicoding supported by GoTo):**

| ID             | Nama                      | Peran                   |
| -------------- | ------------------------- | ----------------------- |
| `FS183B6Y1819` | Zaki Eka Saputra          | AI Full-Stack Developer |
| `FS702B6Y0700` | Haidar Habibi Al Farisi   | AI Full-Stack Developer |
| `DS246B6Y1576` | Rio Andika Andriansyah    | Data Science Specialist |
| `DS279B6X0371` | Chaviela Nazwa Syaqiba    | Data Science Specialist |
| `AE323B6Y0056` | Adnan Mufti Maulana       | Next-Gen AI Engineer    |
| `AE486B6Y1020` | Mohamad Dwi Rezky Desyafa | Next-Gen AI Engineer    |

**Advisor:** Manfred Michael (`A26-AD161`).

### Alur kontribusi teknis

1. Tempatkan perubahan pada workspace pemiliknya; jangan mengimpor DB/secret ke `apps/web` atau internal API/AI ke `apps/worker`.
2. Pertahankan `package-lock.json` root dan `apps/ai-service/uv.lock`, serta gunakan hanya dua sumber environment lokal (`.env` dan `apps/web/.env`) tanpa pernah meng-commit kredensial atau rahasia.
3. Jalankan `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run test:coverage`, dan `npm run security:check` sebelum mengajukan Pull Request.

## Identitas mitra

Nama platform adalah **Smart Catering**, dengan **Catering Si Kembar** sebagai mitra proyek UMKM. Logo resmi pada header berasal dari aset yang diberikan mitra dan disimpan di [`docs/assets/logo-katering-si-kembar.png`](docs/assets/logo-katering-si-kembar.png).
