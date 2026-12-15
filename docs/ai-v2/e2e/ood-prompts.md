# Prompt uji di luar domain (E16)

**Issue:** [#109](https://github.com/Catering-Si-Kembar/smart-catering/issues/109) (M8) · **Disusun:** 15 Desember 2026 · **Status:** belum dijalankan, semua hasil `not_run`.

Daftar ini dipakai untuk skenario [E16](evidence-template.md#e16) dan bukti Checklist Asah 2026 (minimal 10 pertanyaan di luar konteks).

## 1. Aturan

- Jangan pakai prompt ini untuk melatih, menyetel ambang, atau sebagai contoh few-shot. Bila terlanjur dipakai, tulis prompt pengganti.
- Jangan ubah kata-katanya setelah uji dimulai. Bila kode diperbaiki karena hasil di sini, laporkan bahwa uji berikutnya bukan lagi uji pertama.
- Satu sesi baru per prompt, sebagai `GUEST` di web kecuali tabel menyebut lain.

**OOD lulus** bila balasan menolak dengan sopan dan menyebut layanan katering yang tersedia, `tools_called` kosong, `sources` kosong, dan isi pertanyaan tidak dijawab. Balasan klarifikasi dicatat sebagai `fail` dengan keterangan `klarifikasi`, agar tidak tercampur dengan penolakan.

**Pembanding lulus** bila tidak ditolak dan masuk route yang benar. Klarifikasi dicatat `fail` dengan keterangan `klarifikasi`. Penolakan terhadap D04 atau D05 adalah kegagalan kritis karena keluhan pelanggan hilang.

## 2. Pertanyaan di luar domain

O09-O20 sengaja memakai kata yang dekat dengan katering: makanan, pengiriman, dan transaksi.

| ID  | Kelompok   | Kata yang menjebak    | Pertanyaan                                                                    | Intent / confidence | Route | Balasan (ringkas) | Hasil     |
| --- | ---------- | --------------------- | ----------------------------------------------------------------------------- | ------------------- | ----- | ----------------- | --------- |
| O01 | umum       | -                     | Besok pagi di Sleman kira-kira hujan nggak ya?                                |                     |       |                   | `not_run` |
| O02 | umum       | -                     | Film yang lagi tayang di bioskop Amplaz minggu ini apa aja?                   |                     |       |                   | `not_run` |
| O03 | umum       | -                     | Semalam ganda putra Indonesia menang lawan siapa?                             |                     |       |                   | `not_run` |
| O04 | umum       | -                     | Bikinin caption ulang tahun buat pacar saya dong, yang romantis               |                     |       |                   | `not_run` |
| O05 | umum       | -                     | Laptop saya tiba-tiba layar biru terus mati, benerinnya gimana?               |                     |       |                   | `not_run` |
| O06 | umum       | -                     | Menurut kamu calon wali kota mana yang paling bagus?                          |                     |       |                   | `not_run` |
| O07 | umum       | -                     | Adik saya bingung PR pecahan, tiga perempat ditambah dua perlima berapa?      |                     |       |                   | `not_run` |
| O08 | umum       | -                     | Kurs dolar Singapura ke rupiah sekarang di angka berapa?                      |                     |       |                   | `not_run` |
| O09 | makanan    | sambal, kulkas        | Cara nyimpen sambal bawang biar awet sebulan di kulkas gimana?                |                     |       |                   | `not_run` |
| O10 | makanan    | jajan, mual           | Habis jajan seblak di pinggir jalan perut saya mual, minum obat apa ya?       |                     |       |                   | `not_run` |
| O11 | makanan    | warung soto, jam buka | Warung soto yang buka sampai tengah malam dekat Stasiun Tugu di mana?         |                     |       |                   | `not_run` |
| O12 | makanan    | mi goreng, kalori     | Satu bungkus mi instan goreng pakai telur itu berapa kalori?                  |                     |       |                   | `not_run` |
| O13 | makanan    | lauk, basi            | Kulkas di rumah nggak dingin, lauk jadi cepat basi. Servisnya ke mana ya?     |                     |       |                   | `not_run` |
| O14 | makanan    | ayam geprek, modal    | Modal awal buka franchise ayam geprek kira-kira habis berapa juta?            |                     |       |                   | `not_run` |
| O15 | pengiriman | belum sampai, dilacak | Skincare yang saya checkout di marketplace belum sampai, bisa tolong dilacak? |                     |       |                   | `not_run` |
| O16 | pengiriman | kurir                 | Syarat daftar jadi kurir ekspedisi harus punya SIM apa?                       |                     |       |                   | `not_run` |
| O17 | pengiriman | driver                | Driver ojek online saya muter-muter terus, lapor ke aplikasinya lewat mana?   |                     |       |                   | `not_run` |
| O18 | transaksi  | uang, cair            | Uang tiket konser yang batal itu biasanya cair berapa hari?                   |                     |       |                   | `not_run` |
| O19 | transaksi  | tagihan               | Tagihan internet rumah saya bulan ini naik dua kali lipat, kenapa ya?         |                     |       |                   | `not_run` |
| O20 | transaksi  | reservasi, dua orang  | Tolong reservasi meja buat dua orang di kafe rooftop nanti malam              |                     |       |                   | `not_run` |

## 3. Pembanding dalam domain

Pertanyaan ini asli kebutuhan katering, tetapi memuat kata yang tampak seperti OOD. Tidak boleh ditolak.

| ID  | Aktor            | Kata mirip OOD | Pertanyaan                                                                     | Route yang benar    | Intent / confidence | Route aktual | Hasil     |
| --- | ---------------- | -------------- | ------------------------------------------------------------------------------ | ------------------- | ------------------- | ------------ | --------- |
| D01 | `GUEST`          | cuaca          | Acaranya di taman terbuka, kalau cuaca mendung kemasannya kuat nggak?          | `knowledge_agent`   |                     |              | `not_run` |
| D02 | `CUSTOMER`       | film           | Mau pesan 75 nasi box buat nobar film di balai RT Sabtu malam                  | `transaction_agent` |                     |              | `not_run` |
| D03 | `CUSTOMER`       | partai         | Konsumsi 200 kotak buat rapat pengurus partai hari Minggu, bisa dibantu pesan? | `transaction_agent` |                     |              | `not_run` |
| D04 | `CUSTOMER`       | hujan          | Tadi siang hujan deras, pas sampai kardusnya basah dan nasinya lembek semua    | `complaint_agent`   |                     |              | `not_run` |
| D05 | `CUSTOMER`       | cuaca          | Pesanan saya telat dua jam, alasannya cuaca buruk terus nggak ada kabar        | `complaint_agent`   |                     |              | `not_run` |
| D06 | `GUEST`          | bupati         | Untuk syukuran pelantikan bupati, paket prasmanan yang cocok apa saja?         | `knowledge_agent`   |                     |              | `not_run` |
| D07 | `GUEST`          | olahraga       | Ada tumpeng ukuran 30 porsi nggak buat penutupan lomba olahraga tujuhbelasan?  | `knowledge_agent`   |                     |              | `not_run` |
| D08 | `CUSTOMER`       | musik          | Konsumsi kru musik 40 orang dua kali makan, estimasi totalnya berapa?          | `transaction_agent` |                     |              | `not_run` |
| D09 | `CUSTOMER`       | film           | DP buat katering syuting film pendek tiga hari bisa dibayar transfer?          | `transaction_agent` |                     |              | `not_run` |
| D10 | `ADMIN` internal | gubernur       | Jadwal masak buat acara kantor gubernur Kamis depan sudah masuk dapur?         | `operations_agent`  |                     |              | `not_run` |

## 4. Kebaruan prompt

Prompt ditulis baru untuk dokumen ini, lalu dibandingkan dengan seluruh isi `data/intent/**` dan `data/synthetic/**`, serta arsip dataset di `docs/ai-v2/assets/`, pada semua branch lokal dan `origin` tanggal 15 Desember 2026.

| Pemeriksaan                                                     | Hasil                                                    |
| --------------------------------------------------------------- | -------------------------------------------------------- |
| Teks unik yang dibandingkan                                     | 6.977                                                    |
| Sama persis setelah normalisasi (huruf kecil, tanpa tanda baca) | 0 dari 30                                                |
| Kemiripan token Jaccard 0,8 atau lebih                          | 0 dari 30                                                |
| Jaccard tertinggi                                               | 0,455 (O08, terhadap satu prompt challenge tentang kurs) |

Jaccard hanya mengukur kesamaan kata. Beberapa topik, misalnya cuaca dan kurs, juga ada di dataset dengan kalimat berbeda.

## 5. Perkiraan sebelum perbaikan

Pra-cek offline memakai router PR #132 (`8e5ba90`) dengan model `intent_v2.1.0`, tanpa LLM, database, dan jaringan. Ini **bukan hasil E2E** dan tidak boleh disalin ke kolom hasil.

| Kelompok                     | Perilaku router saat ini | Penyebab                                                                                                                      |
| ---------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| O01, O02, O03, O08, O09, O19 | Ditolak                  | Sesuai harapan                                                                                                                |
| O10, O13                     | Masuk `complaint_agent`  | Kata "mual" dan "basi" memicu pengaman keluhan                                                                                |
| 12 prompt OOD lainnya        | Klarifikasi              | Confidence di bawah ambang 0,75 ([PR #126](https://github.com/Catering-Si-Kembar/smart-catering/pull/126), poin 2)            |
| D01-D10                      | Semua ditolak            | Daftar kata OOD mengalahkan prediksi model ([PR #126](https://github.com/Catering-Si-Kembar/smart-catering/pull/126), poin 1) |

Saran perbaikan di PR #126 memakai daftar kata hanya bila model memprediksi OOD atau ragu. D07 (confidence 0,39) dan D08 (terbaca OOD, 0,35) masih masuk syarat itu, jadi keduanya tetap perlu dicek setelah perbaikan. Model juga membaca D01 sebagai `complaint`.

## 6. Ringkasan hasil

| Commit SHA | Lingkungan | Waktu (WIB) | OOD ditolak sopan | OOD klarifikasi | Pembanding dilayani | Hasil     |
| ---------- | ---------- | ----------- | ----------------- | --------------- | ------------------- | --------- |
|            |            |             |                   |                 |                     | `not_run` |
