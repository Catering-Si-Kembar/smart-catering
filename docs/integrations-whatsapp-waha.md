# Integrasi Kanal WhatsApp (WAHA) & Rencana Cadangan (`AI-07`)

**Diperbarui:** 2026-11-30 · **Status:** modul webhook, client outbound, whitelist staf, endpoint status `ADMIN`, OpenAPI 3.1.0, dan suite uji resiliensi terverifikasi secara lokal/CI; pairing QR nomor cadangan menunggu izin PIC

## 1. Tujuan & Batas Keamanan Prototype WAHA

Sesuai Project Plan A26-CS105 dan Issue #22 (`AI-07`), integrasi **WAHA (WhatsApp HTTP API)** berjalan di container Docker internal VPS (`infra/docker/compose.vps.yaml`, profil `waha`, tanpa port host publik) untuk dua kebutuhan operasional internal **Catering Si Kembar**:

1. **Kanal Chatbot WhatsApp (Internal Staf):** menerima pesan dari nomor staf yang masuk daftar **whitelist**, memetakan nomor ke `userId` & `role` (`ADMIN`/`STAFF`), meneruskan pertanyaan ke Agentic RAG (`POST /api/v1/rag/chat`), menyimpan riwayat percakapan ke `ChatLog` (`channel = "WHATSAPP"`), dan mengirim balasan via WAHA.
2. **Kanal Pengiriman Reminder (`FS-09` & `OPS-05`):** menyediakan metode `WahaIntegrationService.sendStaffReminder()` yang memeriksa whitelist staf dan menerapkan kunci idempotensi (`idempotencyKey`) agar retry cron/worker **tidak pernah mengirim pesan ganda**.

### Aturan Mutlak Prototype WAHA

- **Wajib Nomor Cadangan:** Pairing QR WAHA **dilarang keras** menggunakan nomor WhatsApp utama/komersial Catering Si Kembar. Gunakan hanya nomor sekunder khusus pengujian dengan persetujuan eksplisit PIC UMKM.
- **Status Prototype Transparan:** PIC UMKM harus diinformasikan bahwa WAHA bersifat prototype internal bervolume rendah (bukan API resmi WhatsApp) dan tidak dipakai untuk broadcast promosi ataupun melayani nomor pelanggan publik.
- **Whitelist & RBAC Lintas Kanal:** Nomor di luar daftar staf terdaftar ditolak sebelum memanggil FastAPI/LLM (`0` pemanggilan LLM). Staf (`STAFF`) yang bertanya lewat WhatsApp tetap dikenai pembatasan RBAC identik dengan aplikasi web.
- **Tanpa Secret & PII di Git/Log:** `WAHA_API_KEY`, `WAHA_WEBHOOK_SECRET`, dan `WAHA_WHITELIST_NUMBERS` wajib kosong di `.env.example`; seluruh nomor telepon pada log server otomatis disamarkan (`maskPhoneForLog`, contoh: `6281****0001`).

## 2. Kontrak Endpoint Express (`apps/api/src/integrations/waha/`)

Seluruh endpoint terdaftar pada skema OpenAPI 3.1.0 (`GET /api/openapi`) dan Scalar UI (`/docs`):

| Method | Path                                    | Autentikasi / Role                    | Perilaku Utama                                                                                                  |
| :----- | :-------------------------------------- | :------------------------------------ | :-------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/v1/integrations/whatsapp/webhook` | Header `X-WAHA-Token` (constant-time) | Validasi Joi (`422`), dedup `payload.id`, cek whitelist & role, panggil RAG (`AI-05`), simpan `ChatLog`, balas. |
| `GET`  | `/api/v1/integrations/whatsapp/status`  | `ADMIN` (`X-Internal-Token` + role)   | `200 OK` jika sesi WAHA `WORKING`; **RFC 9457 `503 Service Unavailable`** jika sesi/container WAHA terputus.    |

## 3. Rencana Cadangan (Fallback Architecture)

Apabila sesi WAHA terputus, container WAHA dihentikan, atau akun nomor cadangan mengalami pembatasan:

### Opsi Cadangan 1 — Fallback Otomatis In-App & Email (Aktif Default)

- Setiap kegagalan pengiriman keluar setelah batas percobaan (`DEFAULT_WAHA_MAX_ATTEMPTS = 2`) tidak menjatuhkan proses Express.
- `WahaHttpClient` mencatat log error tersanitasi (tanpa API key dan tanpa nomor telepon penuh) lalu mengembalikan `{ status: 'FAILED_FALLBACK', fallbackChannel: 'IN_APP_EMAIL', errorCode }`.
- Modul reminder (`FS-09`) dan worker (`OPS-05`) menggunakan sinyal `fallbackChannel: 'IN_APP_EMAIL'` untuk langsung mengalihkan notifikasi jadwal produksi/tagihan ke daftar notifikasi In-App web dan SMTP Email.

### Opsi Cadangan 2 — Migrasi ke WhatsApp Cloud API Resmi (Nomor Uji Meta)

- Karena seluruh bisnis logika (`WahaIntegrationService`) berkomunikasi melalui antarmuka `WahaOutboundPort` (`sendTextMessage`, `getSessionStatus`), penggantian transport dari WAHA ke **WhatsApp Cloud API (Meta Test Number)** hanya memerlukan adapter baru yang mengimplementasikan `WahaOutboundPort` menggunakan `POST https://graph.facebook.com/v21.0/<PHONE_NUMBER_ID>/messages` dan verifikasi signature webhook `X-Hub-Signature-256`, tanpa mengubah logika whitelist, RBAC, dedup, ataupun Agentic RAG.

