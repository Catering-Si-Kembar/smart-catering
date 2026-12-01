# Spesifikasi & Kontrak Formula KPI Dasbor — Catering Si Kembar (A26-CS105)

**Status:** `[DRAFT - MENUNGGU PERSETUJUAN TIM]` *(Ubah ke `LOCKED` setelah disepakati bersama `DS-02`, `FS-08`, `AI-06`, dan PIC sebelum implementasi M3)*  
**Target Kontrak:** `DS-02` (EDA & Kunci KPI M2), `FS-08` (Dasbor Analitik M3), `AI-06` (AI Business Insight M3), `DS-06` (Verifikasi & Audit Akhir M4)  
**Referensi Skema:** `DS-01` (`data/processed/*` commit `bd96628`), `PRD §4.3`, dan `FS-02` (`packages/db/prisma/schema.prisma`)  
**Terakhir Diperbarui:** Desember 2026

Dokumen ini adalah **kontrak tunggal (_single source of truth_)** untuk perhitungan seluruh metrik pada Dasbor Analitik Catering Si Kembar. Seluruh tim wajib mengikuti definisi, filter, dan formula di bawah ini agar toleransi selisih angka antara backend Express (`FS-08`), narasi AI (`AI-06`), dan verifikasi independen Python (`DS-06`) adalah **0%**.

---

## 1. Aturan Global (Global Filter Rules)

