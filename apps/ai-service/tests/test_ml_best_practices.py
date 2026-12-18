"""Best-practice ML verification suite (Data Integrity, Anti-Leakage, CheckList NLP, Causality).

Follows production ML testing best practices:
1. Data Integrity & Zero-Leakage Gates across synthetic train/holdout/challenge splits.
2. Strictly Causal Time-Series Feature Proof (mutating future rows must not change past features).
3. Behavioral / Directional / Invariance Tests for Demand Forecasting (scaling monotonicity,
   non-negativity, determinism, portable engine coverage, latency SLA).
4. CheckList-style NLP Tests for Sentiment v2.0 (mixed-complaint MFT, positive-negation
   false-alarm guard, perturbation invariance, unseen 80-row challenge regression gate).
5. Adversarial WA-Slang Audit Gate for Intent V2 vs legacy Relevance V1.
"""

from __future__ import annotations

import csv
import json
import time
from pathlib import Path
from typing import Any

import pytest

from app.contracts import ForecastOrderItemRequest
from app.ml.forecasting.inference import DemandForecastingService, _build_weekly_features
from app.ml.intent.inference import IntentClassifierService
from app.ml.relevance.inference import RelevanceClassifierService
from app.ml.sentiment.inference import SentimentClassifierService

REPO_ROOT = Path(__file__).resolve().parents[3]
SYNTHETIC_DIR = REPO_ROOT / "data" / "synthetic"
MENUS_CLEAN_PATH = REPO_ROOT / "data" / "processed" / "menus_clean.csv"
FORECAST_ARTIFACTS = REPO_ROOT / "apps" / "ai-service" / "app" / "ml" / "forecasting" / "artifacts"


def _norm_text(text: str) -> str:
    return " ".join(text.strip().lower().split())


# ---------------------------------------------------------------------------
# 1. Data Integrity & Anti-Leakage Gates
# ---------------------------------------------------------------------------


def test_sentiment_splits_have_zero_train_leakage_and_synthetic_labels() -> None:
    base_rows = list(
        csv.DictReader((SYNTHETIC_DIR / "sentiment_dataset.csv").open(encoding="utf-8"))
    )
    supp_rows = list(
        csv.DictReader((SYNTHETIC_DIR / "sentiment_supplement_mixed.csv").open(encoding="utf-8"))
    )
    chal_rows = list(
        csv.DictReader((SYNTHETIC_DIR / "sentiment_challenge_test.csv").open(encoding="utf-8"))
    )

    assert len(supp_rows) >= 80
    assert len(chal_rows) >= 80

    for row in (*base_rows, *supp_rows, *chal_rows):
        assert str(row["is_synthetic"]).strip().lower() == "true"
        assert row["sentiment"] in {"positive", "negative"}

    train_texts = {_norm_text(r["text"]) for r in base_rows if r["split"] == "train"} | {
        _norm_text(r["text"]) for r in supp_rows
    }
    holdout_texts = {_norm_text(r["text"]) for r in base_rows if r["split"] == "test"}
    challenge_texts = {_norm_text(r["text"]) for r in chal_rows}

    assert len(train_texts & holdout_texts) == 0, "Leakage detected between train and holdout!"
    assert len(train_texts & challenge_texts) == 0, "Leakage detected between train and challenge!"


def test_demo_52w_synthetic_dataset_integrity_and_catalog_alignment() -> None:
    catalog_menus = {
        r["menu_name"].strip() for r in csv.DictReader(MENUS_CLEAN_PATH.open(encoding="utf-8"))
    }
    bench_rows = list(
        csv.DictReader((SYNTHETIC_DIR / "forecast_benchmark_52w.csv").open(encoding="utf-8"))
    )
    upload_rows = list(
        csv.DictReader((SYNTHETIC_DIR / "demo_upload_rekap_12_bulan.csv").open(encoding="utf-8"))
    )

    assert len(bench_rows) == len(upload_rows) >= 250
    unique_weeks = {r["week_start"] for r in bench_rows}
    assert len(unique_weeks) == 52

    for row in bench_rows:
        assert row["is_synthetic"] == "true"
        assert row["menu_name"] in catalog_menus
        assert int(row["portions"]) >= 20
        assert int(row["unit_price"]) > 0
        assert "2026-01-01" <= row["event_date"] <= "2026-12-31"

    for row in upload_rows:
        assert "2026-01-01" <= row["tanggal_acara"] <= "2026-12-31"
        assert "2026-01-01" <= row["tanggal_bayar"] <= "2026-12-31"
        if row["tanggal_acara"] > "2026-12-18":
            assert row["status_pesanan"] != "SELESAI"


