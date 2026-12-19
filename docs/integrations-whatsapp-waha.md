# Integrasi WhatsApp Dual-Channel (WAHA)

**Diperbarui:** 2026-12-19 · **Status:** Aktif di produksi VPS CT 104 (branch `ai-v2`) · **Cakupan:** Chatbot AI V2 (Pelanggan & Staf Terdaftar) + Pengingat Internal Terdaftar

Dokumen ini menjelaskan integrasi WhatsApp melalui container **WAHA** (_WhatsApp HTTP API_, engine `NOWEB`) pada `apps/api/src/integrations/waha/` untuk arsitektur **AI V2** di branch `ai-v2`.

---

## 1. Mode Operasi & Batasan Keamanan

Integrasi WAHA beroperasi pada **nomor WhatsApp cadangan khusus proyek dengan izin PIC Catering Si Kembar** dan memisahkan secara ketat dua alur:

1. **Pesan Masuk Interaktif (Dual-Channel AI V2):**
   - **Mode Internal (`ADMIN` / `STAFF`):** Nomor pengirim yang terdaftar pada akun aktif di tabel `users` PostgreSQL (dikelola melalui menu `/akun` oleh `ADMIN`, serta cadangan allowlist `WAHA_WHITELIST_NUMBERS`) dikenali secara otomatis oleh `apps/api` sebagai aktor `INTERNAL` sesuai perannya (`ADMIN` atau `STAFF`). Aktor internal dapat mengakses asisten operasional (`/chat`), termasuk cek jadwal produksi, resep/kalkulator bahan, dan khusus `ADMIN` dapat menanyakan KPI/omzet/forecast.
   - **Mode Eksternal (`EXTERNAL` / Pelanggan Publik):** Ketika `WAHA_EXTERNAL_CHAT_ENABLED=true` (aktif di produksi CT 104), nomor di luar daftar staf/admin tetap dilayani secara aman dalam mode `EXTERNAL (GUEST)`. `PolicyEngine` RBAC membatasi aksesnya hanya ke 3 sub-agen eksternal (`knowledge_agent`, `transaction_agent` dengan verifikasi kepemilikan nomor HP untuk cek pesanan/tagihan pribadi, dan `complaint_agent`) serta dokumen ChromaDB bervisibilitas `public`. Seluruh tool `business_operations`, KPI internal, dan SOP dapur diblokir penuh, dan metadata internal disensor sebelum balasan dikirim.
   - Bila `WAHA_EXTERNAL_CHAT_ENABLED=false`, nomor di luar allowlist staf/admin diabaikan secara aman (_fail-closed_).
2. **Pengiriman Pengingat Otomatis (Outbound Reminders):**
   - Pengingat terjadwal (`apps/worker` -> `POST /api/v1/reminders/process-due`) **hanya dikirim ke nomor staf/admin terdaftar** pada sistem (tidak pernah mengirim siaran massal ke nomor pelanggan eksternal).
   - Bila sesi WAHA terputus, sistem otomatis mengaktifkan fallback **`IN_APP_AND_EMAIL`** (notifikasi di `/notifikasi` dan opsional SMTP email).

---

## 2. Alur Teknis Webhook, Resolusi LID & Balasan

```text
WhatsApp (Pelanggan / Staf Terdaftar)
  <── sesi NOWEB (store.enabled=true) ──>
Container WAHA (internal :3000, profile waha)
  ── POST /api/v1/integrations/whatsapp/webhook (X-WAHA-Token) ──>
apps/api (Express 5)
  1. Verifikasi secret webhook & deduplikasi eventId
  2. Resolusi identitas pengirim (@c.us / @lid -> nomor E.164 via WAHA LID API)
  3. Pemetaan peran dari PostgreSQL users (ADMIN / STAFF) atau EXTERNAL (GUEST)
  4. Tampilkan indikator mengetik (presence typing) di WhatsApp
  5. Teruskan ke apps/ai-service (POST /api/v1/agents/chat, X-Internal-Token)
  6. Format balasan ramah WhatsApp (+ footer debug opsional bila WAHA_BOT_DEBUG=true)
  7. Kirim balasan via WAHA POST /api/sendText
```

---

## 3. Konfigurasi Environment (`.env` Root VPS)

Lihat juga [`docs/environment.md`](environment.md) dan [`infra/docker/compose.vps.yaml`](../infra/docker/compose.vps.yaml).

| Variabel                          | Contoh / Default Produksi CT 104 | Fungsi                                                                |
| --------------------------------- | -------------------------------- | --------------------------------------------------------------------- |
| `WAHA_BASE_URL`                   | `http://waha:3000`               | URL internal container WAHA (tidak diekspos ke internet)              |
| `WAHA_API_KEY`                    | _(rahasia di `.env` VPS)_        | API key autentikasi `X-Api-Key` ke WAHA                               |
| `WAHA_WEBHOOK_SECRET`             | _(rahasia di `.env` VPS)_        | Token verifikasi header `X-WAHA-Token` pada webhook masuk             |
| `WAHA_SESSION_NAME`               | `default`                        | Nama sesi WAHA aktif (`NOWEB`, `store.enabled=true`)                  |
| `WAHA_EXTERNAL_CHAT_ENABLED`      | `true`                           | Mengizinkan nomor pelanggan publik masuk ke mode `EXTERNAL (GUEST)`   |
| `WAHA_WHITELIST_NUMBERS`          | _(daftar nomor staf `628...`)_   | Cadangan allowlist nomor staf/admin selain tabel `users` di `/akun`   |
| `WAHA_BOT_DEBUG`                  | `false` (`true` khusus QA)       | Menyertakan ringkasan debug agen/intent/tool untuk pengujian internal |
| `WAHA_BOT_DEBUG_INCLUDE_EXTERNAL` | `false` (`true` khusus QA)       | Mengizinkan footer debug pada sesi eksternal saat pengujian QA        |

### Endpoint Backend Terkait

- `GET /api/v1/integrations/whatsapp/status` (khusus `ADMIN`) — mengecek status koneksi sesi WAHA (`WORKING`), jumlah nomor allowlist, dan mode fallback.
- `POST /api/v1/integrations/whatsapp/webhook` — penerima webhook pesan masuk dari container WAHA (`X-WAHA-Token` wajib cocok).
- `POST /api/v1/integrations/whatsapp/send-test` (khusus `ADMIN`) — mengirim pesan uji ke nomor staf terdaftar.

---

## 4. Mitigasi Risiko & Operasional

- **Isolasi Container:** Container `waha` hanya berjalan di jaringan internal Docker (`smart_catering_vps_app`), tanpa port host publik dan tanpa dashboard/Swagger terbuka (`WAHA_DASHBOARD_ENABLED=false`, `WHATSAPP_SWAGGER_ENABLED=false`).
- **Resolusi `@lid` Otomatis:** Sesi WAHA NOWEB wajib menyalakan `config.noweb.store.enabled=true` agar pengirim berformat WhatsApp `@lid` dapat dipetakan ke nomor telepon asli secara akurat oleh `apps/api/src/integrations/waha/`.
- **Jalur Rollback Cepat:** Bila diperlukan pembatasan darurat ke staf internal saja, cukup ubah `WAHA_EXTERNAL_CHAT_ENABLED=false` pada `.env` VPS dan muat ulang container `api` tanpa mematikan layanan web atau sesi WhatsApp. Rujuk [`docs/ai-v2/e2e/rollback-runbook.md`](ai-v2/e2e/rollback-runbook.md).
