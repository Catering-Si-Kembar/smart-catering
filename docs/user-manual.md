# Panduan Pengguna Smart Catering

Panduan ini disusun untuk **calon pelanggan**, **staf dapur (`STAFF`)**, dan **Pengelola (`ADMIN`)** Catering Si Kembar. Isinya menjelaskan cara memakai aplikasi web live di **[https://cateringsikembar.web.id](https://cateringsikembar.web.id)** mulai dari halaman publik sampai operasional dapur, tagihan, keluhan, dan analitik.

> **Versi PDF Resmi Bergambar (17 Halaman):** tersedia siap unduh di [`docs/panduan-penggunaan-smart-catering.pdf`](panduan-penggunaan-smart-catering.pdf) dengan bab tutorial terpisah untuk **Pelanggan/Publik**, **Staf Dapur (`STAFF`)**, dan **Pengelola (`ADMIN`)** lengkap dengan tangkapan layar aktual desktop & mobile.

> **Cara membaca panduan ini:** tulisan **tebal** adalah nama tombol atau menu yang ada di layar. Ikuti langkahnya dari atas ke bawah.

## Daftar isi

1. [Halaman publik untuk pelanggan (tanpa login)](#1-halaman-publik-untuk-pelanggan-tanpa-login)
2. [Siapa bisa melakukan apa (hak akses internal)](#2-siapa-bisa-melakukan-apa-hak-akses-internal)
3. [Masuk ke aplikasi internal](#3-masuk-ke-aplikasi-internal)
4. [Mengenal layar utama](#4-mengenal-layar-utama)
5. [Alur kerja satu pesanan](#5-alur-kerja-satu-pesanan)
6. [Mencatat pesanan baru](#6-mencatat-pesanan-baru)
7. [Menghitung bahan belanja](#7-menghitung-bahan-belanja)
8. [Tagihan, DP 60%, pelunasan, dan PDF Invoice (khusus Pengelola)](#8-tagihan-dp-60-pelunasan-dan-pdf-invoice-khusus-pengelola)
9. [Mengubah status pesanan dan melihat jadwal produksi](#9-mengubah-status-pesanan-dan-melihat-jadwal-produksi)
10. [Mengelola keluhan pelanggan (`/keluhan`)](#10-mengelola-keluhan-pelanggan-keluhan)
11. [Pengingat otomatis (`/notifikasi`)](#11-pengingat-otomatis-notifikasi)
12. [Asisten AI internal (`/chat`)](#12-asisten-ai-internal-chat)
13. [Mengelola menu dan resep (khusus Pengelola)](#13-mengelola-menu-dan-resep-khusus-pengelola)
14. [Analitik, Forecast, Laporan PDF 6 halaman, dan Akun Staf (khusus Pengelola)](#14-analitik-forecast-laporan-pdf-6-halaman-dan-akun-staf-khusus-pengelola)
15. [Kalau ada masalah](#15-kalau-ada-masalah)
16. [Kenapa tampilannya dibuat seperti ini](#16-kenapa-tampilannya-dibuat-seperti-ini)

---

## 1. Halaman publik untuk pelanggan (tanpa login)

Calon pelanggan dapat membuka aplikasi langsung di **[https://cateringsikembar.web.id](https://cateringsikembar.web.id)** tanpa akun:

- **Beranda (`/`):** menampilkan profil layanan Catering Si Kembar, keunggulan, paket unggulan, dan tombol langsung ke WhatsApp resmi mitra.
- **Katalog Paket (`/paket` & `/paket/[slug]`):** menampilkan daftar paket nasi box, prasmanan, dan tumpeng beserta harga per porsi. Pelanggan bisa mengisi formulir rincian acara untuk menghasilkan **draf pesan WhatsApp terstruktur** yang siap dikirim ke admin Catering Si Kembar.
- **Tanya Asisten CS AI (`/tanya`):** chatbot publik untuk menanyakan daftar menu, estimasi total dan DP 60%, minimal order, area pengantaran, hingga mencatat draf keluhan.
  - Untuk keluhan, asisten menampilkan ringkasan terlebih dahulu dan **tidak membuat tiket** sebelum pelanggan membalas **'Ya, konfirmasi'**.
  - Asisten publik secara otomatis menolak pertanyaan di luar katering dan memblokir permintaan data internal (seperti omzet atau SOP dapur).

---

## 2. Siapa bisa melakukan apa (hak akses internal)

Ada dua jenis akun internal. Menu yang tidak boleh dibuka akan disembunyikan otomatis dan dijaga juga oleh server.

| Pekerjaan                                                                        | Staf Dapur (`STAFF`) | Pengelola (`ADMIN`) |
| -------------------------------------------------------------------------------- | :------------------: | :-----------------: |
| Melihat **Dashboard** & **Jadwal Hari Ini** (`/dashboard`, `/jadwal`)            |          Ya          |         Ya          |
| Mencatat dan mengubah **Pesanan** (`/pesanan`)                                   |          Ya          |         Ya          |
| Melihat menu, resep, dan **Hitung Bahan** (`/menu`)                              |          Ya          |         Ya          |
| Mengubah status dapur (Sedang Masak, Siap Antar, Terkirim)                       |          Ya          |         Ya          |
| Melihat dan menindaklanjuti **Keluhan** (`/keluhan`)                             |          Ya          |         Ya          |
| **Pengingat** non-finansial (`/notifikasi`) dan **Asisten AI** (`/chat`)         |          Ya          |         Ya          |
| Menambah atau mengubah menu, harga, dan resep (`/menu`)                          |        Tidak         |         Ya          |
| **Tagihan** (`/tagihan`): terbitkan invoice, catat DP, pelunasan, unduh PDF      |        Tidak         |         Ya          |
| Konfirmasi pesanan tanpa DP (dengan alasan) atau batalkan pesanan terbayar       |        Tidak         |         Ya          |
| **Analitik** (`/analitik`): KPI, unggah rekap, Forecast, AI Insight, Laporan PDF |        Tidak         |         Ya          |
| **Akun Staf & Allowlist WhatsApp** (`/akun`)                                     |        Tidak         |         Ya          |

---

## 3. Masuk ke aplikasi internal

1. Buka **[https://cateringsikembar.web.id/login](https://cateringsikembar.web.id/login)** di browser (Chrome atau Safari), di komputer maupun HP.
2. Isi **nama pengguna** dan **kata sandi** yang diberikan oleh Pengelola.
3. Tekan **Masuk ke Aplikasi**.

> **Catatan untuk asesor / penilai:** demi keamanan, kata sandi akun demo tidak dicantumkan di panduan publik. Minta kredensial akun uji `ADMIN` dan `STAFF` melalui kanal komunikasi terbatas tim A26-CS105.

Untuk keluar dari aplikasi, tekan tombol keluar di bagian bawah sidebar (komputer) atau di menu profil (HP).

---

## 4. Mengenal layar utama

- **Di komputer:** menu navigasi berada di sisi kiri layar dan **dapat diciutkan** menjadi bilah ikon agar area kerja lebih luas.
- **Di HP (`390x844`):** menu utama berada di bilah bawah layar. Tekan tombol menu untuk melihat semua pilihan lainnya.

| Menu                | Rute          | Gunanya                                                                                       |
| ------------------- | ------------- | --------------------------------------------------------------------------------------------- |
| **Dashboard**       | `/dashboard`  | Ringkasan pesanan aktif hari ini dan pintasan tugas cepat                                     |
| **Jadwal Hari Ini** | `/jadwal`     | Daftar pesanan yang harus dimasak hari ini, 7 hari ke depan, atau semua aktif                 |
| **Pesanan**         | `/pesanan`    | Mencatat pesanan baru, melacak progres produksi, dan mengubah status                          |
| **Menu & Bahan**    | `/menu`       | Katalog paket menu, resep per porsi, dan kalkulator bahan belanja                             |
| **Tagihan**         | `/tagihan`    | Invoice, DP 60%, pelunasan, dan unduh PDF Invoice (khusus Pengelola)                          |
| **Keluhan**         | `/keluhan`    | Pantau tiket keluhan pelanggan, prioritas sentimen AI, dan tindak lanjut                      |
| **Asisten AI**      | `/chat`       | Bertanya soal SOP, jadwal, bahan baku, atau KPI (sesuai hak akses)                            |
| **Analitik**        | `/analitik`   | KPI, grafik penjualan, unggah rekap, Forecast, AI Insight, dan Laporan PDF (khusus Pengelola) |
| **Pengingat**       | `/notifikasi` | Pengingat otomatis H-1, saran belanja, tagihan belum lunas, dan ringkasan mingguan            |
| **Akun Staf**       | `/akun`       | Mengelola akun staf/admin dan allowlist nomor WhatsApp internal (khusus Pengelola)            |

**Arti warna pesan di layar:**

| Warna  | Artinya                                                                 |
| ------ | ----------------------------------------------------------------------- |
| Hijau  | Berhasil disimpan atau terverifikasi                                    |
| Kuning | Perlu perhatian, misalnya menu belum punya resep atau menunggu DP       |
| Merah  | Gagal atau input belum lengkap. Baca pesannya, perbaiki, lalu coba lagi |
| Biru   | Informasi status atau proses berjalan                                   |

---

## 5. Alur kerja satu pesanan

Setiap pesanan melewati tahapan berurutan berikut:

```text
Menunggu DP  ->  Dikonfirmasi  ->  Sedang Masak  ->  Siap Antar  ->  Terkirim
     |
     +-> (bisa Dibatalkan sebelum Terkirim sesuai hak akses)
```

| Status           | Artinya                                     | Siapa yang mengubah                             |
| ---------------- | ------------------------------------------- | ----------------------------------------------- |
| **Menunggu DP**  | Pesanan dicatat, DP minimal 60% belum masuk | Otomatis saat pesanan dibuat                    |
| **Dikonfirmasi** | DP minimal 60% sudah dicatat                | **Otomatis** saat Pengelola mencatat DP         |
| **Sedang Masak** | Dapur mulai memasak                         | Staf atau Pengelola                             |
| **Siap Antar**   | Masakan sudah dikemas dan siap dikirim      | Staf atau Pengelola                             |
| **Terkirim**     | Pesanan sudah sampai ke pemesan             | Staf atau Pengelola                             |
| **Dibatalkan**   | Pesanan dibatalkan                          | Staf (jika belum ada pembayaran) atau Pengelola |

---

## 6. Mencatat pesanan baru

1. Buka **Pesanan** (`/pesanan`), lalu tekan **Buat Pesanan Baru**.
2. Isi data pemesan: **Nama pemesan**, **Nomor telepon**, **Tanggal** dan **jam kirim**, serta **Alamat pengantaran**.
3. Pilih paket menu dan isi **jumlah porsi**. Untuk lebih dari satu paket, tekan **Tambah Menu**.
4. Tulis **catatan khusus** bila ada (misalnya sambal dipisah atau sertakan sendok/tisu).
5. Tekan **Simpan Pesanan**.

Pesanan baru otomatis berstatus **Menunggu DP**. Bila ada kolom kosong atau tidak valid (misalnya jumlah porsi `0`), formulir menolak penyimpanan dan menampilkan pesan merah yang jelas di bawah kolom terkait.

---

## 7. Menghitung bahan belanja

Aplikasi menghitung kebutuhan bahan baku otomatis dari resep standar per porsi tanpa pembulatan paksa ke atas.

**Dari halaman Menu & Bahan (`/menu`):**

1. Tekan **Hitung Bahan Menu Ini** pada kartu menu.
2. Pilih jumlah porsi cepat (`10`, `50`, `100`, atau `200`) atau ketik angka sesuai kebutuhan.
3. Daftar bahan otomatis terkonversi ke satuan belanja (gram ke **kg**, ml ke **liter**, lembar/butir ke **pack** sesuai resep). Contoh 100 porsi Nasi Box Ayam Goreng Lengkuas: Beras Putih 150 g x 100 = **15 kg**, Minyak Goreng 30 ml x 100 = **3 liter**.

**Dari pesanan (`/pesanan` atau `/jadwal`):** buka **Detail & Bahan**, lalu tekan **Buka di Kalkulator**. Jika beberapa menu memakai bahan yang sama, jumlahnya otomatis digabung menjadi satu baris.

| Tanda Resep                  | Artinya                                                       |
| ---------------------------- | ------------------------------------------------------------- |
| **Belum Ada Resep** (kuning) | Menu belum memiliki takaran bahan; minta Pengelola melengkapi |
| **Menunggu Cek PIC**         | Takaran ada tetapi belum diverifikasi ulang dengan PIC        |
| **Dicek PIC** (hijau)        | Takaran sudah dicocokkan dengan PIC dan aman dipakai belanja  |

---

## 8. Tagihan, DP 60%, pelunasan, dan PDF Invoice (khusus Pengelola)

### Menerbitkan invoice & mengunduh PDF

1. Buka **Tagihan** (`/tagihan`), lalu tekan **Terbitkan Invoice** dan pilih pesanan.
2. Total tagihan dihitung otomatis (harga menu x porsi). Contoh: 100 box x Rp25.000 = **Rp2.500.000**, DP minimal 60% = **Rp1.500.000**.
3. Buka **Rincian**, lalu tekan **Unduh PDF Invoice** atau **Buka / Cetak PDF** untuk mendapatkan dokumen PDF invoice resmi beridentitas visual Catering Si Kembar.

### Mencatat DP 60% & pelunasan

1. Pada invoice terkait, tekan **Catat DP**, pilih metode bayar (Transfer BCA, Mandiri, BRI, QRIS, atau Tunai), isi nominal, lalu tekan **Simpan Pembayaran**.
2. Jika DP memenuhi batas minimal 60%, status pesanan **otomatis** berubah menjadi **Dikonfirmasi** dan masuk jadwal produksi aktif.
3. Untuk DP di bawah 60% atau konfirmasi tanpa DP atas izin pemilik, centang opsi persetujuan Pengelola dan tuliskan alasannya.
4. Saat sisa pembayaran masuk, tekan **Catat Pelunasan** hingga **Sisa Tagihan** menjadi `Rp0` (status `PAID`).

---

## 9. Mengubah status pesanan dan melihat jadwal produksi

- Buka **Jadwal Hari Ini** (`/jadwal`) untuk melihat pesanan rentang **Hari Ini**, **7 Hari**, atau **Semua Aktif** beserta porsi, kebutuhan bahan, dan catatan khusus.
- Perbarui progres dapur satu langkah berurutan: **Dikonfirmasi** -> **Sedang Masak** -> **Siap Antar** -> **Terkirim**. Pesanan yang sudah **Terkirim** atau **Dibatalkan** terkunci untuk mencegah perubahan tidak sengaja.

---

## 10. Mengelola keluhan pelanggan (`/keluhan`)

Halaman **Keluhan** menampilkan daftar tiket keluhan yang dibuat pelanggan setelah konfirmasi di chatbot `/tanya` atau WhatsApp:

- Setiap tiket memuat kode tiket (misalnya `CMP-YYYYMM-XXXXXXXX`), kategori, ringkasan keluhan, status penanganan, dan label prioritas yang dibantu analisis sentimen AI (`AI-03`).
- Staf dan Pengelola dapat memperbarui status tiket serta menggunakan ringkasan handoff WhatsApp admin untuk menindaklanjuti pelanggan secara langsung.

---

## 11. Pengingat otomatis (`/notifikasi`)

Halaman **Pengingat** menampilkan notifikasi otomatis untuk:

- Pesanan yang akan dikirim besok (`H_MINUS_1`) dan saran bahan belanja (`SHOPPING_LIST`) untuk `STAFF` dan `ADMIN`.
- Pengingat tagihan/DP belum lunas (`DP_REMINDER`) dan ringkasan keuangan mingguan (`WEEKLY_FINANCE_SUMMARY`) khusus `ADMIN`.

Pengingat dapat dikirim melalui **in-app** dan **WhatsApp (WAHA)** hanya ke nomor staf/admin yang terdaftar di allowlist. Pengelola juga dapat menekan pemicu pemrosesan atau mencoba ulang pengiriman yang berstatus gagal tanpa menimbulkan duplikasi.

---

## 12. Asisten AI internal (`/chat`)

Buka **Asisten AI** (`/chat`) untuk bertanya dengan bahasa sehari-hari sesuai hak akses akun:

- **Contoh untuk Staf & Pengelola:** _"Jadwal produksi dapur besok ada pesanan apa saja?"_, _"Apa SOP kebersihan dapur saat pengemasan?"_, _"Hitung bahan untuk 100 box Nasi Box Ayam Goreng Lengkuas"_.
- **Contoh khusus Pengelola (`ADMIN`):** _"Ringkasan penjualan dan KPI bulan ini berapa?"_, _"Ada invoice yang belum lunas?"_, _"Prediksi permintaan nasi box 7 hari ke depan"_, _"Buatkan ringkasan insight bisnis bulan ini"_.
- **Pengelolaan riwayat chat:**
  - Sidebar riwayat percakapan di komputer dapat **diciutkan atau diperlebar** lewat tombol ikon sidebar.
  - Percakapan dapat dikelompokkan ke dalam **Folder / Grup** menggunakan tombol ikon tambah folder, serta diganti nama atau dipindahkan lewat menu titik tiga (`...`).
  - Tombol ikon tempat sampah untuk membersihkan seluruh riwayat dilengkapi **dialog konfirmasi** agar riwayat tidak terhapus tanpa sengaja.

---

## 13. Mengelola menu dan resep (khusus Pengelola)

1. Di halaman **Menu & Bahan** (`/menu`), tekan **Tambah Menu Baru** atau **Edit Menu** untuk mengatur nama, kategori, harga, dan status aktif.
2. Tekan **Kelola Resep** untuk menambahkan bahan baku beserta takaran **per 1 porsi**, satuan dasar (`gram`, `ml`, `butir`, `lembar`), dan satuan belanja (`kg`, `liter`, `pack`). Bahan dengan nama yang sama wajib memakai satuan dasar konsisten agar hitungan lintas menu akurat.
3. Setelah dicocokkan dengan PIC, tekan **Tandai Sudah Dicek PIC**. Jika resep diubah kembali, status verifikasi otomatis di-reset agar dicek ulang.

---

## 14. Analitik, Forecast, Laporan PDF 6 halaman, dan Akun Staf (khusus Pengelola)

- **Dasbor Analitik (`/analitik`):** menampilkan KPI pendapatan, total porsi, grafik tren penjualan, ringkasan sentimen ulasan pelanggan, proyeksi permintaan **Forecast v2** per menu, serta **AI Business Insight** dari SLM lokal Jetson AGX Orin (`qwen3.5-9b`). Data simulasi selalu diberi label sintetis secara jelas.
- **Unggah rekap pesanan (`.csv` / `.xlsx`):** unduh template di halaman Analitik, isi rekap pesanan (nama menu harus cocok dengan katalog), lalu unggah. Validasi berjalan atomik: jika ada baris tidak valid, sistem menolak unggahan dan menampilkan nomor baris yang perlu diperbaiki.
- **Unduh Laporan PDF Eksekutif:** tekan **Unduh Laporan PDF** untuk menghasilkan laporan analitik 6 halaman siap cetak (sampul penuh, kata pengantar, daftar isi 1 halaman, serta Bab I s.d. III berisi ringkasan KPI, sentimen, forecast, dan AI Business Insight).
- **Akun Staf & Allowlist WhatsApp (`/akun`):** menambah atau mengelola akun `STAFF`/`ADMIN` beserta nomor WhatsApp internal yang diizinkan menerima pengingat dan memakai asisten AI internal lewat kanal WhatsApp WAHA.

---

## 15. Kalau ada masalah

| Masalah                                                           | Yang dilakukan                                                              |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Muncul kotak merah _"Gagal memuat..."_                            | Periksa koneksi internet, lalu tekan **Coba Lagi** atau muat ulang halaman  |
| Tidak bisa menyimpan pesanan                                      | Baca pesan validasi merah di bawah kolom isian, perbaiki, lalu simpan ulang |
| Menu **Tagihan**, **Analitik**, atau **Akun Staf** tidak terlihat | Akun Anda berstatus `STAFF`; halaman tersebut khusus `ADMIN`                |
| Hasil hitung bahan kosong untuk satu menu                         | Menu belum punya resep standar; minta Pengelola melengkapinya               |
| Ditolak saat menyimpan resep karena satuan berbeda                | Samakan satuan dasar dengan bahan yang sudah terdaftar di katalog           |
| Diminta masuk ulang secara tiba-tiba                              | Sesi login sudah berakhir; silakan masuk kembali di `/login`                |

---

## 16. Kenapa tampilannya dibuat seperti ini

Aplikasi dirancang khusus agar nyaman dipakai oleh staf senior di dapur, baik di komputer maupun HP:

| Keputusan Desain                                           | Alasannya                                                    |
| ---------------------------------------------------------- | ------------------------------------------------------------ |
| Tombol besar minimal `44 x 44 px`                          | Mudah ditekan jari termasuk saat tangan sibuk di dapur       |
| Huruf isi `16 px` dan angka `tabular-nums`                 | Angka porsi, takaran, dan rupiah rapi dan cepat dibandingkan |
| Tema terang kontras tinggi (WCAG AA)                       | Tetap jelas terbaca di pencahayaan dapur yang terang         |
| Istilah sehari-hari (**Simpan Pesanan**, **Hitung Bahan**) | Tidak membingungkan staf dengan istilah teknis               |
| Navigasi maksimal 2 ketukan + sidebar bisa diciutkan       | Tugas rutin cepat selesai tanpa layar terasa penuh           |
| Menu khusus Pengelola disembunyikan dari Staf              | Layar staf lebih bersih dan data keuangan terlindungi        |

Rincian desain wireframe tersedia di [Mockup UI & Desain Responsif (`FS-01`)](spec/ui-mockup-fs-01.md).
