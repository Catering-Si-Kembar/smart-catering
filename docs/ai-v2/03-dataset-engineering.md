# 03 — Intent dataset engineering & provenance

## Aset baseline yang tersedia

`assets/smart_catering_intent_dataset_v1.zip` memuat `intent_dataset.csv`, train/validation/test CSV, `dataset_summary.json`, `scenarios.txt`, `build_dataset.py`, dan README. Pemeriksaan ulang CSV saat paket ini dibuat: 3.000 baris, 6 kelas × 500, 2.400 train + 300 validation + 300 test, 300 group_id, tidak ada group_id lintas split, 3.000 teks unik setelah normalisasi dasar. Seluruh source = synthetic. Menurut README generator, 600 utterance dasar dan 2.400 variasi rule-based dari 300 kelompok. **Belum ada data Kaggle/HF/AI-02 lama/UMKM yang diimpor ke v1.** Bukan 3.000 skenario independen; risiko pola template lintas grup dan label noise masih ada.

## Strategi hybrid untuk versi berikutnya

| Sumber                                       | Penggunaan                                                 | Batasan                                                    |
| -------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------- |
| Legacy AI-02                                 | Relabel relevant ke kelas domain; tinjau OOD               | Audit data dan lineage aktual dahulu                       |
| Bitext Restaurants                           | Menu, catering order, order issue, complaint, payment      | Periksa label aktual, lisensi, terjemahan/adaptasi         |
| Bitext Customer Support (Kaggle)             | Pelengkap pola order, invoice, complaint                   | Tidak semua domain relevan                                 |
| Amazon MASSIVE (HF, Indonesia jika tersedia) | Sapaan/OOD dan variasi bahasa                              | Cek locale dan split; bukan dataset operasional katering   |
| Primer UMKM                                  | FAQ, chat pelanggan/staf, keluhan, bahasa asli             | Izin, minimisasi PII, anonimisasi, review manusia          |
| Synthetic domain                             | Isi kekurangan kelas internal, hard negatives, short turns | Berdasarkan KB/SOP yang sah; tidak klaim fakta menu aktual |

Link dan sumber ada di `references/SOURCES.md`. Belum ada verifikasi akses/lisensi dataset publik pada turn pembuatan dokumen ini. Sebelum download, adaptasi, publikasi atau redistribusi: baca dataset card, terms, attribution, restriction dan versi. Simpan hash, versi, ID asal, transformasi dan reviewer. Terjemahan/parafrasa tetap satu keluarga dengan data asal. Jika tidak dapat mengunduh, catat kegagalan dan jangan isi provenance fiktif.

Target awal 3.000 baris berkualitas; extended 6.000 hanya bila menambah skenario independen. Target awal per kelas 500, extended 1.000 (usulan, bukan syarat Asah). Komposisi sumber ditentukan ketersediaan, bukan kuota wajib. Utamakan data nyata yang diizinkan; khusus `business_operations`, wawancara owner/staf atau buat skenario sesuai KPI/produksi aktual. Jangan melatih dari data pribadi/secret atau mengunggah percakapan privat ke layanan generatif eksternal tanpa persetujuan.

## Schema

Kolom baseline: `id,text,intent,audience,source,group_id,variant,split,expected_route`. Tambahan usulan: `source_reference,source_record_id,license,context,annotation_status,reviewer_id,ambiguity_flag,dataset_version` (reviewer ID pseudonim bila diperlukan). Gunakan `source` = synthetic, legacy, public_adapted, primary. `text` adalah X utama; `intent` adalah y. Kolom lain metadata; jangan memasukkan label route/audience/source/variant/split sebagai fitur. Jika melatih context-aware model, definisikan transformasi konteks yang juga tersedia pada inference dan uji terpisah dari baseline text-only.

## Pipeline reproducible

1. Inventaris sumber dan izin; simpan raw snapshot terpisah, bukan overwrite raw. Simpan manifest SHA256, version, origin, license, transform.
2. Pilih record, hapus PII, adaptasi bahasa, relabel berdasarkan `02-intent-taxonomy-router.md`. Mapping label publik adalah kandidat, harus direview. Misal order_catering → transaction; file_complaint → complaint; check_menu → product_inquiry jika label tersebut benar-benar ada dan contoh cocok.
3. Buat skenario tambahan per intent dengan variasi natural: slang WA, typo realistis, singkatan, negasi, code switching, hard negative, pertanyaan pendek, multi-turn, multi-intent. Jangan hanya mengganti nominal/nama menu atau sapaan. Simpan generator, prompt, model/versi, seed jika tersedia.
4. Audit schema, missing value, label validity, conflicting labels, exact duplicate (normalisasi Unicode/case/whitespace), near-duplicate (n-gram similarity/semantic clustering), data PII, distribusi kelas/sumber/audience dan kelompok. Review manusia dengan sampling per kelas/sumber serta seluruh konflik/ambiguity. Adjudication sebelum split.
5. Group-aware split 80/10/10 sejauh memungkinkan, kelompokkan source record, terjemahan, parafrasa, template dan skenario yang sangat mirip. Cek cross-source duplicates. Jangan pecah grup untuk mengejar persentase sempurna. Jika memulai baseline v1, pertahankan test yang sudah terkunci atau buat versi baru dan jelaskan perubahan; jangan tuning pada test lama lalu menyebutnya independen.
6. Fit preprocessing/TF-IDF hanya pada train. Training CV group-aware; threshold pada validation. Final test hanya evaluasi setelah freeze. Jangan generate ulang test untuk memperbaiki skor.
7. Buat challenge set minimal 120 pertanyaan baru (20 per kelas sebagai target), ditulis/diperiksa manusia tanpa template train. Tambah multi-turn dan OOD minimal 10, hard negatives dan data primer holdout bila tersedia. Pisahkan challenge set dari few-shot dan tuning.
8. Simpan hasil validasi, split statistics dan dataset card; data raw berizin/privat tidak otomatis di-commit. Gunakan approved storage dan redaksi.

## Prompt bantu generasi (bukan pengganti reviewer)

> Susun skenario percakapan Indonesia untuk UMKM katering berdasarkan label guideline yang diberikan. Buat contoh intent yang beragam secara semantik, bukan sekadar parafrasa. Sertakan hard negatives, pertanyaan informal WA, negasi, follow-up dengan konteks, dan skenario internal. Jangan membuat data pelanggan asli atau klaim katalog yang tidak tersedia. Keluarkan JSONL dengan text, intent, audience, group_id, context, source=synthetic dan alasan label untuk review. Jangan mengubah label setelah melihat hasil test. Flag contoh ambigu.

## Deliverables / quality gate

`raw_manifest`, `annotation_guideline`, `processed_dataset`, `train.csv`, `validation.csv`, `test.csv`, `challenge_test.csv`, generation/adaptation/validation scripts, distribution report, dataset card/README, license notes dan review record. Gate: seluruh label valid, tidak ada exact duplicate lintas split, tidak ada group overlap, semua source dapat ditelusuri, konflik label diselesaikan, PII diminimalkan, test dikunci. Near-duplicate dan representativeness dilaporkan, bukan dianggap otomatis lulus. Data Science bertanggung jawab validasi sumber/label bersama AI engineer. Lihat `04-model-training-serving.md`.
