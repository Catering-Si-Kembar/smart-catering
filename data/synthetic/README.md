# Dataset Sintetis (`data/synthetic`)

Tempat menyimpan skrip pembangkitan cadangan dan paket dataset sintetis berlabel `is_synthetic = true`:

- [`relevance_dataset.csv`](relevance_dataset.csv) — Dataset klasifikasi relevansi 2 kelas (`relevant` vs `out_of_domain`, `481` baris: `384` train / `97` test, `0` overlap, `is_synthetic = true`) untuk `AI-02`.
- [`sentiment_dataset.csv`](sentiment_dataset.csv) — Dataset analisis sentimen 2 kelas (`positive` vs `negative`, `420` baris: `336` train / `84` test, `0` overlap, `is_synthetic = true`) untuk `AI-03`.
- [`generate_synthetic_orders.py`](generate_synthetic_orders.py) — Skrip generator cadangan deterministik (`RANDOM_SEED = 42`) apabila dibutuhkan pembangkitan data simulasi bervolume besar secara terpisah (bukan sumber utama snapshot `data/raw/` saat ini yang berisi `20` pesanan / `10` pelanggan / `18` ulasan).
- [`generate_synthetic_data.py`](generate_synthetic_data.py) — Generator awal deterministik (`SEED = 42`) untuk pembangkitan contoh data pesanan, relevansi 2 kelas, dan sentimen 2 kelas berlabel `is_synthetic = True`.

**Persyaratan:** Setiap dataset sintetis wajib menyertakan kolom/penanda `is_synthetic`, dokumentasi metode pembangkitan, dan pemisahan tegas dari data operasional dan evaluasi nyata agar tidak terjadi kebocoran data.

## `relevance_dataset.csv` (legacy AI-02)

Dataset ini tetap **tidak diubah** agar model V1 `relevance_lr_v1.0` dapat dilatih ulang persis untuk rollback. Untuk V2 (AI-09), barisnya dipetakan ulang ke 6 intent lewat `data/intent/sources/legacy_relabel.csv` (`source=legacy`) dan digabung oleh `scripts/intent_data/build_and_validate.py`. Hash file ini dicatat di `data/intent/raw_manifest.json` dan diperiksa oleh unit test. Dataset intent V2 ada di `data/intent/`.
