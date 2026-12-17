"""Inference service for customer feedback sentiment classification with dual-artifact support."""

from __future__ import annotations

import hashlib
import importlib
import json
import math
import re
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from app.contracts import (
    SentimentBatchItemRequest,
    SentimentBatchItemResult,
    SentimentLabel,
    SentimentPredictData,
    SentimentProbabilities,
)
from app.ml.sentiment.preprocess import (
    SENTIMENT_ANALYZERS,
    normalize_sentiment_text,
    tokenize_sentiment_text,
)

_NON_ALNUM_PATTERN = re.compile(r"[^0-9a-zA-Z]")
_CONTRAST_SPLIT_PATTERN = re.compile(
    r"\b(?:tetapi|tapi|namun|hanya\s+saja|cuma\s+sayang|sayangnya|sayang|cuman|cuma|padahal|tp|cmn)\b",
    flags=re.IGNORECASE,
)
_NEGATION_TOKENS: frozenset[str] = frozenset(
    {"tidak", "tak", "gak", "ga", "nggak", "ngga", "gk", "ndak", "belum", "tanpa", "bukan", "tiada"}
)
_CRITICAL_COMPLAINT_TOKENS: frozenset[str] = frozenset(
    {
        "telat",
        "terlambat",
        "molor",
        "basi",
        "dingin",
        "lupa",
        "kurang",
        "penyok",
        "lecek",
        "bocor",
        "tumpah",
        "plastik",
        "rambut",
        "ulat",
        "hambar",
        "keasinan",
        "asin",
        "gosong",
        "alot",
        "ketuker",
        "tertukar",
        "melempem",
        "kecut",
        "tengik",
        "bau",
        "asam",
        "sedikit",
        "dikit",
        "kecil",
        "keras",
        "lembek",
        "berantakan",
        "kecewa",
        "salah",
        "komplain",
        "berminyak",
        "amis",
        "mentah",
    }
)


def extract_post_contrast_clause(text: str) -> str | None:
    """Return the clause following the last contrast conjunction, if meaningful."""
    matches = list(_CONTRAST_SPLIT_PATTERN.finditer(text))
    if not matches:
        return None
    tail = text[matches[-1].end() :].strip(" ,.;:!?-")
    if len(tokenize_sentiment_text(tail)) < 2:
        return None
    return tail


def has_unnegated_complaint_signal(clause: str) -> bool:
    """Detect critical kitchen/delivery defect terms not preceded by a negation token."""
    tokens = tokenize_sentiment_text(clause)
    for idx, tok in enumerate(tokens):
        if tok in _CRITICAL_COMPLAINT_TOKENS:
            window_start = max(0, idx - 3)
            preceding = tokens[window_start:idx]
            if any(p in _NEGATION_TOKENS for p in preceding):
                continue
            return True
    return False


def apply_contrast_complaint_guard(
    cleaned_text: str,
    p_pos_full: float,
    score_clause_fn: Any,
    *,
    needs_attention_threshold: float = 0.75,
) -> tuple[float, float, SentimentLabel, float, bool]:
    """Adjust sentiment probability when a post-contrast clause carries a real complaint."""
    p_pos_eff = max(0.0, min(1.0, float(p_pos_full)))
    p_neg_eff = 1.0 - p_pos_eff

    post_clause = extract_post_contrast_clause(cleaned_text)
    if post_clause is not None:
        has_defect = has_unnegated_complaint_signal(post_clause)
        if has_defect:
            p_pos_post = max(0.0, min(1.0, float(score_clause_fn(post_clause))))
            p_neg_post = 1.0 - p_pos_post
            if p_neg_post >= 0.35:
                p_neg_eff = max(p_neg_eff, p_neg_post, min(0.88, needs_attention_threshold + 0.05))
                p_pos_eff = 1.0 - p_neg_eff
        else:
            # Pure ML check for strong negative post-contrast clauses without negation traps
            tokens = tokenize_sentiment_text(post_clause)
            if len(tokens) >= 3 and not any(t in _NEGATION_TOKENS for t in tokens[:2]):
                p_pos_post = max(0.0, min(1.0, float(score_clause_fn(post_clause))))
                p_neg_post = 1.0 - p_pos_post
                if p_neg_post >= 0.75:
                    p_neg_eff = max(p_neg_eff, p_neg_post)
                    p_pos_eff = 1.0 - p_neg_eff

    p_pos = round(p_pos_eff, 4)
    p_neg = round(1.0 - p_pos, 4)
    sentiment: SentimentLabel = "positive" if p_pos >= p_neg else "negative"
    score = p_pos if sentiment == "positive" else p_neg
    needs_attention = (sentiment == "negative") and (score >= needs_attention_threshold)
    return p_pos, p_neg, sentiment, score, needs_attention


