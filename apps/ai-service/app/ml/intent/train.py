"""Training, calibration and evaluation pipeline for the V2 intent classifier (AI-10).

    uv run --extra ml python -m app.ml.intent.train train           # CV + validation + export
    uv run --extra ml python -m app.ml.intent.train evaluate-final  # test + challenge (frozen)

Model selection uses group-aware CV on ``train.csv`` only; thresholds are chosen on
``validation.csv``. ``test.csv`` and ``challenge_test.csv`` are read only by
``evaluate-final``, which refuses to run until the challenge set is frozen (AI-09).
The pure-Python metric helpers below run without the optional ``ml`` extra.
"""

from __future__ import annotations

import argparse
import csv
import importlib
import json
import math
import os
import platform
import statistics
import time
from collections.abc import Sequence
from dataclasses import dataclass
from importlib import metadata as importlib_metadata
from pathlib import Path
from typing import Any, Final

from app.ml.intent.inference import (
    INTENT_CLASSES,
    WEIGHTS_FORMAT,
    PortableIntentModel,
    decide_clarification,
    sha256_binary_file,
    sha256_text_file,
)
from app.ml.intent.preprocess import char_analyzer, word_analyzer

RANDOM_STATE: Final[int] = 42
CV_FOLDS: Final[int] = 5
TARGET_SELECTIVE_ACCURACY: Final[float] = 0.95
CONFIDENCE_GRID: Final[tuple[float, ...]] = tuple(round(0.30 + 0.05 * i, 2) for i in range(13))
MARGIN_GRID: Final[tuple[float, ...]] = tuple(round(0.05 * i, 2) for i in range(9))
WEIGHT_DECIMALS: Final[int] = 7
MODEL_VERSION: Final[str] = "intent_v2.3.0"
# Rows that existed in dataset v2.0.0: metrics on this subset compare models fairly across
# dataset versions: every v2.0 row keeps its split, and the v2.2 relabel only touched train labels.
BASE_ROW_VERSION: Final[str] = "2.0.0"
# Challenge v1 was inspected after intent_v2.0.0: reported as a diagnostic, never a reference.
SEEN_CHALLENGE_SPLIT: Final[str] = "archive/challenge_test_v1_seen"
PARITY_PROBES: Final[tuple[str, ...]] = (
    "ada menu nasi box ayam bakar?",
    "kalau 150 box totalnya berapa?",
    "lauknya sudah basi waktu sampai",
    "omzet bulan ini berapa?",
    "makasih min",
    "siapa presiden pertama indonesia",
    "saya pesan tidak pedas tapi yang datang pedas",
    "iya yang tadi",
)

REPO_ROOT: Final[Path] = Path(__file__).resolve().parents[5]
DATA_DIR: Final[Path] = REPO_ROOT / "data" / "intent"
DATA_MANIFEST: Final[Path] = DATA_DIR / "raw_manifest.json"
NOTEBOOK_PATH: Final[Path] = REPO_ROOT / "notebooks" / "06_intent_classification_v2.ipynb"
ARTIFACTS_DIR: Final[Path] = Path(__file__).resolve().parent / "artifacts"
JOBLIB_PATH: Final[Path] = ARTIFACTS_DIR / "intent_model.joblib"
WEIGHTS_PATH: Final[Path] = ARTIFACTS_DIR / "intent_model_weights.json"
METADATA_PATH: Final[Path] = ARTIFACTS_DIR / "intent_metadata.json"


@dataclass(frozen=True)
class Split:
    texts: list[str]
    labels: list[str]
    groups: list[str]
    ids: list[str]
    excluded_context_rows: int
    versions: tuple[str, ...] = ()


@dataclass(frozen=True)
class Experiment:
    name: str
    description: str
    blocks: tuple[str, ...]
    classifier: str
    grid: tuple[float, ...]
    portable: bool


