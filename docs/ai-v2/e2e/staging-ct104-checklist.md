# Checklist staging CT 104, Vercel Preview, dan promosi

**Issue:** [#109](https://github.com/Catering-Si-Kembar/smart-catering/issues/109) (M8) · **Disusun:** 15 Desember 2026 · **Diperbarui:** 17 Desember 2026 · **Status:** stack dasar + Batch 1-3 hardening live dan `status=ready` di CT 104 (`a670183`); menunggu bukti live E01-E24 & rollback.

CT 104 terpisah penuh dari CT 103 (`dev`). Panduan dasar stack ada di [deployment-vps.md](../../deployment-vps.md) dan [deployment-vercel.md](../../deployment-vercel.md); dokumen ini hanya mencatat yang berbeda untuk AI V2.

Yang sudah terbukti per 17 Desember 2026, dari log GitHub Actions:

- Workflow `deploy-staging-aiv2.yml` (PR #133) berjalan di runner `ct104-aiv2` dan men-deploy `ai-v2` setelah CI push lulus.
- Deploy terakhir berhasil: `a670183` (merge PR #147, Batch 3 P1 hardening), migrasi DB terbaru (`20261217000000_add_p1_production_indexes`) terpasang, 6/6 container sehat, `/health` & `/api/v1/health` (`X-API-Key`) membalas 200, `/api/v1/readiness` melaporkan `status=ready`, dan sesi WAHA `"default"` berstatus `WORKING` (run 49981744016).

Butir lain di bawah belum diperiksa langsung di server, jadi kotaknya dibiarkan kosong.

Nilai rahasia tidak ditulis di sini, di issue, maupun di log. Yang dicatat hanya nama variabel.

## 1. Akses yang dibutuhkan

| Akses                               | Untuk                                                                                                | Pemegang           |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------ |
| Proxmox: membuat container          | CT 104                                                                                               | Perlu ditetapkan   |
| Akun Cloudflare: tunnel dan DNS     | Subdomain staging V2                                                                                 | Perlu ditetapkan   |
| Vercel: environment variables       | Preview `ai-v2`                                                                                      | Perlu ditetapkan   |
| SSH ke CT 104                       | Deploy, smoke test, rollback                                                                         | Perlu ditetapkan   |
| LAN ke Jetson                       | E10, E19, dan langkah insight di smoke test                                                          | Perlu ditetapkan   |
| Nomor WhatsApp uji dan perangkatnya | Skenario WA; koordinasi dengan [#76](https://github.com/Catering-Si-Kembar/smart-catering/issues/76) | Perlu ditetapkan   |
| Kunci API LLM                       | RAG dan agen; sebaiknya kuota terpisah dari CT 103                                                   | Perlu ditetapkan   |
| Approve PR                          | Merge ke `ai-v2` dan promosi ke `dev`                                                                | Reviewer AI dan FS |

## 2. Prasyarat kode

- [x] M1 sampai M7 sudah merge ke `ai-v2`: #124, #125, #126, #128, #132, #135, dan #140.
- [x] `infra/docker/compose.vps.yaml` meneruskan `AI_V2_ENABLED` ke `ai-service` dan `api`, serta `AI_V2_COMPLAINT_WRITES_ENABLED` (default `false`) dan `WAHA_EXTERNAL_CHAT_ENABLED` ke `api`.
- [x] PR #141 (perbaikan estimasi, total tagihan, dan rute), PR #142 (M8 prep), dan PR #143 (WAHA `@lid`) sudah merge ke `ai-v2`.
- [x] `origin/dev` sudah disinkronkan ke `ai-v2` via PR #144 (`ea148ab`), termasuk DS-05 forecasting dan WAHA `@lid`.
- [x] Batch 2 P0 hardening (PR #146) dan Batch 3 P1 hardening (PR #147, `a670183`) sudah merge ke `ai-v2` dengan CI hijau dan deploy CT 104 `status=ready`.

## 3. Container CT 104

- [ ] RAM minimal 4 GB, disk 40-50 GB, 2-4 vCPU (angka dari issue).
- [ ] Pertimbangkan 6 GB bila WAHA dinyalakan. Jumlah batas memori Compose dengan WAHA adalah 3.840 MB, belum termasuk sistem operasi dan proses build.
- [ ] `nesting=1` aktif untuk Docker Engine.
- [ ] IP dan subnet bridge Docker tidak bentrok dengan LAN, CT 103, dan Jetson.
- [x] `git`, `docker`, dan `curl` terpasang (skrip deploy memeriksanya).
- [ ] `cloudflared` terpasang.
- [x] Repo di-clone ke `/opt/smart-catering/smart-catering` pada branch `ai-v2`.
- [ ] Runner CT 104 hanya memakai label `ct104-aiv2`, dan **tidak** memakai `ct103-staging` yang dipakai deploy otomatis `dev`.

## 4. Data dan volume

- [ ] Volume dibuat baru di CT 104: `smart_catering_vps_postgres_data`, `smart_catering_vps_chroma_data`, `smart_catering_vps_waha_sessions`, dan `smart_catering_vps_waha_files`.
- [ ] Tidak ada dump database, volume, atau sesi WAHA yang disalin dari CT 103.
- [ ] Database diisi dengan seed sintetis, lalu ditambah data uji dari bagian 2 [evidence-template.md](evidence-template.md).
- [ ] Jadwal backup PostgreSQL dan ChromaDB terpasang sebelum uji rollback.

## 5. Nama environment variable di CT 104

Salin `.env.example`, lalu isi. `.env` memakai izin `600`. Semua rahasia dibuat baru, tidak sama dengan CT 103.

| Kelompok          | Nama variabel                                                                                                                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database          | `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `VPS_DATABASE_URL`                                                                                     |
| Autentikasi       | `AUTH_TOKEN_SECRET`, `BACKEND_API_KEY`, `INTERNAL_SERVICE_SECRET`                                                                                           |
| Domain            | `API_DOMAIN`, `TLS_EMAIL`, `CORS_ALLOWED_ORIGINS`                                                                                                           |
| LLM dan embedding | `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`, `EMBEDDING_MODEL`, `EMBEDDING_BASE_URL`, `EMBEDDING_API_KEY`                                                    |
| RAG               | `CHROMA_COLLECTION_NAME`, `CHROMA_MAX_DISTANCE`, `RAG_TIMEOUT_SECONDS`                                                                                      |
| SLM Jetson        | `MODAL_SLM_BASE_URL`, `MODAL_API_KEY`, `MODAL_SLM_MODEL`, `MODAL_SLM_FALLBACK_MODEL`, `MODAL_TIMEOUT_SECONDS`, `MODAL_MAX_TOKENS`, `MODAL_DISABLE_THINKING` |
| WAHA              | `WAHA_BASE_URL`, `WAHA_API_KEY`, `WAHA_WEBHOOK_SECRET`, `WAHA_SESSION_NAME`, `WAHA_WHITELIST_NUMBERS`                                                       |
| Flag V2           | `AI_V2_ENABLED`, `AI_V2_COMPLAINT_WRITES_ENABLED`, `WAHA_EXTERNAL_CHAT_ENABLED`                                                                             |
| Prompt V2         | `AI_V2_PROMPT_VERSION` (default `1.0.0`), `AI_V2_GENERATION_PROFILE` (default `legacy_v1`)                                                                  |

- [ ] `SMTP_HOST`, `SMTP_USER`, dan `SMTP_PASS` dikosongkan, atau diarahkan ke kotak surat uji.
- [ ] Tidak ada nomor atau alamat email asli di akun uji.
- [ ] Deploy pertama memakai `AI_V2_ENABLED=false`, `AI_V2_COMPLAINT_WRITES_ENABLED=false`, dan `WAHA_EXTERNAL_CHAT_ENABLED=false`. Tulis eksplisit, karena default flag kedua adalah `true`.
- [ ] Versi prompt untuk uji E2E disepakati dan dicatat. Prompt `2.0.0` belum dinilai pada split `heldout`, jadi defaultnya tetap `1.0.0`.
- [ ] Semua staf yang memakai WhatsApp punya `User.whatsappNumber`. `WAHA_WHITELIST_NUMBERS` tidak dibaca bila database aktif. WhatsApp eskalasi keluhan juga hanya dikirim ke ADMIN aktif yang punya nomor ini.

## 6. Cloudflare Tunnel

- [ ] Tunnel baru untuk CT 104, terpisah dari CT 103.
- [ ] Subdomain API (`api-v2-staging...`) mengarah ke `http://127.0.0.1:3001`.
- [ ] **Keputusan tim** untuk subdomain `ai-v2-staging...` yang diminta issue. Subdomain ini membuka ai-service ke internet, padahal web dan WAHA hanya butuh Express. Usulan: jangan dibuat, atau lindungi dengan Cloudflare Access.

## 7. Vercel Preview

- [ ] `API_BASE_URL` scope **Preview**, dibatasi ke branch `ai-v2`, berisi URL HTTPS API CT 104.
- [ ] `BACKEND_API_KEY` scope **Preview**, dibatasi ke branch `ai-v2`, sama dengan nilai di CT 104. Menurut issue, variabel ini baru aktif di Production.
- [ ] Kunci CT 104 tidak dipakai di Production.
- [ ] `NEXT_PUBLIC_APP_NAME` tersedia di Preview. Tidak ada rahasia berawalan `NEXT_PUBLIC_`.
- [ ] Domain Preview masuk ke `CORS_ALLOWED_ORIGINS` di CT 104.
- [ ] Preview di-deploy ulang setelah variabel berubah.

Tanpa pembatasan branch, Preview dari PR lain juga akan mengarah ke CT 104.

## 8. Deploy dan verifikasi awal

Push ke `ai-v2` yang lulus CI otomatis men-deploy ke CT 104, jadi **setiap merge langsung mengubah staging**. Jangan merge di tengah pengujian E2E. Perintah berikut untuk deploy manual dan verifikasi.

```sh
DEPLOY_BRANCH=ai-v2 bash infra/docker/deploy-staging.sh
bash infra/docker/verify-vps.sh
SMOKE_AI_V2=1 bash infra/docker/smoke-ai-staging.sh
set -a && source .env && set +a && node scripts/e2e-ai-v2.mjs --suite=all --write-report /tmp/e2e-ai-v2-report.md
```

Pada deploy manual, `DEPLOY_BRANCH` wajib diisi karena default skrip adalah `dev`.

- [ ] Smoke test pertama menampilkan `SKIP` untuk `/agents/chat`, karena V2 masih nonaktif.
- [ ] Bila koleksi ChromaDB pernah dibuat oleh build tanpa metadata `visibility`, jalankan ingest dengan `{"reset": true}`.
- [ ] `https://<preview>/api/health` membalas 200 dan login akun uji berhasil.
- [ ] `AI_V2_ENABLED` dinyalakan; smoke test menampilkan `all checks ran`.
- [ ] `AI_V2_COMPLAINT_WRITES_ENABLED` dinyalakan; E05 (a) membuat tepat satu tiket.
- [ ] Cron worker reminder aktif (contoh di `infra/docker/crontab.example`, tiap 15 menit). Tanpa ini WhatsApp eskalasi keluhan tetap `PENDING`.
- [ ] CT 103 tetap sehat dan commit-nya tidak berubah.

## 9. WhatsApp uji

- [ ] Nomor uji khusus CT 104. Satu nomor tidak dipakai bersamaan oleh CT 103 dan CT 104.
- [ ] Webhook WAHA CT 104 hanya mengarah ke API CT 104.
- [ ] Hanya nomor uji milik tim yang tertaut ke akun atau pelanggan sintetis.

## 10. Promosi `ai-v2` ke `dev`

- [ ] Semua E01-E24 berstatus `pass`, atau `not_run` dengan alasan yang disetujui tim.
- [ ] Nol akses tanpa izin, nol tiket ganda, nol klaim sukses palsu.
- [ ] Minimal 10 hasil OOD aktual ada di README.
- [ ] [Runbook rollback](rollback-runbook.md) sudah dijalankan di CT 104, dengan `hilang=0`.
- [ ] [Pemetaan Asah 2026](asah-2026-mapping.md) diperbarui dengan bukti staging.
- [x] `README.md`, `apps/ai-service/README.md`, `docs/architecture.md`, dan `docs/manual-testing-ai-service.md` memuat AI V2. Status buktinya diperbarui lagi setelah uji staging.
- [x] `origin/dev` sudah disinkronkan ke `ai-v2` (PR #144). Sebelum promosi akhir `ai-v2` ke `dev`, lakukan cek ulang apakah ada commit baru di `origin/dev`.
- [ ] Smoke test dan skenario kritis (E04, E05, E07, E11, E12, E13, E16, E24) dijalankan via `scripts/e2e-ai-v2.mjs` + uji kanal web/WA pada commit terakhir.
- [x] Cek CI `unit-tests`, `quality`, dan `Vercel` hijau pada commit terakhir (`a670183`).
- [ ] Database CT 103 sudah di-backup. Migrasi sudah dicoba pada salinan hasil restore.
- [ ] Nilai flag awal di CT 103 disepakati. Usulan: `AI_V2_ENABLED=false` dan `AI_V2_COMPLAINT_WRITES_ENABLED=false` (keduanya kini fail-closed default `false`).
- [ ] PR promosi memakai template repo dan direview perwakilan FS.

Merge ke `dev` memicu deploy otomatis ke CT 103. Siapkan orang yang memantau dan SHA rollback sebelum merge.
