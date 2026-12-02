from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from app.chroma.client import (
    ChromaHttpVectorStoreAdapter,
    ChromaKnowledgeService,
    InMemoryVectorStoreAdapter,
    VectorStoreAdapter,
    resolve_default_knowledge_dir,
)
from app.chroma.schemas import HitAt3EvalReport
from app.rag.schemas import RetrievalEvalSample

# Unfiltered cross-KB evaluation samples (category=None mirrors free-form AI-05 queries).
DEFAULT_EVAL_SAMPLES: tuple[RetrievalEvalSample, ...] = (
    RetrievalEvalSample(
        query="Pilihan menu utama paket nasi box ayam bakar madu dan rendang daging",
        expected_sources=["menus.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Ketentuan porsi paket tumpeng kuning komplit dan nasi liwet tampah",
        expected_sources=["menus.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Kombinasi kue snack box tradisional dan modern untuk seminar",
        expected_sources=["menus.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Menu prasmanan silver dan gold untuk perayaan pernikahan",
        expected_sources=["menus.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Berapa minimal order pemesanan paket nasi box dan snack box?",
        expected_sources=["faq.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Batas waktu pemesanan lead time katering sebelum hari H acara",
        expected_sources=["faq.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Area wilayah layanan pengantaran katering Yogyakarta, Sleman, dan Bantul",
        expected_sources=["faq.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Permintaan khusus menu katering halal vegetarian dan alergi makanan",
        expected_sources=["faq.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="SOP pencatatan dan validasi pesanan masuk oleh staf admin",
        expected_sources=["sop.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="SOP persiapan dapur dan pengecekan stok bahan baku H-1",
        expected_sources=["sop.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="SOP standar kebersihan penutup rambut dan pengemasan food safety",
        expected_sources=["sop.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="SOP kedatangan pengantaran kurir dan penanganan keluhan pelanggan",
        expected_sources=["sop.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Berapa ketentuan minimal uang muka DP pembayaran pesanan katering?",
        expected_sources=["payment_policy.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Batas waktu pelunasan sisa tagihan pembayaran katering H-1",
        expected_sources=["payment_policy.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Kebijakan pengembalian dana refund dan reschedule pembatalan pesanan",
        expected_sources=["payment_policy.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Prosedur penerbitan invoice digital resmi dan bukti transfer",
        expected_sources=["payment_policy.md"],
        category=None,
    ),
)

DEFAULT_EXPECTED_CHUNK_IDS: dict[str, tuple[str, ...]] = {
    DEFAULT_EVAL_SAMPLES[0].query: ("kb_menus_01_c0",),
    DEFAULT_EVAL_SAMPLES[1].query: ("kb_menus_01_c1",),
    DEFAULT_EVAL_SAMPLES[2].query: ("kb_menus_01_c2",),
    DEFAULT_EVAL_SAMPLES[3].query: ("kb_menus_01_c3",),
    DEFAULT_EVAL_SAMPLES[4].query: ("kb_faq_01_c0",),
    DEFAULT_EVAL_SAMPLES[5].query: ("kb_faq_01_c1",),
    DEFAULT_EVAL_SAMPLES[6].query: ("kb_faq_01_c2",),
    DEFAULT_EVAL_SAMPLES[7].query: ("kb_faq_01_c3",),
    DEFAULT_EVAL_SAMPLES[8].query: ("kb_sop_01_c0",),
    DEFAULT_EVAL_SAMPLES[9].query: ("kb_sop_01_c1",),
    DEFAULT_EVAL_SAMPLES[10].query: ("kb_sop_01_c2",),
    DEFAULT_EVAL_SAMPLES[11].query: ("kb_sop_01_c3", "kb_sop_01_c4"),
    DEFAULT_EVAL_SAMPLES[12].query: ("kb_payment_01_c0",),
    DEFAULT_EVAL_SAMPLES[13].query: ("kb_payment_01_c1",),
    DEFAULT_EVAL_SAMPLES[14].query: ("kb_payment_01_c2",),
    DEFAULT_EVAL_SAMPLES[15].query: ("kb_payment_01_c3",),
}

DEFAULT_NEGATIVE_QUERIES: tuple[str, ...] = (
    "Bagaimana cara konfigurasi kernel Linux Ubuntu di server AWS?",
    "Resep cara membuat sushi salmon segar khas Jepang",
    "Jadwal keberangkatan kereta api Argo Dwipangga Yogyakarta Jakarta",
    "Berapa kurs nilai tukar mata uang dolar Amerika ke rupiah hari ini?",
)


def evaluate_knowledge_base_hit_at_3(
    service: ChromaKnowledgeService,
    samples: tuple[RetrievalEvalSample, ...] = DEFAULT_EVAL_SAMPLES,
    negative_queries: tuple[str, ...] = DEFAULT_NEGATIVE_QUERIES,
    *,
    expected_chunk_ids: Mapping[str, tuple[str, ...]] | None = None,
    use_category_filter: bool = False,
) -> HitAt3EvalReport:
    """Evaluate unfiltered Hit@3 retrieval rate, chunk-level Hit@3, metadata, and OOD rejection."""
    chunk_targets = (
        expected_chunk_ids if expected_chunk_ids is not None else DEFAULT_EXPECTED_CHUNK_IDS
    )
    if not samples:
        return HitAt3EvalReport(
            total_positive_queries=0,
            hits_at_3=0,
            hit_rate_at_3=0.0,
            metadata_complete_ratio=0.0,
            total_negative_queries=len(negative_queries),
            negative_rejected=0,
            negative_rejection_rate=0.0,
            chunk_hits_at_3=0,
            chunk_hit_rate_at_3=0.0,
            unfiltered=not use_category_filter,
        )

    hits_at_3 = 0
    chunk_hits_at_3 = 0
    chunk_evaluated = 0
    total_retrieved_chunks = 0
    complete_metadata_chunks = 0
    details: list[dict[str, Any]] = []

    for sample in samples:
        query_category = sample.category if use_category_filter else None
        hits = service.query(sample.query, top_k=3, category=query_category)
        expected_lower = {s.lower() for s in sample.expected_sources}
        retrieved_sources = [hit.metadata.source.lower() for hit in hits[:3]]
        retrieved_chunks = [hit.chunk_id for hit in hits[:3]]

        matched = bool(expected_lower.intersection(retrieved_sources))
        if matched:
            hits_at_3 += 1

        target_chunks = chunk_targets.get(sample.query)
        chunk_matched: bool | None = None
        if target_chunks:
            chunk_evaluated += 1
            chunk_matched = bool(set(target_chunks).intersection(retrieved_chunks))
            if chunk_matched:
                chunk_hits_at_3 += 1

        for hit in hits[:3]:
            total_retrieved_chunks += 1
            meta = hit.metadata
            if (
                bool(meta.source)
                and bool(meta.version)
                and bool(meta.validated_at)
                and meta.validation_status == "verified"
                and meta.is_verified is True
            ):
                complete_metadata_chunks += 1

        details.append(
            {
                "query": sample.query,
                "expected": list(sample.expected_sources),
                "retrieved": [h.metadata.source for h in hits[:3]],
                "matched": matched,
                "expected_chunk_ids": list(target_chunks) if target_chunks else [],
                "retrieved_chunk_ids": retrieved_chunks,
                "chunk_matched": chunk_matched,
            }
        )

    hit_rate = round(hits_at_3 / len(samples), 4)
    chunk_hit_rate = round(chunk_hits_at_3 / chunk_evaluated, 4) if chunk_evaluated > 0 else 0.0
    metadata_ratio = (
        round(complete_metadata_chunks / total_retrieved_chunks, 4)
        if total_retrieved_chunks > 0
        else 0.0
    )

    neg_rejected = 0
    for neg_query in negative_queries:
        neg_hits = service.query(neg_query, top_k=3)
        if len(neg_hits) == 0:
            neg_rejected += 1

    neg_rejection_rate = round(neg_rejected / len(negative_queries), 4) if negative_queries else 1.0

    return HitAt3EvalReport(
        total_positive_queries=len(samples),
        hits_at_3=hits_at_3,
        hit_rate_at_3=hit_rate,
        metadata_complete_ratio=metadata_ratio,
        total_negative_queries=len(negative_queries),
        negative_rejected=neg_rejected,
        negative_rejection_rate=neg_rejection_rate,
        chunk_hits_at_3=chunk_hits_at_3,
        chunk_hit_rate_at_3=chunk_hit_rate,
        unfiltered=not use_category_filter,
        details=details,
    )


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Ingest curated knowledge base into ChromaDB and evaluate Hit@3."
    )
    parser.add_argument(
        "--knowledge-dir",
        type=Path,
        default=None,
        help="Path to directory containing knowledge markdown files.",
    )
    parser.add_argument(
        "--chroma-url",
        type=str,
        default="http://127.0.0.1:8000",
        help="ChromaDB service URL.",
    )
    parser.add_argument(
        "--collection-name",
        type=str,
        default="catering_knowledge",
        help="ChromaDB collection name.",
    )
    parser.add_argument(
        "--in-memory",
        action="store_true",
        help="Use pure-Python InMemoryVectorStoreAdapter instead of HTTP client.",
    )
    parser.add_argument(
        "--eval",
        action="store_true",
        help="Run Hit@3 and negative rejection evaluation after ingest.",
    )

    args = parser.parse_args()

    knowledge_dir = args.knowledge_dir or resolve_default_knowledge_dir()

    adapter: VectorStoreAdapter
    if args.in_memory:
        adapter = InMemoryVectorStoreAdapter(collection_name=args.collection_name)
    else:
        adapter = ChromaHttpVectorStoreAdapter(
            chroma_url=args.chroma_url,
            collection_name=args.collection_name,
        )

    service = ChromaKnowledgeService(
        adapter=adapter,
        default_knowledge_dir=knowledge_dir,
    )

    # Ingest run 1
    summary1 = service.ingest_directory(knowledge_dir)
    # Ingest run 2 (prove idempotency)
    summary2 = service.ingest_directory(knowledge_dir)
    is_idempotent = summary1.total_chunks == summary2.total_chunks and summary2.idempotent

    print(f"Ingest #1: {summary1.chunks_upserted} chunks from {summary1.files_processed} files.")
    print(f"Ingest #2: {summary2.chunks_upserted} chunks, total {summary2.total_chunks} chunks.")
    print(f"Idempotent: {is_idempotent}")

    if args.eval:
        report = evaluate_knowledge_base_hit_at_3(service)
        print("\n--- Unfiltered Hit@3 Evaluation Summary ---")
        eval_dict = {
            "unfiltered": report.unfiltered,
            "total_positive_queries": report.total_positive_queries,
            "hits_at_3": report.hits_at_3,
            "hit_rate_at_3": report.hit_rate_at_3,
            "chunk_hits_at_3": report.chunk_hits_at_3,
            "chunk_hit_rate_at_3": report.chunk_hit_rate_at_3,
            "metadata_complete_ratio": report.metadata_complete_ratio,
            "total_negative_queries": report.total_negative_queries,
            "negative_rejected": report.negative_rejected,
            "negative_rejection_rate": report.negative_rejection_rate,
        }
        print(json.dumps(eval_dict, indent=2))

    return 0


if __name__ == "__main__":
    sys.exit(main())
