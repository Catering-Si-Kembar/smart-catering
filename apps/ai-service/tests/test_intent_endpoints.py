from __future__ import annotations

import json
import logging
from collections.abc import Callable, Mapping
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.ml.intent.inference import INTENT_CLASSES, IntentClassifierService

INTENT_URL = "/api/v1/ml/predict-intent"
METADATA_URL = "/api/v1/ml/intent/metadata"


def test_predict_intent_returns_contract(
    make_client: Callable[[Mapping[str, str | None] | None], TestClient],
) -> None:
    client = make_client({"APP_ENV": "test"})
    response = client.post(INTENT_URL, json={"text": "omzet bulan ini berapa ya?"})
    assert response.status_code == 200
    data = response.json()["data"]
    assert set(data) == {
        "intent",
        "confidence",
        "top_candidates",
        "needs_clarification",
        "model_version",
    }
    assert data["intent"] == "business_operations"
    assert data["intent"] in INTENT_CLASSES
    assert 0.0 <= data["confidence"] <= 1.0
    assert data["top_candidates"][0] == {
        "intent": data["intent"],
        "probability": data["confidence"],
    }
    assert isinstance(data["needs_clarification"], bool)
    assert "requestId" in response.json()["meta"]


def test_intent_metadata_endpoint(
    make_client: Callable[[Mapping[str, str | None] | None], TestClient],
) -> None:
    response = make_client({"APP_ENV": "test"}).get(METADATA_URL)
    assert response.status_code == 200
    data = response.json()["data"]
    assert sorted(data["classes"]) == sorted(INTENT_CLASSES)
    assert data["evaluation"]["cvMacroF1"] is not None
    assert any(item["selected"] for item in data["comparison"])


@pytest.mark.parametrize(
    "payload",
    [{"text": "   "}, {"text": ""}, {}, {"text": "halo", "extra": 1}, {"text": "x" * 2001}],
)
def test_predict_intent_rejects_invalid_input(
    make_client: Callable[[Mapping[str, str | None] | None], TestClient],
    payload: dict[str, object],
) -> None:
    response = make_client({"APP_ENV": "test"}).post(INTENT_URL, json=payload)
    assert response.status_code == 422
    assert response.headers["content-type"].startswith("application/problem+json")


def test_intent_endpoints_return_503_when_artifacts_missing(tmp_path: Path) -> None:
    app = create_app(
        env={"APP_ENV": "test"},
        intent_service=IntentClassifierService(artifacts_dir=tmp_path),
    )
    client = TestClient(app, raise_server_exceptions=False)
    predict = client.post(INTENT_URL, json={"text": "ada menu ayam?"})
    metadata = client.get(METADATA_URL)
    assert predict.status_code == 503
    assert metadata.status_code == 503
    assert "Intent classification model" in predict.json()["detail"]


def test_intent_endpoints_require_internal_token_when_configured(
    make_client: Callable[[Mapping[str, str | None] | None], TestClient],
) -> None:
    secret = "intent-secret-value-for-tests-0123456789"
    client = make_client({"APP_ENV": "test", "INTERNAL_SERVICE_SECRET": secret})
    assert client.post(INTENT_URL, json={"text": "halo"}).status_code == 401
    assert client.get(METADATA_URL).status_code == 401
    ok = client.post(INTENT_URL, json={"text": "halo"}, headers={"X-Internal-Token": secret})
    assert ok.status_code == 200


def test_readiness_reports_intent_model_without_changing_overall_status(
    make_client: Callable[[Mapping[str, str | None] | None], TestClient],
) -> None:
    response = make_client({"APP_ENV": "test"}).get("/api/v1/readiness")
    assert response.status_code == 200
    assert response.json()["data"]["intent_model_loaded"] is True


def test_v1_relevance_endpoint_is_unchanged(
    make_client: Callable[[Mapping[str, str | None] | None], TestClient],
) -> None:
    client = make_client({"APP_ENV": "test"})
    response = client.post("/api/v1/ml/predict-relevance", json={"text": "paket nasi box ayam"})
    assert response.status_code == 200
    assert set(response.json()["data"]) == {
        "text",
        "label",
        "is_relevant",
        "confidence",
        "model_version",
    }


def test_openapi_documents_intent_routes(
    make_client: Callable[[Mapping[str, str | None] | None], TestClient],
) -> None:
    document = make_client({"APP_ENV": "test", "DOCS_ENABLED": "true"}).get("/openapi.json").json()
    assert document["openapi"] == "3.1.0"
    assert "post" in document["paths"][INTENT_URL]
    assert "get" in document["paths"][METADATA_URL]
    assert "Intent" in {tag["name"] for tag in document["tags"]}


def test_predict_intent_logs_prediction_without_raw_text(
    make_client: Callable[[Mapping[str, str | None] | None], TestClient],
    caplog: pytest.LogCaptureFixture,
) -> None:
    secret_text = "pesanan atas nama Budi Santoso belum datang"
    with caplog.at_level(logging.INFO):
        response = make_client({"APP_ENV": "test"}).post(INTENT_URL, json={"text": secret_text})
    assert response.status_code == 200
    lines = [
        r.getMessage() for r in caplog.records if '"event":"intent_prediction"' in r.getMessage()
    ]
    assert len(lines) == 1
    logged = json.loads(lines[0])
    assert set(logged) == {
        "event",
        "requestId",
        "modelVersion",
        "intent",
        "confidence",
        "needsClarification",
    }
    assert logged["intent"] == response.json()["data"]["intent"]
    assert "Budi" not in caplog.text
