# Kamus Data Resmi (Data Dictionary) — Smart Catering / Catering Si Kembar (A26-CS105)

**Issue Referensi:** `DS-03` (Kamus Data & Penyelarasan Skema)  
**Target Konsumen:** Data Science (`DS-01`–`DS-06`), Full-Stack (`FS-02`, `FS-04`, `FS-05`, `FS-06`, `FS-08`), AI Engineering (`AI-02`, `AI-03`, `AI-05`, `AI-06`)  
**Acuan Skema:** Dataset bersih `DS-01` (`data/processed/*`, ekspor basis data 9 tabel bergaya Prisma/`FS-02`), kontrak `PRD §4.3`, skema Prisma `FS-02` (`packages/db/prisma/schema.prisma`), dan kalkulator bahan `FS-04`  
**Terakhir Diperbarui:** Desember 2026

Dokumen ini adalah **referensi tunggal (_single source of truth_)** untuk struktur tabel, penamaan kolom, tipe data, rentang nilai valid, enum resmi, standar satuan bahan pangan, faktor konversi, serta aturan guardrail `is_synthetic` pada proyek Smart Catering.

> **Status Data `DS-01` Saat Ini:** Seluruh 8 tabel bersih pada `data/processed/` berasal dari ekspor uji/seed basis data (`data/raw/`, 9 tabel CSV, diabaikan Git) dengan **`is_synthetic = True` pada 100% baris**. Data ini merupakan **data simulasi**, bukan transaksi operasional riil Catering Si Kembar (ekspor data primer riil tetap `[Menunggu Konfirmasi PIC]`).

---

## 1. Konvensi Umum & Enum Resmi (`PRD §4.3` & `FS-02`)

### 1.1 Konvensi Tipe, Format & Privasi

- **Format Tanggal & Waktu:** Tanggal bertipe string ISO `YYYY-MM-DD` (`order_date`, `event_date`, `paid_date`, `created_date`); waktu acara `HH:MM` (`event_time`); timestamp sumber dipertahankan pada `paid_at` (`YYYY-MM-DD HH:MM:SS`).
- **Mata Uang:** Rupiah bilangan bulat (`int64` / `Int`, tanpa desimal _floating-point_) untuk mencegah galat pembulatan.
- **Konvensi Penamaan Kolom:** `snake_case` pada berkas analitik CSV/Parquet (`data/processed/`, `data/synthetic/`); `camelCase` pada model Prisma/JSON API (`FS-02`–`FS-08`).
- **Zero-PII & Zero-Gaji:** `customers.id` disamarkan ke `CUST_001`..`CUST_010`; `name`, `phone`, alamat jalan, dan `customerName` pada `orders`/`feedbacks` dihapus; lokasi dibatasi ke level kota/kabupaten (`city`); `0` data gaji/rekening; `data/raw/*` tidak pernah di-commit.

### 1.2 Daftar Enum Resmi Lintas Modul

| Enum                   | Nilai Valid Resmi                                                                | Berlaku Pada                                                     | Catatan Penyelarasan                                                                                                |
| :--------------------- | :------------------------------------------------------------------------------- | :--------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| **`OrderStatus`**      | `DRAFT`, `CONFIRMED`, `IN_PREPARATION`, `READY`, `DELIVERED`, `CANCELLED`        | `orders_clean.order_status`, `Order.status` (`FS-02`)            | Sumber `COMPLETED` dipetakan ke `DELIVERED`; dataset saat ini memuat `{DELIVERED, CANCELLED}`                       |
| **`PaymentStatus`**    | `UNPAID`, `PARTIALLY_PAID`, `PAID`                                               | `orders_clean.payment_status`, `Invoice.paymentStatus` (`FS-02`) | Sumber `DP_PAID` dipetakan ke `PARTIALLY_PAID`; ketat 3 nilai (`0 UNKNOWN`)                                         |
| **`PaymentType`**      | `DOWN_PAYMENT`, `FINAL_PAYMENT`                                                  | `payments_clean.payment_type`, `Payment.paymentType` (`FS-02`)   | `DP`/`CICILAN` → `DOWN_PAYMENT`, `PELUNASAN`/`LUNAS` → `FINAL_PAYMENT` (nilai asli tersimpan di `payment_type_raw`) |
| **`MenuCategory`**     | `Nasi Boks 10K`, `Nasi Boks 13K`, `Nasi Boks 16K` (+ `Prasmanan`, `Snack Box`)   | `menus_clean.menu_category`, `Menu.category` (`FS-02`)           | 3 tingkat harga paket nasi boks pada katalog saat ini (`14` menu aktif)                                             |
| **`PaymentMethod`**    | `TRANSFER_BCA`, `TRANSFER_BRI`, `TRANSFER_MANDIRI`, `QRIS`, `CASH`               | `payments_clean.method`, `Payment.method` (`FS-02`)              | Kanal pembayaran tercatat pada ekspor `payments.csv`                                                                |
| **`RelevanceLabel`**   | `relevant`, `out_of_domain`                                                      | `relevance_dataset.label` (`AI-02`)                              | Klasifikasi biner 2 kelas (tanpa multi-intent); dipetakan ke `ChatLog.isRelevant`                                   |
| **`SentimentLabel`**   | `positive`, `negative`                                                           | `sentiment_dataset.sentiment`, `Feedback.sentiment` (`AI-03`)    | Klasifikasi sentimen 2 kelas                                                                                        |
| **`DatasetSplit`**     | `train`, `test`                                                                  | `relevance_dataset.split`, `sentiment_dataset.split`             | Pemisahan ketat 80:20 anti-_data leakage_ (0 overlap teks/ID)                                                       |
| **`NotificationType`** | `H_MINUS_1`, `DP_REMINDER`, `SHOPPING_LIST`, `WEEKLY_FINANCE_SUMMARY`, `GENERAL` | `NotificationLog.type` (`FS-02`, `FS-09`)                        | Enum pengingat otomatis sistem                                                                                      |

