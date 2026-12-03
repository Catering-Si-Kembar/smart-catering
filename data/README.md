# Ruang Kerja Data (`data/`)

Direktori penyimpanan dataset dan dokumen pengetahuan Smart Catering sesuai pembagian akses dan tata kelola data:

- `raw/` — Data primer UMKM mentah lokal yang diabaikan oleh Git kecuali `README.md` (berisi ekspor Spreadsheet mentah dan tabel berisiko tinggi seperti `employees.csv` yang diblokir dari ekspor).
- `processed/` — Dataset primer UMKM bersih dan teranonimisasi hasil eksekusi reproducible [`notebooks/01_data_wrangling.ipynb`](../notebooks/01_data_wrangling.ipynb) (`orders_clean`, `order_items_clean`, `menus_clean`, `payments_clean`, serta log transformasi & _invalid records_). Seluruh berkas memiliki `is_synthetic = False`, 0 PII riil, 0 data gaji/rekening, enum `PaymentStatus` (`UNPAID`/`PARTIALLY_PAID`/`PAID`) dan `OrderStatus` (`CONFIRMED`/`CANCELLED`) selaras `PRD §4.3` & `FS-02`, serta integritas referensial terverifikasi (`payments_clean.order_id ⊆ orders_clean.order_ref_id`, 0 _orphan payments_).
- `synthetic/` — Dataset sintetis berlabel dengan penanda `is_synthetic`.
- `knowledge/` — Dokumen pengetahuan RAG tervalidasi PIC beserta metadata sumber, tanggal, versi, dan status validasi.
- `dictionary/` — Kamus data untuk tabel transaksi, fitur machine learning, dan dataset analitik.
