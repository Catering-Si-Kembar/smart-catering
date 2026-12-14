# 05 — Specialized sub-agents & Agent Skills

## Konsep

Agent = tanggung jawab domain + LLM reasoning + system prompt + state + skill allowlist + scoped tools. Skill = instruksi prosedural yang reusable, bukan tool executable atau hak akses. Tool = fungsi terstruktur yang menjalankan retrieval/operasi melalui adapter. Knowledge base = sumber fakta, bukan prosedur otoritatif. Harness = runner, LLM client, executor, loader, loop, policy, memory dan finalization bersama.

Gunakan pola Agent Skills terbuka (`SKILL.md` dengan YAML frontmatter) sebagai inspirasi; LangGraph existing tidak otomatis menyediakan loader atau enforcement, implementasikan sendiri dengan komponen sederhana. Tidak perlu migrasi ke Deep Agents. Skills resmi hanya dikelola dari repo tepercaya dan direview/versioned.

## Skill & tool matrix

| Agent       | Skill                    | Tool candidates (cek availability)                                    |
| ----------- | ------------------------ | --------------------------------------------------------------------- |
| Knowledge   | `menu-inquiry`           | search_catering_knowledge, get_menu_catalog                           |
| Knowledge   | `product-recommendation` | search_catering_knowledge, get_menu_catalog                           |
| Knowledge   | `dietary-inquiry`        | search_catering_knowledge, get_menu_catalog                           |
| Knowledge   | `catering-faq`           | search_catering_knowledge                                             |
| Transaction | `order-consultation`     | search_catering_knowledge, get_menu_catalog, calculate_order_estimate |
| Transaction | `price-estimation`       | calculate_order_estimate, get_menu_catalog                            |
| Transaction | `order-tracking`         | get_order_details                                                     |
| Transaction | `payment-inquiry`        | get_invoice_and_payment_status, search_catering_knowledge             |
| Complaint   | `complaint-intake`       | predict_sentiment, get_order_details                                  |
| Complaint   | `delivery-complaint`     | get_order_details, predict_sentiment                                  |
| Complaint   | `food-quality-complaint` | predict_sentiment, get_order_details                                  |
| Complaint   | `complaint-escalation`   | create_complaint_ticket, notify_owner, get_complaint_status           |
| Operations  | `production-planning`    | get_production_schedule                                               |
| Operations  | `sales-analysis`         | get_business_kpi, get_sales_summary                                   |
| Operations  | `demand-forecasting`     | get_demand_forecast                                                   |
| Operations  | `business-insight`       | generate_business_insight, get_business_kpi, get_demand_forecast      |
| Shared      | `customer-communication` | Tidak perlu tool bisnis khusus                                        |
| Shared      | `context-clarification`  | Tidak perlu tool bisnis khusus                                        |
| Shared      | `human-handoff`          | Jalur handoff resmi yang sesuai role/channel                          |

16 specialized + 3 shared = 19 skills usulan. Tool kandidat baru harus diberi status dependency bila backend belum menyediakan. General dan rejection handler tidak perlu agent loop. `dietary-inquiry` tidak boleh mengklaim bebas alergen jika data tidak terverifikasi. Internal complaint management agregat diarahkan ke Operations, dengan tool terpisah jika dibutuhkan; external hanya keluhan sendiri.

## Skill registry & progressive disclosure

- Discovery: load manifest nama, deskripsi, agent, version dan policy mapping dari registry tepercaya saat startup; lint YAML, uniqueness, allowlist, file size dan tool dependencies. Jangan menyusun path dari pesan pengguna.
- Selection: setelah ML route dipilih, berikan hanya metadata skills yang diizinkan ke agent; pilih berdasar konteks atau workflow deterministik. Tidak perlu classifier skill tambahan untuk MVP. Jika ambigu pilih clarification, bukan menjalankan seluruh skill.
- Activation: load body `SKILL.md` terdaftar dan referensi yang disetujui secara on-demand; cache per versi. Terapkan budget context. Skill body tidak dapat menambah akses atau override base policy.
- Execution: agent reason + tool call; executor enforce intersection `agent allowlist ∩ skill constraints ∩ server permission ∩ available tools`. Backend cek izin lagi. Untuk langkah kritis (ticket, notify, confirmation), workflow state machine memastikan prosedur wajib, bukan mengandalkan LLM mengikuti Markdown.
- Finalization: validasi evidence dan status, gunakan shared communication/personalization. Log selected skill IDs/versions, route, hasil dan error, bukan raw chain of thought.

## Contoh skill file

Path usulan: `app/skills/complaint/delivery-complaint/SKILL.md`.

```markdown
---
name: delivery-complaint
description: Menangani keluhan keterlambatan pengiriman pesanan katering.
metadata:
  version: '1.0.0'
  agent: complaint
---

# Delivery complaint

## Activation

Pelanggan melaporkan pesanan terlambat atau belum diterima.

## Procedure

1. Akui ketidaknyamanan secara singkat.
2. Gunakan detail yang sudah diberikan. Minta informasi yang kurang saja.
3. Untuk akses order, verifikasi kepemilikan lewat backend; jika gagal, jangan buka data.
4. Periksa status aktual melalui tool resmi jika diizinkan.
5. Catat masalah; konfirmasi detail sebelum membuat tiket bila diperlukan.
6. Jalankan complaint-escalation lewat workflow aplikasi.
7. Berikan status tiket dan notifikasi hanya setelah hasil backend tersedia.

## Tool candidates

get_order_details, predict_sentiment, create_complaint_ticket, notify_owner.

## Restrictions

Jangan menjanjikan refund, status palsu atau membuka order pihak lain.

## Fallback

Jika API gagal, jelaskan bahwa pencatatan/cek belum berhasil dan gunakan jalur petugas yang tersedia.

## Success

Keluhan tercatat sekali, status aktual jelas, eskalasi dapat diverifikasi.
```

Field `metadata` merupakan informasi skill; mapping izin berada pada policy registry aplikasi. Jangan menggunakan YAML arbitrary code loading. Jangan menyediakan `read_file`, `write_file`, terminal atau unrestricted script tools ke chatbot. Referensi skill dapat berupa file prosedur yang telah disetujui, bukan direktori bebas.

## Implementasi & testing

Usulan `AgentConfig(id, intents, prompt_ref, skill_ids, tool_ids, audience_policy, max_iterations, fallback_policy)` dan graph factory. Keempat agent memiliki reasoning context berbeda, tetapi runner sama. Tambahkan `skill_registry.py`, `skill_loader.py` bila belum ada padanan, dan test metadata/activation, unavailable skill/tool, unknown ID, permission denial, version trace, mandatory workflow steps, token budget, skill selection accuracy. Mulai satu skill prioritas per agent dahulu, tambah sisanya menurut dependency. Hindari membuat 19 skill lengkap sebelum kontrak tool jelas.
