# Uji berulang konsultasi pesanan 75 box

**Diperbarui:** 19 Desember 2026 · **Status:** gagal di produksi (1 dari 7 jawaban utuh). Penyebab sudah ditemukan dan perbaikannya menunggu review.

## 1. Tujuan dan cara uji

Pelanggan yang bertanya "Mau pesan 75 nasi box untuk hari Sabtu, bisa?" harus selalu mendapat jawaban utuh, bukan fallback dan bukan jawaban yang terpotong.

- **Pesan:** kalimat utama dikirim 6 kali, ditambah 1 variasi: "Kak, saya mau pesan 75 nasi box buat Sabtu ini, bisa dibantu?"
- **Cara kirim:** satu sesi `GUEST` baru per pesan lewat endpoint chatbot publik `POST /api/v1/chat/external/messages` di `https://cateringsikembar.web.id`, dengan jeda 6 detik antarpesan.
- **Kode yang berjalan:** sama dengan `82e3494`.
- **Lulus:** status `completed` dan jawabannya utuh, tidak berhenti di tengah kalimat atau tabel.

Hasil 18 Desember yang dikutip di Project Brief (3 dari 7 dijawab) tidak punya data mentah di repo, jadi dokumen ini memakai uji 19 Desember.

## 2. Hasil di produksi, 19 Desember 2026

Data mentah: [`results/uji-berulang-75-box-produksi-2026-12-19.json`](results/uji-berulang-75-box-produksi-2026-12-19.json).

|  No | Waktu (WIB) | Pesan   | Status      |  Latensi | Panjang jawaban (karakter) | Catatan                                                                              | Hasil  |
| --: | ----------- | ------- | ----------- | -------: | -------------------------: | ------------------------------------------------------------------------------------ | :----: |
|   1 | 22:21:22    | utama   | `fallback`  |  9,5 dtk |                        191 | Fallback; tidak ada jawaban                                                          | `fail` |
|   2 | 22:21:42    | utama   | `completed` | 13,4 dtk |                        111 | Terpotong setelah 111 karakter ("…perlu saya sampaikan satu hal")                    | `fail` |
|   3 | 22:21:56    | utama   | `completed` |  8,2 dtk |                        495 | Terpotong di baris judul tabel menu                                                  | `fail` |
|   4 | 22:22:18    | utama   | `completed` | 16,2 dtk |                        921 | Utuh: minimal 20 box, H-3, perkiraan biaya 75 porsi, lalu bertanya tanggal dan paket | `pass` |
|   5 | 22:22:33    | utama   | `completed` |  8,9 dtk |                        729 | Terpotong di tengah tabel menu                                                       | `fail` |
|   6 | 22:22:49    | utama   | `fallback`  |  9,8 dtk |                        191 | Fallback; tidak ada jawaban                                                          | `fail` |
|   7 | 22:23:03    | variasi | `completed` |  7,9 dtk |                        643 | Terpotong di tengah tabel menu                                                       | `fail` |

**Ringkasan: 1 dari 7 jawaban utuh, 4 dari 7 terpotong, 2 dari 7 fallback.** Status `completed` (5 dari 7) tidak berarti jawabannya lengkap.

## 3. Penyebab

Model chatbot (`deepseek-flash`) adalah model reasoning: penalaran yang tidak terlihat ikut dihitung dalam `max_tokens`. Pada profil `auto`, batas jawaban pelanggan (`external_reply`) hanya 512 token. Saat model memakai sebagian besar jatah itu untuk bernalar, jawabannya terpotong. Saat seluruh jatah habis, jawabannya kosong dan agen mencatat `LLM provider hit the output token limit before writing a reply.` lalu membalas fallback. Ini menjelaskan fallback yang lebih cepat dari batas waktu 15 detik (9,5 dan 9,8 detik di atas).

Pengaturan profil di CT 104 tidak terlihat dari luar. Bahwa produksi memakai `auto` disimpulkan dari gejalanya: jawaban berhenti di 111–921 karakter dalam 8–16 detik. Itu hanya cocok dengan batas ratusan token. Tanpa `max_tokens`, penyedia mengizinkan sekitar 4.096 token, yang butuh sekitar 40 detik untuk ditulis.

Bukti dari pemanggilan langsung ke penyedia LLM dengan `max_tokens=512`: seluruh 512 token terpakai untuk penalaran, `finish_reason=length`, dan isi jawaban kosong. Parameter `reasoning_effort` dan `thinking` tidak mengurangi penalaran di penyedia ini.

## 4. Reproduksi lokal dan perbaikan

Skenario yang sama dijalankan dengan harness agen dan LLM asli, memakai data alat seperti di produksi: 14 menu katalog + 5 menu demo, potongan `faq.md`, `menus.md`, `payment_policy.md`, dan estimasi 75 porsi. Pengaturannya prompt `2.0.0` dengan profil `auto`.

| Pengaturan                                    | Percobaan | Jawaban utuh |                         Fallback | Terpotong | Latensi (min–median–maks) |
| --------------------------------------------- | --------: | -----------: | -------------------------------: | --------: | ------------------------- |
| Sekarang: batas 512 token, batas waktu 15 dtk |         7 |            0 | 6 (5 batas token, 1 batas waktu) |         1 | 6,2–9,7–15,0 dtk          |
| Tambahan 1024 token, batas waktu 15 dtk       |         7 |            4 |                  3 (batas waktu) |         0 | 11,5–14,7–15,0 dtk        |
| Tambahan 1024 token, batas waktu 25 dtk       |        10 |       **10** |                                0 |         0 | 6,9–14,9–22,0 dtk         |

Perbaikan yang disiapkan:

1. Pengaturan baru `AI_V2_REASONING_HEADROOM_TOKENS` (default `1024`) yang ditambahkan ke batas token setiap profil `auto`, di branch `fix/ai-v2-reasoning-token-headroom`.
2. `RAG_TIMEOUT_SECONDS=25` di `.env` CT 104. Nilai ini masih di bawah batas 30 detik Express (`CHAT_AI_TIMEOUT_MS`), jadi Express tidak memutus lebih dulu dengan 504.

## 5. Langkah berikutnya

Setelah perbaikan di-merge dan di-deploy, uji 7 pesan yang sama di produksi diulang dan hasilnya ditambahkan sebagai bagian baru di dokumen ini.
