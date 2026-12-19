# Protokol Uji Kemudahan Penggunaan (Usability Testing) - Staf Senior & Pengelola

**Tim:** A26-CS105 · **Mitra UMKM:** Catering Si Kembar · **Acuan Desain:** [`docs/spec/ui-mockup-fs-01.md`](../spec/ui-mockup-fs-01.md) & [`docs/user-manual.md`](../user-manual.md) · **Diperbarui:** 19 Desember 2026

> **Status Pelaksanaan Jujur:** Kesiapan antarmuka ramah staf senior pada seluruh rute utama telah lolos verifikasi teknis otomatis (Playwright Live E2E `23/23` PASS dan audit mobile `390x844` pada 7 rute dengan `0` horizontal overflow di `https://cateringsikembar.web.id`). Adapun **pengujian langsung bersama staf dan PIC UMKM Catering Si Kembar belum dilaksanakan** dan dijadwalkan pada sesi demo resmi bersama mitra. Dokumen ini menjadi protokol baku dan lembar pencatatan untuk sesi tersebut tanpa mengarang angka hasil uji.

---

## 1. Tujuan & Standar Desain yang Diverifikasi

Menguji kemudahan penggunaan aplikasi **Smart Catering** bagi pengguna utama UMKM (Pengelola `ADMIN` dan Staf Dapur `STAFF`, termasuk staf berusia senior) dengan tolok ukur desain `FS-01`:

- Ukuran teks isi minimal `16px` dengan format angka `tabular-nums`.
- Target sentuh tombol dan tautan minimal `44 x 44 px`.
- Tema terang berkontras tinggi sesuai **WCAG AA (`>= 4.5:1`)**.
- Navigasi ke fitur utama maksimal **2 ketukan** (sidebar desktop collapsible dan bottom navigation 5 slot di ponsel).
- Istilah tombol menggunakan kata kerja operasional sehari-hari (_Simpan Pesanan_, _Hitung Bahan_, _Catat DP_).

---

## 2. Daftar 6 Tugas Uji Utama

Setiap peserta diminta menyelesaikan 6 tugas operasional inti berikut pada aplikasi live `https://cateringsikembar.web.id` tanpa bantuan teknis terlebih dahulu (fasilitator hanya mencatat apabila peserta membutuhkan arahan):

| Kode     | Tugas Uji                                                                                                | Rute                     | Peran Uji         | Kriteria Keberhasilan                                                                                                                                                              |
| -------- | -------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **U-01** | **Masuk ke aplikasi** menggunakan nama pengguna dan kata sandi akun uji.                                 | `/login` -> `/dashboard` | `STAFF` & `ADMIN` | Peserta berhasil login dan memahami ringkasan beranda tanpa bingung mencari tombol masuk.                                                                                          |
| **U-02** | **Membaca jadwal pesanan aktif** (membedakan pesanan Hari Ini, 7 Hari, dan status dapur).                | `/jadwal`                | `STAFF` & `ADMIN` | Peserta dapat menyebutkan menu, jumlah porsi, dan tanggal acara dari jadwal aktif dalam <= 2 ketukan.                                                                              |
| **U-03** | **Mencatat pesanan baru** (isi pelanggan, tanggal acara, pilih menu, porsi, lalu simpan).                | `/pesanan`               | `STAFF` & `ADMIN` | Pesanan baru tersimpan sukses dengan tanda konfirmasi jelas; pesan kesalahan validasi terbaca bila kolom kosong.                                                                   |
| **U-04** | **Membaca resep standar dan menghitung kebutuhan bahan baku** untuk 10, 50, atau 100 porsi.              | `/menu`                  | `STAFF` & `ADMIN` | Peserta menemukan menu, mengubah jumlah porsi pada kalkulator, dan membaca total bahan dalam satuan jelas (`kg`/`gr`/`butir`).                                                     |
| **U-05** | **Mencatat pembayaran DP minimal 60%** pada tagihan dan memeriksa perubahan status pesanan.              | `/tagihan`               | `ADMIN`           | Pembayaran DP >= 60% berhasil tercatat, sisa tagihan terhitung otomatis, status pesanan berubah menjadi terkonfirmasi (`CONFIRMED`), dan tombol unduh Invoice PDF mudah ditemukan. |
| **U-06** | **Membuka jadwal pesanan di ponsel** (layar seluler `~390x844`) dan berpindah menu lewat navigasi bawah. | `/jadwal` (mobile)       | `STAFF` & `ADMIN` | Seluruh informasi jadwal terbaca tanpa geser layar ke samping (`0` horizontal overflow) dan tombol nyaman diketuk ibu jari.                                                        |

