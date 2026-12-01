# Kamus Data Resmi (Data Dictionary) — Smart Catering / Catering Si Kembar (A26-CS105)

**Issue Referensi:** `DS-03` (Kamus Data & Penyelarasan Skema)  
**Target Konsumen:** Data Science (`DS-01`–`DS-06`), Full-Stack (`FS-02`, `FS-04`, `FS-05`, `FS-06`, `FS-08`), AI Engineering (`AI-02`, `AI-03`, `AI-05`, `AI-06`)  
**Acuan Skema:** Dataset bersih `DS-01` (`data/processed/*`), kontrak `PRD §4.3`, skema Prisma `FS-02` (`packages/db/prisma/schema.prisma`), dan kalkulator bahan `FS-04`  
**Terakhir Diperbarui:** Desember 2026

Dokumen ini adalah **referensi tunggal (_single source of truth_)** untuk struktur tabel, penamaan kolom, tipe data, rentang nilai valid, enum resmi, standar satuan bahan pangan, faktor konversi, serta aturan guardrail `is_synthetic` pada proyek Smart Catering.

---

## 1. Konvensi Umum & Enum Resmi (`PRD §4.3` & `FS-02`)

### 1.1 Konvensi Tipe, Format & Privasi

- **Format Tanggal:** ISO 8601 `YYYY-MM-DD` (kolom string pada CSV/Parquet; `DateTime` pada PostgreSQL/Prisma).
- **Mata Uang:** Rupiah bilangan bulat (`int64` / `Int`, tanpa desimal _floating-point_) untuk mencegah galat pembulatan.
- **Konvensi Penamaan Kolom:** `snake_case` pada berkas analitik CSV/Parquet (`data/processed/`, `data/synthetic/`); `camelCase` pada model Prisma/JSON API (`FS-02`–`FS-08`). Pemetaan keduanya dicantumkan pada setiap tabel.
- **Zero-PII & Zero-Gaji:** Nama asli pelanggan disamarkan ke `CUST_001`..`CUST_330` / `CUST_UNKNOWN`, alamat dibatasi tingkat Kelurahan/Kecamatan/Kota (tanpa jalan/nomor rumah), serta **0 baris** nomor telepon asli, email, rekening bank, maupun data gaji karyawan (`employees.csv` diblokir total).

### 1.2 Daftar Enum Resmi Lintas Modul

| Enum                   | Nilai Valid Resmi                                                                | Berlaku Pada                                                     | Catatan Penyelarasan                                                                                                                    |
| :--------------------- | :------------------------------------------------------------------------------- | :--------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| **`OrderStatus`**      | `DRAFT`, `CONFIRMED`, `IN_PREPARATION`, `READY`, `DELIVERED`, `CANCELLED`        | `orders_clean.order_status`, `Order.status` (`FS-02`)            | Dataset historis `DS-01` menggunakan `{CONFIRMED, CANCELLED}`; DB transaksional `FS-02` menggunakan seluruh 6 status siklus operasional |
| **`PaymentStatus`**    | `UNPAID`, `PARTIALLY_PAID`, `PAID`                                               | `orders_clean.payment_status`, `Invoice.paymentStatus` (`FS-02`) | Ketat 3 nilai (`0 UNKNOWN`); pembatalan tidak pernah dicatat di `payment_status`, melainkan di `OrderStatus = CANCELLED`                |
| **`PaymentType`**      | `DOWN_PAYMENT`, `FINAL_PAYMENT`                                                  | `payments_clean.payment_type`, `Payment.paymentType` (`FS-02`)   | Dipetakan dari label mentah `dp` → `DOWN_PAYMENT` dan `pelunasan` → `FINAL_PAYMENT`                                                     |
| **`MenuGroup`**        | `ayam`, `daging`, `ikan`, `nasi_spesial`, `vegetarian`                           | `menus_clean.menu_group`, `order_items_clean.menu_group`         | Pengelompokan bahan utama pada `DS-01`; selaras kategori katalog `FS-02` (`Nasi Box`, `Prasmanan`, `Snack Box`)                         |
| **`RelevanceLabel`**   | `relevant`, `out_of_domain`                                                      | `relevance_dataset.label` (`AI-02`)                              | Klasifikasi biner 2 kelas (tanpa multi-intent); dipetakan ke boolean `ChatLog.isRelevant` di DB                                         |
| **`SentimentLabel`**   | `positive`, `negative`                                                           | `sentiment_dataset.sentiment`, `Feedback.sentiment` (`AI-03`)    | Klasifikasi sentimen 2 kelas                                                                                                            |
| **`DatasetSplit`**     | `train`, `test`                                                                  | `relevance_dataset.split`, `sentiment_dataset.split`             | Pemisahan ketat anti-_data leakage_ (0 overlap teks/ID antara `train` dan `test`)                                                       |
| **`NotificationType`** | `H_MINUS_1`, `DP_REMINDER`, `SHOPPING_LIST`, `WEEKLY_FINANCE_SUMMARY`, `GENERAL` | `NotificationLog.type` (`FS-02`, `FS-09`)                        | Enum pengingat otomatis sistem                                                                                                          |

---

## 2. Definisi Lengkap Tabel & Kolom

### 2.1 Tabel `orders` (Pesanan — Header Transaksi)

- **Berkas `DS-01`:** `data/processed/orders_clean.csv` & `orders_clean.parquet` (`883` baris, `25` kolom, `is_synthetic = False`)
- **Padanan DB `FS-02`:** Model `Order` (`orders`) + ringkasan status tagihan pada `Invoice` (`invoices`)
- **Primary Key:** `order_ref_id` (`ORD-001`..`ORD-900`, dipertahankan sesuai ID sumber tanpa _renumbering_ setelah 17 _invalid records_ diisolasi)

