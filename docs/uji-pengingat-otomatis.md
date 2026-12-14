# Uji Pengingat Otomatis: Anti-Duplikasi, Retry & RBAC (`FS-09` / `OPS-09`)

Dokumen ini mencatat hasil uji lokal modul pengingat otomatis (`apps/api/src/modules/reminders` + `apps/worker`) dan langkah untuk mengulanginya di server staging Proxmox CT 103 (#78).

## Ringkasan (13 Desember 2026, lokal)

| Kriteria (#9 / #78)                                                                 | Hasil lokal                                                                      |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Worker dijalankan 2 kali berturut-turut pada tanggal yang sama → 0 notifikasi ganda | ✅ Run kedua `sent: 0`, `skippedAlreadySent: 6`; total baris = jumlah kunci unik |
| Satu kanal mati → `FAILED` tercatat, kanal lain tetap jalan                         | ✅ WhatsApp `FAILED`, in-app tetap `SENT`                                        |
| Retry manual `ADMIN` mengirim ulang yang gagal tanpa mengulang yang sudah `SENT`    | ✅ `retriedSent: 6`, baris in-app dan `sentAt`-nya tidak berubah                 |
| WhatsApp hanya ke nomor staf terdaftar                                              | ✅ Hanya 2 nomor terdaftar yang menerima pesan                                   |
| Ringkasan keuangan dan pengingat tagihan hanya untuk `ADMIN`                        | ✅ Staf hanya menerima H-1 dan saran belanja                                     |
| `STAFF` tidak bisa memicu pengingat                                                 | ✅ `403`; tanpa token `401`                                                      |
| Uji yang sama di CT 103                                                             | ⏳ Menunggu sesi bersama tim DevOps (#78)                                        |

Satu temuan: [dua worker yang berjalan bersamaan bisa mengirim ulang notifikasi yang masih `PENDING`](#3-temuan-worker-bersamaan-dapat-mengirim-ulang-notifikasi-pending). Perbaikannya ada di PR #93.

## 1. Lingkungan uji lokal

- Kode: branch `dev` pada 13 Desember 2026.
- Database PostgreSQL 17 sementara (migrasi + seed). Tabel `notification_logs` dikosongkan sebelum uji, dan database dihapus setelah uji.
- API pada port terpisah dengan secret internal khusus uji.
- **WAHA:** awalnya diarahkan ke port yang tidak aktif untuk mensimulasikan WAHA mati, lalu diganti server tiruan lokal yang hanya mencatat nomor tujuan. **Tidak ada pesan WhatsApp sungguhan yang terkirim.**
- **Email:** sengaja tidak dikonfigurasi (`SMTP_HOST` kosong), sehingga tercatat sebagai `skippedUnconfigured`. Tidak ada email yang terkirim.
- Worker dijalankan dengan `node --import tsx apps/worker/src/process-due.ts --reference-date 2026-12-13`.
- Data uji: satu pesanan 100 porsi untuk 14 Desember 2026 (H-1) dengan invoice belum lunas. Akun seed: 1 `ADMIN` dan 1 `STAFF`, masing-masing dengan nomor WhatsApp terdaftar.

## 2. Hasil

### 2.1 Urutan run dan hitungan

| Run           | Kondisi                                         | `candidates` | `sent` | `retriedSent` | `failed` | `skippedAlreadySent` | `skippedUnconfigured` |
| ------------- | ----------------------------------------------- | -----------: | -----: | ------------: | -------: | -------------------: | --------------------: |
| 1             | Pesanan masih menunggu DP, WAHA mati            |            4 |      2 |             0 |        2 |                    0 |                     2 |
| 2             | DP 60% dicatat (pesanan `CONFIRMED`), WAHA mati |           12 |      4 |             0 |        6 |                    2 |                     4 |
| 3             | **Sama dengan run 2, tanggal sama**             |           12 |  **0** |             0 |        6 |                **6** |                     4 |
| Retry `ADMIN` | WAHA hidup, `retryFailedOnly: true`             |            0 |      0 |         **6** |        0 |                    0 |                     0 |
| 4             | Semua sudah terkirim                            |           12 |  **0** |             0 |        0 |               **12** |                     4 |

Catatan:

- **Run 1:** hanya pengingat tagihan dan ringkasan mingguan (khusus `ADMIN`) yang dibuat. H-1 dan saran belanja **sengaja** hanya untuk pesanan `CONFIRMED`, `IN_PREPARATION`, atau `READY`, jadi pesanan yang belum DP tidak diingatkan.
- **Run 3:** `failed: 6` adalah percobaan ulang WhatsApp yang masih gagal karena WAHA masih mati. Tidak ada baris baru, hanya `retryCount` yang naik.
- **Run 4:** WAHA tiruan tidak menerima pesan apa pun.

### 2.2 Isi `notification_logs` setelah retry

| Jenis                    | Kanal      | Status                 | Jumlah | Penerima            |
| ------------------------ | ---------- | ---------------------- | -----: | ------------------- |
| `H_MINUS_1`              | `IN_APP`   | `SENT`                 |      2 | ADMIN + STAFF       |
| `H_MINUS_1`              | `WHATSAPP` | `SENT` (setelah retry) |      2 | Nomor ADMIN + STAFF |
| `SHOPPING_LIST`          | `IN_APP`   | `SENT`                 |      2 | ADMIN + STAFF       |
| `SHOPPING_LIST`          | `WHATSAPP` | `SENT` (setelah retry) |      2 | Nomor ADMIN + STAFF |
| `DP_REMINDER`            | `IN_APP`   | `SENT`                 |      1 | ADMIN saja          |
| `DP_REMINDER`            | `WHATSAPP` | `SENT` (setelah retry) |      1 | Nomor ADMIN saja    |
| `WEEKLY_FINANCE_SUMMARY` | `IN_APP`   | `SENT`                 |      1 | ADMIN saja          |
| `WEEKLY_FINANCE_SUMMARY` | `WHATSAPP` | `SENT` (setelah retry) |      1 | Nomor ADMIN saja    |

WAHA tiruan menerima tepat **6 pesan**: 4 ke nomor ADMIN dan 2 ke nomor STAFF. Tidak ada nomor lain.

### 2.3 Akses

| Permintaan                                         | Hasil                                                                 |
| -------------------------------------------------- | --------------------------------------------------------------------- |
| `STAFF` → `POST /api/v1/reminders/process-due`     | `403`                                                                 |
| Tanpa token → `POST /api/v1/reminders/process-due` | `401`                                                                 |
| `STAFF` → `GET /api/v1/reminders?channel=WHATSAPP` | `403`                                                                 |
| `STAFF` → `GET /api/v1/reminders`                  | Hanya `H_MINUS_1`, `SHOPPING_LIST`                                    |
| `ADMIN` → `GET /api/v1/reminders`                  | `H_MINUS_1`, `SHOPPING_LIST`, `DP_REMINDER`, `WEEKLY_FINANCE_SUMMARY` |

### 2.4 Opsi CLI worker

Runbook sebelumnya menulis `--date` dan `--type`. Worker menolak keduanya:

```text
{"event":"worker_process_due_failed","error":"Unknown CLI option: --date"}   (exit code 1)
```

Opsi yang benar adalah `--reference-date`, `--types`, `--channels`, `--retry-failed-only`, dan `--dry-run`. Runbook [Deployment VPS](deployment-vps.md#3-ceklis-uji-failover-pra-demo-m4) dan komentar `infra/docker/run-worker-reminders.sh` sudah diperbaiki.

## 3. Temuan: worker bersamaan dapat mengirim ulang notifikasi `PENDING`

**Uji:** dua worker dijalankan **bersamaan** dengan `--reference-date 2026-12-14`, sehingga ada 4 kandidat baru.

| Worker | `sent` | `retriedSent` | `skippedAlreadySent` |
| ------ | -----: | ------------: | -------------------: |
| A      |      4 |             0 |                    0 |
| B      |      0 |         **1** |                    3 |

Tidak ada baris ganda: 16 baris = 16 `idempotencyKey` unik, karena constraint unik bekerja. Tapi worker B **mengirim ulang** satu notifikasi WhatsApp yang baru dibuat A dan masih berstatus `PENDING`. Baris itu tercatat `SENT` dengan `retryCount: 1`. WAHA tiruan tetap hanya menerima 1 pesan untuk notifikasi tersebut, karena client WAHA menyimpan cache idempotensi **di memori proses API**.

**Penyebab:** di `RemindersService.processDueReminders`, log yang sudah ada dengan status selain `SENT` (termasuk `PENDING` milik run lain yang sedang berjalan) dianggap bisa dicoba ulang dan langsung dikirim lagi.

**Risiko:**

- Saat ini rendah, karena wrapper cron memakai `flock` sehingga run tidak menumpuk, API hanya satu instance, dan ada cache idempotensi di memori.
- Duplikat WhatsApp bisa terjadi kalau dua run berjalan bersamaan **dan** API di-restart di antara keduanya (cache hilang), ada lebih dari satu instance API, atau keduanya mengirim di milidetik yang sama sebelum cache terisi.
- Retry manual `ADMIN` lewat endpoint tidak melewati `flock`, jadi bisa bertabrakan dengan cron yang sedang berjalan.

**Perbaikan (PR #93):** sebelum mengirim ulang, log diklaim secara atomik dengan compare-and-set pada `(id, status, updatedAt)`. Log `PENDING` yang lebih muda dari 10 menit dilewati, sedangkan yang lebih tua bisa diambil alih untuk memulihkan run yang crash. Diuji ulang di PostgreSQL dengan WAHA tiruan berjeda 300 ms:

| Skenario                              | Sebelum                   | Sesudah                                      |
| ------------------------------------- | ------------------------- | -------------------------------------------- |
| 2 worker bersamaan, tanggal baru      | Worker B `retriedSent: 1` | `retriedSent: 0` di kedua worker             |
| 2 retry bersamaan atas 6 log `FAILED` | Keduanya bisa mengirim    | Dibagi 3:3, tiap pesan terkirim tepat sekali |

## 4. Mengulang uji di CT 103 (#78)

Jalankan bersama tim DevOps setelah stack staging aktif (#50). **Gunakan hanya nomor WhatsApp staf yang sudah disetujui PIC.**

**Persiapan:** buat satu pesanan untuk **besok** (WIB), catat DP 60% supaya statusnya `CONFIRMED`, dan biarkan sisa tagihan belum lunas.

```sh
cd /opt/smart-catering/smart-catering
REF=$(TZ=Asia/Jakarta date +%F)

# 1. Anti-duplikasi: dua kali berturut-turut, tanggal sama
bash infra/docker/run-worker-reminders.sh --reference-date "$REF"
bash infra/docker/run-worker-reminders.sh --reference-date "$REF"   # harus sent: 0

# 2. Kegagalan kanal: hentikan WAHA, jalankan worker, nyalakan lagi
docker compose --env-file .env -f infra/docker/compose.vps.yaml --profile waha stop waha
bash infra/docker/run-worker-reminders.sh --reference-date "$REF"   # WHATSAPP -> FAILED
docker compose --env-file .env -f infra/docker/compose.vps.yaml --profile waha start waha

# 3. Retry manual (setara dengan tombol/endpoint ADMIN)
bash infra/docker/run-worker-reminders.sh --retry-failed-only
```

**Query verifikasi** (jalankan lewat `psql` di container `postgres`):

```sql
-- Ringkasan per jenis, kanal, dan status
SELECT type, channel, status, "retryCount", count(*)
FROM notification_logs
GROUP BY 1, 2, 3, 4
ORDER BY 1, 2;

-- Harus 0 baris: pesan yang sama tercatat lebih dari sekali
SELECT type, channel, recipient, title, count(*)
FROM notification_logs
GROUP BY 1, 2, 3, 4
HAVING count(*) > 1;

-- Penerima WhatsApp harus semuanya nomor staf terdaftar
SELECT DISTINCT n.recipient, u.username IS NOT NULL AS terdaftar
FROM notification_logs n
LEFT JOIN users u ON regexp_replace(u."whatsappNumber", '\D', '', 'g') = regexp_replace(n.recipient, '\D', '', 'g')
WHERE n.channel = 'WHATSAPP';
```

Tempel output setiap langkah dan hasil query ke Spreadsheet pengujian bersama, lalu centang ceklis di #78.
