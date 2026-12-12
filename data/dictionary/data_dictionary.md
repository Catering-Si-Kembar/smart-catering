# Kamus Data (`data_dictionary.md`) — Catering Si Kembar

**Status:** `[DRAFT - MENUNGGU PERSETUJUAN TIM]`  
**Referensi:** `DS-01` (`data/processed/*`), `PRD §4.3`, `FS-02` (`packages/db/prisma/schema.prisma`)  
**Terakhir Diperbarui:** Desember 2026

Dokumen ini berisi definisi tabel, kolom, tipe data, dan jumlah baris aktual dari setiap tabel dalam dataset bersih `DS-01` setelah proses wrangling dan filtering.

---

## 1. Ringkasan Jumlah Baris per Tabel

| Tabel                | Jumlah Baris Aktual | Status    |
| :------------------- | :------------------ | :-------- |
| `customers_clean`    | 10                  | ✅ Sesuai |
| `orders_clean`       | 20                  | ✅ Sesuai |
| `order_items_clean`  | 30                  | ✅ Sesuai |
| `payments_clean`     | 38                  | ✅ Sesuai |
| `feedbacks_clean`    | 18                  | ✅ Sesuai |
| `recipe_items_clean` | 102                 | ✅ Sesuai |

**Catatan:** Angka di atas merepresentasikan dataset aktual setelah filtering (bukan 125 pesanan simulasi dari dataset awal). Semua tabel telah difilter untuk hanya menyertakan data operasional primer dengan `is_synthetic = FALSE`.

---

## 2. Definisi Tabel & Kolom

### customers_clean

| Kolom           | Tipe Data | Deskripsi                             | Contoh Nilai  |
| :-------------- | :-------- | :------------------------------------ | :------------ |
| `customer_id`   | `string`  | ID unik pelanggan                     | `CUST-001`    |
| `customer_name` | `string`  | Nama pelanggan (anonimisasi)          | `Pelanggan A` |
| `phone`         | `string`  | Nomor telepon (termaskir/PII dihapus) | `****`        |
| `is_synthetic`  | `boolean` | Penanda data sintetis                 | `False`       |

**Jumlah baris:** 10

---

### orders_clean

| Kolom                   | Tipe Data         | Deskripsi                                               | Contoh Nilai |
| :---------------------- | :---------------- | :------------------------------------------------------ | :----------- |
| `order_ref_id`          | `string`          | ID referensi pesanan                                    | `ORD-001`    |
| `order_date`            | `date`            | Tanggal pesanan dibuat                                  | `2025-02-03` |
| `event_date`            | `date` (nullable) | Tanggal acara                                           | `2025-02-09` |
| `is_event_date_missing` | `boolean`         | Penanda event_date kosong                               | `False`      |
| `order_status`          | `enum`            | Status pesanan: `CONFIRMED` / `CANCELLED`               | `CONFIRMED`  |
| `payment_status`        | `enum`            | Status pembayaran: `UNPAID` / `PARTIALLY_PAID` / `PAID` | `PAID`       |
| `portions`              | `integer`         | Jumlah porsi (box)                                      | `25`         |
| `total_price`           | `integer`         | Subtotal menu (Rp)                                      | `850000`     |
| `addons_subtotal`       | `integer`         | Subtotal add-on (Rp)                                    | `0`          |
| `gross_total_price`     | `integer`         | Total tagihan bruto (Rp)                                | `850000`     |
| `is_synthetic`          | `boolean`         | Penanda data sintetis                                   | `False`      |

**Jumlah baris:** 20 (18 CONFIRMED, 2 CANCELLED)

---

### order_items_clean

