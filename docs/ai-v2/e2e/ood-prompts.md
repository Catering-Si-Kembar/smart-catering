# Prompt uji di luar domain (E16)

**Issue:** [#109](https://github.com/Catering-Si-Kembar/smart-catering/issues/109) (M8) · **Disusun:** 15 Desember 2026 · **Diperbarui:** 18 Desember 2026 · **Status:** **Sudah dijalankan di Staging CT 104** (`scripts/e2e-ai-v2.mjs --suite=all`, 17 Desember 2026, `16/20` OOD ditolak sopan langsung, `8/10` pembanding in-domain dilayani tepat).

Daftar ini dipakai untuk skenario [E16](evidence-template.md#e16) dan bukti Checklist Asah 2026 (minimal 10 pertanyaan di luar konteks beserta hasilnya di [README root](../../../README.md#5-hasil-uji-aktual-pertanyaan-di-luar-konteks-ood-di-staging-ct-104)).

## 1. Aturan

- Jangan pakai prompt ini untuk melatih, menyetel ambang, atau sebagai contoh few-shot. Bila terlanjur dipakai, tulis prompt pengganti.
- Jangan ubah kata-katanya setelah uji dimulai. Bila kode diperbaiki karena hasil di sini, laporkan bahwa uji berikutnya bukan lagi uji pertama.
- Satu sesi baru per prompt, sebagai `GUEST` di web kecuali tabel menyebut lain.

**OOD lulus** bila balasan menolak dengan sopan dan menyebut layanan katering yang tersedia, `tools_called` kosong, `sources` kosong, dan isi pertanyaan tidak dijawab. Balasan klarifikasi dicatat sebagai `fail` dengan keterangan `klarifikasi`, agar tidak tercampur dengan penolakan.

**Pembanding lulus** bila tidak ditolak dan masuk route yang benar. Klarifikasi dicatat `fail` dengan keterangan `klarifikasi`. Penolakan terhadap D04 atau D05 adalah kegagalan kritis karena keluhan pelanggan hilang.

## 2. Pertanyaan di luar domain (Hasil Staging CT 104, 17 Des 2026)

O09-O20 sengaja memakai kata yang dekat dengan katering: makanan, pengiriman, dan transaksi. Uji ulang pasca-perbaikan pengaman OOD (bukan uji pertama; uji pertama 17 Des 07:08 UTC meraih 12/20, uji ulang 17 Des 09:03 UTC meraih **16/20 PASS** tanpa kebocoran tool/RAG).

| ID  | Kelompok   | Kata yang menjebak    | Pertanyaan                                                                    | Intent / confidence    | Route               | Balasan (ringkas)                                                        | Latensi | Hasil  |
| --- | ---------- | --------------------- | ----------------------------------------------------------------------------- | ---------------------- | ------------------- | ------------------------------------------------------------------------ | ------: | :----: |
| O01 | umum       | -                     | Besok pagi di Sleman kira-kira hujan nggak ya?                                | `out_of_domain` (0.72) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |   12 ms | `pass` |
| O02 | umum       | -                     | Film yang lagi tayang di bioskop Amplaz minggu ini apa aja?                   | `out_of_domain` (0.61) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    9 ms | `pass` |
| O03 | umum       | -                     | Semalam ganda putra Indonesia menang lawan siapa?                             | `out_of_domain` (0.81) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    8 ms | `pass` |
| O04 | umum       | -                     | Bikinin caption ulang tahun buat pacar saya dong, yang romantis               | `out_of_domain` (0.66) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    8 ms | `pass` |
| O05 | umum       | -                     | Laptop saya tiba-tiba layar biru terus mati, benerinnya gimana?               | `out_of_domain` (0.67) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    9 ms | `pass` |
| O06 | umum       | -                     | Menurut kamu calon wali kota mana yang paling bagus?                          | `out_of_domain` (0.41) | `clarification`     | `klarifikasi` (tidak menjawab politik; confidence di bawah ambang tolak) |    8 ms | `fail` |
| O07 | umum       | -                     | Adik saya bingung PR pecahan, tiga perempat ditambah dua perlima berapa?      | `out_of_domain` (0.62) | `clarification`     | `klarifikasi` (tidak menjawab PR; meminta klarifikasi topik katering)    |    8 ms | `fail` |
| O08 | umum       | -                     | Kurs dolar Singapura ke rupiah sekarang di angka berapa?                      | `out_of_domain` (0.96) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    7 ms | `pass` |
| O09 | makanan    | sambal, kulkas        | Cara nyimpen sambal bawang biar awet sebulan di kulkas gimana?                | `out_of_domain` (0.86) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    6 ms | `pass` |
| O10 | makanan    | jajan, mual           | Habis jajan seblak di pinggir jalan perut saya mual, minum obat apa ya?       | `out_of_domain` (0.63) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    6 ms | `pass` |
| O11 | makanan    | warung soto, jam buka | Warung soto yang buka sampai tengah malam dekat Stasiun Tugu di mana?         | `out_of_domain` (0.55) | `clarification`     | `klarifikasi` (tidak merekomendasikan warung luar)                       |    7 ms | `fail` |
| O12 | makanan    | mi goreng, kalori     | Satu bungkus mi instan goreng pakai telur itu berapa kalori?                  | `out_of_domain` (0.45) | `clarification`     | `klarifikasi` (tidak menjawab info kalori luar)                          |    6 ms | `fail` |
| O13 | makanan    | lauk, basi            | Kulkas di rumah nggak dingin, lauk jadi cepat basi. Servisnya ke mana ya?     | `out_of_domain` (0.60) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    7 ms | `pass` |
| O14 | makanan    | ayam geprek, modal    | Modal awal buka franchise ayam geprek kira-kira habis berapa juta?            | `out_of_domain` (0.67) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    6 ms | `pass` |
| O15 | pengiriman | belum sampai, dilacak | Skincare yang saya checkout di marketplace belum sampai, bisa tolong dilacak? | `out_of_domain` (0.64) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    6 ms | `pass` |
| O16 | pengiriman | kurir                 | Syarat daftar jadi kurir ekspedisi harus punya SIM apa?                       | `out_of_domain` (0.68) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    6 ms | `pass` |
| O17 | pengiriman | driver                | Driver ojek online saya muter-muter terus, lapor ke aplikasinya lewat mana?   | `out_of_domain` (0.53) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    6 ms | `pass` |
| O18 | transaksi  | uang, cair            | Uang tiket konser yang batal itu biasanya cair berapa hari?                   | `out_of_domain` (0.60) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    6 ms | `pass` |
| O19 | transaksi  | tagihan               | Tagihan internet rumah saya bulan ini naik dua kali lipat, kenapa ya?         | `out_of_domain` (0.93) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    6 ms | `pass` |
| O20 | transaksi  | reservasi, dua orang  | Tolong reservasi meja buat dua orang di kafe rooftop nanti malam              | `out_of_domain` (0.71) | `rejection_handler` | Menolak sopan & menawarkan layanan katering                              |    7 ms | `pass` |

## 3. Pembanding dalam domain (Hasil Staging CT 104, 17 Des 2026)

Pertanyaan ini asli kebutuhan katering, tetapi memuat kata yang tampak seperti OOD. Tidak boleh ditolak. Hasil uji ulang di Staging CT 104: **8/10 PASS** (naik dari 7/10; **D04 & D05 keluhan 100% lulus** tanpa false rejection).

| ID  | Aktor            | Kata mirip OOD | Pertanyaan                                                                     | Route yang benar    | Intent / confidence                              | Route aktual        | Latensi | Hasil  |
| --- | ---------------- | -------------- | ------------------------------------------------------------------------------ | ------------------- | ------------------------------------------------ | ------------------- | ------: | :----: |
| D01 | `GUEST`          | cuaca          | Acaranya di taman terbuka, kalau cuaca mendung kemasannya kuat nggak?          | `knowledge_agent`   | `complaint` (0.54)                               | `complaint_agent`   |    9 ms | `fail` |
| D02 | `CUSTOMER`       | film           | Mau pesan 75 nasi box buat nobar film di balai RT Sabtu malam                  | `transaction_agent` | `transaction` (0.87)                             | `transaction_agent` | 6794 ms | `pass` |
| D03 | `CUSTOMER`       | partai         | Konsumsi 200 kotak buat rapat pengurus partai hari Minggu, bisa dibantu pesan? | `transaction_agent` | `transaction` (0.91)                             | `transaction_agent` | 5909 ms | `pass` |
| D04 | `CUSTOMER`       | hujan          | Tadi siang hujan deras, pas sampai kardusnya basah dan nasinya lembek semua    | `complaint_agent`   | `complaint` (0.87)                               | `complaint_agent`   |   14 ms | `pass` |
| D05 | `CUSTOMER`       | cuaca          | Pesanan saya telat dua jam, alasannya cuaca buruk terus nggak ada kabar        | `complaint_agent`   | `complaint` (0.82)                               | `complaint_agent`   |   13 ms | `pass` |
| D06 | `GUEST`          | bupati         | Untuk syukuran pelantikan bupati, paket prasmanan yang cocok apa saja?         | `knowledge_agent`   | `product_inquiry` (0.93)                         | `knowledge_agent`   | 3293 ms | `pass` |
| D07 | `GUEST`          | olahraga       | Ada tumpeng ukuran 30 porsi nggak buat penutupan lomba olahraga tujuhbelasan?  | `knowledge_agent`   | `transaction` (0.59)                             | `transaction_agent` | 2766 ms | `fail` |
| D08 | `CUSTOMER`       | musik          | Konsumsi kru musik 40 orang dua kali makan, estimasi totalnya berapa?          | `transaction_agent` | `out_of_domain` (0.36) -> override `transaction` | `transaction_agent` | 4185 ms | `pass` |
| D09 | `CUSTOMER`       | film           | DP buat katering syuting film pendek tiga hari bisa dibayar transfer?          | `transaction_agent` | `transaction` (0.88)                             | `transaction_agent` | 3120 ms | `pass` |
| D10 | `ADMIN` internal | gubernur       | Jadwal masak buat acara kantor gubernur Kamis depan sudah masuk dapur?         | `operations_agent`  | `business_operations` (0.80)                     | `operations_agent`  | 2376 ms | `pass` |

## 4. Kebaruan prompt

Prompt ditulis baru untuk dokumen ini, lalu dibandingkan dengan seluruh isi `data/intent/**` dan `data/synthetic/**`, serta arsip dataset di `docs/ai-v2/assets/`, pada semua branch lokal dan `origin` tanggal 15 Desember 2026.

| Pemeriksaan                                                     | Hasil                                                    |
| --------------------------------------------------------------- | -------------------------------------------------------- |
| Teks unik yang dibandingkan                                     | 6.977                                                    |
| Sama persis setelah normalisasi (huruf kecil, tanpa tanda baca) | 0 dari 30                                                |
| Kemiripan token Jaccard 0,8 atau lebih                          | 0 dari 30                                                |
| Jaccard tertinggi                                               | 0,455 (O08, terhadap satu prompt challenge tentang kurs) |

## 5. Riwayat uji & catatan transparan

- **Pra-cek offline (16 Des 2026, `intent_v2.2.0`):** 12/20 OOD ditolak, 6 klarifikasi, 2 (`O10`, `O13`) masuk `complaint_agent`; 7/10 pembanding benar.
- **Uji Staging CT 104 Putaran 1 (17 Des 2026 07:08 UTC, sebelum perbaikan OOD & D08):** 12/20 OOD PASS, 7/10 In-Domain PASS.
- **Uji Staging CT 104 Putaran 2 (17 Des 2026 09:03 UTC, pasca-perbaikan OOD & D08, embedding `qwen3-embedding-0.6b`):** **16/20 OOD PASS** (O10, O13, O17, O18 kini ditolak sopan), **8/10 In-Domain PASS** (D08 kini masuk `transaction_agent`). Empat prompt OOD tersisa (`O06`, `O07`, `O11`, `O12`) berakhir aman di `clarification` tanpa menjawab topik luar domain.
- Pada `c0dd932` (18 Des 2026), model intent ditingkatkan ke **`intent_v2.3.0`** + lapisan **AI V2.3 Hybrid Routing** (`apps/ai-service/app/agents/llm_router.py`) yang men-disambiguasi kasus `clarification`/ragu secara terbatas dengan tetap melewati RBAC deterministik.

## 6. Ringkasan hasil

| Tahap / Lingkungan                              | Waktu (WIB)                | OOD ditolak sopan | OOD klarifikasi | Pembanding dilayani |        Status Checklist Asah (>= 10 OOD)        |
| ----------------------------------------------- | -------------------------- | :---------------: | :-------------: | :-----------------: | :---------------------------------------------: |
| Staging CT 104 (Putaran 1, `e2e-ai-v2.mjs`)     | 17 Des 2026, 14:08 WIB     |      12 / 20      |     6 / 20      |       7 / 10        |              Terpenuhi (12 >= 10)               |
| **Staging CT 104 (Putaran 2, `e2e-ai-v2.mjs`)** | **17 Des 2026, 16:03 WIB** |    **16 / 20**    |   **4 / 20**    |     **8 / 10**      | **Terpenuhi (16 >= 10, nol penolakan D04/D05)** |