def test_wa_slang_challenge_dataset_is_balanced_and_tagged() -> None:
    rows = list(
        csv.DictReader((SYNTHETIC_DIR / "relevance_wa_slang_challenge.csv").open(encoding="utf-8"))
    )
    assert len(rows) == 60
    relevant_count = sum(1 for r in rows if r["relevance_label"] == "relevant")
    ood_count = sum(1 for r in rows if r["relevance_label"] == "out_of_domain")
    assert relevant_count == 30 and ood_count == 30
    assert all(r["is_synthetic"] == "true" for r in rows)


# ---------------------------------------------------------------------------
# 2. Forecasting Causality, Behavioral & Directional Tests
# ---------------------------------------------------------------------------


def test_weekly_forecast_features_are_strictly_causal() -> None:
    """Mutating future week t+1 must NEVER alter feature values at week t (anti-leakage proof)."""
    pd = pytest.importorskip("pandas")
    weeks = pd.date_range("2026-01-05", periods=8, freq="7D")
    base_pivot = pd.DataFrame(
        {"MNU-A": [50.0, 60.0, 0.0, 80.0, 70.0, 90.0, 40.0, 100.0]},
        index=weeks,
    )
    mutated_pivot = base_pivot.copy()
    mutated_pivot.iloc[-1, 0] = 99999.0  # Extreme shock in future week 8

    feats_base = _build_weekly_features(base_pivot)
    feats_mut = _build_weekly_features(mutated_pivot)

    # All rows strictly before the mutated week must remain bit-for-bit identical
    before_last = feats_base["week_start"] < weeks[-1]
    feature_cols = [c for c in feats_base.columns if c not in {"week_start", "menu", "y"}]
    pd.testing.assert_frame_equal(
        feats_base.loc[before_last, feature_cols].reset_index(drop=True),
        feats_mut.loc[before_last, feature_cols].reset_index(drop=True),
    )


@pytest.mark.parametrize(
    "spec",
    [
        {"kind": "ma", "k": 4},
        {"kind": "ewma", "alpha": 0.30},
        {"kind": "croston", "alpha": 0.20},
        {"kind": "sba", "alpha": 0.20},
        {"kind": "tsb", "alpha_d": 0.20, "alpha_p": 0.20},
        {"kind": "seasonal_naive", "lag": 4},
        {"kind": "topdown", "total_kind": "ma", "k": 4, "prop_window": 8},
        {"kind": "topdown", "total_kind": "ewma", "alpha": 0.25, "prop_window": 24},
        {"kind": "topdown", "total_kind": "sba", "alpha": 0.25, "prop_window": 16},
        {
            "kind": "topdown",
            "total_kind": "tsb",
            "alpha_d": 0.25,
            "alpha_p": 0.25,
            "prop_window": 8,
        },
    ],
)
def test_portable_forecast_engines_monotonicity_determinism_and_non_negativity(
    tmp_path: Path,
    spec: dict[str, Any],
) -> None:
    (tmp_path / "forecast_spec.json").write_text(
        json.dumps(
            {
                "selected_model": f"test-{spec['kind']}",
                "strategy": "top_down_hierarchical"
                if spec["kind"] == "topdown"
                else "direct_weekly",
                "spec": spec,
                "isSyntheticTrained": True,
            }
        ),
        encoding="utf-8",
    )
    (tmp_path / "metrics.json").write_text(
        json.dumps(
            {
                "selected_model": f"test-{spec['kind']}",
                "strategy": "top_down_hierarchical"
                if spec["kind"] == "topdown"
                else "direct_weekly",
                "metrics": [],
                "isSyntheticTrained": True,
                "disclaimer": "test",
            }
        ),
        encoding="utf-8",
    )

    svc = DemandForecastingService(artifacts_dir=tmp_path)
    base_orders = [
        ForecastOrderItemRequest(date="2026-10-05", menuId="M1", portions=60),
        ForecastOrderItemRequest(date="2026-10-12", menuId="M1", portions=80),
        ForecastOrderItemRequest(date="2026-10-12", menuId="M2", portions=40),
        ForecastOrderItemRequest(date="2026-10-19", menuId="M1", portions=70),
        ForecastOrderItemRequest(date="2026-10-26", menuId="M1", portions=90),
        ForecastOrderItemRequest(date="2026-10-26", menuId="M2", portions=50),
    ]
    doubled_orders = [
        ForecastOrderItemRequest(date=o.date, menuId=o.menuId, portions=o.portions * 2)
        for o in base_orders
    ]

    res1 = svc.predict(horizon_days=14, recent_orders=base_orders)
    res2 = svc.predict(horizon_days=14, recent_orders=base_orders)
    res_doubled = svc.predict(horizon_days=14, recent_orders=doubled_orders)

    # Determinism
    assert res1.model_dump() == res2.model_dump()

    # Non-negativity & integer portions
    base_total = sum(m.totalPredictedPortions for m in res1.menuTotals)
    doubled_total = sum(m.totalPredictedPortions for m in res_doubled.menuTotals)
    assert all(w.predictedPortions >= 0 for w in res1.weeklyForecast)
    assert base_total > 0
    # Directional monotonicity: doubling demand must increase predicted demand
    assert doubled_total > base_total


