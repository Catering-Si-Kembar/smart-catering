"""Regression tests for AI V2 P2 polish & hygiene fixes."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.agents.configs import get_agent_config
from app.agents.tools import ScopedToolExecutor
from app.agents.workflows import ComplaintEscalationWorkflow
from app.chroma.client import (
    ChromaKnowledgeService,
    InMemoryVectorStoreAdapter,
    resolve_default_knowledge_dir,
)
from app.chroma.embedding import OpenAICompatibleEmbeddingFunction
from app.contracts import AgentTrustedActor
from app.insight.modal_client import ModalVLLMClient
from app.main import create_app
from app.ml.relevance.inference import RelevanceClassifierService
from app.ml.sentiment.inference import SentimentClassifierService
from app.rag.schemas import OperationalToolResult
from app.rag.tools import ToolRegistry
from app.skills.schemas import KNOWN_V2_TOOL_NAMES


class _StubKnowledgeBase:
    async def search(self, **kwargs: Any) -> list[Any]:
        _ = kwargs
        return []


class _StubOperationalBackend:
    def __init__(self) -> None:
        self.complaint_calls: list[dict[str, Any]] = []

    async def get_complaint_status(self, **kwargs: Any) -> OperationalToolResult:
        self.complaint_calls.append(kwargs)
        return OperationalToolResult(
            tool_name="get_complaint_status",
            status="ok",
            source="postgresql:complaint_tickets",
            message="OK",
            data=[
                {
                    "ticketNumber": "CMP-20261217-ABCD",
                    "category": "DELIVERY",
                    "status": "OPEN",
                    "needsAttention": False,
                },
                {
                    "ticketNumber": "CMP-20261216-EFGH",
                    "category": "FOOD_QUALITY",
                    "status": "IN_REVIEW",
                    "needsAttention": True,
                },
            ],
        )

    async def get_production_schedule(self, **kwargs: Any) -> Any:
        _ = kwargs
        raise NotImplementedError

    async def get_order_details(self, **kwargs: Any) -> Any:
        _ = kwargs
        raise NotImplementedError

    async def get_invoice_and_payment_status(self, **kwargs: Any) -> Any:
        _ = kwargs
        raise NotImplementedError

    async def calculate_menu_ingredients(self, **kwargs: Any) -> Any:
        _ = kwargs
        raise NotImplementedError


def test_p2_notify_owner_phantom_tool_removed() -> None:
    """Phantom tool notify_owner must not remain in configs or skill tool whitelist."""
    assert "notify_owner" not in get_agent_config("complaint_agent").tool_ids
    assert "notify_owner" not in KNOWN_V2_TOOL_NAMES


def test_p2_complaint_status_question_without_cmp_code_does_not_create_draft() -> None:
    """Asking about complaint status without CMP-... must query status, not open a new draft."""
    backend = _StubOperationalBackend()
    registry = ToolRegistry(
        knowledge_base=_StubKnowledgeBase(),  # type: ignore[arg-type]
        operational_backend=backend,  # type: ignore[arg-type]
    )
    executor = ScopedToolExecutor(tool_registry=registry)
    workflow = ComplaintEscalationWorkflow(tool_executor=executor)
    customer = AgentTrustedActor(
        audience="external",
        role="CUSTOMER",
        channel="web",
        principal_id="cust_1",
        verified_phone="6281200000001",
    )

    outcome = asyncio.run(
        workflow.execute(
            message="Bagaimana status keluhan saya yang kemarin?",
            conversation_id="conv-p2-status",
            actor=customer,
            allowed_tools=("create_complaint_ticket", "get_complaint_status"),
            active_workflow=None,
            request_id="req-p2-status",
        )
    )
    assert outcome.pending_confirmation is None
    assert "get_complaint_status" in outcome.tools_called
    assert "CMP-20261217-ABCD" in outcome.reply
    assert "CMP-20261216-EFGH" in outcome.reply
    assert "—" not in outcome.reply


def test_p2_embedding_function_pools_httpx_client() -> None:
    """OpenAICompatibleEmbeddingFunction exposes pooled client lifecycle lock & close()."""
    fn = OpenAICompatibleEmbeddingFunction(
        model="text-embedding-3-small",
        base_url="https://example.invalid/v1",
        api_key="test-key",
    )
    assert hasattr(fn, "_http_lock")
    fn.close()
    assert fn._http_client is None


def test_p2_modal_client_sends_top_p(monkeypatch: Any) -> None:
    """ModalVLLMClient forwards top_p from local_insight generation profile."""
    captured: list[dict[str, Any]] = []

    async def fake_post_json(**kwargs: Any) -> tuple[int, dict[str, str], dict[str, Any]]:
        captured.append(kwargs["json_body"])
        return (
            200,
            {},
            {
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "executive_summary": "Ringkasan",
                                    "key_highlights": ["Sorotan"],
                                    "operational_recommendations": ["Saran"],
                                }
                            )
                        }
                    }
                ],
                "usage": {"total_tokens": 12},
            },
        )

    monkeypatch.setattr("app.insight.modal_client._post_json", fake_post_json)
    client = ModalVLLMClient(
        base_url="http://192.168.1.50:8080/v1",
        api_key="",
        default_model="qwen-local",
    )
    asyncio.run(
        client.generate_insight_json(
            messages=[{"role": "user", "content": "Ringkas"}],
            model="qwen-local",
            timeout_seconds=5.0,
        )
    )
    assert captured
    assert "top_p" in captured[0]
    assert 0.0 < float(captured[0]["top_p"]) <= 1.0


def test_p2_v1_artifact_loaders_reject_mismatched_sha256_and_fallback_safely(
    tmp_path: Path,
) -> None:
    """V1 relevance & sentiment loaders refuse unpickling joblib on SHA-256 mismatch."""
    rel_dir = tmp_path / "rel"
    rel_dir.mkdir()
    (rel_dir / "relevance_model.joblib").write_bytes(b"corrupted-payload")
    (rel_dir / "relevance_metadata.json").write_text(
        json.dumps({"joblib_sha256": "0" * 64}),
        encoding="utf-8",
    )
    rel_service = RelevanceClassifierService(artifacts_dir=rel_dir, prefer_joblib=True)
    assert rel_service._joblib_pipeline is None

    sent_dir = tmp_path / "sent"
    sent_dir.mkdir()
    (sent_dir / "sentiment_model.joblib").write_bytes(b"corrupted-payload")
    (sent_dir / "sentiment_metadata.json").write_text(
        json.dumps({"joblib_sha256": "0" * 64}),
        encoding="utf-8",
    )
    sent_service = SentimentClassifierService(artifacts_dir=sent_dir, prefer_joblib=True)
    assert sent_service._joblib_pipeline is None


def test_p2_chroma_ingest_reset_blocks_non_admin_actor_role() -> None:
    """POST /api/v1/chroma/ingest with reset=true rejects non-ADMIN X-Actor-Role with 403."""
    secret = "p2-test-internal-secret-0123456789"
    chroma_svc = ChromaKnowledgeService(
        adapter=InMemoryVectorStoreAdapter(),
        default_knowledge_dir=resolve_default_knowledge_dir(),
    )
    app = create_app(
        env={"APP_ENV": "test", "INTERNAL_SERVICE_SECRET": secret},
        chroma_service=chroma_svc,
    )
    client = TestClient(app)
    res_staff = client.post(
        "/api/v1/chroma/ingest",
        json={"reset": True},
        headers={"X-Internal-Token": secret, "X-Actor-Role": "STAFF"},
    )
    assert res_staff.status_code == 403

    res_admin = client.post(
        "/api/v1/chroma/ingest",
        json={"reset": True},
        headers={"X-Internal-Token": secret, "X-Actor-Role": "ADMIN"},
    )
    assert res_admin.status_code == 200