---

## 2. Definisi Lengkap Tabel & Kolom (`data/processed/` & `data/synthetic/`)

### 2.1 Tabel `customers` (Pelanggan Teranonimisasi)

- **Berkas `DS-01`:** `data/processed/customers_clean.csv` (`10` baris, `5` kolom, `is_synthetic = True`)
- **Padanan DB `FS-02`:** Model `Customer` (`customers`) — kolom PII (`name`, `phone`, `address`) dihapus dari ekspor bersih.

| Kolom (`DS-01`)     | Padanan `FS-02`        | Tipe Data | Nullable | Rentang Nilai Valid / Format                                                                 | Deskripsi                                                                        |
| :------------------ | :--------------------- | :-------- | :------- | :------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------- |
| `customer_id`       | `Customer.id`          | `string`  | Tidak    | Pola `^CUST_\d{3}$` (`CUST_001`..`CUST_010`), unik                                           | Primary key pelanggan teranonimisasi                                             |
| `customer_category` | _(turunan heuristik)_  | `string`  | Tidak    | `Perusahaan`, `Instansi`, `Perorangan`                                                       | Kategori segmen diturunkan dari awalan nama (PT/CV/UD, Klinik/RS/Dinas, lainnya) |
| `city`              | `Customer.address`     | `string`  | Tidak    | `Yogyakarta`, `Sleman`, `Bantul`, `Kulon Progo`, `Gunungkidul`, `Klaten`, `Magelang`, `Solo` | Wilayah tingkat kota/kabupaten (segmen terakhir alamat; nama jalan dihapus)      |
| `created_date`      | `Customer.createdAt`   | `string`  | Tidak    | ISO `YYYY-MM-DD` (aktual: `2026-12-09`)                                                      | Tanggal pencatatan pelanggan                                                     |
| `is_synthetic`      | `Customer.isSynthetic` | `boolean` | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)                                           | Penanda data simulasi vs data riil                                               |

---

### 2.2 Tabel `orders` (Pesanan — Header Transaksi + Ringkasan Invoice)

- **Berkas `DS-01`:** `data/processed/orders_clean.csv` & `orders_clean.parquet` (`20` baris, `26` kolom, `is_synthetic = True`)
- **Padanan DB `FS-02`:** Model `Order` (`orders`) bergabung 1:1 dengan `Invoice` (`invoices`)
- **Primary Key:** `order_ref_id` (`ORD-YYYYMMDD-NNN`)

