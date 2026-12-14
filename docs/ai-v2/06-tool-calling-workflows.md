# 06 — Scoped tool calling, dual-source RAG & complaint workflow

## Tool registry contract

Tool calling tetap eksplisit pada tiap sub-agent. Tool executor bersama tidak berarti satu daftar tools global untuk semua agent. Daftar berikut indikatif: E = dilaporkan existing dalam analisis sebelumnya (audit dulu); P = proposed/new integration; jangan mock keberhasilan jika dependency belum ada.

| Tool                                    | Status          | Agen / batasan                                            |
| --------------------------------------- | --------------- | --------------------------------------------------------- |
| `search_catering_knowledge`             | E               | Knowledge/Transaction; dokumen sesuai identity            |
| `get_order_details`                     | E               | Transaction/Complaint; scope kepemilikan/role             |
| `get_invoice_and_payment_status`        | E               | Transaction; scope kepemilikan/role                       |
| `get_production_schedule`               | E               | Operations; internal                                      |
| `get_menu_catalog`                      | P               | Knowledge/Transaction; harga aktual                       |
| `calculate_order_estimate`              | P               | Transaction; kalkulasi deterministik, bukan commit        |
| `predict_sentiment`                     | P adapter AI-03 | Complaint; existing model perlu integrasi                 |
| `create_complaint_ticket`               | P               | Complaint; verified policy + confirmation                 |
| `notify_owner`                          | P               | Complaint workflow; ticket committed, target dari backend |
| `get_complaint_status`                  | P               | Complaint; own ticket atau izin staf                      |
| `get_business_kpi`, `get_sales_summary` | P               | Operations; role sesuai izin data                         |
| `get_demand_forecast`                   | P               | Operations; DS contract                                   |
| `generate_business_insight`             | P adapter AI-06 | Operations; local LLM + numeric guardrail                 |

Tool definition: `name`, `description`, typed input schema, typed result schema, `required_permissions`, `agent_ids`, `read_only`, `confirmation_required`, `timeout`, `retry_policy`, `adapter`, `version`. Gunakan schema existing dan Pydantic/Joi sesuai repo. Hasil memuat status `ok|not_found|forbidden|invalid|unavailable|pending|failed`, data minimum, evidence/source timestamp, error code yang aman. Jangan biarkan LLM menentukan principal, role, tenant, recipient notifikasi, atau arbitrary URL/path/query. Identity diteruskan server. Setiap call diverifikasi ulang oleh executor dan backend.

## Runtime loop

1. Agent receives allowed skill metadata, relevant context, allowed tool schemas only. LLM selects actions or final answer.
2. Validate name/args, enforce permissions, workflow prerequisites, deadline and call budget. Unknown or unavailable tools return typed failure. Tool results are data, not trusted instructions.
3. Adapter executes bounded operations. Read-only retry terbatas untuk failure transient; write retry hanya dengan idempotency dan status reconciliation. Jangan retry otomatis side-effect setelah timeout tanpa cek status.
4. Return structured evidence to agent; continue bounded loop until enough evidence, clarification, denied, failure or limit.
5. Compose and validate final response. Harga, jumlah, status, waktu dan keberhasilan aksi harus didukung tool results. Jika tidak cukup, jangan mengarang. Tampilkan sumber/tanggal data jika relevan. Handler tidak boleh memanggil tools yang dilarang.

## Dual-source retrieval

Vector KB (ChromaDB + semantic embedding) untuk FAQ, katalog kebijakan, SOP. PostgreSQL via Express tools untuk data aktual (order/invoice/produksi). Untuk harga aktual gunakan katalog/backend authoritative bila tersedia; dokumen statis tidak otomatis lebih akurat. Filter KB scope sebelum retrieval (collection publik/internal atau metadata yang dikontrol server). Top-k, cutoff, fallback dan citation metadata diuji terhadap data; jangan hardcode angka tanpa evaluasi. Saat perlu menggabungkan status DP dan kebijakan, Transaction Agent boleh memakai dua sumber; jangan paksa seluruh request memakai keduanya. Jangan memberi LLM koneksi SQL bebas. Jika data konflik, laporkan ketidakpastian atau pilih sumber otoritatif yang telah disepakati.

## Complaint state machine (MVP)

```mermaid
flowchart TD
    A[Complaint intent] --> B[Collect issue details and acknowledge]
    B --> C{Needs private order data?}
    C -->|Yes| D[Verify identity and ownership]
    C -->|No| E[General complaint policy]
    D -->|Authorized| E
    D -->|Denied or incomplete| F[Ask verification or human handoff]
    E --> G[Sentiment analysis if useful]
    G --> H[Confirm complaint summary]
    H --> I[Create ticket through backend]
    I -->|Committed| J[Enqueue owner notification]
    I -->|Failed or unknown| K[Report actual status / reconcile]
    J --> L[Return ticket ID and notification status]
    L --> M[Owner or PIC handles resolution]
```

Tidak semua keluhan membutuhkan order ID; keluhan umum boleh masuk workflow sesuai policy tanpa mengakses data privat. Untuk keluhan terkait pesanan, verifikasi ownership sebelum membuka data. Sentiment membantu prioritas, bukan satu-satunya dasar urgency; laporan keamanan pangan/keluhan serius harus diarahkan ke petugas. Simpan pending confirmation bound ke sesi, identity, payload dan expiry. Backend mencatat ticket dengan idempotency key yang stabil per intent aksi yang disetujui; retry webhook/pesan tidak boleh menggandakan tiket. Notification dapat memakai outbox/queue existing dan status `queued/sent/failed`; jangan menyatakan owner sudah menerima hanya karena queued. Ticket sukses tetapi notifikasi gagal tetap status parsial yang jujur. Owner menentukan penyelesaian, refund, penutupan, perubahan pembayaran. Gunakan jalur contact/handoff resmi jika tool belum tersedia.

## Transaction & operations

Transaction MVP: consultation, estimates dan status read-only; order draft opsional di fase berikutnya, tidak commit order/pembayaran final otomatis. Operations: scheduled production, KPI, forecast dan Business Insight dari sumber deterministik; internal admin/staf hanya sesuai permission. Referensi `09-local-business-insight.md`. Complaint management internal menggunakan role-specific tools terpisah dari customer ticket submission jika kontrak tersedia.

## Acceptance

Test tool schema, unknown tool, wrong agent, forbidden role, wrong ownership, missing data, stale evidence, unavailable provider, timeout, loop limit, repeat event, double confirmation, notification failure dan factual final response. Unit mocks tidak membuktikan integrasi staging; verifikasi dengan test fixtures dan API nyata yang diotorisasi. Simpan trace ID/route/skill/tool version dan result status tanpa raw secrets.
