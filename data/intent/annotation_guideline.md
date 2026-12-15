# Panduan Anotasi Intent V2 (AI-09)

Panduan ini mengunci 6 label intent untuk classifier V2 (`AI-10`) dan menjadi acuan setiap anotator, reviewer, dan skrip relabel. Rujukan desain: `docs/ai-v2/02-intent-taxonomy-router.md` dan `docs/ai-v2/03-dataset-engineering.md`.

## 1. Label resmi

| Label                 | Definisi                                                                                                                      | Route               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `product_inquiry`     | Informasi umum menu, isi paket, harga satuan, bahan/alergen, halal, minimum order, kebijakan layanan yang dijawab dari KB/FAQ | `knowledge_agent`   |
| `transaction`         | Membuat/mengubah/membatalkan pesanan, estimasi total pesanan tertentu, status order, invoice, DP, pelunasan, cara bayar       | `transaction_agent` |
| `complaint`           | Melaporkan masalah produk/layanan/pembayaran yang sudah dialami, atau menindaklanjuti keluhan sendiri                         | `complaint_agent`   |
| `business_operations` | Jadwal produksi, kapasitas dapur, omzet, KPI, forecasting, SOP internal, agregasi pesanan/keluhan/piutang                     | `operations_agent`  |
| `other`               | Sapaan, terima kasih, penutup, identitas asisten, kontak/profil/lokasi/jam buka usaha, bantuan umum, follow-up tanpa konteks  | `general_handler`   |
| `out_of_domain`       | Di luar usaha katering, termasuk transaksi/keluhan/harga di domain lain                                                       | `rejection_handler` |

Dataset bersifat **single-label**. `clarification` dan `access_denied` adalah keputusan router, **bukan** label training.

## 2. Prinsip dasar

1. **Label tujuan komunikasi, bukan keyword.** Kata "harga", "jadwal", atau "invoice" bisa muncul di beberapa kelas.
2. **Label tidak bergantung pada role pengirim.** "Berapa omzet bulan ini?" tetap `business_operations` walau ditanyakan pelanggan; router yang menolak akses. Jangan menurunkan label menjadi `other` atau `out_of_domain` karena pengirimnya tidak berhak.
3. **Jangan mengubah gold label** berdasarkan prediksi model, hasil routing, atau skor test.
4. `audience` (internal/external/both) hanya metadata konteks pemakaian. Bukan label, bukan fitur model, bukan bukti otorisasi.

## 3. Aturan batas antar kelas

| Contoh pesan                                                  | Label                 | Alasan                                                           |
| ------------------------------------------------------------- | --------------------- | ---------------------------------------------------------------- |
| "Ada ayam lengkuas? Harga per box berapa?"                    | `product_inquiry`     | Katalog dan harga satuan umum                                    |
| "Kalau 150 box totalnya berapa?"                              | `transaction`         | Estimasi total untuk pesanan tertentu                            |
| "Berapa biaya prasmanan untuk 50 porsi?"                      | `transaction` + flag  | Total pesanan tertentu, tetapi bisa dibaca sebagai harga umum    |
| "Bisa bayar pakai QRIS?" / "DP-nya berapa persen?"            | `transaction`         | Cara bayar, DP, dan pelunasan mengikuti preseden v1              |
| "DP saya sudah masuk belum?"                                  | `transaction`         | Pengecekan status biasa                                          |
| "Saya sudah transfer tapi tagihan masih belum lunas"          | `complaint`           | Melaporkan masalah transaksi yang dialami                        |
| "Makanannya enak, tapi kemarin datang terlambat"              | `complaint`           | Ada masalah yang dilaporkan, walau sentimennya campuran          |
| "Ada keluhan pelanggan apa saja minggu ini?"                  | `business_operations` | Agregasi atau manajemen keluhan oleh staf                        |
| "Bagaimana SOP kebersihan dapur?"                             | `business_operations` | Kata SOP merujuk prosedur internal (preseden v1), tanpa flag     |
| "Apakah koki memakai sarung tangan dan masker?"               | `product_inquiry`     | Jaminan layanan yang dijawab dari KB, tanpa meminta SOP          |
| "Status pesanan ORD-xxxx sudah lunas?" (dari staf)            | `transaction`         | Status satu order tetap `transaction`; router mengatur akses     |
| "Jadwal masak pesanan ORD-xxxx bagaimana?"                    | `business_operations` | Jadwal produksi dapur                                            |
| "Alamat dapurnya di mana?" / "Jam berapa buka?"               | `other`               | Profil, kontak, dan lokasi usaha                                 |
| "Motor saya terlambat diservis"                               | `out_of_domain`       | Keluhan, tetapi bukan untuk katering                             |
| "Resep rendang yang empuk gimana?"                            | `out_of_domain`       | Hard negative: topik makanan, tetapi bukan layanan katering      |
| "Iya, yang tadi 100" (tanpa konteks)                          | `other` + flag        | Tidak boleh dipaksa ke label spesifik tanpa konteks              |
| "Iya, yang tadi 100" (konteks: asisten menanyakan jumlah box) | `transaction` + flag  | Label tujuan yang dapat disimpulkan; kolom `context` wajib diisi |

