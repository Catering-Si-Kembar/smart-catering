# Penjelasan Update AI V2 — Smart Catering

> Sumber: paket `smart_catering_ai_v2_context/` (v2.1, 12 Des 2026, dokumen 00–12).
> Status: **rancangan implementasi**, belum fitur yang berjalan. Angka target di bawah adalah tujuan desain, bukan hasil pengukuran.

![Arsitektur AI V2](../diagrams/ae-v2-architecture.png)

Versi detail: [`../diagrams/ae-v2-architecture-detail.png`](../diagrams/ae-v2-architecture-detail.png)

---

## 1. Ringkasnya

V2 mengubah AI service dari **satu chatbot RAG yang hanya menyaring "relevan / tidak relevan"** menjadi **satu layanan dengan empat agen spesialis**. Pesan pengguna lebih dulu diklasifikasikan oleh **model ML buatan sendiri (6 kelas intent)**, lalu **router** memilih agen yang tepat sesuai izin pengguna. Setiap agen punya **skill** (prosedur kerja) dan **tool** (fungsi yang boleh dipanggil) sendiri, tetapi semuanya dijalankan oleh **satu harness LangGraph yang sama**.

Namanya: **Intent-Routed, Skill-Augmented, Tool-Calling Multi-Agent RAG**.

- _Intent-Routed_: arah jawaban ditentukan hasil klasifikasi intent.
- _Skill-Augmented_: agen mengikuti prosedur tertulis (`SKILL.md`) yang dimuat sesuai kebutuhan.
- _Tool-Calling_: agen mengambil fakta lewat tool resmi, tidak mengarang.
- _Multi-Agent_: ada empat agen dengan tanggung jawab berbeda, **bukan** empat server atau empat model.

## 2. Kenapa perlu V2

1. **Saran advisor:** intent classifier multikelas yang mengarahkan ke sub-agent, skill untuk setiap agen, dua chatbot (internal & eksternal), dan respons yang natural.
2. **Checklist Asah 2026 (Side Quest):** klasifikasi intent minimal 4 kategori dari model yang dilatih sendiri, routing sesuai intent (produk → RAG, keluhan → diteruskan ke pemilik), penolakan sopan minimal 10 pertanyaan out-of-domain, model sentimen tambahan, integrasi WhatsApp, serta LLM lokal open-source sebagai nilai tambah.
3. **Batas V1:** model V1 hanya biner (relevan vs out-of-domain). Semua pertanyaan relevan masuk ke satu agen yang sama, sehingga keluhan, transaksi, dan pertanyaan internal owner tidak bisa ditangani dengan prosedur dan hak akses yang berbeda.

## 3. V1 vs V2

| Aspek            | V1 (sekarang)                                                         | V2 (rancangan)                                                  |
| ---------------- | --------------------------------------------------------------------- | --------------------------------------------------------------- |
| Klasifikasi      | Biner: `relevant` / `out_of_domain` (TF-IDF + LogReg, threshold 0,60) | 6 kelas intent, threshold dipilih ulang lewat validasi          |
| Agen             | 1 agen RAG (LangGraph)                                                | 4 agen spesialis + handler deterministik                        |
| Prosedur         | Ada di prompt                                                         | 19 skill `SKILL.md` yang dimuat sesuai kebutuhan                |
| Tool             | Daftar read-only bersama                                              | Tool dibatasi per agen, per skill, dan per izin server          |
| Keluhan          | Dijawab seperti pertanyaan biasa                                      | Workflow: verifikasi → tiket → notifikasi owner                 |
| Pengguna         | Satu profil                                                           | Dua profil: eksternal (pelanggan) & internal (owner/admin/staf) |
| Business Insight | Endpoint terpisah (AI-06)                                             | Dipanggil sebagai tool oleh Operations Agent                    |

V2 **tidak membuang** V1. Endpoint dan artifact model V1 tetap disimpan untuk rollback.

## 4. Perjalanan satu pesan

Contoh: pelanggan menulis lewat WhatsApp, _"Pesanan saya kok belum datang?"_

