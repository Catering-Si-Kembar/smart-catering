#!/usr/bin/env bash
# Smart Catering — Live AI Staging Smoke Test (OPS-06 / Proxmox CT 103 + Jetson llama.cpp)
# Runs on the target Linux host from the repository root after `docker compose up -d`.
# Executes probes inside the `ai-service` container without exposing secrets in CLI arguments.

set -euo pipefail

ENV_FILE="${ENV_FILE:-.env}"
COMPOSE_FILE="${COMPOSE_FILE:-infra/docker/compose.vps.yaml}"
REQUIRE_LIVE_RAG="${REQUIRE_LIVE_RAG:-true}"
REQUIRE_LIVE_INSIGHT="${REQUIRE_LIVE_INSIGHT:-true}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "ERROR: ${ENV_FILE} not found. Copy .env.example to .env and populate staging values first." >&2
  exit 1
fi

COMPOSE_CMD=(docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}")

"${COMPOSE_CMD[@]}" exec -T \
  -e REQUIRE_LIVE_RAG="${REQUIRE_LIVE_RAG}" \
  -e REQUIRE_LIVE_INSIGHT="${REQUIRE_LIVE_INSIGHT}" \
  ai-service python - <<'PY'
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request

BASE_URL = "http://127.0.0.1:8001"
INTERNAL_SECRET = os.environ.get("INTERNAL_SERVICE_SECRET", "")
MODAL_SLM_BASE_URL = os.environ.get("MODAL_SLM_BASE_URL", "").strip().rstrip("/")
MODAL_API_KEY = os.environ.get("MODAL_API_KEY", "").strip()
REQUIRE_LIVE_RAG = os.environ.get("REQUIRE_LIVE_RAG", "true").strip().lower() == "true"
REQUIRE_LIVE_INSIGHT = os.environ.get("REQUIRE_LIVE_INSIGHT", "true").strip().lower() == "true"


def http_json(
    method: str,
    url: str,
    *,
    payload: dict | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 35.0,
) -> tuple[int, dict]:
    req_headers = {"Accept": "application/json", **(headers or {})}
    data = None
    if payload is not None:
        req_headers["Content-Type"] = "application/json"
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            return int(resp.status), json.loads(raw) if raw.strip() else {}
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(raw) if raw.strip() else {}
        except ValueError:
            parsed = {"detail": raw[:300]}
        return int(exc.code), parsed


def internal_headers(extra: dict[str, str] | None = None) -> dict[str, str]:
    hdrs: dict[str, str] = {}
    if INTERNAL_SECRET:
        hdrs["X-Internal-Token"] = INTERNAL_SECRET
    if extra:
        hdrs.update(extra)
    return hdrs


print("[1/5] Checking LAN reachability from ai-service to SLM endpoint (llama.cpp / Modal)...")
if not MODAL_SLM_BASE_URL:
    print("  WARN: MODAL_SLM_BASE_URL is empty; skipping SLM /models probe.")
else:
    models_url = (
        MODAL_SLM_BASE_URL.rsplit("/chat/completions", 1)[0] + "/models"
        if MODAL_SLM_BASE_URL.endswith("/chat/completions")
        else (f"{MODAL_SLM_BASE_URL}/models" if MODAL_SLM_BASE_URL.endswith("/v1") else f"{MODAL_SLM_BASE_URL}/v1/models")
    )
    slm_headers = {"Authorization": f"Bearer {MODAL_API_KEY}"} if MODAL_API_KEY else {}
    status, body = http_json("GET", models_url, headers=slm_headers, timeout=10.0)
    if status != 200:
        print(f"ERROR: SLM models probe failed ({models_url}) -> HTTP {status}", file=sys.stderr)
        sys.exit(1)
    model_ids = [item.get("id") for item in body.get("data", []) if isinstance(item, dict)]
    print(f"  OK: SLM endpoint reachable ({models_url}); models={model_ids}")

print("[2/5] Running ChromaDB ingest and semantic query probe...")
status, ingest_body = http_json(
    "POST",
    f"{BASE_URL}/api/v1/chroma/ingest",
    payload={},
    headers=internal_headers(),
    timeout=60.0,
)
if status != 200:
    print(f"ERROR: /api/v1/chroma/ingest returned HTTP {status}: {ingest_body.get('detail')}", file=sys.stderr)
    sys.exit(1)
ingest_data = ingest_body["data"]
print(
    f"  OK: Ingest complete (files={ingest_data.get('files_processed')}, "
    f"total_chunks={ingest_data.get('total_chunks')})"
)