| Kolom (`DS-01`)          | Padanan `FS-02`          | Tipe Data | Nullable | Rentang Nilai Valid / Format                                           | Deskripsi                                                                                     |
| :----------------------- | :----------------------- | :-------- | :------- | :--------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------- |
| `order_ref_id`           | `Order.orderNumber`      | `string`  | Tidak    | Pola `^ORD-\d{8}-\d{3}$`, unik (`20` nilai)                            | Kunci referensi utama lintas tabel (`order_items_clean`, `payments_clean`, `feedbacks_clean`) |
| `invoice_number`         | `Invoice.invoiceNumber`  | `string`  | Tidak    | Pola `^INV-\d{8}-\d{3}$`, unik (`20` nilai)                            | Nomor tagihan 1:1 dengan pesanan                                                              |
| `order_date`             | `Order.createdAt` (date) | `string`  | Tidak    | ISO `YYYY-MM-DD` (aktual: `2026-01-08` s.d. `2026-08-31`)              | Tanggal pencatatan pesanan                                                                    |
| `event_date`             | `Order.eventDate`        | `string`  | Ya       | ISO `YYYY-MM-DD` (aktual: `2026-01-17` s.d. `2026-09-10`, `0` null)    | Tanggal pelaksanaan acara; acuan filter default dasbor (`DS-02`/`FS-08`)                      |
| `event_time`             | `Order.eventTime`        | `string`  | Tidak    | Format `HH:MM` (aktual: `09:00` s.d. `17:15`)                          | Jam pengantaran/acara                                                                         |
| `is_event_date_missing`  | _(flag audit DS)_        | `boolean` | Tidak    | `true`, `false` (`false` pada 100% ekspor saat ini)                    | Penanda jika `event_date` kosong pada sumber                                                  |
| `customer_id`            | `Order.customerId`       | `string`  | Tidak    | Foreign key ∈ `customers_clean.customer_id` (`CUST_001`..`CUST_010`)   | ID pelanggan teranonimisasi                                                                   |
| `customer_category`      | _(denormalisasi)_        | `string`  | Tidak    | `Perusahaan`, `Instansi`, `Perorangan`                                 | Kategori segmen pelanggan                                                                     |
| `city`                   | `Order.deliveryAddress`  | `string`  | Tidak    | 8 kota/kabupaten wilayah DIY & sekitar                                 | Lokasi pengantaran tingkat kota/kabupaten (tanpa alamat jalan)                                |
| `menu_id`                | _(agregasi `OrderItem`)_ | `string`  | Tidak    | Daftar `menu_id` dipisahkan ` \| `                                     | Gabungan kode menu baku pada satu pesanan                                                     |
| `menu_name`              | _(agregasi `OrderItem`)_ | `string`  | Tidak    | Gabungan nama menu baku dipisahkan ` + `                               | Ringkasan nama menu baku yang dipesan                                                         |
| `item_count`             | `COUNT(OrderItem)`       | `int64`   | Tidak    | Integer `>= 1` (aktual: `1` s.d. `2`)                                  | Jumlah jenis menu berbeda dalam satu pesanan                                                  |
| `portions`               | `SUM(OrderItem.portion)` | `int64`   | Tidak    | Integer `> 0` (aktual: `50` s.d. `400`; valid `DELIVERED`: `80`–`400`) | Total akumulasi porsi seluruh item dalam pesanan                                              |
| `unit`                   | _(satuan produk jadi)_   | `string`  | Tidak    | `box`                                                                  | Satuan baku paket pesanan                                                                     |
| `total_price`            | `Order.totalAmount`      | `int64`   | Tidak    | Rupiah integer `> 0` (aktual: `650.000` s.d. `6.400.000`)              | Total tagihan pesanan (`= SUM(order_items.subtotal)`)                                         |
| `addons_subtotal`        | _(kompatibilitas DS-02)_ | `int64`   | Tidak    | Rupiah integer `>= 0` (`0` pada skema baru tanpa add-on terpisah)      | Subtotal tambahan (_add-on_); dipertahankan demi kompatibilitas kontrak                       |
| `gross_total_price`      | `Invoice.totalAmount`    | `int64`   | Tidak    | Rupiah integer `> 0` (`total_price + addons_subtotal`)                 | Total tagihan bruto invoice                                                                   |
| `min_dp_amount`          | `Invoice.minDpAmount`    | `int64`   | Tidak    | Rupiah integer `>= 0` (aktual: `325.000`–`3.200.000`, `50%` tagihan)   | Nominal DP minimal pada invoice sumber (`[Menunggu Konfirmasi PIC]` 50% vs 60%)               |
| `paid_amount`            | `Invoice.paidAmount`     | `int64`   | Tidak    | Rupiah integer `>= 0` (`0` s.d. `6.400.000`, `= SUM(payments)`)        | Total pembayaran aktual yang sudah masuk untuk pesanan ini                                    |
| `payment_status`         | `Invoice.paymentStatus`  | `string`  | Tidak    | Enum `PaymentStatus`: `UNPAID`, `PARTIALLY_PAID`, `PAID`               | Status pembayaran terverifikasi terhadap `paid_amount` vs `total_price`                       |
| `order_status`           | `Order.status`           | `string`  | Tidak    | Enum `OrderStatus`: `DELIVERED`, `CANCELLED` (DB: 6 nilai enum)        | Status operasional pesanan                                                                    |
| `cancelled_with_payment` | _(flag audit DS)_        | `boolean` | Tidak    | `true`, `false` (`1` order `true`: `ORD-20260505-016`, DP Rp 488 rb)   | Penanda pesanan `CANCELLED` yang sudah menerima pembayaran                                    |
| `is_outlier_iqr`         | _(flag audit DS)_        | `boolean` | Tidak    | `true`, `false` (`0` baris `true` pada ekspor saat ini)                | Penanda porsi di atas pagar atas IQR                                                          |
| `is_outlier_portions`    | _(flag audit DS)_        | `boolean` | Tidak    | `true`, `false` (`true` jika `portions >= 500`; `0` baris saat ini)    | Penanda pesanan skala besar tanpa penghapusan                                                 |
| `outlier_reason`         | _(catatan audit DS)_     | `string`  | Ya       | Teks penjelasan outlier atau kosong/null                               | Catatan rasional pelabelan outlier                                                            |
| `is_synthetic`           | `Order.isSynthetic`      | `boolean` | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)                     | Flag wajib pemisah data simulasi vs data riil                                                 |

