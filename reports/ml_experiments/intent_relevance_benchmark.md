# Laporan Eksperimen Intent Classifier V2 & Audit Relevance WA-Slang

## Ringkasan Temuan Utama

- **Kandidat Terbaik Keseluruhan (Challenge Unseen):** `I5 — Sublinear Word+Char TF-IDF + SGD (modified_huber)` (Test F1 `0.8717`, Challenge F1 `0.7341`, WA-Slang 6-Class F1 `0.7415`)
- **Kandidat Portable JSON Terbaik:** `I1 — Word+Char TF-IDF + LR (C=4.0, B3 baseline)` (Test F1 `0.9023`, Challenge F1 `0.6864`, Latensi `6.28 ms`)
- **Confidence-Gated Fast Path (`conf>=0.65, margin>=0.15`) pada Challenge Set:** coverage `53.3%` dengan akurasi jalur cepat **`85.9%`** (sisanya `46.7%` otomatis diserahkan ke SLM router).

## Perbandingan 7 Kandidat Model Intent V2

| Kode | Model                                                | Portable | Val F1 | Test F1 | Challenge Acc | Challenge F1 | WA Slang 6-Class F1 | Fast-Path Acc (Chal) | Latency (ms) |
| ---- | ---------------------------------------------------- | -------- | -----: | ------: | ------------: | -----------: | ------------------: | -------------------: | -----------: |
| I1   | Word+Char TF-IDF + LR (C=4.0, B3 baseline)           | Ya       | 0.9039 |  0.9023 |        0.6917 |       0.6864 |              0.7013 |         0.8594 (53%) |         6.28 |
| I2   | Sublinear Word+Char TF-IDF + LR (C=4.0, balanced)    | Ya       | 0.9147 |  0.9108 |        0.6917 |       0.6859 |              0.6854 |         0.8871 (52%) |         6.52 |
| I3   | Sublinear Word+Char TF-IDF + LR (C=8.0)              | Ya       | 0.9204 |  0.8992 |        0.6833 |       0.6778 |              0.6699 |         0.8286 (58%) |         5.96 |
| I4   | Sublinear Word+Char TF-IDF + Calibrated LinearSVC    | Tidak    | 0.9262 |  0.8918 |        0.7167 |       0.7155 |              0.7178 |         0.8161 (72%) |        17.84 |
| I5   | Sublinear Word+Char TF-IDF + SGD (modified_huber)    | Tidak    | 0.8897 |  0.8717 |        0.7333 |       0.7341 |              0.7415 |         0.7684 (79%) |         7.06 |
| I6   | Sublinear Word+Char TF-IDF + ComplementNB (a=0.2)    | Tidak    | 0.8154 |  0.7557 |        0.7083 |       0.7053 |              0.7055 |         0.8242 (76%) |         8.81 |
| I7   | Soft-Voting Ensemble (Sublinear LR + Calibrated SVC) | Tidak    | 0.9212 |  0.8949 |        0.7167 |       0.7136 |              0.7178 |         0.8158 (63%) |        24.65 |

## Audit Adversarial WA-Slang: Relevance V1 vs Intent V2 (n=60 unseen)

| Model                            | Tugas                                  | Accuracy | Macro F1 | Rekomendasi                                              |
| -------------------------------- | -------------------------------------- | -------: | -------: | -------------------------------------------------------- |
| `relevance_lr_v1.0`              | Binary (`relevant` vs `out_of_domain`) |   0.8333 |   0.8286 | Pertahankan hanya untuk legacy compatibility             |
| `intent_v2.2.0` (derived binary) | Binary (`intent != out_of_domain`)     |   1.0000 |   1.0000 | **Gunakan sebagai single source of truth routing utama** |
| `intent_v2.2.0` (6-class)        | 6-Class Intent Routing                 |   0.8167 |   0.6854 | Padukan dengan SLM escalation bila confidence < 0.65     |

## Keputusan Promosi

- Arsitektur hybrid **Fast ML (Intent V2) + Confidence-Gated SLM Escalation** terbukti memberikan akurasi jalur cepat jauh lebih tinggi pada kasus sulit tanpa menambah latensi untuk query yang jelas.
- Konsolidasi routing utama ke Intent V2 menghindari konflik dua model antara Relevance V1 dan Intent V2.
