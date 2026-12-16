# Dataset Intent V2: Smart Catering (AI-09)

Dataset klasifikasi intent 6 kelas untuk router V2 (`AI-10` / M2). Versi `2.2.0`, seed split `42`. Data ini **bukan** catatan percakapan pelanggan nyata.

## Isi folder

| File                                 | Isi                                                                                                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `train.csv`                          | 3.193 baris, 716 grup                                                                                                  |
| `validation.csv`                     | 396 baris, 92 grup                                                                                                     |
| `test.csv`                           | 386 baris, 89 grup (grup test v1 tetap terkunci di test)                                                               |
| `challenge_test.csv`                 | Challenge **v2** (beku): 120 prompt, 19–21 per kelas, terpisah dari seluruh split dan v1                               |
| `archive/challenge_test_v1_seen.csv` | Challenge v1 yang sudah "terlihat". Hanya untuk diagnosis, bukan acuan skor                                            |
| `raw_manifest.json`                  | Provenance, lisensi, SHA256 sumber, dan SHA256 output (dibuat otomatis)                                                |
| `quality_report.json`                | Distribusi, duplikat yang dibuang, audit template v1, near-duplicate (dibuat otomatis)                                 |
| `annotation_guideline.md`            | Definisi label, aturan batas, negasi, `ambiguity_flag`                                                                 |
| `sources/legacy_relabel.csv`         | Peta relabel 481 baris legacy AI-02 ke 6 intent                                                                        |
| `sources/supplement_v2.csv`          | Sapaan pendek dan follow-up dengan konteks (pola PR #99/#100)                                                          |
| `sources/supplement_v2_1.csv`        | Data train tambahan v2.1 dari analisis error validation (keluhan natural, frasa pendek, sapaan Inggris, hard negative) |

## Reproduksi

```bash
# validasi file yang ter-commit (tanpa data mentah): dijalankan juga di CI
python scripts/intent_data/build_and_validate.py validate

# build ulang: perlu MASSIVE id-ID di data/raw/massive/id-ID.jsonl (git-ignored)
curl -LO https://amazon-massive-nlu-dataset.s3.amazonaws.com/amazon-massive-dataset-1.1.tar.gz
tar -xzf amazon-massive-dataset-1.1.tar.gz 1.1/data/id-ID.jsonl
mkdir -p data/raw/massive && mv 1.1/data/id-ID.jsonl data/raw/massive/
python scripts/intent_data/build_and_validate.py build
```

Skrip hanya memakai standard library Python. Build bersifat deterministik: input yang sama menghasilkan hash yang sama. Bila hash di `raw_manifest.json` berbeda dari file, `validate` gagal. Ini mencegah split atau challenge set berubah diam-diam.

`validate --require-frozen` adalah gate rilis: juga gagal bila challenge set belum `human_reviewed` dan `frozen`. CI menjalankan gate ini untuk PR yang sudah bukan Draft dan untuk push ke `dev`/`ai-v2`, sehingga dataset dengan challenge yang belum beku tidak bisa di-merge.

## Skema

`id,text,intent,audience,source,group_id,variant,split,expected_route,source_reference,source_record_id,license,context,annotation_status,reviewer_id,ambiguity_flag,dataset_version`

- **X = `text`, y = `intent`.** Kolom lain adalah metadata. Jangan memakai `audience`, `source`, `group_id`, `variant`, `split`, atau `expected_route` sebagai fitur.
- `context` hanya terisi pada follow-up. Model text-only harus mengeluarkan baris ini atau memakai transformasi konteks yang sama saat inference.
- `context` dan `reviewer_id` opsional. Kolom lain wajib terisi, dan `reviewer_id` wajib bila `annotation_status=human_reviewed`.

## Versi 2.2

Versi 2.2 tidak menambah baris. Isinya hasil review manusia (@NanCyfeuy) atas relabel legacy:

- **77 baris direview**, termasuk seluruh 73 baris yang tadinya ber-flag ambigu. Review dilakukan per pola (16 pola): reviewer menyetujui satu keputusan untuk setiap pola. Rekomendasi label per pola disusun dengan bantuan AI. Aturan hasilnya ada di `annotation_guideline.md` §3.
- **24 label dan 68 flag berubah.** Sisa baris legacy yang masih ber-flag: 11.
- **404 baris legacy lain belum direview** dan tetap berstatus `ai_draft_relabel`.
- **Split tidak berubah.** Pembagian legacy memakai `draft_intent` (label sebelum review), sehingga tidak ada baris yang berpindah split. Ke-24 label yang berubah semuanya ada di train.

## Versi 2.1

Dataset v2.1 menambah 227 baris dari `sources/supplement_v2_1.csv`. Kalimat-kalimat ini ditulis **setelah** challenge v2 dibekukan (`a1f1a46`).

- **Asal kategori:** analisis error `intent_v2.0.0` di validation dan guideline, bukan dari challenge. Kategorinya:
  - keluhan natural tanpa kata "komplain" (kualitas, kebersihan, kesehatan, jumlah, telat, kurir, kemasan, tagihan);
  - sinonim pemesanan (booking, PO, checkout);
  - status bayar yang dibedakan dari keluhan;
  - pertanyaan staf yang informal;
  - sapaan bahasa Inggris;
  - hard negative OOD.
- **Split v2.0 tidak berubah.** Build membagi split bertahap (`group_and_split`): baris v2.0 dibagi persis seperti sebelumnya, dan di v2.1 semua 3.748 barisnya identik byte-per-byte, termasuk `dataset_version=2.0.0`. Kolom `dataset_version` mencatat versi saat baris masuk, jadi tidak berubah di v2.2 walau 77 baris legacy diperbarui label, flag, atau status review-nya. Baris v2.1 yang mirip baris lama (Jaccard ≥ 0,75) ikut grup dan split baris lama itu. Sisanya dibagi ~80/10/10 di antara baris v2.1 sendiri.
- **Kebocoran:** 0 prompt challenge v2 atau v1 punya tetangga dengan Jaccard ≥ 0,5 di split mana pun, dan 0 pasangan near-duplicate berlabel beda.
- **Keterbatasan:** penulis supplement sama dengan penulis challenge v2. Lihat bagian Keterbatasan.

## Komposisi sumber

| Sumber                                  | `source`         | Baris (setelah dedup) | Lisensi                    | Status label                                |
| --------------------------------------- | ---------------- | --------------------: | -------------------------- | ------------------------------------------- |
| Intent dataset v1 (`docs/ai-v2/assets`) | `synthetic`      |                 3.000 | internal-synthetic         | `generated_label` (dibuat dengan ChatGPT)   |
| Legacy AI-02 relevance                  | `legacy`         |                   481 | internal-synthetic         | 77 `human_reviewed`, 404 `ai_draft_relabel` |
| Amazon MASSIVE 1.1 `id-ID` (subset)     | `public_adapted` |                   231 | CC BY 4.0, atribusi Amazon | `source_label_mapped`                       |
| Supplement sapaan/follow-up             | `synthetic`      |                    36 | internal-synthetic         | `generated_label`                           |
| Supplement v2.1 (target error)          | `synthetic`      |                   227 | internal-synthetic         | `human_reviewed` (NanCyfeuy)                |

Distribusi intent (train / validation / test):

| Intent                | Train | Val | Test |
| --------------------- | ----: | --: | ---: |
| `product_inquiry`     |   550 |  67 |   65 |
| `transaction`         |   535 |  66 |   64 |
| `complaint`           |   458 |  57 |   57 |
| `business_operations` |   441 |  55 |   55 |
| `other`               |   466 |  58 |   52 |
| `out_of_domain`       |   743 |  93 |   93 |

Kelas **tidak** seimbang sempurna (`out_of_domain` paling banyak karena MASSIVE dan legacy OOD). Untuk M2, gunakan `class_weight`, laporkan macro-F1, dan laporkan recall per kelas.

### Kandidat publik yang tidak diimpor

Rincian ada di `raw_manifest.json`. Ketersediaan dan lisensi dicek di Hugging Face pada 15 Des 2026.

- **Bitext Restaurants** dan **Bitext Customer Support** (CDLA-Sharing-1.0): tersedia, tetapi berbahasa Inggris. Butuh adaptasi ke Bahasa Indonesia dan review label, dan lisensi share-alike berlaku pada turunannya. Ditunda.
- **IndoCamRest** (CC BY-SA 4.0): isinya dialog pencarian restoran, bukan order katering. Datanya hanya bisa diambil lewat loader remote-code, dan lisensinya share-alike. Tidak dipakai.
- Data primer UMKM: belum ada. Data primer tidak boleh di-commit ke `data/raw/`.

## Proses build

1. **v1** diimpor apa adanya. `group_id` dan `split` asli dipertahankan, termasuk test v1 yang terkunci.
2. **Legacy** diberi label dari `sources/legacy_relabel.csv`. Hasilnya: 155 `product_inquiry`, 129 `transaction`, 19 `business_operations`, 2 `other`, 176 `out_of_domain`, dan 11 baris ber-flag ambigu. File legacy asli tidak diubah (hash dicek oleh test), sehingga model V1 tetap reproducible.
3. **MASSIVE**: 4 utterance per intent dari skenario non-katering menjadi `out_of_domain`, dan `general_greet` menjadi `other`. Kata pemicu "olly" dibuang, begitu juga baris yang menyebut makanan, pemesanan, atau pembayaran. Skenario `takeaway` dan `cooking` tidak dipakai.
4. Duplikat persis setelah normalisasi (NFKC, casefold, tanda baca, spasi) terhadap v1 atau challenge set dibuang. Ada 1 baris (`mas-1921`, "selamat malam").
5. **Pengelompokan**:
   - Baris baru yang inti katanya identik atau mirip (Jaccard ≥ 0,75) dengan baris v1 masuk ke grup v1 itu dan ikut split-nya. Contohnya, 27 sapaan pendek bergabung ke `G05-001` (train).
   - Legacy dikelompokkan per kategori dan dua kata pembuka (misal `LEG-harga_porsi-berapa-harga`), supaya template yang sama tidak menyebar ke beberapa split.
   - Teks pendek (< 3 token inti) hanya digabung bila identik.
6. **Split group-aware** ~80/10/10 per intent mayoritas grup, dengan urutan hash ber-seed. Grup tidak pernah dipecah.

## Quality gate (otomatis, CI)

| Gate                                                           | Hasil 2.0.0  |
| -------------------------------------------------------------- | ------------ |
| Label valid (6 kelas) dan `expected_route` sesuai              | 0 error      |
| Missing value pada kolom wajib                                 | 0            |
| Exact duplicate lintas split dan challenge (pasca normalisasi) | 0            |
| `group_id` overlap antar split dan challenge                   | 0            |
| Pola PII (HP, email, NIK, alamat jalan, URL)                   | 0            |
| Hash output sama dengan `raw_manifest.json`                    | lulus        |
| Challenge ≥ 120 baris, ≥ 10 OOD, 6 kelas                       | 120 / 20 / 6 |

Laporan near-duplicate (Jaccard token inti ≥ 0,8, tanpa kata sapaan atau pengisi):

- 0 pasangan lintas split.
- 0 pasangan near-duplicate dengan label berbeda.
- Challenge v2 vs seluruh split dan vs challenge v1: 0 prompt dengan Jaccard ≥ 0,5 (`challenge_vs_splits` dan `challenge_vs_seen_v1` di `quality_report.json`).

## Keterbatasan (baca sebelum melaporkan skor)

- **Template v1.** Setiap grup v1 terdiri dari 2 kalimat dasar × 5 template permukaan ("Kak, …", "… ya min", versi singkatan). Template yang sama dipakai di semua split. Gate near-duplicate tidak menangkap kemiripan semantik, jadi skor test v1 cenderung terlalu optimistis. Laporkan skor `challenge_test.csv` berdampingan dengan skor test.
- **Sebagian besar data sintetis.** Data berasal dari generator, dan hanya subset MASSIVE yang ditulis manusia (data publik, bukan domain katering). Belum ada data primer UMKM. Distribusi kelas tidak mencerminkan distribusi produksi.
- **Sebagian besar label legacy masih draft.** Relabel dibuat dengan aturan kategori oleh asisten AI. Seluruh baris ber-flag sudah direview, tetapi 404 baris tanpa flag belum dibaca satu per satu oleh manusia. Hasil review dicatat per baris di `sources/legacy_relabel.csv` (`annotation_status=human_reviewed` dan `reviewer_id`). Build meneruskan status itu ke split, dan `raw_manifest.json` (`review_status`) merangkum progresnya.
- **Challenge v1 sudah "terlihat".** v1 dibekukan setelah direview manusia, lalu dipakai mengevaluasi `intent_v2.0.0` (macro-F1 0,779). Kesalahan model pada set itu sempat dianalisis, sehingga skor apa pun di v1 tidak lagi independen. File dipindah ke `archive/` tanpa diubah (hash tetap tercatat). Set ini tidak boleh dipakai untuk tuning atau sebagai sumber data, dan teksnya diblokir dari seluruh split.
- **Challenge v2 ditulis oleh pihak yang sama dengan penyusun data sintetis.** Cakupan sub-topik per kelas ditetapkan dari guideline sebelum penulisan, model tidak dijalankan pada set ini sebelum beku, dan kemiripan leksikal terhadap semua split dan v1 di bawah 0,5. Meski begitu, kesamaan gaya penulis tetap mungkin membuat skor optimistis. Validasi dengan chat nyata (pilot) tetap diperlukan.
- **Challenge v2 sudah beku.** Ke-120 baris direview manusia (`human_reviewed`, reviewer `NanCyfeuy`), dan `raw_manifest.json` mencatat `frozen: true`. Reviewer memindahkan satu prompt kebijakan pembatalan ("Kalau batal H-1 uangnya balik nggak?") dari `product_inquiry` ke `transaction`, sehingga distribusinya 19 `product_inquiry` dan 21 `transaction`. Jumlahnya sengaja tidak diseimbangkan ulang dengan prompt baru yang belum direview. Gunakan macro-F1 dan metrik per kelas.
- **Urutan v2.** Challenge v2 dibekukan **sebelum** data train tambahan v2.1 ditulis. Urutan ini bisa dicek di riwayat git.
- **Supplement v2.1 dan challenge v2 ditulis oleh penulis yang sama.** Untuk menekan bias:
  - kategori supplement diambil dari error validation, bukan dari challenge;
  - parafrase langsung dari kalimat challenge sengaja dihindari;
  - gate leksikal (Jaccard < 0,5) memastikan tidak ada kemiripan permukaan.

  Kesamaan gaya penulis tetap tidak bisa dihilangkan sepenuhnya. Skor challenge v2 sebaiknya dibaca sebagai batas atas yang optimistis, dan validasi dengan chat nyata tetap diperlukan.

- **Validation v2.1 ≠ validation v2.0.** Validation v2.1 berisi 25 baris supplement baru. Untuk membandingkan model v2.0 dan v2.1 secara adil, laporkan juga metrik pada subset baris `dataset_version=2.0.0`.
- **Follow-up.** Hanya 10 baris supplement memuat konteks (4 follow-up lain sengaja tanpa konteks). Evaluasi multi-turn tetap memakai skenario E2E (M8).
- **Atribusi MASSIVE.** FitzGerald et al., 2022, _MASSIVE: A 1M-Example Multilingual Natural Language Understanding Dataset with 51 Typologically-Diverse Languages_. Lisensi CC BY 4.0, © Amazon.com Inc. or its affiliates. Baris turunannya tetap berlisensi CC BY 4.0.
