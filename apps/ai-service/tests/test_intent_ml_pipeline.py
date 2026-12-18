from __future__ import annotations

import hashlib
import importlib.util
import json
import logging
import shutil
import time
from pathlib import Path
from typing import Any

import pytest

from app.ml.intent import inference as intent_inference
from app.ml.intent import train as intent_train
from app.ml.intent.inference import (
    ARTIFACTS_DIR,
    INTENT_CLASSES,
    IntentArtifactMissingError,
    IntentClassifierService,
    PortableIntentModel,
    decide_clarification,
    sha256_binary_file,
    sha256_text_file,
    softmax,
)
from app.ml.intent.preprocess import (
    NEGATION_TOKENS,
    char_ngrams,
    normalize_text,
    tokenize,
    word_ngrams,
)
from app.ml.intent.train import (
    classification_metrics,
    expected_calibration_error,
    load_split,
    multiclass_brier,
    percentile,
    select_thresholds,
)

METADATA = json.loads((ARTIFACTS_DIR / "intent_metadata.json").read_text(encoding="utf-8"))
WEIGHTS = json.loads((ARTIFACTS_DIR / "intent_model_weights.json").read_text(encoding="utf-8"))


def _copy_artifacts(tmp_path: Path) -> Path:
    target = tmp_path / "artifacts"
    target.mkdir()
    for name in ("intent_model_weights.json", "intent_metadata.json"):
        shutil.copy(ARTIFACTS_DIR / name, target / name)
    return target


# ---------------------------------------------------------------- preprocessing


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Saya pesan GAK pedas", "saya pesan tidak pedas"),
        ("nggak jadi", "tidak jadi"),
        ("blm lunas", "belum lunas"),
        ("bkn yg itu", "bukan yang itu"),
        ("jgn pakai micin", "jangan pakai micin"),
    ],
)
def test_normalize_keeps_and_canonicalizes_negation(raw: str, expected: str) -> None:
    assert normalize_text(raw) == expected


def test_negation_tokens_survive_tokenization() -> None:
    tokens = tokenize("Tidak, belum, bukan, jangan, tanpa santan")
    assert NEGATION_TOKENS <= set(tokens)


def test_normalize_handles_unicode_numbers_and_letter_runs() -> None:
    assert normalize_text("ＨＡＬＯOOO min!!") == "halo min"
    assert normalize_text("Total 150 box Rp3.750.000") == "total num box rp num"
    assert normalize_text("makasih") == "terima kasih"


def test_word_and_char_ngrams() -> None:
    assert word_ngrams("ada menu ayam") == ["ada", "menu", "ayam", "ada menu", "menu ayam"]
    grams = char_ngrams("ya")
    assert " ya" in grams and "ya " in grams and " ya " in grams
    assert all(len(g) <= 5 for g in char_ngrams("pesanan"))


# ---------------------------------------------------------------- decision & metrics helpers


def test_softmax_is_a_distribution() -> None:
    probs = softmax([2.0, 1.0, -1.0])
    assert abs(sum(probs) - 1.0) < 1e-12
    assert probs[0] > probs[1] > probs[2]


@pytest.mark.parametrize(
    ("probs", "tau", "margin", "expected"),
    [
        ([0.60, 0.30, 0.10], 0.55, 0.20, False),
        ([0.55, 0.30, 0.15], 0.55, 0.20, False),  # top-1 exactly at threshold: accept
        ([0.54, 0.30, 0.16], 0.55, 0.20, True),  # just below threshold: clarify
        ([0.50, 0.10, 0.40], 0.55, 0.00, True),
        ([0.90, 0.05, 0.05], 0.55, 0.20, False),
        ([0.56, 0.44, 0.00], 0.55, 0.20, True),
    ],
)
def test_needs_clarification_boundaries(
    probs: list[float], tau: float, margin: float, expected: bool
) -> None:
    assert decide_clarification(probs, tau, margin) is expected


def test_classification_metrics_macro_and_confusion() -> None:
    classes = ("a", "b")
    metrics = classification_metrics(["a", "a", "b", "b"], ["a", "b", "b", "b"], classes)
    assert metrics["accuracy"] == 0.75
    assert metrics["per_class"]["a"] == {
        "precision": 1.0,
        "recall": 0.5,
        "f1": 0.6667,
        "support": 2,
    }
    assert metrics["confusion_matrix"]["matrix"] == [[1, 1], [0, 2]]
    assert metrics["macro_f1"] == round((0.6667 + 0.8) / 2, 4)


def test_brier_and_ece_on_perfect_and_overconfident_predictions() -> None:
    assert multiclass_brier([[1.0, 0.0], [0.0, 1.0]], [0, 1]) == 0.0
    assert expected_calibration_error([[1.0, 0.0], [0.0, 1.0]], [0, 1]) == 0.0
    assert expected_calibration_error([[0.95, 0.05], [0.95, 0.05]], [1, 1]) == 0.95