class SentimentArtifactMissingError(RuntimeError):
    """Raised when required sentiment model artifacts cannot be loaded from disk."""


class SentimentClassifierService:
    """Service providing customer feedback sentiment prediction with dual-artifact fallback."""

    def __init__(
        self,
        *,
        artifacts_dir: Path | None = None,
        prefer_joblib: bool = True,
    ) -> None:
        self.artifacts_dir = (
            artifacts_dir
            if artifacts_dir is not None
            else Path(__file__).resolve().parent / "artifacts"
        )
        self.prefer_joblib = prefer_joblib
        self.joblib_path = self.artifacts_dir / "sentiment_model.joblib"
        self.weights_path = self.artifacts_dir / "sentiment_model_weights.json"
        self.metadata_path = self.artifacts_dir / "sentiment_metadata.json"

        self._joblib_pipeline: Any | None = None
        self._weights: dict[str, Any] | None = None
        self._available = False
        self._needs_attention_threshold: float = 0.75
        self._model_version: str = "sentiment_lr_v1.0"

        self._load_artifacts()

    def _load_artifacts(self) -> None:
        if self.weights_path.is_file():
            try:
                w = json.loads(self.weights_path.read_text(encoding="utf-8"))
                self._needs_attention_threshold = float(w.get("needs_attention_threshold", 0.75))
                self._model_version = str(w.get("model_version", "sentiment_lr_v1.0"))
            except Exception:  # pragma: no cover
                pass
        elif self.metadata_path.is_file():
            try:
                m = json.loads(self.metadata_path.read_text(encoding="utf-8"))
                self._needs_attention_threshold = float(m.get("needsAttentionThreshold", 0.75))
                self._model_version = str(
                    m.get("modelVersion", m.get("version", "sentiment_lr_v1.0"))
                )
            except Exception:  # pragma: no cover
                pass

        expected_sha256: str | None = None
        if self.metadata_path.is_file():
            try:
                meta_obj = json.loads(self.metadata_path.read_text(encoding="utf-8"))
                raw_sha = meta_obj.get("joblib_sha256") or meta_obj.get("artifact_sha256")
                if isinstance(raw_sha, str) and len(raw_sha.strip()) == 64:
                    expected_sha256 = raw_sha.strip().lower()
            except Exception:  # pragma: no cover
                pass

        if self.prefer_joblib and self.joblib_path.is_file():
            try:
                if expected_sha256 is not None:
                    actual_sha256 = hashlib.sha256(self.joblib_path.read_bytes()).hexdigest()
                    if actual_sha256 != expected_sha256:
                        raise ValueError("Sentiment joblib SHA-256 checksum mismatch.")
                joblib_module = importlib.import_module("joblib")
                self._joblib_pipeline = joblib_module.load(self.joblib_path)
                self._available = True
                return
            except Exception:  # pragma: no cover
                self._joblib_pipeline = None

        if self.weights_path.is_file():
            try:
                self._weights = json.loads(self.weights_path.read_text(encoding="utf-8"))
                self._available = True
                return
            except Exception:  # pragma: no cover
                self._weights = None

        self._available = False

    def get_metadata(self) -> dict[str, Any]:
        """Load and return sentiment evaluation metadata."""
        if not self.metadata_path.is_file():
            raise SentimentArtifactMissingError(
                f"Metadata artifact not found at {self.metadata_path}"
            )

        try:
            return json.loads(self.metadata_path.read_text(encoding="utf-8"))  # type: ignore[no-any-return]
        except Exception as exc:  # pragma: no cover
            raise SentimentArtifactMissingError(f"Failed to read metadata artifact: {exc}") from exc

    def predict(self, text: str) -> SentimentPredictData:
        """Classify customer feedback text as positive or negative."""
        if not self._available:
            raise SentimentArtifactMissingError(
                f"No usable model artifacts found in {self.artifacts_dir}"
            )

        stripped = text.strip()
        meaningful_chars = _NON_ALNUM_PATTERN.sub("", stripped)
        normalized = normalize_sentiment_text(stripped)
        if len(stripped) < 3 or len(meaningful_chars) < 3 or len(normalized) < 3:
            raise ValueError("Input review text must contain at least 3 meaningful characters.")

        if self._joblib_pipeline is not None:
            return self._predict_with_joblib(text, stripped)

        if self._weights is not None:
            return self._predict_with_portable_weights(text, stripped)

        raise SentimentArtifactMissingError("Classifier model artifacts are unavailable.")

    def _raw_joblib_p_pos(self, text_input: str) -> float:
        pipeline = self._joblib_pipeline
        assert pipeline is not None
        classes = list(getattr(pipeline, "classes_", ["negative", "positive"]))
        proba = pipeline.predict_proba([text_input])[0]
        prob_dict = {str(cls_name): float(p) for cls_name, p in zip(classes, proba, strict=False)}
        return prob_dict.get("positive", 0.0)

    def _predict_with_joblib(self, original_text: str, cleaned_text: str) -> SentimentPredictData:
        p_pos_raw = self._raw_joblib_p_pos(cleaned_text)
        use_guard = bool((self._weights or {}).get("contrast_guard", True))
        if use_guard:
            p_pos, p_neg, sentiment, score, needs_attention = apply_contrast_complaint_guard(
                cleaned_text,
                p_pos_raw,
                self._raw_joblib_p_pos,
                needs_attention_threshold=self._needs_attention_threshold,
            )
        else:
            p_pos = round(p_pos_raw, 4)
            p_neg = round(1.0 - p_pos, 4)
            sentiment = "positive" if p_pos >= p_neg else "negative"
            score = p_pos if sentiment == "positive" else p_neg
            needs_attention = (sentiment == "negative") and (
                score >= self._needs_attention_threshold
            )

        return SentimentPredictData(
            text=original_text,
            sentiment=sentiment,
            score=score,
            probabilities=SentimentProbabilities(positive=p_pos, negative=p_neg),
            needsAttention=needs_attention,
        )

    def _raw_portable_p_pos(self, cleaned_text: str) -> float:
        weights = self._weights
        assert weights is not None

        features: dict[int, float] = {}
        if "features" in weights and isinstance(weights["features"], list):
            offset = 0
            for block in weights["features"]:
                analyzer = SENTIMENT_ANALYZERS[str(block["analyzer"])]
                vocab: dict[str, int] = block["vocabulary"]
                idf_list: list[float] = block["idf"]
                sublinear_tf = bool(block.get("sublinear_tf", False))
                norm_type = str(block.get("norm", "l2"))
                counts: dict[int, int] = {}
                for term in analyzer(cleaned_text):
                    idx = vocab.get(term)
                    if idx is not None:
                        counts[idx] = counts.get(idx, 0) + 1
                block_feats: dict[int, float] = {}
                for idx, count in counts.items():
                    tf = (1.0 + math.log(count)) if (sublinear_tf and count > 0) else float(count)
                    block_feats[idx] = tf * idf_list[idx]
                if norm_type == "l2" and block_feats:
                    norm_val = math.sqrt(sum(v * v for v in block_feats.values()))
                    if norm_val > 0.0:
                        block_feats = {idx: v / norm_val for idx, v in block_feats.items()}
                for idx, val in block_feats.items():
                    features[offset + idx] = val
                offset += len(idf_list)
        else:
            vec_meta = weights["vectorizer"]
            vocab = vec_meta["vocabulary"]
            idf_list = vec_meta["idf"]
            ngram_min, ngram_max = vec_meta.get("ngram_range", [1, 1])
            sublinear_tf = bool(vec_meta.get("sublinear_tf", False))
            norm_type = str(vec_meta.get("norm", "l2"))

            tokens = tokenize_sentiment_text(cleaned_text)

            counts = {}
            n_tokens = len(tokens)
            for n in range(ngram_min, ngram_max + 1):
                for i in range(n_tokens - n + 1):
                    ngram = " ".join(tokens[i : i + n])
                    if ngram in vocab:
                        idx = vocab[ngram]
                        counts[idx] = counts.get(idx, 0) + 1

            for idx, count in counts.items():
                tf = (1.0 + math.log(count)) if (sublinear_tf and count > 0) else float(count)
                features[idx] = tf * idf_list[idx]

            if norm_type == "l2" and features:
                sum_sq = sum(v * v for v in features.values())
                norm_val = math.sqrt(sum_sq)
                if norm_val > 0.0:
                    features = {idx: v / norm_val for idx, v in features.items()}

        clf_meta = weights["classifier"]
        clf_type = clf_meta.get("type", "logistic_regression")

        if clf_type == "logistic_regression":
            coef: list[float] = clf_meta["coef"]
            intercept: float = float(clf_meta["intercept"])
            dot_product = sum(features[idx] * coef[idx] for idx in features if idx < len(coef))
            z = dot_product + intercept
            if z >= 40.0:
                return 1.0
            if z <= -40.0:
                return 0.0
            return 1.0 / (1.0 + math.exp(-z))
        if clf_type == "multinomial_nb":  # pragma: no cover
            feature_log_prob: list[list[float]] = clf_meta["feature_log_prob"]
            class_log_prior: list[float] = clf_meta["class_log_prior"]
            classes: list[str] = clf_meta.get("classes", ["negative", "positive"])

            log_probs: list[float] = []
            for class_idx in range(len(classes)):
                lp = class_log_prior[class_idx]
                class_feat_lp = feature_log_prob[class_idx]
                for idx, val in features.items():
                    if idx < len(class_feat_lp):
                        lp += val * class_feat_lp[idx]
                log_probs.append(lp)

            max_lp = max(log_probs)
            exp_probs = [math.exp(lp - max_lp) for lp in log_probs]
            sum_exp = sum(exp_probs)
            probs = [ep / sum_exp for ep in exp_probs]
            prob_map = {cls_name: probs[i] for i, cls_name in enumerate(classes)}
            return prob_map.get("positive", 0.0)
        raise NotImplementedError(f"Unsupported classifier type: {clf_type}")

    def _predict_with_portable_weights(
        self, original_text: str, cleaned_text: str
    ) -> SentimentPredictData:
        weights = self._weights
        assert weights is not None

        p_pos_raw = self._raw_portable_p_pos(cleaned_text)
        use_guard = bool(weights.get("contrast_guard", True))
        if use_guard:
            p_pos, p_neg, sentiment, score, needs_attention = apply_contrast_complaint_guard(
                cleaned_text,
                p_pos_raw,
                self._raw_portable_p_pos,
                needs_attention_threshold=self._needs_attention_threshold,
            )
        else:
            p_pos = round(p_pos_raw, 4)
            p_neg = round(1.0 - p_pos, 4)
            sentiment = "positive" if p_pos >= p_neg else "negative"
            score = p_pos if sentiment == "positive" else p_neg
            needs_attention = (sentiment == "negative") and (
                score >= self._needs_attention_threshold
            )

        return SentimentPredictData(
            text=original_text,
            sentiment=sentiment,
            score=score,
            probabilities=SentimentProbabilities(positive=p_pos, negative=p_neg),
            needsAttention=needs_attention,
        )

    def predict_batch(
        self, items: Sequence[SentimentBatchItemRequest]
    ) -> list[SentimentBatchItemResult]:
        """Perform batch sentiment classification on customer feedback items."""
        if not items:
            raise ValueError("Batch request items must not be empty.")
        if len(items) > 100:
            raise ValueError("Batch request items must not exceed 100 items.")

        results: list[SentimentBatchItemResult] = []
        for item in items:
            pred = self.predict(item.text)
            results.append(
                SentimentBatchItemResult(
                    id=item.id,
                    sentiment=pred.sentiment,
                    score=pred.score,
                    needsAttention=pred.needsAttention,
                )
            )
        return results