| Kolom (`DS-01`)         | Padanan `FS-02`               | Tipe Data | Nullable | Rentang Nilai Valid / Format                                                                                                                                                                   | Deskripsi                                                                               |
| :---------------------- | :---------------------------- | :-------- | :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| `order_ref_id`          | `Order.orderNumber`           | `string`  | Tidak    | Pola `^ORD-\d{3}$` (`ORD-001`..`ORD-900`), unik                                                                                                                                                | Kode referensi pesanan sumber; kunci relasi ke `order_items_clean` dan `payments_clean` |
| `order_date`            | `Order.createdAt` (date)      | `string`  | Tidak    | ISO `YYYY-MM-DD` (aktual: `2025-02-03` s.d. `2026-11-25`)                                                                                                                                      | Tanggal pesanan dicatat oleh admin                                                      |
| `event_date`            | `Order.eventDate`             | `string`  | Ya       | ISO `YYYY-MM-DD` (aktual: `2025-02-09` s.d. `2026-12-20`) atau `NULL`                                                                                                                          | Tanggal pelaksanaan acara; acuan filter periode default dasbor (`DS-02`/`FS-08`)        |
| `is_event_date_missing` | _(flag audit DS)_             | `boolean` | Tidak    | `true`, `false` (`7` baris `true` pada `orders_clean`)                                                                                                                                         | Penanda bahwa `event_date` kosong pada sumber asli dan tidak diimputasi paksa           |
| `customer_id`           | `Order.customerId`            | `string`  | Tidak    | Pola `^CUST_(?:\d{3}\|UNKNOWN)$` (`276` ID unik pada `orders_clean`)                                                                                                                           | Identitas pemesan yang telah dianonimkan (0 PII riil)                                   |
| `customer_category`     | `Customer.notes` (kategori)   | `string`  | Tidak    | 9 kategori (`Acara Keluarga`, `Instansi Pemerintahan`, `Kampus / Fakultas`, `Komunitas Sosial`, `Perusahaan Swasta`, `Rumah Ibadah`, `Sekolah / Yayasan`, `Tidak Diketahui`, `Tidak Tercatat`) | Kategori segmen pemesan hasil ekstraksi anonimisasi                                     |
| `kelurahan`             | `Order.deliveryAddress` (lvl) | `string`  | Tidak    | Nama kelurahan di Kota Yogyakarta atau `UNKNOWN` (`46` nilai unik)                                                                                                                             | Lokasi pengiriman dibatasi tingkat kelurahan (alamat jalan/nomor rumah dihapus)         |
| `kecamatan`             | `Order.deliveryAddress` (lvl) | `string`  | Tidak    | Nama kecamatan di Kota Yogyakarta atau `UNKNOWN` (`15` nilai unik)                                                                                                                             | Kecamatan lokasi pengiriman                                                             |
| `city`                  | `Order.deliveryAddress` (lvl) | `string`  | Tidak    | `Kota Yogyakarta`                                                                                                                                                                              | Kota lokasi layanan Catering Si Kembar                                                  |
| `menu_id`               | _(agregasi `OrderItem`)_      | `string`  | Tidak    | Daftar `MNU-001`..`MNU-010` dipisahkan `\|`                                                                                                                                                    | Gabungan kode menu baku pada satu pesanan (mendukung pesanan _multi-menu_)              |
| `menu_name`             | _(agregasi `OrderItem`)_      | `string`  | Tidak    | Gabungan nama menu baku dipisahkan `+`                                                                                                                                                         | Ringkasan nama menu baku yang dipesan                                                   |
| `item_count`            | `COUNT(OrderItem)`            | `int64`   | Tidak    | Integer `>= 1` (aktual: `1` s.d. `3`)                                                                                                                                                          | Jumlah jenis menu berbeda dalam satu transaksi pesanan                                  |
| `portions`              | `SUM(OrderItem.portion)`      | `int64`   | Tidak    | Integer `> 0` (aktual: `25` s.d. `1.000`)                                                                                                                                                      | Total akumulasi porsi seluruh item dalam pesanan                                        |
| `unit`                  | _(satuan produk jadi)_        | `string`  | Tidak    | `box`                                                                                                                                                                                          | Satuan baku paket pesanan                                                               |
| `total_price`           | `SUM(OrderItem.subtotal)`     | `int64`   | Tidak    | Rupiah integer `> 0` (aktual: `450.000` s.d. `19.000.000`)                                                                                                                                     | Subtotal nilai item menu berdasarkan tarif historis 2025 vs 2026                        |
| `addons_subtotal`       | _(subtotal add-on)_           | `int64`   | Tidak    | Rupiah integer `>= 0` (aktual: `0` s.d. `3.335.000`)                                                                                                                                           | Total nilai tambahan (_add-on_) pesanan untuk rekonsiliasi tagihan                      |
| `gross_total_price`     | `Order.totalAmount`           | `int64`   | Tidak    | Rupiah integer `> 0`, `total_price + addons_subtotal` (`450.000` s.d. `19.000.000`)                                                                                                            | Nilai tagihan bruto total pesanan                                                       |
| `payment_status`        | `Invoice.paymentStatus`       | `string`  | Tidak    | Enum `PaymentStatus`: `UNPAID`, `PARTIALLY_PAID`, `PAID`                                                                                                                                       | Status pelunasan tagihan (100% patuh enum `PRD §4.3` & `FS-02`)                         |
| `order_status`          | `Order.status`                | `string`  | Tidak    | Enum `OrderStatus`: `CONFIRMED`, `CANCELLED` (DB `FS-02`: 6 nilai enum)                                                                                                                        | Status operasional pesanan; pembatalan dicatat eksklusif pada kolom ini                 |
| `order_note`            | `Order.notes`                 | `string`  | Ya       | Teks bebas non-PII atau kosong (`""`)                                                                                                                                                          | Catatan operasional pesanan (level pedas, jam antar, permintaan khusus)                 |
| `addons_note`           | `OrderItem.notes`             | `string`  | Ya       | Teks bebas non-PII atau kosong (`""`)                                                                                                                                                          | Catatan rincian _add-on_ yang diekstrak dari catatan mentah                             |
| `is_synthetic`          | `Order.isSynthetic`           | `boolean` | Tidak    | `true`, `false` (`false` untuk 100% `data/processed/`)                                                                                                                                         | Flag wajib pemisah data primer UMKM (`false`) vs data simulasi (`true`)                 |
| `is_outlier_iqr`        | _(flag audit DS)_             | `boolean` | Tidak    | `true`, `false` (`true` jika `portions > 212.5`)                                                                                                                                               | Flag outlier statistik metode IQR (transaksi sah tidak dihapus)                         |
| `is_outlier_portions`   | _(flag audit DS)_             | `boolean` | Tidak    | `true`, `false` (`true` jika `portions >= 500`, yaitu `ORD-743` & `ORD-801`)                                                                                                                   | Flag pesanan skala besar / kandidat typo 10x yang menunggu konfirmasi PIC               |
| `outlier_reason`        | _(catatan audit DS)_          | `string`  | Ya       | Teks alasan pelabelan outlier atau kosong (`""`)                                                                                                                                               | Penjelasan rasional mengapa outlier dipertahankan                                       |

