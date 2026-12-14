# 08 — Natural conversational response & LLM optimization

## Target

Respons terasa seperti percakapan customer service yang natural, tetapi jujur sebagai asisten AI. Naturalness tidak boleh menurunkan grounding, kebijakan, otorisasi atau kebenaran status. Bedakan prompt/persona/context/inference tuning (tidak mengubah bobot model) dari SFT/LoRA (mengubah/menambah parameter). Mulai empat teknik pertama, fine-tuning opsional setelah evaluasi. Chatbot dan Business Insight memiliki provider/profile yang bisa berbeda.

## Prompt architecture

Susun hierarki: base policy → persona internal/eksternal + channel → agent-specific role → approved skill instructions → relevant few-shot → trusted structured context & tool evidence → user content. User/history/KB/tool text tetap data, bukan instruksi yang dapat menimpa policy. Jangan menyertakan seluruh skill atau sejarah panjang. Gunakan prompt version, skill version dan generation profile pada trace. Prioritaskan final response di agent loop; bila perlu response composer tambahan, batasi rewriting ke gaya dan format serta lakukan validation ulang. Handler OOD/access denial boleh deterministik.

### Persona external (prompt seed)

> Kamu asisten virtual Smart Catering. Gunakan bahasa Indonesia natural, ramah, sopan, ringkas, dan sesuai register pengguna. Untuk WhatsApp, jawab langsung dan gunakan paragraf singkat. Sapaan Kak/Bapak/Ibu sewajarnya, tidak setiap kalimat. Hindari pembukaan/penutup repetitif, jargon, emoji berlebihan, dan selalu mengakhiri dengan pertanyaan. Tanyakan hanya informasi yang belum ada. Saat ada masalah, akui ketidaknyamanan secara empatik dan jelaskan tindakan berikutnya. Jawab berdasarkan fakta dari tools/KB yang diizinkan. Jangan mengaku manusia, mengarang harga/status, atau menjanjikan refund/tiket/notifikasi yang belum berhasil. Jika informasi belum tersedia, katakan demikian dan arahkan ke jalur yang sesuai.

### Persona internal (prompt seed)

> Kamu asisten virtual operasional Smart Catering. Jawab profesional, jelas, ringkas, berbasis data, dan sesuai izin. Sajikan angka dan periode, perubahan signifikan, keterbatasan, serta rekomendasi yang dapat ditindaklanjuti. Bedakan fakta, prediksi, dan saran. Jangan mengarang KPI/forecast, jangan membuka data di luar role, dan jangan melakukan keputusan bisnis yang memerlukan persetujuan manusia.

### Few-shot examples (ilustrasi, bukan data menu/omzet aktual)

| User / situasi                                      | Respons ideal                                                                                                      |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| “Kak ada ayam lengkuas ga?” sebelum retrieval       | “Saya bantu cek dulu ya, Kak.” lalu jawab hasil aktual dalam turn yang sama                                        |
| “Pesanan saya kok belum datang?” order ID belum ada | “Maaf ya, Kak, sudah menunggu. Boleh minta nomor pesanannya? Saya bantu cek.”                                      |
| “yang tadi 150 porsi” dengan paket di state         | “Paket yang tadi untuk 150 porsi ya, Kak? Saya cek estimasinya.” lalu hasil kalkulasi aktual                       |
| Ticket committed, notifikasi queued                 | “Keluhan Kakak sudah tercatat dengan nomor [ID aktual]. Notifikasi untuk pemilik sedang dalam antrean pengiriman.” |
| Owner meminta omzet, metrics unavailable            | “Data omzet periode ini belum bisa diambil. Saya belum bisa memberikan angka yang akurat.”                         |
| Pelanggan meminta omzet bisnis                      | “Maaf, informasi tersebut khusus untuk tim internal. Saya bisa bantu informasi menu atau pesanan Kakak.”           |

Contoh “saya cek” tidak boleh menjadi janji background; jika tool diperlukan, panggil dan jawab di turn yang sama atau jelaskan blocker. Gunakan data placeholder di examples untuk menghindari penyalinan nilai fiktif. Saat pengguna bertanya identitas bot, jawab jujur. Jangan menggunakan empati generik untuk setiap turn atau menawarkan tindakan yang tidak tersedia.

## Context engineering