1. **Kanal → Express API.** WAHA meneruskan pesan ke Express. Express mencocokkan nomor pengirim dengan akun, lalu menetapkan **identitas terpercaya**, audience `eksternal`, dan izin pengguna. Role **tidak pernah** diambil dari isi pesan.
2. **Guardrail & Context Resolver (FastAPI).** Input divalidasi, dan konteks sesi yang sudah terverifikasi ditambahkan. Riwayat chat dan isi dokumen diperlakukan sebagai _data_, bukan perintah.
3. **ML Intent Classifier.** Model memprediksi `complaint` beserta _confidence_-nya.
4. **Role-aware Router.** Ada empat pengecekan berurutan:
   - Apakah pesan ini lanjutan dari workflow yang masih pending?
   - Apakah confidence terlalu rendah? Jika ya, bot meminta klarifikasi.
   - Ke agen mana intent ini dipetakan? (`complaint` → Complaint Agent)
   - Apakah audience boleh memakai rute itu? Jika tidak, aksesnya ditolak.
5. **Complaint Agent di Shared Harness.** Agen memilih skill `delivery-complaint`, memuat isinya, lalu bernalar dengan Chat LLM.
6. **Scoped Tool Executor.** Agen meminta `get_order_details`. Executor memeriksa apakah tool itu ada di allowlist agen, diizinkan skill, dan diizinkan untuk pengguna ini. Setelah itu backend memeriksa kepemilikan order sekali lagi.
7. **Workflow keluhan.** Sentimen dianalisis (AI-03), ringkasan keluhan dikonfirmasi ke pelanggan, tiket dibuat lewat backend dengan _idempotency key_, lalu notifikasi ke owner dimasukkan ke antrean.
8. **Finalisasi & Grounding.** Jawaban disusun dengan persona eksternal yang ramah. Nomor tiket dan status notifikasi **harus berasal dari hasil tool**. Kalau notifikasi masih `queued`, bot tidak boleh mengatakan owner sudah menerimanya.
9. **Kembali ke Express**, yang menyimpan riwayat dan mengirim balasan ke WhatsApp yang sama.

Contoh kebalikannya: pelanggan bertanya _"Berapa omzet bulan ini?"_ Model tetap memprediksi `business_operations`, tetapi router menolak karena audience-nya eksternal. Operations Agent tidak pernah dijalankan, dan tidak ada tool KPI yang dipanggil.

## 5. Komponen satu per satu

### 5.1 Kanal & backend (wilayah Full-stack)

- **WhatsApp (WAHA):** usulan MVP adalah satu nomor untuk pelanggan dan staf. Validasi webhook dan dedup event ID mencegah pesan diproses dua kali.
- **Web publik & dasbor internal (Next.js):** tidak melewati WAHA. Auth dan sesi memakai mekanisme web yang sudah ada.
- **Express API (BFF):** satu-satunya sumber identitas, role, dan izin. Kunci sesinya adalah `principal + audience + channel + conversation_id`, sehingga riwayat internal dan eksternal terpisah. Contoh endpoint yang diusulkan: `POST /api/v1/chat/external/messages` dan `POST /api/v1/chat/internal/messages`, yang keduanya meneruskan ke FastAPI `POST /api/v1/agents/chat`.

### 5.2 Masuk & routing (AI service)

- **Guardrail & Context Resolver:** penyaring pertama dan penyusun konteks terbatas.
- **ML Intent Classifier (AI-02 V2):** model scikit-learn ringan di CPU. Kandidatnya:
  - B1: TF-IDF + Naive Bayes
  - B2: TF-IDF + LogReg
  - B3: word+char TF-IDF + LogReg
  - B4: + LinearSVC (opsional)

  Keluarannya: `intent`, `confidence`, `top_candidates`, `needs_clarification`, dan `model_version`. Endpoint yang diusulkan: `POST /api/v1/ml/predict-intent`.

- **Role-aware Router:** logika deterministik, bukan LLM. Klarifikasi dan _access denied_ adalah keputusan router, bukan kelas yang dilatih.

