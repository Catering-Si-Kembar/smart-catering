# Dataset Sintetis (`data/synthetic`)

Tempat menyimpan skrip pembangkitan cadangan dan paket dataset sintetis berlabel `is_synthetic = true`:

- [`relevance_dataset.csv`](relevance_dataset.csv) — Dataset klasifikasi relevansi 2 kelas (`relevant` vs `out_of_domain`, `481` baris: `384` train / `97` test, `0` overlap, `is_synthetic = true`) untuk `AI-02`.
- [`sentiment_dataset.csv`](sentiment_dataset.csv) — Dataset analisis sentimen 2 kelas (`positive` vs `negative`, `420` baris: `336` train / `84` test, `0` overlap, `is_synthetic = true`) untuk `AI-03`.
- [`generate_synthetic_orders.py`](generate_synthetic_orders.py) — Skrip generator cadangan deterministik (`RANDOM_SEED = 42`) apabila dibutuhkan pembangkitan data simulasi bervolume besar secara terpisah (bukan sumber utama snapshot `data/raw/` saat ini yang berisi `20` pesanan / `10` pelanggan / `18` ulasan).
- [`generate_synthetic_data.py`](generate_synthetic_data.py) — Generator awal deterministik (`SEED = 42`) untuk pembangkitan contoh data pesanan, relevansi 2 kelas, dan sentimen 2 kelas berlabel `is_synthetic = True`.

**Persyaratan:** Setiap dataset sintetis wajib menyertakan kolom/penanda `is_synthetic = true`, dokumentasi metode pembangkitan, dan pemisahan tegas dari data operasional nyata.
