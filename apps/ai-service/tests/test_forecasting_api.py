"""Unit and ASGI integration tests for DS-05 weekly demand forecasting serving."""

from __future__ import annotations

import importlib
import importlib.util
import json
import math
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.contracts import ForecastOrderItemRequest
from app.main import create_app
from app.ml.forecasting.inference import (
    ALL_FEATS,
    DemandForecastingService,
    ForecastArtifactMissingError,
    InsufficientForecastHistoryError,
    _build_weekly_features,
)
from tests.conftest import UUID_REGEX

HAS_ML_EXTRA = (
    importlib.util.find_spec("joblib") is not None
    and importlib.util.find_spec("pandas") is not None
    and importlib.util.find_spec("sklearn") is not None
)

SAMPLE_ORDERS: list[dict[str, Any]] = [
    {"date": "2026-11-02", "menuId": "MNU-002", "portions": 120},
    {"date": "2026-11-04", "menuId": "MNU-001", "portions": 80},
    {"date": "2026-11-09", "menuId": "MNU-002", "portions": 150},
    {"date": "2026-11-16", "menuId": "MNU-001", "portions": 100},
    {"date": "2026-11-23", "menuId": "MNU-002", "portions": 140},
]


def _write_metrics_json(
    artifacts_dir: Path,
    *,
    selected_model: str,
    strategy: str,
    is_synthetic: bool = False,
) -> None:
    payload = {
        "granularity": "weekly",
        "horizon_weeks": [1, 2, 3, 4],
        "selected_model": selected_model,
        "model_version": "1.0.0",
        "strategy": strategy,
        "metrics": [
            {
                "model": "MA-4 (direct)",
                "strategy": "direct_weekly",
                "artifact_candidate": True,
                "MAE": 6.83,
                "RMSE": 24.93,
                "WAPE": 1.71,
                "WAPE_by_horizon": {"1": 1.77, "2": 1.65, "3": 1.56, "4": 2.14},
            },
            {
                "model": "RandomForestWeeklyTopDown",
                "strategy": "top_down_hierarchical",
                "artifact_candidate": True,
                "MAE": 5.90,
                "RMSE": 21.10,
                "WAPE": 1.42,
                "WAPE_by_horizon": {"1": 1.30, "2": 1.40, "3": 1.50, "4": 1.55},
            },
        ],
        "isSyntheticTrained": is_synthetic,
        "mitigated_anomalies": ["ORD-087", "ORD-207"],
        "data_limitations": ["Simulated test artifact for DS-05 unit verification."],
        "disclaimer": (
            "Estimasi mingguan berbasis data historis terbatas untuk dukungan perencanaan "
            "bahan baku, bukan jaminan akurasi operasional."
        ),
    }
    (artifacts_dir / "metrics.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")


def _write_forecast_spec_json(
    artifacts_dir: Path,
    payload: dict[str, Any],
) -> None:
    (artifacts_dir / "forecast_spec.json").write_text(
        json.dumps(payload, indent=2),
        encoding="utf-8",
    )


def _build_rf_model(pivot: Any) -> Any:
    sklearn_ensemble = importlib.import_module("sklearn.ensemble")
    feats = _build_weekly_features(pivot)
    model = sklearn_ensemble.RandomForestRegressor(n_estimators=10, random_state=42, n_jobs=1)
    model.fit(feats[ALL_FEATS], feats["y"])
    return model


@pytest.mark.parametrize(
    ("horizon_days", "expected_weeks"),
    [(7, 1), (14, 2), (30, 4)],
)
def test_forecast_service_supports_ma_and_horizon_mapping(
    tmp_path: Path,
    horizon_days: int,
    expected_weeks: int,
) -> None:
    _write_metrics_json(tmp_path, selected_model="MA-4 (direct)", strategy="direct_weekly")
    _write_forecast_spec_json(
        tmp_path,
        {
            "selected_model": "MA-4 (direct)",
            "strategy": "direct_weekly",
            "spec": {"kind": "ma", "k": 4},
            "isSyntheticTrained": False,
        },
    )

    service = DemandForecastingService(artifacts_dir=tmp_path)
    items = [ForecastOrderItemRequest(**row) for row in SAMPLE_ORDERS]
    result = service.predict(horizon_days=horizon_days, recent_orders=items)

    assert result.granularity == "weekly"
    assert result.strategy == "direct_weekly"
    assert result.horizonDays == horizon_days
    assert result.horizonWeeks == expected_weeks
    assert len(result.weeklyForecast) == expected_weeks * 2

    totals_from_weekly: dict[str, int] = {}
    for entry in result.weeklyForecast:
        assert isinstance(entry.predictedPortions, int)
        assert entry.predictedPortions >= 0
        totals_from_weekly[entry.menuId] = (
            totals_from_weekly.get(entry.menuId, 0) + entry.predictedPortions
        )

    for menu_total in result.menuTotals:
        assert isinstance(menu_total.totalPredictedPortions, int)
        assert menu_total.totalPredictedPortions >= 0
        assert menu_total.totalPredictedPortions == totals_from_weekly[menu_total.menuId]