def test_select_thresholds_prefers_coverage_under_accuracy_target() -> None:
    probs = [[0.9, 0.1]] * 8 + [[0.52, 0.48]] * 2
    truth = [0] * 8 + [1] * 2
    result = select_thresholds(probs, truth, target_accuracy=0.95)
    assert result["chosen"]["selective_accuracy"] >= 0.95
    assert result["chosen"]["coverage"] == 0.8
    assert result["rule"].startswith("max coverage")


def test_select_thresholds_falls_back_when_target_unreachable() -> None:
    probs = [[0.9, 0.1]] * 4
    result = select_thresholds(probs, [1, 1, 0, 0], target_accuracy=0.99)
    assert result["rule"].startswith("target unreachable")


def test_percentile_interpolates() -> None:
    assert percentile([1.0, 2.0, 3.0, 4.0], 0.5) == 2.5
    assert percentile([5.0], 0.95) == 5.0


def test_load_split_excludes_context_rows_for_text_only_model() -> None:
    text_only = load_split("train")
    with_context = load_split("train", include_context_rows=True)
    assert text_only.excluded_context_rows > 0
    assert len(with_context.texts) == len(text_only.texts) + text_only.excluded_context_rows
    assert set(text_only.labels) == set(INTENT_CLASSES)


def test_write_notebook_renders_pending_and_final_reports(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "nb.ipynb"
    monkeypatch.setattr(intent_train, "NOTEBOOK_PATH", path)
    pending_metadata: dict[str, Any] = json.loads(json.dumps(METADATA))
    pending_metadata["evaluation"].update(
        status="validation_only_pending_frozen_challenge", test=None, challenge=None
    )
    intent_train.write_notebook(pending_metadata)
    pending = json.loads(path.read_text(encoding="utf-8"))
    assert pending["nbformat"] == 4
    assert "Belum dievaluasi" in "".join(pending["cells"][-1]["source"])

    final: dict[str, Any] = json.loads(json.dumps(METADATA))
    sample = dict(final["evaluation"]["validation"], errors=[], clarification_rate=0.1)
    subset = dict(sample, rows=3, dataset_version="2.0.0")
    seen = dict(sample, note="Diagnostic only")
    final["evaluation"].update(
        status="final",
        test=sample,
        test_v2_0_rows=subset,
        challenge=sample,
        challenge_v1_seen=seen,
        validation_v2_0_rows=subset,
    )
    intent_train.write_notebook(final)
    rendered = path.read_text(encoding="utf-8")
    assert "Held-out test" in rendered and "Challenge set independen" in rendered
    assert "sudah terlihat" in rendered and "Diagnostic only" in rendered
    assert "Subset baris dataset v2.0.0 (3 baris" in rendered


# ---------------------------------------------------------------- committed artifacts


def test_committed_metadata_documents_comparison_and_pending_final_evaluation() -> None:
    assert sorted(METADATA["classes"]) == sorted(INTENT_CLASSES)
    assert len(METADATA["comparison"]) >= 2
    assert sum(item["selected"] for item in METADATA["comparison"]) == 1
    assert 0.0 <= METADATA["confidenceThreshold"] <= 1.0
    assert 0.0 <= METADATA["marginThreshold"] <= 1.0
    assert METADATA["confidenceThreshold"] != 0.60 or METADATA["marginThreshold"] > 0
    evaluation = METADATA["evaluation"]
    assert evaluation["status"] in {"validation_only_pending_frozen_challenge", "final"}
    if evaluation["status"] != "final":
        assert evaluation["test"] is None and evaluation["challenge"] is None


def test_committed_weights_checksum_matches_metadata() -> None:
    assert METADATA["weightsSha256"] == sha256_text_file(
        ARTIFACTS_DIR / "intent_model_weights.json"
    )


def test_portable_json_matches_sklearn_parity_fixtures() -> None:
    model = PortableIntentModel(WEIGHTS)
    for fixture in METADATA["parityFixtures"]:
        probs = model.predict_proba(fixture["text"])
        for got, expected in zip(probs, fixture["probabilities"], strict=True):
            assert abs(got - expected) <= 1e-4, fixture["text"]


@pytest.mark.skipif(
    importlib.util.find_spec("sklearn") is None
    or not (ARTIFACTS_DIR / "intent_model.joblib").is_file(),
    reason="needs the optional ml extra and the local intent_model.joblib",
)
def test_joblib_and_json_artifacts_agree_on_validation() -> None:  # pragma: no cover
    joblib = pytest.importorskip("joblib")
    pipeline = joblib.load(ARTIFACTS_DIR / "intent_model.joblib")
    model = PortableIntentModel(WEIGHTS)
    texts = load_split("validation").texts
    sk_probs = pipeline.predict_proba(texts)
    for text, expected in zip(texts, sk_probs, strict=True):
        for got, want in zip(model.predict_proba(text), expected, strict=True):
            assert abs(got - float(want)) <= 1e-4


# ---------------------------------------------------------------- service fail-safe


def test_service_predicts_with_portable_backend() -> None:
    service = IntentClassifierService(prefer_joblib=False)
    assert service.backend == "portable_json"
    result = service.predict("kalau 150 box totalnya berapa?")
    assert result.intent == "transaction"
    assert [c.probability for c in result.top_candidates] == sorted(
        (c.probability for c in result.top_candidates), reverse=True
    )
    assert len(result.top_candidates) == 3
    assert result.model_version == WEIGHTS["model_version"]
    assert service.get_metadata().backend == "portable_json"


def test_service_rejects_empty_text() -> None:
    with pytest.raises(ValueError):
        IntentClassifierService(prefer_joblib=False).predict("   ")


def test_service_missing_artifacts_is_unavailable(tmp_path: Path) -> None:
    service = IntentClassifierService(artifacts_dir=tmp_path)
    assert not service.is_available
    with pytest.raises(IntentArtifactMissingError):
        service.predict("halo")
    with pytest.raises(IntentArtifactMissingError):
        service.get_metadata()


def test_service_rejects_checksum_mismatch(tmp_path: Path) -> None:
    artifacts = _copy_artifacts(tmp_path)
    weights_path = artifacts / "intent_model_weights.json"
    weights_path.write_text(weights_path.read_text(encoding="utf-8") + " ", encoding="utf-8")
    service = IntentClassifierService(artifacts_dir=artifacts)
    assert not service.is_available
    assert service.load_error is not None and "checksum" in service.load_error


def test_service_rejects_corrupt_json(tmp_path: Path) -> None:
    artifacts = _copy_artifacts(tmp_path)
    (artifacts / "intent_metadata.json").write_text("{not json", encoding="utf-8")
    assert not IntentClassifierService(artifacts_dir=artifacts).is_available


def _rewrite_weights(artifacts: Path, mutate: Any) -> IntentClassifierService:
    weights_path = artifacts / "intent_model_weights.json"
    weights = json.loads(weights_path.read_text(encoding="utf-8"))
    mutate(weights)
    weights_path.write_text(json.dumps(weights), encoding="utf-8")
    metadata_path = artifacts / "intent_metadata.json"
    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    metadata["weightsSha256"] = sha256_text_file(weights_path)
    metadata_path.write_text(json.dumps(metadata), encoding="utf-8")
    return IntentClassifierService(artifacts_dir=artifacts, prefer_joblib=False)


@pytest.mark.parametrize(
    ("mutation", "message"),
    [
        (lambda w: w.update(classes=[*w["classes"][:5], "greeting"]), "class labels"),
        (lambda w: w.update(format="other/9"), "format"),
        (lambda w: w["classifier"].update(type="svm"), "Unsupported classifier"),
        (lambda w: w["features"][0].update(analyzer="emoji"), "Unknown analyzer"),
        (lambda w: w["classifier"]["coef"].pop(), "shape"),
        (lambda w: w["classifier"]["coef"][0].pop(), "width"),
        (lambda w: w["classifier"].pop("intercept"), "malformed"),
    ],
)
def test_service_rejects_invalid_weights(tmp_path: Path, mutation: Any, message: str) -> None:
    service = _rewrite_weights(_copy_artifacts(tmp_path), mutation)
    assert not service.is_available
    assert service.load_error is not None and message in service.load_error


def test_portable_inference_latency_budget() -> None:
    service = IntentClassifierService(prefer_joblib=False)
    texts = load_split("validation").texts[:200]
    samples = []
    for text in texts:
        start = time.perf_counter()
        service.predict(text)
        samples.append((time.perf_counter() - start) * 1000.0)
    assert percentile(samples, 0.95) < 50.0


# ---------------------------------------------------------------- joblib integrity gate


class _FakePipeline:
    def __init__(self, classes: list[str]) -> None:
        self.classes_ = classes

    def predict_proba(self, texts: list[str]) -> list[list[float]]:
        return [[0.9] + [0.02] * (len(self.classes_) - 1) for _ in texts]


class _FakeJoblib:
    def __init__(self, pipeline: Any = None, error: Exception | None = None) -> None:
        self.pipeline, self.error, self.loads = pipeline, error, 0

    def load(self, path: Path) -> Any:
        self.loads += 1
        if self.error is not None:
            raise self.error
        return self.pipeline


FAKE_JOBLIB_BYTES = b"fake-joblib-pipeline"
FAKE_JOBLIB_SHA = hashlib.sha256(FAKE_JOBLIB_BYTES).hexdigest()


def _artifacts_with_joblib(tmp_path: Path, recorded_sha: str | None) -> Path:
    artifacts = _copy_artifacts(tmp_path)
    (artifacts / "intent_model.joblib").write_bytes(FAKE_JOBLIB_BYTES)
    metadata_path = artifacts / "intent_metadata.json"
    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    metadata.pop("joblibSha256", None)
    if recorded_sha is not None:
        metadata["joblibSha256"] = recorded_sha
    metadata_path.write_text(json.dumps(metadata), encoding="utf-8")
    return artifacts


def _install_fake_joblib(monkeypatch: pytest.MonkeyPatch, fake: _FakeJoblib) -> None:
    monkeypatch.setattr(intent_inference, "import_joblib", lambda: fake)


def test_joblib_is_served_only_when_checksum_matches(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake = _FakeJoblib(_FakePipeline(list(WEIGHTS["classes"])))
    _install_fake_joblib(monkeypatch, fake)
    artifacts = _artifacts_with_joblib(tmp_path, recorded_sha=FAKE_JOBLIB_SHA)
    assert sha256_binary_file(artifacts / "intent_model.joblib") == FAKE_JOBLIB_SHA
    service = IntentClassifierService(artifacts_dir=artifacts)
    assert service.backend == "joblib" and fake.loads == 1
    assert service.predict("halo").intent == WEIGHTS["classes"][0]


@pytest.mark.parametrize(
    ("recorded", "reason"), [(None, "missing_checksum"), ("0" * 64, "checksum_mismatch")]
)
def test_stale_or_unverified_joblib_is_never_unpickled(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    recorded: str | None,
    reason: str,
) -> None:
    fake = _FakeJoblib(_FakePipeline(list(WEIGHTS["classes"])))
    _install_fake_joblib(monkeypatch, fake)
    with caplog.at_level(logging.WARNING, logger="smart_catering.ai_service"):
        service = IntentClassifierService(artifacts_dir=_artifacts_with_joblib(tmp_path, recorded))
    assert service.backend == "portable_json"
    assert fake.loads == 0
    assert f'"reason":"{reason}"' in caplog.text


@pytest.mark.parametrize(
    ("fake", "reason"),
    [
        (_FakeJoblib(error=ValueError("corrupt pickle")), "load_failed"),
        (_FakeJoblib(_FakePipeline(["a", "b", "c", "d", "e", "f"])), "class_mismatch"),
    ],
)
def test_joblib_with_valid_checksum_still_falls_back_when_unusable(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    fake: _FakeJoblib,
    reason: str,
) -> None:
    _install_fake_joblib(monkeypatch, fake)
    artifacts = _artifacts_with_joblib(tmp_path, recorded_sha=FAKE_JOBLIB_SHA)
    with caplog.at_level(logging.WARNING, logger="smart_catering.ai_service"):
        service = IntentClassifierService(artifacts_dir=artifacts)
    assert service.backend == "portable_json"
    assert f'"reason":"{reason}"' in caplog.text


def test_committed_metadata_records_joblib_checksum_and_environment() -> None:
    assert len(METADATA["joblibSha256"]) == 64
    environment = METADATA["runtime"]["environment"]
    assert environment["python"] and environment["cpu_count"]


def test_environment_info_reports_python_and_platform() -> None:
    info = intent_train.environment_info()
    assert info["python"].count(".") == 2
    assert {"scikit_learn", "numpy", "platform", "machine", "processor", "cpu_count"} <= set(info)


def test_subset_metrics_scores_only_rows_of_one_dataset_version() -> None:
    split = intent_train.Split(
        texts=["a", "b", "c", "d"],
        labels=["complaint", "other", "complaint", "other"],
        groups=["g1", "g2", "g3", "g4"],
        ids=["1", "2", "3", "4"],
        excluded_context_rows=0,
        versions=("2.0.0", "2.0.0", "2.1.0", "2.1.0"),
    )
    pred = ["complaint", "other", "other", "complaint"]
    subset = intent_train.subset_metrics(split, pred)
    assert subset["rows"] == 2 and subset["dataset_version"] == "2.0.0"
    assert subset["accuracy"] == 1.0
    assert intent_train.subset_metrics(split, pred, "2.1.0")["accuracy"] == 0.0


def test_load_split_carries_row_versions_and_metadata_matches_dataset() -> None:
    validation = load_split("validation")
    assert len(validation.versions) == len(validation.texts)
    # dataset_version marks when a row entered: earlier stages keep their versions.
    assert {"2.0.0", "2.1.0", "2.3.0"} >= set(validation.versions)
    assert METADATA["datasetVersion"] == intent_train.dataset_version()
    assert METADATA["modelVersion"] == intent_train.MODEL_VERSION
    if METADATA["evaluation"]["status"] == "final":
        seen = METADATA["evaluation"]["challenge_v1_seen"]
        assert "not a held-out reference" in seen["note"]
