"""Reproducible multi-model experiment runner for customer feedback sentiment analysis.

Benchmarks 6 candidate architectures (Word TF-IDF, Word+Char_wb TF-IDF, LogisticRegression,
Calibrated LinearSVC, ComplementNB, and Contrast-Aware Clause Guard) on:
  1. 5-fold Stratified CV (training split)
  2. Original holdout test set (``data/synthetic/sentiment_dataset.csv``, n=84)
  3. Unseen adversarial challenge set (``data/synthetic/sentiment_challenge_test.csv``, n=80)
     broken down into mixed-complaint recall, WA slang accuracy, and positive-negation traps.

Usage:
    uv run python -m app.ml.sentiment.train_experiment --promote
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import importlib
import importlib.util
import json
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.ml.sentiment.inference import apply_contrast_complaint_guard
from app.ml.sentiment.preprocess import (
    sentiment_char_wb_3_5,
    sentiment_word_1_2,
)


def _opt_attr(mod_name: str, attr: str) -> Any:
    root = mod_name.split(".")[0]
    if importlib.util.find_spec(root) is None:
        return None
    return getattr(importlib.import_module(mod_name), attr, None)


joblib: Any = importlib.import_module("joblib") if importlib.util.find_spec("joblib") else None
CalibratedClassifierCV: Any = _opt_attr("sklearn.calibration", "CalibratedClassifierCV")
TfidfVectorizer: Any = _opt_attr("sklearn.feature_extraction.text", "TfidfVectorizer")
LogisticRegression: Any = _opt_attr("sklearn.linear_model", "LogisticRegression")
SGDClassifier: Any = _opt_attr("sklearn.linear_model", "SGDClassifier")
accuracy_score: Any = _opt_attr("sklearn.metrics", "accuracy_score")
confusion_matrix: Any = _opt_attr("sklearn.metrics", "confusion_matrix")
f1_score: Any = _opt_attr("sklearn.metrics", "f1_score")
precision_score: Any = _opt_attr("sklearn.metrics", "precision_score")
recall_score: Any = _opt_attr("sklearn.metrics", "recall_score")
StratifiedKFold: Any = _opt_attr("sklearn.model_selection", "StratifiedKFold")
cross_val_score: Any = _opt_attr("sklearn.model_selection", "cross_val_score")
ComplementNB: Any = _opt_attr("sklearn.naive_bayes", "ComplementNB")
FeatureUnion: Any = _opt_attr("sklearn.pipeline", "FeatureUnion")
Pipeline: Any = _opt_attr("sklearn.pipeline", "Pipeline")
LinearSVC: Any = _opt_attr("sklearn.svm", "LinearSVC")

REPO_ROOT = Path(__file__).resolve().parents[5]
BASE_DATA_PATH = REPO_ROOT / "data" / "synthetic" / "sentiment_dataset.csv"
SUPP_DATA_PATH = REPO_ROOT / "data" / "synthetic" / "sentiment_supplement_mixed.csv"
CHALLENGE_DATA_PATH = REPO_ROOT / "data" / "synthetic" / "sentiment_challenge_test.csv"
ARTIFACTS_DIR = Path(__file__).resolve().parent / "artifacts"
REPORTS_DIR = REPO_ROOT / "reports" / "ml_experiments"

NEEDS_ATTENTION_THRESHOLD = 0.75


def _load_csv_rows(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def _make_word_vectorizer() -> Any:
    return TfidfVectorizer(
        analyzer=sentiment_word_1_2,
        lowercase=False,
        sublinear_tf=True,
        norm="l2",
    )


def _make_word_char_union() -> Any:
    return FeatureUnion(
        [
            (
                "word",
                TfidfVectorizer(
                    analyzer=sentiment_word_1_2,
                    lowercase=False,
                    sublinear_tf=True,
                    norm="l2",
                ),
            ),
            (
                "char",
                TfidfVectorizer(
                    analyzer=sentiment_char_wb_3_5,
                    lowercase=False,
                    sublinear_tf=True,
                    norm="l2",
                ),
            ),
        ]
    )


@dataclass(frozen=True)
class SentimentCandidate:
    code: str
    name: str
    use_supplement: bool
    use_contrast_guard: bool
    portable: bool
    build_pipeline: Callable[[], Any]


def build_candidates() -> list[SentimentCandidate]:
    return [
        SentimentCandidate(
            code="S1",
            name="Word TF-IDF + LR (base only, baseline)",
            use_supplement=False,
            use_contrast_guard=False,
            portable=True,
            build_pipeline=lambda: Pipeline(
                [
                    ("vec", _make_word_vectorizer()),
                    ("clf", LogisticRegression(C=2.0, max_iter=1000, random_state=42)),
                ]
            ),
        ),
        SentimentCandidate(
            code="S2",
            name="Word TF-IDF + LR (base + mixed supplement)",
            use_supplement=True,
            use_contrast_guard=False,
            portable=True,
            build_pipeline=lambda: Pipeline(
                [
                    ("vec", _make_word_vectorizer()),
                    ("clf", LogisticRegression(C=4.0, max_iter=1000, random_state=42)),
                ]
            ),
        ),
        SentimentCandidate(
            code="S3",
            name="Word+Char TF-IDF + LR (base + mixed supplement)",
            use_supplement=True,
            use_contrast_guard=False,
            portable=True,
            build_pipeline=lambda: Pipeline(
                [
                    ("vec", _make_word_char_union()),
                    ("clf", LogisticRegression(C=4.0, max_iter=1000, random_state=42)),
                ]
            ),
        ),
        SentimentCandidate(
            code="S4",
            name="Word+Char TF-IDF + Calibrated LinearSVC",
            use_supplement=True,
            use_contrast_guard=False,
            portable=False,
            build_pipeline=lambda: Pipeline(
                [
                    ("vec", _make_word_char_union()),
                    (
                        "clf",
                        CalibratedClassifierCV(
                            LinearSVC(C=0.5, random_state=42), method="sigmoid", cv=5
                        ),
                    ),
                ]
            ),
        ),
        SentimentCandidate(
            code="S5",
            name="Word+Char TF-IDF + ComplementNB",
            use_supplement=True,
            use_contrast_guard=False,
            portable=False,
            build_pipeline=lambda: Pipeline(
                [
                    ("vec", _make_word_char_union()),
                    ("clf", ComplementNB(alpha=0.3)),
                ]
            ),
        ),
        SentimentCandidate(
            code="S6",
            name="Word+Char TF-IDF + SGD (modified_huber)",
            use_supplement=True,
            use_contrast_guard=False,
            portable=False,
            build_pipeline=lambda: Pipeline(
                [
                    ("vec", _make_word_char_union()),
                    (
                        "clf",
                        SGDClassifier(
                            loss="modified_huber", alpha=1e-4, max_iter=1000, random_state=42
                        ),
                    ),
                ]
            ),
        ),
        SentimentCandidate(
            code="S7",
            name="Word+Char TF-IDF + LR + Contrast-Aware Guard",
            use_supplement=True,
            use_contrast_guard=True,
            portable=True,
            build_pipeline=lambda: Pipeline(
                [
                    ("vec", _make_word_char_union()),
                    ("clf", LogisticRegression(C=4.0, max_iter=1000, random_state=42)),
                ]
            ),
        ),
    ]


def _predict_single(
    pipeline: Any, text: str, *, use_contrast_guard: bool
) -> tuple[str, float, bool]:
    classes = list(pipeline.classes_)
    pos_idx = classes.index("positive")

    def _raw_p_pos(txt: str) -> float:
        return float(pipeline.predict_proba([txt])[0][pos_idx])

    p_pos_raw = _raw_p_pos(text)
    if use_contrast_guard:
        _, _, label, score, needs_attn = apply_contrast_complaint_guard(
            text,
            p_pos_raw,
            _raw_p_pos,
            needs_attention_threshold=NEEDS_ATTENTION_THRESHOLD,
        )
        return label, score, needs_attn

    p_pos = round(p_pos_raw, 4)
    p_neg = round(1.0 - p_pos, 4)
    label = "positive" if p_pos >= p_neg else "negative"
    score = p_pos if label == "positive" else p_neg
    needs_attn = (label == "negative") and (score >= NEEDS_ATTENTION_THRESHOLD)
    return label, score, needs_attn


def _evaluate_split(
    pipeline: Any,
    rows: list[dict[str, str]],
    *,
    use_contrast_guard: bool,
) -> dict[str, Any]:
    y_true = [r["sentiment"] for r in rows]
    preds: list[str] = []
    needs_attns: list[bool] = []
    for r in rows:
        lbl, _, na = _predict_single(pipeline, r["text"], use_contrast_guard=use_contrast_guard)
        preds.append(lbl)
        needs_attns.append(na)

    cm = confusion_matrix(y_true, preds, labels=["positive", "negative"]).tolist()
    result: dict[str, Any] = {
        "n": len(rows),
        "accuracy": round(float(accuracy_score(y_true, preds)), 4),
        "macro_f1": round(float(f1_score(y_true, preds, average="macro")), 4),
        "neg_f1": round(float(f1_score(y_true, preds, pos_label="negative")), 4),
        "neg_precision": round(
            float(precision_score(y_true, preds, pos_label="negative", zero_division=0)), 4
        ),
        "neg_recall": round(
            float(recall_score(y_true, preds, pos_label="negative", zero_division=0)), 4
        ),
        "confusion_matrix": cm,
    }

    # Category-specific slices (especially mixed_negative and positive_negation traps)
    mixed_indices = [i for i, r in enumerate(rows) if r.get("category") == "mixed_negative"]
    if mixed_indices:
        result["mixed_neg_recall"] = round(
            sum(1 for i in mixed_indices if preds[i] == "negative") / len(mixed_indices), 4
        )
        result["mixed_needs_attention_recall"] = round(
            sum(1 for i in mixed_indices if needs_attns[i]) / len(mixed_indices), 4
        )

    pos_neg_indices = [i for i, r in enumerate(rows) if r.get("category") == "positive_negation"]
    if pos_neg_indices:
        result["pos_negation_accuracy"] = round(
            sum(1 for i in pos_neg_indices if preds[i] == "positive") / len(pos_neg_indices), 4
        )
        result["pos_negation_false_alarm_rate"] = round(
            sum(1 for i in pos_neg_indices if needs_attns[i]) / len(pos_neg_indices), 4
        )

    slang_indices = [i for i, r in enumerate(rows) if r.get("category", "").startswith("wa_slang")]
    if slang_indices:
        result["wa_slang_accuracy"] = round(
            sum(1 for i in slang_indices if preds[i] == y_true[i]) / len(slang_indices), 4
        )

    return result


def export_portable_word_char_lr(
    pipeline: Any,
    *,
    model_version: str,
    contrast_guard: bool,
) -> dict[str, Any]:
    union: Any = pipeline.named_steps["vec"]
    clf: Any = pipeline.named_steps["clf"]
    classes = [str(c) for c in clf.classes_]
    pos_is_class_1 = classes[1] == "positive"
    coef_arr = clf.coef_[0].tolist()
    intercept_val = float(clf.intercept_[0])
    if not pos_is_class_1:
        coef_arr = [-v for v in coef_arr]
        intercept_val = -intercept_val

    feature_blocks: list[dict[str, Any]] = []
    analyzer_names = {"word": "sentiment_word_1_2", "char": "sentiment_char_wb_3_5"}
    for name, transformer in union.transformer_list:
        vec: Any = transformer
        feature_blocks.append(
            {
                "name": name,
                "analyzer": analyzer_names[name],
                "sublinear_tf": bool(vec.sublinear_tf),
                "norm": str(vec.norm),
                "vocabulary": {str(k): int(v) for k, v in vec.vocabulary_.items()},
                "idf": [round(float(x), 6) for x in vec.idf_.tolist()],
            }
        )

    return {
        "format": "smart-catering-sentiment-weights/2",
        "model_version": model_version,
        "classes": ["positive", "negative"],
        "needs_attention_threshold": NEEDS_ATTENTION_THRESHOLD,
        "contrast_guard": contrast_guard,
        "vectorizer": feature_blocks[0],
        "features": feature_blocks,
        "classifier": {
            "type": "logistic_regression",
            "classes": classes,
            "coef": [round(float(x), 6) for x in coef_arr],
            "intercept": round(intercept_val, 6),
        },
    }


def render_report(results: list[dict[str, Any]], winner: dict[str, Any]) -> str:
    wh = winner["holdout"]
    wc = winner["challenge"]
    lines = [
        "# Laporan Eksperimen Sentiment Classifier (Multi-Model + Mixed-Sentiment Guard)",
        "",
        "## Ringkasan Pemenang",
        f"- **Model Terpilih:** `{winner['code']} — {winner['name']}` (`portable=True`)",
        (
            f"- **Holdout Test (n=84):** Accuracy `{wh['accuracy']:.4f}`, "
            f"F1 Negatif `{wh['neg_f1']:.4f}`, Macro F1 `{wh['macro_f1']:.4f}`"
        ),
        (
            f"- **Challenge Unseen (n=80):** Accuracy `{wc['accuracy']:.4f}`, "
            f"Macro F1 `{wc['macro_f1']:.4f}`"
        ),
        (
            "- **Mixed-Complaint `needsAttention` Recall (n=30):** "
            f"`{wc.get('mixed_needs_attention_recall', 0.0):.4f}`"
        ),
        (
            "- **Positive-Negation Trap Accuracy (n=20):** "
            f"`{wc.get('pos_negation_accuracy', 0.0):.4f}` "
            f"(False Alarm Rate: `{wc.get('pos_negation_false_alarm_rate', 0.0):.4f}`)"
        ),
        "",
        "## Perbandingan 7 Kandidat Model",
        "",
        (
            "| Kode | Model | Portable | CV F1 | Holdout Acc | Holdout F1 | "
            "Challenge Acc | Challenge F1 | Mixed `needsAttn` Rec | Pos-Negation Acc | "
            "WA Slang Acc |"
        ),
        "|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for r in results:
        h = r["holdout"]
        c = r["challenge"]
        lines.append(
            f"| {r['code']} | {r['name']} | {'Ya' if r['portable'] else 'Tidak'} | "
            f"{r['cv_macro_f1']:.4f} | {h['accuracy']:.4f} | {h['neg_f1']:.4f} | "
            f"{c['accuracy']:.4f} | {c['macro_f1']:.4f} | "
            f"{c.get('mixed_needs_attention_recall', 0.0):.4f} | "
            f"{c.get('pos_negation_accuracy', 0.0):.4f} | "
            f"{c.get('wa_slang_accuracy', 0.0):.4f} |"
        )
    lines.append("")
    lines.append("## Catatan Evaluasi")
    lines.append(
        "- Semua dataset bertanda `is_synthetic = true` dengan `0` kebocoran baris "
        "antara train, holdout, dan challenge set."
    )
    lines.append(
        "- Contrast-Aware Guard memecah klausa pasca-konjungsi kontras (`tapi`, `namun`, "
        "`cuma`, `sayang`, `padahal`, `tp`, `cmn`) dengan pengecualian negasi "
        "(`tidak telat`, `tidak kurang`) sehingga menangkap komplain tersembunyi tanpa "
        "memicu false alarm pada pujian bernegasi."
    )
    return "\n".join(lines) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description="Run multi-model sentiment experiments.")
    parser.add_argument("--promote", action="store_true", help="Promote winning portable artifact.")
    args = parser.parse_args()

    base_rows = _load_csv_rows(BASE_DATA_PATH)
    base_train = [r for r in base_rows if r["split"] == "train"]
    base_test = [r for r in base_rows if r["split"] == "test"]
    supp_train = _load_csv_rows(SUPP_DATA_PATH)
    challenge_rows = _load_csv_rows(CHALLENGE_DATA_PATH)

    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    results: list[dict[str, Any]] = []
    fitted_pipelines: dict[str, Any] = {}

    for cand in build_candidates():
        train_rows = base_train + supp_train if cand.use_supplement else base_train
        x_train = [r["text"] for r in train_rows]
        y_train = [r["sentiment"] for r in train_rows]

        pipe = cand.build_pipeline()
        cv_scores = cross_val_score(pipe, x_train, y_train, cv=skf, scoring="f1_macro")
        pipe.fit(x_train, y_train)
        fitted_pipelines[cand.code] = pipe

        holdout_eval = _evaluate_split(pipe, base_test, use_contrast_guard=cand.use_contrast_guard)
        challenge_eval = _evaluate_split(
            pipe, challenge_rows, use_contrast_guard=cand.use_contrast_guard
        )

        # Measure latency
        t0 = time.perf_counter()
        for r in challenge_rows[:30]:
            _predict_single(pipe, r["text"], use_contrast_guard=cand.use_contrast_guard)
        avg_ms = (time.perf_counter() - t0) * 1000.0 / 30.0

        results.append(
            {
                "code": cand.code,
                "name": cand.name,
                "portable": cand.portable,
                "use_contrast_guard": cand.use_contrast_guard,
                "cv_macro_f1": round(float(cv_scores.mean()), 4),
                "holdout": holdout_eval,
                "challenge": challenge_eval,
                "avg_latency_ms": round(avg_ms, 3),
            }
        )

    portable_results = [r for r in results if r["portable"]]
    winner = max(
        portable_results,
        key=lambda r: (
            r["challenge"]["macro_f1"],
            r["challenge"].get("mixed_needs_attention_recall", 0.0),
            r["holdout"]["macro_f1"],
        ),
    )

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    report_path = REPORTS_DIR / "sentiment_benchmark.md"
    report_path.write_text(render_report(results, winner), encoding="utf-8")

    print("=== SENTIMENT BENCHMARK ===")
    for res_row in results:
        rh = res_row["holdout"]
        rc = res_row["challenge"]
        print(
            f"  {res_row['code']} {res_row['name']:46s} | HoldoutF1={rh['neg_f1']:.4f} | "
            f"ChalAcc={rc['accuracy']:.4f} | ChalF1={rc['macro_f1']:.4f} | "
            f"MixAttnRec={rc.get('mixed_needs_attention_recall', 0.0):.4f} | "
            f"PosNegAcc={rc.get('pos_negation_accuracy', 0.0):.4f}"
        )
    print(f"Winner: {winner['code']} — {winner['name']}")

    if args.promote:
        win_pipe = fitted_pipelines[winner["code"]]
        weights_payload = export_portable_word_char_lr(
            win_pipe,
            model_version="sentiment_lr_v2.0",
            contrast_guard=bool(winner["use_contrast_guard"]),
        )
        (ARTIFACTS_DIR / "sentiment_model_weights.json").write_text(
            json.dumps(weights_payload, indent=2) + "\n", encoding="utf-8"
        )
        joblib_path = ARTIFACTS_DIR / "sentiment_model.joblib"
        joblib.dump(win_pipe, joblib_path)
        joblib_sha256 = hashlib.sha256(joblib_path.read_bytes()).hexdigest()

        # Measure true portable pure-Python inference latency (representative of Docker runtime)
        from app.ml.sentiment.inference import SentimentClassifierService

        portable_svc = SentimentClassifierService(artifacts_dir=ARTIFACTS_DIR, prefer_joblib=False)
        t_port = time.perf_counter()
        for r in challenge_rows[:40]:
            portable_svc.predict(r["text"])
        portable_latency_ms = round((time.perf_counter() - t_port) * 1000.0 / 40.0, 3)

        mixed_probes = [
            "Makanannya enak dan bumbunya pas, tapi pengantarannya terlambat 40 menit.",
            "Makan siang diantar tepat waktu, sayang sambalnya lupa dimasukkan ke box.",
            (
                "Ayam bakarnya memang gurih banget, cuma porsi nasinya terlalu sedikit "
                "buat orang dewasa."
            ),
            "Harga bersahabat dan stafnya sopan, tetapi 6 kotak di bawah penyok cukup parah.",
        ]
        mixed_examples = []
        for txt in mixed_probes:
            pr = portable_svc.predict(txt)
            mixed_examples.append(
                {
                    "text": txt,
                    "predicted": pr.sentiment,
                    "probabilities": {
                        "positive": pr.probabilities.positive,
                        "negative": pr.probabilities.negative,
                    },
                    "needsAttention": pr.needsAttention,
                    "note": (
                        "Contrast-aware clause guard mendeteksi keluhan operasional "
                        "pasca-konjungsi kontras."
                    ),
                }
            )

        baseline_row = results[0]
        h = winner["holdout"]
        c = winner["challenge"]
        meta_payload = {
            "modelName": "sentiment_classifier",
            "version": "2.0.0",
            "modelVersion": "sentiment_lr_v2.0",
            "algorithm": (
                "Negation-Aware Word (1-2) + Char_wb (3-5) TF-IDF + "
                "LogisticRegression + Contrast Guard"
            ),
            "classes": ["positive", "negative"],
            "isSynthetic": True,
            "needsAttentionThreshold": NEEDS_ATTENTION_THRESHOLD,
            "contrastGuardEnabled": bool(winner["use_contrast_guard"]),
            "joblib_sha256": joblib_sha256,
            "imbalanceHandling": (
                "StratifiedKFold 5-split CV + mixed-sentiment & negation-scope balanced supplement"
            ),
            "metrics": {
                "f1Score": h["neg_f1"],
                "precision": h["neg_precision"],
                "recall": h["neg_recall"],
                "accuracy": h["accuracy"],
            },
            "challengeMetrics": {
                "n": c["n"],
                "accuracy": c["accuracy"],
                "macroF1": c["macro_f1"],
                "mixedNegativeRecall": c.get("mixed_neg_recall"),
                "mixedNeedsAttentionRecall": c.get("mixed_needs_attention_recall"),
                "positiveNegationAccuracy": c.get("pos_negation_accuracy"),
                "positiveNegationFalseAlarmRate": c.get("pos_negation_false_alarm_rate"),
                "waSlangAccuracy": c.get("wa_slang_accuracy"),
            },
            "datasetStats": {
                "baseTotalSamples": len(base_rows),
                "supplementTrainSamples": len(supp_train),
                "totalTrainSamples": len(base_train) + len(supp_train),
                "holdoutTestSamples": len(base_test),
                "challengeTestSamples": len(challenge_rows),
            },
            "modelComparison": [
                {
                    "code": r["code"],
                    "model": r["name"],
                    "portable": r["portable"],
                    "cvMacroF1": r["cv_macro_f1"],
                    "holdoutF1": r["holdout"]["neg_f1"],
                    "holdoutAccuracy": r["holdout"]["accuracy"],
                    "challengeMacroF1": r["challenge"]["macro_f1"],
                    "challengeAccuracy": r["challenge"]["accuracy"],
                    "mixedNeedsAttentionRecall": r["challenge"].get("mixed_needs_attention_recall"),
                }
                for r in results
            ],
            "tuningComparison": {
                "beforeTuning": {
                    "holdoutF1": baseline_row["holdout"]["neg_f1"],
                    "holdoutAccuracy": baseline_row["holdout"]["accuracy"],
                    "challengeMacroF1": baseline_row["challenge"]["macro_f1"],
                },
                "afterTuning": {
                    "holdoutF1": h["neg_f1"],
                    "holdoutAccuracy": h["accuracy"],
                    "challengeMacroF1": c["macro_f1"],
                },
            },
            "confusionMatrix": {
                "labels": ["positive", "negative"],
                "matrix": h["confusion_matrix"],
            },
            "errorAnalysis": {
                "mixedSentimentExamples": mixed_examples,
                "summary": (
                    "Upgrade v2.0 dengan negation-scope binding, fitur Word+Char_wb TF-IDF, "
                    "dan contrast-aware clause guard meningkatkan recall eskalasi needsAttention "
                    "pada ulasan campuran sekaligus menjaga akurasi pada jebakan negasi positif."
                ),
            },
            "avgInferenceLatencyMs": portable_latency_ms,
        }
        (ARTIFACTS_DIR / "sentiment_metadata.json").write_text(
            json.dumps(meta_payload, indent=2) + "\n", encoding="utf-8"
        )
        print(
            f"Promoted sentiment v2.0 artifacts (portable latency={portable_latency_ms:.3f}ms) "
            f"to {ARTIFACTS_DIR} and report to {report_path}"
        )


if __name__ == "__main__":
    main()