@pytest.mark.skipif(
    not HAS_ML_EXTRA,
    reason="Optional 'ml' extra is required for RandomForest and joblib artifact tests.",
)
def test_forecast_service_supports_rf_top_down_and_direct(tmp_path: Path) -> None:
    joblib = importlib.import_module("joblib")
    pd = importlib.import_module("pandas")
    weeks = pd.date_range("2026-10-05", periods=6, freq="7D")
    pivot = pd.DataFrame(
        {"MNU-001": [80.0, 90.0, 100.0, 110.0, 95.0, 105.0], "MNU-002": [120.0] * 6},
        index=weeks,
    )
    rf_direct = _build_rf_model(pivot)
    rf_total = _build_rf_model(pivot.sum(axis=1).to_frame("TOTAL"))

    _write_metrics_json(
        tmp_path,
        selected_model="RandomForestWeeklyTopDown",
        strategy="top_down_hierarchical",
    )
    joblib.dump(
        {
            "selected_model": "RandomForestWeeklyTopDown",
            "strategy": "top_down_hierarchical",
            "spec": {
                "kind": "topdown",
                "total_kind": "rf",
                "total_model": rf_total,
                "k": 4,
                "prop_window": 8,
            },
            "isSyntheticTrained": False,
        },
        tmp_path / "forecast_model.joblib",
    )
    top_down_svc = DemandForecastingService(artifacts_dir=tmp_path)
    items = [ForecastOrderItemRequest(**row) for row in SAMPLE_ORDERS]
    res_td = top_down_svc.predict(horizon_days=14, recent_orders=items)
    assert res_td.strategy == "top_down"
    assert res_td.horizonWeeks == 2
    assert all(
        isinstance(w.predictedPortions, int) and w.predictedPortions >= 0
        for w in res_td.weeklyForecast
    )

    joblib.dump(
        {
            "selected_model": "RF tuned (lag/rolling)",
            "strategy": "direct_weekly",
            "spec": {"kind": "rf", "model": rf_direct, "feats": ALL_FEATS},
            "menu_idx": {"MNU-001": 0, "MNU-002": 1},
            "tier_idx": {"MNU-001": 0, "MNU-002": 1},
            "isSyntheticTrained": False,
        },
        tmp_path / "forecast_model.joblib",
    )
    direct_svc = DemandForecastingService(artifacts_dir=tmp_path)
    res_dir = direct_svc.predict(horizon_days=7, recent_orders=items)
    assert res_dir.strategy == "direct_weekly"
    assert res_dir.horizonWeeks == 1
    assert all(
        isinstance(w.predictedPortions, int) and w.predictedPortions >= 0
        for w in res_dir.weeklyForecast
    )


def test_forecast_service_missing_artifact_and_short_history_errors(tmp_path: Path) -> None:
    missing_svc = DemandForecastingService(artifacts_dir=tmp_path)
    items = [ForecastOrderItemRequest(**row) for row in SAMPLE_ORDERS]

    with pytest.raises(ForecastArtifactMissingError):
        missing_svc.get_metadata()
    with pytest.raises(ForecastArtifactMissingError):
        missing_svc.predict(horizon_days=7, recent_orders=items)

    _write_metrics_json(tmp_path, selected_model="MA-4 (direct)", strategy="direct_weekly")
    _write_forecast_spec_json(
        tmp_path,
        {"selected_model": "MA-4 (direct)", "strategy": "direct_weekly", "spec": {"kind": "ma"}},
    )
    svc = DemandForecastingService(artifacts_dir=tmp_path)
    short_items = [
        ForecastOrderItemRequest(date="2026-11-02", menuId="MNU-001", portions=50),
        ForecastOrderItemRequest(date="2026-11-09", menuId="MNU-001", portions=60),
        ForecastOrderItemRequest(date="2026-11-16", menuId="MNU-001", portions=70),
    ]
    with pytest.raises(InsufficientForecastHistoryError):
        svc.predict(horizon_days=7, recent_orders=short_items)


