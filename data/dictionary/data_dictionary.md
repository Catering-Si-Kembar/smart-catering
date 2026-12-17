# Kamus Data Resmi (Data Dictionary) — Smart Catering / Catering Si Kembar (A26-CS105)

**Issue Referensi:** `DS-03` (Kamus Data & Penyelarasan Skema)  
**Target Konsumen:** Data Science (`DS-01`–`DS-06`), Full-Stack (`FS-02`, `FS-04`, `FS-05`, `FS-06`, `FS-08`), AI Engineering (`AI-02`, `AI-03`, `AI-05`, `AI-06`)  
**Acuan Skema:** `packages/db/prisma/schema.prisma` (PostgreSQL 17 + Prisma 7: 13 Tabel, 7 Enum), dataset bersih `DS-01` (`data/processed/*`), kontrak `PRD §4.3`, dan kalkulator bahan `FS-04`  
**Terakhir Diperbarui:** Desember 2026

Dokumen ini adalah **referensi tunggal (_single source of truth_)** untuk struktur tabel, penamaan kolom, tipe data, rentang nilai valid, enum resmi, standar satuan bahan pangan, faktor konversi, serta aturan guardrail `is_synthetic` pada proyek Smart Catering.

> **Status Data `data/raw/` & `DS-01` Saat Ini:** Seluruh 8 tabel bersih pada `data/processed/` berasal dari 9 tabel relasional aktual `data/raw/` (`customers`, `menus`, `ingredients`, `recipe_items`, `orders`, `order_items`, `invoices`, `payments`, `feedbacks`) melalui `notebooks/01_data_wrangling.ipynb` (**`20` pesanan simulasi `2026-01-08` s.d. `2026-08-31` [`18` valid `DELIVERED`, `2` `CANCELLED`], `10` pelanggan, `14` menu, `18` bahan baku, `102` baris resep, `30` item pesanan, `38` pembayaran, dan `18` ulasan**) dan bertanda **`is_synthetic = True` pada 100% baris**. Data ini merupakan **data simulasi**, bukan transaksi operasional riil Catering Si Kembar (ekspor data primer riil tetap `[Menunggu Konfirmasi PIC]`).

---

## 1. Konvensi Umum `data/raw/` & Analitik (`DS-01`)

### 1.1 Konvensi Global (`data/raw/*.csv` → `data/processed/*`)