---

### 2.2 Tabel `order_items` (Rincian Item Menu per Pesanan)

- **Berkas `DS-01`:** `data/processed/order_items_clean.csv` & `order_items_clean.parquet` (`1.438` baris, `20` kolom, `is_synthetic = False`)
- **Padanan DB `FS-02`:** Model `OrderItem` (`order_items`)
- **Relasi:** `order_ref_id` → `orders_clean.order_ref_id` (100% cocok); `menu_id` → `menus_clean.menu_id`. Tabel ini merupakan input granularitas **per menu** bagi `DS-02` (menu favorit), `DS-04`/`DS-05` (forecasting permintaan per menu), dan `FS-04` (kalkulator bahan).

| Kolom (`DS-01`)         | Padanan `FS-02`            | Tipe Data | Nullable | Rentang Nilai Valid / Format                                             | Deskripsi                                                                        |
| :---------------------- | :------------------------- | :-------- | :------- | :----------------------------------------------------------------------- | :------------------------------------------------------------------------------- |
| `order_ref_id`          | `OrderItem.orderId`        | `string`  | Tidak    | Pola `^ORD-\d{3}$` (`883` nilai unik)                                    | Foreign key ke pesanan induk (`orders_clean.order_ref_id`)                       |
| `order_date`            | `Order.createdAt` (date)   | `string`  | Tidak    | ISO `YYYY-MM-DD`                                                         | Tanggal pesanan (denormalisasi untuk analitik/forecasting)                       |
| `event_date`            | `Order.eventDate`          | `string`  | Ya       | ISO `YYYY-MM-DD` atau `NULL` (`9` baris item pada `7` order missing)     | Tanggal acara (acuan deret waktu permintaan dapur)                               |
| `is_event_date_missing` | _(flag audit DS)_          | `boolean` | Tidak    | `true`, `false`                                                          | Penanda `event_date` kosong pada data sumber                                     |
| `customer_id`           | `Order.customerId`         | `string`  | Tidak    | Pola `^CUST_(?:\d{3}\|UNKNOWN)$`                                         | ID pelanggan teranonimisasi                                                      |
| `customer_category`     | `Customer.notes`           | `string`  | Tidak    | 9 kategori segmen pelanggan                                              | Kategori segmen pelanggan                                                        |
| `kelurahan`             | `Order.deliveryAddress`    | `string`  | Tidak    | Nama kelurahan / `UNKNOWN`                                               | Kelurahan lokasi pengiriman                                                      |
| `kecamatan`             | `Order.deliveryAddress`    | `string`  | Tidak    | Nama kecamatan / `UNKNOWN`                                               | Kecamatan lokasi pengiriman                                                      |
| `city`                  | `Order.deliveryAddress`    | `string`  | Tidak    | `Kota Yogyakarta`                                                        | Kota lokasi pengiriman                                                           |
| `menu_id`               | `OrderItem.menuId`         | `string`  | Tidak    | `MNU-001` s.d. `MNU-010`                                                 | Foreign key ke katalog menu baku (`menus_clean.menu_id`)                         |
| `menu_name`             | `OrderItem.menuName`       | `string`  | Tidak    | 10 nama menu baku resmi                                                  | Snapshot nama menu baku saat transaksi                                           |
| `menu_group`            | `Menu.category` (sub-grup) | `string`  | Tidak    | Enum `MenuGroup`: `ayam`, `daging`, `ikan`, `nasi_spesial`, `vegetarian` | Kelompok protein/bahan utama menu                                                |
| `portions`              | `OrderItem.portion`        | `int64`   | Tidak    | Integer `> 0` (aktual: `15` s.d. `1.000`)                                | Jumlah porsi untuk item menu terkait pada pesanan ini                            |
| `unit`                  | _(satuan produk jadi)_     | `string`  | Tidak    | `box`                                                                    | Satuan baku item pesanan                                                         |
| `unit_price`            | `OrderItem.unitPrice`      | `int64`   | Tidak    | Rupiah integer `> 0` (aktual: `18.000` s.d. `36.000`)                    | Snapshot harga satuan menu (tarif 2025 vs 2026; di backend wajib dari DB `Menu`) |
| `total_price`           | `OrderItem.subtotal`       | `int64`   | Tidak    | Rupiah integer `> 0`, `portions × unit_price` (`270.000`–`19.000.000`)   | Subtotal harga item menu                                                         |
| `payment_status`        | `Invoice.paymentStatus`    | `string`  | Tidak    | Enum `PaymentStatus`: `UNPAID`, `PARTIALLY_PAID`, `PAID`                 | Status pembayaran pesanan induk                                                  |
| `order_status`          | `Order.status`             | `string`  | Tidak    | Enum `OrderStatus`: `CONFIRMED`, `CANCELLED`                             | Status operasional pesanan induk                                                 |
| `is_synthetic`          | `Order.isSynthetic`        | `boolean` | Tidak    | `true`, `false` (`false` untuk 100% `data/processed/`)                   | Penanda sumber data primer vs sintetis                                           |
| `is_outlier_portions`   | _(flag audit DS)_          | `boolean` | Tidak    | `true`, `false` (`portions >= 500` atau `> item_iqr_upper`)              | Penanda outlier porsi pada level item                                            |