@pytest.mark.parametrize(
    ("horizon_days", "expected_weeks"),
    [(7, 1), (14, 2), (30, 4)],
)
def test_forecast_demand_endpoint_success_and_consistency(
    make_client: Callable[[Mapping[str, str | None] | None], TestClient],
    tmp_path: Path,
    horizon_days: int,
    expected_weeks: int,
) -> None:
    _write_metrics_json(
        tmp_path,
        selected_model="RandomForestWeeklyTopDown",
        strategy="top_down_hierarchical",
        is_synthetic=False,
    )
    _write_forecast_spec_json(
        tmp_path,
        {
            "selected_model": "RandomForestWeeklyTopDown",
            "strategy": "top_down_hierarchical",
            "spec": {"kind": "topdown", "total_kind": "ma", "k": 4, "prop_window": 8},
            "isSyntheticTrained": False,
        },
    )
    svc = DemandForecastingService(artifacts_dir=tmp_path)
    app = create_app(env={"APP_ENV": "test"}, forecasting_service=svc)
    client = TestClient(app)

    req_id = "01941234-5678-7abc-8def-0123456789ab"
    res = client.post(
        "/api/v1/ml/forecast/demand",
        json={"horizonDays": horizon_days, "recentMenuOrders": SAMPLE_ORDERS},
        headers={"X-Request-Id": req_id},
    )
    assert res.status_code == 200
    assert res.headers["x-request-id"] == req_id

    body = res.json()
    assert body["meta"] == {"requestId": req_id}
    data = body["data"]
    assert data["modelName"] == "RandomForestWeeklyTopDown"
    assert data["modelVersion"] == "1.0.0"
    assert data["granularity"] == "weekly"
    assert data["strategy"] == "top_down"
    assert data["horizonDays"] == horizon_days
    assert data["horizonWeeks"] == expected_weeks
    assert data["isSyntheticTrained"] is False
    assert isinstance(data["dataDisclaimer"], str) and len(data["dataDisclaimer"]) > 0

    weekly = data["weeklyForecast"]
    assert len(weekly) == expected_weeks * 2
    assert weekly[0]["weekStart"] == "2026-11-30"
    assert weekly[0]["weekEnd"] == "2026-12-06"

    sum_by_menu: dict[str, int] = {}
    for row in weekly:
        assert isinstance(row["predictedPortions"], int)
        assert not isinstance(row["predictedPortions"], bool)
        assert row["predictedPortions"] >= 0
        sum_by_menu[row["menuId"]] = sum_by_menu.get(row["menuId"], 0) + row["predictedPortions"]

    for total_row in data["menuTotals"]:
        assert isinstance(total_row["totalPredictedPortions"], int)
        assert total_row["totalPredictedPortions"] >= 0
        assert total_row["totalPredictedPortions"] == sum_by_menu[total_row["menuId"]]


def test_forecast_metadata_endpoint_and_openapi_registration(
    make_client: Callable[[Mapping[str, str | None] | None], TestClient],
) -> None:
    client = make_client({"APP_ENV": "test"})
    res = client.get("/api/v1/ml/forecast/metadata")
    assert res.status_code == 200
    assert UUID_REGEX.match(res.headers["x-request-id"])

    body = res.json()
    data = body["data"]
    assert data["granularity"] == "weekly"
    assert data["strategy"] in {"top_down", "direct_weekly"}
    assert isinstance(data["isSyntheticTrained"], bool)
    assert len(data["metrics"]) >= 1
    assert "mae" in data["metrics"][0]
    assert "rmse" in data["metrics"][0]
    assert "wape" in data["metrics"][0]
    assert isinstance(data["dataDisclaimer"], str) and len(data["dataDisclaimer"]) > 0

    openapi_res = client.get("/openapi.json")
    assert openapi_res.status_code == 200
    paths = openapi_res.json()["paths"]
    assert "/api/v1/ml/forecast/demand" in paths
    assert "/api/v1/ml/forecast/metadata" in paths
    assert "404" in paths["/api/v1/ml/forecast/demand"]["post"]["responses"]
    assert "404" in paths["/api/v1/ml/forecast/metadata"]["get"]["responses"]