---

### 2.3 Tabel `order_items` (Rincian Item Menu per Pesanan)

- **Berkas `DS-01`:** `data/processed/order_items_clean.csv` & `order_items_clean.parquet` (`30` baris, `17` kolom, `is_synthetic = True`)
- **Padanan DB `FS-02`:** Model `OrderItem` (`order_items`)

| Kolom (`DS-01`)       | Padanan `FS-02`         | Tipe Data | Nullable | Rentang Nilai Valid / Format                                          | Deskripsi                                           |
| :-------------------- | :---------------------- | :-------- | :------- | :-------------------------------------------------------------------- | :-------------------------------------------------- |
| `order_ref_id`        | `OrderItem.orderId`     | `string`  | Tidak    | Foreign key ∈ `orders_clean.order_ref_id` (`20` nilai unik)           | Kunci relasi ke pesanan induk                       |
| `order_date`          | `Order.createdAt`       | `string`  | Tidak    | ISO `YYYY-MM-DD`                                                      | Tanggal pesanan                                     |
| `event_date`          | `Order.eventDate`       | `string`  | Ya       | ISO `YYYY-MM-DD` (`0` null saat ini)                                  | Tanggal acara                                       |
| `customer_id`         | `Order.customerId`      | `string`  | Tidak    | `CUST_001`..`CUST_010`                                                | ID pelanggan teranonimisasi                         |
| `customer_category`   | _(denormalisasi)_       | `string`  | Tidak    | `Perusahaan`, `Instansi`, `Perorangan`                                | Kategori segmen pelanggan                           |
| `city`                | `Order.deliveryAddress` | `string`  | Tidak    | 8 kota/kabupaten wilayah DIY & sekitar                                | Wilayah lokasi pengiriman                           |
| `menu_id`             | `OrderItem.menuId`      | `string`  | Tidak    | Foreign key ∈ `menus_clean.menu_id` (`14` nilai unik)                 | Kode menu baku                                      |
| `menu_name`           | `OrderItem.menuName`    | `string`  | Tidak    | 14 nama menu baku resmi (tanpa akhiran harga)                         | Snapshot nama menu baku                             |
| `menu_category`       | `Menu.category`         | `string`  | Tidak    | `Nasi Boks 10K`, `Nasi Boks 13K`, `Nasi Boks 16K`                     | Kategori harga paket menu                           |
| `portions`            | `OrderItem.portion`     | `int64`   | Tidak    | Integer `> 0` (aktual: `50` s.d. `300`)                               | Jumlah porsi item menu terkait                      |
| `unit`                | _(satuan produk jadi)_  | `string`  | Tidak    | `box`                                                                 | Satuan baku item pesanan                            |
| `unit_price`          | `OrderItem.unitPrice`   | `int64`   | Tidak    | Rupiah integer `> 0` (`10.000`, `13.000`, `16.000`; `= price`)        | Harga satuan resmi dari katalog `menus` (0 selisih) |
| `total_price`         | `OrderItem.subtotal`    | `int64`   | Tidak    | Rupiah integer `> 0`, `portions × unit_price` (`650.000`–`4.800.000`) | Subtotal harga item menu                            |
| `payment_status`      | `Invoice.paymentStatus` | `string`  | Tidak    | Enum `PaymentStatus`: `UNPAID`, `PARTIALLY_PAID`, `PAID`              | Status pembayaran pesanan induk                     |
| `order_status`        | `Order.status`          | `string`  | Tidak    | Enum `OrderStatus`: `DELIVERED`, `CANCELLED`                          | Status operasional pesanan induk                    |
| `is_synthetic`        | `Order.isSynthetic`     | `boolean` | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)                    | Penanda data simulasi vs data riil                  |
| `is_outlier_portions` | _(flag audit DS)_       | `boolean` | Tidak    | `true`, `false` (`1` item di atas IQR item `255`, yaitu `300`)        | Flag outlier porsi pada level item                  |

---

