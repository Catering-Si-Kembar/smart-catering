# Kamus Data Resmi (Data Dictionary) — Smart Catering / Catering Si Kembar (A26-CS105)

**Issue Referensi:** `DS-03` (Kamus Data & Penyelarasan Skema)  
**Target Konsumen:** Data Science (`DS-01`–`DS-06`), Full-Stack (`FS-02`, `FS-04`, `FS-05`, `FS-06`, `FS-08`), AI Engineering (`AI-02`, `AI-03`, `AI-05`, `AI-06`)  
**Acuan Skema:** `packages/db/prisma/schema.prisma` (PostgreSQL 17 + Prisma 7: 13 Tabel, 7 Enum), dataset bersih `DS-01` (`data/processed/*`), kontrak `PRD §4.3`, dan kalkulator bahan `FS-04`  
**Terakhir Diperbarui:** Desember 2026

Dokumen ini adalah **referensi tunggal (_single source of truth_)** untuk struktur tabel, penamaan kolom, tipe data, rentang nilai valid, enum resmi, standar satuan bahan pangan, faktor konversi, serta aturan guardrail `is_synthetic` pada proyek Smart Catering.

> **Status Data `DS-01` Saat Ini:** Seluruh 8 tabel bersih pada `data/processed/` berasal dari 9 tabel relasional `data/raw/` (diabaikan Git) yang dibangkitkan sesuai 100% kontrak `schema.prisma` oleh `data/synthetic/generate_synthetic_orders.py` (`RANDOM_SEED = 42`, **125 pesanan simulasi Jan–Nov 2026 dengan puncak Syawal 1447 H**) dan bertanda **`is_synthetic = True` pada 100% baris**. Data ini merupakan **data simulasi**, bukan transaksi operasional riil Catering Si Kembar (ekspor data primer riil tetap `[Menunggu Konfirmasi PIC]`).

---

## 1. Konvensi Umum Prisma 7 & Enum Resmi (`PRD §4.3` & `FS-02`)

### 1.1 Konvensi Global Database (`packages/db/prisma/schema.prisma`) & Analitik (`DS-01`)