def test_forecast_endpoints_enforce_internal_token_and_rfc9457_errors(
    make_client: Callable[[Mapping[str, str | None] | None], TestClient],
    tmp_path: Path,
) -> None:
    secret = "ds05-internal-secret-token-abc123"
    auth_client = make_client({"APP_ENV": "test", "INTERNAL_SERVICE_SECRET": secret})

    # 401 Unauthorized when token is missing or invalid
    unauth_post = auth_client.post(
        "/api/v1/ml/forecast/demand",
        json={"horizonDays": 7, "recentMenuOrders": SAMPLE_ORDERS},
    )
    assert unauth_post.status_code == 401
    assert unauth_post.headers["content-type"].startswith("application/problem+json")

    bad_token_get = auth_client.get(
        "/api/v1/ml/forecast/metadata",
        headers={"X-Internal-Token": "wrong-token"},
    )
    assert bad_token_get.status_code == 401
    assert bad_token_get.headers["content-type"].startswith("application/problem+json")

    # 422 Validation cases
    client = make_client({"APP_ENV": "test"})
    invalid_payloads: list[dict[str, Any]] = [
        {"horizonDays": 7, "recentMenuOrders": []},
        {"horizonDays": 0, "recentMenuOrders": SAMPLE_ORDERS},
        {"horizonDays": 31, "recentMenuOrders": SAMPLE_ORDERS},
        {
            "horizonDays": 7,
            "recentMenuOrders": [
                {"date": "invalid-date", "menuId": "MNU-001", "portions": 100},
                {"date": "2026-11-09", "menuId": "MNU-001", "portions": 100},
                {"date": "2026-11-16", "menuId": "MNU-001", "portions": 100},
                {"date": "2026-11-23", "menuId": "MNU-001", "portions": 100},
            ],
        },
        {
            "horizonDays": 7,
            "recentMenuOrders": [
                {"date": "2026-11-02", "menuId": "MNU-001", "portions": -5},
                {"date": "2026-11-09", "menuId": "MNU-001", "portions": 100},
                {"date": "2026-11-16", "menuId": "MNU-001", "portions": 100},
                {"date": "2026-11-23", "menuId": "MNU-001", "portions": 100},
            ],
        },
        {
            "horizonDays": 7,
            "recentMenuOrders": [
                {"date": "2026-11-02", "menuId": "MNU-001", "portions": 50},
                {"date": "2026-11-09", "menuId": "MNU-001", "portions": 60},
                {"date": "2026-11-16", "menuId": "MNU-001", "portions": 70},
            ],
        },
    ]
    for payload in invalid_payloads:
        err_res = client.post("/api/v1/ml/forecast/demand", json=payload)
        assert err_res.status_code == 422
        assert err_res.headers["content-type"].startswith("application/problem+json")
        problem = err_res.json()
        assert problem["status"] == 422
        assert isinstance(problem["errors"], list) and len(problem["errors"]) >= 1

    # 404 Not Found when model or metadata artifacts are missing
    missing_svc = DemandForecastingService(artifacts_dir=tmp_path)
    missing_app = create_app(env={"APP_ENV": "test"}, forecasting_service=missing_svc)
    missing_client = TestClient(missing_app)

    res_404_post = missing_client.post(
        "/api/v1/ml/forecast/demand",
        json={"horizonDays": 7, "recentMenuOrders": SAMPLE_ORDERS},
    )
    assert res_404_post.status_code == 404
    assert res_404_post.headers["content-type"].startswith("application/problem+json")

    res_404_get = missing_client.get("/api/v1/ml/forecast/metadata")
    assert res_404_get.status_code == 404
    assert res_404_get.headers["content-type"].startswith("application/problem+json")


def test_real_forecast_artifacts_serve_successfully(
    make_client: Callable[[Mapping[str, str | None] | None], TestClient],
) -> None:
    client = make_client({"APP_ENV": "test"})
    res = client.post(
        "/api/v1/ml/forecast/demand",
        json={"horizonDays": 14, "recentMenuOrders": SAMPLE_ORDERS},
    )
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["granularity"] == "weekly"
    assert data["horizonWeeks"] == 2
    assert len(data["menuTotals"]) == 2
    assert len(data["weeklyForecast"]) == 4
    assert all(not math.isnan(float(row["predictedPortions"])) for row in data["weeklyForecast"])