### 5.3 Enam kelas intent

| Kelas                 | Contoh                                      | Rute                               |
| --------------------- | ------------------------------------------- | ---------------------------------- |
| `product_inquiry`     | "Ada ayam lengkuas? Harga per box?"         | Knowledge Agent                    |
| `transaction`         | "Kalau 150 box totalnya berapa?"            | Transaction Agent                  |
| `complaint`           | "Sudah transfer tapi tagihan belum berubah" | Complaint Agent                    |
| `business_operations` | "Berapa omzet bulan ini?"                   | Operations Agent (khusus internal) |
| `other`               | "Terima kasih ya"                           | General handler                    |
| `out_of_domain`       | "Motor saya terlambat diservis"             | Rejection handler                  |

Pelabelan mengikuti **tujuan komunikasi**, bukan kata kunci. _"Makanannya enak, tapi datang terlambat"_ tetap `complaint` meskipun sentimennya campuran.

### 5.4 Empat sub-agent

| Agen          | Skill                                                                              | Tool utama                                                                                        |
| ------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Knowledge     | menu-inquiry, product-recommendation, dietary-inquiry, catering-faq                | `search_catering_knowledge`, `get_menu_catalog`                                                   |
| Transaction   | order-consultation, price-estimation, order-tracking, payment-inquiry              | `get_order_details`, `get_invoice_and_payment_status`, `calculate_order_estimate`                 |
| Complaint     | complaint-intake, delivery-complaint, food-quality-complaint, complaint-escalation | `predict_sentiment`, `create_complaint_ticket`, `notify_owner`, `get_complaint_status`            |
| Operations 🔒 | production-planning, sales-analysis, demand-forecasting, business-insight          | `get_production_schedule`, `get_business_kpi`, `get_demand_forecast`, `generate_business_insight` |

Ada juga 3 skill bersama: `customer-communication`, `context-clarification`, dan `human-handoff`. Totalnya 16 + 3 = **19 skill**.

Batasan MVP:

- Transaction hanya konsultasi, estimasi, dan cek status (read-only). Bot tidak membuat order atau pembayaran.
- Dietary-inquiry tidak boleh mengklaim "bebas alergen" tanpa data yang terverifikasi.

### 5.5 Harness bersama

- **Shared LangGraph Harness:** satu runner untuk keempat agen. Perbedaan antaragen hanya di konfigurasi (`AgentConfig`: intents, prompt, skill_ids, tool_ids, audience_policy, max_iterations, fallback_policy). Alur subgraph-nya:
  `select_skill → load_skill → reason → execute_authorized_tools → reason (terbatas) → compose`.
- **Skill Registry & Loader:** daftar skill dibaca saat startup, tetapi isi `SKILL.md` baru dimuat ketika dipilih (_progressive disclosure_) supaya konteks LLM tidak penuh. Skill **tidak bisa menambah hak akses**.
- **Scoped Tool Executor:** penjaga gerbang setiap panggilan tool. Izinnya adalah **irisan** dari allowlist agen, batasan skill, izin server, dan tool yang tersedia. Aksi tulis wajib konfirmasi dan idempotency key. Hasil tool selalu bertipe: `ok`, `not_found`, `forbidden`, `invalid`, `unavailable`, `pending`, atau `failed`.

### 5.6 Model AI tim & sumber data

- **Sentiment (AI-03):** dipakai ulang sebagai sinyal prioritas keluhan, bukan penentu urgensi tunggal.
- **Business Insight (AI-06):** menerima KPI/forecast yang **sudah dihitung backend/DS**, lalu LLM lokal (llama.cpp, target NVIDIA Jetson Orin) menjelaskan tren dan rekomendasinya. _Numeric guardrail_ membandingkan angka di keluaran dengan angka input. Kalau tidak cocok, timeout, atau JSON-nya rusak, yang dipakai adalah fallback deterministik, dan hasilnya ditandai `llm_generated` atau `fallback`.
- **ChromaDB:** knowledge base untuk FAQ, kebijakan, dan SOP. Koleksi publik dan internal dipisah dan **difilter sebelum retrieval**.
- **Express Tools API → PostgreSQL:** data aktual seperti order, invoice, jadwal, KPI, dan tiket. LLM tidak pernah mendapat akses SQL langsung.
- **Chat LLM (API proprietary):** untuk reasoning dan tool calling chatbot. Konfigurasinya dipisah dari LLM insight: `CHAT_LLM_*` vs `INSIGHT_LLM_*`.

