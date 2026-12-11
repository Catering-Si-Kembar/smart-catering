# Deployment Vercel — Frontend Monorepo & Koneksi BFF (`OPS-03`)

**Diperbarui:** 2026-11-29 · **Status:** konfigurasi kode, security headers, guard CI, dan rute BFF terverifikasi; URL publik menunggu deploy pada akun Vercel tim

## Batas deployment

Hanya **`apps/web`** menjadi project Vercel. `apps/api`, `apps/ai-service`, `apps/worker`, PostgreSQL, Chroma, dan WAHA **tidak dideploy ke Vercel**. Tidak ada project Vercel kedua untuk API maupun Python serverless function untuk AI service, tidak ada Vercel Cron, database managed yang diasumsikan, ataupun worker di function serverless. Seluruh layanan backend dan infra mengikuti [deployment VPS (`OPS-02`)](deployment-vps.md).

## Berkas konfigurasi yang dikunci di repositori

1. **[`apps/web/vercel.json`](../apps/web/vercel.json):** mengunci `framework: "nextjs"`, `installCommand: "cd ../.. && npx --yes npm@12.1.0 ci"`, dan `buildCommand: "cd ../.. && npm run build -- --filter=@smart-catering/web..."`.
2. **[`apps/web/next.config.ts`](../apps/web/next.config.ts):** menonaktifkan `X-Powered-By` dan mengaktifkan header keamanan dasar pada seluruh rute (`Content-Security-Policy` dengan `connect-src 'self'` dan `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, serta `Permissions-Policy`).
3. **[`apps/web/lib/api/server.ts`](../apps/web/lib/api/server.ts):** memvalidasi `API_BASE_URL` dan `BACKEND_API_KEY` khusus server. Saat berjalan di Vercel (`VERCEL=1` atau `VERCEL_ENV=production|preview`), `API_BASE_URL` **wajib** disetel secara eksplisit memakai `https://` publik (menolak loopback, alamat IP mentah, kredensial tertanam, atau hostname internal container) dan `BACKEND_API_KEY` **wajib** disetel (tanpa karakter kontrol/spasi). Seluruh panggilan server-side BFF (`proxy.ts`, `server.ts`, `bff-health.ts`, `verify.ts`) otomatis menyisipkan header `X-API-Key: <BACKEND_API_KEY>`, sementara `proxy.ts` selalu menghapus (`strip`) header `x-api-key` kiriman browser sebelum injeksi server-side.
4. **[`apps/web/app/api/health/route.ts`](../apps/web/app/api/health/route.ts) & [`apps/web/lib/api/bff-health.ts`](../apps/web/lib/api/bff-health.ts):** rute BFF `GET`/`HEAD` `/api/health` (serta alias `/api/v1/health`) yang meneruskan pemeriksaan kesehatan ke `${API_BASE_URL}/api/v1/health` melalui Axios server-side dengan korelasi `X-Request-Id`. Bila backend Express atau koneksi database sedang mati/timeout, rute mengembalikan **HTTP `503 Service Unavailable` (`application/problem+json` RFC 9457)** dengan pesan bahasa Indonesia yang aman tanpa crash dan tanpa membocorkan `API_BASE_URL` ataupun kredensial internal.
5. **[`apps/api/src/lib/cors.ts`](../apps/api/src/lib/cors.ts):** mengontrol header CORS di backend Express melalui variabel `CORS_ALLOWED_ORIGINS` (daftar origin eksplisit dipisahkan koma, tanpa wildcard `*`, wajib `https://` pada `NODE_ENV=production`, dan default `origin: false` bila dikosongkan).
6. **[`scripts/check-vercel-deploy.mjs`](../scripts/check-vercel-deploy.mjs) (`npm run infra:vercel:check`):** preflight otomatis di lokal dan GitHub Actions CI yang memastikan `vercel.json`, security headers `next.config.ts`, ketiadaan variabel rahasia `NEXT_PUBLIC_*`, ketiadaan panggilan langsung ke port internal (`:5432`, `:8000`, `:8001`), serta ketiadaan impor `@smart-catering/db`/`pg` di `apps/web`.

## Pengaturan project monorepo di Dashboard Vercel

| Pengaturan                        | Nilai / Prosedur                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------ |
| Project                           | Satu project frontend dengan nama yang disetujui tim (`[Perlu Konfirmasi Tim]`)            |
| Framework Preset                  | Next.js (otomatis dibaca dari `apps/web/vercel.json`)                                      |
| Root Directory                    | `apps/web`                                                                                 |
| Akses file di luar Root Directory | Aktifkan _Include source files outside of the Root Directory in the Build Step_            |
| Node.js Version                   | Jalur `24.x` pada Vercel (selaras `.nvmrc` `24.15.0`)                                      |
| Package manager                   | `npm@12.1.0` sesuai `packageManager` root                                                  |
| Install Command                   | `cd ../.. && npx --yes npm@12.1.0 ci` (terkunci di `apps/web/vercel.json`)                 |
| Build Command                     | `cd ../.. && npm run build -- --filter=@smart-catering/web...` (terkunci di `vercel.json`) |
| Output Directory                  | Default Next.js (`.next`); jangan override ke `out` atau folder API                        |
| Production / Preview Branch       | Sesuai keputusan tim (`dev` untuk staging/demo vs `main` untuk rilis final)                |

Filter `--filter=@smart-catering/web...` hanya membangun `@smart-catering/web` beserta dependency shared TypeScript (`@smart-catering/types`); ia **tidak** membangun `apps/api`, `apps/worker`, ataupun `apps/ai-service`, sehingga build Vercel tidak membutuhkan Python atau `uv`.

## Environment Preview dan Production

### 1. Variabel pada Project Vercel (`apps/web`)

| Variabel               | Lingkup       | Nilai                                                                                                                                       |
| ---------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_APP_NAME` | Browser & SSR | `Smart Catering` (satu-satunya variabel `NEXT_PUBLIC_*` yang diizinkan)                                                                     |
| `API_BASE_URL`         | Server-only   | URL publik HTTPS reverse proxy API VPS (misal `https://<API_DOMAIN>`), tanpa slash di akhir                                                 |
| `BACKEND_API_KEY`      | Server-only   | Kunci rahasia acak (`X-API-Key`) yang **wajib sama persis** dengan `BACKEND_API_KEY` di root `.env` VPS; jangan beri prefix `NEXT_PUBLIC_*` |

Jangan pernah membuat `NEXT_PUBLIC_API_BASE_URL` atau `NEXT_PUBLIC_BACKEND_API_KEY`, dan jangan menaruh `DATABASE_URL`, `INTERNAL_SERVICE_SECRET`, `LLM_API_KEY`, `MODAL_API_KEY`, `WAHA_API_KEY`, `SMTP_PASS`, maupun `DOCS_PASSWORD` di project Vercel.

### 2. Variabel Keamanan & CORS pada Backend Express di VPS (`.env` root VPS)

| Variabel               | Lingkup          | Nilai                                                                                                                                                                                                                                  |
| ---------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKEND_API_KEY`      | `apps/api` (VPS) | Kunci rahasia acak (disarankan 64 hex dari `crypto.randomBytes(32)`) untuk validasi _constant-time_ header `X-API-Key` dari BFF Vercel; wajib dipasang sinkron sebelum deploy agar rute `/api/v1/*` tidak gagal tertutup (`500`/`401`) |
| `CORS_ALLOWED_ORIGINS` | `apps/api` (VPS) | Origin HTTPS Vercel eksplisit dipisahkan koma (contoh: `https://<proyek>.vercel.app`), tanpa `*` (kosongkan untuk `origin: false` bila seluruh trafik browser lewat BFF `/api/v1/*`)                                                   |

> **Pemisahan lapisan autentikasi (`FS-13`):** `X-API-Key` (`BACKEND_API_KEY`) memvalidasi asal trafik server-to-server (BFF Vercel → Express VPS), terpisah dari `Authorization: Bearer <JWT>` (cookie `HttpOnly`) untuk autentikasi user & RBAC. Rute liveness `GET /health`, webhook WAHA `POST /api/v1/integrations/whatsapp/webhook` (`X-WAHA-Token`), serta rute internal `X-Internal-Token` (`/api/v1/internal/*`, `POST /api/v1/reminders/process-due`) tetap dikecualikan sesuai protokolnya masing-masing.

Seluruh permintaan dari browser dianjurkan tetap melewati rute BFF same-origin (`/api/*` di Next.js → `API_BASE_URL` di Express). Pengaturan `CORS_ALLOWED_ORIGINS` disiapkan agar origin produksi/preview Vercel yang disetujui tim tetap tervalidasi secara eksplisit tanpa wildcard `*`.

## Prosedur Verifikasi Akses Publik & Ketahanan (`OPS-03`)

Jalankan langkah berikut segera setelah project Vercel dihubungkan ke VPS HTTPS (`OPS-02`):

1. **Preflight lokal & CI sebelum deploy:**
   ```sh
   npm run security:check
   npm run infra:vercel:check
   npm run build -- --filter=@smart-catering/web...
   npm run smoke
   ```
2. **Verifikasi responsif Desktop (`1440x900`) & Mobile (`390x844`):**
   - Buka URL publik HTTPS Vercel pada peramban desktop (`1440x900`) dan perangkat ponsel nyata / emulasi (`390x844`).
   - Pastikan seluruh navigasi App Shell (`Jadwal Hari Ini`, `Pesanan`, `Menu & Bahan`, `Tagihan`, `Chat AI`, `Analitik`, `Notifikasi`) dapat diakses ≤ 2 ketukan tanpa _horizontal overflow_ dan tanpa error di konsol browser.
   - Periksa header respons HTTP `GET /` memuat `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, dan `X-Frame-Options: DENY`.
3. **Verifikasi koneksi BFF Vercel → Express VPS (`/api/health`):**
   ```sh
   curl -i https://<domain-vercel>.vercel.app/api/health
   ```
   Pastikan mengembalikan `HTTP/2 200`, header `X-Request-Id`, dan body `{"data":{"status":"ok","service":"web","upstream":{"api":"ok"}},"meta":{"requestId":"..."}}`.
4. **Uji Ketahanan 1 — Mulai ulang layanan backend/DB:**
   - Pada VPS, jalankan `docker compose --env-file .env -f infra/docker/compose.vps.yaml restart postgres api`.
   - Setelah container kembali `healthy`, muat ulang aplikasi di browser dan pastikan `/api/health` kembali `200` serta data transaksi tetap tersimpan utuh pada named volume.
5. **Uji Ketahanan 2 — Simulasi koneksi database/backend dimatikan tanpa crash:**
   - Hentikan sementara layanan database/API pada lingkungan uji (`docker compose --env-file .env -f infra/docker/compose.vps.yaml stop postgres api`).
   - Akses aplikasi web dan `/api/health`: pastikan aplikasi **tidak crash** (tidak menampilkan stack trace atau alamat internal) dan BFF mengembalikan `503 Service Unavailable` (`application/problem+json`) dengan pesan jelas: _"Layanan operasional sedang tidak dapat dijangkau. Silakan coba beberapa saat lagi."_
   - Nyalakan kembali layanan (`docker compose ... start postgres api`) dan pastikan koneksi pulih otomatis.

## Status Bukti Deployment & Item Konfirmasi Tim

| Komponen / Pemeriksaan                           | Status Saat Ini                                                          |
| ------------------------------------------------ | ------------------------------------------------------------------------ |
| Scoped monorepo build (`@smart-catering/web...`) | Terverifikasi lokal & CI (`npm run build`, `npm run infra:vercel:check`) |
| Rute BFF `/api/health` (`200` & fallback `503`)  | Terverifikasi unit test Vitest & integrasi produksi `npm run smoke`      |
| Allowlist `CORS_ALLOWED_ORIGINS` Express         | Terverifikasi unit test Vitest (`apps/api/src/lib/cors.test.ts`)         |
| URL publik HTTPS Vercel (`*.vercel.app`)         | `[Menunggu Deploy Akun Vercel Tim]`                                      |
| Uji live VPS + simulasi DB mati lintas jaringan  | `[Menunggu Deploy Akun Vercel Tim & Provisioning VPS Tim]`               |

**Keputusan yang membutuhkan konfirmasi tim (`[Perlu Konfirmasi Tim]`):**

- Penentuan akun Vercel tim, nama project Vercel, dan branch pemicu deployment otomatis (`dev` untuk staging/demo vs `main` untuk rilis final).
- Daftar domain preview Vercel eksplisit yang diizinkan pada `CORS_ALLOWED_ORIGINS` di backend Express VPS.

## Referensi resmi

- [Vercel — Monorepos](https://vercel.com/docs/monorepos)
- [Vercel — Configuring a Build (`vercel.json`)](https://vercel.com/docs/projects/project-configuration)
- [ADR 0001 — Hybrid Deployment Vercel + VPS](decisions/0001-hybrid-deployment.md)
