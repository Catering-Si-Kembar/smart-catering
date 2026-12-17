# Spesifikasi & Kontrak Formula KPI Dasbor — Catering Si Kembar (A26-CS105)

**Status:** `[LOCKED]` _(Disetujui setelah verifikasi `DS-02` untuk implementasi `FS-08`, `AI-06`, dan audit `DS-06`)_  
**Target Kontrak:** `DS-02` (EDA & Kunci KPI M2), `FS-08` (Dasbor Analitik M3), `AI-06` (AI Business Insight M3), `DS-06` (Verifikasi & Audit Akhir M4)  
**Referensi Skema:** `DS-01` (`data/processed/*`, selaras 100% dengan `packages/db/prisma/schema.prisma`), `PRD §4.3`, `FS-02` (PostgreSQL 17 + Prisma 7), dan `data/knowledge/payment_policy.md`  
**Terakhir Diperbarui:** Desember 2026

Dokumen ini adalah **kontrak tunggal (_single source of truth_)** untuk perhitungan seluruh metrik pada Dasbor Analitik Catering Si Kembar. Seluruh tim wajib mengikuti definisi, filter, dan formula di bawah ini agar toleransi selisih angka antara backend Express (`FS-08`), narasi AI (`AI-06`), dan verifikasi independen Python (`DS-06`) adalah **0%**.

---

## 1. Aturan Global (Global Filter Rules)

