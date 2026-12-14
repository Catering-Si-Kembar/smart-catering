# Panduan Pengguna Smart Catering

Panduan ini untuk **staf dapur** dan **Pengelola** Catering Si Kembar. Isinya cara memakai aplikasi sehari-hari, dari mencatat pesanan sampai pesanan terkirim.

> **Cara membaca panduan ini:** tulisan **tebal** adalah nama tombol atau menu yang ada di layar. Ikuti langkahnya dari atas ke bawah.

## Daftar isi

1. [Siapa bisa melakukan apa](#1-siapa-bisa-melakukan-apa)
2. [Masuk ke aplikasi](#2-masuk-ke-aplikasi)
3. [Mengenal layar utama](#3-mengenal-layar-utama)
4. [Alur kerja satu pesanan](#4-alur-kerja-satu-pesanan)
5. [Mencatat pesanan baru](#5-mencatat-pesanan-baru)
6. [Menghitung bahan belanja](#6-menghitung-bahan-belanja)
7. [Tagihan, DP 60%, dan pelunasan](#7-tagihan-dp-60-dan-pelunasan-khusus-pengelola) (khusus Pengelola)
8. [Mengubah status pesanan di dapur](#8-mengubah-status-pesanan-di-dapur)
9. [Melihat jadwal produksi](#9-melihat-jadwal-produksi)
10. [Pengingat](#10-pengingat)
11. [Asisten AI](#11-asisten-ai)
12. [Mengelola menu dan resep](#12-mengelola-menu-dan-resep-khusus-pengelola) (khusus Pengelola)
13. [Analitik dan akun staf](#13-analitik-dan-akun-staf-khusus-pengelola) (khusus Pengelola)
14. [Kalau ada masalah](#14-kalau-ada-masalah)
15. [Kenapa tampilannya dibuat seperti ini](#15-kenapa-tampilannya-dibuat-seperti-ini)

---

## 1. Siapa bisa melakukan apa

Ada dua jenis akun. Menu yang tidak boleh dibuka akan disembunyikan otomatis.

| Pekerjaan                                                  | Staf Dapur | Pengelola |
| ---------------------------------------------------------- | :--------: | :-------: |
| Melihat **Jadwal Hari Ini**                                |     ✅     |    ✅     |
| Mencatat dan mengubah **Pesanan**                          |     ✅     |    ✅     |
| Melihat menu, resep, dan **Hitung Bahan**                  |     ✅     |    ✅     |
| Mengubah status dapur (Sedang Masak, Siap Antar, Terkirim) |     ✅     |    ✅     |
| **Pengingat** dan **Asisten AI**                           |     ✅     |    ✅     |
| Menambah atau mengubah menu, harga, dan resep              |     —      |    ✅     |
| **Tagihan**: terbitkan invoice, catat DP dan pelunasan     |     —      |    ✅     |
| Konfirmasi pesanan tanpa DP (dengan alasan)                |     —      |    ✅     |
| Membatalkan pesanan yang sudah dibayar                     |     —      |    ✅     |
| **Analitik** dan **Akun Staf**                             |     —      |    ✅     |

## 2. Masuk ke aplikasi

1. Buka alamat aplikasi di browser (Chrome atau Safari), di komputer atau HP.
2. Isi **nama pengguna** dan **kata sandi** dari Pengelola.
3. Tekan **Masuk ke Aplikasi**.

Kalau lupa kata sandi, hubungi Pengelola. Saat ini aplikasi belum punya fitur atur ulang kata sandi, jadi Pengelola perlu meminta bantuan tim pengembang. Untuk keluar, tekan tombol keluar di bagian bawah menu samping (komputer) atau di menu profil (HP).

## 3. Mengenal layar utama

- **Di komputer:** daftar menu ada di sisi kiri layar.
- **Di HP:** menu utama ada di bagian bawah layar. Tekan tombol menu untuk melihat semua pilihan.

| Menu                | Gunanya                                                               |
| ------------------- | --------------------------------------------------------------------- |
| **Jadwal Hari Ini** | Pesanan yang harus dimasak hari ini dan beberapa hari ke depan        |
| **Pesanan**         | Mencatat pesanan baru dan melihat statusnya                           |
| **Menu & Bahan**    | Daftar paket menu, resep per porsi, dan hitung bahan belanja          |
| **Tagihan**         | Invoice, DP, dan pelunasan (khusus Pengelola)                         |
| **Asisten AI**      | Bertanya soal SOP, menu, atau jadwal                                  |
| **Analitik**        | Ringkasan penjualan dan laporan (khusus Pengelola)                    |
| **Pengingat**       | Pesan otomatis, misalnya pesanan untuk besok atau tagihan belum lunas |
| **Akun Staf**       | Mengelola akun staf (khusus Pengelola)                                |

**Arti warna pesan di layar:**

| Warna  | Artinya                                          |
| ------ | ------------------------------------------------ |
| Hijau  | Berhasil disimpan                                |
| Kuning | Perlu perhatian, misalnya menu belum punya resep |
| Merah  | Gagal. Baca pesannya, lalu tekan **Coba Lagi**   |
| Biru   | Informasi saja                                   |

## 4. Alur kerja satu pesanan

Setiap pesanan melewati tahap berikut. Statusnya terlihat di **Pesanan** dan **Jadwal Hari Ini**.

```
Menunggu DP  →  Dikonfirmasi  →  Sedang Masak  →  Siap Antar  →  Terkirim
     │
     └── (bisa Dibatalkan di tahap mana pun sebelum Terkirim)
```

| Status           | Artinya                                      | Siapa yang mengubah                             |
| ---------------- | -------------------------------------------- | ----------------------------------------------- |
| **Menunggu DP**  | Pesanan sudah dicatat, uang muka belum masuk | Otomatis saat pesanan dibuat                    |
| **Dikonfirmasi** | DP minimal 60% sudah dicatat                 | **Otomatis** saat Pengelola mencatat DP         |
| **Sedang Masak** | Dapur mulai memasak                          | Staf atau Pengelola                             |
| **Siap Antar**   | Masakan sudah dikemas dan siap dikirim       | Staf atau Pengelola                             |
| **Terkirim**     | Pesanan sudah sampai ke pemesan              | Staf atau Pengelola                             |
| **Dibatalkan**   | Pesanan tidak jadi                           | Staf (jika belum ada pembayaran) atau Pengelola |

## 5. Mencatat pesanan baru

1. Buka **Pesanan**, lalu tekan **Buat Pesanan Baru**. Bisa juga lewat **Catat Pesanan Baru** di **Jadwal Hari Ini**.
2. Isi data pemesan:
   - **Nama pemesan.** Contoh: Ibu Rahmawati / Kantor Kecamatan.
   - **Nomor telepon.** Contoh: 081234567890.
   - **Tanggal** dan **jam kirim.**
   - **Alamat pengantaran.**
3. Pilih paket menu dan isi **jumlah porsi**. Untuk lebih dari satu paket, tekan **Tambah Menu**.
4. Tulis **catatan khusus** kalau ada. Contoh: sambal dipisah, sertakan sendok dan tisu per box.
5. Tekan **Simpan Pesanan**.

Pesanan baru berstatus **Menunggu DP**. Kalau ada kolom yang salah, kotaknya ditandai merah beserta penjelasannya. Contoh: "Jumlah porsi minimal 1 box".

**Mencari pesanan:** ketik nomor pesanan atau nama pemesan di kotak pencarian. Gunakan pilihan status untuk menyaring daftar.

**Mengubah pesanan:** buka pesanan, tekan **Detail & Bahan**, lalu **Ubah Pesanan**.

## 6. Menghitung bahan belanja

Aplikasi menghitung bahan otomatis dari resep standar per porsi. Hasilnya sama persis dengan hitungan manual dan tidak dibulatkan ke atas.

**Dari halaman Menu & Bahan:**

1. Buka **Menu & Bahan**.
2. Pada kartu menu, tekan **Hitung Bahan Menu Ini**.
3. Pilih jumlah porsi cepat (10, 50, 100, atau 200), atau ketik sendiri.
4. Daftar bahan muncul lengkap dengan jumlahnya.

**Dari sebuah pesanan:** buka pesanan, tekan **Detail & Bahan**, lalu **Buka di Kalkulator**. Bisa juga lewat tombol **Hitung Bahan** di **Jadwal Hari Ini**.

**Cara membaca hasil:**

- Angka besar otomatis diubah ke satuan belanja: gram ke **kg**, ml ke **liter**, dan lembar atau butir ke **pack** jika resepnya mengatur begitu.
- Contoh untuk 100 porsi Nasi Box Ayam Goreng Lengkuas: Beras Putih 150 gram × 100 = **15 kg**, Minyak Goreng 30 ml × 100 = **3 liter**.
- Kalau beberapa menu memakai bahan yang sama, jumlahnya dijumlahkan menjadi satu baris.

**Peringatan yang mungkin muncul:**

| Pesan                        | Artinya                                                      | Yang dilakukan                                                 |
| ---------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------- |
| **Belum Ada Resep** (kuning) | Menu ini belum punya takaran bahan, jadi tidak ikut dihitung | Minta Pengelola melengkapi resep                               |
| **Menunggu Cek PIC**         | Resep ada, tapi takarannya belum dicocokkan dengan PIC       | Hasil boleh dipakai, tapi cek ulang takarannya sebelum belanja |
| **Dicek PIC** (hijau)        | Takaran sudah dicocokkan dengan PIC                          | Aman dipakai untuk belanja                                     |

## 7. Tagihan, DP 60%, dan pelunasan (khusus Pengelola)

### Menerbitkan invoice

1. Buka **Tagihan**, lalu tekan **Terbitkan Invoice**. Bisa juga lewat tombol **Buka Tagihan & Catat DP 60%** setelah menyimpan pesanan.
2. Pilih pesanan, lalu tekan **Terbitkan / Buka Invoice**.
3. Untuk mengirim ke pelanggan, buka **Rincian** lalu tekan **Unduh PDF Invoice** atau **Buka / Cetak PDF**.

Total tagihan dihitung otomatis dari harga menu × jumlah porsi. Contoh: 100 box × Rp25.000 = **Rp2.500.000**, dengan DP minimal 60% = **Rp1.500.000**.

### Mencatat DP

1. Pada invoice, tekan **Catat DP**.
2. Pilih **Jenis Pembayaran** dan cara bayar: Transfer BCA, Mandiri, BRI, QRIS, atau Tunai.
3. Isi nominal. Tulis catatan bukti bayar kalau perlu, misalnya "Bukti transfer BCA a.n. Ibu Rahmawati".
4. Tekan **Simpan Pembayaran**.

Kalau DP minimal 60%, pesanan **otomatis** berubah menjadi **Dikonfirmasi**.

**DP kurang dari 60%:** centang **Catat DP di bawah batas minimal dengan izin Pengelola**, lalu tulis alasannya. Contoh: "Disetujui pemilik untuk pelanggan tetap".

### Mencatat pelunasan

1. Pada invoice, tekan **Catat Pelunasan**.
2. Isi sisa tagihan yang dibayar, lalu tekan **Simpan Pembayaran**.

Setelah lunas, **Sisa Tagihan** menjadi Rp0.

### Konfirmasi pesanan tanpa DP

Untuk pelanggan tertentu yang disetujui pemilik, Pengelola bisa mengonfirmasi pesanan tanpa DP. Gunakan **Konfirmasi dengan Alasan** di halaman pesanan, lalu tulis alasannya. Contoh: "Pelanggan langganan instansi, pembayaran kolektif disetujui pemilik."

## 8. Mengubah status pesanan di dapur

1. Buka **Pesanan** atau **Jadwal Hari Ini**.
2. Pada pesanan yang sedang dikerjakan, tekan tombol status berikutnya:
   - **Dikonfirmasi** ke **Sedang Masak** saat mulai memasak.
   - **Sedang Masak** ke **Siap Antar** saat sudah dikemas.
   - **Siap Antar** ke **Terkirim** saat sudah sampai.

Status hanya bisa maju satu langkah. Pesanan yang sudah **Terkirim** atau **Dibatalkan** tidak bisa diubah lagi.

## 9. Melihat jadwal produksi

Halaman **Jadwal Hari Ini** adalah halaman pertama setelah masuk.

- Pilih rentang: **Hari Ini**, 7 hari ke depan, atau **Semua Aktif**.
- Saring berdasarkan status, misalnya hanya **Menunggu DP**.
- Setiap pesanan menampilkan pemesan, jumlah **Porsi**, **Kebutuhan Bahan**, dan **Catatan Khusus**.
- Kalau ada tulisan **Resep belum lengkap**, beri tahu Pengelola.
- Tekan tombol muat ulang untuk mengambil data terbaru.

## 10. Pengingat

Halaman **Pengingat** berisi pesan otomatis, misalnya:

- Pesanan yang akan dikirim besok (H-1).
- Tagihan yang belum lunas menjelang hari acara.
- Saran bahan belanja untuk pesanan terdekat.
- Ringkasan keuangan mingguan (hanya terlihat oleh Pengelola).

Tandai pengingat sebagai sudah dibaca setelah ditindaklanjuti. Staf yang nomornya terdaftar juga bisa menerima pengingat lewat WhatsApp.

## 11. Asisten AI

Buka **Asisten AI** dan ketik pertanyaan dengan bahasa sehari-hari. Contoh:

- "Berapa minimal DP untuk pesanan?"
- "Pesanan apa saja untuk besok?"
- "Apa isi paket Nasi Box Rendang?"

Asisten hanya menjawab hal yang berkaitan dengan katering. Untuk keputusan penting, seperti harga khusus atau pembatalan, tetap tanyakan ke Pengelola.

## 12. Mengelola menu dan resep (khusus Pengelola)

**Menambah menu:** buka **Menu & Bahan**, tekan **Tambah Menu Baru**, isi nama, kategori, harga per porsi, dan deskripsi, lalu simpan.

**Mengubah menu atau harga:** tekan **Edit Menu** pada kartu menu.

**Mengatur resep:**

1. Tekan **Kelola Resep** pada kartu menu.
2. Untuk setiap bahan, isi nama bahan, takaran **untuk 1 porsi**, satuan dasar (gram, ml, butir, atau lembar), dan satuan belanja jika ada (kg, liter, atau pack).
3. Tekan **Tambah Bahan Baku** untuk baris baru.
4. Tekan **Simpan Resep Standar**.

**Penting saat mengisi resep:**

- Bahan dipakai bersama oleh semua menu. Kalau bahan sudah ada, misalnya Beras Putih dalam **gram**, isi dengan satuan dasar yang sama. Kalau satuannya berbeda, aplikasi akan menolak supaya hitungan menu lain tidak berubah.
- Huruf besar dan kecil tidak berpengaruh. "beras putih" dianggap sama dengan "Beras Putih".

**Menandai resep sudah dicek PIC:**

1. Cocokkan takaran resep dengan PIC.
2. Buka **Kelola Resep**, lalu tekan **Tandai Sudah Dicek PIC**.
3. Kartu menu akan menampilkan **Dicek PIC**.

Kalau resep diubah lagi, tanda ini **hilang otomatis**, karena takaran baru perlu dicek ulang.

## 13. Analitik dan akun staf (khusus Pengelola)

- **Analitik:** ringkasan penjualan, perkiraan permintaan per menu, dan laporan PDF. Data yang ditandai sintetis adalah data contoh, bukan data penjualan sungguhan.
- **Unggah rekap pesanan:** di bagian bawah halaman Analitik, unduh template, isi pesanan lama di Excel atau Google Sheets (satu baris untuk satu menu dalam satu pesanan), simpan sebagai `.csv` atau `.xlsx`, lalu tekan **Unggah File**. Nama menu harus sama persis dengan daftar menu. Jika ada satu baris yang salah, tidak ada data yang disimpan, dan pesan error menyebut nomor barisnya. Perbaiki baris itu lalu unggah ulang file yang sama.
- **Akun Staf:** melihat daftar akun dan menambah akun baru lewat **Tambah Akun Staf**. Isi nama pengguna, nama lengkap, kata sandi (minimal 8 karakter), peran, dan nomor WhatsApp jika staf ingin menerima pengingat lewat WhatsApp. Lalu tekan **Simpan Akun Baru**. Menonaktifkan akun dan mengatur ulang kata sandi belum tersedia di aplikasi.

## 14. Kalau ada masalah

| Masalah                                            | Yang dilakukan                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------- |
| Muncul kotak merah "Gagal memuat..."               | Periksa internet, lalu tekan **Coba Lagi** atau **Muat Ulang Data**    |
| Tidak bisa menyimpan pesanan                       | Baca tulisan merah di bawah kolom, perbaiki isiannya, lalu simpan lagi |
| Menu **Tagihan** atau **Analitik** tidak terlihat  | Akun Anda akun staf. Minta bantuan Pengelola                           |
| Muncul "Akses Terbatas"                            | Halaman itu khusus Pengelola                                           |
| Hasil hitung bahan kosong untuk satu menu          | Menu belum punya resep. Minta Pengelola melengkapinya                  |
| Ditolak saat menyimpan resep karena satuan berbeda | Gunakan satuan dasar yang sama dengan bahan yang sudah ada             |
| Tiba-tiba diminta masuk lagi                       | Sesi habis. Masuk lagi dengan akun yang sama                           |

Kalau masalah tetap ada, catat jam kejadian dan pesan di layar (foto layar lebih baik), lalu laporkan ke tim pengembang.

## 15. Kenapa tampilannya dibuat seperti ini

Aplikasi ini dirancang agar nyaman dipakai staf senior di dapur, di komputer maupun HP.

| Keputusan desain                                                                     | Alasannya                                                        |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Tombol besar, minimal 44 × 44 piksel                                                 | Mudah ditekan dengan jari, termasuk saat tangan sibuk atau basah |
| Huruf isi 16 piksel, angka rata                                                      | Angka porsi, berat, dan rupiah mudah dibaca dan dibandingkan     |
| Tema terang dengan kontras tinggi (WCAG AA)                                          | Tetap terbaca di dapur yang terang                               |
| Nama menu dan tombol memakai kata sehari-hari (**Simpan Pesanan**, **Hitung Bahan**) | Tidak perlu menebak arti istilah teknis                          |
| Menu penting bisa dicapai dalam 2 ketukan                                            | Pekerjaan rutin cepat selesai                                    |
| Menu samping di komputer, menu bawah di HP                                           | Mengikuti kebiasaan memakai aplikasi di masing-masing perangkat  |
| Warna status konsisten (hijau, kuning, merah, biru)                                  | Status pesanan terbaca sekilas                                   |
| Menu khusus Pengelola disembunyikan dari staf                                        | Tampilan lebih sederhana, dan data keuangan tetap terlindungi    |

Rincian desain lengkap ada di [Mockup UI & Desain Responsif (`FS-01`)](spec/ui-mockup-fs-01.md).