---

### 2.3 Tabel `menus` (Katalog Menu Baku)

- **Berkas `DS-01`:** `data/processed/menus_clean.csv` (`10` baris, `6` kolom, `is_synthetic = False`)
- **Padanan DB `FS-02`:** Model `Menu` (`menus`: `id`, `name`, `category`, `price`, `description`, `isActive`)
- **Aturan Bisnis (`FS-05`):** Tabel `Menu` di PostgreSQL adalah sumber tunggal harga satuan (`unitPrice`); client tidak boleh memanipulasi harga.

| Kolom (`DS-01`) | Padanan `FS-02` | Tipe Data | Nullable | Rentang Nilai Valid / Format                                             | Deskripsi                                                  |
| :-------------- | :-------------- | :-------- | :------- | :----------------------------------------------------------------------- | :--------------------------------------------------------- |
| `menu_id`       | `Menu.id`       | `string`  | Tidak    | Pola `^MNU-\d{3}$` (`MNU-001`..`MNU-010`), unik                          | Primary key katalog menu baku                              |
| `menu_name`     | `Menu.name`     | `string`  | Tidak    | String non-kosong unik (10 nama paket resmi)                             | Nama menu baku hasil penyeragaman 45 variasi penulisan raw |
| `menu_group`    | `Menu.category` | `string`  | Tidak    | Enum `MenuGroup`: `ayam`, `daging`, `ikan`, `nasi_spesial`, `vegetarian` | Kelompok bahan/lauk utama menu                             |
| `selling_price` | `Menu.price`    | `int64`   | Tidak    | Rupiah integer `> 0` (tarif 2026: `19.000` s.d. `36.000`)                | Harga jual resmi per 1 box (tarif 2026)                    |
| `unit`          | _(implisit)_    | `string`  | Tidak    | `box` (atau `porsi` untuk prasmanan)                                     | Satuan jual menu                                           |
| `is_synthetic`  | _(audit DS)_    | `boolean` | Tidak    | `false` (100% katalog primer)                                            | Penanda bahwa katalog berasal dari data primer UMKM        |

> **Catatan Konfirmasi PIC (`[Menunggu Konfirmasi PIC]`):** Penyelarasan akhir harga resmi 2026 dan variasi nama katalog (`MNU-001`..`MNU-010` vs paket tambahan Prasmanan/Snack Box pada `FS-02`/`FS-04`) dikonfirmasi bersama pengelola Catering Si Kembar.

---

### 2.4 Tabel `payments` (Catatan Transaksi Pembayaran)

- **Berkas `DS-01`:** `data/processed/payments_clean.csv` (`1.445` baris, `6` kolom, `832` order unik, `is_synthetic = False`)
- **Padanan DB `FS-02`:** Model `Payment` (`payments`: `id`, `invoiceId`, `paymentType`, `amount`, `method`, `paidAt`, `notes`, `receiptUrl`)
- **Aturan Integritas Referensial (`DS-01`):**
  1. `payments_clean.order_id ⊆ orders_clean.order_ref_id` (`0` _orphan payments_; 32 pembayaran milik 17 order invalid telah disaring).
  2. `paid_date >= order_date` (`0` pelanggaran).
  3. `SUM(amount per order_id) <= gross_total_price` (`0` _overpaid_).

| Kolom (`DS-01`) | Padanan `FS-02`       | Tipe Data | Nullable   | Rentang Nilai Valid / Format                               | Deskripsi                                                                       |
| :-------------- | :-------------------- | :-------- | :--------- | :--------------------------------------------------------- | :------------------------------------------------------------------------------ |
| `payment_id`    | `Payment.id`          | `string`  | Tidak      | String ID transaksi unik (mis. `PAY-0001`..`PAY-1477`)     | Primary key transaksi pembayaran                                                |
| `order_id`      | `Invoice.orderId`     | `string`  | Tidak      | Pola `^ORD-\d{3}$` ∈ `orders_clean.order_ref_id`           | Foreign key ke pesanan terkait (terhubung via `Invoice` pada `FS-02`)           |
| `payment_type`  | `Payment.paymentType` | `string`  | Tidak      | Enum `PaymentType`: `DOWN_PAYMENT`, `FINAL_PAYMENT`        | Tahap pembayaran (uang muka DP minimal 60% atau pelunasan akhir)                |
| `amount`        | `Payment.amount`      | `int64`   | Tidak      | Rupiah integer `> 0` (aktual: `135.000` s.d. `11.850.000`) | Nominal uang yang diterima pada transaksi pembayaran tersebut                   |
| `paid_date`     | `Payment.paidAt`      | `string`  | Tidak      | ISO `YYYY-MM-DD` (aktual: `2025-02-04` s.d. `2026-11-25`)  | Tanggal pembayaran diterima (`paid_date >= order_date`)                         |
| `is_synthetic`  | _(via `Order`)_       | `boolean` | Tidak      | `true`, `false` (`false` untuk 100% `payments_clean.csv`)  | Penanda data primer vs simulasi                                                 |
| _(DB only)_     | `Payment.method`      | `string`  | Tidak (DB) | `TRANSFER_BCA`, `CASH`, `QRIS`, dll.                       | Metode pembayaran pada transaksi operasional web `FS-06` (tidak ada di CSV raw) |
| _(DB only)_     | `Payment.receiptUrl`  | `string`  | Ya         | URL bukti bayar (tanpa nomor rekening pribadi publik)      | Tautan bukti transfer pada aplikasi web `FS-06`                                 |

