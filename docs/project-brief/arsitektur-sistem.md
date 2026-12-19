# Arsitektur Sistem Smart Catering (Branch `ai-v2`)

**Tim:** A26-CS105 · **Mitra UMKM:** Catering Si Kembar · **Diperbarui:** 19 Desember 2026 · **Status:** Produksi aktif (`https://cateringsikembar.web.id` & `https://api.cateringsikembar.web.id`)

Dokumen ini memetakan arsitektur aktual platform **Smart Catering** pada branch `ai-v2`, mencakup klien, frontend, backend operasional, layanan AI multi-agen, penyimpanan data internal, infrastruktur VPS, CI/CD, pipeline Data Science/ML offline, serta layanan AI lokal dan eksternal.

---

## Diagram Arsitektur Sistem (16:9)

![Arsitektur Sistem Smart Catering - Catering Si Kembar (Tim A26-CS105)](../assets/arsitektur-sistem-smart-catering.png)

- **PNG Resolusi Tinggi (3200 x 1800, 16:9):** [`docs/assets/arsitektur-sistem-smart-catering.png`](../assets/arsitektur-sistem-smart-catering.png)
- **Versi HTML Mandiri (Offline, Interaktif):** [`docs/assets/arsitektur-sistem-smart-catering.html`](../assets/arsitektur-sistem-smart-catering.html)

## Diagram Arsitektur AI Service V2 (16:9)

![Arsitektur AI Service Smart Catering V2](../assets/arsitektur-ai-service-v2.png)

- **PNG Resolusi Tinggi (3200 x 1800, 16:9):** [`docs/assets/arsitektur-ai-service-v2.png`](../assets/arsitektur-ai-service-v2.png)
- **Versi HTML Mandiri (Offline, Interaktif):** [`docs/assets/arsitektur-ai-service-v2.html`](../assets/arsitektur-ai-service-v2.html)
- **Detail Modul & Evaluasi AI:** [`apps/ai-service/README.md`](../../apps/ai-service/README.md) · [`docs/ai-v2/README.md`](../ai-v2/README.md)

---

## Pemetaan Komponen ke Implementasi Kode

