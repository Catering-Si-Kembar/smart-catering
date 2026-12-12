# Dataset Sintetis (`data/synthetic`)

Tempat menyimpan skrip pembangkitan dan paket dataset sintetis berlabel `is_synthetic = true`:

- [`generate_synthetic_orders.py`](generate_synthetic_orders.py) — Generator deterministik (`RANDOM_SEED = 42`) yang membangkitkan 9 tabel relasional **100% patuh skema Prisma 7 / PostgreSQL 17 (`packages/db/prisma/schema.prisma`)** ke `data/raw/` (`25` pelanggan fiktif, `14` menu `Nasi Box`, `18` bahan baku dengan `baseUnit ∈ {gram, ml, butir, lembar}` & `shoppingUnit ∈ {kg, liter, pack}`, `104` baris resep, `125` pesanan sepanjang Januari–November 2026 dengan puncak acara bulan Syawal 1447 H pada `27 Maret – 19 April 2026` sebanyak `37/125` pesanan [`29,6%`] mulai seminggu setelah Idul Fitri, `180` item pesanan, `125` invoice dengan `minDpPercentage = 0.60` & `dueDate` H-1, `222` pembayaran berelasi `payments.invoiceId -> invoices.id`, dan `101` ulasan berkolom `sentiment` & `createdAt` saja; 100% `isSynthetic = true`, CUID 25 karakter, ISO-8601 UTC). Jalankan `python data/synthetic/generate_synthetic_orders.py` sebelum mengeksekusi `notebooks/01_data_wrangling.ipynb`.
- [`relevance_dataset.csv`](relevance_dataset.csv) — Dataset klasifikasi relevansi 2 kelas (`relevant` vs `out_of_domain`, `481` baris: `384` train / `97` test, `0` overlap, `is_synthetic = true`) untuk `AI-02`.
- [`sentiment_dataset.csv`](sentiment_dataset.csv) — Dataset analisis sentimen 2 kelas (`positive` vs `negative`, `420` baris: `336` train / `84` test, `0` overlap, `is_synthetic = true`) untuk `AI-03`.

**Persyaratan:** Setiap dataset sintetis wajib menyertakan kolom/penanda `is_synthetic = true`, dokumentasi metode pembangkitan, dan pemisahan tegas dari data operasional nyata.