### 2.4 Tabel `menus` (Katalog Menu Baku)

- **Berkas `DS-01`:** `data/processed/menus_clean.csv` (`14` baris, `7` kolom, `is_synthetic = True`)
- **Padanan DB `FS-02`:** Model `Menu` (`menus`)

| Kolom (`DS-01`) | Padanan `FS-02` | Tipe Data | Nullable | Rentang Nilai Valid / Format                                      | Deskripsi                                                    |
| :-------------- | :-------------- | :-------- | :------- | :---------------------------------------------------------------- | :----------------------------------------------------------- |
| `menu_id`       | `Menu.id`       | `string`  | Tidak    | `mnu_10k_a`..`d`, `mnu_13k_a`..`d`, `mnu_16k_a`..`f` (`14` unik)  | Primary key katalog menu baku                                |
| `menu_name`     | `Menu.name`     | `string`  | Tidak    | String unik non-kosong (akhiran `(Rp. xx.000)` telah dibersihkan) | Nama menu baku                                               |
| `menu_category` | `Menu.category` | `string`  | Tidak    | `Nasi Boks 10K`, `Nasi Boks 13K`, `Nasi Boks 16K`                 | Kategori paket menu                                          |
| `price`         | `Menu.price`    | `int64`   | Tidak    | Rupiah integer `> 0` (`10.000`, `13.000`, `16.000`)               | Harga resmi per 1 box (sumber harga tunggal backend `FS-05`) |
| `is_active`     | `Menu.isActive` | `boolean` | Tidak    | `true`, `false` (`true` pada 14 menu aktif)                       | Status ketersediaan menu                                     |
| `unit`          | _(implisit)_    | `string`  | Tidak    | `box`                                                             | Satuan jual paket                                            |
| `is_synthetic`  | _(audit DS)_    | `boolean` | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)                | Penanda data simulasi vs katalog resmi terkonfirmasi PIC     |

---

### 2.5 Tabel `payments` (Catatan Transaksi Pembayaran)

- **Berkas `DS-01`:** `data/processed/payments_clean.csv` & `payments_clean.parquet` (`38` baris, `9` kolom, `19` order unik, `is_synthetic = True`)
- **Padanan DB `FS-02`:** Model `Payment` (`payments`)
- **Aturan Integritas Referensial:** `payments_clean.order_ref_id ⊆ orders_clean.order_ref_id` (`0` _orphan payments_), `0` `paid_date < order_date`, `SUM(amount) == orders_clean.paid_amount` untuk 100% pesanan, `0` _overpaid_.

| Kolom (`DS-01`)    | Padanan `FS-02`       | Tipe Data | Nullable | Rentang Nilai Valid / Format                                       | Deskripsi                                                                              |
| :----------------- | :-------------------- | :-------- | :------- | :----------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| `payment_id`       | `Payment.id`          | `string`  | Tidak    | String ID transaksi unik (mis. `cm4a1p001_test`)                   | Primary key transaksi pembayaran                                                       |
| `order_ref_id`     | `Invoice.orderId`     | `string`  | Tidak    | Foreign key ∈ `orders_clean.order_ref_id`                          | Relasi ke pesanan terkait                                                              |
| `payment_type`     | `Payment.paymentType` | `string`  | Tidak    | Enum `PaymentType`: `DOWN_PAYMENT`, `FINAL_PAYMENT`                | Tahap pembayaran baku `FS-02`                                                          |
| `payment_type_raw` | _(audit sumber)_      | `string`  | Tidak    | `DP`, `CICILAN`, `PELUNASAN`, `LUNAS`                              | Nilai mentah sumber sebelum pemetaan ke `PaymentType` (`CICILAN` perlu konfirmasi tim) |
| `amount`           | `Payment.amount`      | `int64`   | Tidak    | Rupiah integer `> 0` (aktual: `488.000` s.d. `3.200.000`)          | Nominal uang diterima pada transaksi tersebut                                          |
| `method`           | `Payment.method`      | `string`  | Tidak    | `TRANSFER_BCA`, `TRANSFER_BRI`, `TRANSFER_MANDIRI`, `QRIS`, `CASH` | Kanal metode pembayaran                                                                |
| `paid_at`          | `Payment.paidAt`      | `string`  | Tidak    | Timestamp `YYYY-MM-DD HH:MM:SS`                                    | Waktu pembayaran dicatat                                                               |
| `paid_date`        | `Payment.paidAt` (dt) | `string`  | Tidak    | ISO `YYYY-MM-DD` (aktual: `2026-01-10` s.d. `2026-09-10`)          | Tanggal pembayaran (`paid_date >= order_date`)                                         |
| `is_synthetic`     | _(via `Order`)_       | `boolean` | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)                 | Penanda data simulasi vs data riil                                                     |

