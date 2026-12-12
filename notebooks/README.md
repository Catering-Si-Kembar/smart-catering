# Ruang Kerja Eksperimen (`notebooks/`)

Ruang kerja notebook untuk tim Data Science dan Gen AI:

- [`01_data_wrangling.ipynb`](01_data_wrangling.ipynb) (`DS-01`) — Inventarisasi 9 tabel mentah lokal (`data/raw/`), validasi kontrak skema Prisma 7 / PostgreSQL 17 (CUID 25 karakter, ISO-8601 UTC, telepon `+62`, `eventTime` `HH:mm`, relasi `payments.invoiceId -> invoices.id`, enum resmi `OrderStatus`/`PaymentStatus`/`PaymentType`, `minDpPercentage = 0.60`, `dueDate` H-1, `baseUnit ∈ {gram, ml, butir, lembar}`), anonimisasi PII (`CUST_001`..`CUST_025`, `delivery_city`), audit privasi (0 PII), dan ekspor 8 dataset bersih ke `data/processed/` (saat ini 100% berlabel `is_synthetic = True`).
- [`02_eda_business_questions.ipynb`](02_eda_business_questions.ipynb) (`DS-02`) — Eksplorasi Data (EDA) atas 5 pertanyaan bisnis (menu favorit, jumlah porsi, waktu ramai & puncak Syawal 1447 H, kepatuhan pembayaran vs `dueDate` H-1 & DP 60%, serta bahan baku dipisah per dimensi satuan `gram -> kg` vs `ml -> liter` vs `butir`/`lembar`), ekspor 5 grafik ke `reports/figures/`, validasi silang raw vs bersih (`0` selisih), dan baseline KPI untuk [`data/dictionary/kpi_definitions.md`](../data/dictionary/kpi_definitions.md).
- [`04_relevance_classification.ipynb`](04_relevance_classification.ipynb) (`AI-02`) — Pelatihan dan evaluasi model klasifikasi relevansi 2 kelas (`relevant` vs `out_of_domain`) pada `data/synthetic/relevance_dataset.csv`.
- [`05_sentiment_analysis.ipynb`](05_sentiment_analysis.ipynb) (`AI-03`) — Pelatihan dan evaluasi model analisis sentimen 2 kelas (`positive` vs `negative`) pada `data/synthetic/sentiment_dataset.csv`.

**Aturan Git:** Direktori `.ipynb_checkpoints/` diabaikan oleh `.gitignore`.