---

### 2.5 Tabel `ingredients` (Master Bahan Baku)

- **Berkas Sumber:** `data/raw/ingredients.csv` (lokal `.gitignore`, bertanda `is_synthetic = 1` / draft simulasi sementara)
- **Padanan DB `FS-02` & `FS-04`:** Model `Ingredient` (`ingredients`)
- **Fungsi:** Daftar master bahan pangan, satuan dasar peracikan resep (`base_unit`), dan parameter konversi ke satuan belanja pasar (`shopping_unit` & `conversion_factor`).

| Kolom (`DS`)        | Padanan `FS-02`               | Tipe Data | Nullable | Rentang Nilai Valid / Format                                                         | Deskripsi                                                                    |
| :------------------ | :---------------------------- | :-------- | :------- | :----------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- |
| `ingredient_id`     | `Ingredient.id`               | `string`  | Tidak    | String unik (mis. `ING-001`..`ING-064` atau `cuid`)                                  | Primary key bahan baku                                                       |
| `ingredient_name`   | `Ingredient.name`             | `string`  | Tidak    | String unik non-kosong (mis. `Beras Putih`, `Ayam Potong`, `Daging Sapi`)            | Nama baku bahan pangan (huruf kapital judul konsisten lintas menu)           |
| `category`          | _(opsional/pengelompokan DS)_ | `string`  | Ya       | `pokok`, `protein`, `sayur`, `bumbu`, `kemasan`, `pelengkap`                         | Kategori bahan untuk pengelompokan daftar belanja dapur                      |
| `base_unit`         | `Ingredient.baseUnit`         | `string`  | Tidak    | Enum satuan dasar: `gram`, `ml`, `butir`, `pcs`, `ikat`, `siung`, `lembar`, `batang` | Satuan terkecil yang digunakan pada formula resep per 1 porsi                |
| `shopping_unit`     | `Ingredient.shoppingUnit`     | `string`  | Ya       | `kg`, `liter`, `pack`, `ikat`, `pcs`, `butir`, `dus`                                 | Satuan pembelian pasar yang ditampilkan ke staf dapur (`FS-04`)              |
| `conversion_factor` | `Ingredient.conversionFactor` | `int64`   | Ya       | Integer `> 0` (contoh: `1000` untuk `gram → kg` dan `ml → liter`)                    | Pembagi dari `base_unit` menuju `shopping_unit` (`display = base / factor`)  |
| `notes`             | `Ingredient.notes`            | `string`  | Ya       | Teks bebas                                                                           | Catatan spesifikasi bahan (mis. potongan ayam 1 kg = 8–10 potong)            |
| `is_synthetic`      | _(metadata seed)_             | `boolean` | Tidak    | `true` (draft simulasi) atau `false` (setelah divalidasi penuh oleh PIC)             | Penanda apakah daftar/parameter bahan masih berupa draft simulasi atau resmi |

---

### 2.6 Tabel `recipes` (Formula Resep Standar per 1 Porsi)

- **Berkas Sumber:** `data/raw/recipes.csv` (lokal `.gitignore`, bertanda `synthetic_draft`)
- **Padanan DB `FS-02` & `FS-04`:** Model `RecipeItem` (`recipe_items`)
- **Constraint Unik:** Kombinasi `(menu_id, ingredient_id)` wajib unik (1 bahan hanya muncul 1 kali per menu).
- **Aturan Bisnis (`FS-04`):** Jika suatu menu aktif tidak memiliki baris di `recipe_items`, kalkulator bahan wajib mengembalikan `warnings` eksplisit menyebut nama menu bermasalah (tidak gagal diam-diam atau bernilai 0).

| Kolom (`DS`)           | Padanan `FS-02`                 | Tipe Data       | Nullable | Rentang Nilai Valid / Format                                         | Deskripsi                                                                       |
| :--------------------- | :------------------------------ | :-------------- | :------- | :------------------------------------------------------------------- | :------------------------------------------------------------------------------ |
| `recipe_id`            | `RecipeItem.id`                 | `string`        | Tidak    | String unik (mis. `RCP-001` atau `cuid`)                             | Primary key baris resep                                                         |
| `menu_id`              | `RecipeItem.menuId`             | `string`        | Tidak    | Foreign key ∈ `menus.menu_id`                                        | Kode menu yang diracik                                                          |
| `ingredient_id`        | `RecipeItem.ingredientId`       | `string`        | Tidak    | Foreign key ∈ `ingredients.ingredient_id`                            | Kode bahan baku penyusun menu                                                   |
| `quantity_per_portion` | `RecipeItem.quantityPerPortion` | `decimal(10,2)` | Tidak    | Bilangan desimal `> 0` (contoh: `150.00` gram beras per 1 porsi)     | Takaran baku bahan untuk memproduksi tepat **1 porsi** menu                     |
| `base_unit`            | `Ingredient.baseUnit`           | `string`        | Tidak    | Harus cocok 100% dengan `ingredients.base_unit`                      | Satuan dasar takaran per porsi                                                  |
| `notes`                | `RecipeItem.notes`              | `string`        | Ya       | Teks bebas (mis. `berat mentah sebelum dimasak`)                     | Keterangan teknis takaran dapur                                                 |
| `is_synthetic`         | _(metadata seed)_               | `boolean`       | Tidak    | `true` (draft simulasi pra-konfirmasi PIC) / `false` (resep sah PIC) | Menjaga transparansi apakah gramatur masih simulasi atau sudah diverifikasi PIC |

