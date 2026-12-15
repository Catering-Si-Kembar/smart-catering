# Checklist staging CT 104, Vercel Preview, dan promosi

**Issue:** [#109](https://github.com/Catering-Si-Kembar/smart-catering/issues/109) (M8) · **Disusun:** 15 Desember 2026 · **Status:** belum ada yang diprovisikan.

CT 104 terpisah penuh dari CT 103 (`dev`). Panduan dasar stack ada di [deployment-vps.md](../../deployment-vps.md) dan [deployment-vercel.md](../../deployment-vercel.md); dokumen ini hanya mencatat yang berbeda untuk AI V2.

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

- [ ] M1 sampai M7 sudah merge ke `ai-v2`. Saat ini #124, #125, #126, #128, dan #132 masih terbuka dan bertumpuk; M6 dan M7 belum punya PR.
- [ ] Blocker review di #126 dan #132 selesai.
- [ ] `infra/docker/compose.vps.yaml` meneruskan `AI_V2_ENABLED` ke `ai-service`, serta `AI_V2_COMPLAINT_WRITES_ENABLED` dan `WAHA_EXTERNAL_CHAT_ENABLED` ke `api`. Saat ini belum.
- [ ] `origin/dev` terbaru sudah masuk ke `ai-v2`.

## 3. Container CT 104

- [ ] RAM minimal 4 GB, disk 40-50 GB, 2-4 vCPU (angka dari issue).
- [ ] Pertimbangkan 6 GB bila WAHA dinyalakan. Jumlah batas memori Compose dengan WAHA adalah 3.840 MB, belum termasuk sistem operasi dan proses build.
- [ ] `nesting=1` aktif untuk Docker Engine.
- [ ] IP dan subnet bridge Docker tidak bentrok dengan LAN, CT 103, dan Jetson.
- [ ] `git`, `docker`, `curl`, dan `cloudflared` terpasang.
- [ ] Repo di-clone ke `/opt/smart-catering/smart-catering` pada branch `ai-v2`.
- [ ] CT 104 **tidak** didaftarkan sebagai runner berlabel `ct103-staging`. Label itu dipakai deploy otomatis `dev`.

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
| Flag V2           | `AI_V2_ENABLED`, `AI_V2_COMPLAINT_WRITES_ENABLED`, `WAHA_EXTERNAL_CHAT_ENABLED` (belum ada di kode)                                                         |

- [ ] `SMTP_HOST`, `SMTP_USER`, dan `SMTP_PASS` dikosongkan, atau diarahkan ke kotak surat uji.
- [ ] Tidak ada nomor atau alamat email asli di akun uji.
- [ ] Deploy pertama memakai `AI_V2_ENABLED=false` dan `AI_V2_COMPLAINT_WRITES_ENABLED=false`.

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

```sh
DEPLOY_BRANCH=ai-v2 bash infra/docker/deploy-staging.sh
bash infra/docker/verify-vps.sh
SMOKE_AI_V2=1 bash infra/docker/smoke-ai-staging.sh
```

`DEPLOY_BRANCH` wajib diisi karena default skrip adalah `dev`.

- [ ] Smoke test pertama menampilkan `SKIP` untuk `/agents/chat`, karena V2 masih nonaktif.
- [ ] Bila koleksi ChromaDB pernah dibuat oleh build tanpa metadata `visibility`, jalankan ingest dengan `{"reset": true}`.
- [ ] `https://<preview>/api/health` membalas 200 dan login akun uji berhasil.
- [ ] `AI_V2_ENABLED` dinyalakan; smoke test menampilkan `all checks ran`.
- [ ] `AI_V2_COMPLAINT_WRITES_ENABLED` dinyalakan; E05 (a) membuat tepat satu tiket.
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
- [ ] `README.md`, `apps/ai-service/README.md`, `docs/architecture.md`, dan `docs/manual-testing-ai-service.md` diperbarui. OpenAPI memuat endpoint V2.
- [ ] `origin/dev` di-merge ke `ai-v2`. Review #126 mencatat konflik di `contracts.py`, `main.py`, `routers.py`, dan `data/synthetic/README.md`.
- [ ] Smoke test dan skenario kritis (E04, E05, E07, E11, E12, E13, E16, E24) diulang pada commit hasil sinkronisasi.
- [ ] Cek CI `unit-tests`, `quality`, dan `Vercel` hijau pada commit terakhir.
- [ ] Database CT 103 sudah di-backup. Migrasi sudah dicoba pada salinan hasil restore.
- [ ] Nilai flag awal di CT 103 disepakati. Usulan: `AI_V2_ENABLED=false` dan `AI_V2_COMPLAINT_WRITES_ENABLED=false`, ditulis eksplisit karena default flag kedua adalah `true`.
- [ ] PR promosi memakai template repo dan direview perwakilan FS.

Merge ke `dev` memicu deploy otomatis ke CT 103. Siapkan orang yang memantau dan SHA rollback sebelum merge.
