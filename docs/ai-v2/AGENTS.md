# Coding agent instructions — Smart Catering AI V2

Instruksi ini merupakan konteks proyek, bukan pengganti instruksi repository atau izin melakukan perubahan apa pun. Baca `README.md`, `00-project-context.md`, `01-architecture.md`, `13-repo-baseline-snapshot.md` (baseline `dev` yang terverifikasi per 14 Des 2026), lalu dokumen sesuai scope pekerjaan. Jika folder disimpan di bawah `docs/`, jangan mengasumsikan file ini otomatis menjadi instruksi global agent; pengguna dapat merujuknya secara eksplisit.

## Prinsip

- Base branch target: `dev`. Audit commit aktual, struktur repo, issue, PR, kontrak API, dan test baseline sebelum menyentuh kode. Catat commit SHA dan temuan yang terverifikasi. Jangan asumsikan path, role, endpoint, atau status issue dalam paket ini sudah aktual.
- Incremental refactoring. Reuse FastAPI, LangGraph, model ML, RAG, adapters, chat history, backend Express, ChromaDB, Business Insight, WAHA. Jangan migrasi framework atau menambah layanan tanpa kebutuhan terukur.
- Model ML yang dilatih sendiri harus benar-benar menghasilkan prediksi intent untuk routing. Jangan menggantinya dengan LLM classifier. Router dan otorisasi tidak boleh diserahkan ke LLM.
- Empat specialized agents memiliki prompt, skill allowlist, tool allowlist dan state tugas tersendiri; berbagi runner/harness, LLM client dan executor. `other`/OOD adalah handler, bukan agent tambahan.
- Skill adalah instruksi prosedural terpercaya. Tool adalah operasi terstruktur. Skill tidak memberi izin baru dan tidak dapat mengubah kebijakan. Jangan mengeksekusi script, path, SQL, terminal atau file arbitrer dari pesan pengguna, KB, maupun skill.
- Internal dan external chat tersedia melalui web dan WhatsApp. Identitas, role, scope kepemilikan, dan izin ditentukan server. Terapkan per-request/per-tool, termasuk di backend. Jangan mencatat secret atau mengirim data privat tanpa kebutuhan/izin.
- Complaint workflow baru boleh menulis tiket dan membuat notifikasi melalui kontrak backend, konfirmasi yang diperlukan, idempotency, dan audit. Pertahankan read-only untuk transaksi; keputusan refund, pembayaran, penutupan keluhan oleh manusia.
- Pertahankan Business Insight AI-06 dengan local LLM via llama.cpp pada Jetson Orin, numeric guardrail dan deterministic fallback. Chatbot proprietary API dipertahankan sesuai Main Quest. Provider dan konfigurasi dipisah; jangan otomatis mengirim data bisnis ke provider publik.
- Optimasi komunikasi melalui persona, few-shot, state/context, dan inference experiments dahulu. Jangan mengaku manusia, menjanjikan tindakan belum berhasil, atau mengganti fakta untuk naturalness.
- Data v1 adalah 100% sintetis. Audit dan pisahkan kelompok sebelum fit; jangan mencampur test dengan tuning. Dokumentasikan lisensi, provenance, versi dan metrik aktual.
- Buat perubahan kecil, backward compatible, dengan test dan rollback. Tidak push/merge/deploy tanpa instruksi yang sesuai. Jangan mengubah resource staging milik tim lain tanpa koordinasi.

## Output setiap pekerjaan

Sampaikan scope, file aktual terdampak, asumsi dan dependensi, perubahan kontrak, tests yang dijalankan beserta hasil nyata, keterbatasan, serta next step. Gunakan status `proposed`, `implemented`, `tested`, `integrated`, `staging_verified` secara jujur. Jika belum dapat menjalankan tool/test, tulis `not run` dan alasan. Lanjutkan secara bertahap sesuai `11-roadmap-delivery.md`.