### Aturan batas dari review legacy (v2.2)

Aturan berikut diputuskan @NanCyfeuy saat mereview baris legacy yang paling ambigu. Kolom terakhir adalah nilai `ambiguity_flag`.

| Pola                                                                 | Contoh                                                                            | Label                 | Flag |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------- | ---: |
| Kebijakan batal, refund, atau ubah pesanan                           | "Bagaimana kebijakan pembatalan katering akibat bencana alam atau darurat?"       | `transaction`         |    0 |
| Opsi umum: bahan, rasa, kelengkapan, dokumen layanan                 | "Bisa request makanan katering tanpa bahan pengawet dan micin berlebih?"          | `product_inquiry`     |    0 |
| "Bisa pesan/order X?" dengan X sebuah menu atau paket                | "Bisa pesan paket snack box isi risoles mayo dan kue sus buah?"                   | `transaction`         |    0 |
| Minta layanan untuk jadwal, acara, atau jumlah tertentu              | "Bisa jadwalkan pengantaran katering sarapan pagi jam 6.30 WIB di hotel?"         | `transaction`         |    0 |
| Harga untuk jumlah porsi tertentu (bukan "per porsi")                | "Berapa biaya prasmanan untuk 50 porsi?"                                          | `transaction`         |    1 |
| "Tolong paket X" tanpa kata kerja yang jelas                         | "Tolong paket nasi box ekonomis untuk bakti sosial panti asuhan."                 | `product_inquiry`     |    1 |
| Ongkir dan biaya kirim secara umum                                   | "brp biaya ongkir kirim catering nasi box ke cimahi min"                          | `product_inquiry`     |    0 |
| Kapan dapur mulai memproduksi, tanpa nomor pesanan                   | "Kapan pesanan katering mulai diproduksi di dapur Catering Si Kembar?"            | `business_operations` |    1 |
| Pajak, tempo, dan denda telat bayar                                  | "Bisa terbitkan faktur pajak elektronik untuk pesanan katering perusahaan?"       | `transaction`         |    0 |
| Tester atau test food sebelum memesan                                | "Bagaimana tata cara penjadwalan test food menu katering sebelum pernikahan?"     | `product_inquiry`     |    0 |
| Kebijakan penggantian barang rusak, tanpa masalah yang sudah terjadi | "Bagaimana kebijakan penggantian jika ada kotak nasi yang rusak saat perjalanan?" | `product_inquiry`     |    0 |

Bila pelanggan **melaporkan masalah yang sudah dialami** ("refund saya belum masuk"), labelnya tetap `complaint`.

## 4. Negasi