---

### 2.6 Tabel `ingredients` (Master Bahan Baku)

- **Berkas `DS-01`:** `data/processed/ingredients_clean.csv` (`18` baris, `6` kolom, `is_synthetic = True`)
- **Padanan DB `FS-02` & `FS-04`:** Model `Ingredient` (`ingredients`)

| Kolom (`DS-01`)     | Padanan `FS-02`               | Tipe Data | Nullable | Rentang Nilai Valid / Format                                                                              | Deskripsi                                                                     |
| :------------------ | :---------------------------- | :-------- | :------- | :-------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- |
| `ingredient_id`     | `Ingredient.id`               | `string`  | Tidak    | `ing_001`..`ing_018` (`18` unik)                                                                          | Primary key master bahan baku                                                 |
| `ingredient_name`   | `Ingredient.name`             | `string`  | Tidak    | String unik non-kosong (mis. `Beras Putih`, `Daging Ayam Potong`)                                         | Nama baku bahan pangan                                                        |
| `base_unit`         | `Ingredient.baseUnit`         | `string`  | Tidak    | Aktual: `gram`, `ml`, `pcs` (standar `FS-04` juga mendukung `butir`, `ikat`, `siung`, `lembar`, `batang`) | Satuan terkecil untuk takaran per 1 porsi                                     |
| `shopping_unit`     | `Ingredient.shoppingUnit`     | `string`  | Tidak    | Aktual: `kg`, `liter`, `pack`, `papan` (standar juga mendukung `ikat`, `pcs`)                             | Satuan belanja pasar untuk tampilan daftar belanja `FS-04`                    |
| `conversion_factor` | `Ingredient.conversionFactor` | `int64`   | Tidak    | Integer `> 0` (aktual: `10`, `16`, `50`, `200`, `250`, `1000`)                                            | Pembagi dari `base_unit` ke `shopping_unit` (`display = total_base / factor`) |
| `is_synthetic`      | _(metadata seed)_             | `boolean` | Tidak    | `true`, `false` (`true` hingga divalidasi penuh PIC)                                                      | Penanda status simulasi vs parameter bahan terkonfirmasi PIC                  |

---

### 2.7 Tabel `recipe_items` (Formula Resep Standar per 1 Porsi)

- **Berkas `DS-01`:** `data/processed/recipe_items_clean.csv` (`102` baris, `7` kolom, mencakup 100% dari `14` menu aktif, `is_synthetic = True`)
- **Padanan DB `FS-02` & `FS-04`:** Model `RecipeItem` (`recipe_items`)
- **Constraint Unik:** `(menu_id, ingredient_id)` unik. Jika di DB ada menu aktif tanpa baris di `recipe_items`, kalkulator `FS-04` wajib mengembalikan `warnings` eksplisit menyebut nama menu bermasalah.

| Kolom (`DS-01`)        | Padanan `FS-02`                 | Tipe Data       | Nullable | Rentang Nilai Valid / Format                                 | Deskripsi                                             |
| :--------------------- | :------------------------------ | :-------------- | :------- | :----------------------------------------------------------- | :---------------------------------------------------- |
| `recipe_item_id`       | `RecipeItem.id`                 | `string`        | Tidak    | `rcp_001`..`rcp_102`, unik                                   | Primary key baris resep                               |
| `menu_id`              | `RecipeItem.menuId`             | `string`        | Tidak    | Foreign key ∈ `menus_clean.menu_id` (`14` menu tercakup)     | Kode menu yang diracik                                |
| `ingredient_id`        | `RecipeItem.ingredientId`       | `string`        | Tidak    | Foreign key ∈ `ingredients_clean.ingredient_id` (`18` bahan) | Kode bahan penyusun                                   |
| `quantity_per_portion` | `RecipeItem.quantityPerPortion` | `decimal(10,2)` | Tidak    | Numerik `> 0` (aktual: `1` s.d. `120`)                       | Takaran baku bahan untuk **1 porsi** menu             |
| `ingredient_name`      | _(join `Ingredient`)_           | `string`        | Tidak    | Sama dengan `ingredients_clean.ingredient_name`              | Nama bahan baku (denormalisasi analitik)              |
| `base_unit`            | `Ingredient.baseUnit`           | `string`        | Tidak    | `gram`, `ml`, `pcs` (cocok 100% dengan `ingredients_clean`)  | Satuan dasar takaran per porsi                        |
| `is_synthetic`         | _(metadata seed)_               | `boolean`       | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)           | Penanda resep simulasi vs resep sah terkonfirmasi PIC |

---

### 2.8 Tabel `feedbacks` & Paket Dataset AI (`relevance_dataset`, `sentiment_dataset`)

