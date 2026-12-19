from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Final

from dotenv import dotenv_values

DEFAULT_ENV_PATH: Final[Path] = Path(__file__).resolve().parent.parent.parent.parent / ".env"
VALID_APP_ENVS: Final[frozenset[str]] = frozenset({"development", "test", "production"})
ALLOWED_SETTING_KEYS: Final[frozenset[str]] = frozenset(
    {
        "APP_ENV",
        "BACKEND_API_URL",
        "CHROMA_URL",
        "CHROMA_COLLECTION_NAME",
        "CHROMA_MAX_DISTANCE",
        "RAG_TIMEOUT_SECONDS",
        "DOCS_ENABLED",
        "DOCS_USERNAME",
        "DOCS_PASSWORD",
        "INTERNAL_SERVICE_SECRET",
        "LLM_API_KEY",
        "LLM_BASE_URL",
        "LLM_MODEL",
        "EMBEDDING_MODEL",
        "EMBEDDING_BASE_URL",
        "EMBEDDING_API_KEY",
        "MODAL_SLM_BASE_URL",
        "MODAL_API_KEY",
        "MODAL_SLM_MODEL",
        "MODAL_SLM_FALLBACK_MODEL",
        "MODAL_TIMEOUT_SECONDS",
        "MODAL_MAX_TOKENS",
        "MODAL_DISABLE_THINKING",
        "AI_V2_ENABLED",
        "AI_V2_PROMPT_VERSION",
        "AI_V2_GENERATION_PROFILE",
        "AI_V2_REASONING_HEADROOM_TOKENS",
        "AI_HYBRID_LLM_ROUTER_ENABLED",
        "AI_HYBRID_LLM_ROUTER_TIMEOUT_SECONDS",
    }
)


@dataclass(frozen=True, slots=True)
class AppSettings:
    """Immutable runtime configuration for the AI service with secret redaction."""

    app_env: str = "development"
    backend_api_url: str = "http://127.0.0.1:3001"
    chroma_url: str = "http://127.0.0.1:8000"
    chroma_collection_name: str = "catering_knowledge"
    chroma_max_distance: float | None = None
    rag_timeout_seconds: float = 15.0
    docs_enabled_raw: str | None = None
    docs_username: str = ""
    docs_password: str = ""
    internal_service_secret: str = ""
    llm_api_key: str = ""
    llm_base_url: str = ""
    llm_model: str = ""
    embedding_model: str = ""
    embedding_base_url: str = ""
    embedding_api_key: str = ""
    modal_slm_base_url: str = ""
    modal_api_key: str = ""
    modal_slm_model: str = ""
    modal_slm_fallback_model: str = ""
    modal_timeout_seconds: float = 18.0
    modal_max_tokens: int = 1024
    modal_disable_thinking: bool = False
    ai_v2_enabled: bool = False
    ai_v2_prompt_version: str = "1.0.0"
    ai_v2_generation_profile: str = "legacy_v1"
    ai_v2_reasoning_headroom_tokens: int = 1024
    ai_hybrid_llm_router_enabled: bool = True
    ai_hybrid_llm_router_timeout_seconds: float = 2.5

    def __repr__(self) -> str:
        return (
            f"AppSettings(app_env={self.app_env!r}, "
            f"backend_api_url={self.backend_api_url!r}, "
            f"chroma_url={self.chroma_url!r}, "
            f"chroma_collection_name={self.chroma_collection_name!r}, "
            f"chroma_max_distance={self.chroma_max_distance!r}, "
            f"rag_timeout_seconds={self.rag_timeout_seconds!r}, "
            f"docs_enabled_raw={self.docs_enabled_raw!r}, "
            f"docs_username={self.docs_username!r}, "
            "docs_password='[REDACTED]', "
            "internal_service_secret='[REDACTED]', "
            "llm_api_key='[REDACTED]', "
            f"llm_base_url={self.llm_base_url!r}, "
            f"llm_model={self.llm_model!r}, "
            f"embedding_model={self.embedding_model!r}, "
            f"embedding_base_url={self.embedding_base_url!r}, "
            "embedding_api_key='[REDACTED]', "
            f"modal_slm_base_url={self.modal_slm_base_url!r}, "
            "modal_api_key='[REDACTED]', "
            f"modal_slm_model={self.modal_slm_model!r}, "
            f"modal_slm_fallback_model={self.modal_slm_fallback_model!r}, "
            f"modal_timeout_seconds={self.modal_timeout_seconds!r}, "
            f"modal_max_tokens={self.modal_max_tokens!r}, "
            f"modal_disable_thinking={self.modal_disable_thinking!r}, "
            f"ai_v2_enabled={self.ai_v2_enabled!r}, "
            f"ai_v2_prompt_version={self.ai_v2_prompt_version!r}, "
            f"ai_v2_generation_profile={self.ai_v2_generation_profile!r}, "
            f"ai_v2_reasoning_headroom_tokens={self.ai_v2_reasoning_headroom_tokens!r}, "
            f"ai_hybrid_llm_router_enabled={self.ai_hybrid_llm_router_enabled!r}, "
            f"ai_hybrid_llm_router_timeout_seconds={self.ai_hybrid_llm_router_timeout_seconds!r})"
        )

    def __str__(self) -> str:
        return self.__repr__()