EXPERIMENTS: Final[tuple[Experiment, ...]] = (
    Experiment("B1", "Word TF-IDF (1-2) + MultinomialNB", ("word",), "nb", (0.1, 0.3, 1.0), True),
    Experiment(
        "B2", "Word TF-IDF (1-2) + LogisticRegression", ("word",), "lr", (4.0, 16.0, 64.0), True
    ),
    Experiment(
        "B3",
        "Word (1-2) + Char_wb (3-5) TF-IDF + LogisticRegression",
        ("word", "char"),
        "lr",
        (4.0, 16.0, 64.0),
        True,
    ),
    Experiment(
        "B4",
        "Word (1-2) + Char_wb (3-5) TF-IDF + LinearSVC (sigmoid-calibrated, group-aware)",
        ("word", "char"),
        "svc",
        (0.1, 0.5, 1.0),
        False,
    ),
)


# ---------------------------------------------------------------- pure helpers (no sklearn)


def load_split(name: str, *, include_context_rows: bool = False) -> Split:
    """Read one split; follow-up rows that need ``context`` are excluded from text-only models."""
    path = DATA_DIR / f"{name}.csv"
    with path.open(encoding="utf-8", newline="") as handle:
        rows = list(csv.DictReader(handle))
    kept = [r for r in rows if include_context_rows or not r.get("context", "").strip()]
    return Split(
        texts=[r["text"] for r in kept],
        labels=[r["intent"] for r in kept],
        groups=[r["group_id"] for r in kept],
        ids=[r["id"] for r in kept],
        excluded_context_rows=len(rows) - len(kept),
        versions=tuple(r.get("dataset_version", "") for r in kept),
    )


def subset_metrics(
    split: Split, y_pred: Sequence[str], version: str = BASE_ROW_VERSION
) -> dict[str, Any]:
    """Metrics on the rows of one dataset version (e.g. the v2.0 rows of a v2.1 split)."""
    keep = [i for i, v in enumerate(split.versions) if v == version]
    metrics = classification_metrics([split.labels[i] for i in keep], [y_pred[i] for i in keep])
    metrics["rows"] = len(keep)
    metrics["dataset_version"] = version
    return metrics


def classification_metrics(
    y_true: Sequence[str], y_pred: Sequence[str], classes: Sequence[str] = INTENT_CLASSES
) -> dict[str, Any]:
    """Accuracy, macro/weighted P-R-F1, per-class report and confusion matrix (rows = true)."""
    index = {c: i for i, c in enumerate(classes)}
    matrix = [[0] * len(classes) for _ in classes]
    for truth, pred in zip(y_true, y_pred, strict=True):
        matrix[index[truth]][index[pred]] += 1
    per_class: dict[str, dict[str, float]] = {}
    for c, i in index.items():
        tp = matrix[i][i]
        support = sum(matrix[i])
        predicted = sum(row[i] for row in matrix)
        precision = tp / predicted if predicted else 0.0
        recall = tp / support if support else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        per_class[c] = {
            "precision": round(precision, 4),
            "recall": round(recall, 4),
            "f1": round(f1, 4),
            "support": support,
        }
    present = [c for c in classes if per_class[c]["support"] > 0]
    total = len(y_true)
    return {
        "accuracy": round(sum(matrix[i][i] for i in range(len(classes))) / total, 4),
        "macro_precision": round(statistics.fmean(per_class[c]["precision"] for c in present), 4),
        "macro_recall": round(statistics.fmean(per_class[c]["recall"] for c in present), 4),
        "macro_f1": round(statistics.fmean(per_class[c]["f1"] for c in present), 4),
        "weighted_f1": round(
            sum(per_class[c]["f1"] * per_class[c]["support"] for c in present) / total, 4
        ),
        "per_class": per_class,
        "confusion_matrix": {"labels": list(classes), "matrix": matrix},
        "n": total,
    }


def multiclass_brier(probabilities: Sequence[Sequence[float]], y_index: Sequence[int]) -> float:
    total = 0.0
    for probs, truth in zip(probabilities, y_index, strict=True):
        total += sum((p - (1.0 if k == truth else 0.0)) ** 2 for k, p in enumerate(probs))
    return round(total / len(y_index), 4)


