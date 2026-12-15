# Dataset Sintetis (`data/synthetic`)

Tempat menyimpan dataset sintetis untuk eksperimen klasifikasi relevansi, forecasting, atau analisis sentimen.

**Persyaratan:** Setiap dataset sintetis wajib menyertakan kolom/penanda `is_synthetic`, dokumentasi metode pembangkitan, dan pemisahan tegas dari data evaluasi nyata agar tidak terjadi kebocoran data.

## `relevance_dataset.csv` (legacy AI-02)

Dataset ini tetap **tidak diubah** agar model V1 `relevance_lr_v1.0` dapat dilatih ulang persis untuk rollback. Untuk V2 (AI-09), barisnya dipetakan ulang ke 6 intent lewat `data/intent/sources/legacy_relabel.csv` (`source=legacy`) dan digabung oleh `scripts/intent_data/build_and_validate.py`. Hash file ini dicatat di `data/intent/raw_manifest.json` dan diperiksa oleh unit test. Dataset intent V2 ada di `data/intent/`.