- **Primary Key (`id`):** CUID 25 karakter alfanumerik huruf kecil (`^[a-z0-9]{25}$`, contoh: `cm4871686caa7e942b94da530`) pada seluruh 9 tabel `data/raw/`.
- **Timestamp:** ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`). Kolom `createdAt` hadir pada `customers`, `menus`, `ingredients`, `recipe_items`, `orders`, `invoices`, dan `feedbacks`; `payments` memakai `paidAt`; `invoices` juga memiliki `dpPaidAt` dan `paidOffAt`; `order_items` tidak memiliki timestamp tersendiri dan mewarisi `created_at` dari `orders` saat wrangling. Pada `data/processed/`, disediakan kolom tanggal ringkas `YYYY-MM-DD` (`order_date`, `event_date`, `paid_date`).
- **Mata Uang (`price`, `unitPrice`, `subtotal`, `totalAmount`, `minDpAmount`, `paidAmount`, `amount`):** Rupiah bilangan bulat (`int64`, tanpa `"Rp"`, titik, atau desimal _floating-point_).
- **Nomor Telepon (`customers.phone`):** Pola `^\+?[0-9]{8,20}$` (aktual di `data/raw/customers.csv`: `628...`). Dihapus sepenuhnya saat anonimisasi ke `data/processed/`.
- **Jam Acara (`orders.eventTime`):** String format 24 jam `"HH:mm"` (aktual: `"09:00"` s.d. `"17:15"`).
- **Penomoran Dokumen:**
  - `orderNumber`: `ORD-YYYYMM-<4-HEX>` (contoh: `ORD-202601-8B4A`).
  - `invoiceNumber`: `INV-YYYYMM-<4-HEX>` (contoh: `INV-202601-BFDD`).
- **Konvensi Penamaan Kolom:** `camelCase` pada `data/raw/*.csv`; `snake_case` pada `data/processed/` dan `data/synthetic/`.
- **Zero-PII & Zero-Gaji:** `customers.id` disamarkan ke `CUST_001`..`CUST_010` (pola umum `CUST_001`..`CUST_NNN`); kolom `name`, `phone`, `address`, `customerName`, serta alamat jalan pada `deliveryAddress` dihapus; lokasi dibatasi pada tingkat kota/kabupaten (`city` / `delivery_city`); `0` data gaji/rekening; `data/raw/*.csv` diabaikan oleh `.gitignore`.

### 1.2 Daftar Enum Aktual (`data/raw/` & Dataset AI)

| Enum / Kategori           | Nilai Valid Aktual (`data/raw/` & AI)                                     | Berlaku Pada                                                  | Catatan                                                                                                          |
| :------------------------ | :------------------------------------------------------------------------ | :------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------- |
| **`OrderStatus`**         | `DRAFT`, `CONFIRMED`, `IN_PREPARATION`, `READY`, `DELIVERED`, `CANCELLED` | `orders.status`, `orders_clean.order_status`                  | Valid KPI: `CONFIRMED`, `IN_PREPARATION`, `READY`, `DELIVERED` (`data/raw` memuat `18 DELIVERED`, `2 CANCELLED`) |
| **`PaymentStatus`**       | `UNPAID`, `PARTIALLY_PAID`, `PAID`                                        | `invoices.paymentStatus`, `orders_clean.payment_status`       | `data/raw` memuat `18 PAID`, `1 PARTIALLY_PAID`, `1 UNPAID`                                                      |
| **`PaymentType`**         | `DOWN_PAYMENT`, `FINAL_PAYMENT`                                           | `payments.paymentType`, `payments_clean.payment_type`         | `data/raw` memuat `20 DOWN_PAYMENT`, `18 FINAL_PAYMENT`                                                          |
| **`Payment.method`**      | `TRANSFER_BCA`, `TRANSFER_BRI`, `TRANSFER_MANDIRI`, `QRIS`, `CASH`        | `payments.method`, `payments_clean.method`                    | `BRI` (14), `MANDIRI` (11), `BCA` (9), `QRIS` (2), `CASH` (2)                                                    |
| **`Menu.category`**       | `Nasi Boks 10K`, `Nasi Boks 13K`, `Nasi Boks 16K`                         | `menus.category`, `menus_clean.menu_category`                 | Katalog `data/raw/menus.csv` memuat 14 menu aktif (`Paket 10K`/`13K`/`16K` di `price_tier`)                      |
| **`Ingredient.baseUnit`** | `gram`, `ml`, `pcs`                                                       | `ingredients.baseUnit`, `ingredients_clean.base_unit`         | Satuan dasar takaran resep aktual di `data/raw/ingredients.csv`                                                  |
| **`ShoppingUnit`**        | `kg`, `liter`, `pack`, `papan`                                            | `ingredients.shoppingUnit`, `ingredients_clean.shopping_unit` | Satuan belanja pasar aktual di `data/raw/ingredients.csv`                                                        |
| **`RelevanceLabel`**      | `relevant`, `out_of_domain`                                               | `relevance_dataset.label` (`AI-02`)                           | Klasifikasi biner 2 kelas                                                                                        |
| **`SentimentLabel`**      | `positive`, `negative`                                                    | `sentiment_dataset.sentiment` (`AI-03`)                       | Klasifikasi sentimen 2 kelas (`feedbacks.csv` di `data/raw` belum memiliki kolom `sentiment`)                    |
| **`DatasetSplit`**        | `train`, `test`                                                           | `relevance_dataset.split`, `sentiment_dataset.split`          | Pemisahan ketat 80:20 anti-_data leakage_ (0 overlap teks/ID)                                                    |

---

## 2. Definisi Lengkap 9 Tabel `data/raw/` & 8 Tabel Bersih (`data/processed/`)

> **Pemetaan 9 Tabel Raw → 8 Tabel Bersih:** `customers`, `menus`, `ingredients`, `recipe_items`, `order_items`, `payments`, dan `feedbacks` dipetakan 1:1 ke tabel bersih masing-masing, sedangkan `orders` dan `invoices` digabung 1:1 pada `orders_clean`.

### 2.1 `customers.csv` (`10` baris, `6` kolom) → `customers_clean.csv` (`10` baris, `6` kolom)

- **Kolom Mentah (`data/raw/customers.csv`):** `id`, `name`, `phone`, `address`, `isSynthetic`, `createdAt`
- **PII Dihapus:** `name`, `phone`, `address` (kota/kabupaten diekstrak ke `city`)

| Kolom (`DS-01`) | Sumber `data/raw/customers.csv`    | Tipe Data | Nullable | Rentang Nilai Valid / Format                                                                 | Deskripsi                                           |
| :-------------- | :--------------------------------- | :-------- | :------- | :------------------------------------------------------------------------------------------- | :-------------------------------------------------- |
| `customer_id`   | `id` (dianonimkan)                 | `string`  | Tidak    | Pola `^CUST_\d{3}$` (`CUST_001`..`CUST_010`), unik                                           | Primary key pelanggan teranonimisasi                |
| `city`          | `address` (segmen kota)            | `string`  | Tidak    | `Yogyakarta`, `Sleman`, `Bantul`, `Kulon Progo`, `Gunungkidul`, `Klaten`, `Magelang`, `Solo` | Wilayah tingkat kota/kabupaten (tanpa alamat jalan) |
| `notes`         | _(opsional, kosong di raw aktual)_ | `string`  | Ya       | String kosong pada snapshot aktual                                                           | Catatan konteks pelanggan                           |
| `is_synthetic`  | `isSynthetic`                      | `boolean` | Tidak    | `true` pada 100% baris                                                                       | Penanda data simulasi vs data riil                  |
| `created_at`    | `createdAt`                        | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                                                    | Waktu pembuatan rekaman pelanggan                   |
| `updated_at`    | _(fallback ke `createdAt`)_        | `string`  | Tidak    | ISO-8601 UTC                                                                                 | Waktu pembaruan terakhir                            |

---

### 2.2 `orders.csv` (`20` baris, `11` kolom) + `invoices.csv` (`20` baris, `11` kolom) → `orders_clean.csv` / `.parquet` (`20` baris, `29` kolom)

- **Kolom Mentah `orders.csv`:** `id`, `orderNumber`, `customerId`, `customerName`, `eventDate`, `eventTime`, `deliveryAddress`, `status`, `totalAmount`, `createdAt`, `isSynthetic`
- **Kolom Mentah `invoices.csv`:** `id`, `orderId`, `invoiceNumber`, `totalAmount`, `minDpAmount`, `paidAmount`, `paymentStatus`, `dpPaidAt`, `paidOffAt`, `createdAt`, `isSynthetic`
- **PII Dihapus:** `customerName`, `deliveryAddress` (kota diekstrak ke `delivery_city`)

| Kolom (`DS-01`)         | Sumber `data/raw`                    | Tipe Data | Nullable | Rentang Nilai Valid / Format                                 | Deskripsi                                                        |
| :---------------------- | :----------------------------------- | :-------- | :------- | :----------------------------------------------------------- | :--------------------------------------------------------------- |
| `order_ref_id`          | `orders.orderNumber`                 | `string`  | Tidak    | `^ORD-\d{6}-[A-Z0-9]{4}$`, unik (`20` nilai)                 | Kunci referensi utama lintas tabel                               |
| `order_cuid`            | `orders.id`                          | `string`  | Tidak    | CUID 25 karakter (`^[a-z0-9]{25}$`), unik                    | Primary key `orders`                                             |
| `invoice_cuid`          | `invoices.id`                        | `string`  | Tidak    | CUID 25 karakter (`^[a-z0-9]{25}$`), unik                    | Primary key `invoices` (target FK `payments.invoiceId`)          |
| `invoice_number`        | `invoices.invoiceNumber`             | `string`  | Tidak    | `^INV-\d{6}-[A-Z0-9]{4}$`, unik (`20` nilai)                 | Nomor tagihan 1:1 dengan pesanan                                 |
| `order_date`            | `orders.createdAt` (date)            | `string`  | Tidak    | ISO `YYYY-MM-DD` (`2026-01-08` s.d. `2026-08-31`)            | Tanggal pencatatan pesanan                                       |
| `event_date`            | `orders.eventDate` (date)            | `string`  | Tidak    | ISO `YYYY-MM-DD` (`2026-01-17` s.d. `2026-09-12`)            | Tanggal acara; acuan filter default dasbor & forecasting `W-MON` |
| `event_time`            | `orders.eventTime`                   | `string`  | Tidak    | `"HH:mm"` (`09:00` s.d. `17:15`)                             | Jam pengantaran/acara                                            |
| `due_date`              | _(tidak tersedia di `invoices.csv`)_ | `string`  | Ya       | Null / kosong pada snapshot aktual                           | Kolom kompatibilitas kontrak KPI #6c                             |
| `delivery_city`         | `orders.deliveryAddress` (kota)      | `string`  | Tidak    | 8 kota/kabupaten wilayah DIY & sekitar                       | Lokasi pengantaran tingkat kota/kabupaten                        |
| `customer_id`           | `orders.customerId` (mapped)         | `string`  | Ya       | `CUST_001`..`CUST_010`                                       | ID pelanggan teranonimisasi                                      |
| `item_count`            | `COUNT(order_items)`                 | `int64`   | Tidak    | `1` s.d. `2`                                                 | Jumlah jenis menu berbeda per pesanan                            |
| `portions`              | `SUM(order_items.portion)`           | `int64`   | Tidak    | `50` s.d. `400` box (`80`–`400` pada pesanan valid)          | Total porsi dalam pesanan                                        |
| `total_price`           | `orders.totalAmount`                 | `int64`   | Tidak    | Rupiah integer `650.000` s.d. `6.400.000`                    | Total tagihan pesanan (`= SUM(order_items.subtotal)`)            |
| `addons_total`          | _(kompatibilitas DS-02)_             | `int64`   | Tidak    | `0`                                                          | Subtotal add-on                                                  |
| `gross_total_price`     | `invoices.totalAmount`               | `int64`   | Tidak    | `= total_price`                                              | Total tagihan bruto invoice                                      |
| `min_dp_percentage`     | _(tidak tersedia di `invoices.csv`)_ | `float64` | Tidak    | `0.0` pada snapshot bersih (`min_dp_amount` `= 60%`)         | Kolom kompatibilitas (`min_dp_amount / total_price = 0.60`)      |
| `min_dp_amount`         | `invoices.minDpAmount`               | `int64`   | Tidak    | `0.60 × total_price`                                         | Nominal DP minimal tercatat pada invoice                         |
| `paid_amount`           | `invoices.paidAmount`                | `int64`   | Tidak    | `= SUM(payments.amount)`                                     | Total pembayaran aktual masuk                                    |
| `outstanding_amount`    | `totalAmount - paidAmount`           | `int64`   | Tidak    | `>= 0` (`0` pada pesanan `PAID`)                             | Sisa tagihan belum terbayar                                      |
| `order_status`          | `orders.status`                      | `string`  | Tidak    | `DELIVERED` (`18`), `CANCELLED` (`2`)                        | Status operasional pesanan                                       |
| `payment_status`        | `invoices.paymentStatus`             | `string`  | Tidak    | `PAID` (`18`), `PARTIALLY_PAID` (`1`), `UNPAID` (`1`)        | Status pembayaran invoice                                        |
| `is_outlier_portions`   | _(flag audit DS)_                    | `boolean` | Tidak    | `true` jika `portions >= 500` (`false` pada 20 baris aktual) | Penanda pesanan skala ekstra besar                               |
| `is_missing_event_date` | _(flag audit DS)_                    | `boolean` | Tidak    | `false` pada 100% baris aktual                               | Penanda jika `eventDate` kosong                                  |
| `is_unscheduled`        | _(flag audit DS)_                    | `boolean` | Tidak    | `false`                                                      | Penanda pesanan belum terjadwal                                  |
| `is_ambiguous_date`     | _(flag audit DS)_                    | `boolean` | Tidak    | `false`                                                      | Penanda format tanggal ambigu                                    |
| `is_synthetic`          | `orders.isSynthetic`                 | `boolean` | Tidak    | `true` pada 100% baris aktual                                | Flag pemisah data simulasi vs data riil                          |
| `order_notes`           | _(tidak tersedia di `orders.csv`)_   | `string`  | Ya       | Kosong pada snapshot aktual                                  | Kolom catatan opsional                                           |
| `created_at`            | `orders.createdAt`                   | `string`  | Tidak    | ISO-8601 UTC                                                 | Waktu pesanan dibuat                                             |
| `updated_at`            | _(fallback ke `orders.createdAt`)_   | `string`  | Tidak    | ISO-8601 UTC                                                 | Waktu pembaruan terakhir                                         |

---

### 2.3 `order_items.csv` (`30` baris, `8` kolom) → `order_items_clean.csv` / `.parquet` (`30` baris, `18` kolom)

- **Kolom Mentah (`data/raw/order_items.csv`):** `id`, `orderId`, `menuId`, `menuName`, `unitPrice`, `portion`, `subtotal`, `isSynthetic`

| Kolom (`DS-01`)  | Sumber `data/raw`             | Tipe Data | Nullable | Rentang Nilai Valid / Format                          | Deskripsi                                      |
| :--------------- | :---------------------------- | :-------- | :------- | :---------------------------------------------------- | :--------------------------------------------- |
| `order_item_id`  | `order_items.id`              | `string`  | Tidak    | CUID 25 karakter, unik                                | Primary key baris item pesanan                 |
| `order_ref_id`   | `orders.orderNumber`          | `string`  | Tidak    | ∈ `orders_clean.order_ref_id` (`20` nilai unik)       | Kunci relasi ke pesanan induk                  |
| `order_date`     | `orders_clean.order_date`     | `string`  | Tidak    | ISO `YYYY-MM-DD`                                      | Tanggal pesanan                                |
| `event_date`     | `orders_clean.event_date`     | `string`  | Tidak    | ISO `YYYY-MM-DD`                                      | Tanggal acara (acuan agregasi `W-MON` `DS-04`) |
| `customer_id`    | `orders_clean.customer_id`    | `string`  | Ya       | `CUST_001`..`CUST_010`                                | ID pelanggan teranonimisasi                    |
| `menu_id`        | `order_items.menuId`          | `string`  | Tidak    | CUID ∈ `menus_clean.menu_id` (`14` menu)              | Foreign key ke katalog menu                    |
| `menu_name`      | `order_items.menuName`        | `string`  | Tidak    | Snapshot 14 nama menu baku (cocok 100% `menus.name`)  | Nama menu saat transaksi                       |
| `menu_category`  | `menus_clean.menu_category`   | `string`  | Tidak    | `Nasi Boks 10K` \| `Nasi Boks 13K` \| `Nasi Boks 16K` | Kategori aktual pada `menus.csv`               |
| `price_tier`     | _(turunan `unitPrice`)_       | `string`  | Tidak    | `Paket 10K`, `Paket 13K`, `Paket 16K`                 | Klasifikasi tier harga                         |
| `portions`       | `order_items.portion`         | `int64`   | Tidak    | Integer `> 0`                                         | Jumlah porsi item menu                         |
| `unit_price`     | `order_items.unitPrice`       | `int64`   | Tidak    | `10000`, `13000`, `16000`                             | Harga satuan resmi                             |
| `total_price`    | `order_items.subtotal`        | `int64`   | Tidak    | `= unit_price × portions`                             | Subtotal item menu                             |
| `order_status`   | `orders_clean.order_status`   | `string`  | Tidak    | `DELIVERED`, `CANCELLED`                              | Status pesanan induk                           |
| `payment_status` | `orders_clean.payment_status` | `string`  | Tidak    | `PAID`, `PARTIALLY_PAID`, `UNPAID`                    | Status pembayaran induk                        |
| `is_synthetic`   | `order_items.isSynthetic`     | `boolean` | Tidak    | `true`                                                | Penanda data simulasi                          |
| `notes`          | _(tidak tersedia di raw)_     | `string`  | Ya       | Kosong                                                | Catatan opsional                               |
| `created_at`     | `orders_clean.created_at`     | `string`  | Tidak    | ISO-8601 UTC                                          | Diwariskan dari pesanan induk                  |
| `updated_at`     | `orders_clean.created_at`     | `string`  | Tidak    | ISO-8601 UTC                                          | Diwariskan dari pesanan induk                  |

---

### 2.4 `menus.csv` (`14` baris, `7` kolom) → `menus_clean.csv` (`14` baris, `10` kolom)

- **Kolom Mentah (`data/raw/menus.csv`):** `id`, `name`, `category`, `price`, `isActive`, `createdAt`, `isSynthetic`

| Kolom (`DS-01`) | Sumber `data/raw/menus.csv` | Tipe Data | Nullable | Rentang Nilai Valid / Format                                    | Deskripsi                                   |
| :-------------- | :-------------------------- | :-------- | :------- | :-------------------------------------------------------------- | :------------------------------------------ |
| `menu_id`       | `id`                        | `string`  | Tidak    | CUID 25 karakter, `14` nilai unik                               | Primary key katalog menu                    |
| `menu_name`     | `name`                      | `string`  | Tidak    | Nama unik (mis. `Paket Nasi Boks A - Ayam Crispy (Rp. 10.000)`) | Nama menu baku                              |
| `menu_category` | `category`                  | `string`  | Tidak    | `Nasi Boks 10K`, `Nasi Boks 13K`, `Nasi Boks 16K`               | Kategori aktual menu                        |
| `price_tier`    | _(turunan `price`)_         | `string`  | Tidak    | `Paket 10K`, `Paket 13K`, `Paket 16K`                           | Segmen harga untuk analisis `DS-02`/`DS-04` |
| `unit_price`    | `price`                     | `int64`   | Tidak    | `10000`, `13000`, `16000`                                       | Harga per 1 porsi                           |
| `description`   | _(tidak tersedia di raw)_   | `string`  | Ya       | Kosong pada snapshot aktual                                     | Kolom deskripsi opsional                    |
| `is_active`     | `isActive`                  | `boolean` | Tidak    | `true` pada 14 menu aktif                                       | Status ketersediaan menu                    |
| `is_synthetic`  | `isSynthetic`               | `boolean` | Tidak    | `true`                                                          | Penanda data simulasi                       |
| `created_at`    | `createdAt`                 | `string`  | Tidak    | ISO-8601 UTC                                                    | Waktu pembuatan entri menu                  |
| `updated_at`    | _(fallback ke `createdAt`)_ | `string`  | Tidak    | ISO-8601 UTC                                                    | Waktu pembaruan terakhir                    |

---

### 2.5 `payments.csv` (`38` baris, `7` kolom) → `payments_clean.csv` / `.parquet` (`38` baris, `16` kolom)

- **Kolom Mentah (`data/raw/payments.csv`):** `id`, `invoiceId`, `paymentType`, `amount`, `method`, `paidAt`, `isSynthetic`
- **Integritas Referensial:** `payments.invoiceId ⊆ invoices.id` (`0` _orphan payments_), `0` `paidAt < orders.createdAt`, `SUM(amount) == invoices.paidAmount` untuk 100% tagihan, `0` _overpaid_.

| Kolom (`DS-01`)  | Sumber `data/raw`             | Tipe Data | Nullable | Rentang Nilai Valid / Format                                       | Deskripsi                                      |
| :--------------- | :---------------------------- | :-------- | :------- | :----------------------------------------------------------------- | :--------------------------------------------- |
| `payment_id`     | `payments.id`                 | `string`  | Tidak    | CUID 25 karakter, unik                                             | Primary key pembayaran                         |
| `invoice_id`     | `payments.invoiceId`          | `string`  | Tidak    | ∈ `orders_clean.invoice_cuid`                                      | Foreign key ke `invoices.id`                   |
| `invoice_number` | `orders_clean.invoice_number` | `string`  | Tidak    | `^INV-\d{6}-[A-Z0-9]{4}$`                                          | Nomor tagihan terkait                          |
| `order_ref_id`   | `orders_clean.order_ref_id`   | `string`  | Tidak    | ∈ `orders_clean.order_ref_id`                                      | Relasi ke nomor pesanan                        |
| `customer_id`    | `orders_clean.customer_id`    | `string`  | Ya       | `CUST_001`..`CUST_010`                                             | ID pelanggan teranonimisasi                    |
| `paid_date`      | `payments.paidAt` (date)      | `string`  | Tidak    | ISO `YYYY-MM-DD`                                                   | Tanggal pembayaran (`paid_date >= order_date`) |
| `paid_at`        | `payments.paidAt`             | `string`  | Tidak    | ISO-8601 UTC                                                       | Timestamp pembayaran                           |
| `payment_type`   | `payments.paymentType`        | `string`  | Tidak    | `DOWN_PAYMENT` (`20`), `FINAL_PAYMENT` (`18`)                      | Tahap pembayaran                               |
| `amount`         | `payments.amount`             | `int64`   | Tidak    | Rupiah integer `> 0`                                               | Nominal pembayaran                             |
| `method`         | `payments.method`             | `string`  | Tidak    | `TRANSFER_BCA`, `TRANSFER_BRI`, `TRANSFER_MANDIRI`, `QRIS`, `CASH` | Metode pembayaran                              |
| `order_status`   | `orders_clean.order_status`   | `string`  | Tidak    | `DELIVERED`, `CANCELLED`                                           | Status pesanan induk                           |
| `payment_status` | `orders_clean.payment_status` | `string`  | Tidak    | `PAID`, `PARTIALLY_PAID`, `UNPAID`                                 | Status tagihan induk                           |
| `is_synthetic`   | `payments.isSynthetic`        | `boolean` | Tidak    | `true`                                                             | Penanda data simulasi                          |
| `notes`          | _(tidak tersedia di raw)_     | `string`  | Ya       | Kosong                                                             | Catatan opsional                               |
| `created_at`     | `orders_clean.created_at`     | `string`  | Tidak    | ISO-8601 UTC                                                       | Diwariskan dari pesanan induk                  |
| `updated_at`     | `orders_clean.created_at`     | `string`  | Tidak    | ISO-8601 UTC                                                       | Diwariskan dari pesanan induk                  |

---

### 2.6 `ingredients.csv` (`18` baris, `7` kolom) → `ingredients_clean.csv` (`18` baris, `9` kolom)

- **Kolom Mentah (`data/raw/ingredients.csv`):** `id`, `name`, `baseUnit`, `shoppingUnit`, `conversionFactor`, `createdAt`, `isSynthetic`

| Kolom (`DS-01`)     | Sumber `data/raw/ingredients.csv` | Tipe Data | Nullable | Rentang Nilai Valid / Format           | Deskripsi                                   |
| :------------------ | :-------------------------------- | :-------- | :------- | :------------------------------------- | :------------------------------------------ |
| `ingredient_id`     | `id`                              | `string`  | Tidak    | CUID 25 karakter, `18` nilai unik      | Primary key master bahan baku               |
| `ingredient_name`   | `name`                            | `string`  | Tidak    | Unik non-kosong (mis. `Beras Putih`)   | Nama baku bahan pangan                      |
| `base_unit`         | `baseUnit`                        | `string`  | Tidak    | Ketat: `gram`, `ml`, `pcs`             | Satuan terkecil untuk takaran per 1 porsi   |
| `shopping_unit`     | `shoppingUnit`                    | `string`  | Ya       | Ketat: `kg`, `liter`, `pack`, `papan`  | Satuan belanja pasar (`FS-04`)              |
| `conversion_factor` | `conversionFactor`                | `int64`   | Ya       | `10`, `16`, `50`, `200`, `250`, `1000` | Pembagi dari `base_unit` ke `shopping_unit` |
| `notes`             | _(tidak tersedia di raw)_         | `string`  | Ya       | Kosong pada snapshot aktual            | Kolom catatan opsional                      |
| `is_synthetic`      | `isSynthetic`                     | `boolean` | Tidak    | `true`                                 | Penanda data simulasi                       |
| `created_at`        | `createdAt`                       | `string`  | Tidak    | ISO-8601 UTC                           | Waktu pembuatan entri bahan                 |
| `updated_at`        | _(fallback ke `createdAt`)_       | `string`  | Tidak    | ISO-8601 UTC                           | Waktu pembaruan terakhir                    |

---

### 2.7 `recipe_items.csv` (`102` baris, `6` kolom) → `recipe_items_clean.csv` (`102` baris, `11` kolom)

- **Kolom Mentah (`data/raw/recipe_items.csv`):** `id`, `menuId`, `ingredientId`, `quantityPerPortion`, `createdAt`, `isSynthetic`
- **Constraint Unik:** `(menuId, ingredientId)` unik (`0` duplikat), mencakup `100%` dari `14` menu dan `18` bahan baku.

| Kolom (`DS-01`)        | Sumber `data/raw`                   | Tipe Data | Nullable | Rentang Nilai Valid / Format                     | Deskripsi                       |
| :--------------------- | :---------------------------------- | :-------- | :------- | :----------------------------------------------- | :------------------------------ |
| `recipe_item_id`       | `recipe_items.id`                   | `string`  | Tidak    | CUID 25 karakter, unik (`102` baris)             | Primary key baris resep         |
| `menu_id`              | `recipe_items.menuId`               | `string`  | Tidak    | ∈ `menus_clean.menu_id` (`14` menu tercakup)     | Kode menu                       |
| `menu_name`            | `menus_clean.menu_name`             | `string`  | Tidak    | Cocok dengan `menus_clean.menu_name`             | Nama menu                       |
| `ingredient_id`        | `recipe_items.ingredientId`         | `string`  | Tidak    | ∈ `ingredients_clean.ingredient_id` (`18` bahan) | Kode bahan                      |
| `ingredient_name`      | `ingredients_clean.ingredient_name` | `string`  | Tidak    | Cocok dengan `ingredients_clean.ingredient_name` | Nama bahan                      |
| `quantity_per_portion` | `recipe_items.quantityPerPortion`   | `float64` | Tidak    | Numerik `> 0`                                    | Takaran bahan untuk **1 porsi** |
| `base_unit`            | `ingredients_clean.base_unit`       | `string`  | Tidak    | `gram`, `ml`, `pcs`                              | Satuan dasar takaran per porsi  |
| `notes`                | _(tidak tersedia di raw)_           | `string`  | Ya       | Kosong                                           | Catatan opsional                |
| `is_synthetic`         | `recipe_items.isSynthetic`          | `boolean` | Tidak    | `true`                                           | Penanda data simulasi           |
| `created_at`           | `recipe_items.createdAt`            | `string`  | Tidak    | ISO-8601 UTC                                     | Waktu pembuatan baris resep     |
| `updated_at`           | _(fallback ke `createdAt`)_         | `string`  | Tidak    | ISO-8601 UTC                                     | Waktu pembaruan terakhir        |

---

### 2.8 `feedbacks.csv` (`18` baris, `7` kolom) & Paket Dataset AI (`data/synthetic/`)

#### 2.8.1 `feedbacks.csv` → `feedbacks_clean.csv` (`18` baris, `8` kolom)

- **Kolom Mentah (`data/raw/feedbacks.csv`):** `id`, `orderId`, `customerName`, `rating`, `comment`, `createdAt`, `isSynthetic` (`customerName` dihapus; kolom `sentiment` tidak ada di `data/raw` sehingga diisi kosong saat `DS-01` dan diprediksi via `AI-03`)

| Kolom (`DS-01`) | Sumber `data/raw/feedbacks.csv`  | Tipe Data | Nullable | Rentang Nilai Valid / Format               | Deskripsi                                      |
| :-------------- | :------------------------------- | :-------- | :------- | :----------------------------------------- | :--------------------------------------------- |
| `feedback_id`   | `id`                             | `string`  | Tidak    | CUID 25 karakter, unik (`18` baris)        | Primary key ulasan                             |
| `order_ref_id`  | `orders_clean.order_ref_id`      | `string`  | Ya       | ∈ `orders_clean.order_ref_id`              | Pesanan terkait                                |
| `customer_id`   | `orders_clean.customer_id`       | `string`  | Ya       | ∈ `customers_clean.customer_id`            | Pelanggan teranonimisasi                       |
| `rating`        | `rating`                         | `int64`   | Ya       | Integer `3` s.d. `5` (rata-rata `4,39`)    | Skor bintang ulasan                            |
| `sentiment`     | _(kosong di raw; diisi `AI-03`)_ | `string`  | Ya       | Kosong pada `feedbacks_clean.csv` saat ini | Label sentimen 2 kelas (`positive`/`negative`) |
| `comment`       | `comment`                        | `string`  | Tidak    | Teks bahasa Indonesia non-kosong, 0 PII    | Komentar ulasan pelanggan                      |
| `is_synthetic`  | `isSynthetic`                    | `boolean` | Tidak    | `true` pada 100% baris                     | Penanda ulasan simulasi                        |
| `created_at`    | `createdAt`                      | `string`  | Tidak    | ISO-8601 UTC                               | Waktu ulasan masuk                             |

#### 2.8.2 Paket Dataset Klasifikasi Teks AI (`data/synthetic/` — `AI-02` & `AI-03`)

- **`data/synthetic/relevance_dataset.csv`** (`481` baris, `6` kolom: `id`, `text`, `label` ∈ `{relevant, out_of_domain}`, `category` [17 topik], `is_synthetic = true`, `split` ∈ `{train: 384, test: 97}`, rasio 80:20, `0` overlap) — input model `AI-02` (`notebooks/04_relevance_classification.ipynb`).
- **`data/synthetic/sentiment_dataset.csv`** (`420` baris, `6` kolom: `id`, `text`, `sentiment` ∈ `{positive, negative}`, `category` [6 skenario termasuk `mixed_positive`/`mixed_negative`], `is_synthetic = true`, `split` ∈ `{train: 336, test: 84}`, rasio 80:20, `0` overlap) — input model `AI-03` (`notebooks/05_sentiment_analysis.ipynb`).

### 2.9 Tabel Audit `DS-01`

- **`data/processed/wrangling_cleaning_log.csv` (`9` baris):** `step`, `table`, `rows_in`, `rows_out`, `note`.
- **`data/processed/wrangling_invalid_records.csv` (`1` baris berflag `cancelled_with_payment`):** `ORD-202605-7CC5` (dipertahankan dan ditandai untuk transparansi audit keuangan `DS-02`/`FS-08`).

---

## 3. Standar Satuan Bahan Pangan & Tabel Faktor Konversi (`data/raw/ingredients.csv`)

Seluruh perhitungan kebutuhan bahan baku pada `DS-02`, `DS-06`, dan kalkulator bahan `FS-04` mengikuti satuan aktual pada `data/raw/ingredients.csv` (`baseUnit ∈ {gram, ml, pcs}`, `shoppingUnit ∈ {kg, liter, pack, papan}`):

| Dari (`base_unit`)        | Ke (`shopping_unit`) | Faktor Konversi (`conversion_factor`) | Formula Konversi     | Contoh Bahan di `data/raw/ingredients.csv`                                                                                              | Status Validasi             |
| :------------------------ | :------------------- | :------------------------------------ | :------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------- |
| `gram`                    | `kg`                 | `1000`                                | `kg = gram / 1000`   | Beras Putih, Daging Ayam Potong, Kerupuk Mentah, Sambal & Cabai, Sayuran Lalapan, Sayuran Acar, Krecek Kulit Sapi, Kentang, Bumbu Masak | **Baku Metrik (SI)**        |
| `ml`                      | `liter`              | `1000`                                | `liter = ml / 1000`  | Minyak Goreng, Santan & Bumbu Nasi Uduk/Kuning                                                                                          | **Baku Metrik (SI)**        |
| `gram` (Tempe)            | `papan`              | `250`                                 | `papan = gram / 250` | Tempe (`1` papan standar `250` gram)                                                                                                    | `[Menunggu Konfirmasi PIC]` |
| `gram` (Mie Kuning/Bihun) | `pack`               | `200`                                 | `pack = gram / 200`  | Mie Kuning Kering, Mie Bihun Kering                                                                                                     | `[Menunggu Konfirmasi PIC]` |
| `gram` (Mie Soun)         | `pack`               | `250`                                 | `pack = gram / 250`  | Mie Soun Kering                                                                                                                         | `[Menunggu Konfirmasi PIC]` |
| `pcs` (Telur)             | `kg`                 | `16`                                  | `kg = pcs / 16`      | Telur Ayam (`16` butir/pcs per kg)                                                                                                      | `[Menunggu Konfirmasi PIC]` |
| `pcs` (Buah)              | `kg`                 | `10`                                  | `kg = pcs / 10`      | Buah (Pisang/Jeruk) (`10` pcs per kg)                                                                                                   | `[Menunggu Konfirmasi PIC]` |
| `pcs` (Kemasan)           | `pack`               | `50`                                  | `pack = pcs / 50`    | Kotak Nasi Boks + Sendok (`1` pack isi `50` pcs)                                                                                        | `[Menunggu Konfirmasi PIC]` |

### Aturan Agregasi & Presisi Kalkulator Bahan (`FS-04`)

1. Hitung total kebutuhan per bahan pada `base_unit` terlebih dahulu (`baseAmount = SUM(portion × quantityPerPortion)`) sebelum dibagi `conversion_factor`, agar perhitungan 10, 50, dan 100 porsi identik 100% dengan hitungan manual.
2. Pada analitik/visualisasi (`DS-02`), perbandingan antar-bahan **wajib memisahkan dimensi satuan** (`gram → kg` setara vs `ml → liter` vs `pcs → kg / pack`) agar bahan bersatuan kemasan kecil tidak tampak lebih besar daripada bahan bersatuan `kg`.

---

## 4. Aturan Guardrail `is_synthetic` & Pembatasan Klaim Simulasi

Sesuai **Project Plan A26-CS105** dan **`PRD §5.2`**:

1. **Pewarisan Penanda Jujur:** Pipeline `DS-01` mewarisi nilai `isSynthetic` langsung dari 9 tabel `data/raw/` ke seluruh 8 tabel bersih `data/processed/`. Pada dataset saat ini, **100% baris `data/raw/`, `data/processed/`, dan `data/synthetic/` bertanda `is_synthetic = True`**.
2. **Pemisahan Tegas di UI & API (`FS-08` / `AI-06`):** Filter default produksi adalah `is_synthetic = false`. Apabila dasbor atau laporan menampilkan data simulasi (`is_synthetic = true`), sistem wajib menampilkan badge/banner **"Data Simulasi"** dan melarang klaim bahwa angka tersebut adalah transaksi/ulasan nyata pelanggan Catering Si Kembar.
3. **Anti-Kebocoran Data (_Zero Data Leakage_):** Split `train`/`test` pada `relevance_dataset.csv` dan `sentiment_dataset.csv` terstratifikasi 80:20 dengan `0` overlap; split forecasting (`DS-04`) wajib kronologis tanpa _random shuffle_.
4. **Pembatasan Klaim Operasional (Siap untuk `README.md`):** Seluruh hasil EDA (`n = 20` pesanan simulasi / `18` valid periode `2026-01-08` s.d. `2026-08-31` pada snapshot aktif `data/raw/`), estimasi kebutuhan bahan baku berbasis resep simulasi, dan prediksi forecasting berfungsi sebagai **alat bantu kuantitatif pendukung perencanaan dan demonstrasi sistem**, bukan jaminan akurasi operasional penuh dan bukan klaim dampak bisnis komersial nyata.