def expected_calibration_error(
    probabilities: Sequence[Sequence[float]], y_index: Sequence[int], bins: int = 10
) -> float:
    """Top-label ECE with equal-width confidence bins."""
    buckets: list[list[tuple[float, bool]]] = [[] for _ in range(bins)]
    for probs, truth in zip(probabilities, y_index, strict=True):
        top = max(range(len(probs)), key=lambda k: probs[k])
        confidence = probs[top]
        buckets[min(int(confidence * bins), bins - 1)].append((confidence, top == truth))
    n = len(y_index)
    error = 0.0
    for bucket in buckets:
        if bucket:
            mean_conf = statistics.fmean(c for c, _ in bucket)
            accuracy = sum(ok for _, ok in bucket) / len(bucket)
            error += len(bucket) / n * abs(mean_conf - accuracy)
    return round(error, 4)


def select_thresholds(
    probabilities: Sequence[Sequence[float]],
    y_index: Sequence[int],
    target_accuracy: float = TARGET_SELECTIVE_ACCURACY,
) -> dict[str, Any]:
    """Pick (confidence, margin) maximizing coverage while selective accuracy >= target.

    Rows flagged ``needs_clarification`` are not auto-routed; selective accuracy is measured on
    the remaining rows. Falls back to the most accurate pair keeping >= 50% coverage.
    """
    grid: list[dict[str, float]] = []
    for tau in CONFIDENCE_GRID:
        for margin in MARGIN_GRID:
            accepted = correct = 0
            for probs, truth in zip(probabilities, y_index, strict=True):
                if decide_clarification(probs, tau, margin):
                    continue
                accepted += 1
                correct += max(range(len(probs)), key=lambda k: probs[k]) == truth
            coverage = accepted / len(y_index)
            accuracy = correct / accepted if accepted else 0.0
            grid.append(
                {
                    "confidence": tau,
                    "margin": margin,
                    "coverage": round(coverage, 4),
                    "selective_accuracy": round(accuracy, 4),
                }
            )
    feasible = [g for g in grid if g["selective_accuracy"] >= target_accuracy]
    if feasible:
        best = max(feasible, key=lambda g: (g["coverage"], g["selective_accuracy"], -g["margin"]))
        rule = f"max coverage with selective accuracy >= {target_accuracy}"
    else:
        wide = [g for g in grid if g["coverage"] >= 0.5] or grid
        best = max(wide, key=lambda g: (g["selective_accuracy"], g["coverage"]))
        rule = "target unreachable; max selective accuracy with coverage >= 0.5"
    return {"chosen": best, "rule": rule, "grid": grid}


def percentile(values: Sequence[float], q: float) -> float:
    ordered = sorted(values)
    position = (len(ordered) - 1) * q
    low, high = math.floor(position), math.ceil(position)
    if low == high:
        return ordered[low]
    return ordered[low] + (ordered[high] - ordered[low]) * (position - low)


def data_hashes() -> dict[str, str]:
    manifest = json.loads(DATA_MANIFEST.read_text(encoding="utf-8"))
    return {str(k): str(v) for k, v in manifest["outputs_sha256"].items()}


def dataset_version() -> str:
    manifest = json.loads(DATA_MANIFEST.read_text(encoding="utf-8"))
    return str(manifest["dataset_version"])


def challenge_is_frozen() -> bool:
    manifest = json.loads(DATA_MANIFEST.read_text(encoding="utf-8"))
    return bool(manifest.get("challenge_set", {}).get("frozen", False))


def _round(values: Sequence[float]) -> list[float]:
    return [round(float(v), WEIGHT_DECIMALS) for v in values]


# ---------------------------------------------------------------- sklearn pipeline (ml extra)


def _ml() -> dict[str, Any]:  # pragma: no cover - needs the optional ml extra
    try:
        return {
            "joblib": importlib.import_module("joblib"),
            "text": importlib.import_module("sklearn.feature_extraction.text"),
            "linear": importlib.import_module("sklearn.linear_model"),
            "svm": importlib.import_module("sklearn.svm"),
            "nb": importlib.import_module("sklearn.naive_bayes"),
            "pipeline": importlib.import_module("sklearn.pipeline"),
            "selection": importlib.import_module("sklearn.model_selection"),
            "calibration": importlib.import_module("sklearn.calibration"),
            "metrics": importlib.import_module("sklearn.metrics"),
        }
    except ModuleNotFoundError as exc:
        raise RuntimeError("Training needs the optional 'ml' extra: uv sync --extra ml") from exc


