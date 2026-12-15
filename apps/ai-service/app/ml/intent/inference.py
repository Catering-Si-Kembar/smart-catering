"""Inference service for the V2 6-class intent classifier with dual-artifact support (AI-10).

``intent_model.joblib`` (scikit-learn, git-ignored) is preferred when the optional ``ml`` extra
is installed; otherwise the committed ``intent_model_weights.json`` runs in pure Python. Both
use the analyzers from :mod:`app.ml.intent.preprocess`, so they yield the same probabilities.
"""

from __future__ import annotations

import hashlib
import importlib
import json
import logging
import math
from collections.abc import Sequence
from pathlib import Path
from typing import Any, Final, cast

from app.contracts import (
    IntentCandidate,
    IntentEvaluationSummary,
    IntentLabel,
    IntentMetadataData,
    IntentModelComparison,
    IntentPredictData,
)
from app.ml.intent.preprocess import ANALYZERS

INTENT_CLASSES: Final[tuple[str, ...]] = (
    "product_inquiry",
    "transaction",
    "complaint",
    "business_operations",
    "other",
    "out_of_domain",
)
WEIGHTS_FORMAT: Final[str] = "smart-catering-intent-weights/1"
TOP_K: Final[int] = 3
ARTIFACTS_DIR: Final[Path] = Path(__file__).resolve().parent / "artifacts"


class IntentArtifactMissingError(RuntimeError):
    """Raised when intent model artifacts are missing, corrupt or fail validation."""


logger = logging.getLogger("smart_catering.ai_service")


def sha256_binary_file(path: Path) -> str:
    """Raw-bytes SHA256 for binary artifacts such as the joblib pipeline."""
    return hashlib.sha256(path.read_bytes()).hexdigest()


def import_joblib() -> Any:  # pragma: no cover - thin wrapper, patched in tests
    return importlib.import_module("joblib")


def sha256_text_file(path: Path) -> str:
    """SHA256 with LF line endings, so Windows checkouts and CI agree."""
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def softmax(scores: Sequence[float]) -> list[float]:
    peak = max(scores)
    exps = [math.exp(s - peak) for s in scores]
    total = sum(exps)
    return [e / total for e in exps]


def decide_clarification(
    probabilities: Sequence[float], confidence_threshold: float, margin_threshold: float
) -> bool:
    """Clarify when top-1 confidence is low or the top-1/top-2 margin is too small."""
    ordered = sorted(probabilities, reverse=True)
    top1 = ordered[0]
    top2 = ordered[1] if len(ordered) > 1 else 0.0
    return top1 < confidence_threshold or (top1 - top2) < margin_threshold


class PortableIntentModel:
    """Pure-Python replica of the sklearn TF-IDF FeatureUnion + linear classifier."""

    def __init__(self, weights: dict[str, Any]) -> None:
        if weights.get("format") != WEIGHTS_FORMAT:
            raise IntentArtifactMissingError("Unsupported intent weights format.")
        self.classes: list[str] = [str(c) for c in weights["classes"]]
        self.blocks: list[dict[str, Any]] = []
        offset = 0
        for block in weights["features"]:
            analyzer = ANALYZERS.get(str(block["analyzer"]))
            if analyzer is None:
                raise IntentArtifactMissingError(f"Unknown analyzer {block['analyzer']!r}.")
            vocabulary = {str(k): int(v) for k, v in block["vocabulary"].items()}
            self.blocks.append(
                {
                    "analyzer": analyzer,
                    "vocabulary": vocabulary,
                    "idf": [float(v) for v in block["idf"]],
                    "sublinear_tf": bool(block.get("sublinear_tf", False)),
                    "offset": offset,
                }
            )
            offset += len(block["idf"])
        self.n_features = offset
        classifier = weights["classifier"]
        self.classifier_type = str(classifier["type"])
        if self.classifier_type not in {"logistic_regression", "multinomial_nb"}:
            raise IntentArtifactMissingError(f"Unsupported classifier {self.classifier_type!r}.")
        self.coef: list[list[float]] = [[float(v) for v in row] for row in classifier["coef"]]
        self.intercept: list[float] = [float(v) for v in classifier["intercept"]]
        if len(self.coef) != len(self.classes) or len(self.intercept) != len(self.classes):
            raise IntentArtifactMissingError("Classifier shape does not match classes.")
        if any(len(row) != self.n_features for row in self.coef):
            raise IntentArtifactMissingError("Classifier width does not match feature count.")

    def features(self, text: str) -> dict[int, float]:
        merged: dict[int, float] = {}
        for block in self.blocks:
            counts: dict[int, int] = {}
            vocabulary: dict[str, int] = block["vocabulary"]
            for gram in block["analyzer"](text):
                index = vocabulary.get(gram)
                if index is not None:
                    counts[index] = counts.get(index, 0) + 1
            values: dict[int, float] = {}
            idf: list[float] = block["idf"]
            for index, count in counts.items():
                tf = 1.0 + math.log(count) if block["sublinear_tf"] else float(count)
                values[index] = tf * idf[index]
            norm = math.sqrt(sum(v * v for v in values.values()))
            offset: int = block["offset"]
            for index, value in values.items():
                merged[offset + index] = value / norm if norm > 0.0 else value
        return merged

    def predict_proba(self, text: str) -> list[float]:
        features = self.features(text)
        scores = [
            self.intercept[k] + sum(value * row[index] for index, value in features.items())
            for k, row in enumerate(self.coef)
        ]
        return softmax(scores)