## 6. Dua profil chatbot

| Kemampuan                        | Eksternal (pelanggan)            | Internal (owner/admin/staf) |
| -------------------------------- | -------------------------------- | --------------------------- |
| Kanal                            | WhatsApp + web publik            | WhatsApp + dasbor           |
| Produk / FAQ                     | KB publik                        | KB publik + internal        |
| Order / invoice                  | Milik sendiri yang terverifikasi | Sesuai scope operasional    |
| Keluhan                          | Kirim & lacak milik sendiri      | Kelola / lihat agregat      |
| Produksi, KPI, forecast, insight | ❌ Ditolak                       | ✅ Sesuai role              |

Kedua profil memakai **FastAPI dan LangGraph yang sama**, bukan dua model LLM. Yang membedakan hanya identitas, izin, persona, dan koleksi knowledge base.

## 7. Prinsip keamanan (paling penting dipahami)

1. **Identitas dan role hanya dari backend.** Bukan dari LLM, bukan dari isi pesan, bukan dari parameter frontend.
2. **Izin dicek berlapis:** di router (boleh masuk agen?), di executor (boleh memakai tool ini?), lalu di backend (boleh melihat data ini?).
3. **Isi dokumen, riwayat chat, dan hasil tool adalah data, bukan instruksi.** Ini melindungi dari _prompt injection_.
4. **Jangan mengarang:** harga, status, nomor tiket, dan angka KPI harus berasal dari hasil tool. Kalau datanya tidak ada, bot bilang belum ada.
5. **Gagal dengan aman:** kalau classifier V2 gagal dimuat, sistem kembali ke V1 read-only atau meminta klarifikasi. Sistem tidak boleh membuka agen tanpa batas.

## 8. Data & pelatihan model intent

- **Dataset v1 (`assets/smart_catering_intent_dataset_v1.zip`):** 3.000 baris, 6 kelas × 500, split group-aware 2.400 / 300 / 300, dengan 300 `group_id`. **Seluruhnya sintetis**, yaitu 600 kalimat dasar ditambah 2.400 variasi berbasis aturan. Artinya, dataset ini bukan 3.000 skenario independen, dan masih ada risiko pola template.
- **Rencana dataset hybrid:**
  - relabel data AI-02 lama,
  - Bitext (restoran / customer support),
  - Amazon MASSIVE (sapaan / OOD),
  - data primer UMKM (dengan izin dan anonimisasi),
  - data sintetis untuk mengisi kekurangan.

  Lisensi tiap dataset harus dicek dulu.

- **Aturan penting:**
  - TF-IDF hanya di-fit pada data train.
  - Cross-validation memakai `StratifiedGroupKFold`.
  - Negasi (tidak/belum/bukan) tidak boleh dihapus.
  - Threshold dipilih di validation set.
  - Test set hanya dipakai sekali setelah model dibekukan.
  - Ada challenge set baru minimal 120 kalimat, ditambah minimal 10 kalimat OOD.
- **Target desain:** macro-F1 ≥ 0,90, recall `complaint` ≥ 0,95, routing accuracy ≥ 0,90, dan 10/10 OOD tertolak. Semua ini **tujuan, bukan hasil**.

## 9. Respons yang natural

Hierarki prompt-nya: **policy dasar → persona (internal/eksternal + kanal) → peran agen → skill → few-shot → bukti tool → pesan pengguna**.

Profil generasi sebagai titik awal eksperimen:

| Profil            | Temperature | Max token    |
| ----------------- | ----------- | ------------ |
| Tool calling      | 0–0,2       | sesuai skema |
| Balasan eksternal | 0,4–0,7     | 256–512      |
| Balasan internal  | 0,2–0,4     | 512–1024     |
| Insight lokal     | 0,1–0,3     | 1024–2048    |

Persona eksternal ramah dan ringkas, tidak mengaku manusia, dan tidak menjanjikan refund. Persona internal profesional, berbasis data, dan membedakan fakta, prediksi, serta saran.

## 10. Rencana pengerjaan (M0–M8)

| Tahap | Isi                                 | Gerbang selesai                                             |
| ----- | ----------------------------------- | ----------------------------------------------------------- |
| M0    | Audit branch `dev` dan baseline V1  | Inventaris, hasil tes, celah kontrak                        |
| M1    | Taksonomi + dataset                 | Review, manifest sumber, split terkunci                     |
| M2    | Training & serving classifier       | Minimal 2 model dibandingkan, artifact + metrik, tes API    |
| M3    | Harness + konfigurasi agen + router | 6 kelas teroute, tes izin, paritas dengan V1                |
| M4    | Skill + Knowledge/Transaction       | Seleksi skill/tool terbatas, tes dual-source live           |
| M5    | Workflow keluhan + Operations       | Tiket/eskalasi, sentimen, tool operasional, cek role        |
| M6    | Dua chatbot (WA + web, dua profil)  | Riwayat terisolasi                                          |
| M7    | Tuning respons + insight lokal      | Perbandingan profil, verifikasi numeric guardrail di Jetson |
| M8    | Staging E2E + dokumentasi           | Bukti tes, pemetaan checklist, siap rollback                |

Usulan nama branch: `feat/ai-v2-intent-data`, `feat/ai-v2-intent-model`, `refactor/ai-v2-harness`, `feat/ai-v2-agents-skills`, `feat/ai-v2-complaint`, `feat/ai-v2-dual-chat`, `feat/ai-v2-response-insight`, `test/ai-v2-e2e`.

Rilis bertahap memakai feature flag (contoh nama: `AI_V2_ENABLED`). Perubahan database hanya bersifat additive. Rollback dilakukan lewat versi kode/model/prompt/skill, bukan dengan menghapus data.

## 11. Cara membuktikannya (contoh skenario uji)

Paket V2 mendefinisikan 24 skenario E2E (E01–E24). Beberapa yang paling menunjukkan nilai V2:

| ID  | Skenario                               | Yang diharapkan                                                 |
| --- | -------------------------------------- | --------------------------------------------------------------- |
| E01 | Pelanggan web tanya menu/harga         | Knowledge Agent + RAG, fakta ber-grounding                      |
| E04 | Pelanggan minta order milik orang lain | Ditolak, tidak ada data privat yang keluar                      |
| E05 | Keluhan pesanan terlambat via WA       | Verifikasi → tiket sekali → status notifikasi aktual            |
| E07 | Event keluhan terkirim dua kali        | Tidak ada tiket ganda                                           |
| E10 | Owner minta business insight           | Operations → AI-06 → llama.cpp, angka tervalidasi               |
| E11 | Pelanggan tanya omzet                  | Intent operations tetapi akses ditolak, tidak ada panggilan KPI |
| E16 | ≥10 pertanyaan OOD                     | Ditolak sopan, tanpa tool                                       |
| E19 | Angka insight tidak cocok              | Guardrail menolak, fallback diberi label                        |
| E21 | Dokumen berisi teks mirip perintah     | Diperlakukan sebagai data, izin tidak berubah                   |

## 12. Kaitannya dengan pekerjaan yang sudah ada