| Lapisan                 | Komponen                                               | Runtime / Lokasi                                                | Pemetaan Kode & Tanggung Jawab                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------- | ------------------------------------------------------ | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pengguna & Kanal**    | Web Browser & WhatsApp                                 | Perangkat Desktop & Ponsel (`390x844` s.d. `1440x900`)          | Akses pelanggan (`/`, `/paket`, `/tanya`, WhatsApp publik), Staf Dapur (`STAFF`), dan Pengelola (`ADMIN`).                                                                                                                                                                                                                                                                                               |
| **Frontend (Vercel)**   | Next.js 16 App Router + Axios BFF                      | Vercel (`https://cateringsikembar.web.id`)                      | `apps/web/app/` (Storefront, `/tanya`, Dasbor internal `/dashboard` s.d. `/akun`), Tailwind CSS v4, shadcn/ui, grafik SVG interaktif, serta BFF `/api/*` (`apps/web/lib/`) dengan cookie sesi `httpOnly`, `API_BASE_URL`, dan `X-API-Key` khusus server.                                                                                                                                                 |
| **Edge Ingress (VPS)**  | Cloudflare Tunnel (`cloudflared`) & Caddy 2 (opsional) | VPS Proxmox CT 104 (`https://api.cateringsikembar.web.id`)      | Meneruskan trafik HTTPS publik ke loopback host `127.0.0.1:3001` tanpa mengekspos port internal AI, database, atau WAHA. Konfigurasi Caddy 2 tetap tersedia melalui profile `proxy` di `infra/docker/compose.vps.yaml`.                                                                                                                                                                                  |
| **Backend Operasional** | Express 5 REST API (`/api/v1`)                         | Container `api` (`:3001`) di CT 104                             | `apps/api/src/modules/{auth,menus,orders,finance,analytics,chat,complaints,reminders,agent-tools}` + validasi Joi (`18.3.2`), error RFC 9457, PDFKit (Invoice & Laporan 6 halaman), OpenAPI 3.1/Scalar fail-closed, dan integrasi `waha`/`email`.                                                                                                                                                        |
| **Layanan AI & ML**     | FastAPI AI Service V2.3 + LangGraph Agents             | Container `ai-service` (`:8001`, internal) di CT 104            | `apps/ai-service/app/`: Intent Classifier v2.3.0 (TF-IDF + LR 6 kelas) + Hybrid LLM Disambiguator (`llm_router.py`), `PolicyEngine` RBAC fail-closed, 4 sub-agen LangGraph (`knowledge`, `transaction`, `complaint`, `operations`) dengan 20 `SKILL.md` dan 14 tool terverifikasi RBAC, Sentiment v2.0 (`S7`), Demand Forecasting v2.0 (`EWMA Top-Down`), serta AI Business Insight + numeric guardrail. |
| **Otomasi & Kanal WA**  | Node.js Worker & WAHA                                  | Container `worker` (`:3002`) & `waha` (`:3000`, profile `waha`) | `apps/worker/src/` memicu `POST /api/v1/reminders/process-due` terjadwal (anti-duplikasi atomic CAS + retry). WAHA NOWEB menangani webhook pesan masuk dual-channel (`WAHA_EXTERNAL_CHAT_ENABLED=true`) dan pengiriman balasan serta pengingat staf terdaftar.                                                                                                                                           |
| **Data & Vector Store** | PostgreSQL 17 (Prisma 7) & ChromaDB                    | Jaringan Docker terisolasi `smart_catering_vps_data`            | `packages/db/prisma/schema.prisma` (pesanan, menu, resep, invoice, pembayaran, riwayat chat, folder chat, tiket keluhan, log notifikasi) dan ChromaDB (`catering_knowledge`, `20` chunk dengan pemisahan visibilitas `public` vs `internal`).                                                                                                                                                            |
| **LAN AI (Lokal)**      | NVIDIA Jetson AGX Orin (`llama.cpp`)                   | Jaringan internal LAN (`192.168.128.131`)                       | Serving SLM open-source `qwen3.5-9b` untuk AI Business Insight (kontrak OpenAI-compatible + fallback deterministik) dan embedding lokal `qwen3-embedding-0.6b` (`1024` dimensi) untuk ChromaDB RAG.                                                                                                                                                                                                      |
| **Layanan Eksternal**   | LLM API & SMTP Email (opsional)                        | HTTPS keluar dari `ai-service` / `api`                          | API LLM proprietary kompatibel OpenAI (`DeepSeek`) untuk generasi jawaban & tool-calling agen dengan timeout/retry/fallback; SMTP sebagai kanal cadangan notifikasi pengingat.                                                                                                                                                                                                                           |
| **CI/CD & ML Offline**  | GitHub Actions & Pipeline DS/ML                        | GitHub & lingkungan riset offline                               | `.github/workflows/ci.yml` (`lint`, `typecheck`, `538` Vitest, `759` Pytest, `security:check`, `build`, `smoke`), `deploy-staging-aiv2.yml` ke CT 104, Vercel auto-deploy, serta `notebooks/01-06` yang menghasilkan artefak JSON portabel (`0` PII) ber-checksum SHA-256.                                                                                                                               |

---

## Boundary Keamanan Utama

1. **Zero Direct Browser Access:** Browser pengguna tidak pernah menghubungi `apps/ai-service`, PostgreSQL, ChromaDB, WAHA, maupun Jetson AGX Orin secara langsung. Seluruh permintaan web melewati `apps/web` BFF dan `apps/api`.
2. **Isolasi Jaringan Container:** PostgreSQL 17 dan ChromaDB berada di jaringan bridge internal (`smart_catering_vps_data`, `internal: true`) tanpa port host publik. Hanya `api` yang di-bind ke loopback `127.0.0.1:3001` untuk Cloudflare Tunnel / reverse proxy TLS.
3. **Autentikasi Antar-Layanan & RBAC Berlapis:** Komunikasi `apps/api` <-> `apps/ai-service` wajib menyertakan `X-Internal-Token` dengan perbandingan waktu konstan (`hmac.compare_digest`). Layanan AI tidak memiliki koneksi SQL langsung ke PostgreSQL dan hanya membaca data melalui `/internal/agent-tools/*` dengan pemeriksaan peran `ADMIN`, `STAFF`, atau `EXTERNAL (GUEST)`.
4. **Fail-Closed Docs & Redaksi Eksternal:** Endpoint `/docs` dan skema OpenAPI nonaktif secara default di produksi (`DOCS_ENABLED=false`, atau HTTP Basic Auth minimal 32 karakter password saat diaktifkan). Balasan kanal pelanggan (`/tanya` dan WA publik) otomatis menyensor metadata internal sebelum dikirim ke pengguna.

---

## Referensi Terkait

- [Arsitektur Monorepo & Kontrak Wire REST](../architecture.md)
- [Integrasi WhatsApp Dual-Channel (WAHA)](../integrations-whatsapp-waha.md)
- [Deployment Vercel](../deployment-vercel.md) & [Deployment VPS](../deployment-vps.md)
- [Docker Compose Produksi VPS](../../infra/docker/compose.vps.yaml)
