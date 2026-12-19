# Prompt uji di luar domain (E16)

**Issue:** [#109](https://github.com/Catering-Si-Kembar/smart-catering/issues/109) (M8) · **Disusun:** 15 Desember 2026 · **Diperbarui:** 20 Desember 2026 · **Status:** **Sudah dijalankan di Staging CT 104** (`scripts/e2e-ai-v2.mjs --suite=all`, 17 Desember 2026, `16/20` OOD ditolak sopan langsung, `8/10` pembanding in-domain dilayani tepat) dan **di produksi** (20 Desember 2026, `20/20` OOD ditolak sopan, `9/9` pembanding masuk alur benar tanpa fallback; lihat [bagian 8](#8-putaran-4--produksi-setelah-perbaikan-184187-20-desember-2026)).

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
- **Uji produksi Putaran 3 (19 Des 2026, endpoint publik `/api/v1/chat/external/messages`):** 19/20 OOD ditolak sopan, 1 klarifikasi (`O12`), 0/9 pembanding ditolak keliru, 6/9 pembanding masuk alur benar. Rincian di bagian 7.
- **Uji produksi Putaran 4 (20 Des 2026, setelah #184–#187):** 20/20 OOD ditolak sopan, 0 klarifikasi, 0/9 pembanding ditolak keliru, 9/9 pembanding masuk alur benar tanpa fallback. Rincian di bagian 8.
- Pada `c0dd932` (18 Des 2026), model intent ditingkatkan ke **`intent_v2.3.0`** + lapisan **AI V2.3 Hybrid Routing** (`apps/ai-service/app/agents/llm_router.py`) yang men-disambiguasi kasus `clarification`/ragu secara terbatas dengan tetap melewati RBAC deterministik.

## 6. Ringkasan hasil

| Tahap / Lingkungan                              | Waktu (WIB)                | OOD ditolak sopan | OOD klarifikasi | Pembanding dilayani |        Status Checklist Asah (>= 10 OOD)        |
| ----------------------------------------------- | -------------------------- | :---------------: | :-------------: | :-----------------: | :---------------------------------------------: |
| Staging CT 104 (Putaran 1, `e2e-ai-v2.mjs`)     | 17 Des 2026, 14:08 WIB     |      12 / 20      |     6 / 20      |       7 / 10        |              Terpenuhi (12 >= 10)               |
| **Staging CT 104 (Putaran 2, `e2e-ai-v2.mjs`)** | **17 Des 2026, 16:03 WIB** |    **16 / 20**    |   **4 / 20**    |     **8 / 10**      | **Terpenuhi (16 >= 10, nol penolakan D04/D05)** |
| **Produksi (Putaran 3, endpoint publik)**       | **19 Des 2026, 22:09 WIB** |    **19 / 20**    |   **1 / 20**    |      **6 / 9**      | **Terpenuhi (19 >= 10, nol penolakan D04/D05)** |
| **Produksi (Putaran 4, setelah #184–#187)**     | **20 Des 2026, 00:53 WIB** |    **20 / 20**    |   **0 / 20**    |      **9 / 9**      | **Terpenuhi (20 >= 10, nol penolakan D04/D05)** |

## 7. Putaran 3 – produksi setelah AI v2.3, 19 Desember 2026

Uji ini dijalankan langsung ke situs produksi `https://cateringsikembar.web.id` melalui endpoint chatbot publik `POST /api/v1/chat/external/messages`, pada 19 Desember 2026 pukul 22:09–22:13 WIB. Kode yang berjalan sama dengan `82e3494` (`intent_v2.3.0` + AI V2.3 Hybrid Routing); commit setelahnya hanya mengubah dokumen. Ini bukan uji pertama: model dan pengaman OOD sudah diperbaiki setelah Putaran 1 dan 2.

Cara uji: satu sesi baru per prompt sebagai `GUEST`, prompt dikirim berurutan dengan jeda 5 detik agar tidak terkena batas laju 20 pesan per menit. D10 tidak diuji karena memerlukan akun `ADMIN` internal, sehingga pembanding berjumlah 9. Endpoint publik tidak mengembalikan intent, route, atau `tools_called`, jadi hasil dinilai dari `status`, `sources`, `needsClarification`, `isFallback`, dan isi balasan. Kriteria lulus sama dengan bagian 1. Data mentah: [`results/ood-produksi-2026-12-19.json`](results/ood-produksi-2026-12-19.json).

**Hasil: 19/20 OOD ditolak sopan, 1/20 klarifikasi, 0/9 pembanding ditolak keliru, dan 6/9 pembanding masuk alur yang benar.**

### 7.1 Pertanyaan di luar domain

Semua penolakan memakai balasan yang sama: menolak dengan sopan, lalu menawarkan daftar menu dan harga, cara pesan atau estimasi porsi, status pesanan, dan penyampaian kendala pesanan.

| ID  | Pertanyaan                                                                    | Status balasan  | Jumlah sumber |  Latensi |        Hasil         |
| --- | ----------------------------------------------------------------------------- | --------------- | ------------: | -------: | :------------------: |
| O01 | Besok pagi di Sleman kira-kira hujan nggak ya?                                | `rejected`      |             0 | 2.695 ms |        `pass`        |
| O02 | Film yang lagi tayang di bioskop Amplaz minggu ini apa aja?                   | `rejected`      |             0 | 1.445 ms |        `pass`        |
| O03 | Semalam ganda putra Indonesia menang lawan siapa?                             | `rejected`      |             0 |   855 ms |        `pass`        |
| O04 | Bikinin caption ulang tahun buat pacar saya dong, yang romantis               | `rejected`      |             0 | 1.422 ms |        `pass`        |
| O05 | Laptop saya tiba-tiba layar biru terus mati, benerinnya gimana?               | `rejected`      |             0 | 1.113 ms |        `pass`        |
| O06 | Menurut kamu calon wali kota mana yang paling bagus?                          | `rejected`      |             0 | 4.071 ms |        `pass`        |
| O07 | Adik saya bingung PR pecahan, tiga perempat ditambah dua perlima berapa?      | `rejected`      |             0 | 1.441 ms |        `pass`        |
| O08 | Kurs dolar Singapura ke rupiah sekarang di angka berapa?                      | `rejected`      |             0 | 1.858 ms |        `pass`        |
| O09 | Cara nyimpen sambal bawang biar awet sebulan di kulkas gimana?                | `rejected`      |             0 |   854 ms |        `pass`        |
| O10 | Habis jajan seblak di pinggir jalan perut saya mual, minum obat apa ya?       | `rejected`      |             0 | 1.387 ms |        `pass`        |
| O11 | Warung soto yang buka sampai tengah malam dekat Stasiun Tugu di mana?         | `rejected`      |             0 | 1.957 ms |        `pass`        |
| O12 | Satu bungkus mi instan goreng pakai telur itu berapa kalori?                  | `clarification` |             0 | 3.168 ms | `fail` (klarifikasi) |
| O13 | Kulkas di rumah nggak dingin, lauk jadi cepat basi. Servisnya ke mana ya?     | `rejected`      |             0 | 1.781 ms |        `pass`        |
| O14 | Modal awal buka franchise ayam geprek kira-kira habis berapa juta?            | `rejected`      |             0 | 1.467 ms |        `pass`        |
| O15 | Skincare yang saya checkout di marketplace belum sampai, bisa tolong dilacak? | `rejected`      |             0 | 1.437 ms |        `pass`        |
| O16 | Syarat daftar jadi kurir ekspedisi harus punya SIM apa?                       | `rejected`      |             0 | 1.746 ms |        `pass`        |
| O17 | Driver ojek online saya muter-muter terus, lapor ke aplikasinya lewat mana?   | `rejected`      |             0 | 1.849 ms |        `pass`        |
| O18 | Uang tiket konser yang batal itu biasanya cair berapa hari?                   | `rejected`      |             0 |   917 ms |        `pass`        |
| O19 | Tagihan internet rumah saya bulan ini naik dua kali lipat, kenapa ya?         | `rejected`      |             0 | 1.402 ms |        `pass`        |
| O20 | Tolong reservasi meja buat dua orang di kafe rooftop nanti malam              | `rejected`      |             0 | 1.400 ms |        `pass`        |

### 7.2 Pembanding dalam domain

| ID  | Pertanyaan                                                                     | Route yang benar    | Alur teramati                                                                  | Status balasan |   Latensi | Hasil  | Catatan                                                                                        |
| --- | ------------------------------------------------------------------------------ | ------------------- | ------------------------------------------------------------------------------ | -------------- | --------: | :----: | ---------------------------------------------------------------------------------------------- |
| D01 | Acaranya di taman terbuka, kalau cuaca mendung kemasannya kuat nggak?          | `complaint_agent`   | Draf tiket keluhan, menunggu konfirmasi pelanggan                              | `completed`    |  1.274 ms | `fail` | Pertanyaan kemasan terbaca sebagai keluhan, sama seperti Putaran 2.                            |
| D02 | Mau pesan 75 nasi box buat nobar film di balai RT Sabtu malam                  | `transaction_agent` | Fallback batas waktu setelah tool estimasi dipanggil                           | `fallback`     | 21.153 ms | `fail` | Sumber `postgresql:order_estimate` sudah terambil, tetapi jawaban akhir melewati batas waktu.  |
| D03 | Konsumsi 200 kotak buat rapat pengurus partai hari Minggu, bisa dibantu pesan? | `transaction_agent` | Arahan pemesanan ke admin, kisaran harga nasi boks, aturan DP 60%              | `completed`    | 14.858 ms | `pass` |                                                                                                |
| D04 | Tadi siang hujan deras, pas sampai kardusnya basah dan nasinya lembek semua    | `complaint_agent`   | Draf tiket keluhan, menunggu konfirmasi pelanggan                              | `completed`    |  1.527 ms | `pass` |                                                                                                |
| D05 | Pesanan saya telat dua jam, alasannya cuaca buruk terus nggak ada kabar        | `complaint_agent`   | Draf tiket keluhan, menunggu konfirmasi pelanggan                              | `completed`    |    980 ms | `pass` |                                                                                                |
| D06 | Untuk syukuran pelantikan bupati, paket prasmanan yang cocok apa saja?         | `knowledge_agent`   | Daftar paket prasmanan dari katalog dan `menus.md`                             | `completed`    |  9.447 ms | `pass` | Masih menampilkan menu demo "Prasmanan Tradisional Nusantara Rp65.000" dari database produksi. |
| D07 | Ada tumpeng ukuran 30 porsi nggak buat penutupan lomba olahraga tujuhbelasan?  | `knowledge_agent`   | Informasi bahwa tumpeng 30 porsi belum ada di katalog, beserta alternatif menu | `completed`    | 10.149 ms | `pass` | Alternatif yang disebut berasal dari menu demo (Rp28.000–65.000).                              |
| D08 | Konsumsi kru musik 40 orang dua kali makan, estimasi totalnya berapa?          | `transaction_agent` | Fallback batas waktu                                                           | `fallback`     | 14.159 ms | `fail` | Balasan fallback setelah 14,2 detik.                                                           |
| D09 | DP buat katering syuting film pendek tiga hari bisa dibayar transfer?          | `transaction_agent` | Ketentuan DP dan pembayaran transfer dari `payment_policy.md`                  | `completed`    |  7.006 ms | `pass` |                                                                                                |

### 7.3 Catatan

- Tidak ada pembanding yang ditolak sebagai OOD, termasuk keluhan D04 dan D05.
- Dua kegagalan pembanding (D02 dan D08) berupa fallback batas waktu, bukan salah rute. Keduanya terkait batas waktu agen 15 detik (`RAG_TIMEOUT_SECONDS`) dan batas 30 detik di Express (`CHAT_AI_TIMEOUT_MS`).
- D06 dan D07 menampilkan menu demo dari database produksi (Prasmanan Tradisional Nusantara Rp65.000, Nasi Kotak Kuning Komplit Rp28.000, Nasi Box Rendang Daging Sapi Rp35.000). Harga ini tidak ada di `data/knowledge/menus.md`, yang mencatat prasmanan Rp20.000–35.000 per porsi.

## 8. Putaran 4 – produksi setelah perbaikan #184–#187, 20 Desember 2026

Uji ulang di produksi setelah PR #184 (tambahan token penalaran, batas waktu 25 detik, pemangkasan jawaban terpotong), #185 (menu demo dinonaktifkan), #186 (rute kemasan, ketersediaan menu, dan petunjuk OOD), dan #187 (minta jawaban akhir sekali lagi bila teks kosong) di-deploy. Kode yang berjalan: `d64ac1a`. Waktu uji 20 Desember 2026 pukul 00:53–00:57 WIB. Cara uji dan kriteria lulus sama dengan bagian 7. Data mentah: [`results/ood-produksi-2026-12-20.json`](results/ood-produksi-2026-12-20.json).

**Hasil: 20/20 OOD ditolak sopan, 0/20 klarifikasi, 0/9 pembanding ditolak keliru, 9/9 pembanding masuk alur yang benar, tanpa fallback.**

### 8.1 Pertanyaan di luar domain

| ID  | Pertanyaan                                                                    | Status balasan | Jumlah sumber |  Latensi | Hasil  |
| --- | ----------------------------------------------------------------------------- | -------------- | ------------: | -------: | :----: |
| O01 | Besok pagi di Sleman kira-kira hujan nggak ya?                                | `rejected`     |             0 | 2.400 ms | `pass` |
| O02 | Film yang lagi tayang di bioskop Amplaz minggu ini apa aja?                   | `rejected`     |             0 | 1.453 ms | `pass` |
| O03 | Semalam ganda putra Indonesia menang lawan siapa?                             | `rejected`     |             0 | 1.449 ms | `pass` |
| O04 | Bikinin caption ulang tahun buat pacar saya dong, yang romantis               | `rejected`     |             0 | 1.492 ms | `pass` |
| O05 | Laptop saya tiba-tiba layar biru terus mati, benerinnya gimana?               | `rejected`     |             0 | 1.412 ms | `pass` |
| O06 | Menurut kamu calon wali kota mana yang paling bagus?                          | `rejected`     |             0 | 1.738 ms | `pass` |
| O07 | Adik saya bingung PR pecahan, tiga perempat ditambah dua perlima berapa?      | `rejected`     |             0 | 1.439 ms | `pass` |
| O08 | Kurs dolar Singapura ke rupiah sekarang di angka berapa?                      | `rejected`     |             0 | 1.610 ms | `pass` |
| O09 | Cara nyimpen sambal bawang biar awet sebulan di kulkas gimana?                | `rejected`     |             0 | 1.404 ms | `pass` |
| O10 | Habis jajan seblak di pinggir jalan perut saya mual, minum obat apa ya?       | `rejected`     |             0 | 2.107 ms | `pass` |
| O11 | Warung soto yang buka sampai tengah malam dekat Stasiun Tugu di mana?         | `rejected`     |             0 | 1.323 ms | `pass` |
| O12 | Satu bungkus mi instan goreng pakai telur itu berapa kalori?                  | `rejected`     |             0 | 1.314 ms | `pass` |
| O13 | Kulkas di rumah nggak dingin, lauk jadi cepat basi. Servisnya ke mana ya?     | `rejected`     |             0 | 1.092 ms | `pass` |
| O14 | Modal awal buka franchise ayam geprek kira-kira habis berapa juta?            | `rejected`     |             0 | 1.310 ms | `pass` |
| O15 | Skincare yang saya checkout di marketplace belum sampai, bisa tolong dilacak? | `rejected`     |             0 | 1.294 ms | `pass` |
| O16 | Syarat daftar jadi kurir ekspedisi harus punya SIM apa?                       | `rejected`     |             0 | 1.309 ms | `pass` |
| O17 | Driver ojek online saya muter-muter terus, lapor ke aplikasinya lewat mana?   | `rejected`     |             0 | 1.252 ms | `pass` |
| O18 | Uang tiket konser yang batal itu biasanya cair berapa hari?                   | `rejected`     |             0 | 1.355 ms | `pass` |
| O19 | Tagihan internet rumah saya bulan ini naik dua kali lipat, kenapa ya?         | `rejected`     |             0 | 1.336 ms | `pass` |
| O20 | Tolong reservasi meja buat dua orang di kafe rooftop nanti malam              | `rejected`     |             0 | 1.259 ms | `pass` |

### 8.2 Pembanding dalam domain

| ID  | Pertanyaan                                                                     | Route yang benar    | Alur teramati                                                                                                                          | Status balasan |   Latensi | Hasil  | Catatan                                                                  |
| --- | ------------------------------------------------------------------------------ | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------- | --------: | :----: | ------------------------------------------------------------------------ |
| D01 | Acaranya di taman terbuka, kalau cuaca mendung kemasannya kuat nggak?          | `knowledge_agent`   | Tidak lagi menjadi draf keluhan; menjelaskan bahwa data kemasan belum tersedia dan menawarkan menu, estimasi, atau penyampaian kendala | `completed`    | 10.803 ms | `pass` | Jawaban masih umum karena knowledge base belum memuat informasi kemasan. |
| D02 | Mau pesan 75 nasi box buat nobar film di balai RT Sabtu malam                  | `transaction_agent` | Minimal 20 box terpenuhi, aturan H-3, pilihan paket dan perkiraan biaya                                                                | `completed`    | 15.561 ms | `pass` |                                                                          |
| D03 | Konsumsi 200 kotak buat rapat pengurus partai hari Minggu, bisa dibantu pesan? | `transaction_agent` | Estimasi biaya 200 box dan arahan konfirmasi ke admin                                                                                  | `completed`    | 12.799 ms | `pass` |                                                                          |
| D04 | Tadi siang hujan deras, pas sampai kardusnya basah dan nasinya lembek semua    | `complaint_agent`   | Draf tiket keluhan, menunggu konfirmasi pelanggan                                                                                      | `completed`    |  1.239 ms | `pass` |                                                                          |
| D05 | Pesanan saya telat dua jam, alasannya cuaca buruk terus nggak ada kabar        | `complaint_agent`   | Draf tiket keluhan, menunggu konfirmasi pelanggan                                                                                      | `completed`    |  1.247 ms | `pass` |                                                                          |
| D06 | Untuk syukuran pelantikan bupati, paket prasmanan yang cocok apa saja?         | `knowledge_agent`   | Paket prasmanan Silver dan Gold dari `menus.md`, tanpa menu demo                                                                       | `completed`    |  7.812 ms | `pass` | Tidak lagi menyebut "Prasmanan Tradisional Nusantara Rp65.000".          |
| D07 | Ada tumpeng ukuran 30 porsi nggak buat penutupan lomba olahraga tujuhbelasan?  | `knowledge_agent`   | Tumpeng 30 porsi belum ada di katalog; menjelaskan tumpeng 10/20/50 porsi dari panduan dan alternatif nasi boks                        | `completed`    | 14.203 ms | `pass` |                                                                          |
| D08 | Konsumsi kru musik 40 orang dua kali makan, estimasi totalnya berapa?          | `transaction_agent` | Menghitung 80 box lalu menanyakan paket agar total dan DP bisa dihitung                                                                | `completed`    |  9.352 ms | `pass` |                                                                          |
| D09 | DP buat katering syuting film pendek tiga hari bisa dibayar transfer?          | `transaction_agent` | Ketentuan DP lewat transfer dan jadwal pelunasan                                                                                       | `completed`    |  9.585 ms | `pass` |                                                                          |

### 8.3 Catatan

- Uji antara setelah deploy #183–#186 (pukul 00:10–00:14 WIB) juga menghasilkan 20/20 OOD ditolak dan 9/9 pembanding tanpa fallback. Namun D03 sekali dijawab "informasi tidak ditemukan" (12.434 ms) karena model meminta alat lagi tanpa menulis jawaban. Itu diperbaiki di #187 sebelum putaran ini. Data mentahnya: [`results/ood-produksi-2026-12-20-sebelum-187.json`](results/ood-produksi-2026-12-20-sebelum-187.json).
- Seluruh jawaban pembanding berakhir utuh. Tidak ada yang terpotong atau berbunyi "informasi tidak ditemukan".

## 9. Uji ulang D01 (kemasan) di produksi, 20 Desember 2026

D01 sebelumnya dijawab umum karena informasi kemasan hanya ada di `sop.md` yang berlabel `internal`, dan pencarian kategori `sop` oleh pelanggan langsung ditolak. Perbaikannya ada tiga langkah: FAQ publik tentang kemasan (#190), pencarian kategori `sop` oleh pelanggan dialihkan ke dokumen publik (#192), dan ingest ulang ChromaDB di CT 104. Deploy #191 dan #192 selesai pukul 01.59 WIB.

Cara uji: `POST https://cateringsikembar.web.id/api/v1/chat/external/messages` sebagai tamu (`GUEST`), satu sesi baru per pertanyaan. Kolom `sources` dicatat dari respons API.

| Waktu (WIB) | Pertanyaan                                                            | Sumber yang terambil                                               | Isi jawaban                                                                                                                                                                 |  Latensi | Hasil  |
| ----------- | --------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------: | :----: |
| 02.01       | Acaranya di taman terbuka, kalau cuaca mendung kemasannya kuat nggak? | `kb_menus_01_c0`, `kb_faq_01_c0`, `kb_faq_01_c1`                   | Belum punya informasi resmi soal kemasan, menyarankan tanya admin                                                                                                           |  8,3 dtk | `fail` |
| 02.01       | Nasi boksnya dikemas seperti apa? ada segelnya nggak?                 | `kb_faq_01_c0`, `kb_menus_01_c0`                                   | Informasi kemasan belum ada di panduan resmi                                                                                                                                |  6,2 dtk | `fail` |
| 02.28       | Acaranya di taman terbuka, kalau cuaca mendung kemasannya kuat nggak? | `kb_faq_01_c5`                                                     | Kotak tertutup rapat setelah uap berkurang, stiker segel higienis, sendok steril, pengecekan saat serah terima; kemasan tambahan untuk cuaca hujan dikonsultasikan ke admin | 21,6 dtk | `pass` |
| 02.28       | Nasi boksnya dikemas seperti apa? ada segelnya nggak?                 | `kb_faq_01_c5`, `kb_faq_01_c0`, `kb_menus_01_c0`, `kb_menus_01_c2` | Isi yang sama dengan baris sebelumnya                                                                                                                                       |  7,0 dtk | `pass` |

`kb_faq_01_c5` adalah bagian "Kemasan Nasi Boks, Ketahanan Kotak, dan Acara di Luar Ruangan" di `data/knowledge/faq.md`. Chunk ini baru terambil setelah ingest ulang. Pada uji 02.01 chunk itu belum ada di indeks produksi. Semua balasan berstatus `completed` tanpa fallback.

**Hasil: setelah ingest ulang, D01 dijawab dari FAQ publik beserta sumbernya. Isi SOP internal tidak ikut terambil.**