Aturan berikut berlaku secara _default_ untuk seluruh KPI transaksional (KPI #1 s.d. #6), kecuali dinyatakan berbeda pada spesifikasi masing-masing metrik:

1. **Pemisahan Data Sintetis (`is_synthetic` / `isSynthetic`):**
   - **Default produksi:** `is_synthetic = FALSE` (`Order.isSynthetic = false`), sehingga KPI hanya menghitung data operasional primer yang teranonimisasi.
   - **Status dataset `DS-01` saat ini:** 100% baris bertanda `is_synthetic = TRUE` (dataset simulasi 125 pesanan Jan–Nov 2026 hasil `data/synthetic/generate_synthetic_orders.py`; data primer riil PIC belum tersedia). Selama belum ada data riil, filter default akan menghasilkan 0 baris; pada demonstrasi dasbor wajib memakai mode "Sertakan Data Simulasi/Sintetis" dengan banner eksplisit.
   - Jika dasbor menyediakan _toggle_ "Sertakan Data Simulasi/Sintetis", UI wajib menampilkan badge/banner penanda eksplisit bahwa angka mencakup data `is_synthetic = TRUE` dan bukan klaim performa operasional nyata (`PRD §5.2`).
2. **Filter Status Pesanan (`order_status` / `Order.status` — Enum `PRD §4.3` & `FS-02`):**
   - **Enum resmi `OrderStatus`:** `{DRAFT, CONFIRMED, IN_PREPARATION, READY, DELIVERED, CANCELLED}`.
   - **Pesanan valid yang dihitung KPI:** status operasional aktif/selesai `status IN ('CONFIRMED', 'IN_PREPARATION', 'READY', 'DELIVERED')`. Pada dataset `DS-01` saat ini memuat `113 DELIVERED` dan `3 CONFIRMED` (`116` pesanan valid).
   - **Dikecualikan:** `DRAFT` (belum terkonfirmasi) dan `CANCELLED` (dibatalkan; `9` pesanan pada `DS-01`).
3. **Standar Enum Status Pembayaran (`payment_status` / `Invoice.paymentStatus` — Enum `PRD §4.3` & `FS-02`):**
   - Ketat pada 3 nilai: `UNPAID`, `PARTIALLY_PAID`, `PAID` (`0` status tidak dikenal; status batal tidak dicampur ke `payment_status`).
   - Tipe transaksi pembayaran (`payment_type` / `Payment.paymentType`): `DOWN_PAYMENT` dan `FINAL_PAYMENT`.
   - Relasi pembayaran wajib melalui `Payment.invoiceId -> Invoice.id` dan `Invoice.orderId -> Order.id` (1:1).
4. **Acuan Filter Periode Waktu (`date_filter`):**
   - Default filter tanggal dasbor mengacu pada **`event_date` / `Order.eventDate` (Tanggal Acara)** karena selaras dengan beban produksi dapur dan perencanaan belanja bahan baku.
   - **Penanganan `event_date` kosong:** pada dataset `DS-01` saat ini `0` pesanan memiliki `is_missing_event_date = TRUE` (seluruh `eventDate` terisi). Bila data riil kelak memiliki `event_date` kosong, baris tersebut tidak masuk agregasi rentang tanggal tetapi tetap ikut hitungan pada mode "Semua Periode" dan dicatat pada batas data.
   - _Catatan untuk Tim:_ Apabila metrik arus kas aktual (`SUM(Payment.amount)`) ingin difilter memakai `paid_date` / `Payment.paidAt`, wajib dikonfirmasi pada bagian Sign-Off.

---

## 2. Definisi & Formula 8 KPI Utama

### 1. Total Pesanan (Total Orders)

- **Deskripsi:** Jumlah transaksi pesanan valid dalam periode terpilih.
- **Formula Matematis:**
  $$\text{Total Pesanan} = \text{COUNT(DISTINCT } \text{order\_ref\_id}\text{)}$$
  _(DB `FS-02`: `COUNT(DISTINCT orders.id)`)_
- **Filter Khusus:** Mengikuti Aturan Global (`order_status` valid, `is_synthetic = FALSE`).
- **Satuan / Format:** Bilangan bulat (contoh: `116 Pesanan`).

### 2. Total Porsi (Total Portions)

- **Deskripsi:** Akumulasi seluruh porsi makanan (satuan baku `box`) yang dipesan pada periode terpilih.
- **Formula Matematis:**
  $$\text{Total Porsi} = \sum_{o \in \mathcal{O}_{\text{valid}}} \text{portions}_o = \sum_{k \in \mathcal{I}_{\text{valid}}} \text{portion}_k$$
  _(DB `FS-02`: `SUM(order_items.portion)` untuk order valid)_
- **Filter Khusus:** Mengikuti Aturan Global.
- **Satuan / Format:** Bilangan bulat dengan pemisah ribuan (contoh: `20.100 Box`).

### 3. Total Omzet / Revenue

- **Deskripsi:** Total nilai pendapatan katering pada periode terpilih. Karena terdapat perbedaan akuntansi antara nilai tagihan pesanan (_accrual_) dan kas yang benar-benar diterima (_cash basis_), kontrak ini memisahkan definisi utama dan metrik pendamping:
  - **Definisi Utama (Rekomendasi Default — _Order-Based Revenue_):** Total nilai tagihan pesanan valid (`Order.totalAmount` pada DB `FS-02`).
    $$\text{Total Omzet (Order)} = \sum_{o \in \mathcal{O}_{\text{valid}}} \text{totalAmount}_o$$
    _Catatan Pemetaan Dataset `DS-01`:_ Pada `orders_clean`, `total_price` adalah subtotal item menu dan identik dengan `orders.totalAmount` (`Rp 49.690.000` untuk `18` pesanan valid aktif). Kolom `addons_total` bernilai `0` dan `gross_total_price = total_price` karena ekspor `data/raw/` tidak memiliki tabel add-on terpisah.
  - **Metrik Pendamping (_Cash Collected_ / Kas Masuk Aktual):** Akumulasi pembayaran aktual yang tercatat pada pesanan valid:
    $$\text{Total Kas Masuk} = \sum_{p \in \mathcal{P}_{\text{valid}}} \text{amount}_p$$
    _(DB `FS-02`: `SUM(payments.amount)` bergabung via `payments.invoiceId -> invoices.id` dan `invoices.orderId -> orders.id` untuk order valid; DP pada pesanan `CANCELLED` dicatat terpisah dan tidak dicampur ke omzet pesanan aktif)._
- **Filter Khusus:** Mengikuti Aturan Global. `[Perlu Konfirmasi Tim]` pada Bagian 5 apakah kartu "Total Omzet" pada `FS-08` menampilkan `Order.totalAmount` (default) atau `SUM(Payment.amount)`.
- **Satuan / Format:** Rupiah bilangan bulat tanpa desimal (contoh: `Rp 277.560.000`).

### 4. Rata-rata Porsi per Pesanan (Average Portions per Order)

- **Deskripsi:** Rata-rata ukuran pesanan dalam satu transaksi valid, dilengkapi indikator sekunder **Median (Q2)** karena distribusi porsi bersifat _right-skewed_ (terdapat pesanan acara besar / puncak Syawal).
- **Formula Matematis:**
  $$\text{Rata-rata Porsi} = \frac{\text{Total Porsi}}{\text{Total Pesanan}}$$
  _(Jika `Total Pesanan = 0`, kembalikan `0` tanpa `NaN`/`Infinity`.)_
- **Filter Khusus:** Mengikuti Aturan Global.
- **Satuan / Format:** Bilangan desimal 1–2 angka di belakang koma (contoh: `173,28 Box`, Median: `150,0 Box`).

### 5. Menu Terfavorit (Top Favorite Menu)

- **Deskripsi:** Peringkat menu yang paling diminati pelanggan. Sesuai aturan bisnis `DS-02`, sistem **wajib memisahkan dua dimensi peringkat** (serta boleh menampilkan omzet menu sebagai kolom pelengkap):
  1. **Berdasarkan Frekuensi Pesanan (_Order Count_):**
     $$\text{Order Count}(m) = \text{COUNT(DISTINCT } \text{order\_ref\_id} \mid \text{menu\_id} = m\text{)}$$
  2. **Berdasarkan Akumulasi Porsi (_Portion Volume_):**
     $$\text{Portion Volume}(m) = \sum_{k:\, \text{menu\_id}_k = m} \text{portions}_k$$
  3. **Omzet Menu (_Menu Revenue_, opsional di tabel detail):**
     $$\text{Menu Revenue}(m) = \sum_{k:\, \text{menu\_id}_k = m} \text{subtotal}_k$$
- **Filter Khusus:** Mengikuti Aturan Global pada level item (`order_items_clean` / `order_items`).
- **Satuan / Format:** Nama menu baku + pasangan angka (contoh: `21 Order` | `2.835 Box`).

### 6. Rasio Pelunasan & Piutang (Payment Compliance & Receivables)

- **Deskripsi:** Mengukur kepatuhan pembayaran pesanan valid berdasarkan enum ketat `PaymentStatus ∈ {PAID, PARTIALLY_PAID, UNPAID}` (`PRD §4.3` / `FS-02`), kepatuhan DP minimal 60% (`Invoice.minDpPercentage = 0.60`), ketepatan pelunasan terhadap `Invoice.dueDate` (H-1), serta nilai piutang aktif yang masih perlu ditagih.
- **Formula Matematis:**
  1. **Rasio Pesanan Lunas (_Paid Order Rate_):**
     $$\text{Rasio Pelunasan Order (\%)} = \frac{\text{COUNT}(\text{payment\_status} = \text{'PAID'})}{\text{Total Pesanan}} \times 100\%$$
  2. **Rasio Pesanan Belum Lunas / Piutang:**
     $$\text{Rasio Piutang Order (\%)} = \frac{\text{COUNT}(\text{payment\_status} \in \{\text{'PARTIALLY\_PAID'}, \text{'UNPAID'}\})}{\text{Total Pesanan}} \times 100\%$$
  3. **Total Sisa Piutang Bruto (_Outstanding Receivables_):**
     $$\text{Sisa Piutang} = \sum_{o \in \mathcal{O}_{\text{unsettled}}} \max(\text{totalAmount}_o - \text{paidAmount}_o,\; 0)$$
     di mana $\mathcal{O}_{\text{unsettled}}$ adalah pesanan valid dengan `payment_status IN ('PARTIALLY_PAID', 'UNPAID')`.
  4. **Rasio Pengumpulan Kas (_Collection Rate_):**
     $$\text{Collection Rate (\%)} = \frac{\sum_{o \in \mathcal{O}_{\text{valid}}} \text{paidAmount}_o}{\sum_{o \in \mathcal{O}_{\text{valid}}} \text{totalAmount}_o} \times 100\%$$
  5. **Indikator Pendukung — Ketepatan Pelunasan (_On-Time Final Payment Rate_, KPI #6c):**
     - **Kontrak Resmi (`FS-06`/`FS-08`, `data/knowledge/payment_policy.md`, dan `DS-01` terkini):** pelunasan mengacu pada tenggat **H-1 sebelum tanggal acara (`Payment.paidAt <= Invoice.dueDate` / `paid_date <= due_date`)**:
       $$\text{Ketepatan Pelunasan (\%)} = \frac{\text{COUNT}(\text{FINAL\_PAYMENT dengan } \text{paidAt} \le \text{dueDate})}{\text{COUNT}(\text{FINAL\_PAYMENT dengan } \text{dueDate} \neq \text{NULL})} \times 100\%$$
     - **Pembanding Historis (fallback jika `due_date` tidak tersedia pada ekspor lama):** menggunakan **`paid_date <= event_date`** (Hari-H). _(Catatan kebijakan: pelunasan di tempat pada Hari-H hanya berlaku khusus instansi pemerintah/korporat dengan SPK atau PO resmi sesuai `data/knowledge/payment_policy.md`.)_
- **Filter Khusus:** Hanya menghitung pesanan valid (`order_status` non-`CANCELLED`, non-`DRAFT`). Pesanan `CANCELLED` yang memiliki pembayaran (`cancelled_with_payment`) dilaporkan pada baris catatan terpisah.
- **Satuan / Format:** Persentase 1–2 desimal (contoh: `96,55%`) & Rupiah bilangan bulat (contoh: `Rp 4.162.000`).

### 7. Distribusi Sentimen Pelanggan (`AI-03`)

- **Deskripsi:** Proporsi ulasan/umpan balik pelanggan dalam **2 kelas sentimen** (`positive` vs `negative`) yang dihasilkan model klasifikasi sentimen `AI-03` dan tersimpan pada kolom `Feedback.sentiment`.
- **Formula Matematis:**
  $$\text{Persentase Positif (\%)} = \frac{\text{COUNT}(\text{sentiment} = \text{'positive'})}{\text{COUNT}(\text{sentiment} \in \{\text{'positive'}, \text{'negative'}\})} \times 100\%$$
  $$\text{Persentase Negatif (\%)} = 100\% - \text{Persentase Positif (\%)}$$
- **Filter Khusus:** Wajib memisahkan `Feedback.isSynthetic = false` vs `Feedback.isSynthetic = true`. Apabila data ulasan primer belum tersedia dan dasbor menampilkan data simulasi (`DS-01`/`DS-03`), kartu KPI wajib menyertakan badge **`Data Simulasi (is_synthetic = true)`**.
- **Satuan / Format:** Persentase 1 desimal + jumlah sampel (contoh: `88,1% Positif (n=101, Simulasi)`).

### 8. Estimasi Kebutuhan Bahan Baku dari Forecasting (`DS-05` + `FS-04`)

- **Deskripsi:** Proyeksi kebutuhan setiap bahan baku untuk horizon $H \in \{1, \dots, 30\}$ hari ke depan dengan menggabungkan keluaran prediksi porsi per menu dari `POST /api/v1/ml/forecast/demand` (`DS-05`) dan takaran resep standar per 1 porsi dari service kalkulator bahan (`FS-04`).
- **Formula Matematis:**
  $$\text{Kebutuhan Dasar}(i, H) = \sum_{m \in \mathcal{M}} \left(\hat{P}_{m, H} \times q_{m, i}\right), \quad \text{dengan } \hat{P}_{m, H} = \sum_{t=1}^{H} \max(0, \hat{y}_{m,t})$$
  di mana $\hat{P}_{m,H}$ adalah `totalPredictedPortions` untuk menu $m$ pada horizon $H$, dan $q_{m,i}$ adalah `RecipeItem.quantityPerPortion` bahan $i$ pada menu $m$.
- **Aturan Konversi Satuan Baku (`data/raw/ingredients.csv` / `FS-04` / `DS-03`):**
  - `gram` → `kg` (bagi `1000`), `papan` (bagi `250` untuk tempe), atau `pack` (bagi `200`/`250` untuk mie)
  - `ml` → `liter` (bagi `1000`)
  - `pcs`: dikonversi ke `shoppingUnit` (`kg` / `pack`) sesuai `conversionFactor` (`16` pcs telur/kg, `10` pcs buah/kg, `50` pcs kotak nasi boks/pack)
- **Filter & Guardrail Khusus:**
  - Wajib meneruskan `warnings` untuk setiap menu yang terprediksi $\hat{P}_{m,H} > 0$ namun belum memiliki resep di `RecipeItem` (tidak boleh gagal diam-diam atau dianggap 0).
  - Wajib menampilkan `modelName`, `isSyntheticTrained`, dan `dataDisclaimer` bahwa angka adalah **estimasi pendukung perencanaan, bukan jaminan akurasi operasional**.
- **Satuan / Format:** Bilangan desimal wajar + satuan belanja (contoh: `Beras Putih: 2.265,2 kg`).

---

## 3. Pemetaan `data/raw/` → `DS-01` (`data/processed/`) ↔ API `FS-08`

| Konsep KPI                     | Sumber `data/raw/` (_Source of Truth_)                                                       | Dataset Bersih `DS-01` (`data/processed/`)                    | Catatan Penyelarasan                                                                             |
| :----------------------------- | :------------------------------------------------------------------------------------------- | :------------------------------------------------------------ | :----------------------------------------------------------------------------------------------- |
| ID Pesanan                     | `orders.orderNumber` (`ORD-YYYYMM-XXXX`) & `orders.id`                                       | `orders_clean.order_ref_id` & `order_cuid` (CUID 25-char)     | 1-to-1 dengan `order_items_clean`, `payments_clean`, & `feedbacks_clean`                         |
| Tanggal Acara (Default Filter) | `orders.eventDate` (ISO UTC)                                                                 | `orders_clean.event_date` (`YYYY-MM-DD`)                      | `0` baris `is_missing_event_date = TRUE` pada snapshot aktif                                     |
| Tanggal Pesan                  | `orders.createdAt` (ISO UTC)                                                                 | `orders_clean.order_date` (`YYYY-MM-DD`) & `created_at`       | Selalu non-null                                                                                  |
| Pelunasan & Tenggat            | `invoices.dpPaidAt`, `invoices.paidOffAt` (`dueDate` tidak tersedia di raw)                  | `orders_clean.due_date` (kosong), `payments_clean.paid_date`  | Bila `due_date` null, KPI #6c memakai fallback historis `paid_date <= event_date`                |
| Status Pesanan                 | `orders.status` (`DELIVERED`, `CANCELLED`)                                                   | `orders_clean.order_status`                                   | Valid KPI: `CONFIRMED`, `IN_PREPARATION`, `READY`, `DELIVERED`                                   |
| Status Pembayaran              | `invoices.paymentStatus` (`UNPAID`, `PARTIALLY_PAID`, `PAID`)                                | `orders_clean.payment_status`                                 | Ketat 3 nilai (`0` status tidak dikenal)                                                         |
| DP Minimal                     | `invoices.minDpAmount` (`60% × totalAmount`)                                                 | `orders_clean.min_dp_amount`                                  | `minDpPercentage` tidak ada di `data/raw/invoices.csv`, namun `minDpAmount / totalAmount = 0.60` |
| Porsi                          | `order_items.portion`                                                                        | `orders_clean.portions` / `order_items_clean.portions`        | Satuan baku `box`, selalu `> 0`                                                                  |
| Nilai Tagihan                  | `orders.totalAmount` & `invoices.totalAmount`                                                | `total_price` (`= gross_total_price`, `addons_total = 0`)     | Terverifikasi: `total_price = SUM(order_items.subtotal) = invoices.totalAmount`                  |
| Pembayaran Aktual              | `payments.amount` (`DOWN_PAYMENT`/`FINAL_PAYMENT`, join `payments.invoiceId -> invoices.id`) | `payments_clean.amount` (`38` baris)                          | `0` _orphan payments_                                                                            |
| Sentimen Pelanggan             | `feedbacks.rating` & `feedbacks.comment` (`sentiment` belum ada di raw)                      | `feedbacks_clean.rating`, `sentiment` (kosong; diisi `AI-03`) | `feedbacks` hanya memiliki `createdAt`                                                           |
| Penanda Data Sintetis          | `*.isSynthetic` (`True` pada seluruh 9 tabel `data/raw/`)                                    | `is_synthetic` (`True` pada 100% `data/processed/`)           | Default filter produksi: `false`; dataset saat ini wajib berbadge simulasi                       |

---

## 4. Angka Baseline Verifikasi EDA (`DS-02` — Golden Numbers untuk Audit `DS-06`)

Hasil perhitungan independen Python pada `notebooks/02_eda_business_questions.ipynb` (dan diverifikasi ulang di `notebooks/06_m4_validation_audit.ipynb`) untuk snapshot dataset simulasi aktif (`order_date`: `2026-01-08` s.d. `2026-08-31`, `event_date`: `2026-01-17` s.d. `2026-09-12`; **`is_synthetic = TRUE` pada 100% baris — angka di bawah adalah baseline data simulasi aktif, bukan performa operasional nyata**; `order_status` valid = `DELIVERED` [`18`], mengecualikan `2` `CANCELLED` dari total `20` `orders_clean`):

| KPI                                               | Nilai Baseline Terverifikasi (`notebooks/02_eda_business_questions.ipynb`) | Catatan Audit                                                                                                                        |
| :------------------------------------------------ | :------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| **1. Total Pesanan**                              | `18 Pesanan`                                                               | `18 DELIVERED`; mengecualikan `2` order `CANCELLED` dari `20` `orders_clean`                                                         |
| **2. Total Porsi**                                | `3.580 Box`                                                                | Rentang `80`–`400` box per pesanan valid (`0` pesanan `>= 500` box); terverifikasi eksak `orders_clean == order_items_clean`         |
| **3a. Total Omzet Menu (`total_price`)**          | `Rp 49.690.000`                                                            | Sama dengan `Order.totalAmount` pesanan valid                                                                                        |
| **3b. Total Omzet Bruto (`gross_total_price`)**   | `Rp 49.690.000`                                                            | `addons_total = 0` (tidak ada tabel add-on terpisah pada `data/raw/`)                                                                |
| **3c. Total Kas Masuk Aktual (`payments_clean`)** | `Rp 49.690.000`                                                            | DP pesanan `CANCELLED` (`Rp 488.000`, `1` order) dicatat terpisah pada `wrangling_invalid_records.csv`                               |
| **4. Rata-rata Porsi per Pesanan**                | `198,89 Box` _(Median: `175,0 Box`)_                                       | SD `100,05`; `0` pesanan `>= 500` box                                                                                                |
| **5a. Menu Terfavorit — Order Count**             | `Paket Nasi Boks A - Ayam Crispy & Oseng Tempe (Rp. 13.000)` (`5 Order`)   | `500` box (`Rp 6.500.000`)                                                                                                           |
| **5b. Menu Terfavorit — Portion Volume**          | `Paket Nasi Boks A - Ayam Crispy/Bacem Lengkap (Rp. 16.000)` (`530 Box`)   | `3` order; omzet terbesar (`Rp 8.480.000`), diikuti `Paket Nasi Boks A - Ayam Crispy & Oseng Tempe` (`500` box)                      |
| **6a. Rasio Pelunasan Order (`PAID`)**            | `100,00%` (`18 / 18` order)                                                | `PARTIALLY_PAID`: `0`, `UNPAID`: `0` (pesanan valid)                                                                                 |
| **6b. Sisa Piutang Bruto**                        | `Rp 0` (`0` order belum lunas)                                             | Collection Rate `100,00%`; pesanan batal ber-DP (`1` order) tidak dihitung sebagai piutang                                           |
| **6c. Ketepatan Pelunasan (`FINAL_PAYMENT`)**     | `38,89%` (`7 / 18` `paid_date <= event_date`)                              | Pada snapshot aktif `due_date` kosong (`0` terisi) sehingga otomatis memakai fallback historis `paid_date <= event_date`             |
| **7. Distribusi Sentimen (`Feedback.sentiment`)** | `n = 18` ulasan, rata-rata rating `4,39 / 5,00`                            | Kolom `sentiment` di `feedbacks_clean.csv` diisi saat inferensi `AI-03` (`F1 = 0,9677` pada `sentiment_dataset.csv`, `is_synthetic`) |
| **8. Estimasi Bahan Baku Forecasting (`DS-05`)**  | _(Dinamis dari `DS-05` × resep `FS-04`)_                                   | Wajib tampilkan `modelName`, `isSyntheticTrained`, dan `dataDisclaimer`                                                              |

> **Catatan Riwayat Snapshot:** Dokumentasi awal `DS-02` sempat menggunakan snapshot generator `generate_synthetic_orders.py` (`125` pesanan / `116` valid / `20.100` box / omzet `Rp 277.560.000`). Angka pada tabel di atas telah disinkronkan 100% dengan output `notebooks/02_eda_business_questions.ipynb` (diverifikasi ulang di `notebooks/06_m4_validation_audit.ipynb`) dan dicantumkan di `README.md`.
>
> **Audit Nominal:** `0` selisih antara `total_price` vs `total_paid` pada seluruh `18` pesanan valid `PAID` (`0` kandidat anomali _typo-10x_).

---

## 5. Item Menunggu Konfirmasi & Lembar Persetujuan (Sign-Off Pra-M3)

Sebelum status dokumen diubah dari `[DRAFT]` menjadi `LOCKED`, mohon konfirmasi atas 3 keputusan berikut:

1. **`[Perlu Konfirmasi Tim — DS-02 / FS-08 / AI-06]` Basis KPI #3 (Total Omzet / Revenue):** Menyetujui penggunaan **`Order.totalAmount`** (pesanan valid non-`DRAFT`, non-`CANCELLED`) sebagai angka utama kartu "Total Omzet" dan **`SUM(Payment.amount)`** sebagai metrik pendamping "Kas Masuk Aktual" pada panel pembayaran/piutang.
2. **`[Perlu Konfirmasi Tim — DS-02 / FS-08]` Acuan Tanggal Default & Perlakuan DP Batal:** Menyetujui **`event_date` (`Order.eventDate`)** sebagai filter periode default dasbor, **`paidAt <= dueDate` (H-1)** sebagai definisi resmi KPI #6c, serta kebijakan akuntansi untuk DP pada pesanan `CANCELLED` (`cancelled_with_payment`: hangus vs _refund_).
3. **`[Menunggu Konfirmasi PIC]` Data Riil & Persetujuan KPI Utama:** Ekspor data operasional riil pengganti dataset simulasi saat ini, konfirmasi gramasi resep & faktor konversi bahan baku, serta persetujuan 8 metrik utama yang ditampilkan di dasbor web.

| Peran / Issue                | Penanggung Jawab             | Status                      | Tanggal Persetujuan | Catatan                                   |
| :--------------------------- | :--------------------------- | :-------------------------- | :------------------ | :---------------------------------------- |
| **Data Science (`DS-02`)**   | Chaviela Nazwa Syaqiba       | `[Menunggu Review]`         | -                   | Penyusun kontrak & baseline EDA           |
| **Full-Stack (`FS-08`)**     | Haidar Habibi Al Farisi      | `[Menunggu Persetujuan]`    | -                   | Implementasi `/api/v1/analytics/overview` |
| **AI Engineering (`AI-06`)** | Tim AI Engineering           | `[Menunggu Persetujuan]`    | -                   | Konsumsi agregat KPI ke narasi insight    |
| **Mitra / PIC UMKM**         | Pengelola Catering Si Kembar | `[Menunggu Konfirmasi PIC]` | -                   | Konfirmasi data riil, resep & daftar KPI  |
