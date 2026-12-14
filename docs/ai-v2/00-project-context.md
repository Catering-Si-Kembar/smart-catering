# 00 — Project context & baseline audit

## Tujuan bisnis

Smart Catering mendukung UMKM katering: pelanggan memperoleh informasi, konsultasi pemesanan, status transaksi dan menyampaikan keluhan; owner/admin/staf mengakses informasi operasional, produksi, penjualan, forecasting, serta insight bisnis. Gen AI berkolaborasi dengan Full-stack dan Data Science. Advisor menyarankan intent classifier multikelas yang mengarahkan sub-agent, skills untuk setiap agen, dua chatbot dan respons yang natural. V2 memperluas fondasi V1 tanpa membuang pekerjaan sebelumnya.

Repository: https://github.com/Catering-Si-Kembar/smart-catering · base branch `dev`.

## Persyaratan Asah 2026

Berdasarkan checklist yang dilampirkan (`assets/asah-tech-stack-checklist.pdf`, halaman 1–2): Main Quest meminta model AI yang disesuaikan dengan data tim DS, preprocessing, sumber data dicantumkan, fitur tambahan Gen AI melalui proprietary API, perbandingan minimal dua model/konfigurasi dengan metrik sama di README, dan REST API FastAPI/Flask untuk serving ke backend. Side Quest relevan: klasifikasi intent minimal empat kategori dari model yang dilatih di Main Quest, routing sesuai intent (produk melalui RAG, keluhan diteruskan ke pemilik), embedding + vector DB + generation, prompt terstruktur/few-shot, penolakan sopan minimal 10 pertanyaan OOD beserta hasilnya, data balancing/tuning/evaluasi, model sentimen tambahan, integrasi WhatsApp, API documentation dan failure handling. Local open-source LLM mendapat nilai tambah jika dapat diakses Full-stack. Data primer diutamakan; data dummy/publik diizinkan bila diperlukan dengan sumber, metode dan keterbatasan yang jelas. Tidak ada ketentuan 19 skill, 6.000 sampel atau skor 0,90 pada checklist; angka itu target desain internal.

## Baseline indikatif (analisis percakapan sebelumnya, belum diaudit ulang pada saat paket dibuat)

| Komponen   | Fondasi yang dilaporkan                                       | Tindakan V2                                                  |
| ---------- | ------------------------------------------------------------- | ------------------------------------------------------------ |
| AI-01 #16  | FastAPI service                                               | Reuse                                                        |
| AI-02 #17  | Binary TF-IDF + Logistic Regression, relevance gate           | Multiclass V2; simpan artifact V1 untuk rollback             |
| AI-03 #18  | Sentiment analysis dua kelas                                  | Reuse sebagai sinyal feedback, bukan penentu intent          |
| AI-04 #19  | Embedding dan ChromaDB                                        | Reuse; pisah KB publik/internal                              |
| AI-05 #20  | LangGraph single agent, read-only dual-source tools           | Ekstrak shared runner dan registry scoped                    |
| AI-06 #21  | Business Insight dengan structured metrics, numeric guardrail | Integrasikan ke Operations Agent; Jetson local inference     |
| AI-07 #22  | WAHA/WhatsApp                                                 | Tambah trusted identity context untuk internal dan eksternal |
| Full-stack | Express, PostgreSQL, Next.js, RBAC, sesi/riwayat              | Kontrak identitas, complaint workflow, UI                    |
| DS         | Forecasting/KPI                                               | Integrasi hasil perhitungan tervalidasi                      |

Referensi PR awal: #33, #36, #39, #43, #55, #59. Lihat issue aktual, jangan menyalin status lama. Analisis sebelumnya menyebut file `apps/ai-service/app/rag/graph.py`, `tools.py`, `adapters.py`, `service.py`, `guardrails.py`, `prompts.py`, `ports.py`, `schemas.py`; path perlu konfirmasi. AI-05 pernah dilaporkan membutuhkan live dual-source verification. Tidak ada klaim deployment aktual dalam paket ini.

## Phase 0: audit wajib sebelum coding

- Baca branch, commit SHA, `git status`, instruksi repo, README, lockfile, konfigurasi non-secret, test, route schemas, migrations; telusuri open/closed issues dan PR aktif/merged terkait. Jangan checkout yang menghapus perubahan pengguna.
- Catat node graph, state, relevance gate, model serving/artifact, prompt, tools, retrieval, fallback, loop limits, adapter provider, history storage, authorization boundary, WAHA identity mapping, AI-06/DS contracts, dan existing complaint domain jika ada.
- Jalankan baseline tests yang aman pada lingkungan lokal/test. Catat hasil dan kendala; jangan melakukan live mutation tanpa izin.
- Buat matriks `existing/reuse/refactor/new/dependency`, link file/issue, owner, acceptance test, risiko backward compatibility.
- Periksa apakah target empat agents, enam kelas, akses WA dua profile, dan integrasi lokal cocok dengan kemampuan saat ini. Jika tidak, ajukan refinement yang spesifik. Mulai PR setelah scope/kontrak disepakati.

Output audit: `baseline_commit`, tanggal, sumber inspeksi, status per modul, dependency map, daftar file terdampak, test baseline, usulan kontrak API, risiko dan keputusan terbuka. Gunakan template `12-agent-kickoff.md`.