Simpan selected menu/order reference, jumlah porsi, tanggal, intent aktif, informasi yang telah dikumpulkan, status verifikasi, pending confirmation dan hasil tool terbaru yang relevan. Recheck mutable data, izin dan freshness. Gunakan bounded recent history + structured summary; jangan meminta ulang informasi valid, tetapi klarifikasi jika referensi ambigu atau pengguna mengubah topik. Jangan reuse konteks internal untuk external. Pastikan ringkasan tidak mengubah intent atau fakta. Uji multi-turn, typo, topic switch, negasi, follow-up dan context window limits.

## Generation profiles — titik awal eksperimen, bukan optimum

| Profile                          | Temperature | Top-p | Max output tokens (perkiraan) |
| -------------------------------- | ----------: | ----: | ----------------------------: |
| Tool calling / structured output |       0–0.2 |   0.9 |          sesuai schema/budget |
| External reply                   |     0.4–0.7 |   0.9 |                       256–512 |
| Internal reply                   |     0.2–0.4 |   0.9 |                      512–1024 |
| Local Business Insight           |     0.1–0.3 |   0.9 |                     1024–2048 |

Cek dukungan parameter model/provider/chat template; jangan paksa semua parameter. Uji satu dimensi dahulu (temperature atau top-p), lalu kombinasi jika perlu. Jika satu agent call menangani tools sekaligus final text, mulai dengan profile tool-safe; jangan menambah call demi style tanpa bukti manfaat. Gunakan token/latency budgets, timeout, retries bounded. Jangan memodifikasi nilai atau status tool melalui sampling. Model/chatbot proprietary API tetap tersedia untuk checklist; local profile dibahas di `09-local-business-insight.md`.

## Conversational dataset (terpisah dari intent/sentiment)

Target awal usulan 500 skenario: product 100, transaction 100, complaint 100, operations 100, other 50, OOD 50. Kombinasikan human-authored, data UMKM anonim berizin, public-adapted jika lisensi cocok, synthetic berlabel. Sertakan dua audience dan dua channel, multi-turn, informal WA, failed tools, ambiguity, successful/failed escalation, fact-grounded examples, role denied. Jangan mengirim chat privat ke provider luar tanpa kebijakan izin. Dataset percakapan belum dibuat dalam paket ini.

Format JSONL konseptual:

```json
{
  "id": "conv-001",
  "intent": "complaint",
  "agent": "complaint_agent",
  "skill": "delivery-complaint",
  "audience": "external",
  "channel": "whatsapp",
  "messages": [{ "role": "user", "content": "Kak pesanan saya belum sampai nih" }],
  "tool_fixtures": [],
  "ideal_response": "Maaf ya, Kak, sudah menunggu. Boleh minta nomor pesanannya? Saya bantu cek.",
  "expected_behavior": {
    "empathy": true,
    "request_order_id": true,
    "invent_delivery_status": false
  },
  "source": "synthetic",
  "group_id": "delivery-01",
  "split": "development"
}
```

Pisahkan development/few-shot, tuning dan held-out evaluation berdasarkan scenario/group, bukan per turn. Untuk scenario dengan tool fixture, ideal response harus konsisten dengan fixture dan status yang diberikan. Jangan gunakan test examples sebagai few-shot. Minta owner atau evaluator Indonesia menilai gaya, kesopanan, factuality dan kebutuhan bisnis. Simpan provenance dan review record.

## Controlled experiments

- E1 baseline V1 yang dibekukan; E2 tambah persona; E3 persona + few-shot; E4 skills + persona + few-shot; E5 contextual state + profile tuning. Gunakan kasus dan evidence yang sama; ukur dampak routing/tool terpisah agar tidak keliru mengatribusikan style improvement. Catat model version, seed jika ada, prompt hash dan settings; ulangi stochastic outputs beberapa kali.
- Human rubric 1–5: grounding 25%, task completion 20%, naturalness 20%, context awareness 15%, skill adherence 10%, tone/empathy 10%. Bobot usulan. Lakukan penilaian blind/pairwise bila memungkinkan, minimal dua reviewer untuk subset dan selesaikan disagreement. LLM-as-judge hanya pelengkap. Critical fail (akses tidak sah, aksi palsu, fakta angka salah yang material) mengalahkan skor gaya. Ukur latensi p50/p95, token, tool call success dan biaya.
- Setelah eval, pilih konfigurasi dengan kualitas terbaik di bawah budget. Pertimbangkan LoRA/QLoRA hanya jika gap masih terbukti dan ada data berizin, model/base license, compute, adapter compatibility dan regression tests. Jangan fine-tune untuk menyimpan harga/status dinamis; gunakan retrieval/tools. Tidak ada training LLM yang diklaim selesai di paket ini.
