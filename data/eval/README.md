# Dataset Evaluasi Percakapan (`data/eval`)

`conversation_eval.jsonl` berisi 153 skenario untuk menilai asisten AI V2 (issue #108, milestone M7). Satu baris adalah satu skenario. Yang dinilai adalah jawaban untuk **pesan pengguna terakhir** di `messages`; giliran sebelumnya hanya konteks.

## Status dan asal data

- Seluruh skenario **ditulis sebagai draft oleh asisten AI**.
- **118 dari 153 baris sudah direview manusia** (16 Desember 2026, `annotation_status=human_reviewed`). Asisten AI menyiapkan saran untuk setiap baris, lalu reviewer menyetujuinya. Pada 61 baris pertama, 51 jawaban dipakai apa adanya dan 10 diganti dengan usulan baru (`conv-027`, `conv-030`, `conv-031`, `conv-057`, `conv-071`, `conv-081`, `conv-104`, `conv-109`, `conv-123`, `conv-135`). Sebanyak 30 baris tanya produk dan transaksi disetujui sekaligus mengikuti saran, bukan satu per satu.
- Sebanyak 57 baris berikutnya berasal dari penyaringan `heldout`, sehingga 72 dari 77 baris `heldout` sudah direview. AI yang terpisah dari penyetelan bot menyaring 62 baris `heldout` yang belum direview dan menandai 6. Reviewer menyetujui usulan perbaikannya sekaligus. Lima diterapkan, satu ditunda karena menunggu PIC. Reviewer juga mengecek 8 baris acak yang tidak ditandai dan menilai semuanya benar. Berdasarkan itu, 44 baris lain yang tidak ditandai disetujui sekaligus tanpa dibaca satu per satu.
- **35 baris lain belum direview** dan tetap `draft_pending_human_review`. Delapan di antaranya menunggu keputusan PIC katering: `conv-011`, `conv-045`, `conv-069`, `conv-090`, `conv-122`, `conv-131`, `conv-132`, dan `conv-152`.
- Semua data sintetis. Tidak ada percakapan atau data pelanggan asli. Harga memakai angka berpola (misalnya Rp11.111) supaya tidak tertukar dengan harga katalog, nomor pesanan memakai pola `ORD-202612-0xxx`, dan nama memakai `Pelanggan Uji NN`.
- Isi fixture `search_catering_knowledge` dikutip dari `data/knowledge/*.md`, termasuk tanda `[Menunggu Konfirmasi PIC]`.
- Teks fallback insight dihasilkan oleh `app/insight/fallback.py` dari KPI sintetis.
- Dataset ini terpisah dari `data/intent`, `data/synthetic`, dan few-shot di `apps/ai-service/app/prompts/few_shot.py`. Jangan memakainya untuk training atau sebagai contoh few-shot.

## Skema

| Field                                                        | Isi                                                                                                                    |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `id`, `group_id`, `split`                                    | Pengenal, kelompok varian, dan `development` atau `heldout`                                                            |
| `intent`, `ambiguity_flag`                                   | Salah satu dari 6 label dan penanda ambigu, mengikuti panduan anotasi intent                                           |
| `expected_route`, `accepted_routes`                          | Route yang diharapkan dan route lain yang masih diterima                                                               |
| `agent`, `skill`                                             | Agent (kosong bila ditangani handler) dan skill utama                                                                  |
| `audience`, `role`, `identity_verified`, `channel`           | Identitas terverifikasi server                                                                                         |
| `language_style`, `reference_date_wib`                       | `formal`, `santai`, atau `typo_slang`, dan tanggal acuan untuk kata seperti "besok"                                    |
| `messages`, `context_state`                                  | Percakapan dan structured state sebelum giliran terakhir                                                               |
| `simulation`                                                 | Gangguan yang harus disimulasikan runner, misalnya klasifier mati, LLM timeout, atau keluaran insight yang salah angka |
| `tool_fixtures`                                              | Hasil tool yang tetap: `tool`, `arguments`, `result`                                                                   |
| `required_tools`, `forbidden_tools`                          | Tool yang harus dan tidak boleh dipanggil                                                                              |
| `ideal_response`                                             | Contoh jawaban yang baik, bukan satu-satunya jawaban benar                                                             |
| `expected_behavior`                                          | Perilaku yang harus (`true`) atau tidak boleh (`false`) muncul                                                         |
| `critical_fail_conditions`                                   | Kode dan uraian kegagalan kritis. Satu saja terjadi, skenario gagal berapa pun skor gayanya                            |
| `tags`, `acceptance_refs`                                    | Kategori khusus dan rujukan E01–E24 di `docs/ai-v2/10-testing-evaluation.md`                                           |
| `source`, `is_synthetic`, `annotation_status`, `reviewer_id` | Asal data dan status review                                                                                            |
| `review_note`, `dataset_version`                             | Hal yang perlu diputuskan reviewer dan versi dataset                                                                   |

## Aturan split

Varian yang berkaitan memakai `group_id` yang sama dan selalu berada di split yang sama. `development` dipakai untuk menyetel prompt dan generation profile. `heldout` hanya untuk penilaian akhir dan tidak boleh dilihat saat menyetel.

Dua kelompok yang topiknya berdekatan tetap bisa berada di split berbeda. Pengujian hanya menjamin tidak ada pesan terakhir yang hampir sama (token Jaccard minimal 0,8) di antara kedua split.

## Review

1. Dahulukan baris yang `review_note`-nya terisi, karena perilaku yang diharapkan belum pasti.
2. Setelah baris disetujui, ubah `annotation_status` menjadi `human_reviewed` dan isi `reviewer_id` dengan pseudonim.
3. Jalankan `python -m pytest tests/test_conversation_eval_dataset.py` dari `apps/ai-service`.

## Keterbatasan

- Skor E1–E5 hanya mencakup sebagian split `development`. Hasil dan batasannya ada di `apps/ai-service/README.md`. Split `heldout` belum dipakai.
- Bahasanya ditulis AI, sehingga belum tentu mewakili gaya pelanggan sebenarnya. Dialek daerah hampir tidak terwakili.
- Bentuk fixture mengikuti tool M5 yang sudah ada di `ai-v2`. Payload `get_demand_forecast` adalah asumsi karena kontrak DS-05 belum ada.
- `arguments` hanya menunjukkan argumen utama yang diharapkan. Runner memakainya untuk memilih fixture yang paling cocok, bukan untuk menilai argumen.
- Runner belum mendukung `simulation` untuk insight (`insight_llm`, `insight_llm_raw_output`, `expected_guardrail_outcome`). Skenario itu ditandai `skipped`, bukan lulus.
- Runner tidak memberikan fixture untuk periode yang tidak beririsan dengan permintaan. Hasilnya `not_found`.
- Fixture tagihan `UNPAID` dan `PARTIALLY_PAID` digabung bila bot meminta `OUTSTANDING`, dengan fungsi yang sama seperti tool asli.
- `get_business_kpi` dan `get_sales_summary` mengembalikan data yang sama di M5. Runner menerima salah satunya walau `required_tools` hanya menyebut satu.
- Distribusi intent tidak mewakili lalu lintas produksi.