status, query_body = http_json(
    "POST",
    f"{BASE_URL}/api/v1/chroma/query",
    payload={"query": "Berapa minimal DP pembayaran katering?", "top_k": 3},
    headers=internal_headers(),
    timeout=20.0,
)
if status != 200 or not query_body.get("data", {}).get("results"):
    print(f"ERROR: /api/v1/chroma/query returned HTTP {status} with empty results.", file=sys.stderr)
    sys.exit(1)
first_hit = query_body["data"]["results"][0]
print(
    f"  OK: Chroma query hit source={first_hit.get('metadata', {}).get('source')} "
    f"distance={first_hit.get('distance')}"
)

print("[3/5] Testing ML classifiers (Relevance AI-02 & Sentiment AI-03)...")
status, rel_body = http_json(
    "POST",
    f"{BASE_URL}/api/v1/ml/relevance/predict",
    payload={"text": "Berapa harga nasi box ayam lengkuas untuk 100 porsi di Jogja?"},
    headers=internal_headers(),
    timeout=10.0,
)
if status != 200 or not rel_body.get("data", {}).get("is_relevant"):
    print(f"ERROR: Relevance predict failed (HTTP {status}): {rel_body}", file=sys.stderr)
    sys.exit(1)

status, sent_body = http_json(
    "POST",
    f"{BASE_URL}/api/v1/ml/sentiment/predict",
    payload={"text": "Makanannya enak sekali, pengiriman tepat waktu dan rapi."},
    headers=internal_headers(),
    timeout=10.0,
)
if status != 200:
    print(f"ERROR: Sentiment predict failed (HTTP {status}): {sent_body}", file=sys.stderr)
    sys.exit(1)
print(
    f"  OK: Relevance={rel_body['data']['label']} ({rel_body['data']['confidence']:.2f}), "
    f"Sentiment={sent_body['data']['sentiment']} ({sent_body['data']['score']:.2f})"
)

print("[4/5] Testing Agentic RAG chat (AI-05 via OpenAI-compatible API)...")
status, rag_body = http_json(
    "POST",
    f"{BASE_URL}/api/v1/rag/chat",
    payload={
        "message": "Berapa minimal pemesanan nasi box dan ketentuan uang muka DP?",
        "conversation_id": "staging-smoke-rag-01",
        "user_role": "ADMIN",
    },
    headers=internal_headers(),
    timeout=45.0,
)
if status != 200:
    print(f"ERROR: /api/v1/rag/chat returned HTTP {status}: {rag_body.get('detail')}", file=sys.stderr)
    sys.exit(1)
rag_data = rag_body["data"]
print(
    f"  OK: RAG reply_len={len(rag_data.get('reply', ''))}, "
    f"tools={rag_data.get('tools_called')}, "
    f"sources={len(rag_data.get('sources', []))}, "
    f"is_fallback={rag_data.get('is_fallback')}"
)
if REQUIRE_LIVE_RAG and rag_data.get("is_fallback"):
    print(
        "ERROR: RAG returned fallback response while REQUIRE_LIVE_RAG=true. "
        "Check LLM_BASE_URL, LLM_API_KEY, and LLM_MODEL in .env.",
        file=sys.stderr,
    )
    sys.exit(1)

print("[5/5] Testing Business Insight (AI-06 via Jetson llama.cpp Qwen3.5 9B / Modal SLM)...")
status, insight_body = http_json(
    "POST",
    f"{BASE_URL}/api/v1/insight/generate",
    payload={
        "period": "November 2026",
        "metrics": {
            "total_orders": 38,
            "total_revenue": 24500000,
            "completed_orders": 34,
            "unpaid_invoices": 4,
            "top_menus": [
                {"name": "Nasi Box Ayam Lengkuas", "portions": 620},
                {"name": "Nasi Box Rendang Daging", "portions": 310},
            ],
            "forecast_next_week_portions": 450,
        },
    },
    headers=internal_headers({"X-Actor-Role": "ADMIN"}),
    timeout=60.0,
)
if status != 200:
    print(f"ERROR: /api/v1/insight/generate returned HTTP {status}: {insight_body.get('detail')}", file=sys.stderr)
    sys.exit(1)
insight_data = insight_body["data"]
print(
    f"  OK: Insight model_used={insight_data.get('model_used')}, "
    f"latency_ms={insight_data.get('latency_ms')}, "
    f"is_fallback={insight_data.get('is_fallback')}"
)
if REQUIRE_LIVE_INSIGHT and insight_data.get("is_fallback"):
    print(
        "ERROR: Business Insight returned fallback template while REQUIRE_LIVE_INSIGHT=true. "
        "Check MODAL_SLM_BASE_URL, MODAL_SLM_MODEL, MODAL_DISABLE_THINKING, and ai-service logs.",
        file=sys.stderr,
    )
    sys.exit(1)

print("Staging AI smoke test PASSED.")
PY
