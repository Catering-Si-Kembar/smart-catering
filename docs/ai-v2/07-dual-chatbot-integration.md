# 07 — Internal & external chatbots via WhatsApp and web

## Profile matrix

| Capability                | External: customer/prospect | Internal: owner/admin/staff       |
| ------------------------- | --------------------------- | --------------------------------- |
| Channels                  | WhatsApp, public web        | WhatsApp, dashboard Next.js       |
| Product/FAQ               | Public KB                   | Public + authorized internal KB   |
| Order/invoice             | Own verified data           | Authorized operational scope      |
| Complaint                 | Submit/track own ticket     | Authorized management / aggregate |
| Production                | Denied                      | Authorized staff                  |
| Financial/KPI             | Denied                      | Authorized role only              |
| Forecast/Business Insight | Denied                      | Authorized role only              |

Dua profile berbagi FastAPI/LangGraph, tidak otomatis dua model LLM. Role aktual mengikuti schema existing, bukan nama yang diusulkan di dokumen. Customer tidak mendapatkan akses internal walau intent classifier memprediksi business_operations. Backend yang mengautentikasi identity dan menetapkan audience/permission. External anonymous public FAQ dapat diizinkan tanpa akses order.

## WhatsApp identity design

Usulan MVP satu nomor dan WAHA gateway bersama (evaluasi kebutuhan bisnis dan capability integrasi). Web tidak melewati WAHA. Validasi webhook dengan mekanisme yang didukung deployment; dedup event ID, normalisasi sender melalui backend, link nomor ke akun staf dengan proses verifikasi yang sah dan dapat dicabut. Nomor tertaut bukan jaminan untuk seluruh operasi sensitif; step-up verification dan permission aktif bila perlu. Tidak menerima `role=admin` dari pesan/parameter publik. Jika tidak dapat memastikan internal identity, gunakan jalur external terbatas atau minta verifikasi. Jangan mengungkap data pribadi untuk membuktikan akun. Jika nomor digunakan bersama, mode internal harus dipilih lewat state/identity yang terverifikasi; pisahkan context dan cegah kebocoran. Bila UX/keamanan menuntut dua nomor, gunakan dua WAHA sessions dengan AI service yang sama; keputusan dikonfirmasi setelah audit.

Session key konseptual: `tenant_if_applicable + trusted_principal + audience + channel + conversation_id`; jangan hanya sender string yang tidak diverifikasi. Pisahkan chat history internal/eksternal dan ownership. Perubahan role atau unlink segera dievaluasi ulang, pending workflow dan cache tidak boleh mempertahankan izin lama. Untuk web, gunakan auth dan session existing, server-side role mapping. Jangan masukkan secret ke LLM context. WAHA response delivery: hanya ke kanal/sender yang sesuai; log actual send status, retries bounded.

## Kontrak integrasi usulan

`POST /api/v1/chat/internal/messages` dan `/api/v1/chat/external/messages` di Express; keduanya dapat menggunakan `POST /api/v1/agents/chat` di FastAPI internal. Nama endpoint adalah contoh, ikuti existing API dan pertahankan route RAG lama selama migrasi. AI service internal tidak boleh menerima trusted role dari frontend publik langsung. Gunakan mekanisme service authentication existing, scope minimum dan schema validation. Request user-facing: message + session ref; server menambahkan identity context.

```json
{
  "request_id": "example-request",
  "session_id": "example-session",
  "response": "Maaf ya, Kak. Boleh minta nomor pesanannya?",
  "status": "clarification_required",
  "trace_id": "example-trace"
}
```

Contract internal dapat menambahkan intent, agent, skills, tool result references dan model versions untuk audit. Jangan tampilkan raw prompt/permission detail/debug payload ke pelanggan. ChatLog status harus membedakan generated, persisted, queued/delivered, failed. Jangan mengklaim sudah terkirim tanpa hasil gateway. UI menangani pending/loading, retry aman, clarification, error, escalation. Complaint ticket display mengikuti role. Perubahan DB additive dengan migration plan dan rollback; hindari destructive migration.

## Tim Full-stack / E2E

Konfirmasi API contract, identity linking UX, RBAC, complaint ticket schema, notification channel, chat histories, dashboard permissions dan public UI. Uji external WA, external web, internal WA, internal dashboard, verified/unverified user, role revocation, session switch, duplicate events dan tool failure. Gunakan staging test account/nomor yang disetujui. Jangan mengirim pesan atau membuat tiket pada pelanggan nyata hanya untuk testing. Dokumentasikan evidence, error handling dan limitations.