- Kata negasi (`tidak`, `nggak`, `gak`, `ga`, `belum`, `bukan`, `tanpa`) **wajib dipertahankan** di teks dan dalam preprocessing. Jangan menghapusnya sebagai stopword.
- Negasi bisa mengubah intent. "Saya pesan tidak pedas, yang datang pedas semua" adalah `complaint`, sedangkan "Ada menu tidak pedas?" adalah `product_inquiry`.
- Normalisasi untuk mendeteksi duplikat hanya menyatukan Unicode, huruf besar/kecil, tanda baca, dan spasi. Kata negasi tidak pernah dibuang.

## 5. `ambiguity_flag`

Isi `ambiguity_flag=1` bila salah satu kondisi berikut berlaku:

- Dua label masuk akal dan tidak ada tujuan yang dominan. Contoh: harga untuk jumlah tertentu tanpa kata "total"; "Tolong paket X" yang bisa berarti minta info atau mulai pesan. Pola "Bisa pesan X?" dan kebijakan pembatalan **tidak** lagi diberi flag (lihat aturan batas di §3).
- Label hanya benar bila ada konteks percakapan (follow-up pendek). Isi kolom `context` dengan turn sebelumnya.
- Kalimat multi-intent. Pilih tujuan utama dan tulis alasannya di catatan review.

Baris dengan flag tetap memakai satu gold label. Saat evaluasi, laporkan metrik dengan dan tanpa baris ber-flag. Di produksi, kasus seperti ini diarahkan ke klarifikasi, bukan ke agent sensitif.

## 6. Follow-up dan konteks

- Follow-up tanpa konteks (`iya`, `lanjut`, `terus?`, `yang tadi gimana?`) diberi label `other` dengan flag 1. Router harus meminta klarifikasi.
- Follow-up dengan konteks diberi label tujuan yang dapat disimpulkan, dengan `context` terisi dan flag 1.
- Baseline M2 adalah model **text-only**. Keluarkan baris yang `context`-nya terisi dari training text-only, atau gunakan transformasi konteks yang sama pada saat inference.
- Pola sapaan atau terima kasih yang ditangani regex `is_greeting_message` (PR #99) diberi label `other`. Turn pendek yang ditangkap `is_conversational_followup` (PR #100) mengikuti aturan follow-up di atas.

## 7. Status anotasi

| `annotation_status`          | Arti                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------- |
| `generated_label`            | Label melekat saat data sintetis dibuat (v1, supplement). Belum direview manusia |
| `ai_draft_relabel`           | Relabel legacy oleh asisten AI dengan aturan kategori. Belum direview manusia    |
| `source_label_mapped`        | Dipetakan otomatis dari label sumber publik (MASSIVE)                            |
| `draft_pending_human_review` | Draft yang menunggu review manusia (challenge set)                               |
| `human_reviewed`             | Sudah direview manusia. `reviewer_id` (pseudonim) wajib diisi                    |

## 8. Alur review dan adjudikasi

1. Reviewer memeriksa sampel per kelas dan sumber, ditambah **seluruh** baris `ambiguity_flag=1` dan `ai_draft_relabel`.
2. Bila reviewer tidak setuju, ubah label di file sumber (`sources/legacy_relabel.csv`, `sources/supplement_v2.csv`, atau `challenge_test.csv`), tulis alasannya di PR, lalu jalankan build ulang. Di `legacy_relabel.csv`, kolom `draft_intent` menyimpan label sebelum review dan **jangan diubah**: kolom itu yang menentukan split, supaya koreksi label tidak memindahkan baris test ke train.
3. Disagreement yang belum disepakati diselesaikan oleh PIC DS sebelum split dikunci.
4. Challenge set dianggap beku (`frozen`) bila semua barisnya `human_reviewed` dan memiliki `reviewer_id`. Setelah itu hash-nya tercatat di `raw_manifest.json`, dan file ini tidak boleh diubah untuk mengejar skor.
