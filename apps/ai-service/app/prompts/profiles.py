from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from dataclasses import asdict, dataclass
from typing import Final, Literal

from app.contracts import AgentAudience
from app.prompts.base import BASE_POLICY, STATE_HEADER
from app.prompts.few_shot import FEW_SHOT_EXAMPLES, render_few_shot
from app.prompts.personas import persona_hash_material

# --- Prompt versions ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class PromptVersion:
    """A selectable prompt bundle. Roll back by selecting another registered version."""

    version: str
    description: str
    few_shot_ids: tuple[str, ...]

    @property
    def content_hash(self) -> str:
        """SHA-256 over this package's static text; agent role and skills carry own versions."""
        enabled = [item for item in FEW_SHOT_EXAMPLES if item.id in self.few_shot_ids]
        material = {
            "base_policy": BASE_POLICY,
            "state_header": STATE_HEADER,
            "personas": persona_hash_material(),
            "few_shot_rendered": render_few_shot(enabled),
            "few_shot": [asdict(item) for item in enabled],
        }
        canonical = json.dumps(material, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


DEFAULT_PROMPT_VERSION: Final[str] = "2.0.0"

PROMPT_VERSIONS: Final[Mapping[str, PromptVersion]] = {
    item.version: item
    for item in (
        PromptVersion(
            version="2.0.0-persona",
            description="Base policy dan persona tanpa few-shot (pembanding E2).",
            few_shot_ids=(),
        ),
        PromptVersion(
            version="2.0.0",
            description="Base policy, persona, dan few-shot placeholder (E3 ke atas).",
            few_shot_ids=tuple(item.id for item in FEW_SHOT_EXAMPLES),
        ),
    )
}


def get_prompt_version(version: str | None = None) -> PromptVersion:
    """Return a registered prompt version; unknown names fail instead of silently defaulting."""
    key = version or DEFAULT_PROMPT_VERSION
    try:
        return PROMPT_VERSIONS[key]
    except KeyError:
        known = ", ".join(sorted(PROMPT_VERSIONS))
        raise ValueError(f"Unknown prompt version {key!r}. Known versions: {known}.") from None


# --- Generation profiles -----------------------------------------------------------------------

GenerationProfileName = Literal[
    "tool_calling", "external_reply", "internal_reply", "local_insight", "legacy_v1"
]


@dataclass(frozen=True, slots=True)
class GenerationProfile:
    """Sampling parameters; None means the parameter is not sent to the provider."""

    name: GenerationProfileName
    temperature: float
    top_p: float | None
    max_tokens: int | None

    def as_request_params(self) -> dict[str, float | int]:
        """Return only the parameters to merge into an OpenAI-compatible request body."""
        params: dict[str, float | int] = {"temperature": self.temperature}
        if self.top_p is not None:
            params["top_p"] = self.top_p
        if self.max_tokens is not None:
            params["max_tokens"] = self.max_tokens
        return params


@dataclass(frozen=True, slots=True)
class _ProfileBounds:
    temperature: tuple[float, float]
    max_tokens: tuple[int, int] | None


GENERATION_PROFILES: Final[Mapping[GenerationProfileName, GenerationProfile]] = {
    "tool_calling": GenerationProfile("tool_calling", 0.1, 0.9, 1024),
    "external_reply": GenerationProfile("external_reply", 0.5, 0.9, 512),
    "internal_reply": GenerationProfile("internal_reply", 0.3, 0.9, 1024),
    "local_insight": GenerationProfile("local_insight", 0.25, 0.9, 1024),
    # Exactly what OpenAICompatibleLLMClient sends today, kept as the rollback target.
    "legacy_v1": GenerationProfile("legacy_v1", 0.1, None, None),
}

# Ranges from issue #108. local_insight is pinned to 0.25, the value shipped in PR #101.
# tool_calling has no token range in the issue; 256-2048 is this module's own guard.
_PROFILE_BOUNDS: Final[Mapping[GenerationProfileName, _ProfileBounds]] = {
    "tool_calling": _ProfileBounds((0.0, 0.2), (256, 2048)),
    "external_reply": _ProfileBounds((0.4, 0.7), (256, 512)),
    "internal_reply": _ProfileBounds((0.2, 0.4), (512, 1024)),
    "local_insight": _ProfileBounds((0.25, 0.25), (1024, 2048)),
    "legacy_v1": _ProfileBounds((0.1, 0.1), None),
}


def reply_profile_name(audience: AgentAudience) -> GenerationProfileName:
    """Default final-reply profile for an audience."""
    return "internal_reply" if audience == "internal" else "external_reply"


def get_generation_profile(
    name: str,
    *,
    temperature: float | None = None,
    top_p: float | None = None,
    max_tokens: int | None = None,
) -> GenerationProfile:
    """Return a profile, optionally tuned for an experiment but never outside its range."""
    base = next((item for key, item in GENERATION_PROFILES.items() if key == name), None)
    if base is None:
        known = ", ".join(sorted(GENERATION_PROFILES))
        raise ValueError(f"Unknown generation profile {name!r}. Known profiles: {known}.")

    tuned = GenerationProfile(
        name=base.name,
        temperature=base.temperature if temperature is None else temperature,
        top_p=base.top_p if top_p is None else top_p,
        max_tokens=base.max_tokens if max_tokens is None else max_tokens,
    )
    bounds = _PROFILE_BOUNDS[base.name]
    low, high = bounds.temperature
    if not low <= tuned.temperature <= high:
        raise ValueError(f"{base.name}: temperature must be within {low}-{high}.")
    if tuned.top_p is not None and not 0.0 < tuned.top_p <= 1.0:
        raise ValueError(f"{base.name}: top_p must be within (0, 1].")
    if bounds.max_tokens is None:
        if tuned != base:
            raise ValueError(f"{base.name}: this rollback profile cannot be tuned.")
    elif tuned.max_tokens is None or not (
        bounds.max_tokens[0] <= tuned.max_tokens <= bounds.max_tokens[1]
    ):
        raise ValueError(
            f"{base.name}: max_tokens must be within {bounds.max_tokens[0]}-{bounds.max_tokens[1]}."
        )
    return tuned