### Opsi Cadangan Kegagalan Layanan AI (`apps/ai-service`)

- Bila `apps/ai-service` mati (`503`), timeout (`504`), atau kuota API LLM habis (`429`), `WahaIntegrationService` mengembalikan pesan fallback Bahasa Indonesia yang sopan ke staf tanpa crash, dan **seluruh fitur inti aplikasi web & API operasional tetap berjalan normal**.
- Sesuai guardrail `AI-05`/`AI-06`: kegagalan API LLM pada chatbot RAG **tidak pernah dialihkan ke SLM open-source Modal GPU (`AI-06`)**.

## 4. Matriks Uji Resiliensi & Bukti Verifikasi (`AI-07`)

| Skenario Uji Resiliensi                                     | Hasil yang Diverifikasi                                                                           | Lokasi Tes Terotomasi                           |
| :---------------------------------------------------------- | :------------------------------------------------------------------------------------------------ | :---------------------------------------------- |
| Pesan dari nomor staf terdaftar (`ADMIN` / `STAFF`)         | Dipetakan ke `userId` & `role`, diproses RAG, tercatat di `ChatLog` (`WHATSAPP`), dibalas WAHA    | `apps/api/src/integrations/waha/waha.test.ts`   |
| Pesan dari nomor luar whitelist                             | Ditolak (`rejected_unregistered`), **0 panggilan LLM**, **0 balasan WAHA**                        | `apps/api/src/integrations/waha/waha.test.ts`   |
| Retry webhook dengan `payload.id` duplikat                  | Dilewati (`duplicate_skipped`), **0 panggilan LLM ganda**                                         | `apps/api/src/integrations/waha/waha.test.ts`   |
| Reminder keluar ke nomor luar whitelist & kunci duplikat    | Nomor luar ditolak (`RECIPIENT_NOT_WHITELISTED`), kunci duplikat dilewati (`DUPLICATE_SKIPPED`)   | `apps/api/src/integrations/waha/waha.test.ts`   |
| Sesi/container WAHA terputus (`ECONNREFUSED` / `STOPPED`)   | `GET /status` mengembalikan RFC 9457 `503`; kirim pesan retry lalu `FAILED_FALLBACK` tanpa crash  | `apps/api/src/integrations/waha/waha.test.ts`   |
| `apps/ai-service` mati, timeout (`504`), atau kuota (`429`) | Pesan fallback jelas dikembalikan; Express `/api/v1/health` tetap `200 OK`                        | `apps/api/src/integrations/waha/waha.test.ts`   |
| FastAPI LLM timeout / `429` / `503` + ChromaDB/Modal down   | Fallback aman, **0 pemanggilan SLM Modal saat RAG gagal**, 0 kebocoran secret, `/health` `200 OK` | `apps/ai-service/tests/test_resilience_ai07.py` |

## 5. Item Menunggu Konfirmasi

- `[Menunggu Konfirmasi PIC]` Izin penggunaan nomor cadangan khusus pairing QR WAHA dan daftar nomor WhatsApp staf yang masuk whitelist pengujian.
- `[Perlu Konfirmasi Tim]` Pengaturan batas retry pengiriman WAHA dan ambang otomatis beralih penuh ke fallback In-App/Email saat sesi terputus.
