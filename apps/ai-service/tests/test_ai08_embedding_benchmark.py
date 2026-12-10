from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.chroma.client import (
    ChromaKnowledgeService,
    InMemoryVectorStoreAdapter,
    resolve_default_knowledge_dir,
)
from app.chroma.ingest import evaluate_knowledge_base_hit_at_3
from app.chroma.paraphrase_eval import (
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES,
    INDONESIAN_PARAPHRASE_NEGATIVE_QUERIES,
    PurePythonTfidfEmbeddingFunction,
    main,
    run_paraphrase_benchmark,
)


def test_faq_knowledge_base_aligned_to_yogyakarta() -> None:
    knowledge_dir = resolve_default_knowledge_dir()
    faq_path = knowledge_dir / "faq.md"
    faq_text = faq_path.read_text(encoding="utf-8")
    lowered = faq_text.lower()

    assert "yogyakarta" in lowered
    assert "sleman" in lowered
    assert "bantul" in lowered
    for legacy_region in ("bandung", "cimahi", "padalarang", "jatinangor", "lembang"):
        assert legacy_region not in lowered


def test_ai04_hit_at_3_preserved_after_yogyakarta_alignment() -> None:
    knowledge_dir = resolve_default_knowledge_dir()
    adapter = InMemoryVectorStoreAdapter(collection_name="catering_knowledge_ai08_check")
    service = ChromaKnowledgeService(adapter=adapter, default_knowledge_dir=knowledge_dir)

    summary1 = service.ingest_directory(knowledge_dir)
    summary2 = service.ingest_directory(knowledge_dir)
    assert summary1.total_chunks == summary2.total_chunks == 20
    assert summary2.idempotent is True

    report = evaluate_knowledge_base_hit_at_3(service)
    assert report.hit_rate_at_3 == 1.0
    assert report.chunk_hit_rate_at_3 == 1.0
    assert report.metadata_complete_ratio == 1.0
    assert report.negative_rejection_rate == 1.0


def test_indonesian_paraphrase_benchmark_reveals_local_hash_ceiling() -> None:
    assert len(INDONESIAN_PARAPHRASE_EVAL_SAMPLES) == 16
    assert len(INDONESIAN_PARAPHRASE_NEGATIVE_QUERIES) == 4

    rows = run_paraphrase_benchmark()
    by_name = {row.name: row for row in rows}

    assert set(by_name.keys()) == {
        "local-hash (default 0.65)",
        "local-hash (relaxed 0.75)",
        "local-hash (loose 0.85)",
        "tfidf-word+char4 (0.85)",
    }

    default_hash = by_name["local-hash (default 0.65)"]
    assert default_hash.negative_rejection_rate == 1.0
    assert default_hash.metadata_complete_ratio == 1.0
    assert default_hash.hit_rate_at_3 < 0.85

    loose_hash = by_name["local-hash (loose 0.85)"]
    assert loose_hash.hit_rate_at_3 > default_hash.hit_rate_at_3
    assert loose_hash.negative_rejection_rate < 1.0


def test_pure_python_tfidf_embedding_handles_empty_corpus() -> None:
    emb = PurePythonTfidfEmbeddingFunction([])
    assert emb.embed_text("tes katering yogyakarta") == []
    assert emb(["tes"]) == [[]]


def test_paraphrase_eval_cli_json_output(
    capsys: pytest.CaptureFixture[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    knowledge_dir: Path = resolve_default_knowledge_dir()
    monkeypatch.setattr(
        "sys.argv",
        ["paraphrase_eval", "--knowledge-dir", str(knowledge_dir), "--json"],
    )
    exit_code = main()
    assert exit_code == 0

    captured = capsys.readouterr()
    parsed = json.loads(captured.out)
    assert isinstance(parsed, list)
    assert len(parsed) == 4
    assert parsed[0]["name"] == "local-hash (default 0.65)"
