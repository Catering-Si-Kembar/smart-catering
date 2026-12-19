# Dokumentasi Smart Catering

**Diperbarui:** 2026-12-19 (branch utama `ai-v2`)

Fondasi Fase 0 menggunakan **Hybrid Minimal Monorepo**: empat aplikasi dan dua shared packages sebagai enam workspace npm. Dependency Node dikunci dalam satu `package-lock.json` root; dependency Python dikunci dalam `apps/ai-service/uv.lock`. Frontend ditujukan ke Vercel; API Express, AI service, worker, dan infrastruktur internal ditujukan ke VPS.

## Urutan baca

| Dokumen                                                                                     | Kegunaan                                                                                                                  |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [README root](../README.md)                                                                 | Status M4 live, peta rute, evaluasi AI/OOD, Data Science, dan hasil uji                                                   |
| [Arsitektur Sistem Aktual (`ai-v2`)](project-brief/arsitektur-sistem.md)                    | Diagram arsitektur sistem & AI Service V2 16:9 terbaru (PNG & HTML) beserta pemetaan lengkap komponen ke kode produksi    |
| [Dokumentasi AI Service V2](ai-v2/README.md)                                                | Diagram arsitektur AI V2 (LangGraph, 4 sub-agent, 20 skill, 14 tool), bukti E2E/OOD, dan runbook rollback                 |
| [Protokol Uji Kemudahan Penggunaan](project-brief/uji-kemudahan-penggunaan.md)              | Protokol 6 tugas uji kemudahan penggunaan staf senior & Pengelola (siap dipakai pada sesi demo PIC)                       |
| [Draf Project Brief Asah 2026 (A26-CS105)](project-brief/draft-project-brief-a26-cs105.md)  | Draf lengkap Bab 1 s.d. Bab 7 siap salin ke template Project Brief                                                        |
| [Matriks Checklist Teknis (Bab 4)](project-brief/checklist-tech-stack-matrix.md)            | Pemetaan seluruh Main Quest & Side Quest (Full-Stack, Gen AI, DS) beserta tautan bukti                                    |
| [Ringkasan Pengujian & Evaluasi (Bab 5)](project-brief/ringkasan-pengujian-dan-evaluasi.md) | Rekap CI Dev, Playwright 23/23, E2E 100 Box, AI V2 Staging CT 104, Evaluasi AI & DS                                       |
| [Inventaris Data & Keterbatasan (Bab 6)](project-brief/inventaris-data-dan-keterbatasan.md) | Sumber dataset, label sintetis, audit 0 PII, dan keterbatasan                                                             |
| [PRD Utama (v3.0)](PRD.md)                                                                  | Konteks lengkap proyek, cakupan MVP/Side Quest, arsitektur, M1–M4, & uji                                                  |
| [PRD Fase 0 v2.2 (Historis)](PRD_FASE_0.md)                                                 | Scope dan acceptance criteria fondasi awal Fase 0                                                                         |
| [Spesifikasi Teknis & 27 Issue](spec/README.md)                                             | Indeks spesifikasi teknis dan rincian 27 issue untuk 4 area tim                                                           |
| [Struktur repository](repository-structure.md)                                              | Pemilik source, entry point, dan artefak generated                                                                        |
| [Development](development.md)                                                               | Install npm + uv, menjalankan aplikasi, dan troubleshooting                                                               |
| [Panduan Pengujian Manual AI Service](manual-testing-ai-service.md)                         | Alur & langkah uji lokal AI Service (`/docs`, PowerShell, cURL, & Pytest)                                                 |
| [Panduan Penggunaan PDF (15 Halaman, Bergambar)](panduan-penggunaan-smart-catering.pdf)     | Dokumen panduan pengguna resmi siap cetak/unduh lengkap dengan tangkapan layar live desktop & mobile                      |
| [Panduan Pengguna (Markdown)](user-manual.md)                                               | Cara memakai aplikasi untuk staf dapur dan Pengelola (`FS-09`)                                                            |
| [Pengukuran Waktu Proses & Uji E2E](pengukuran-waktu-proses.md)                             | Uji E2E 100 nasi box, kecocokan hitung bahan, baseline vs waktu sistem (`FS-09`)                                          |
| [Uji Pengingat Otomatis](uji-pengingat-otomatis.md)                                         | Anti-duplikasi cron, retry kanal gagal, whitelist WhatsApp & RBAC pengingat (`FS-09`/`OPS-09`)                            |
| [Environment](environment.md)                                                               | Dua sumber env (`.env` root + `apps/web/.env`), allowlist, dan gerbang docs                                               |
| [Tata Kelola CI, Secrets & Kelayakan M1 (`OPS-01`)](feasibility-m1.md)                      | Status CI/ruleset, `security:check`, uji kelayakan layanan M1, & keputusan                                                |
| [Integrasi WhatsApp Dual-Channel (WAHA)](integrations-whatsapp-waha.md)                     | Arsitektur WAHA AI V2 untuk pelanggan publik (`EXTERNAL`), staf terdaftar (`INTERNAL`), dan pengingat otomatis            |
| [Arsitektur](architecture.md)                                                               | Boundary aplikasi, dependency, dan kontrak wire REST                                                                      |
| [Diagram arsitektur](architecture.md#diagram-arsitektur)                                    | Infografik kondisi Fase 0; tersedia dalam PNG dan SVG                                                                     |
| [AI V2](ai-v2/README.md)                                                                    | Rancangan AI V2; ringkasan kodenya ada di [Arsitektur](architecture.md#ai-v2-branch-ai-v2)                                |
| [Uji staging AI V2](ai-v2/e2e/evidence-template.md)                                         | Skenario E01-E24, [checklist server](ai-v2/e2e/staging-ct104-checklist.md), dan [rollback](ai-v2/e2e/rollback-runbook.md) |
| [Deployment Vercel](deployment-vercel.md)                                                   | Deployment frontend saja                                                                                                  |
| [Deployment VPS](deployment-vps.md)                                                         | API, AI service, worker, PostgreSQL, Chroma, dan WAHA opsional                                                            |
| [ADR](decisions/README.md)                                                                  | Keputusan arsitektur dan alternatif yang ditolak                                                                          |
| [Rencana implementasi](superpowers/plans/2026-11-04-fase-0-setup-monorepo.md)               | Urutan implementasi dan verifikasi clean checkout                                                                         |
| [Changelog](../CHANGELOG.md)                                                                | Riwayat perubahan fondasi                                                                                                 |

## Kepemilikan dan struktur

- `apps/web/app/`: Next.js frontend, tanpa lapisan `src` tambahan (Tailwind CSS, shadcn/ui, Axios BFF).
- `apps/api/src/`: Express backend, health (`/health`, `/api/v1/health`), kontrak REST, Scalar/OpenAPI, validasi Joi, serta modul bisnis (`auth`, `menus`, `orders`, `finance`, `analytics`, `chat`, `reminders`) dan integrasi (`waha`, `email`).
- `apps/ai-service/app/`: FastAPI dengan layout Python flat; pemilik boundary RAG (`rag`), Chroma (`chroma`), analitik bisnis (`insight`), dan Machine Learning (`ml/{relevance,forecasting,sentiment}`). Ekstra RAG/ML dikunci tetapi tidak di-install secara default.
- `apps/worker/src/`: proses Node independen; tidak mengimpor internal API, mengakses database, atau menjalankan job bisnis pada Fase 0.
- `packages/db/src/` dan `packages/types/src/`: Prisma server-only dan tipe TypeScript bersama.
- Ruang kerja tim tambahan: `data/` untuk dataset dan kamus bahan katering, `notebooks/` untuk eksplorasi data, `infra/modal/` untuk konfigurasi GPU serverless Modal (vLLM), serta `docs/spec/` untuk indeks dan paket 27 spesifikasi teknis issue.

README pada boundary modul menjelaskan tanggung jawabnya, bukan implementasi fitur. Tidak ada `.gitkeep`; Git melacak file, bukan direktori kosong. `.gitignore` hanya mengecualikan artefak lokal/generated dan tidak mempertahankan folder kosong.

Audit awal hanya menemukan rencana implementasi, bukan source pnpm yang perlu dimigrasikan. [PRD v2.2](PRD_FASE_0.md) menormalisasi keputusan terbaru pengguna; bukan salinan verbatim PRD eksternal yang tidak tersedia sebagai source repository.

> **Catatan historis:** Bagian "Status dan batas bukti" di bawah ini adalah catatan verifikasi fondasi **Fase 0**. Untuk status implementasi penuh M4 pada branch `ai-v2` (aplikasi live `cateringsikembar.web.id`, Playwright `23/23`, CI Dev `538` Vitest / `759` Pytest, AI V2.3 Staging CT 104, Jetson SLM, dan WAHA live), rujuk [README root](../README.md) dan [Ringkasan Pengujian & Evaluasi](project-brief/ringkasan-pengujian-dan-evaluasi.md).

## Status dan batas bukti (Historis Fase 0)

Validasi lokal dijalankan pada Windows x64, Node `24.15.0`, npm `12.1.0`, uv `0.13.7`, dan Python `3.12.13` terkelola uv. Image Python VPS dipin terpisah ke `3.12.16-slim-bookworm` beserta digest-nya.

| Pemeriksaan              | Hasil yang diamati                                                                                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Install Node dan Python  | `npm install`, `npm ci`, dan sinkronisasi uv frozen berhasil; ekstra RAG/ML tidak diaktifkan                                                                                                           |
| Format dan lint          | Prettier, ESLint, Ruff format/check lulus                                                                                                                                                              |
| Typecheck                | TypeScript strict dan Mypy lulus                                                                                                                                                                       |
| Prisma                   | Client generation dan schema validation berhasil tanpa database online                                                                                                                                 |
| Test Node                | Vitest memeriksa helper kontrak REST di `apps/api/src`, environment worker, dan loader environment layanan (`scripts/service-environment.mjs`)                                                         |
| Test Python              | 80/80 lulus; total coverage statement + branch 92.38%                                                                                                                                                  |
| Build                    | Enam task build dipaksa tanpa cache berhasil, termasuk build web, kompilasi TypeScript Express API (`dist/src/index.js`), worker, packages, dan distribusi Python                                      |
| Smoke produksi lokal     | Web, API Express, AI service, dan worker berjalan; health (`/api/v1/health`), UUID, HEAD, error 404/405, docs default tertutup, serta Basic Auth HTML/skema diuji                                      |
| Startup dua sumber env   | `dev:all`, empat `dev:*` individual, `dev:backend`, `start:all`, `start:backend`, serta empat `start:*` individual menjawab HTTP 200; port/flag root terbaca dan frontend tidak menerima nilai backend |
| Scalar melalui browser   | Kedua UI mengirim `/health` nyata dengan respons 200; request ke CDN tidak membawa Authorization; tidak ada error browser                                                                              |
| Web desktop/mobile       | Tampilan 1440px dan 390px diperiksa; mobile tanpa overflow horizontal, skip link keyboard memindahkan fokus ke main                                                                                    |
| Validitas OpenAPI        | Kedua dokumen lolos validator independen OpenAPI 3.1                                                                                                                                                   |
| Compose development/VPS  | Model konfigurasi valid dengan validator standalone Compose 5.7.0, termasuk profil WAHA                                                                                                                |
| Dependency produksi Node | `npm audit --omit=dev` melaporkan 0 vulnerability                                                                                                                                                      |
| Link dokumentasi         | Seluruh referensi relatif termasuk gambar, navigasi HTML, dan anchor pada berkas Markdown valid                                                                                                        |

Coverage Node berlaku pada scope `vitest.config.ts` (helper kontrak API di `apps/api/src`, validasi environment worker, serta `scripts/service-environment.mjs`), bukan klaim coverage seluruh UI/repository. Coverage Python berlaku pada `apps/ai-service/app`. Kedua suite menerapkan batas minimum 80% sesuai konfigurasinya.

### Batas lingkungan dan deployment

- Docker Engine dan instalasi Docker CLI standar tidak tersedia di host ini. Validasi model Compose **bukan** bukti image berhasil dibangun, container berjalan, query PostgreSQL berhasil, Chroma/WAHA sehat, atau volume persisten. Build image tersedia sebagai langkah CI untuk runner ber-Docker.
- Repository resmi [Catering-Si-Kembar/smart-catering](https://github.com/Catering-Si-Kembar/smart-catering) berstatus **private**. Jalur publikasi memakai `main` dan `dev`; hanya push `dev` dan pull request bertarget `dev` yang memicu workflow. Keberadaan Git/remote atau keberhasilan push tidak membuktikan CI, branch protection, maupun deployment Vercel/VPS telah lulus.
- TLS, DNS, backup, koneksi database, Chroma, dan pengiriman WhatsApp nyata belum diuji. Endpoint health hanya **liveness proses**, bukan readiness dependency.
- Dokumentasi produksi default nonaktif. Jika diaktifkan, HTML **dan** skema memerlukan HTTP Basic; pengaktifan wajib berada di belakang TLS. Kredensial tidak dimasukkan ke HTML atau URL. Scalar memerlukan akses browser ke bundle jsDelivr yang dipin; skema mentah tidak memerlukan CDN.
- Kontrak RFC 9457 berlaku pada request yang mencapai handler aplikasi. Metode transport seperti `TRACE` dapat ditolak framework sebelum handler; batasi metode di reverse proxy sesuai [batas HTTP sebelum handler aplikasi](deployment-vps.md#batas-http-sebelum-handler-aplikasi).
- ESLint tetap dipin pada major 9 karena batas peer dependency konfigurasi Next yang digunakan. Peringatan EOL dependency tidak disembunyikan dengan pemaksaan peer dependency.

Belum ada autentikasi pengguna bisnis, CRUD, chatbot, pipeline RAG, embedding, training/inference ML, reminder, atau pengiriman WhatsApp. Redis + BullMQ hanya didokumentasikan sebagai opsi masa depan; tidak di-install. Telegram tidak digunakan.