---

### 2.7 Tabel `feedback` (Sentimen `AI-03`) & `relevance` (Klasifikasi Relevansi `AI-02`)

#### 2.7.1 Tabel `feedback` / `sentiment_dataset` (Analisis Sentimen 2 Kelas — `AI-03`)

- **Berkas Sintetis:** `data/synthetic/sentiment_dataset.csv` (`420` baris, `6` kolom; `train`: `336` [208 positive, 128 negative], `test`: `84` [52 positive, 32 negative], rasio `80:20`, 0 overlap)
- **Padanan DB `FS-02`:** Model `Feedback` (`feedbacks`)

| Kolom (`DS-03`) | Padanan `FS-02`         | Tipe Data | Nullable   | Rentang Nilai Valid / Format                                                                            | Deskripsi                                                       |
| :-------------- | :---------------------- | :-------- | :--------- | :------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------- |
| `id`            | `Feedback.id`           | `string`  | Tidak      | Pola `^rev_\d{4}$` (`rev_0001`..`rev_0420`), unik                                                       | Primary key sampel ulasan                                       |
| `text`          | `Feedback.comment`      | `string`  | Tidak      | Teks bahasa Indonesia non-kosong (termasuk gaya WhatsApp informal & _mixed sentiment_), 0 PII riil      | Isi ulasan/komentar pelanggan                                   |
| `sentiment`     | `Feedback.sentiment`    | `string`  | Tidak      | Enum `SentimentLabel`: `positive`, `negative`                                                           | Label kelas sentimen 2 kelas                                    |
| `category`      | _(metadata evaluasi)_   | `string`  | Tidak      | `rasa_bumbu`, `kepuasan_umum`, `kualitas_keluhan`, `keluhan_probes`, `mixed_positive`, `mixed_negative` | Kategori skenario teks untuk audit kualitas evaluasi model      |
| `is_synthetic`  | `Feedback.isSynthetic`  | `boolean` | Tidak      | `true` (100% pada `sentiment_dataset.csv`); `false` hanya untuk ulasan riil terizin PIC                 | Penanda wajib asal data ulasan                                  |
| `split`         | _(dataset ML only)_     | `string`  | Tidak      | Enum `DatasetSplit`: `train`, `test`                                                                    | Partisi pelatihan vs holdout uji (stratified, 0 _data leakage_) |
| _(DB only)_     | `Feedback.orderId`      | `string`  | Ya         | Foreign key opsional ke `Order.id`                                                                      | Tautan ke pesanan terkait pada aplikasi web                     |
| _(DB only)_     | `Feedback.customerName` | `string`  | Tidak (DB) | Nama samaran / inisial pelanggan (non-PII sensitif di demo)                                             | Identitas tampilan pengulas di DB                               |
| _(DB only)_     | `Feedback.rating`       | `int64`   | Ya         | Integer `1` s.d. `5` atau `NULL`                                                                        | Skor bintang opsional dari pelanggan                            |

#### 2.7.2 Tabel `relevance` / `relevance_dataset` (Klasifikasi Relevansi 2 Kelas — `AI-02`)

- **Berkas Sintetis:** `data/synthetic/relevance_dataset.csv` (`481` baris, `6` kolom; `train`: `384` [243 relevant, 141 out_of_domain], `test`: `97` [62 relevant, 35 out_of_domain], rasio `80:20`, 0 overlap)
- **Padanan DB `FS-02`:** Hasil inferensi tersimpan pada `ChatLog.isRelevant` (`boolean`: `relevant → true`, `out_of_domain → false`)

| Kolom (`DS-03`) | Padanan `FS-02` / `AI-02` | Tipe Data | Nullable | Rentang Nilai Valid / Format                                                                                                                                                                                                                                                                                                                 | Deskripsi                                                                    |
| :-------------- | :------------------------ | :-------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- |
| `id`            | _(dataset ID)_            | `string`  | Tidak    | Pola `^rel_syn_\d{4}$` (`rel_syn_0001`..`rel_syn_0481`), unik                                                                                                                                                                                                                                                                                | Primary key sampel pertanyaan                                                |
| `text`          | `ChatLog.message`         | `string`  | Tidak    | Teks pertanyaan bahasa Indonesia non-kosong (termasuk gaya WA & _hard negatives_), 0 PII                                                                                                                                                                                                                                                     | Pertanyaan pengguna untuk diuji apakah masuk domain Catering Si Kembar       |
| `label`         | `ChatLog.isRelevant`      | `string`  | Tidak    | Enum `RelevanceLabel`: `relevant`, `out_of_domain`                                                                                                                                                                                                                                                                                           | Label kelas relevansi 2 kelas (tanpa klasifikasi multi-intent)               |
| `category`      | _(metadata evaluasi)_     | `string`  | Tidak    | 17 kategori (in-domain: `menu_paket`, `harga_porsi`, `jadwal_delivery`, `pembayaran`, `sop_kebijakan`, `operasional_staf`, `informal_wa`; out-of-domain: `hard_negatives`, `cuaca`, `finansial_kripto`, `kesehatan_medis`, `olahraga`, `politik_pemerintahan`, `programming_tech`, `sains_matematika`, `sastra_hiburan`, `sejarah_geografi`) | Sub-topik pertanyaan untuk mengukur performa _in-domain_ vs _hard negatives_ |
| `is_synthetic`  | _(metadata dataset)_      | `boolean` | Tidak    | `true` (100% pada `relevance_dataset.csv`)                                                                                                                                                                                                                                                                                                   | Penanda wajib bahwa dataset dibuat secara sintetis                           |
| `split`         | _(dataset ML only)_       | `string`  | Tidak    | Enum `DatasetSplit`: `train`, `test`                                                                                                                                                                                                                                                                                                         | Partisi latih/uji (stratified, 0 overlap antara `train` dan `test`)          |

