from __future__ import annotations

from app.chroma.chunker import chunk_markdown_body, load_and_chunk_knowledge_dir
from app.chroma.client import (
    ChromaHttpVectorStoreAdapter,
    ChromaKnowledgeService,
    InMemoryVectorStoreAdapter,
    VectorStoreAdapter,
    build_default_chroma_service,
)
from app.chroma.embedding import (
    DEFAULT_EMBEDDING_DIM,
    DEFAULT_LOCAL_HASH_MAX_DISTANCE,
    DEFAULT_SEMANTIC_MAX_DISTANCE,
    LocalHashEmbeddingFunction,
    OpenAICompatibleEmbeddingFunction,
    SentenceTransformerEmbeddingFunction,
    build_embedding_function,
    cosine_distance,
    describe_embedding_provider,
    l2_normalize,
    resolve_default_max_distance,
)
from app.chroma.schemas import (
    ChromaCollectionNotFoundError,
    ChromaIngestSummary,
    ChromaQueryHit,
    ChromaUnavailableError,
    ChunkMetadataRecord,
    HitAt3EvalReport,
    KnowledgeChunkRecord,
)

__all__ = [
    "DEFAULT_EMBEDDING_DIM",
    "DEFAULT_LOCAL_HASH_MAX_DISTANCE",
    "DEFAULT_SEMANTIC_MAX_DISTANCE",
    "ChromaCollectionNotFoundError",
    "ChromaHttpVectorStoreAdapter",
    "ChromaIngestSummary",
    "ChromaKnowledgeService",
    "ChromaQueryHit",
    "ChromaUnavailableError",
    "ChunkMetadataRecord",
    "HitAt3EvalReport",
    "InMemoryVectorStoreAdapter",
    "KnowledgeChunkRecord",
    "LocalHashEmbeddingFunction",
    "OpenAICompatibleEmbeddingFunction",
    "SentenceTransformerEmbeddingFunction",
    "VectorStoreAdapter",
    "build_default_chroma_service",
    "build_embedding_function",
    "chunk_markdown_body",
    "cosine_distance",
    "describe_embedding_provider",
    "l2_normalize",
    "load_and_chunk_knowledge_dir",
    "resolve_default_max_distance",
]