def environment_info() -> dict[str, Any]:
    """Hardware and library context for the latency numbers stored in the metadata."""

    def version(package: str) -> str | None:
        try:
            return importlib_metadata.version(package)
        except importlib_metadata.PackageNotFoundError:
            return None

    return {
        "python": platform.python_version(),
        "scikit_learn": version("scikit-learn"),
        "numpy": version("numpy"),
        "platform": platform.platform(),
        "machine": platform.machine(),
        "processor": platform.processor() or None,
        "cpu_count": os.cpu_count(),
    }


def build_pipeline(
    ml: dict[str, Any],
    experiment: Experiment,
    param: float,
    labels: Sequence[str] = (),
    groups: Sequence[str] = (),
) -> Any:  # pragma: no cover
    vectorizer = ml["text"].TfidfVectorizer
    blocks = []
    if "word" in experiment.blocks:
        blocks.append(
            ("word", vectorizer(analyzer=word_analyzer, sublinear_tf=True, lowercase=False))
        )
    if "char" in experiment.blocks:
        blocks.append(
            (
                "char",
                vectorizer(analyzer=char_analyzer, sublinear_tf=True, lowercase=False, min_df=2),
            )
        )
    features = ml["pipeline"].FeatureUnion(blocks)
    if experiment.classifier == "nb":
        classifier = ml["nb"].MultinomialNB(alpha=param)
    elif experiment.classifier == "lr":
        classifier = ml["linear"].LogisticRegression(
            C=param, max_iter=5000, class_weight="balanced", random_state=RANDOM_STATE
        )
    else:
        # Calibration folds must keep template groups together, like the outer CV.
        calibration_splitter = ml["selection"].StratifiedGroupKFold(
            n_splits=3, shuffle=True, random_state=RANDOM_STATE
        )
        calibration_folds = list(calibration_splitter.split(list(labels), list(labels), groups))
        classifier = ml["calibration"].CalibratedClassifierCV(
            ml["svm"].LinearSVC(C=param, class_weight="balanced", random_state=RANDOM_STATE),
            method="sigmoid",
            cv=calibration_folds,
        )
    return ml["pipeline"].Pipeline([("features", features), ("clf", classifier)])


def cross_validate(
    ml: dict[str, Any], experiment: Experiment, train: Split
) -> dict[str, Any]:  # pragma: no cover
    """Group-aware CV on train only; TF-IDF is fit inside each fold by the pipeline."""
    splitter = ml["selection"].StratifiedGroupKFold(
        n_splits=CV_FOLDS, shuffle=True, random_state=RANDOM_STATE
    )
    folds = list(splitter.split(train.texts, train.labels, train.groups))
    by_param: dict[float, list[float]] = {}
    for param in experiment.grid:
        scores = []
        for train_idx, test_idx in folds:
            fold_labels = [train.labels[i] for i in train_idx]
            fold_groups = [train.groups[i] for i in train_idx]
            pipe = build_pipeline(ml, experiment, param, fold_labels, fold_groups)
            pipe.fit([train.texts[i] for i in train_idx], fold_labels)
            pred = pipe.predict([train.texts[i] for i in test_idx])
            truth = [train.labels[i] for i in test_idx]
            scores.append(classification_metrics(truth, list(pred))["macro_f1"])
        by_param[param] = scores
    best_param = max(experiment.grid, key=lambda p: (statistics.fmean(by_param[p]), -p))
    best_scores = by_param[best_param]
    return {
        "best_param": best_param,
        "macro_f1": round(statistics.fmean(best_scores), 4),
        "macro_f1_std": round(statistics.pstdev(best_scores), 4),
        "fold_scores": best_scores,
        "grid": {str(p): round(statistics.fmean(s), 4) for p, s in by_param.items()},
    }