def _filter_allowed_settings(values: Mapping[str, str | None]) -> dict[str, str | None]:
    return {key: value for key, value in values.items() if key in ALLOWED_SETTING_KEYS}


def _read_env_file(path: Path) -> dict[str, str | None]:
    try:
        with path.open(encoding="utf-8") as stream:
            return _filter_allowed_settings(dotenv_values(stream=stream, interpolate=False))
    except FileNotFoundError:
        return {}


def load_settings(
    env: Mapping[str, str | None] | None = None,
    *,
    env_file: Path | str | None = None,
) -> AppSettings:
    """Load service settings without mutating global os.environ."""
    if env is None:
        target_path = Path(env_file) if env_file is not None else DEFAULT_ENV_PATH
        file_values = _read_env_file(target_path)
        merged: dict[str, str | None] = {
            **file_values,
            **_filter_allowed_settings(os.environ),
        }
    else:
        if env_file is not None:
            file_values = _read_env_file(Path(env_file))
            merged = {**file_values, **_filter_allowed_settings(env)}
        else:
            merged = _filter_allowed_settings(env)

    raw_app_env = merged.get("APP_ENV")
    app_env = (
        raw_app_env.strip()
        if raw_app_env is not None and raw_app_env.strip() != ""
        else "development"
    )

    raw_backend_api_url = merged.get("BACKEND_API_URL")
    backend_api_url = (
        raw_backend_api_url.strip()
        if raw_backend_api_url is not None and raw_backend_api_url.strip() != ""
        else "http://127.0.0.1:3001"
    )

    raw_chroma_url = merged.get("CHROMA_URL")
    chroma_url = (
        raw_chroma_url.strip()
        if raw_chroma_url is not None and raw_chroma_url.strip() != ""
        else "http://127.0.0.1:8000"
    )

    raw_collection = merged.get("CHROMA_COLLECTION_NAME")
    chroma_collection_name = (
        raw_collection.strip()
        if raw_collection is not None and raw_collection.strip() != ""
        else "catering_knowledge"
    )

    raw_max_distance = (merged.get("CHROMA_MAX_DISTANCE") or "").strip()
    chroma_max_distance: float | None = None
    if raw_max_distance:
        try:
            parsed_distance = float(raw_max_distance)
            if 0.0 < parsed_distance <= 2.0:
                chroma_max_distance = parsed_distance
        except ValueError:
            chroma_max_distance = None

    raw_timeout = (merged.get("RAG_TIMEOUT_SECONDS") or "").strip()
    rag_timeout_seconds = 15.0
    if raw_timeout:
        try:
            parsed_timeout = float(raw_timeout)
            if 1.0 <= parsed_timeout <= 60.0:
                rag_timeout_seconds = parsed_timeout
        except ValueError:
            rag_timeout_seconds = 15.0

    docs_enabled_raw = merged.get("DOCS_ENABLED")
    docs_username = merged.get("DOCS_USERNAME") or ""
    docs_password = merged.get("DOCS_PASSWORD") or ""

    internal_service_secret = merged.get("INTERNAL_SERVICE_SECRET") or ""
    llm_api_key = merged.get("LLM_API_KEY") or ""
    llm_base_url = (merged.get("LLM_BASE_URL") or "").strip()
    llm_model = (merged.get("LLM_MODEL") or "").strip()
    embedding_model = (merged.get("EMBEDDING_MODEL") or "").strip()
    embedding_base_url = (merged.get("EMBEDDING_BASE_URL") or "").strip()
    embedding_api_key = merged.get("EMBEDDING_API_KEY") or ""
    modal_slm_base_url = (merged.get("MODAL_SLM_BASE_URL") or "").strip()
    modal_api_key = merged.get("MODAL_API_KEY") or ""
    modal_slm_model = (merged.get("MODAL_SLM_MODEL") or "").strip()
    modal_slm_fallback_model = (merged.get("MODAL_SLM_FALLBACK_MODEL") or "").strip()

    raw_modal_timeout = (merged.get("MODAL_TIMEOUT_SECONDS") or "").strip()
    modal_timeout_seconds = 18.0
    if raw_modal_timeout:
        try:
            parsed_modal_timeout = float(raw_modal_timeout)
            if 1.0 <= parsed_modal_timeout <= 120.0:
                modal_timeout_seconds = parsed_modal_timeout
        except ValueError:
            modal_timeout_seconds = 18.0

    raw_modal_max_tokens = (merged.get("MODAL_MAX_TOKENS") or "").strip()
    modal_max_tokens = 1024
    if raw_modal_max_tokens:
        try:
            parsed_max_tokens = int(raw_modal_max_tokens)
            if 256 <= parsed_max_tokens <= 4096:
                modal_max_tokens = parsed_max_tokens
        except ValueError:
            modal_max_tokens = 1024

    raw_reasoning_headroom = (merged.get("AI_V2_REASONING_HEADROOM_TOKENS") or "").strip()
    ai_v2_reasoning_headroom_tokens = 1024
    if raw_reasoning_headroom:
        try:
            parsed_headroom = int(raw_reasoning_headroom)
            if 0 <= parsed_headroom <= 4096:
                ai_v2_reasoning_headroom_tokens = parsed_headroom
        except ValueError:
            ai_v2_reasoning_headroom_tokens = 1024

    raw_disable_thinking = (merged.get("MODAL_DISABLE_THINKING") or "").strip().lower()
    modal_disable_thinking = raw_disable_thinking in {"true", "1", "yes"}

    raw_ai_v2_enabled = (merged.get("AI_V2_ENABLED") or "").strip().lower()
    ai_v2_enabled = raw_ai_v2_enabled in {"true", "1", "yes"}

    raw_hybrid_router = (merged.get("AI_HYBRID_LLM_ROUTER_ENABLED") or "").strip().lower()
    ai_hybrid_llm_router_enabled = (
        raw_hybrid_router not in {"false", "0", "no"} if raw_hybrid_router else True
    )

    raw_hybrid_timeout = (merged.get("AI_HYBRID_LLM_ROUTER_TIMEOUT_SECONDS") or "").strip()
    ai_hybrid_llm_router_timeout_seconds = 2.5
    if raw_hybrid_timeout:
        try:
            parsed_hybrid_timeout = float(raw_hybrid_timeout)
            if 0.5 <= parsed_hybrid_timeout <= 8.0:
                ai_hybrid_llm_router_timeout_seconds = parsed_hybrid_timeout
        except ValueError:
            ai_hybrid_llm_router_timeout_seconds = 2.5

    return AppSettings(
        app_env=app_env,
        backend_api_url=backend_api_url,
        chroma_url=chroma_url,
        chroma_collection_name=chroma_collection_name,
        chroma_max_distance=chroma_max_distance,
        rag_timeout_seconds=rag_timeout_seconds,
        docs_enabled_raw=docs_enabled_raw,
        docs_username=docs_username,
        docs_password=docs_password,
        internal_service_secret=internal_service_secret,
        llm_api_key=llm_api_key,
        llm_base_url=llm_base_url,
        llm_model=llm_model,
        embedding_model=embedding_model,
        embedding_base_url=embedding_base_url,
        embedding_api_key=embedding_api_key,
        modal_slm_base_url=modal_slm_base_url,
        modal_api_key=modal_api_key,
        modal_slm_model=modal_slm_model,
        modal_slm_fallback_model=modal_slm_fallback_model,
        modal_timeout_seconds=modal_timeout_seconds,
        modal_max_tokens=modal_max_tokens,
        modal_disable_thinking=modal_disable_thinking,
        ai_v2_enabled=ai_v2_enabled,
        ai_v2_prompt_version=(merged.get("AI_V2_PROMPT_VERSION") or "").strip() or "1.0.0",
        ai_v2_generation_profile=(
            (merged.get("AI_V2_GENERATION_PROFILE") or "").strip() or "legacy_v1"
        ),
        ai_v2_reasoning_headroom_tokens=ai_v2_reasoning_headroom_tokens,
        ai_hybrid_llm_router_enabled=ai_hybrid_llm_router_enabled,
        ai_hybrid_llm_router_timeout_seconds=ai_hybrid_llm_router_timeout_seconds,
    )
