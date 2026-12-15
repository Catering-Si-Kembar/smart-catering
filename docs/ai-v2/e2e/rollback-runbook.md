# Runbook rollback AI V2

**Issue:** [#109](https://github.com/Catering-Si-Kembar/smart-catering/issues/109) (M8) · **Disusun:** 15 Desember 2026 · **Diperbarui:** 16 Desember 2026 · **Status:** belum pernah diuji. Semua hasil `not_run`.

Runbook ini untuk staging CT 104. Tujuannya mematikan V2 tanpa menghapus tiket atau riwayat chat, dan memastikan jalur V1 tetap sehat.

## 1. Status flag di kode saat ini

Diperiksa 16 Desember 2026 pada semua branch `origin`.

| Flag                             | Ada di kode?    | Branch dan lokasi                                                                                        | Default bila kosong | Efek saat `false`                                                        |
| -------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------ |
| `AI_V2_ENABLED`                  | Ya, belum merge | `apps/ai-service/app/config.py` sejak #126; `apps/api` (modul `chat` dan `integrations/waha`) sejak #135 | `false`             | `POST /api/v1/agents/chat` membalas 503, dan Express kembali ke jalur V1 |
| `AI_V2_COMPLAINT_WRITES_ENABLED` | Ya, belum merge | `feat/ai-v2-complaint-ops` (#132): `apps/api/src/modules/complaints/service.ts`                          | **`true`**          | Pembuatan tiket membalas 503; membaca tiket tetap bisa                   |
| `WAHA_EXTERNAL_CHAT_ENABLED`     | Ya, belum merge | `feat/ai-v2-dual-chat` (#135): `apps/api/src/integrations/waha/router.ts`                                | `false`             | Nomor yang tidak terdaftar sebagai staf ditolak tanpa memanggil AI       |

Kode yang membaca ketiga flag belum ada di `ai-v2` maupun `dev`.

Penerusan flag di `infra/docker/compose.vps.yaml` pada `ai-v2` (`cd537d3`):

| Flag                             | Ke `ai-service` | Ke `api`  |
| -------------------------------- | --------------- | --------- |
| `AI_V2_ENABLED`                  | Ada             | **Belum** |
| `AI_V2_COMPLAINT_WRITES_ENABLED` | Tidak perlu     | Ada       |
| `WAHA_EXTERNAL_CHAT_ENABLED`     | Tidak perlu     | **Belum** |

> **Penghalang:** selama dua baris "Belum" itu tidak diperbaiki, Express tetap memakai V1 dan `/tanya` membalas 503 walaupun `.env` sudah diisi. Temuan ini sudah ditulis di review [#135](https://github.com/Catering-Si-Kembar/smart-catering/pull/135).

> **Rollback tidak penuh untuk WhatsApp:** sejak #135, `WAHA_WHITELIST_NUMBERS` tidak dibaca lagi selama `DATABASE_URL` terisi, walaupun semua flag mati. Nomor yang hanya ada di env akan ditolak. Isi `User.whatsappNumber` untuk semua staf sebelum deploy.

## 2. Kapan rollback

- Ada data pelanggan atau data internal yang bocor ke pihak yang tidak berhak.
- Tiket ganda, atau bot mengklaim tiket tersimpan padahal tidak.
- `/api/v1/agents/chat` terus menghasilkan fallback atau galat.

Untuk kebocoran data, langsung ke langkah 3 (matikan seluruh V2), lalu kerjakan langkah lain.

## 3. Sebelum mengubah flag

Jalankan dari root repo di CT 104. Perintah berikut tidak menampilkan isi `.env`.

```sh
DC="docker compose --env-file .env -f infra/docker/compose.vps.yaml"
SNAP="$HOME/ai-v2-rollback-$(date +%Y%m%d-%H%M%S)"
mkdir -m 700 "$SNAP"
git rev-parse HEAD > "$SNAP/commit.txt"
bash scripts/backup-db.sh

snapshot_ids() {
  for table in complaint_tickets chat_sessions chat_logs notification_logs; do
    $DC exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -v ON_ERROR_STOP=1 -c "$1"' _ \
      "SELECT id FROM $table" | LC_ALL=C sort > "$SNAP/$table.$1"
  done
}
snapshot_ids before
wc -l "$SNAP"/*.before
```

Berkas snapshot hanya berisi ID. Hentikan bila jumlah baris `before` nol padahal tabelnya berisi data, karena pemeriksaan di bagian 5 tidak akan berarti. Bila tabel `complaint_tickets` tidak ada, build tersebut belum memuat M5.

Pada tiap langkah, ubah nilai di `.env`, lalu buat ulang container dengan `up -d`. Perintah `restart` tidak membaca ulang `.env`.

## 4. Langkah rollback

Urutan 1 sampai 3 menutup pintu masuk dari luar ke dalam. Berhenti di langkah yang sudah menyelesaikan masalah.

### Langkah 1: tutup chat WhatsApp eksternal

Baru bisa dijalankan setelah #135 merge dan flag diteruskan ke service `api`.

1. Set `WAHA_EXTERNAL_CHAT_ENABLED=false`, lalu jalankan `$DC up -d api`.
2. Kirim pesan dari nomor uji yang tidak terdaftar.
3. Harapan: webhook mencatat `rejected_unregistered` dan AI tidak dipanggil.
4. Kirim pesan dari nomor ADMIN uji yang tersimpan di `User.whatsappNumber`. Harapan: tetap dibalas.

### Langkah 2: matikan penulisan tiket

1. Set `AI_V2_COMPLAINT_WRITES_ENABLED=false`, lalu jalankan `$DC up -d api`.
2. Pastikan nilai sampai ke container: `$DC exec -T api printenv AI_V2_COMPLAINT_WRITES_ENABLED` menampilkan `false`.
3. Jalankan E05 (a) dari [evidence-template.md](evidence-template.md) sampai konfirmasi.
4. Harapan: bot menyatakan keluhan belum bisa disimpan, dan jumlah tiket tidak bertambah.
5. Tanyakan status tiket lama. Harapan: tetap terbaca.

### Langkah 3: matikan seluruh V2

1. Set `AI_V2_ENABLED=false`, lalu jalankan `$DC up -d ai-service api`.
2. Jalankan `SMOKE_AI_V2=1 bash infra/docker/smoke-ai-staging.sh`.
3. Harapan: langkah V1 `[1/5]` sampai `[5/5]` lulus, lalu baris `SKIP: /api/v1/agents/chat is disabled (HTTP 503, AI_V2_ENABLED=false).`
4. Login di Vercel Preview dan kirim satu pertanyaan menu di `/chat`. Harapan: dijawab lewat `/rag/chat`.
5. Buka `/tanya` tanpa login. Harapan: halaman menyatakan layanan belum tersedia, bukan galat mentah.
6. Buka halaman pesanan dan tagihan. Harapan: berjalan normal.

Smoke test melakukan ingest ulang knowledge base tanpa reset. Data PostgreSQL tidak disentuh.

### Langkah 4: kembali ke commit sebelumnya

Hanya bila flag tidak cukup. Catat SHA yang terakhir diketahui sehat.

```sh
DEPLOY_DIR="$PWD" DEPLOY_BRANCH=ai-v2 TARGET_SHA=<sha-sehat> SKIP_MIGRATE=true \
  bash infra/docker/deploy-staging.sh
```

Skrip ini menjalankan `git reset --hard`, jadi pastikan tidak ada perubahan lokal yang perlu disimpan. Migrasi M5 dan M6 hanya menambah tabel, kolom, dan index, jadi tidak perlu dibatalkan.

Push berikutnya ke `ai-v2` yang lulus CI akan men-deploy commit terbaru lagi secara otomatis. Tahan merge ke `ai-v2`, atau nonaktifkan workflow `deploy-staging-aiv2.yml`, sampai penyebabnya diperbaiki.

**Risiko yang harus diuji lebih dulu:** kode sebelum M5 tidak mengenal nilai enum `COMPLAINT_ESCALATION`. Membaca `notification_logs` yang berisi nilai itu mungkin gagal di halaman notifikasi. Ini dugaan dari skema, belum dibuktikan. Utamakan rollback lewat flag.

## 5. Pastikan data tidak hilang

```sh
snapshot_ids after
for table in complaint_tickets chat_sessions chat_logs notification_logs; do
  missing=$(LC_ALL=C comm -23 "$SNAP/$table.before" "$SNAP/$table.after" | wc -l)
  echo "$table: hilang=$missing"
done
```

Harapan: `hilang=0` untuk keempat tabel. Baris baru boleh bertambah. Periksa juga:

- satu tiket uji masih terbaca dengan ringkasan dan status yang sama;
- satu sesi chat lama masih terbuka di `/chat`;
- WhatsApp eskalasi yang belum terkirim ditindaklanjuti manual oleh ADMIN, karena belum ada proses yang mengirimnya (temuan P2 di [evidence-template.md](evidence-template.md)).

## 6. Jangan dilakukan

- `docker compose down -v`, menghapus volume, atau `prisma migrate reset`.
- Menghapus baris tiket, chat, atau notifikasi untuk "membersihkan" hasil rollback.
- Ingest dengan `{"reset": true}` saat rollback, kecuali koleksi memang rusak.

## 7. Menyalakan kembali

Balik urutannya: `AI_V2_ENABLED`, lalu `AI_V2_COMPLAINT_WRITES_ENABLED`, lalu `WAHA_EXTERNAL_CHAT_ENABLED`. Jalankan smoke test dengan `SMOKE_AI_V2=1` setelah langkah pertama. Hasilnya harus `all checks ran`, bukan `SKIPPED`.

## 8. Catatan pelaksanaan uji rollback

| Langkah               | Commit SHA | Waktu (WIB) | Pelaksana | Bukti | Hasil     |
| --------------------- | ---------- | ----------- | --------- | ----- | --------- |
| Snapshot dan backup   |            |             |           |       | `not_run` |
| 1. WhatsApp eksternal |            |             |           |       | `not_run` |
| 2. Penulisan tiket    |            |             |           |       | `not_run` |
| 3. Seluruh V2         |            |             |           |       | `not_run` |
| 4. Commit sebelumnya  |            |             |           |       | `not_run` |
| Pemeriksaan data      |            |             |           |       | `not_run` |
| Menyalakan kembali    |            |             |           |       | `not_run` |