#### 2.8.1 Tabel `feedbacks` (Ulasan Pesanan Teranonimisasi — `DS-01` / `FS-02`)

- **Berkas `DS-01`:** `data/processed/feedbacks_clean.csv` (`18` baris, `7` kolom, `is_synthetic = True`; kolom `customerName` telah dihapus)
- **Padanan DB `FS-02`:** Model `Feedback` (`feedbacks`)

| Kolom (`DS-01`) | Padanan `FS-02`        | Tipe Data | Nullable | Rentang Nilai Valid / Format                        | Deskripsi                                    |
| :-------------- | :--------------------- | :-------- | :------- | :-------------------------------------------------- | :------------------------------------------- |
| `feedback_id`   | `Feedback.id`          | `string`  | Tidak    | String unik (`cm4a1f001_test`..`cm4a1f018_test`)    | Primary key ulasan                           |
| `order_ref_id`  | `Feedback.orderId`     | `string`  | Tidak    | Foreign key ∈ `orders_clean.order_ref_id`           | Pesanan terkait                              |
| `customer_id`   | _(anonimisasi)_        | `string`  | Tidak    | Foreign key ∈ `customers_clean.customer_id`         | Pelanggan pengulas teranonimisasi            |
| `rating`        | `Feedback.rating`      | `int64`   | Tidak    | Integer `1` s.d. `5` (aktual: `3`–`5`, mean `4,39`) | Skor bintang ulasan                          |
| `comment`       | `Feedback.comment`     | `string`  | Tidak    | Teks bahasa Indonesia non-kosong, 0 PII             | Komentar ulasan pelanggan                    |
| `created_date`  | `Feedback.createdAt`   | `string`  | Tidak    | ISO `YYYY-MM-DD`                                    | Tanggal ulasan masuk                         |
| `is_synthetic`  | `Feedback.isSynthetic` | `boolean` | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)  | Penanda data ulasan simulasi vs ulasan nyata |

#### 2.8.2 Paket Dataset Klasifikasi Teks AI (`data/synthetic/` — `AI-02` & `AI-03`)

- **`data/synthetic/relevance_dataset.csv`** (`481` baris, `6` kolom: `id`, `text`, `label` ∈ `{relevant, out_of_domain}`, `category` [17 topik], `is_synthetic = true`, `split` ∈ `{train: 384, test: 97}`, rasio 80:20, 0 overlap) — input model `AI-02` (`notebooks/04_relevance_classification.ipynb` & `apps/ai-service/tests/test_relevance_ml_pipeline.py`).
- **`data/synthetic/sentiment_dataset.csv`** (`420` baris, `6` kolom: `id`, `text`, `sentiment` ∈ `{positive, negative}`, `category` [6 skenario termasuk `mixed_positive`/`mixed_negative`], `is_synthetic = true`, `split` ∈ `{train: 336, test: 84}`, rasio 80:20, 0 overlap) — input model `AI-03` (`notebooks/05_sentiment_analysis.ipynb` & `apps/ai-service/tests/test_sentiment_ml_pipeline.py`).

### 2.9 Tabel Audit `DS-01`

- **`data/processed/wrangling_cleaning_log.csv` (`10` baris):** `tahap`, `aturan`, `baris_terdampak`, `catatan_rasional`.
- **`data/processed/wrangling_invalid_records.csv` (`0` baris pada ekspor saat ini):** `order_ref_id`, `menu_id`, `portions`, `unit_price`, `total_price`, `order_status`, `invalid_reason`.

---

## 3. Standar Satuan Baku Bahan Pangan & Tabel Faktor Konversi (`FS-02` & `FS-04`)

Seluruh perhitungan kebutuhan bahan baku pada kalkulator resep (`FS-04`), pesanan (`FS-05`), daftar belanja (`FS-09`), dan estimasi bahan forecasting (`DS-05` + `FS-08`) mengikuti standar satuan dan faktor konversi berikut:

| Dari (`base_unit`)        | Ke (`shopping_unit`) | Faktor Konversi (`conversion_factor`) | Formula Konversi          | Contoh Bahan di `ingredients_clean.csv` (`DS-01`)                                              | Status Validasi             |
| :------------------------ | :------------------- | :------------------------------------ | :------------------------ | :--------------------------------------------------------------------------------------------- | :-------------------------- |
| `gram`                    | `kg`                 | `1000`                                | `kg = gram / 1000`        | Beras Putih, Daging Ayam Potong, Kerupuk Mentah, Sambal, Lalapan, Acar, Krecek, Kentang, Bumbu | **Baku Metrik (SI)**        |
| `ml`                      | `liter`              | `1000`                                | `liter = ml / 1000`       | Minyak Goreng, Santan & Bumbu Nasi Uduk/Kuning                                                 | **Baku Metrik (SI)**        |
| `gram` (Tempe)            | `papan`              | `250`                                 | `papan = gram / 250`      | Tempe (`ing_004`)                                                                              | `[Menunggu Konfirmasi PIC]` |
| `gram` (Mie Kuning/Bihun) | `pack`               | `200`                                 | `pack = gram / 200`       | Mie Kuning Kering (`ing_005`), Mie Bihun Kering (`ing_006`)                                    | `[Menunggu Konfirmasi PIC]` |
| `gram` (Mie Soun)         | `pack`               | `250`                                 | `pack = gram / 250`       | Mie Soun Kering (`ing_007`)                                                                    | `[Menunggu Konfirmasi PIC]` |
| `pcs` / `butir` (Telur)   | `kg`                 | `16`                                  | `kg = pcs / 16`           | Telur Ayam (`ing_003`)                                                                         | `[Menunggu Konfirmasi PIC]` |
| `pcs` (Buah)              | `kg`                 | `10`                                  | `kg = pcs / 10`           | Buah Pisang/Jeruk (`ing_009`)                                                                  | `[Menunggu Konfirmasi PIC]` |
| `pcs` (Kemasan)           | `pack`               | `50`                                  | `pack = pcs / 50`         | Kotak Nasi Boks + Sendok (`ing_018`)                                                           | `[Menunggu Konfirmasi PIC]` |
| `ikat` _(standar ext.)_   | `ikat` (`gram` ref.) | `1` (ref. `~200 gram`)                | Tetap `ikat`              | Sayuran ikatan segar (bila ditambah pada katalog resep PIC)                                    | `[Menunggu Konfirmasi PIC]` |
| `siung` _(standar ext.)_  | `gram` / `kg`        | `~5 gram/siung`                       | `gram ≈ siung × 5`        | Bawang putih/merah (disarankan tetap disimpan dalam `gram` di `FS-04`)                         | `[Menunggu Konfirmasi PIC]` |
| `lembar` / `batang`       | `pack` / `ikat`      | `50` (`lembar`), `10` (`batang`)      | `display = base / factor` | Daun salam/jeruk, serai (selaras seed `FS-02`)                                                 | `[Menunggu Konfirmasi PIC]` |

### Aturan Agregasi & Presisi Kalkulator Bahan (`FS-04`)

1. Hitung total kebutuhan per bahan pada `base_unit` terlebih dahulu (`baseAmount = SUM(portion × quantityPerPortion)`) sebelum dibagi `conversion_factor`, agar perhitungan 10, 50, dan 100 porsi identik 100% dengan hitungan manual.
2. Pada analitik/visualisasi (`DS-02`), perbandingan antar-bahan **wajib memisahkan dimensi satuan** (`gram → kg` setara vs `ml → liter` vs `pcs → pack/kg`) agar bahan bersatuan kemasan kecil (mis. `papan`) tidak tampak lebih besar daripada bahan bersatuan `kg`.

---

## 4. Aturan Guardrail `is_synthetic` & Pembatasan Klaim Simulasi

Sesuai **Project Plan A26-CS105** dan **`PRD §5.2`**:

1. **Pewarisan Penanda Jujur:** Pipeline `DS-01` mewarisi nilai `isSynthetic` langsung dari sumber (tidak pernah memaksa `is_synthetic = False` pada data uji/simulasi). Pada ekspor saat ini, **100% baris `data/processed/*` bertanda `is_synthetic = True`** dan **100% baris `data/synthetic/*` bertanda `is_synthetic = True`**.
2. **Pemisahan Tegas di UI & API (`FS-08` / `AI-06`):** Filter default produksi adalah `is_synthetic = false`. Apabila dasbor atau laporan menampilkan data simulasi (`is_synthetic = true`), sistem wajib menampilkan badge/banner **"Data Simulasi"** dan melarang klaim bahwa angka tersebut adalah transaksi/ulasan nyata pelanggan Catering Si Kembar.
3. **Anti-Kebocoran Data (_Zero Data Leakage_):** Split `train`/`test` pada `relevance_dataset.csv` dan `sentiment_dataset.csv` terstratifikasi 80:20 dengan `0` overlap; split forecasting (`DS-04`) wajib kronologis tanpa _random shuffle_.
4. **Pembatasan Klaim Operasional (Siap untuk `README.md`):** Seluruh hasil EDA (`n = 20` pesanan simulasi), estimasi kebutuhan bahan baku berbasis resep simulasi, dan prediksi forecasting berfungsi sebagai **alat bantu kuantitatif pendukung perencanaan dan demonstrasi sistem**, bukan jaminan akurasi operasional penuh dan bukan klaim dampak bisnis komersial nyata.