| Kolom          | Tipe Data | Deskripsi             | Contoh Nilai      |
| :------------- | :-------- | :-------------------- | :---------------- |
| `order_ref_id` | `string`  | ID referensi pesanan  | `ORD-001`         |
| `menu_id`      | `string`  | ID menu               | `MNU-001`         |
| `menu_name`    | `string`  | Nama menu             | `Ayam Bakar Madu` |
| `menu_group`   | `string`  | Grup menu             | `ayam`            |
| `portions`     | `integer` | Jumlah porsi per item | `25`              |
| `unit_price`   | `integer` | Harga per porsi (Rp)  | `34000`           |
| `total_price`  | `integer` | Total harga item (Rp) | `850000`          |
| `order_status` | `enum`    | Status pesanan        | `CONFIRMED`       |
| `is_synthetic` | `boolean` | Penanda data sintetis | `False`           |

**Jumlah baris:** 30

---

### payments_clean

| Kolom          | Tipe Data | Deskripsi                        | Contoh Nilai    |
| :------------- | :-------- | :------------------------------- | :-------------- |
| `payment_id`   | `string`  | ID unik pembayaran               | `PAY-001`       |
| `order_id`     | `string`  | ID pesanan terkait               | `ORD-001`       |
| `payment_type` | `enum`    | `DOWN_PAYMENT` / `FINAL_PAYMENT` | `FINAL_PAYMENT` |
| `amount`       | `integer` | Jumlah pembayaran (Rp)           | `850000`        |
| `paid_date`    | `date`    | Tanggal pembayaran               | `2025-02-05`    |
| `is_synthetic` | `boolean` | Penanda data sintetis            | `False`         |

**Jumlah baris:** 38 (termasuk DP dan pelunasan final)

---

### feedbacks_clean

| Kolom          | Tipe Data         | Deskripsi               | Contoh Nilai   |
| :------------- | :---------------- | :---------------------- | :------------- |
| `feedback_id`  | `string`          | ID unik feedback        | `FB-001`       |
| `order_id`     | `string`          | ID pesanan terkait      | `ORD-001`      |
| `sentiment`    | `enum`            | `positive` / `negative` | `positive`     |
| `comment`      | `text` (nullable) | Komentar pelanggan      | `Layanan puas` |
| `rating`       | `integer`         | Rating 1-5              | `5`            |
| `is_synthetic` | `boolean`         | Penanda data sintetis   | `False`        |

**Jumlah baris:** 18

---

### recipe_items_clean

| Kolom                  | Tipe Data | Deskripsi                                | Contoh Nilai |
| :--------------------- | :-------- | :--------------------------------------- | :----------- |
| `recipe_id`            | `string`  | ID resep unik                            | `REC-001`    |
| `menu_id`              | `string`  | ID menu                                  | `MNU-001`    |
| `ingredient_id`        | `string`  | ID bahan baku                            | `ING-001`    |
| `ingredient_name`      | `string`  | Nama bahan baku                          | `Ayam`       |
| `quantity_per_portion` | `float`   | Takaran per porsi                        | `0.2`        |
| `unit`                 | `enum`    | `gram` / `kg` / `ml` / `liter` / `butir` | `kg`         |
| `is_synthetic`         | `boolean` | Penanda data sintetis                    | `False`      |

**Jumlah baris:** 102

---

## 3. Aturan Filter Global

Semua tabel dalam kamus data ini mengikuti aturan berikut:

1. **`is_synthetic = FALSE`** — Hanya data operasional primer yang teranonimisasi
2. **`order_status = 'CONFIRMED'`** — Untuk transaksi, hanya pesanan yang dikonfirmasi
3. **Tidak ada PII** — Nama pelanggan, nomor telepon, dan data sensitif telah dianonimisasi

---

## 4. Catatan Perubahan

- Dataset awal mencakup 125 pesanan simulasi; dataset aktual setelah filtering DS-01 mencakup 20 pesanan
- Kolom `due_date` tidak tersedia di data mentah `DS-01`; analisis ketepatan pelunasan menggunakan fallback `paid_date <= event_date`
- Semua angka baseline telah disesuaikan dengan dataset aktual (lihat `kpi_definitions.md`)