---

## 3. Verifikasi Kesiapan Teknis Sebelum Sesi Mitra (Terverifikasi 18 Des 2026)

| Aspek Kesiapan                                          | Metode Verifikasi                                                  | Hasil Aktual                          | Bukti                                                      |
| ------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------- | ---------------------------------------------------------- |
| Alur Login, RBAC `ADMIN` vs `STAFF`, & Navigasi         | Playwright `02-rbac-matrix.spec.ts` pada `cateringsikembar.web.id` | **PASS**                              | [Ringkasan Pengujian](ringkasan-pengujian-dan-evaluasi.md) |
| Katalog Menu & Kalkulator Bahan (`10`/`50`/`100` porsi) | Playwright `05-menu-recipe-calculator.spec.ts` & `e2e:100-box`     | **PASS** (`18/18` bahan cocok manual) | [Pengukuran Waktu Proses](../pengukuran-waktu-proses.md)   |
| Input Pesanan, Catat DP 60%, & Unduh Invoice PDF        | Playwright `06-orders-finance-pdf.spec.ts`                         | **PASS**                              | [Ringkasan Pengujian](ringkasan-pengujian-dan-evaluasi.md) |
| Keterbacaan & Tata Letak Ponsel (`390x844`)             | Playwright `09-mobile-responsive-audit.spec.ts` (7 rute)           | **PASS** (`0` overflow)               | [Ringkasan Pengujian](ringkasan-pengujian-dan-evaluasi.md) |

---

## 4. Lembar Pencatatan Sesi Uji Bersama Mitra (Diisi Saat Demo PIC)

- **Tanggal Sesi:** `[Belum dilaksanakan - menunggu jadwal demo PIC]`
- **Lokasi / Perangkat:** `[Diisi saat sesi: Laptop / Ponsel Android staf]`
- **Peserta:** `[Nama / Peran staf & Pengelola Catering Si Kembar]`

| Kode     | Tugas                                | Status (`Mandiri` / `Dibantu` / `Gagal`) | Durasi (detik) | Catatan Kendala / Masukan Peserta |
| -------- | ------------------------------------ | ---------------------------------------- | -------------- | --------------------------------- |
| **U-01** | Masuk ke aplikasi (`/login`)         | _Menunggu sesi_                          | -              | -                                 |
| **U-02** | Membaca jadwal pesanan (`/jadwal`)   | _Menunggu sesi_                          | -              | -                                 |
| **U-03** | Mencatat pesanan baru (`/pesanan`)   | _Menunggu sesi_                          | -              | -                                 |
| **U-04** | Membaca & menghitung bahan (`/menu`) | _Menunggu sesi_                          | -              | -                                 |
| **U-05** | Mencatat DP minimal 60% (`/tagihan`) | _Menunggu sesi_                          | -              | -                                 |
| **U-06** | Membuka jadwal di ponsel (`390x844`) | _Menunggu sesi_                          | -              | -                                 |

### Pertanyaan Evaluasi Singkat Pasca-Sesi (Skala 1-5)

1. Seberapa mudah ukuran huruf dan tombol dibaca pada layar ponsel/komputer? (`[ ] / 5`)
2. Seberapa jelas istilah menu dan tombol dalam bahasa sehari-hari dapur? (`[ ] / 5`)
3. Bagian mana yang paling membantu atau masih membingungkan saat mencatat pesanan dan menghitung bahan? (`[Catatan verbatim PIC]`)