def test_promoted_forecast_artifact_meets_quality_gate_and_sla() -> None:
    metrics = json.loads((FORECAST_ARTIFACTS / "metrics.json").read_text(encoding="utf-8"))
    assert metrics["evaluation"]["winner_beats_zero_reference"] is True

    svc = DemandForecastingService()
    bench_rows = list(
        csv.DictReader((SYNTHETIC_DIR / "forecast_benchmark_52w.csv").open(encoding="utf-8"))
    )
    orders = [
        ForecastOrderItemRequest(
            date=r["event_date"], menuId=r["menu_id"], portions=int(r["portions"])
        )
        for r in bench_rows
    ]
    t0 = time.perf_counter()
    result = svc.predict(horizon_days=14, recent_orders=orders)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    assert elapsed_ms < 100.0, f"52-week forecast took too long: {elapsed_ms:.1f}ms"
    assert result.horizonWeeks == 2
    assert sum(m.totalPredictedPortions for m in result.menuTotals) > 0


# ---------------------------------------------------------------------------
# 3. Sentiment v2.0 CheckList NLP Behavioral & Challenge Regression Tests
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "mixed_complaint",
    [
        "Makanannya enak dan bumbunya pas, tapi pengantarannya terlambat 40 menit.",
        "Makan siang diantar tepat waktu, sayang sambalnya lupa dimasukkan ke box.",
        "Harga terjangkau dan admin ramah, tetapi kemasan beberapa dus penyok.",
        "Bumbu ayamnya juara bgt, tp pas dimakan tempenya udah agak kecut.",
        "Overall oke kak, sayang bgt sendok sm tisu lupa dimasukin semua.",
    ],
)
def test_sentiment_mft_mixed_complaints_must_trigger_needs_attention(mixed_complaint: str) -> None:
    svc = SentimentClassifierService(prefer_joblib=False)
    pred = svc.predict(mixed_complaint)
    assert pred.sentiment == "negative", f"Missed mixed complaint: {mixed_complaint!r} -> {pred}"
    assert pred.needsAttention is True, f"Missed needsAttention: {mixed_complaint!r} -> {pred}"


def test_sentiment_negation_invariance_positive_traps_no_false_alarm() -> None:
    positive_negation_traps = [
        "Pesanan tidak terlambat sedikit pun, malah tiba lebih cepat dari jadwal.",
        "Tidak ada satu box pun yang penyok atau kurang, semua lengkap dan rapi.",
        "Rasanya tidak mengecewakan sama sekali, tamu kantor sangat puas.",
        "Harganya memang ekonomis, tapi rasa masakannya luar biasa lezat.",
        "Bukan hanya murah, tetapi porsinya juga besar dan bumbunya mantap.",
    ]
    svc = SentimentClassifierService(prefer_joblib=False)
    positive_hits = 0
    for text in positive_negation_traps:
        pred = svc.predict(text)
        # Strict safety gate: positive-with-negation reviews must NEVER trigger complaint escalation
        assert pred.needsAttention is False, f"False alarm on trap: {text!r} -> {pred}"
        if pred.sentiment == "positive":
            positive_hits += 1
    assert positive_hits >= 4, (
        f"Expected >= 4/5 positive-negation traps classified positive, got {positive_hits}/5"
    )