- **Primary Key (`id`):** `String @id @default(cuid())` — 25 karakter alfanumerik huruf kecil (`^[a-z0-9]{25}$`, contoh: `cm4a1ord...`) pada seluruh 13 tabel Prisma.
- **Timestamp:** `DateTime` ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`). Seluruh tabel memiliki `createdAt` & `updatedAt`, **kecuali** `chat_logs` dan `feedbacks` (`createdAt` saja). Pada berkas analitik `data/processed/`, disediakan juga kolom tanggal ringkas ISO `YYYY-MM-DD` (`order_date`, `event_date`, `due_date`, `paid_date`).
- **Mata Uang (`price`, `unitPrice`, `subtotal`, `totalAmount`, `minDpAmount`, `paidAmount`, `amount`):** Rupiah bilangan bulat (`Int` / `int64`, tanpa `"Rp"`, titik, atau desimal _floating-point_).
- **Nomor Telepon (`phone`, `customerPhone`, `whatsappNumber`):** Pola `^\+?[0-9]{8,20}$` (contoh: `+6281200010001`). Dihapus sepenuhnya saat anonimisasi ke `data/processed/`.
- **Jam Acara (`eventTime`):** String format 24 jam `"HH:mm"` (contoh: `"11:30"`).
- **Penomoran Dokumen:**
  - `orderNumber`: `ORD-YYYYMM-<4-HEX>` (API live) | `ORD-YYYYMMDD-NNN` (`seed.ts` & `DS-01`).
  - `invoiceNumber`: `INV-YYYYMM-<4-HEX>` (API live) | `INV-YYYYMMDD-NNN` (`seed.ts` & `DS-01`).
- **Konvensi Penamaan Kolom:** `snake_case` pada berkas analitik CSV/Parquet (`data/processed/`, `data/synthetic/`); `camelCase` pada model Prisma/JSON API (`FS-02`–`FS-08`).
- **Zero-PII & Zero-Gaji:** `customers.id` disamarkan ke `CUST_001`..`CUST_025`; kolom `name`, `phone`, `address`, `customerName`, `customerPhone`, serta alamat jalan pada `deliveryAddress` dihapus; lokasi dibatasi pada tingkat kota/kabupaten (`city` / `delivery_city`); `0` data gaji/rekening; `data/raw/*` tidak pernah di-commit.

### 1.2 Daftar 7 Enum Resmi Prisma (`schema.prisma`) & Enum Analitik

| Enum                      | Nilai Valid Resmi                                                                | Berlaku Pada                                                  | Catatan Penyelarasan                                                                       |
| :------------------------ | :------------------------------------------------------------------------------- | :------------------------------------------------------------ | :----------------------------------------------------------------------------------------- |
| **`Role`**                | `ADMIN`, `STAFF`                                                                 | `User.role` (`FS-02`, `FS-03`)                                | Kontrol akses RBAC (default `STAFF`)                                                       |
| **`OrderStatus`**         | `DRAFT`, `CONFIRMED`, `IN_PREPARATION`, `READY`, `DELIVERED`, `CANCELLED`        | `Order.status`, `orders_clean.order_status`                   | Valid KPI: `CONFIRMED`, `IN_PREPARATION`, `READY`, `DELIVERED` (`DS-01` memuat 113/3/9)    |
| **`PaymentStatus`**       | `UNPAID`, `PARTIALLY_PAID`, `PAID`                                               | `Invoice.paymentStatus`, `orders_clean.payment_status`        | Ketat 3 nilai (`0` status tidak dikenal)                                                   |
| **`PaymentType`**         | `DOWN_PAYMENT`, `FINAL_PAYMENT`                                                  | `Payment.paymentType`, `payments_clean.payment_type`          | Digunakan langsung di raw & processed (`110` DP, `112` pelunasan)                          |
| **`NotificationType`**    | `H_MINUS_1`, `DP_REMINDER`, `SHOPPING_LIST`, `WEEKLY_FINANCE_SUMMARY`, `GENERAL` | `NotificationLog.type` (`FS-02`, `FS-09`)                     | Enum pengingat otomatis sistem                                                             |
| **`NotificationChannel`** | `WHATSAPP`, `IN_APP`, `EMAIL`                                                    | `NotificationLog.channel` (`FS-02`, `FS-09`)                  | Kanal pengiriman notifikasi                                                                |
| **`NotificationStatus`**  | `PENDING`, `SENT`, `FAILED`                                                      | `NotificationLog.status` (`FS-02`, `FS-09`)                   | Status eksekusi pengiriman                                                                 |
| **`Menu.category`**       | `Nasi Box`, `Prasmanan`, `Snack Box`                                             | `Menu.category`, `menus_clean.menu_category`                  | Katalog `DS-01` saat ini 14 menu `Nasi Box` (tier `Paket 10K`/`13K`/`16K` di `price_tier`) |
| **`Ingredient.baseUnit`** | `gram`, `ml`, `butir`, `lembar`                                                  | `Ingredient.baseUnit`, `ingredients_clean.base_unit`          | Satuan dasar takaran resep `schema.prisma`                                                 |
| **`ShoppingUnit`**        | `kg`, `liter`, `pack`                                                            | `Ingredient.shoppingUnit`, `ingredients_clean.shopping_unit`  | Satuan belanja pasar `schema.prisma`                                                       |
| **`Payment.method`**      | `TRANSFER_BCA`, `TRANSFER_BRI`, `TRANSFER_MANDIRI`, `QRIS`, `CASH`               | `Payment.method`, `payments_clean.method`                     | Kanal metode pembayaran                                                                    |
| **`RelevanceLabel`**      | `relevant`, `out_of_domain`                                                      | `relevance_dataset.label` (`AI-02`), `ChatLog.isRelevant`     | Klasifikasi biner 2 kelas                                                                  |
| **`SentimentLabel`**      | `positive`, `negative`                                                           | `Feedback.sentiment`, `sentiment_dataset.sentiment` (`AI-03`) | Klasifikasi sentimen 2 kelas                                                               |
| **`DatasetSplit`**        | `train`, `test`                                                                  | `relevance_dataset.split`, `sentiment_dataset.split`          | Pemisahan ketat 80:20 anti-_data leakage_ (0 overlap teks/ID)                              |

---

## 2. Definisi Lengkap Tabel & Kolom (`data/processed/` & `data/synthetic/`)

> **Cakupan 13 Tabel Prisma (`schema.prisma`):** 9 tabel transaksional & master (`customers`, `menus`, `ingredients`, `recipe_items`, `orders`, `order_items`, `invoices`, `payments`, `feedbacks`) diproses oleh `DS-01` menjadi 8 tabel bersih di `data/processed/` (`orders` dan `invoices` digabung 1:1 pada `orders_clean`), sementara 4 tabel sistem/aplikasi (`users`, `chat_sessions`, `chat_logs`, `notification_logs`) dikelola langsung oleh layanan operasional (`FS-02`/`FS-03`/`FS-07`/`FS-09`) dan tidak disimpan di `data/processed/`.

### 2.1 Tabel `customers` (Pelanggan Teranonimisasi)

- **Berkas `DS-01`:** `data/processed/customers_clean.csv` (`25` baris, `6` kolom, `is_synthetic = True`)
- **Padanan DB `FS-02`:** Model `Customer` (`customers`) — kolom PII (`name`, `phone`, `address`) dihapus dari ekspor bersih.

| Kolom (`DS-01`) | Padanan `FS-02`        | Tipe Data | Nullable | Rentang Nilai Valid / Format                                                                 | Deskripsi                                                            |
| :-------------- | :--------------------- | :-------- | :------- | :------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- |
| `customer_id`   | `Customer.id` (mapped) | `string`  | Tidak    | Pola `^CUST_\d{3}$` (`CUST_001`..`CUST_025`), unik                                           | Primary key pelanggan teranonimisasi (deterministik dari CUID)       |
| `city`          | `Customer.address`     | `string`  | Tidak    | `Yogyakarta`, `Sleman`, `Bantul`, `Kulon Progo`, `Gunungkidul`, `Klaten`, `Magelang`, `Solo` | Wilayah tingkat kota/kabupaten (segmen terakhir alamat; tanpa jalan) |
| `notes`         | `Customer.notes`       | `string`  | Ya       | Teks catatan segmen pelanggan, 0 PII                                                         | Catatan konteks pelanggan                                            |
| `is_synthetic`  | `Customer.isSynthetic` | `boolean` | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)                                           | Penanda data simulasi vs data riil                                   |
| `created_at`    | `Customer.createdAt`   | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                                                    | Waktu pembuatan rekaman pelanggan                                    |
| `updated_at`    | `Customer.updatedAt`   | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                                                    | Waktu pembaruan terakhir                                             |

---

### 2.2 Tabel `orders` (Pesanan — Header Transaksi + Ringkasan 1:1 `Invoice`)

- **Berkas `DS-01`:** `data/processed/orders_clean.csv` & `orders_clean.parquet` (`125` baris, `29` kolom, `is_synthetic = True`)
- **Padanan DB `FS-02`:** Model `Order` (`orders`) bergabung 1:1 dengan `Invoice` (`invoices`, `invoices.orderId -> orders.id`)
- **Primary Key Analitik:** `order_ref_id` (`ORD-YYYYMMDD-NNN`); CUID asli dipertahankan pada `order_cuid` & `invoice_cuid`.

| Kolom (`DS-01`)         | Padanan `FS-02`            | Tipe Data | Nullable | Rentang Nilai Valid / Format                                                  | Deskripsi                                                                   |
| :---------------------- | :------------------------- | :-------- | :------- | :---------------------------------------------------------------------------- | :-------------------------------------------------------------------------- |
| `order_ref_id`          | `Order.orderNumber`        | `string`  | Tidak    | Pola `^ORD-\d{8}-\d{3}$`, unik (`125` nilai)                                  | Kunci referensi utama lintas tabel (`order_items`, `payments`, `feedbacks`) |
| `order_cuid`            | `Order.id`                 | `string`  | Tidak    | CUID 25 karakter (`^[a-z0-9]{25}$`), unik                                     | Primary key Prisma model `Order`                                            |
| `invoice_cuid`          | `Invoice.id`               | `string`  | Tidak    | CUID 25 karakter (`^[a-z0-9]{25}$`), unik                                     | Primary key Prisma model `Invoice` (target FK `payments_clean.invoice_id`)  |
| `invoice_number`        | `Invoice.invoiceNumber`    | `string`  | Tidak    | Pola `^INV-\d{8}-\d{3}$`, unik (`125` nilai)                                  | Nomor tagihan 1:1 dengan pesanan                                            |
| `order_date`            | `Order.createdAt` (date)   | `string`  | Tidak    | ISO `YYYY-MM-DD` (aktual: `2026-01-02` s.d. `2026-11-19`)                     | Tanggal pencatatan pesanan                                                  |
| `event_date`            | `Order.eventDate` (date)   | `string`  | Tidak    | ISO `YYYY-MM-DD` (aktual: `2026-01-11` s.d. `2026-11-26`)                     | Tanggal pelaksanaan acara; acuan filter default dasbor (`DS-02`/`FS-08`)    |
| `event_time`            | `Order.eventTime`          | `string`  | Tidak    | Format 24 jam `"HH:mm"` (aktual: `08:00` s.d. `18:30`)                        | Jam pengantaran/acara                                                       |
| `due_date`              | `Invoice.dueDate` (date)   | `string`  | Ya       | ISO `YYYY-MM-DD` (H-1 sebelum `event_date`)                                   | Batas jatuh tempo pelunasan resmi (`FS-06`/`FS-08`, KPI #6c)                |
| `delivery_city`         | `Order.deliveryAddress`    | `string`  | Tidak    | 8 kota/kabupaten wilayah DIY & sekitar                                        | Lokasi pengantaran tingkat kota/kabupaten (alamat jalan dihapus)            |
| `customer_id`           | `Order.customerId`         | `string`  | Ya       | Foreign key ∈ `customers_clean.customer_id` (`CUST_001`..`CUST_025`)          | ID pelanggan teranonimisasi (`customerName`/`customerPhone` dihapus)        |
| `item_count`            | `COUNT(OrderItem)`         | `int64`   | Tidak    | Integer `>= 1` (aktual: `1` s.d. `2`)                                         | Jumlah jenis menu berbeda dalam satu pesanan                                |
| `portions`              | `SUM(OrderItem.portion)`   | `int64`   | Tidak    | Integer `> 0` (aktual: `55` s.d. `400` box)                                   | Total akumulasi porsi seluruh item dalam pesanan                            |
| `total_price`           | `Order.totalAmount`        | `int64`   | Tidak    | Rupiah integer `> 0` (aktual: `550.000` s.d. `6.400.000`)                     | Total tagihan pesanan (`= SUM(order_items.subtotal)`)                       |
| `addons_total`          | _(kompatibilitas DS-02)_   | `int64`   | Tidak    | Rupiah integer `>= 0` (`0` pada skema Prisma saat ini)                        | Subtotal add-on (dipertahankan demi kompatibilitas kontrak `DS-02`)         |
| `gross_total_price`     | `Invoice.totalAmount`      | `int64`   | Tidak    | Rupiah integer `> 0` (`= total_price + addons_total`)                         | Total tagihan bruto invoice                                                 |
| `min_dp_percentage`     | `Invoice.minDpPercentage`  | `float64` | Tidak    | `Decimal(5,2)` default `0.60` (`60%`)                                         | Persentase DP minimal sesuai `schema.prisma` & `payment_policy.md`          |
| `min_dp_amount`         | `Invoice.minDpAmount`      | `int64`   | Tidak    | Rupiah integer `ceil(total_price * min_dp_percentage)`                        | Nominal DP minimal yang wajib dibayar                                       |
| `paid_amount`           | `Invoice.paidAmount`       | `int64`   | Tidak    | Rupiah integer `>= 0` (`= SUM(payments.amount)`)                              | Total pembayaran aktual yang sudah masuk untuk pesanan ini                  |
| `outstanding_amount`    | `totalAmount - paidAmount` | `int64`   | Tidak    | Rupiah integer `>= 0` (`0` pada pesanan `PAID`)                               | Sisa tagihan belum terbayar                                                 |
| `order_status`          | `Order.status`             | `string`  | Tidak    | Enum `OrderStatus`: `DELIVERED` (`113`), `CONFIRMED` (`3`), `CANCELLED` (`9`) | Status operasional pesanan                                                  |
| `payment_status`        | `Invoice.paymentStatus`    | `string`  | Tidak    | Enum `PaymentStatus`: `PAID` (`112`), `PARTIALLY_PAID` (`10`), `UNPAID` (`3`) | Status pembayaran invoice                                                   |
| `is_outlier_portions`   | _(flag audit DS)_          | `boolean` | Tidak    | `true` jika `portions >= 500` (`0` baris pada dataset saat ini)               | Penanda pesanan skala ekstra besar tanpa penghapusan                        |
| `is_missing_event_date` | _(flag audit DS)_          | `boolean` | Tidak    | `true`, `false` (`false` pada 100% ekspor saat ini)                           | Penanda jika `event_date` kosong pada sumber                                |
| `is_unscheduled`        | _(flag audit DS)_          | `boolean` | Tidak    | `true`, `false` (`false` pada 100% ekspor saat ini)                           | Penanda pesanan belum terjadwal                                             |
| `is_ambiguous_date`     | _(flag audit DS)_          | `boolean` | Tidak    | `true`, `false` (`false` pada 100% ekspor saat ini)                           | Penanda format tanggal ambigu pada sumber                                   |
| `is_synthetic`          | `Order.isSynthetic`        | `boolean` | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)                            | Flag wajib pemisah data simulasi vs data riil                               |
| `order_notes`           | `Order.notes`              | `string`  | Ya       | Teks catatan acara (contoh: `Halal bihalal Syawal`), 0 PII                    | Catatan pesanan                                                             |
| `created_at`            | `Order.createdAt`          | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                                     | Waktu pesanan dibuat                                                        |
| `updated_at`            | `Order.updatedAt`          | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                                     | Waktu pembaruan terakhir pesanan                                            |

---

### 2.3 Tabel `order_items` (Rincian Item Menu per Pesanan)

- **Berkas `DS-01`:** `data/processed/order_items_clean.csv` & `order_items_clean.parquet` (`180` baris, `18` kolom, `is_synthetic = True`)
- **Padanan DB `FS-02`:** Model `OrderItem` (`order_items`)

| Kolom (`DS-01`)  | Padanan `FS-02`          | Tipe Data | Nullable | Rentang Nilai Valid / Format                                 | Deskripsi                                      |
| :--------------- | :----------------------- | :-------- | :------- | :----------------------------------------------------------- | :--------------------------------------------- |
| `order_item_id`  | `OrderItem.id`           | `string`  | Tidak    | CUID 25 karakter (`^[a-z0-9]{25}$`), unik                    | Primary key baris item pesanan                 |
| `order_ref_id`   | `Order.orderNumber` (FK) | `string`  | Tidak    | Foreign key ∈ `orders_clean.order_ref_id` (`125` nilai unik) | Kunci relasi ke pesanan induk                  |
| `order_date`     | `Order.createdAt` (date) | `string`  | Tidak    | ISO `YYYY-MM-DD`                                             | Tanggal pesanan                                |
| `event_date`     | `Order.eventDate` (date) | `string`  | Tidak    | ISO `YYYY-MM-DD`                                             | Tanggal acara                                  |
| `customer_id`    | `Order.customerId`       | `string`  | Ya       | `CUST_001`..`CUST_025`                                       | ID pelanggan teranonimisasi                    |
| `menu_id`        | `OrderItem.menuId`       | `string`  | Tidak    | CUID 25 karakter ∈ `menus_clean.menu_id` (`14` nilai unik)   | Foreign key ke katalog menu                    |
| `menu_name`      | `OrderItem.menuName`     | `string`  | Tidak    | Snapshot 14 nama menu baku (cocok 100% dengan `menus.name`)  | Snapshot nama menu saat transaksi              |
| `menu_category`  | `Menu.category`          | `string`  | Tidak    | `Nasi Box` (enum: `Nasi Box` \| `Prasmanan` \| `Snack Box`)  | Kategori resmi menu pada `schema.prisma`       |
| `price_tier`     | _(turunan `unit_price`)_ | `string`  | Tidak    | `Paket 10K`, `Paket 13K`, `Paket 16K`                        | Klasifikasi tingkat harga paket nasi box       |
| `portions`       | `OrderItem.portion`      | `int64`   | Tidak    | Integer `> 0`                                                | Jumlah porsi (box) item menu terkait           |
| `unit_price`     | `OrderItem.unitPrice`    | `int64`   | Tidak    | Rupiah integer `> 0` (`10.000`, `13.000`, `16.000`)          | Snapshot harga satuan resmi dari `menus.price` |
| `total_price`    | `OrderItem.subtotal`     | `int64`   | Tidak    | Rupiah integer `> 0` (`= portions × unit_price`)             | Subtotal harga item menu                       |
| `order_status`   | `Order.status`           | `string`  | Tidak    | Enum `OrderStatus`                                           | Status operasional pesanan induk               |
| `payment_status` | `Invoice.paymentStatus`  | `string`  | Tidak    | Enum `PaymentStatus`                                         | Status pembayaran pesanan induk                |
| `is_synthetic`   | `Order.isSynthetic`      | `boolean` | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)           | Penanda data simulasi vs data riil             |
| `notes`          | `OrderItem.notes`        | `string`  | Ya       | Teks catatan item opsional                                   | Catatan khusus item menu                       |
| `created_at`     | `OrderItem.createdAt`    | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                    | Waktu pembuatan baris item                     |
| `updated_at`     | `OrderItem.updatedAt`    | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                    | Waktu pembaruan terakhir                       |

---

### 2.4 Tabel `menus` (Katalog Menu Baku)

- **Berkas `DS-01`:** `data/processed/menus_clean.csv` (`14` baris, `10` kolom, `is_synthetic = True`)
- **Padanan DB `FS-02`:** Model `Menu` (`menus`)

| Kolom (`DS-01`) | Padanan `FS-02`     | Tipe Data | Nullable | Rentang Nilai Valid / Format                                            | Deskripsi                                                      |
| :-------------- | :------------------ | :-------- | :------- | :---------------------------------------------------------------------- | :------------------------------------------------------------- |
| `menu_id`       | `Menu.id`           | `string`  | Tidak    | CUID 25 karakter (`^[a-z0-9]{25}$`), `14` nilai unik                    | Primary key katalog menu baku                                  |
| `menu_name`     | `Menu.name`         | `string`  | Tidak    | String unik non-kosong                                                  | Nama menu baku                                                 |
| `menu_category` | `Menu.category`     | `string`  | Tidak    | `Nasi Box` (resmi: `'Nasi Box' \| 'Prasmanan' \| 'Snack Box'`)          | Kategori menu sesuai `schema.prisma`                           |
| `price_tier`    | _(turunan `price`)_ | `string`  | Tidak    | `Paket 10K`, `Paket 13K`, `Paket 16K`                                   | Segmen harga paket untuk analisis `DS-02`                      |
| `unit_price`    | `Menu.price`        | `int64`   | Tidak    | Rupiah integer `> 0` (`10.000`, `13.000`, `16.000`)                     | Harga resmi per 1 porsi (sumber harga tunggal backend `FS-05`) |
| `description`   | `Menu.description`  | `string`  | Ya       | Deskripsi komposisi lauk paket                                          | Rincian komponen paket menu                                    |
| `is_active`     | `Menu.isActive`     | `boolean` | Tidak    | `true`, `false` (`true` pada 14 menu aktif; hanya `true` dapat dipesan) | Status ketersediaan menu                                       |
| `is_synthetic`  | _(diwariskan DS)_   | `boolean` | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)                      | Penanda data simulasi vs katalog resmi terkonfirmasi PIC       |
| `created_at`    | `Menu.createdAt`    | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                               | Waktu pembuatan entri menu                                     |
| `updated_at`    | `Menu.updatedAt`    | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                               | Waktu pembaruan terakhir                                       |

---

### 2.5 Tabel `payments` (Catatan Transaksi Pembayaran)

- **Berkas `DS-01`:** `data/processed/payments_clean.csv` & `payments_clean.parquet` (`222` baris, `16` kolom, `is_synthetic = True`)
- **Padanan DB `FS-02`:** Model `Payment` (`payments`)
- **Aturan Integritas Referensial:** `payments_clean.invoice_id ⊆ orders_clean.invoice_cuid` (`Payment.invoiceId -> Invoice.id`, `0` _orphan payments_), `0` `paidAt < orders.createdAt`, `SUM(amount) == orders_clean.paid_amount` untuk 100% pesanan, `0` _overpaid_.

| Kolom (`DS-01`)  | Padanan `FS-02`         | Tipe Data | Nullable | Rentang Nilai Valid / Format                                        | Deskripsi                                      |
| :--------------- | :---------------------- | :-------- | :------- | :------------------------------------------------------------------ | :--------------------------------------------- |
| `payment_id`     | `Payment.id`            | `string`  | Tidak    | CUID 25 karakter (`^[a-z0-9]{25}$`), unik                           | Primary key transaksi pembayaran               |
| `invoice_id`     | `Payment.invoiceId`     | `string`  | Tidak    | CUID 25 karakter ∈ `orders_clean.invoice_cuid`                      | Foreign key ke `invoices.id`                   |
| `invoice_number` | `Invoice.invoiceNumber` | `string`  | Tidak    | Pola `^INV-\d{8}-\d{3}$`                                            | Nomor tagihan terkait                          |
| `order_ref_id`   | `Order.orderNumber`     | `string`  | Tidak    | Foreign key ∈ `orders_clean.order_ref_id`                           | Relasi ke nomor pesanan terkait                |
| `customer_id`    | `Order.customerId`      | `string`  | Ya       | `CUST_001`..`CUST_025`                                              | ID pelanggan teranonimisasi                    |
| `paid_date`      | `Payment.paidAt` (date) | `string`  | Tidak    | ISO `YYYY-MM-DD`                                                    | Tanggal pembayaran (`paid_date >= order_date`) |
| `paid_at`        | `Payment.paidAt`        | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                           | Timestamp pembayaran dicatat                   |
| `payment_type`   | `Payment.paymentType`   | `string`  | Tidak    | Enum `PaymentType`: `DOWN_PAYMENT` (`110`), `FINAL_PAYMENT` (`112`) | Tahap pembayaran resmi `FS-02`                 |
| `amount`         | `Payment.amount`        | `int64`   | Tidak    | Rupiah integer `> 0`                                                | Nominal uang diterima pada transaksi tersebut  |
| `method`         | `Payment.method`        | `string`  | Tidak    | `TRANSFER_BCA`, `TRANSFER_BRI`, `TRANSFER_MANDIRI`, `QRIS`, `CASH`  | Kanal metode pembayaran                        |
| `order_status`   | `Order.status`          | `string`  | Tidak    | Enum `OrderStatus`                                                  | Status operasional pesanan induk               |
| `payment_status` | `Invoice.paymentStatus` | `string`  | Tidak    | Enum `PaymentStatus`                                                | Status pembayaran invoice induk                |
| `is_synthetic`   | _(via `Order`)_         | `boolean` | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)                  | Penanda data simulasi vs data riil             |
| `notes`          | `Payment.notes`         | `string`  | Ya       | Teks catatan pembayaran                                             | Catatan transaksi pembayaran                   |
| `created_at`     | `Payment.createdAt`     | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                           | Waktu pencatatan transaksi                     |
| `updated_at`     | `Payment.updatedAt`     | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                           | Waktu pembaruan terakhir                       |

---

### 2.6 Tabel `ingredients` (Master Bahan Baku)

- **Berkas `DS-01`:** `data/processed/ingredients_clean.csv` (`18` baris, `9` kolom, `is_synthetic = True`)
- **Padanan DB `FS-02` & `FS-04`:** Model `Ingredient` (`ingredients`)

| Kolom (`DS-01`)     | Padanan `FS-02`               | Tipe Data | Nullable | Rentang Nilai Valid / Format                                   | Deskripsi                                                                     |
| :------------------ | :---------------------------- | :-------- | :------- | :------------------------------------------------------------- | :---------------------------------------------------------------------------- |
| `ingredient_id`     | `Ingredient.id`               | `string`  | Tidak    | CUID 25 karakter (`^[a-z0-9]{25}$`), `18` nilai unik           | Primary key master bahan baku                                                 |
| `ingredient_name`   | `Ingredient.name`             | `string`  | Tidak    | String `@unique` non-kosong (mis. `Beras Putih`)               | Nama baku bahan pangan                                                        |
| `base_unit`         | `Ingredient.baseUnit`         | `string`  | Tidak    | Ketat: `gram`, `ml`, `butir`, `lembar`                         | Satuan terkecil untuk takaran per 1 porsi sesuai `schema.prisma`              |
| `shopping_unit`     | `Ingredient.shoppingUnit`     | `string`  | Ya       | Ketat: `kg`, `liter`, `pack`                                   | Satuan belanja pasar untuk tampilan daftar belanja `FS-04`                    |
| `conversion_factor` | `Ingredient.conversionFactor` | `int64`   | Ya       | Integer `> 0` (aktual: `10`, `16`, `50`, `200`, `250`, `1000`) | Pembagi dari `base_unit` ke `shopping_unit` (`display = total_base / factor`) |
| `notes`             | `Ingredient.notes`            | `string`  | Ya       | Teks catatan spesifikasi bahan                                 | Keterangan tambahan bahan pangan                                              |
| `is_synthetic`      | _(diwariskan DS)_             | `boolean` | Tidak    | `true`, `false` (`true` hingga divalidasi penuh PIC)           | Penanda status simulasi vs parameter bahan terkonfirmasi PIC                  |
| `created_at`        | `Ingredient.createdAt`        | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                      | Waktu pembuatan entri bahan                                                   |
| `updated_at`        | `Ingredient.updatedAt`        | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                      | Waktu pembaruan terakhir                                                      |

---

### 2.7 Tabel `recipe_items` (Formula Resep Standar per 1 Porsi)

- **Berkas `DS-01`:** `data/processed/recipe_items_clean.csv` (`104` baris, `11` kolom, mencakup 100% dari `14` menu aktif, `is_synthetic = True`)
- **Padanan DB `FS-02` & `FS-04`:** Model `RecipeItem` (`recipe_items`)
- **Constraint Unik:** `@@unique([menuId, ingredientId])` terverifikasi (`0` duplikat). Jika di DB ada menu aktif tanpa baris di `recipe_items`, kalkulator `FS-04` wajib mengembalikan `warnings` eksplisit menyebut nama menu bermasalah.

| Kolom (`DS-01`)        | Padanan `FS-02`                 | Tipe Data       | Nullable | Rentang Nilai Valid / Format                               | Deskripsi                                             |
| :--------------------- | :------------------------------ | :-------------- | :------- | :--------------------------------------------------------- | :---------------------------------------------------- |
| `recipe_item_id`       | `RecipeItem.id`                 | `string`        | Tidak    | CUID 25 karakter (`^[a-z0-9]{25}$`), unik (`104` baris)    | Primary key baris resep                               |
| `menu_id`              | `RecipeItem.menuId`             | `string`        | Tidak    | CUID ∈ `menus_clean.menu_id` (`14` menu tercakup)          | Kode menu yang diracik                                |
| `menu_name`            | _(join `Menu`)_                 | `string`        | Tidak    | Sama dengan `menus_clean.menu_name`                        | Nama menu (denormalisasi analitik)                    |
| `ingredient_id`        | `RecipeItem.ingredientId`       | `string`        | Tidak    | CUID ∈ `ingredients_clean.ingredient_id` (`18` bahan)      | Kode bahan penyusun                                   |
| `ingredient_name`      | _(join `Ingredient`)_           | `string`        | Tidak    | Sama dengan `ingredients_clean.ingredient_name`            | Nama bahan baku (denormalisasi analitik)              |
| `quantity_per_portion` | `RecipeItem.quantityPerPortion` | `decimal(10,2)` | Tidak    | Numerik `> 0`                                              | Takaran baku bahan untuk **1 porsi** menu             |
| `base_unit`            | `Ingredient.baseUnit`           | `string`        | Tidak    | `gram`, `ml`, `butir`, `lembar` (cocok 100% dengan master) | Satuan dasar takaran per porsi                        |
| `notes`                | `RecipeItem.notes`              | `string`        | Ya       | Teks catatan takaran opsional                              | Catatan tambahan resep                                |
| `is_synthetic`         | _(diwariskan DS)_               | `boolean`       | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)         | Penanda resep simulasi vs resep sah terkonfirmasi PIC |
| `created_at`           | `RecipeItem.createdAt`          | `string`        | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                  | Waktu pembuatan baris resep                           |
| `updated_at`           | `RecipeItem.updatedAt`          | `string`        | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`)                  | Waktu pembaruan terakhir                              |

---

### 2.8 Tabel `feedbacks` & Paket Dataset AI (`relevance_dataset`, `sentiment_dataset`)

#### 2.8.1 Tabel `feedbacks` (Ulasan Pesanan Teranonimisasi — `DS-01` / `FS-02`)

- **Berkas `DS-01`:** `data/processed/feedbacks_clean.csv` (`101` baris, `8` kolom, `is_synthetic = True`; kolom `customerName` telah dihapus; **tanpa `updatedAt`** sesuai `schema.prisma`)
- **Padanan DB `FS-02`:** Model `Feedback` (`feedbacks`)

| Kolom (`DS-01`) | Padanan `FS-02`        | Tipe Data | Nullable | Rentang Nilai Valid / Format                                 | Deskripsi                                    |
| :-------------- | :--------------------- | :-------- | :------- | :----------------------------------------------------------- | :------------------------------------------- |
| `feedback_id`   | `Feedback.id`          | `string`  | Tidak    | CUID 25 karakter (`^[a-z0-9]{25}$`), unik (`101` baris)      | Primary key ulasan                           |
| `order_ref_id`  | `Feedback.orderId`     | `string`  | Ya       | Foreign key ∈ `orders_clean.order_ref_id`                    | Pesanan terkait                              |
| `customer_id`   | _(anonimisasi)_        | `string`  | Ya       | Foreign key ∈ `customers_clean.customer_id`                  | Pelanggan pengulas teranonimisasi            |
| `rating`        | `Feedback.rating`      | `int64`   | Ya       | Integer `1` s.d. `5` (aktual: rata-rata `4,37`)              | Skor bintang ulasan                          |
| `sentiment`     | `Feedback.sentiment`   | `string`  | Ya       | Enum `SentimentLabel`: `positive` (`89`), `negative` (`12`)  | Label sentimen 2 kelas (`AI-03`)             |
| `comment`       | `Feedback.comment`     | `string`  | Tidak    | Teks bahasa Indonesia non-kosong, 0 PII                      | Komentar ulasan pelanggan                    |
| `is_synthetic`  | `Feedback.isSynthetic` | `boolean` | Tidak    | `true`, `false` (`true` pada 100% ekspor saat ini)           | Penanda data ulasan simulasi vs ulasan nyata |
| `created_at`    | `Feedback.createdAt`   | `string`  | Tidak    | ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.000Z`, tanpa `updatedAt`) | Waktu ulasan masuk                           |

#### 2.8.2 Paket Dataset Klasifikasi Teks AI (`data/synthetic/` — `AI-02` & `AI-03`)

- **`data/synthetic/relevance_dataset.csv`** (`481` baris, `6` kolom: `id`, `text`, `label` ∈ `{relevant, out_of_domain}`, `category` [17 topik], `is_synthetic = true`, `split` ∈ `{train: 384, test: 97}`, rasio 80:20, 0 overlap) — input model `AI-02` (`notebooks/04_relevance_classification.ipynb` & `apps/ai-service/tests/test_relevance_ml_pipeline.py`).
- **`data/synthetic/sentiment_dataset.csv`** (`420` baris, `6` kolom: `id`, `text`, `sentiment` ∈ `{positive, negative}`, `category` [6 skenario termasuk `mixed_positive`/`mixed_negative`], `is_synthetic = true`, `split` ∈ `{train: 336, test: 84}`, rasio 80:20, 0 overlap) — input model `AI-03` (`notebooks/05_sentiment_analysis.ipynb` & `apps/ai-service/tests/test_sentiment_ml_pipeline.py`).

### 2.9 Tabel Audit `DS-01`

- **`data/processed/wrangling_cleaning_log.csv` (`9` baris):** `step`, `table`, `rows_in`, `rows_out`, `note`.
- **`data/processed/wrangling_invalid_records.csv` (`6` baris berflag `cancelled_with_payment`):** `table`, `record_id`, `flag_type`, `action`, `detail` (baris dipertahankan dan ditandai untuk transparansi audit keuangan `DS-02`/`FS-08`).

---

## 3. Standar Satuan Baku Bahan Pangan & Tabel Faktor Konversi (`FS-02` & `FS-04`)

Seluruh perhitungan kebutuhan bahan baku pada kalkulator resep (`FS-04`), pesanan (`FS-05`), daftar belanja (`FS-09`), dan estimasi bahan forecasting (`DS-05` + `FS-08`) mengikuti standar satuan `schema.prisma` (`baseUnit ∈ {gram, ml, butir, lembar}`, `shoppingUnit ∈ {kg, liter, pack}`) dan tabel konversi berikut:

| Dari (`base_unit`)         | Ke (`shopping_unit`) | Faktor Konversi (`conversion_factor`) | Formula Konversi     | Contoh Bahan di `ingredients_clean.csv` (`DS-01`)                                              | Status Validasi             |
| :------------------------- | :------------------- | :------------------------------------ | :------------------- | :--------------------------------------------------------------------------------------------- | :-------------------------- |
| `gram`                     | `kg`                 | `1000`                                | `kg = gram / 1000`   | Beras Putih, Daging Ayam Potong, Kerupuk Mentah, Sambal, Lalapan, Acar, Krecek, Kentang, Bumbu | **Baku Metrik (SI)**        |
| `ml`                       | `liter`              | `1000`                                | `liter = ml / 1000`  | Minyak Goreng, Santan & Bumbu Nasi Uduk/Kuning                                                 | **Baku Metrik (SI)**        |
| `gram` (Tempe)             | `pack`               | `250`                                 | `pack = gram / 250`  | Tempe (`1` pack/papan standar `250` gram)                                                      | `[Menunggu Konfirmasi PIC]` |
| `gram` (Mie Kuning/Bihun)  | `pack`               | `200`                                 | `pack = gram / 200`  | Mie Kuning Kering, Mie Bihun Kering                                                            | `[Menunggu Konfirmasi PIC]` |
| `gram` (Mie Soun)          | `pack`               | `250`                                 | `pack = gram / 250`  | Mie Soun Kering                                                                                | `[Menunggu Konfirmasi PIC]` |
| `butir` (Telur)            | `kg`                 | `16`                                  | `kg = butir / 16`    | Telur Ayam                                                                                     | `[Menunggu Konfirmasi PIC]` |
| `butir` (Buah)             | `kg`                 | `10`                                  | `kg = butir / 10`    | Buah (Pisang/Jeruk)                                                                            | `[Menunggu Konfirmasi PIC]` |
| `lembar` (Kemasan)         | `pack`               | `50`                                  | `pack = lembar / 50` | Kemasan Nasi Box (Dus & Kertas Alas)                                                           | `[Menunggu Konfirmasi PIC]` |
| `ikat` _(referensi ext.)_  | `gram` / `kg`        | `~200 gram/ikat`                      | `gram ≈ ikat × 200`  | Sayuran ikatan segar (disarankan distandardisasi ke `gram` pada DB `FS-02`)                    | `[Menunggu Konfirmasi PIC]` |
| `siung` _(referensi ext.)_ | `gram` / `kg`        | `~5 gram/siung`                       | `gram ≈ siung × 5`   | Bawang putih/merah (disarankan tetap disimpan dalam `gram` pada DB `FS-02`)                    | `[Menunggu Konfirmasi PIC]` |

### Aturan Agregasi & Presisi Kalkulator Bahan (`FS-04`)

1. Hitung total kebutuhan per bahan pada `base_unit` terlebih dahulu (`baseAmount = SUM(portion × quantityPerPortion)`) sebelum dibagi `conversion_factor`, agar perhitungan 10, 50, dan 100 porsi identik 100% dengan hitungan manual.
2. Pada analitik/visualisasi (`DS-02`), perbandingan antar-bahan **wajib memisahkan dimensi satuan** (`gram → kg` setara vs `ml → liter` vs `butir/lembar → kg/pack`) agar bahan bersatuan kemasan kecil tidak tampak lebih besar daripada bahan bersatuan `kg`.

---

## 4. Aturan Guardrail `is_synthetic` & Pembatasan Klaim Simulasi

Sesuai **Project Plan A26-CS105** dan **`PRD §5.2`**:

1. **Pewarisan Penanda Jujur:** Pipeline `DS-01` mewarisi nilai `isSynthetic` langsung dari sumber (`customers`, `orders`, `feedbacks`) ke seluruh 8 tabel bersih dan tidak pernah memaksa `is_synthetic = False` pada data simulasi. Pada dataset saat ini, **100% baris `data/processed/*` dan `data/synthetic/*` bertanda `is_synthetic = True`**.
2. **Pemisahan Tegas di UI & API (`FS-08` / `AI-06`):** Filter default produksi adalah `is_synthetic = false`. Apabila dasbor atau laporan menampilkan data simulasi (`is_synthetic = true`), sistem wajib menampilkan badge/banner **"Data Simulasi"** dan melarang klaim bahwa angka tersebut adalah transaksi/ulasan nyata pelanggan Catering Si Kembar.
3. **Anti-Kebocoran Data (_Zero Data Leakage_):** Split `train`/`test` pada `relevance_dataset.csv` dan `sentiment_dataset.csv` terstratifikasi 80:20 dengan `0` overlap; split forecasting (`DS-04`) wajib kronologis tanpa _random shuffle_.
4. **Pembatasan Klaim Operasional (Siap untuk `README.md`):** Seluruh hasil EDA (`n = 125` pesanan simulasi periode Jan–Nov 2026 dari `generate_synthetic_orders.py`), estimasi kebutuhan bahan baku berbasis resep simulasi, dan prediksi forecasting berfungsi sebagai **alat bantu kuantitatif pendukung perencanaan dan demonstrasi sistem**, bukan jaminan akurasi operasional penuh dan bukan klaim dampak bisnis komersial nyata.
