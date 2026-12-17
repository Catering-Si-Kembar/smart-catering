# Laporan Eksperimen Sentiment Classifier (Multi-Model + Mixed-Sentiment Guard)

## Ringkasan Pemenang

- **Model Terpilih:** `S7 — Word+Char TF-IDF + LR + Contrast-Aware Guard` (`portable=True`)
- **Holdout Test (n=84):** Accuracy `0.9881`, F1 Negatif `0.9846`, Macro F1 `0.9875`
- **Challenge Unseen (n=80):** Accuracy `0.8750`, Macro F1 `0.8698`
- **Mixed-Complaint `needsAttention` Recall (n=30):** `0.9333`
- **Positive-Negation Trap Accuracy (n=20):** `0.7500` (False Alarm Rate: `0.0000`)

## Perbandingan 7 Kandidat Model

| Kode | Model                                           | Portable |  CV F1 | Holdout Acc | Holdout F1 | Challenge Acc | Challenge F1 | Mixed `needsAttn` Rec | Pos-Negation Acc | WA Slang Acc |
| ---- | ----------------------------------------------- | -------- | -----: | ----------: | ---------: | ------------: | -----------: | --------------------: | ---------------: | -----------: |
| S1   | Word TF-IDF + LR (base only, baseline)          | Ya       | 0.9841 |      0.9762 |     0.9677 |        0.6375 |       0.6305 |                0.0000 |           0.8500 |       0.7000 |
| S2   | Word TF-IDF + LR (base + mixed supplement)      | Ya       | 0.9659 |      0.9762 |     0.9688 |        0.8625 |       0.8599 |                0.2667 |           0.8500 |       0.8333 |
| S3   | Word+Char TF-IDF + LR (base + mixed supplement) | Ya       | 0.9611 |      0.9762 |     0.9688 |        0.8250 |       0.8210 |                0.4333 |           0.7500 |       0.8333 |
| S4   | Word+Char TF-IDF + Calibrated LinearSVC         | Tidak    | 0.9588 |      0.9881 |     0.9846 |        0.8375 |       0.8298 |                0.7333 |           0.7500 |       0.7667 |
| S5   | Word+Char TF-IDF + ComplementNB                 | Tidak    | 0.9469 |      0.9643 |     0.9538 |        0.7750 |       0.7656 |                0.8667 |           0.6500 |       0.7667 |
| S6   | Word+Char TF-IDF + SGD (modified_huber)         | Tidak    | 0.9242 |      0.9881 |     0.9846 |        0.8250 |       0.8210 |                0.8333 |           0.8000 |       0.8000 |
| S7   | Word+Char TF-IDF + LR + Contrast-Aware Guard    | Ya       | 0.9611 |      0.9881 |     0.9846 |        0.8750 |       0.8698 |                0.9333 |           0.7500 |       0.8333 |

## Catatan Evaluasi

- Semua dataset bertanda `is_synthetic = true` dengan `0` kebocoran baris antara train, holdout, dan challenge set.
- Contrast-Aware Guard memecah klausa pasca-konjungsi kontras (`tapi`, `namun`, `cuma`, `sayang`, `padahal`, `tp`, `cmn`) dengan pengecualian negasi (`tidak telat`, `tidak kurang`) sehingga menangkap komplain tersembunyi tanpa memicu false alarm pada pujian bernegasi.
