# Pengukuran Waktu Proses & Uji E2E 100 Nasi Box (`FS-09`)

Dokumen ini mencatat **waktu hitung bahan** dan **waktu penerbitan invoice**: secara manual (baseline) dan dengan sistem, pada skenario **100 nasi box**. Isinya juga hasil uji end-to-end (E2E) internal yang menjadi syarat demonstrasi bersama PIC.

> **Batas klaim.** Semua angka di sini adalah **hasil teramati** pada tanggal dan kondisi yang tercatat. Angka ini tidak membuktikan dampak bisnis. Target penerbitan invoice `< 5 menit` disebut sebagai **potensi**, sesuai [Project Plan](Asah_2026_Project_Plan_A26-CS105.md) dan [PRD](PRD.md).

## Ringkasan status (13 Desember 2026)

| Bagian                                                              | Status                                                                       |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Uji E2E internal 100 nasi box lewat API                             | ✅ Lulus, 5 run ([bagian 3](#3-hasil-uji-e2e-internal-lewat-api))            |
| Kecocokan hitung bahan 10, 50, dan 100 porsi dengan hitungan manual | ✅ Identik ([bagian 3.2](#32-kecocokan-hitung-bahan-dengan-hitungan-manual)) |
| Baseline waktu manual bersama mitra (seharusnya dicatat di M1)      | ⏳ **Belum tercatat.** Perlu dijadwalkan dengan PIC                          |
| Waktu sistem saat demonstrasi bersama PIC                           | ⏳ Menunggu jadwal demo (M4, paling lambat 20 Desember 2026)                 |
| Feedback PIC                                                        | ⏳ Menunggu demo                                                             |

## 1. Apa yang diukur

Ada dua jenis waktu. Keduanya tidak boleh dicampur.

| Jenis                    | Artinya                                                                                               | Cara mengukur                      | Dipakai untuk                                      |
| ------------------------ | ----------------------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------- |
| **Waktu operator**       | Waktu yang dibutuhkan orang dari mulai sampai selesai, termasuk mengetik, membaca, dan menekan tombol | Stopwatch, diukur oleh orang kedua | Perbandingan manual vs sistem (indikator use case) |
| **Waktu respons server** | Waktu sistem memproses satu permintaan                                                                | Skrip `npm run e2e:100-box`        | Bukti sistem tidak menjadi penghambat              |

Perbandingan resmi dengan baseline memakai **waktu operator**. Waktu respons server hanya pelengkap.

### Titik mulai dan selesai

| Proses                          | Mulai                                                            | Selesai                           |
| ------------------------------- | ---------------------------------------------------------------- | --------------------------------- |
| **Hitung bahan** (manual)       | Petugas mulai membaca resep untuk pesanan 100 box                | Daftar belanja lengkap tertulis   |
| **Hitung bahan** (sistem)       | Petugas membuka **Menu & Bahan** atau **Detail & Bahan** pesanan | Daftar bahan tampil di layar      |
| **Penerbitan invoice** (manual) | Petugas mulai menyusun invoice                                   | Invoice siap dikirim ke pelanggan |
| **Penerbitan invoice** (sistem) | Petugas membuka **Tagihan** setelah pesanan tersimpan            | PDF invoice terunduh              |

Input pesanan diukur terpisah, karena pada proses manual pesanan dicatat di Spreadsheet.

## 2. Baseline waktu manual

> ⚠️ **Belum tercatat.** Menurut [Project Plan Minggu 1](Asah_2026_Project_Plan_A26-CS105.md), baseline seharusnya dicatat bersama mitra pada pesanan berikutnya di M1. Sampai dokumen ini ditulis, belum ada catatan baseline di repositori. **Jangan mengisi tabel ini dengan perkiraan.** Isi hanya dari pengukuran langsung bersama PIC.

| Proses               | Waktu (menit:detik) | Tanggal | Sumber / pengukur | Jumlah porsi | Catatan |
| -------------------- | ------------------- | ------- | ----------------- | ------------ | ------- |
| Hitung bahan 100 box | _belum diukur_      |         |                   | 100          |         |
| Penerbitan invoice   | _belum diukur_      |         |                   | 100          |         |

**Kalau baseline tidak bisa diukur langsung** (misalnya tidak ada pesanan 100 box sebelum demo), pilih salah satu cara ini dan tulis caranya di kolom **Sumber**:

1. Minta PIC mengerjakan simulasi pesanan 100 box **secara manual** dengan cara kerja biasa, lalu ukur dengan stopwatch.
2. Kalau hanya ada perkiraan lisan dari PIC, tulis sebagai "estimasi PIC" dan **jangan** dipakai sebagai perbandingan utama.

## 3. Hasil uji E2E internal lewat API

### 3.1 Alur 100 nasi box

**Lingkungan:**

- Tanggal: 13 Desember 2026.
- Mesin lokal: Apple M1, macOS 27, Node.js 24.15.0, PostgreSQL 17.12.
- Database sementara yang dibuat khusus untuk uji, berisi migrasi lengkap dan data seed sintetis. Database dihapus setelah uji.
- Kode: branch PR #90, yaitu `dev` ditambah modul menu `FS-04` dari PR #83.
- Skenario: Nasi Box Ayam Goreng Lengkuas, 100 porsi × Rp25.000, dijalankan **5 kali** dengan pesanan baru setiap run.

**Waktu respons server** (bukan waktu operator):

| Langkah                                 | Median (ms) | Maks (ms) |
| --------------------------------------- | ----------: | --------: |
| 1. Input pesanan 100 box                |           7 |        61 |
| 2. Hitung bahan baku                    |           3 |         5 |
| 3. Terbitkan invoice                    |           4 |        14 |
| 4. Unduh PDF invoice                    |           6 |        16 |
| 5. Catat DP 60%                         |           9 |        14 |
| 6. Catat pelunasan                      |           7 |        11 |
| 7. Muat jadwal produksi                 |           4 |        17 |
| 8. Ubah status sampai Terkirim (3 kali) |          19 |        27 |
| **Total alur**                          |      **59** |           |

Skrip hanya mencatat median dan nilai maksimum, tidak mencatat run mana yang paling lambat. Waktu ini diukur di mesin lokal. Di staging atau VPS hasilnya bisa lebih lama karena jaringan, jadi angka staging perlu diukur terpisah.

**Pemeriksaan kebenaran** (semua lulus):

| Pemeriksaan                                          | Hasil                            |
| ---------------------------------------------------- | -------------------------------- |
| Total tagihan = 100 × harga menu                     | Rp2.500.000 = 100 × Rp25.000 ✅  |
| DP minimal = 60% dari total                          | Rp1.500.000 ✅                   |
| Pesanan otomatis **Dikonfirmasi** setelah DP dicatat | `CONFIRMED` ✅                   |
| Invoice **Lunas** setelah pelunasan                  | `PAID` ✅                        |
| PDF invoice terbentuk dan valid                      | `application/pdf`, 3.145 byte ✅ |
| Pesanan muncul di jadwal produksi pada tanggal acara | ✅                               |
| Hitung bahan 100 box: Beras Putih                    | 15 kg ✅                         |

### 3.2 Kecocokan hitung bahan dengan hitungan manual

Diuji lewat API pada database sementara di tanggal yang sama. Resep: Nasi Box Ayam Goreng Lengkuas (data seed). Hitungan manual = takaran per porsi × jumlah porsi, lalu dikonversi dengan faktor satuan belanja tanpa pembulatan ke atas.

| Bahan (per porsi)              | 10 porsi             | 50 porsi                | 100 porsi              |
| ------------------------------ | -------------------- | ----------------------- | ---------------------- |
| Beras Putih (150 g)            | 1.500 g = 1,5 kg ✅  | 7.500 g = 7,5 kg ✅     | 15.000 g = 15 kg ✅    |
| Ayam Potong (125 g)            | 1.250 g = 1,25 kg ✅ | 6.250 g = 6,25 kg ✅    | 12.500 g = 12,5 kg ✅  |
| Lengkuas Parut (20 g)          | 200 g ✅             | 1.000 g = 1 kg ✅       | 2.000 g = 2 kg ✅      |
| Minyak Goreng (30 ml)          | 300 ml ✅            | 1.500 ml = 1,5 liter ✅ | 3.000 ml = 3 liter ✅  |
| Daun Salam (1 lembar, 50/pack) | 10 lembar ✅         | 50 lembar = 1 pack ✅   | 100 lembar = 2 pack ✅ |
| Tahu Putih (1 butir, 10/pack)  | 10 butir = 1 pack ✅ | 50 butir = 5 pack ✅    | 100 butir = 10 pack ✅ |

Semua 18 nilai **identik** dengan hitungan manual. Penggabungan beberapa menu juga benar: Beras Putih 150 g × 100 (Ayam Lengkuas) + 150 g × 50 (Rendang) = **22,5 kg**.

> Resep di atas adalah **data seed sintetis**. Saat demonstrasi, ulangi pemeriksaan ini dengan resep yang sudah dicocokkan PIC (berstatus **Dicek PIC** di aplikasi).

### 3.3 Menjalankan ulang

Skrip [`scripts/e2e-100-box.mjs`](../scripts/e2e-100-box.mjs) **membuat pesanan, invoice, dan pembayaran sungguhan**, jadi jalankan hanya pada database lokal atau database uji.

```sh
# API lokal sudah berjalan (npm run dev:api) dengan data seed
npm run e2e:100-box

# Target lain, jumlah run, atau menu lain
E2E_API_BASE=http://127.0.0.1:3001/api/v1 E2E_RUNS=10 E2E_MENU_NAME="Rendang" npm run e2e:100-box
```

Akun default memakai akun seed pengembangan. Untuk lingkungan lain, isi `E2E_ADMIN_USERNAME` dan `E2E_ADMIN_PASSWORD`. Skrip butuh endpoint `/api/v1/menus` dari `FS-04` (#83).

## 4. Formulir demonstrasi bersama PIC

Gunakan bagian ini saat demo M4. Satu orang menjalankan aplikasi dan orang lain memegang stopwatch. Salin tabel ke Spreadsheet pengujian bersama, lalu tempel hasil akhirnya di sini.

**Persiapan:**

- [ ] Resep menu yang dipakai sudah berstatus **Dicek PIC**.
- [ ] Akun Pengelola dan staf siap, dan aplikasi terbuka di perangkat yang akan dipakai PIC.
- [ ] Data pesanan uji sudah disepakati (nama pemesan, tanggal, alamat, 100 box).
- [ ] Stopwatch siap, dan titik mulai serta selesai sudah dibacakan ([bagian 1](#titik-mulai-dan-selesai)).

**Langkah dan hasil:**

| #   | Langkah                                                  | Lulus? | Waktu operator | Catatan |
| --- | -------------------------------------------------------- | :----: | -------------- | ------- |
| 1   | Input pesanan 100 nasi box                               |   ☐    |                |         |
| 2   | Hitung bahan baku 100 box                                |   ☐    |                |         |
| 3   | Terbitkan invoice dan unduh PDF                          |   ☐    |                |         |
| 4   | Catat DP 60%, pesanan otomatis **Dikonfirmasi**          |   ☐    |                |         |
| 5   | Catat pelunasan, sisa tagihan Rp0                        |   ☐    |                |         |
| 6   | Pesanan tampil di **Jadwal Hari Ini** pada tanggal acara |   ☐    |                |         |
| 7   | Dasbor jadwal terbaca jelas di ponsel PIC                |   ☐    |                |         |

**Perbandingan dengan baseline:**

| Proses               | Manual ([bagian 2](#2-baseline-waktu-manual)) | Sistem (demo) | Tanggal demo | Pengukur |
| -------------------- | --------------------------------------------- | ------------- | ------------ | -------- |
| Hitung bahan 100 box |                                               |               |              |          |
| Penerbitan invoice   |                                               |               |              |          |

**Feedback PIC:**

| Pertanyaan                                                          | Jawaban PIC |
| ------------------------------------------------------------------- | ----------- |
| Apakah hasil hitung bahan sesuai dengan hitungan dapur?             |             |
| Apakah invoice sudah sesuai format yang biasa dikirim ke pelanggan? |             |
| Bagian mana yang paling membantu?                                   |             |
| Bagian mana yang membingungkan atau perlu diperbaiki?               |             |
| Apakah tulisan dan tombol mudah dibaca di ponsel?                   |             |

## 5. Hal yang belum tercakup

- Baseline manual dan waktu operator saat demo belum diukur (lihat [bagian 2](#2-baseline-waktu-manual) dan [bagian 4](#4-formulir-demonstrasi-bersama-pic)).
- Uji E2E di atas lewat API saja. Alur lewat antarmuka web di desktop (1440 × 900) dan ponsel (390 × 844) perlu dicoba saat demo.
- Uji pengingat otomatis (anti-duplikasi cron dan kegagalan kanal) dicatat terpisah bersama `OPS-09` (#78).
