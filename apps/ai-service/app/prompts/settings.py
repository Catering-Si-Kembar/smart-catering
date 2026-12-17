"""Selects which prompt bundle and sampling mode the AI V2 harness uses."""

from __future__ import annotations

import logging
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Final, Literal, cast

from app.contracts import AgentAudience
from app.prompts.profiles import (
    PROMPT_VERSIONS,
    GenerationProfile,
    get_generation_profile,
    reply_profile_name,
)

logger = logging.getLogger("smart_catering.ai_service.agents")

GenerationMode = Literal["legacy_v1", "auto"]

# The single-block prompt in app/agents/prompts.py. Kept as the rollback target.
LEGACY_PROMPT_VERSION: Final[str] = "1.0.0"


@dataclass(frozen=True, slots=True)
class ResponseSettings:
    """Prompt and sampling choices for one harness instance.

    ``use_skills`` and ``use_state`` exist for the E1-E5 comparison only. They change the prompt
    text, never routing, skill selection, or the tools an actor may call.
    """

    prompt_version: str = LEGACY_PROMPT_VERSION
    generation_mode: GenerationMode = "legacy_v1"
    use_skills: bool = True
    use_state: bool = True

    def __post_init__(self) -> None:
        if self.prompt_version not in {LEGACY_PROMPT_VERSION, *PROMPT_VERSIONS}:
            known = ", ".join(sorted({LEGACY_PROMPT_VERSION, *PROMPT_VERSIONS}))
            raise ValueError(f"Unknown prompt version. Known versions: {known}.")
        if self.generation_mode not in {"legacy_v1", "auto"}:
            raise ValueError("Generation profile must be 'legacy_v1' or 'auto'.")

    @property
    def layered(self) -> bool:
        return self.prompt_version != LEGACY_PROMPT_VERSION

    def profile_for_call(
        self, *, audience: AgentAudience, can_call_tools: bool, has_tool_results: bool
    ) -> GenerationProfile:
        """Stay tool-safe until tool evidence exists, then switch to the reply profile."""
        if self.generation_mode == "legacy_v1":
            return get_generation_profile("legacy_v1")
        if can_call_tools and not has_tool_results:
            return get_generation_profile("tool_calling")
        return get_generation_profile(reply_profile_name(audience))


# Experiments from issue #108, each adding to the previous one. "current" is the default setup.
EXPERIMENT_VARIANTS: Final[Mapping[str, ResponseSettings]] = {
    "current": ResponseSettings(),
    "E1": ResponseSettings(use_skills=False, use_state=False),
    "E2": ResponseSettings("2.0.0-persona", use_skills=False, use_state=False),
    "E3": ResponseSettings("2.0.0", use_skills=False, use_state=False),
    "E4": ResponseSettings("2.0.0", use_state=False),
    "E5": ResponseSettings("2.0.0", generation_mode="auto"),
    # E4 as it would run in production, where the conversation state is always on.
    "candidate": ResponseSettings("2.0.0"),
}


def resolve_response_settings(prompt_version: str, generation_profile: str) -> ResponseSettings:
    """Build settings from configuration. An unknown value falls back to the legacy setup."""
    try:
        return ResponseSettings(
            prompt_version=prompt_version or LEGACY_PROMPT_VERSION,
            generation_mode=cast(GenerationMode, generation_profile or "legacy_v1"),
        )
    except ValueError as exc:
        logger.warning("Invalid AI V2 response settings, using the legacy setup: %s", exc)
        return ResponseSettings()
