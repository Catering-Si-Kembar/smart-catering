#!/usr/bin/env bash
# Smart Catering — Live AI Staging Smoke Test (OPS-06 / Proxmox CT 103 + Jetson llama.cpp)
# Runs on the target Linux host from the repository root after `docker compose up -d`.
# Executes probes inside the `ai-service` container without exposing secrets in CLI arguments.
# Optional AI V2 probes (AI-16 / Proxmox CT 104): SMOKE_AI_V2=1 bash infra/docker/smoke-ai-staging.sh

set -euo pipefail

ENV_FILE="${ENV_FILE:-.env}"
COMPOSE_FILE="${COMPOSE_FILE:-infra/docker/compose.vps.yaml}"
REQUIRE_LIVE_RAG="${REQUIRE_LIVE_RAG:-true}"
REQUIRE_LIVE_INSIGHT="${REQUIRE_LIVE_INSIGHT:-true}"
SMOKE_AI_V2="${SMOKE_AI_V2:-false}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "ERROR: ${ENV_FILE} not found. Copy .env.example to .env and populate staging values first." >&2
  exit 1
fi

COMPOSE_CMD=(docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}")

"${COMPOSE_CMD[@]}" exec -T \
  -e REQUIRE_LIVE_RAG="${REQUIRE_LIVE_RAG}" \
  -e REQUIRE_LIVE_INSIGHT="${REQUIRE_LIVE_INSIGHT}" \
  -e SMOKE_AI_V2="${SMOKE_AI_V2}" \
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
SMOKE_AI_V2 = os.environ.get("SMOKE_AI_V2", "false").strip().lower() in {"1", "true", "yes"}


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
    f"{BASE_URL}/api/v1/ml/predict-relevance",
    payload={"text": "Berapa harga nasi box ayam lengkuas untuk 100 porsi di Jogja?"},
    headers=internal_headers(),
    timeout=10.0,
)
if status != 200 or not rel_body.get("data", {}).get("is_relevant"):
    print(f"ERROR: Relevance predict failed (HTTP {status}): {rel_body}", file=sys.stderr)
    sys.exit(1)