### 2.8 Tabel Pendukung Audit `DS-01` & Tabel Terlarang

- **`data/processed/wrangling_cleaning_log.csv` (`10` baris):** Kolom `tahap`, `aturan`, `baris_terdampak` (`int64`), `catatan_rasional` — dokumentasi seluruh transformasi pembersihan `DS-01`.
- **`data/processed/wrangling_invalid_records.csv` (`17` baris):** Kolom `order_ref_id`, `raw_row_idx`, `order_date`, `customer_id`, `menu_raw`, `jumlah_raw`, `payment_status`, `order_status`, `invalid_reason` — isolasi record tidak valid (`menu_kosong`, `jumlah_kosong`, `mismatch_jumlah_item_vs_porsi_atau_porsi_<=0`) tanpa menggeser ID transaksi lain.
- **Tabel Terlarang (`BLOCKED`):** `data/raw/employees.csv` (mengandung data gaji karyawan, nomor rekening bank, dan PII) **dilarang keras** diekspor ke `data/processed/`, di-seed ke database demo, ataupun di-commit ke Git.

---

## 3. Standar Satuan Baku Bahan Pangan & Tabel Faktor Konversi (`FS-02` & `FS-04`)

Seluruh perhitungan kebutuhan bahan baku pada kalkulator resep (`FS-04`), pemesanan (`FS-05`), pengingat daftar belanja (`FS-09`), dan estimasi bahan hasil forecasting (`DS-05` + `FS-08`) wajib mengikuti standar satuan berikut.

### 3.1 Standar Satuan Baku

| Dimensi / Jenis Bahan     | Satuan Dasar (`base_unit`)  | Satuan Belanja (`shopping_unit`) | Contoh Bahan Baku                                                                              |
| :------------------------ | :-------------------------- | :------------------------------- | :--------------------------------------------------------------------------------------------- |
| **Massa / Berat**         | `gram`                      | `kg`                             | Beras Putih, Beras Kuning, Daging Ayam, Daging Sapi, Ikan Kakap, Gula, Bumbu Halus, Lengkuas   |
| **Volume / Cairan**       | `ml`                        | `liter`                          | Minyak Goreng, Santan Kelapa, Kecap Manis, Madu, Kaldu Cair                                    |
| **Satuan Hitung (Unit)**  | `butir` atau `pcs`          | `kg`, `pack`, atau `pcs`         | Telur Ayam (`butir`), Tahu Putih (`butir`/`pcs`), Kemasan Nasi Box (`pcs`), Sendok Set (`pcs`) |
| **Bahan Sayur / Ikatan**  | `ikat`                      | `ikat`                           | Daun Singkong, Bayam, Kemangi, Seledri, Kangkung                                               |
| **Bumbu Rempah Satuan**   | `siung`, `lembar`, `batang` | `gram`/`kg` atau `pack`          | Bawang Putih/Merah (`siung` atau `gram`), Daun Salam/Jeruk (`lembar`), Serai (`batang`)        |
| **Produk Jadi (Pesanan)** | `box` atau `porsi`          | `box` atau `porsi`               | Paket Nasi Box (`box`), Prasmanan (`porsi`)                                                    |

> **Rekomendasi Standarisasi Resep (`FS-04`):** Untuk bumbu seperti bawang putih/merah atau sayur potong, sangat disarankan menyimpan takaran resep standar langsung dalam satuan metrik **`gram`** (bukan `siung` atau `ikat`) agar presisi perkalian 10/50/100 porsi selalu konsisten. Satuan `siung` dan `ikat` tetap didukung secara eksplisit dengan acuan konversi pada tabel di bawah.

### 3.2 Tabel Faktor Konversi Baku

| Dari (`base_unit`) | Ke (`shopping_unit`) | Faktor Konversi (`conversion_factor`) | Formula Konversi                                    | Ambang Tampil Otomatis (`FS-04`)   | Status Validasi                                      |
| :----------------- | :------------------- | :------------------------------------ | :-------------------------------------------------- | :--------------------------------- | :--------------------------------------------------- |
| `gram`             | `kg`                 | `1000`                                | `kg = gram / 1000`                                  | Jika total `>= 1000 gram`          | **Baku Metrik (SI)**                                 |
| `ml`               | `liter`              | `1000`                                | `liter = ml / 1000`                                 | Jika total `>= 1000 ml`            | **Baku Metrik (SI)**                                 |
| `butir` (Telur)    | `kg`                 | `16`                                  | `kg = butir / 16`                                   | Jika total `>= 16 butir`           | `[Menunggu Konfirmasi PIC]` _(selaras seed `FS-02`)_ |
| `butir` (Tahu)     | `pack`               | `10`                                  | `pack = butir / 10`                                 | Jika total `>= 10 butir`           | `[Menunggu Konfirmasi PIC]` _(selaras seed `FS-02`)_ |
| `pcs`              | `pcs` / `pack`       | `1` (atau isi pack)                   | `display = pcs / factor`                            | Sesuai isi kemasan (mis. 50/100)   | **Baku Hitung**                                      |
| `lembar`           | `pack`               | `50`                                  | `pack = lembar / 50`                                | Jika total `>= 50 lembar`          | `[Menunggu Konfirmasi PIC]` _(selaras seed `FS-02`)_ |
| `ikat`             | `ikat` (`gram` ref.) | `1` (ref. `~200 gram`)                | Tetap `ikat`; konversi gram opsional jika ditimbang | Selalu tampil dalam `ikat`         | `[Menunggu Konfirmasi PIC]`                          |
| `siung`            | `gram` / `kg`        | `~5 gram/siung` (`200 siung/kg`)      | `gram ≈ siung × 5`                                  | Disarankan konversi ke `gram`/`kg` | `[Menunggu Konfirmasi PIC]`                          |
| `batang`           | `batang` / `ikat`    | `1` (ref. `10 batang/ikat`)           | Tetap `batang` atau dibagi isi ikat pasar           | Sesuai satuan pasar                | `[Menunggu Konfirmasi PIC]`                          |

