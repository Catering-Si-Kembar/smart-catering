# 02 — Intent taxonomy, annotation & router

## Kelas model V2

| Label                 | Definisi                                                                                 | Route               |
| --------------------- | ---------------------------------------------------------------------------------------- | ------------------- |
| `product_inquiry`     | Informasi menu, harga satuan, paket, bahan, minimum order umum                           | `knowledge_agent`   |
| `transaction`         | Konsultasi/mengubah pesanan, estimasi total, status order, invoice, DP/pelunasan         | `transaction_agent` |
| `complaint`           | Melaporkan masalah produk/layanan/pembayaran yang dialami, tindak lanjut keluhan sendiri | `complaint_agent`   |
| `business_operations` | Jadwal produksi, omzet, KPI, forecasting, SOP internal, agregasi/manajemen keluhan       | `operations_agent`  |
| `other`               | Sapaan, terima kasih, kontak/profil dan bantuan umum terkait usaha                       | `general_handler`   |
| `out_of_domain`       | Di luar konteks usaha, termasuk keluhan/transaksi di domain lain                         | `rejection_handler` |

Single-label untuk MVP. `clarification` dan `access_denied` adalah keputusan router, bukan kelas training. `audience` bukan label intent, bukan fitur ML, dan bukan otorisasi.

## Annotation guideline & boundary examples

| Pesan                                                | Label               | Alasan                                                                            |
| ---------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------- |
| Ada ayam lengkuas? Harga per box?                    | product_inquiry     | Katalog umum                                                                      |
| Kalau 150 box paket itu totalnya berapa?             | transaction         | Estimasi order spesifik                                                           |
| DP saya sudah masuk belum?                           | transaction         | Pengecekan biasa                                                                  |
| Saya sudah transfer tapi tagihan masih belum berubah | complaint           | Melaporkan masalah transaksi                                                      |
| Makanannya enak, tapi kemarin datang terlambat       | complaint           | Intent masalah meski sentimen campuran                                            |
| Ada keluhan pelanggan apa saja minggu ini?           | business_operations | Agregasi/manajemen internal                                                       |
| Berapa omzet bulan ini? (dari pelanggan)             | business_operations | Intent tetap sama; router menolak akses                                           |
| Terima kasih ya                                      | other               | Penutup                                                                           |
| Motor saya terlambat diservis                        | out_of_domain       | Keluhan bukan katering                                                            |
| Iya, yang tadi 100                                   | bergantung konteks  | Jangan paksa label tanpa konteks; jika tidak tersedia gunakan other/clarification |

Label berdasarkan tujuan komunikasi, bukan keyword tunggal. Negasi harus dipertahankan. Untuk pesan multi-intent, annotator pilih tujuan utama dengan alasan; jika tidak ada yang dominan, tag `ambiguous` sebagai metadata evaluasi dan arahkan ke klarifikasi. Jangan mengubah gold label berdasarkan role, prediksi model, atau hasil routing. Dokumentasikan disagreement dan adjudication manusia. Untuk contoh follow-up, simpan turn sebelumnya dan label tujuan yang dapat disimpulkan; jangan membuat label spesifik untuk teks kosong konteks.

## Router contract

`predict_intent(text) -> label, confidence, top_candidates, model_version` menggunakan artifact ML yang dipilih. `resolve_context` menambahkan konteks terbatas dari state yang diverifikasi; tidak memakai output lama sebagai instruksi. `route(prediction, trusted_context, workflow_state)` menghasilkan `agent_id|handler`, alasan, allowed skills/tools yang diturunkan server, dan trace. Threshold dan top-1/top-2 margin dipilih lewat validation; per kelas jika cukup data. Jangan membuat angka 0,6 lama otomatis berlaku pada multiclass. Confidence bukan probabilitas kebenaran absolut.

```python
# Pseudocode konseptual, bukan API aktual.
ctx = resolve_trusted_context(request)
if not input_policy_allows(request, ctx):
    return safe_rejection()
pred = model.predict_intent(contextual_text(request.message, ctx))
if is_valid_pending_workflow_followup(request.message, ctx):
    route = resolve_active_workflow(pred, ctx)  # trace override & explicit topic switch
elif uncertain(pred):
    route = "clarification"
else:
    route = INTENT_TO_ROUTE[pred.label]
if not policy.allows_route(ctx, route):
    return access_denied()
return run_route(route, ctx, pred)
```

Pada follow-up, jangan membiarkan session lama melewati permission check atau OOD/guardrail. User dapat mengubah topik. Low confidence, multi-intent atau classifier error menghasilkan pertanyaan klarifikasi/retry yang relevan; tidak otomatis mengakses agent sensitif. Route OOD high-confidence menolak secara sopan tanpa tools operasional. General handler bisa deterministik dan tidak membutuhkan LLM call. Jika classifier V2 gagal dimuat, fail safe atau rollback ke V1 read-only dengan scope yang sama dan bukti akses; bukan bypass unrestricted agent.

## Evaluasi routing

Pisahkan evaluasi klasifikasi raw model, contextual resolution, routing akhir dan authorization. Log intent prediction, confidence, keputusan, override reason, model version dan tool/skill policy ID secara minim PII. Uji 6 kelas, pergantian topik, multi-intent, short follow-up, OOD yang menyerupai domain, akses internal dari external, role berubah antar turn, sesi terpisah. Untuk checklist, dokumentasikan set minimal 10 OOD dengan prediksi, route, respons dan hasil aktual. Lihat `10-testing-evaluation.md`.
