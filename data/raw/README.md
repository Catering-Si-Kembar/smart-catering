# Data Mentah (`data/raw`)

Tempat menyimpan ekspor basis data mentah lokal (9 tabel CSV bergaya Prisma/`FS-02`: `customers.csv`, `orders.csv`, `order_items.csv`, `invoices.csv`, `payments.csv`, `feedbacks.csv`, `menus.csv`, `ingredients.csv`, `recipe_items.csv`) sebelum diproses dan dianonimkan oleh [`notebooks/01_data_wrangling.ipynb`](../../notebooks/01_data_wrangling.ipynb).

- **Status data saat ini:** Ekspor sumber terbaru bertanda `isSynthetic = true` (data uji/simulasi, bukan transaksi riil UMKM). Data primer riil Catering Si Kembar tetap `[Menunggu Konfirmasi PIC]`.
- **Aturan Git & Privasi:** Seluruh berkas data di dalam direktori ini diabaikan oleh `.gitignore` kecuali `README.md`, sehingga data mentah maupun kolom PII (`name`, `phone`, `address`, `customerName`) dan data sensitif lain tidak pernah masuk ke repositori Git.