Aturan berikut berlaku secara _default_ untuk seluruh KPI transaksional (KPI #1 s.d. #6), kecuali dinyatakan berbeda pada spesifikasi masing-masing metrik:

1. **Pemisahan Data Sintetis (`is_synthetic` / `isSynthetic`):**
   * **Default:** `is_synthetic = FALSE` (`Order.isSynthetic = false`), sehingga KPI hanya menghitung data operasional primer yang teranonimisasi.
   * Jika dasbor menyediakan _toggle_ "Sertakan Data Simulasi/Sintetis", UI wajib menampilkan badge/banner penanda eksplisit bahwa angka mencakup data `is_synthetic = TRUE` dan bukan klaim performa operasional nyata (`PRD §5.2`).
2. **Filter Status Pesanan (`order_status` / `Order.status` — Enum `PRD §4.3` & `FS-02`):**
   * **Pada dataset historis `DS-01` (`orders_clean` / `order_items_clean`):** enum bernilai `{CONFIRMED, CANCELLED}`; pesanan valid yang dihitung adalah `order_status = 'CONFIRMED'`.
   * **Pada database transaksional `FS-02` (`orders`):** enum `OrderStatus` bernilai `{DRAFT, CONFIRMED, IN_PREPARATION, READY, DELIVERED, CANCELLED}`; pesanan valid yang dihitung adalah status operasional aktif/selesai: `status IN ('CONFIRMED', 'IN_PREPARATION', 'READY', 'DELIVERED')`.
   * **Dikecualikan:** `DRAFT` (belum terkonfirmasi) dan `CANCELLED` (dibatalkan).
3. **Standar Enum Status Pembayaran (`payment_status` / `Invoice.paymentStatus` — Enum `PRD §4.3` & `FS-02`):**
   * Ketat pada 3 nilai: `UNPAID`, `PARTIALLY_PAID`, `PAID` (`0` status `UNKNOWN`; status batal tidak dicampur ke `payment_status`).
   * Tipe transaksi pembayaran (`payment_type` / `Payment.paymentType`): `DOWN_PAYMENT` dan `FINAL_PAYMENT`.
4. **Acuan Filter Periode Waktu (`date_filter`):**
   * Default filter tanggal dasbor mengacu pada **`event_date` / `Order.eventDate` (Tanggal Acara)** karena selaras dengan beban produksi dapur dan perencanaan belanja bahan baku.
   * **Penanganan `event_date` kosong pada data historis `DS-01`:** terdapat `7` pesanan `CONFIRMED` dengan `is_event_date_missing = TRUE` (tidak diimputasi paksa di `DS-01`). Saat filter rentang tanggal aktif berdasarkan `event_date`, ketujuh baris tersebut tidak masuk agregasi rentang tanggal; saat mode "Semua Periode" aktif, baris tetap ikut hitungan total pesanan/porsi/omzet dan dicatat pada catatan batas data.
   * _Catatan untuk Tim:_ Apabila metrik arus kas aktual (`SUM(Payment.amount)`) ingin difilter memakai `paid_date` / `Payment.paidAt`, wajib dikonfirmasi pada bagian Sign-Off.

---

## 2. Definisi & Formula 8 KPI Utama

### 1. Total Pesanan (Total Orders)
* **Deskripsi:** Jumlah transaksi pesanan valid dalam periode terpilih.
* **Formula Matematis:**
  $$\text{Total Pesanan} = \text{COUNT(DISTINCT } \text{order\_ref\_id}\text{)}$$
  *(DB `FS-02`: `COUNT(DISTINCT orders.id)`)*
* **Filter Khusus:** Mengikuti Aturan Global (`order_status` valid, `is_synthetic = FALSE`).
* **Satuan / Format:** Bilangan bulat (contoh: `841 Pesanan`).

### 2. Total Porsi (Total Portions)
* **Deskripsi:** Akumulasi seluruh porsi makanan (satuan baku `box`) yang dipesan pada periode terpilih.
* **Formula Matematis:**
  $$\text{Total Porsi} = \sum_{o \in \mathcal{O}_{\text{valid}}} \text{portions}_o = \sum_{k \in \mathcal{I}_{\text{valid}}} \text{portion}_k$$
  *(DB `FS-02`: `SUM(order_items.portion)` untuk order valid)*
* **Filter Khusus:** Mengikuti Aturan Global.
* **Satuan / Format:** Bilangan bulat dengan pemisah ribuan (contoh: `77.815 Box`).

### 3. Total Omzet / Revenue
* **Deskripsi:** Total nilai pendapatan katering pada periode terpilih. Karena terdapat perbedaan akuntansi antara nilai tagihan pesanan (*accrual*) dan kas yang benar-benar diterima (*cash basis*), kontrak ini memisahkan definisi utama dan metrik pendamping:
  * **Definisi Utama (Rekomendasi Default — *Order-Based Revenue*):** Total nilai tagihan pesanan valid (`Order.totalAmount` pada DB `FS-02`).
    $$\text{Total Omzet (Order)} = \sum_{o \in \mathcal{O}_{\text{valid}}} \text{totalAmount}_o$$
    *Catatan Pemetaan Dataset `DS-01`:* Pada `orders_clean`, `total_price` adalah subtotal item menu (`Rp 2.166.670.000`), `addons_subtotal` adalah subtotal tambahan (`Rp 142.665.000`), dan `gross_total_price = total_price + addons_subtotal` (`Rp 2.309.335.000`) merupakan padanan paling dekat dengan `Order.totalAmount` saat add-on ikut ditagihkan di invoice.
  * **Metrik Pendamping (*Cash Collected* / Kas Masuk Aktual):** Akumulasi pembayaran aktual yang tercatat pada pesanan valid:
    $$\text{Total Kas Masuk} = \sum_{p \in \mathcal{P}_{\text{valid}}} \text{amount}_p$$
    *(DB `FS-02`: `SUM(payments.amount)` bergabung via `invoices.orderId` untuk order valid; DP hangus pada pesanan `CANCELLED` dicatat terpisah dan tidak dicampur ke omzet pesanan aktif).*
* **Filter Khusus:** Mengikuti Aturan Global. `[Perlu Konfirmasi Tim]` pada Bagian 5 apakah kartu "Total Omzet" pada `FS-08` menampilkan `Order.totalAmount` (default) atau `SUM(Payment.amount)`.
* **Satuan / Format:** Rupiah bilangan bulat tanpa desimal (contoh: `Rp 2.309.335.000`).

### 4. Rata-rata Porsi per Pesanan (Average Portions per Order)
* **Deskripsi:** Rata-rata ukuran pesanan dalam satu transaksi valid, dilengkapi indikator sekunder **Median (Q2)** karena distribusi porsi bersifat *right-skewed* (terdapat pesanan acara besar / outlier).
* **Formula Matematis:**
  $$\text{Rata-rata Porsi} = \frac{\text{Total Porsi}}{\text{Total Pesanan}}$$
  *(Jika `Total Pesanan = 0`, kembalikan `0` tanpa `NaN`/`Infinity`.)*
* **Filter Khusus:** Mengikuti Aturan Global.
* **Satuan / Format:** Bilangan desimal 1–2 angka di belakang koma (contoh: `92,5 Box`, Median: `75,0 Box`).

### 5. Menu Terfavorit (Top Favorite Menu)
* **Deskripsi:** Peringkat menu yang paling diminati pelanggan. Sesuai aturan bisnis `DS-02`, sistem **wajib memisahkan dua dimensi peringkat** (serta boleh menampilkan omzet menu sebagai kolom pelengkap):
  1. **Berdasarkan Frekuensi Pesanan (*Order Count*):**
     $$\text{Order Count}(m) = \text{COUNT(DISTINCT } \text{order\_ref\_id} \mid \text{menu\_id} = m\text{)}$$
  2. **Berdasarkan Akumulasi Porsi (*Portion Volume*):**
     $$\text{Portion Volume}(m) = \sum_{k:\, \text{menu\_id}_k = m} \text{portions}_k$$
  3. **Omzet Menu (*Menu Revenue*, opsional di tabel detail):**
     $$\text{Menu Revenue}(m) = \sum_{k:\, \text{menu\_id}_k = m} \text{subtotal}_k$$
* **Filter Khusus:** Mengikuti Aturan Global pada level item (`order_items_clean` / `order_items`).
* **Satuan / Format:** Nama menu baku + pasangan angka (`240 Order` | `13.250 Box`).

### 6. Rasio Pelunasan & Piutang (Payment Compliance & Receivables)
* **Deskripsi:** Mengukur kepatuhan pembayaran pesanan valid berdasarkan enum ketat `PaymentStatus ∈ {PAID, PARTIALLY_PAID, UNPAID}` (`PRD §4.3` / `FS-02`) serta nilai piutang aktif yang masih perlu ditagih.
* **Formula Matematis:**
  1. **Rasio Pesanan Lunas (*Paid Order Rate*):**
     $$\text{Rasio Pelunasan Order (\%)} = \frac{\text{COUNT}(\text{payment\_status} = \text{'PAID'})}{\text{Total Pesanan}} \times 100\%$$
  2. **Rasio Pesanan Belum Lunas / Piutang:**
     $$\text{Rasio Piutang Order (\%)} = \frac{\text{COUNT}(\text{payment\_status} \in \{\text{'PARTIALLY\_PAID'}, \text{'UNPAID'}\})}{\text{Total Pesanan}} \times 100\%$$
  3. **Total Sisa Piutang Bruto (*Outstanding Receivables*):**
     $$\text{Sisa Piutang} = \sum_{o \in \mathcal{O}_{\text{unsettled}}} \max(\text{totalAmount}_o - \text{paidAmount}_o,\; 0)$$
     di mana $\mathcal{O}_{\text{unsettled}}$ adalah pesanan valid dengan `payment_status IN ('PARTIALLY_PAID', 'UNPAID')`.
  4. **Rasio Pengumpulan Kas (*Collection Rate*):**
     $$\text{Collection Rate (\%)} = \frac{\sum_{o \in \mathcal{O}_{\text{valid}}} \text{paidAmount}_o}{\sum_{o \in \mathcal{O}_{\text{valid}}} \text{totalAmount}_o} \times 100\%$$
  5. **Indikator Pendukung — Ketepatan Pelunasan (*On-Time Final Payment Rate*):**
     $$\text{Ketepatan Pelunasan (\%)} = \frac{\text{COUNT}(\text{FINAL\_PAYMENT dengan } \text{paid\_date} \le \text{event\_date})}{\text{COUNT}(\text{FINAL\_PAYMENT dengan } \text{event\_date} \neq \text{NULL})} \times 100\%$$
* **Filter Khusus:** Hanya menghitung pesanan valid (`order_status` non-`CANCELLED`, non-`DRAFT`). Pesanan `CANCELLED` yang memiliki pembayaran (`DP Hangus`) dilaporkan pada baris catatan terpisah.
* **Satuan / Format:** Persentase 1–2 desimal (`90,13%`) & Rupiah bilangan bulat (`Rp 142.353.000`).

### 7. Distribusi Sentimen Pelanggan (`AI-03`)
* **Deskripsi:** Proporsi ulasan/umpan balik pelanggan dalam **2 kelas sentimen** (`positive` vs `negative`) yang dihasilkan model klasifikasi sentimen `AI-03` dan tersimpan pada tabel `Feedback`.
* **Formula Matematis:**
  $$\text{Persentase Positif (\%)} = \frac{\text{COUNT}(\text{sentiment} = \text{'positive'})}{\text{COUNT}(\text{sentiment} \in \{\text{'positive'}, \text{'negative'}\})} \times 100\%$$
  $$\text{Persentase Negatif (\%)} = 100\% - \text{Persentase Positif (\%)}$$
* **Filter Khusus:** Wajib memisahkan `Feedback.isSynthetic = false` vs `Feedback.isSynthetic = true`. Apabila data ulasan primer belum tersedia dan dasbor menampilkan data evaluasi sintetis (`DS-03`), kartu KPI wajib menyertakan badge **`Data Simulasi (is_synthetic = true)`**.
* **Satuan / Format:** Persentase 1 desimal + jumlah sampel (contoh: `84,0% Positif (n=200, Simulasi)`).

### 8. Estimasi Kebutuhan Bahan Baku dari Forecasting (`DS-05` + `FS-04`)
* **Deskripsi:** Proyeksi kebutuhan setiap bahan baku untuk horizon $H \in \{1, \dots, 30\}$ hari ke depan dengan menggabungkan keluaran prediksi porsi per menu dari `POST /api/v1/ml/forecast/demand` (`DS-05`) dan takaran resep standar per 1 porsi dari service kalkulator bahan (`FS-04`).
* **Formula Matematis:**
  $$\text{Kebutuhan Dasar}(i, H) = \sum_{m \in \mathcal{M}} \left(\hat{P}_{m, H} \times q_{m, i}\right), \quad \text{dengan } \hat{P}_{m, H} = \sum_{t=1}^{H} \max(0, \hat{y}_{m,t})$$
  di mana $\hat{P}_{m,H}$ adalah `totalPredictedPortions` untuk menu $m$ pada horizon $H$, dan $q_{m,i}$ adalah `RecipeItem.quantityPerPortion` bahan $i$ pada menu $m$.
* **Aturan Konversi Satuan Baku (`FS-04` / `DS-03`):**
  * `gram` $\to$ `kg` (bagi `1000`, bila $\ge 1000\text{ gram}$)
  * `ml` $\to$ `liter` (bagi `1000`, bila $\ge 1000\text{ ml}$)
  * `butir`, `lembar`, `siung`, `batang`: tetap pada satuan hitung dasar (atau konversi `shoppingUnit` sesuai `Ingredient.conversionFactor`).
* **Filter & Guardrail Khusus:**
  * Wajib meneruskan `warnings` untuk setiap menu yang terprediksi $\hat{P}_{m,H} > 0$ namun belum memiliki resep di `RecipeItem` (tidak boleh gagal diam-diam atau dianggap 0).
  * Wajib menampilkan `modelName`, `isSyntheticTrained`, dan `dataDisclaimer` bahwa angka adalah **estimasi pendukung perencanaan, bukan jaminan akurasi operasional**.
* **Satuan / Format:** Bilangan desimal wajar + satuan belanja (contoh: `Beras Putih: 52,5 kg`).

---

## 3. Pemetaan Skema `DS-01` (`data/processed/`) ↔ Database `FS-02` ↔ API `FS-08`

| Konsep KPI | Dataset Bersih `DS-01` (`data/processed/`) | Database PostgreSQL `FS-02` (`schema.prisma`) | Catatan Penyelarasan |
| :--- | :--- | :--- | :--- |
| ID Pesanan | `orders_clean.order_ref_id` (`ORD-001`..`ORD-900`) | `Order.id` / `Order.orderNumber` | 1-to-1 dengan `order_items_clean.order_ref_id` & `payments_clean.order_id` |
| Tanggal Acara (Default Filter) | `orders_clean.event_date` (`YYYY-MM-DD`, nullable) | `Order.eventDate` | 7 baris `DS-01` bertanda `is_event_date_missing = TRUE` |
| Tanggal Pesan | `orders_clean.order_date` (`YYYY-MM-DD`) | `Order.createdAt` | Selalu non-null |
| Status Pesanan | `orders_clean.order_status` (`CONFIRMED`/`CANCELLED`) | `Order.status` (`OrderStatus`) | Valid di DB: `CONFIRMED`, `IN_PREPARATION`, `READY`, `DELIVERED` |
| Status Pembayaran | `orders_clean.payment_status` (`UNPAID`/`PARTIALLY_PAID`/`PAID`) | `Invoice.paymentStatus` (`PaymentStatus`) | 100% enum identik (`0 UNKNOWN`) |
| Porsi | `orders_clean.portions` / `order_items_clean.portions` | `OrderItem.portion` | Satuan baku `box`, selalu `> 0` |
| Nilai Tagihan | `total_price` (menu) / `gross_total_price` (menu + add-on) | `Order.totalAmount` / `Invoice.totalAmount` | Selaraskan apakah add-on tercatat sebagai `OrderItem` atau terpisah |
| Pembayaran Aktual | `payments_clean.amount` (`payment_type`: `DOWN_PAYMENT`/`FINAL_PAYMENT`) | `Payment.amount` (`Payment.paymentType`) | 0 *orphan payments* di `DS-01` (`1.445` baris valid) |
| Penanda Data Sintetis | `is_synthetic` (`False` pada 100% `data/processed/`) | `Order.isSynthetic`, `Feedback.isSynthetic` | Default filter KPI: `false` |

---

## 4. Angka Baseline Verifikasi EDA (`DS-02` — Golden Numbers untuk Audit `DS-06`)

Hasil perhitungan independen Python pada `notebooks/02_eda_business_questions.ipynb` untuk seluruh periode dataset primer `DS-01` (`order_date`: `2025-02-03` s.d. `2026-11-25`; `is_synthetic = FALSE`; `order_status = 'CONFIRMED'`):

| KPI | Nilai Baseline Terverifikasi (`DS-02`) | Catatan Audit |
| :--- | :--- | :--- |
| **1. Total Pesanan** | `841 Pesanan` | Mengecualikan `42` order `CANCELLED` dari `883` `orders_clean` |
| **2. Total Porsi** | `77.815 Box` | Tanpa 2 kandidat typo 10x (`ORD-743`, `ORD-801`): `76.315 Box` |
| **3a. Total Omzet Menu (`total_price`)** | `Rp 2.166.670.000` | Subtotal 10 menu baku (tarif historis 2025 vs 2026) |
| **3b. Total Omzet Bruto (`gross_total_price`)** | `Rp 2.309.335.000` | Termasuk `addons_subtotal` sebesar `Rp 142.665.000` (`364` order) |
| **3c. Total Kas Masuk Aktual (`payments_clean`)** | `Rp 2.095.880.000` | `1.431` transaksi bayar `CONFIRMED` (`DP Hangus` `CANCELLED`: `Rp 19.912.000` terpisah) |
| **4. Rata-rata Porsi per Pesanan** | `92,53 Box` *(Median: `75,0 Box`)* | Tanpa 2 kandidat typo 10x: Mean `90,96 Box` *(Median tetap `75,0 Box`)* |
| **5a. Menu Terfavorit — Order Count** | `Paket Nasi Box Ayam Goreng Lengkuas` (`240 Order`) | Diikuti Ayam Bakar Madu (`204`), Rendang Daging Sapi (`188`) |
| **5b. Menu Terfavorit — Portion Volume** | `Paket Nasi Box Ayam Goreng Lengkuas` (`13.250 Box` / `17,03%`) | Top Omzet Menu: `Rendang Daging Sapi` (`Rp 380.780.000` / `17,57%`) |
| **6a. Rasio Pelunasan Order (`PAID`)** | `90,13%` (`758 / 841` order) | `PARTIALLY_PAID`: `60` (`7,13%`), `UNPAID`: `23` (`2,73%`), `UNKNOWN`: `0` |
| **6b. Sisa Piutang Bruto & Collection Rate** | `Rp 142.353.000` (`83` order) \| Collection Rate: `90,76%` | Selisih diskon/typo pada `PAID` (`174` order): `Rp 71.102.000` |
| **6c. Ketepatan Pelunasan (`FINAL_PAYMENT`)** | `50,20%` tepat waktu (`377 / 751` `<= event_date`) | `374 / 751` (`49,80%`) terlambat dilunasi setelah tanggal acara |
| **7. Distribusi Sentimen (`AI-03`)** | *(Dinamis dari `Feedback` / `data/synthetic/sentiment_dataset.csv`)* | Wajib badge `is_synthetic = true` bila memakai data simulasi |
| **8. Estimasi Bahan Baku Forecasting (`DS-05`)** | *(Dinamis dari `DS-05` × resep `FS-04`)* | Wajib tampilkan `modelName`, `isSyntheticTrained`, dan `dataDisclaimer` |

---

## 5. Item Menunggu Konfirmasi & Lembar Persetujuan (Sign-Off Pra-M3)

Sebelum status dokumen diubah dari `[DRAFT]` menjadi `LOCKED`, mohon konfirmasi atas 3 keputusan berikut:

1. **`[Perlu Konfirmasi Tim — DS-02 / FS-08 / AI-06]` Basis KPI #3 (Total Omzet / Revenue):** Menyetujui penggunaan **`Order.totalAmount`** (pesanan valid non-`DRAFT`, non-`CANCELLED`) sebagai angka utama kartu "Total Omzet" dan **`SUM(Payment.amount)`** sebagai metrik pendamping "Kas Masuk Aktual" pada panel pembayaran/piutang.
2. **`[Perlu Konfirmasi Tim — DS-02 / FS-08]` Acuan Tanggal Default:** Menyetujui **`event_date` (`Order.eventDate`)** sebagai filter periode default dasbor (serta opsi filter sekunder `paid_date` bila dibutuhkan pada laporan kas).
3. **`[Menunggu Konfirmasi PIC]` Klarifikasi Outlier & Daftar KPI Utama:** Konfirmasi status riil 2 transaksi kandidat typo 10x (`ORD-743` 1.000 box & `ORD-801` 500 box) serta persetujuan 8 metrik utama yang ditampilkan di dasbor web.

| Peran / Issue | Penanggung Jawab | Status | Tanggal Persetujuan | Catatan |
| :--- | :--- | :--- | :--- | :--- |
| **Data Science (`DS-02`)** | Chaviela Nazwa Syaqiba | `[Menunggu Review]` | - | Penyusun kontrak & baseline EDA |
| **Full-Stack (`FS-08`)** | Haidar Habibi Al Farisi | `[Menunggu Persetujuan]` | - | Implementasi `/api/v1/analytics/overview` |
| **AI Engineering (`AI-06`)** | Tim AI Engineering | `[Menunggu Persetujuan]` | - | Konsumsi agregat KPI ke narasi insight |
| **Mitra / PIC UMKM** | Pengelola Catering Si Kembar | `[Menunggu Konfirmasi PIC]` | - | Konfirmasi kewajaran KPI & outlier |
