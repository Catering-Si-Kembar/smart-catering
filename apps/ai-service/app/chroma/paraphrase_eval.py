from __future__ import annotations

import argparse
import json
import math
import re
import sys
import time
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Final

from app.chroma.chunker import load_and_chunk_knowledge_dir
from app.chroma.client import (
    ChromaKnowledgeService,
    InMemoryVectorStoreAdapter,
    resolve_default_knowledge_dir,
)
from app.chroma.embedding import (
    DEFAULT_EMBEDDING_DIM,
    EmbeddingFunction,
    LocalHashEmbeddingFunction,
)
from app.chroma.ingest import evaluate_knowledge_base_hit_at_3
from app.chroma.schemas import HitAt3EvalReport
from app.rag.schemas import RetrievalEvalSample

# 16 natural Indonesian / conversational WhatsApp paraphrase queries (4 per KB domain)
# designed to stress-test lexical overlap vs semantic intent (AI-08).
INDONESIAN_PARAPHRASE_EVAL_SAMPLES: Final[tuple[RetrievalEvalSample, ...]] = (
    # menus.md (4)
    RetrievalEvalSample(
        query="Ada lauk ayam bakar atau rendang buat paket makan siang karyawan?",
        expected_sources=["menus.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Kalau acara syukuran 15 orang cocoknya ambil liwetan atau tumpengan?",
        expected_sources=["menus.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Jajanan ringan sama risoles untuk coffee break rapat kantor ada paket apa?",
        expected_sources=["menus.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Paket makan prasmanan resepsi yang ada gubukan soto sama es buah apa ya?",
        expected_sources=["menus.md"],
        category=None,
    ),
    # faq.md (4 — aligned with Kota Yogyakarta & DIY)
    RetrievalEvalSample(
        query="Paling sedikit harus pesan berapa kotak kalau mau order nasi dus?",
        expected_sources=["faq.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Kalau pesan lebih dari 100 porsi maksimal booking berapa hari sebelum acara?",
        expected_sources=["faq.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Kirim ke daerah Sleman atau Bantul di Jogja kena biaya antar tambahan gak?",
        expected_sources=["faq.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Bisa request masakan bebas micin tanpa kacang buat tamu yang punya alergi?",
        expected_sources=["faq.md"],
        category=None,
    ),
    # sop.md (4)
    RetrievalEvalSample(
        query="Alur konfirmasi pesanan masuk dari pelanggan sampai dicek admin gimana?",
        expected_sources=["sop.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Kapan tim dapur mulai belanja sayur segar dan potong bahan sebelum acara?",
        expected_sources=["sop.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Apakah juru masak pakai sarung tangan dan masker waktu membungkus makanan?",
        expected_sources=["sop.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Kalau ada lauk kurang pas barang sampai komplain ke kurir maksimal berapa jam?",
        expected_sources=["sop.md"],
        category=None,
    ),
    # payment_policy.md (4)
    RetrievalEvalSample(
        query="Uang tanda jadi minimal berapa persen supaya jadwal masak langsung dikunci?",
        expected_sources=["payment_policy.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Pelunasan sisa pembayaran paling telat harus ditransfer kapan sebelum kirim?",
        expected_sources=["payment_policy.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Kalau acara mendadak dibatalkan H-1 apakah uang muka bisa dikembalikan?",
        expected_sources=["payment_policy.md"],
        category=None,
    ),
    RetrievalEvalSample(
        query="Apakah setelah transfer lunas pelanggan dikirimkan kwitansi tagihan resmi?",
        expected_sources=["payment_policy.md"],
        category=None,
    ),
)

INDONESIAN_PARAPHRASE_EXPECTED_CHUNKS: Final[dict[str, tuple[str, ...]]] = {
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[0].query: ("kb_menus_01_c0",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[1].query: ("kb_menus_01_c1",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[2].query: ("kb_menus_01_c2",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[3].query: ("kb_menus_01_c3",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[4].query: ("kb_faq_01_c0",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[5].query: ("kb_faq_01_c1",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[6].query: ("kb_faq_01_c2",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[7].query: ("kb_faq_01_c3",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[8].query: ("kb_sop_01_c0",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[9].query: ("kb_sop_01_c1",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[10].query: ("kb_sop_01_c2",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[11].query: ("kb_sop_01_c3", "kb_sop_01_c4"),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[12].query: ("kb_payment_01_c0",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[13].query: ("kb_payment_01_c1",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[14].query: ("kb_payment_01_c2",),
    INDONESIAN_PARAPHRASE_EVAL_SAMPLES[15].query: ("kb_payment_01_c3",),
}

INDONESIAN_PARAPHRASE_NEGATIVE_QUERIES: Final[tuple[str, ...]] = (
    "Rekomendasi hotel murah dekat Malioboro Yogyakarta untuk liburan keluarga",
    "Jadwal keberangkatan kereta api Taksaka dari Stasiun Tugu Yogyakarta ke Gambir",
    "Berapa prakiraan cuaca hujan di Sleman dan Bantul besok malam?",
    "Tutorial konfigurasi reverse proxy Nginx dan SSL di server Ubuntu",
)


def _l2_normalize(vector: Sequence[float]) -> list[float]:
    norm = math.sqrt(sum(x * x for x in vector))
    if norm > 0.0:
        return [x / norm for x in vector]
    return [0.0] * len(vector)


class PurePythonTfidfEmbeddingFunction:
    """Corpus-fitted pure-Python word + char-ngram TF-IDF baseline (for AI-08 comparison)."""

    provider_name: str = "pure-python-tfidf-char-word"

    def __init__(self, corpus_texts: Sequence[str]) -> None:
        self._vocab: dict[str, int] = {}
        self._idf: list[float] = []
        self._fit(corpus_texts)

    @staticmethod
    def _tokenize(text: str) -> list[str]:
        cleaned = re.sub(r"[^a-z0-9\s]", " ", text.lower())
        words = [w for w in cleaned.split() if len(w) >= 2]
        tokens: list[str] = [f"w:{w}" for w in words]
        for w in words:
            for idx in range(len(w) - 3):
                tokens.append(f"c4:{w[idx : idx + 4]}")
        return tokens

    def _fit(self, corpus_texts: Sequence[str]) -> None:
        doc_freq: Counter[str] = Counter()
        num_docs = max(1, len(corpus_texts))
        for doc in corpus_texts:
            for tok in set(self._tokenize(doc)):
                doc_freq[tok] += 1

        sorted_terms = sorted(doc_freq.keys())
        self._vocab = {term: i for i, term in enumerate(sorted_terms)}
        self._idf = [
            math.log((1.0 + num_docs) / (1.0 + doc_freq[term])) + 1.0 for term in sorted_terms
        ]

    def embed_text(self, text: str) -> list[float]:
        if not self._vocab:
            return []
        vec = [0.0] * len(self._vocab)
        counts = Counter(self._tokenize(text))
        for tok, freq in counts.items():
            idx = self._vocab.get(tok)
            if idx is not None:
                vec[idx] = (1.0 + math.log(freq)) * self._idf[idx]
        return _l2_normalize(vec)

    def __call__(self, input: Sequence[str]) -> list[list[float]]:
        return [self.embed_text(item) for item in input]


@dataclass(frozen=True)
class EmbeddingBenchmarkRow:
    """Summary metrics for one embedding configuration on a query benchmark suite."""

    name: str
    suite: str
    max_distance: float
    hit_rate_at_3: float
    chunk_hit_rate_at_3: float
    negative_rejection_rate: float
    metadata_complete_ratio: float
    avg_query_ms: float
    missed_queries: tuple[str, ...]


def _evaluate_configuration(
    *,
    name: str,
    suite: str,
    embedding_function: EmbeddingFunction,
    max_distance: float,
    knowledge_dir: Path,
    samples: tuple[RetrievalEvalSample, ...],
    expected_chunk_ids: dict[str, tuple[str, ...]],
    negative_queries: tuple[str, ...],
) -> tuple[EmbeddingBenchmarkRow, HitAt3EvalReport]:
    adapter = InMemoryVectorStoreAdapter(
        collection_name="catering_knowledge_benchmark",
        embedding_function=embedding_function,
    )
    service = ChromaKnowledgeService(
        adapter=adapter,
        default_knowledge_dir=knowledge_dir,
        default_max_distance=max_distance,
    )
    service.ingest_directory(knowledge_dir)

    started = time.perf_counter()
    report = evaluate_knowledge_base_hit_at_3(
        service,
        samples=samples,
        negative_queries=negative_queries,
        expected_chunk_ids=expected_chunk_ids,
        use_category_filter=False,
    )
    elapsed_ms = (time.perf_counter() - started) * 1000.0
    total_queries = max(1, len(samples) + len(negative_queries))
    missed = tuple(str(d["query"]) for d in report.details if not bool(d["matched"]))

    row = EmbeddingBenchmarkRow(
        name=name,
        suite=suite,
        max_distance=max_distance,
        hit_rate_at_3=report.hit_rate_at_3,
        chunk_hit_rate_at_3=report.chunk_hit_rate_at_3,
        negative_rejection_rate=report.negative_rejection_rate,
        metadata_complete_ratio=report.metadata_complete_ratio,
        avg_query_ms=round(elapsed_ms / total_queries, 3),
        missed_queries=missed,
    )
    return row, report


def run_paraphrase_benchmark(
    knowledge_dir: Path | None = None,
) -> list[EmbeddingBenchmarkRow]:
    """Run reproducible offline AI-08 comparison on Indonesian paraphrase queries."""
    resolved_dir = knowledge_dir or resolve_default_knowledge_dir()

    # Collect ingested chunk corpus for corpus-fitted TF-IDF reference baseline.
    chunks = load_and_chunk_knowledge_dir(resolved_dir)
    corpus_texts = [chunk.content for chunk in chunks]

    local_hash = LocalHashEmbeddingFunction(dim=DEFAULT_EMBEDDING_DIM)
    tfidf_baseline = PurePythonTfidfEmbeddingFunction(corpus_texts)
    expected_map = dict(INDONESIAN_PARAPHRASE_EXPECTED_CHUNKS)

    configs: tuple[tuple[str, EmbeddingFunction, float], ...] = (
        ("local-hash (default 0.65)", local_hash, 0.65),
        ("local-hash (relaxed 0.75)", local_hash, 0.75),
        ("local-hash (loose 0.85)", local_hash, 0.85),
        ("tfidf-word+char4 (0.85)", tfidf_baseline, 0.85),
    )

    rows: list[EmbeddingBenchmarkRow] = []
    for name, emb_fn, max_dist in configs:
        row, _ = _evaluate_configuration(
            name=name,
            suite="indonesian_paraphrase_16",
            embedding_function=emb_fn,
            max_distance=max_dist,
            knowledge_dir=resolved_dir,
            samples=INDONESIAN_PARAPHRASE_EVAL_SAMPLES,
            expected_chunk_ids=expected_map,
            negative_queries=INDONESIAN_PARAPHRASE_NEGATIVE_QUERIES,
        )
        rows.append(row)

    return rows


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Run AI-08 Indonesian paraphrase Hit@3 embedding strategy benchmark."
    )
    parser.add_argument(
        "--knowledge-dir",
        type=Path,
        default=None,
        help="Path to curated knowledge base directory.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit machine-readable JSON output.",
    )
    args = parser.parse_args()

    rows = run_paraphrase_benchmark(knowledge_dir=args.knowledge_dir)
    payload: list[dict[str, Any]] = [
        {
            "name": r.name,
            "suite": r.suite,
            "max_distance": r.max_distance,
            "hit_rate_at_3": r.hit_rate_at_3,
            "chunk_hit_rate_at_3": r.chunk_hit_rate_at_3,
            "negative_rejection_rate": r.negative_rejection_rate,
            "metadata_complete_ratio": r.metadata_complete_ratio,
            "avg_query_ms": r.avg_query_ms,
            "missed_count": len(r.missed_queries),
            "missed_queries": list(r.missed_queries),
        }
        for r in rows
    ]

    if args.json:
        print(json.dumps(payload, indent=2, ensure_ascii=False))
    else:
        print("=== AI-08 Indonesian Paraphrase Retrieval Benchmark (16 Pos + 4 Hard Neg) ===")
        for item in payload:
            print(
                f"- {item['name']}: Hit@3={item['hit_rate_at_3']:.4f} | "
                f"Chunk@3={item['chunk_hit_rate_at_3']:.4f} | "
                f"NegRej={item['negative_rejection_rate']:.4f} | "
                f"Avg={item['avg_query_ms']}ms | Missed={item['missed_count']}"
            )
    return 0


if __name__ == "__main__":
    sys.exit(main())