### 3.3 Aturan Agregasi & Presisi Kalkulator Bahan (`FS-04`)

1. **Hitung pada `base_unit` terlebih dahulu:** Untuk pesanan multi-menu, jumlahkan seluruh kebutuhan bahan yang sama dalam `base_unit` (`baseAmount = SUM(portion × quantityPerPortion)`) sebelum dibagi `conversion_factor`.
2. **Presisi 10/50/100 Porsi:** Pembagian ke `displayAmount` tidak boleh membulatkan terlalu dini pada level per menu agar hasil 10, 50, dan 100 porsi identik 100% dengan hitungan manual.
3. **Pembulatan Kemasan Pasar:** Secara default tampilkan hasil konversi presisi (mis. `12,5 kg`, `1,25 liter`). Penambahan kolom saran pembulatan ke atas ke kemasan pasar menunggu keputusan PIC (`FS-04`).

---

## 4. Aturan Guardrail `is_synthetic` & Pembatasan Klaim Simulasi

Sesuai **Project Plan A26-CS105** dan **`PRD §5.2` (Larangan Rubrik Capstone Data Science)**, seluruh tim wajib mematuhi aturan berikut:

### 4.1 Aturan Teknis Pemisahan Data (`is_synthetic`)

1. **Penandaan 100% Baris:**
   - Seluruh data operasional primer UMKM hasil anonimisasi `DS-01` (`data/processed/*`) wajib bertanda **`is_synthetic = false`**.
   - Seluruh data buatan/simulasi (`data/synthetic/*`, data cadangan pesanan simulasi, maupun resep draft pra-konfirmasi PIC) wajib bertanda **`is_synthetic = true`**.
2. **Larangan Pencampuran Tanpa Filter:**
   - Query default Dasbor Analitik (`FS-08`) dan laporan AI Business Insight (`AI-06`) menggunakan filter **`is_synthetic = false`**.
   - Apabila fitur simulasi diaktifkan atau metrik berasal dari data sintetis (mis. sentimen `AI-03` atau model forecasting yang dilatih dengan data simulasi), UI dan payload API wajib menampilkan penanda eksplisit (`isSynthetic = true` / `isSyntheticTrained = true` / badge **"Data Simulasi"**).
3. **Anti-Kebocoran Data (_Zero Data Leakage_):**
   - Dataset klasifikasi teks (`AI-02` relevansi & `AI-03` sentimen) dipisah secara _stratified_ (`train`/`test` 80:20) dengan `0` duplikasi atau tumpang tindih teks antar split.
   - Dataset deret waktu forecasting (`DS-04`) wajib dipisah secara **kronologis** (_time-based split_ / _walk-forward validation_) tanpa _random shuffle_, dan fitur lag/rolling dilarang menggunakan informasi periode uji.
4. **Reproducibility & Audit Privasi:**
   - Setiap skrip pemrosesan/pembangkitan data wajib memakai _fixed random seed_ (`RANDOM_SEED = 42`), menghasilkan 0 PII nyata pelanggan, 0 data gaji, dan 0 file `data/raw/*` ter-commit ke Git.

### 4.2 Catatan Pembatasan Klaim Simulasi (Siap Dimuat ke `README.md`)

> **Transparansi Sumber Data & Pembatasan Klaim Simulasi (`DS-01` / `DS-03`):**
>
> - **Data Primer UMKM Teranonimisasi (`is_synthetic = false`):** Transaksi pesanan (`orders_clean`, `order_items_clean`), katalog 10 menu baku (`menus_clean`), dan catatan pembayaran (`payments_clean`) pada `data/processed/` berasal dari rekap operasional historis Catering Si Kembar yang telah melalui anonimisasi ketat (0 PII riil, 0 data gaji/rekening).
> - **Data Sintetis & Simulasi (`is_synthetic = true`):** Dataset teks klasifikasi relevansi (`data/synthetic/relevance_dataset.csv`), analisis sentimen (`data/synthetic/sentiment_dataset.csv`), serta data cadangan/draft resep pra-konfirmasi PIC merupakan **data simulasi sintetis berlabel `is_synthetic = true`** yang disusun untuk pelatihan, evaluasi, dan demonstrasi sistem. Data sintetis **tidak pernah diklaim sebagai transaksi nyata maupun ulasan asli pelanggan Catering Si Kembar**.
> - **Batas Klaim Operasional:** Seluruh hasil analisis eksploratif, estimasi kebutuhan bahan baku, serta prediksi _demand forecasting_ berfungsi sebagai **alat bantu kuantitatif pendukung keputusan**, bukan jaminan akurasi operasional penuh dan bukan klaim dampak bisnis komersial nyata.