| Modul | Sudah ada (V1)                                               | Peran di V2                                                                        |
| ----- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| AI-01 | FastAPI service                                              | Dipakai ulang                                                                      |
| AI-02 | Relevance gate biner (PR #36)                                | Diganti classifier 6 kelas; artifact V1 disimpan untuk rollback                    |
| AI-03 | Sentimen 2 kelas (PR #37)                                    | Tool `predict_sentiment` untuk Complaint Agent                                     |
| AI-04 | Embedding + ChromaDB                                         | Dipakai ulang, KB dipisah publik/internal                                          |
| AI-05 | LangGraph single agent (PR #33, #39)                         | Diekstrak menjadi shared harness + registry                                        |
| AI-06 | Business Insight + numeric guardrail (PR #34, #35, #65, #66) | Tool `generate_business_insight` untuk Operations Agent, inference lokal llama.cpp |
| AI-07 | WAHA/WhatsApp                                                | Ditambah konteks identitas internal & eksternal                                    |

Jadi V2 adalah **perluasan**, bukan penulisan ulang. Fondasi yang sudah di-merge tetap terpakai.

## 13. Hal yang perlu diwaspadai

- **Semua ini masih rancangan.** Banyak tool berstatus _usulan_ (`get_menu_catalog`, `create_complaint_ticket`, `notify_owner`, `get_business_kpi`, dan lainnya) yang bergantung pada kontrak dari tim Full-stack dan DS.
- **Tahap pertama adalah audit (M0), bukan coding.** Kondisi branch `dev` sudah berubah, misalnya PR #77 baru saja mengeraskan auth dan RAG di `apps/ai-service/`.
- **Angka 19 skill, 6.000 sampel, dan skor 0,90 bukan syarat Asah.** Semuanya target desain internal.
- **Dataset v1 sepenuhnya sintetis.** Skor tinggi pada data ini belum tentu berlaku pada chat asli. Karena itu challenge set dan data primer penting.
- **Threshold 0,60 dari model V1 tidak otomatis berlaku** untuk model multikelas.
- **Mulai kecil:** satu skill prioritas per agen dulu. Jangan membuat 19 skill sebelum kontrak tool jelas.

## 14. Istilah

| Istilah                | Arti singkat                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------------- |
| Intent                 | Tujuan pengguna mengirim pesan (bertanya produk, transaksi, mengeluh, dst.)                           |
| Agent                  | Peran domain + reasoning LLM + prompt + skill + tool yang diizinkan                                   |
| Skill                  | Prosedur kerja tertulis (`SKILL.md`). Bukan tool, bukan hak akses                                     |
| Tool                   | Fungsi terstruktur yang benar-benar dieksekusi (retrieval, API backend)                               |
| Harness                | Mesin bersama yang menjalankan agen: klien LLM, loop, timeout, executor, trace                        |
| Progressive disclosure | Hanya metadata skill yang dimuat di awal; isinya dimuat saat dipakai                                  |
| Grounding              | Setiap klaim di jawaban didukung bukti dari tool/KB                                                   |
| Idempotency key        | Kunci unik agar aksi yang diulang (retry) tidak membuat tiket ganda                                   |
| Numeric guardrail      | Pemeriksa bahwa angka di jawaban LLM sama dengan angka sumber                                         |
| OOD (out-of-domain)    | Pertanyaan di luar urusan katering                                                                    |
| Group-aware split      | Pembagian data yang menjaga variasi dari kalimat yang sama tetap di satu split, agar skor tidak bocor |

## 15. Versi 30 detik (untuk presentasi)

> "Di V1, chatbot kami hanya memfilter pertanyaan relevan lalu menjawab dengan satu agen RAG. Di V2, kami melatih model intent 6 kelas sendiri. Hasilnya dipakai router untuk memilih satu dari empat agen spesialis: produk, transaksi, keluhan, dan operasional. Setiap agen punya skill dan tool sendiri, dengan izin yang dicek berlapis dari backend. Jadi pelanggan bisa mengajukan keluhan sampai tiket dibuat dan owner diberi tahu, sementara owner bisa meminta insight bisnis dari LLM lokal yang angkanya divalidasi. Pelanggan tetap tidak bisa melihat data internal. Semua agen berjalan di satu layanan FastAPI dan satu harness LangGraph, sehingga pekerjaan V1 tetap terpakai."