class IntentClassifierService:
    """Singleton-friendly intent prediction service with artifact validation and fail-safe."""

    def __init__(self, *, artifacts_dir: Path | None = None, prefer_joblib: bool = True) -> None:
        self.artifacts_dir = artifacts_dir if artifacts_dir is not None else ARTIFACTS_DIR
        self.prefer_joblib = prefer_joblib
        self.joblib_path = self.artifacts_dir / "intent_model.joblib"
        self.weights_path = self.artifacts_dir / "intent_model_weights.json"
        self.metadata_path = self.artifacts_dir / "intent_metadata.json"
        self._metadata: dict[str, Any] | None = None
        self._portable: PortableIntentModel | None = None
        self._pipeline: Any | None = None
        self._classes: list[str] = list(INTENT_CLASSES)
        self.confidence_threshold = 0.5
        self.margin_threshold = 0.0
        self.model_version = "unavailable"
        self.backend: str | None = None
        self.load_error: str | None = None
        try:
            self._load()
        except IntentArtifactMissingError as exc:
            self.load_error = str(exc)
            self.backend = None

    @property
    def is_available(self) -> bool:
        return self.backend is not None

    def _load(self) -> None:
        if not self.metadata_path.is_file() or not self.weights_path.is_file():
            raise IntentArtifactMissingError(f"Intent artifacts not found in {self.artifacts_dir}")
        try:
            metadata = json.loads(self.metadata_path.read_text(encoding="utf-8"))
            weights = json.loads(self.weights_path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise IntentArtifactMissingError(f"Intent artifacts are not valid JSON: {exc}") from exc
        expected = metadata.get("weightsSha256")
        if expected != sha256_text_file(self.weights_path):
            raise IntentArtifactMissingError("Intent weights checksum does not match metadata.")
        classes = [str(c) for c in weights.get("classes", [])]
        if sorted(classes) != sorted(INTENT_CLASSES) or classes != metadata.get("classes"):
            raise IntentArtifactMissingError("Intent class labels do not match the V2 schema.")
        self._metadata = metadata
        self._classes = classes
        decision = weights.get("decision", {})
        self.confidence_threshold = float(decision.get("confidence_threshold", 0.5))
        self.margin_threshold = float(decision.get("margin_threshold", 0.0))
        self.model_version = str(weights.get("model_version", "unknown"))
        try:
            self._portable = PortableIntentModel(weights)
        except (KeyError, TypeError, ValueError) as exc:
            raise IntentArtifactMissingError(f"Intent weights are malformed: {exc}") from exc
        self.backend = "portable_json"
        if self.prefer_joblib and self.joblib_path.is_file():
            self._try_load_joblib()

    def _try_load_joblib(self) -> None:
        """Serve the joblib pipeline only if it is the exact file recorded in the metadata.

        A stale or foreign ``intent_model.joblib`` is never unpickled: on a missing or
        mismatching ``joblibSha256`` the service keeps the verified portable JSON backend.
        """
        expected = (self._metadata or {}).get("joblibSha256")
        if not expected or expected != sha256_binary_file(self.joblib_path):
            reason = "missing_checksum" if not expected else "checksum_mismatch"
            self._log_joblib_rejected(reason)
            return
        try:
            pipeline = import_joblib().load(self.joblib_path)
        except Exception:  # any unpickling failure falls back to portable JSON
            self._log_joblib_rejected("load_failed")
            return
        if [str(c) for c in getattr(pipeline, "classes_", [])] != self._classes:
            self._log_joblib_rejected("class_mismatch")
            return
        self._pipeline = pipeline
        self.backend = "joblib"

    def _log_joblib_rejected(self, reason: str) -> None:
        payload = {
            "event": "intent_joblib_rejected",
            "reason": reason,
            "fallback": "portable_json",
            "modelVersion": self.model_version,
        }
        logger.warning(json.dumps(payload, separators=(",", ":")))

    def predict_proba(self, text: str) -> list[float]:
        if self._pipeline is not None:
            return [float(p) for p in self._pipeline.predict_proba([text])[0]]
        if self._portable is None:
            raise IntentArtifactMissingError(self.load_error or "Intent model is unavailable.")
        return self._portable.predict_proba(text)

    def predict(self, text: str) -> IntentPredictData:
        stripped = text.strip()
        if not stripped:
            raise ValueError("Input text must not be empty.")
        if not self.is_available:
            raise IntentArtifactMissingError(self.load_error or "Intent model is unavailable.")
        probabilities = self.predict_proba(stripped)
        ranked = sorted(zip(self._classes, probabilities, strict=True), key=lambda p: -p[1])
        candidates = [
            IntentCandidate(intent=cast(IntentLabel, label), probability=round(prob, 4))
            for label, prob in ranked[:TOP_K]
        ]
        return IntentPredictData(
            intent=cast(IntentLabel, ranked[0][0]),
            confidence=round(ranked[0][1], 4),
            top_candidates=candidates,
            needs_clarification=decide_clarification(
                probabilities, self.confidence_threshold, self.margin_threshold
            ),
            model_version=self.model_version,
        )

    def get_metadata(self) -> IntentMetadataData:
        if self._metadata is None:
            raise IntentArtifactMissingError(self.load_error or "Intent metadata is unavailable.")
        raw = self._metadata
        evaluation = raw.get("evaluation", {})
        return IntentMetadataData(
            modelName=str(raw["modelName"]),
            version=str(raw["version"]),
            modelVersion=str(raw["modelVersion"]),
            algorithm=str(raw["algorithm"]),
            classes=[cast(IntentLabel, c) for c in raw["classes"]],
            confidenceThreshold=float(raw["confidenceThreshold"]),
            marginThreshold=float(raw["marginThreshold"]),
            datasetVersion=str(raw["datasetVersion"]),
            isSynthetic=bool(raw.get("isSynthetic", True)),
            backend=self.backend or "unavailable",
            evaluation=IntentEvaluationSummary(
                status=str(evaluation.get("status", "unknown")),
                cvMacroF1=_optional_float(evaluation.get("cv", {}).get("macro_f1")),
                validationMacroF1=_optional_float(evaluation.get("validation", {}).get("macro_f1")),
                validationAccuracy=_optional_float(
                    evaluation.get("validation", {}).get("accuracy")
                ),
                testMacroF1=_optional_float((evaluation.get("test") or {}).get("macro_f1")),
                challengeMacroF1=_optional_float(
                    (evaluation.get("challenge") or {}).get("macro_f1")
                ),
            ),
            comparison=[
                IntentModelComparison(
                    name=str(item["name"]),
                    description=str(item["description"]),
                    cvMacroF1=float(item["cv_macro_f1"]),
                    cvMacroF1Std=float(item["cv_macro_f1_std"]),
                    validationMacroF1=float(item["validation_macro_f1"]),
                    selected=bool(item.get("selected", False)),
                )
                for item in raw.get("comparison", [])
            ],
        )


def _optional_float(value: Any) -> float | None:
    return None if value is None else float(value)