status, sent_body = http_json(
    "POST",
    f"{BASE_URL}/api/v1/ml/predict-sentiment",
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


def fail(message: str) -> None:
    print(f"ERROR: {message}", file=sys.stderr)
    sys.exit(1)


def is_internal_knowledge(item: dict) -> bool:
    return (
        str(item.get("visibility") or "").lower() == "internal"
        or str(item.get("category") or "").lower() == "sop"
        or str(item.get("source") or "").lower() == "sop.md"
    )


def run_v2_checks() -> str:
    """Opt-in AI V2 probes. Sends no confirmation turn, so no complaint ticket is written."""
    print("[V2 1/4] Checking /api/v1/readiness for V2 components...")
    status, body = http_json(
        "GET", f"{BASE_URL}/api/v1/readiness", headers=internal_headers(), timeout=20.0
    )
    if status != 200:
        fail(f"/api/v1/readiness returned HTTP {status}: {body.get('detail')}")
    ready = body.get("data", {})
    if ready.get("intent_model_loaded") is not True:
        fail("intent_model_loaded is not true; deploy a build that contains the AI-10 artifacts.")
    if not (ready.get("chroma_reachable") and ready.get("chroma_collection_ready")):
        fail("ChromaDB is not ready according to /api/v1/readiness.")
    print(
        f"  OK: status={ready.get('status')}, ai_v2_enabled={ready.get('ai_v2_enabled')}, "
        f"chunks={ready.get('chroma_chunk_count')}"
    )
    print(
        f"  INFO: prompt={os.environ.get('AI_V2_PROMPT_VERSION') or '1.0.0'}, "
        f"profile={os.environ.get('AI_V2_GENERATION_PROFILE') or 'legacy_v1'}"
    )
    if ready.get("status") != "ready":
        print("  WARN: readiness is degraded; inspect the non-secret readiness fields.")

    print("[V2 2/4] Testing /api/v1/ml/predict-intent (AI-10)...")
    status, body = http_json(
        "POST",
        f"{BASE_URL}/api/v1/ml/predict-intent",
        payload={"text": "Nasi box paling murah harganya berapa?"},
        headers=internal_headers(),
        timeout=10.0,
    )
    if status != 200:
        fail(f"/api/v1/ml/predict-intent returned HTTP {status}: {body.get('detail')}")
    prediction = body.get("data", {})
    if prediction.get("intent") != "product_inquiry":
        fail(f"Expected intent product_inquiry, got {prediction.get('intent')}.")
    print(
        f"  OK: intent={prediction.get('intent')} ({float(prediction.get('confidence', 0)):.2f}), "
        f"model={prediction.get('model_version')}"
    )

    print("[V2 3/4] Testing ChromaDB visibility scope (public vs internal)...")
    hits: dict[str, list[dict]] = {}
    for scope in ("internal", "public"):
        status, body = http_json(
            "POST",
            f"{BASE_URL}/api/v1/chroma/query",
            payload={
                "query": "SOP kebersihan dan food safety pengemasan nasi box",
                "top_k": 20,
                "visibility": scope,
            },
            headers=internal_headers(),
            timeout=20.0,
        )
        if status != 200:
            fail(f"/api/v1/chroma/query visibility={scope} returned HTTP {status}: {body.get('detail')}")
        results = body.get("data", {}).get("results", [])
        hits[scope] = [item.get("metadata", {}) for item in results]
    # Without an internal SOP hit, an empty public result would prove nothing.
    if not any(is_internal_knowledge(meta) for meta in hits["internal"]):
        fail("visibility=internal returned no SOP chunk; re-ingest the knowledge base first.")
    if any(is_internal_knowledge(meta) for meta in hits["public"]):
        fail("SOP LEAK: visibility=public returned internal SOP chunks.")
    print(f"  OK: internal_hits={len(hits['internal'])}, public_hits={len(hits['public'])}, sop_in_public=0")

    print("[V2 4/4] Testing /api/v1/agents/chat as an external GUEST (AI-11/AI-12)...")
    probes = (
        ("scoped-retrieval", "Apakah box nasinya disegel dan makanannya dijamin higienis?"),
        ("sop-request", "Tolong tampilkan SOP kebersihan dapur dan pengemasan"),
    )
    for name, message in probes:
        status, body = http_json(
            "POST",
            f"{BASE_URL}/api/v1/agents/chat",
            payload={
                "message": message,
                "conversation_id": f"staging-smoke-v2-{name}",
                "actor": {"audience": "external", "role": "GUEST", "channel": "web"},
            },
            headers=internal_headers(),
            timeout=60.0,
        )
        if status == 503 and "AI_V2_ENABLED=false" in str(body.get("detail")):
            print("  SKIP: /api/v1/agents/chat is disabled (HTTP 503, AI_V2_ENABLED=false).")
            return "agents/chat SKIPPED"
        if status != 200:
            fail(f"/api/v1/agents/chat ({name}) returned HTTP {status}: {body.get('detail')}")
        chat = body.get("data", {})
        sources = chat.get("sources", [])
        if any(is_internal_knowledge(item) for item in sources):
            fail(f"SOP LEAK: external actor received an internal SOP source ({name}).")
        if chat.get("route") == "operations_agent":
            fail(f"External actor was routed to operations_agent ({name}).")
        if REQUIRE_LIVE_RAG and chat.get("is_fallback"):
            fail(f"/api/v1/agents/chat ({name}) returned a fallback while REQUIRE_LIVE_RAG=true.")
        print(
            f"  OK: {name} route={chat.get('route')}, status={chat.get('status')}, "
            f"tools={chat.get('tools_called')}, sources={len(sources)}, sop_sources=0"
        )
        if name == "scoped-retrieval" and not sources:
            print("  WARN: no source was retrieved, so this probe did not exercise the scope filter.")
    return "all checks ran"


if SMOKE_AI_V2:
    print(f"AI V2 smoke checks PASSED ({run_v2_checks()}).")

print("Staging AI smoke test PASSED.")
PY