def export_weights(pipeline: Any, decision: dict[str, float]) -> dict[str, Any]:  # pragma: no cover
    features = []
    for name, vectorizer in pipeline.named_steps["features"].transformer_list:
        vocabulary = {str(term): int(idx) for term, idx in vectorizer.vocabulary_.items()}
        features.append(
            {
                "analyzer": name,
                "vocabulary": vocabulary,
                "idf": _round(vectorizer.idf_),
                "sublinear_tf": bool(vectorizer.sublinear_tf),
                "norm": str(vectorizer.norm),
            }
        )
    clf = pipeline.named_steps["clf"]
    if hasattr(clf, "feature_log_prob_"):
        classifier = {
            "type": "multinomial_nb",
            "coef": [_round(row) for row in clf.feature_log_prob_],
            "intercept": _round(clf.class_log_prior_),
        }
    else:
        classifier = {
            "type": "logistic_regression",
            "coef": [_round(row) for row in clf.coef_],
            "intercept": _round(clf.intercept_),
        }
    return {
        "format": WEIGHTS_FORMAT,
        "model_version": MODEL_VERSION,
        "classes": [str(c) for c in clf.classes_],
        "decision": {
            "confidence_threshold": decision["confidence"],
            "margin_threshold": decision["margin"],
        },
        "features": features,
        "classifier": classifier,
    }


def _latency_ms(predict: Any, texts: Sequence[str]) -> dict[str, float]:  # pragma: no cover
    for text in texts[:20]:
        predict(text)
    samples = []
    for text in texts:
        start = time.perf_counter()
        predict(text)
        samples.append((time.perf_counter() - start) * 1000.0)
    return {"p50": round(percentile(samples, 0.5), 3), "p95": round(percentile(samples, 0.95), 3)}