def test_sentiment_perturbation_invariance_case_and_whitespace() -> None:
    svc = SentimentClassifierService(prefer_joblib=False)
    pairs = [
        (
            "Ayam gorengnya enak dan pengantaran tepat waktu!",
            "  AYAM GORENGNYA ENAK DAN PENGANTARAN TEPAT WAKTU   ",
        ),
        ("Pengiriman terlambat dan nasi dingin.", "PENGIRIMAN TERLAMBAT DAN NASI DINGIN!!!"),
    ]
    for clean, noisy in pairs:
        p1 = svc.predict(clean)
        p2 = svc.predict(noisy)
        assert p1.sentiment == p2.sentiment
        assert abs(p1.score - p2.score) < 1e-4


def test_sentiment_unseen_challenge_regression_gate() -> None:
    svc = SentimentClassifierService(prefer_joblib=False)
    rows = list(
        csv.DictReader((SYNTHETIC_DIR / "sentiment_challenge_test.csv").open(encoding="utf-8"))
    )
    correct = 0
    mixed_total = 0
    mixed_attn_hits = 0
    t0 = time.perf_counter()

    for r in rows:
        pred = svc.predict(r["text"])
        if pred.sentiment == r["sentiment"]:
            correct += 1
        if r["category"] == "mixed_negative":
            mixed_total += 1
            if pred.needsAttention:
                mixed_attn_hits += 1

    avg_ms = (time.perf_counter() - t0) * 1000.0 / len(rows)
    accuracy = correct / len(rows)
    mixed_recall = mixed_attn_hits / mixed_total

    assert accuracy >= 0.80, f"Challenge accuracy regressed: {accuracy:.4f}"
    assert mixed_recall >= 0.85, (
        f"Mixed-complaint needsAttention recall regressed: {mixed_recall:.4f}"
    )
    assert avg_ms < 10.0, f"Portable sentiment latency exceeded 10ms: {avg_ms:.2f}ms"


# ---------------------------------------------------------------------------
# 4. Intent V2 & Relevance Adversarial WA-Slang Gate
# ---------------------------------------------------------------------------


def test_intent_v2_wa_slang_accuracy_determinism_and_latency() -> None:
    rows = list(
        csv.DictReader((SYNTHETIC_DIR / "relevance_wa_slang_challenge.csv").open(encoding="utf-8"))
    )
    intent_svc = IntentClassifierService(prefer_joblib=False)
    rel_svc = RelevanceClassifierService(prefer_joblib=False)

    rel_v1_hits = 0
    intent_v2_rel_hits = 0
    t0 = time.perf_counter()

    for r in rows:
        i_res = intent_svc.predict(r["text"])
        i_res_repeat = intent_svc.predict(r["text"])
        assert i_res.intent == i_res_repeat.intent
        assert abs(i_res.confidence - i_res_repeat.confidence) < 1e-6

        derived_rel = "out_of_domain" if i_res.intent == "out_of_domain" else "relevant"
        if derived_rel == r["relevance_label"]:
            intent_v2_rel_hits += 1

        r_res = rel_svc.predict(r["text"])
        if r_res.label == r["relevance_label"]:
            rel_v1_hits += 1

    avg_ms = (time.perf_counter() - t0) * 1000.0 / (len(rows) * 2)
    v2_acc = intent_v2_rel_hits / len(rows)
    v1_acc = rel_v1_hits / len(rows)

    assert v2_acc >= 0.80, f"Intent V2 WA-slang binary relevance accuracy too low: {v2_acc:.4f}"
    assert v2_acc >= v1_acc, (
        f"Expected consolidated Intent V2 ({v2_acc:.4f}) >= legacy Relevance V1 ({v1_acc:.4f})"
    )
    assert avg_ms < 15.0, f"Portable intent/relevance latency exceeded 15ms: {avg_ms:.2f}ms"
