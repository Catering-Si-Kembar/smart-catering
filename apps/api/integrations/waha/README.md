# Integrasi `waha` (`AI-07`)

Implementasi resmi modul WhatsApp HTTP API (WAHA) berada di [`apps/api/src/integrations/waha/`](../../src/integrations/waha/) dan terpasang pada Express API di rute:

- `POST /api/v1/integrations/whatsapp/webhook` (webhook pesan masuk dengan verifikasi `X-WAHA-Token`, dedup `payload.id`, whitelist staf & pemetaan RBAC, pemanggilan Agentic RAG `AI-05`, pencatatan `ChatLog`, dan fallback aman).
- `GET /api/v1/integrations/whatsapp/status` (khusus `ADMIN`, mengembalikan status sesi WAHA atau RFC 9457 `503 Service Unavailable` saat sesi/container WAHA terputus).

Lihat panduan lengkap arsitektur, aturan nomor cadangan, rencana cadangan (**WhatsApp Cloud API nomor uji** & **fallback In-App/Email**), dan matriks uji resiliensi di [`docs/integrations-whatsapp-waha.md`](../../../../docs/integrations-whatsapp-waha.md).