def run_training() -> dict[str, Any]:  # pragma: no cover
    ml = _ml()
    train = load_split("train")
    validation = load_split("validation")
    comparison: list[dict[str, Any]] = []
    fitted: dict[str, Any] = {}
    for experiment in EXPERIMENTS:
        print(f"[{experiment.name}] {experiment.description}")
        started = time.perf_counter()
        cv = cross_validate(ml, experiment, train)
        pipe = build_pipeline(ml, experiment, cv["best_param"], train.labels, train.groups)
        pipe.fit(train.texts, train.labels)
        val_metrics = classification_metrics(
            validation.labels, list(pipe.predict(validation.texts))
        )
        fitted[experiment.name] = pipe
        comparison.append(
            {
                "name": experiment.name,
                "description": experiment.description,
                "best_param": cv["best_param"],
                "param_grid": cv["grid"],
                "cv_macro_f1": cv["macro_f1"],
                "cv_macro_f1_std": cv["macro_f1_std"],
                "cv_fold_scores": cv["fold_scores"],
                "validation_macro_f1": val_metrics["macro_f1"],
                "validation_accuracy": val_metrics["accuracy"],
                "portable": experiment.portable,
                "seconds": round(time.perf_counter() - started, 1),
                "selected": False,
            }
        )
        cv_line = f"CV macro-F1 {cv['macro_f1']} +/- {cv['macro_f1_std']}"
        print(f"    {cv_line}, val {val_metrics['macro_f1']}")

    portable = [c for c in comparison if c["portable"]]
    best = max(portable, key=lambda c: (c["cv_macro_f1"], -len(c["description"])))
    best["selected"] = True
    experiment = next(e for e in EXPERIMENTS if e.name == best["name"])
    started = time.perf_counter()
    pipeline = build_pipeline(ml, experiment, best["best_param"], train.labels, train.groups)
    pipeline.fit(train.texts, train.labels)
    training_seconds = round(time.perf_counter() - started, 2)
    classes = [str(c) for c in pipeline.classes_]

    val_probs = [list(map(float, p)) for p in pipeline.predict_proba(validation.texts)]
    val_index = [classes.index(label) for label in validation.labels]
    val_pred = [classes[max(range(len(p)), key=lambda k: p[k])] for p in val_probs]
    val_metrics = classification_metrics(validation.labels, val_pred)
    thresholds = select_thresholds(val_probs, val_index)
    decision = thresholds["chosen"]

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    ml["joblib"].dump(pipeline, JOBLIB_PATH)
    weights = export_weights(pipeline, decision)
    WEIGHTS_PATH.write_text(
        json.dumps(weights, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    portable_model = PortableIntentModel(weights)
    parity = [
        {
            "text": text,
            "probabilities": [round(float(p), 6) for p in pipeline.predict_proba([text])[0]],
        }
        for text in PARITY_PROBES
    ]
    max_diff = max(
        abs(a - b)
        for text in validation.texts
        for a, b in zip(
            portable_model.predict_proba(text), pipeline.predict_proba([text])[0], strict=True
        )
    )
    metadata = {
        "modelName": "intent_classifier_v2",
        "version": MODEL_VERSION.removeprefix("intent_v"),
        "modelVersion": MODEL_VERSION,
        "algorithm": best["description"],
        "selectedExperiment": best["name"],
        "hyperparameter": best["best_param"],
        "classes": classes,
        "confidenceThreshold": decision["confidence"],
        "marginThreshold": decision["margin"],
        "datasetVersion": dataset_version(),
        "datasetSha256": data_hashes(),
        "isSynthetic": True,
        "weightsSha256": sha256_text_file(WEIGHTS_PATH),
        "joblibSha256": sha256_binary_file(JOBLIB_PATH),
        "trainingData": {
            "train_rows": len(train.texts),
            "validation_rows": len(validation.texts),
            "excluded_context_rows": train.excluded_context_rows + validation.excluded_context_rows,
            "note": "Follow-up rows with context are excluded from this text-only model.",
        },
        "comparison": comparison,
        "evaluation": {
            "status": "validation_only_pending_frozen_challenge",
            "cv": {"macro_f1": best["cv_macro_f1"], "macro_f1_std": best["cv_macro_f1_std"]},
            "validation": val_metrics,
            "validation_v2_0_rows": subset_metrics(validation, val_pred),
            "test": None,
            "challenge": None,
        },
        "calibration": {
            "brier": multiclass_brier(val_probs, val_index),
            "ece_top_label_10_bins": expected_calibration_error(val_probs, val_index),
            "threshold_rule": thresholds["rule"],
            "chosen": decision,
            "grid": thresholds["grid"],
        },
        "runtime": {
            "training_seconds": training_seconds,
            "joblib_latency_ms": _latency_ms(
                lambda t: pipeline.predict_proba([t]), validation.texts
            ),
            "portable_latency_ms": _latency_ms(portable_model.predict_proba, validation.texts),
            "weights_bytes": WEIGHTS_PATH.stat().st_size,
            "joblib_bytes": JOBLIB_PATH.stat().st_size,
            "portable_max_abs_diff_validation": max_diff,
            "environment": environment_info(),
        },
        "parityFixtures": parity,
    }
    METADATA_PATH.write_text(
        json.dumps(metadata, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
    write_notebook(metadata)
    return metadata


def run_final_evaluation() -> dict[str, Any]:  # pragma: no cover
    if not challenge_is_frozen():
        raise SystemExit(
            "challenge_test.csv is not frozen yet (data/intent/raw_manifest.json). Finish the "
            "human review (AI-09) before touching test.csv or the challenge set."
        )
    ml = _ml()
    metadata: dict[str, Any] = json.loads(METADATA_PATH.read_text(encoding="utf-8"))
    pipeline = ml["joblib"].load(JOBLIB_PATH)
    classes = [str(c) for c in pipeline.classes_]
    decision = (metadata["confidenceThreshold"], metadata["marginThreshold"])
    results: dict[str, Any] = {}
    for name in ("test", "challenge_test", SEEN_CHALLENGE_SPLIT):
        split = load_split(name)
        probs = [list(map(float, p)) for p in pipeline.predict_proba(split.texts)]
        pred = [classes[max(range(len(p)), key=lambda k: p[k])] for p in probs]
        metrics = classification_metrics(split.labels, pred)
        metrics["errors"] = [
            {"id": i, "text": t, "true": y, "pred": p, "confidence": round(max(pr), 4)}
            for i, t, y, p, pr in zip(
                split.ids, split.texts, split.labels, pred, probs, strict=True
            )
            if y != p
        ]
        metrics["clarification_rate"] = round(
            sum(decide_clarification(p, *decision) for p in probs) / len(probs), 4
        )
        if name == "challenge_test":
            metrics["ood_checklist"] = [
                {
                    "id": i,
                    "text": t,
                    "pred": p,
                    "rejected": p == "out_of_domain",
                    "needs_clarification": decide_clarification(pr, *decision),
                }
                for i, t, y, p, pr in zip(
                    split.ids, split.texts, split.labels, pred, probs, strict=True
                )
                if y == "out_of_domain"
            ]
        if name == "test":
            results["test_v2_0_rows"] = subset_metrics(split, pred)
        key = {"test": "test", "challenge_test": "challenge"}.get(name, "challenge_v1_seen")
        results[key] = metrics
    results["challenge_v1_seen"]["note"] = (
        "Diagnostic only: challenge v1 errors were inspected after intent_v2.0.0 and v2.1 "
        "training data was written afterwards, so this score is not a held-out reference."
    )
    metadata["evaluation"].update(results)
    metadata["evaluation"]["status"] = "final"
    metadata["datasetSha256"] = data_hashes()
    METADATA_PATH.write_text(
        json.dumps(metadata, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
    write_notebook(metadata)
    return metadata


# ---------------------------------------------------------------- notebook report


def _md(*lines: str) -> dict[str, Any]:
    return {"cell_type": "markdown", "metadata": {}, "source": [f"{line}\n" for line in lines]}


def _code(source: str, output: str) -> dict[str, Any]:
    return {
        "cell_type": "code",
        "execution_count": None,
        "metadata": {},
        "source": [f"{line}\n" for line in source.splitlines()],
        "outputs": [{"name": "stdout", "output_type": "stream", "text": [output]}],
    }


def _metrics_table(metrics: dict[str, Any]) -> list[str]:
    rows = ["| Kelas | Precision | Recall | F1 | Support |", "|---|---:|---:|---:|---:|"]
    for label, values in metrics["per_class"].items():
        rows.append(
            f"| `{label}` | {values['precision']:.3f} | {values['recall']:.3f} | "
            f"{values['f1']:.3f} | {values['support']} |"
        )
    return rows


def _subset_line(metrics: dict[str, Any] | None) -> list[str]:
    if not metrics:
        return []
    return [
        "",
        f"Subset baris dataset v{metrics['dataset_version']} ({metrics['rows']} baris, pembanding "
        f"adil dengan model versi sebelumnya): macro-F1 {metrics['macro_f1']:.4f}, accuracy "
        f"{metrics['accuracy']:.4f}.",
    ]


def write_notebook(metadata: dict[str, Any]) -> None:
    """Write a reproducible report notebook from the training metadata."""
    evaluation = metadata["evaluation"]
    comparison_rows = [
        "| Exp | Konfigurasi | Param | CV macro-F1 (±std) | Val macro-F1 | Dipilih |",
        "|---|---|---:|---:|---:|:---:|",
    ]
    for item in metadata["comparison"]:
        comparison_rows.append(
            f"| {item['name']} | {item['description']} | {item['best_param']} | "
            f"{item['cv_macro_f1']:.4f} ± {item['cv_macro_f1_std']:.4f} | "
            f"{item['validation_macro_f1']:.4f} | {'✔' if item['selected'] else ''} |"
        )
    calibration = metadata["calibration"]
    runtime = metadata["runtime"]
    cells = [
        _md(
            "# Klasifikasi Intent V2 (AI-10)",
            "",
            "Laporan ini dibuat otomatis oleh `apps/ai-service/app/ml/intent/train.py` dari "
            "`intent_metadata.json`.",
            f"Dataset `data/intent` versi {metadata['datasetVersion']} (AI-09). "
            f"Seed {RANDOM_STATE}.",
            "",
            "Protokol: model dipilih lewat `StratifiedGroupKFold(5)` hanya pada `train.csv`, "
            "dengan TF-IDF di-fit di dalam tiap fold. Threshold dipilih di `validation.csv`. "
            "`test.csv` dan `challenge_test.csv` hanya dibaca oleh `evaluate-final` setelah "
            "challenge set beku.",
        ),
        _code(
            "# Reproduksi (dari apps/ai-service)\n"
            "uv run --extra ml python -m app.ml.intent.train train",
            json.dumps(metadata["trainingData"], indent=2),
        ),
        _md("## Perbandingan model", "", *comparison_rows),
        _md(
            "## Validation (model terpilih)",
            "",
            f"Accuracy {evaluation['validation']['accuracy']:.4f}, macro-F1 "
            f"{evaluation['validation']['macro_f1']:.4f}, weighted-F1 "
            f"{evaluation['validation']['weighted_f1']:.4f}.",
            "",
            *_metrics_table(evaluation["validation"]),
            *_subset_line(evaluation.get("validation_v2_0_rows")),
        ),
        _code(
            "# Confusion matrix validation (baris = label benar)",
            json.dumps(evaluation["validation"]["confusion_matrix"], indent=1),
        ),
        _md(
            "## Kalibrasi & threshold",
            "",
            f"- Brier multikelas: {calibration['brier']}",
            f"- ECE top-label (10 bin): {calibration['ece_top_label_10_bins']}",
            f"- Aturan: {calibration['threshold_rule']}",
            f"- Terpilih: confidence ≥ {calibration['chosen']['confidence']}, margin top1-top2 ≥ "
            f"{calibration['chosen']['margin']} (coverage {calibration['chosen']['coverage']}, "
            f"selective accuracy {calibration['chosen']['selective_accuracy']})",
            "",
            "Angka 0,60 dari V1 tidak disalin. Threshold ini dipilih dari data validation "
            "sintetis, jadi perlu dicek ulang dengan percakapan nyata.",
        ),
        _md(
            "## Runtime",
            "",
            f"- Training model terpilih: {runtime['training_seconds']} s",
            f"- Latensi joblib p50/p95: {runtime['joblib_latency_ms']['p50']} / "
            f"{runtime['joblib_latency_ms']['p95']} ms",
            f"- Latensi portable JSON p50/p95: {runtime['portable_latency_ms']['p50']} / "
            f"{runtime['portable_latency_ms']['p95']} ms",
            f"- Ukuran artifact: weights JSON {runtime['weights_bytes']} B, joblib "
            f"{runtime['joblib_bytes']} B",
            f"- Selisih maksimum probabilitas joblib vs JSON (validation): "
            f"{runtime['portable_max_abs_diff_validation']:.2e}",
        ),
    ]
    if evaluation["status"] == "final":
        sections = (
            ("test", "Held-out test"),
            ("challenge", "Challenge set independen (v2, beku)"),
            ("challenge_v1_seen", "Challenge v1 (sudah terlihat, hanya diagnosis)"),
        )
        for name, title in sections:
            metrics = evaluation.get(name)
            if not metrics:
                continue
            cells.append(
                _md(
                    f"## {title}",
                    "",
                    f"Accuracy {metrics['accuracy']:.4f}, macro-F1 {metrics['macro_f1']:.4f}, "
                    f"clarification rate {metrics['clarification_rate']:.4f}.",
                    "",
                    *_metrics_table(metrics),
                    *_subset_line(evaluation.get("test_v2_0_rows") if name == "test" else None),
                    *(["", f"_{metrics['note']}_"] if metrics.get("note") else []),
                )
            )
            cells.append(_code(f"# Error analysis {name}", json.dumps(metrics["errors"], indent=1)))
    else:
        cells.append(
            _md(
                "## Test & challenge",
                "",
                "**Belum dievaluasi.** Evaluasi final menunggu challenge set dibekukan "
                "(`frozen: true` di `data/intent/raw_manifest.json`).",
            )
        )
    notebook = {
        "cells": cells,
        "metadata": {
            "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
            "language_info": {"name": "python", "version": "3.12"},
        },
        "nbformat": 4,
        "nbformat_minor": 5,
    }
    NOTEBOOK_PATH.parent.mkdir(parents=True, exist_ok=True)
    NOTEBOOK_PATH.write_text(
        json.dumps(notebook, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )


def main(argv: Sequence[str] | None = None) -> int:  # pragma: no cover
    parser = argparse.ArgumentParser(description="AI-10 V2 intent classifier pipeline")
    parser.add_argument("command", choices=("train", "evaluate-final"))
    args = parser.parse_args(argv)
    result = run_training() if args.command == "train" else run_final_evaluation()
    summary = {
        "selected": result["selectedExperiment"],
        "status": result["evaluation"]["status"],
        "validation_macro_f1": result["evaluation"]["validation"]["macro_f1"],
        "thresholds": [result["confidenceThreshold"], result["marginThreshold"]],
    }
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
