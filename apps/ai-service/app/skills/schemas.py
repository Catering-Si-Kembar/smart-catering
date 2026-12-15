from __future__ import annotations

from typing import Final, Literal

from pydantic import BaseModel, ConfigDict, Field

SkillAgentScope = Literal["knowledge", "transaction", "complaint", "operations", "shared"]

VALID_SKILL_AGENT_SCOPES: Final[frozenset[str]] = frozenset(
    {"knowledge", "transaction", "complaint", "operations", "shared"}
)

KNOWN_V2_TOOL_NAMES: Final[frozenset[str]] = frozenset(
    {
        "search_catering_knowledge",
        "get_menu_catalog",
        "calculate_order_estimate",
        "get_order_details",
        "get_invoice_and_payment_status",
        "get_production_schedule",
        "calculate_menu_ingredients",
        "predict_sentiment",
        "create_complaint_ticket",
        "notify_owner",
        "get_complaint_status",
        "get_business_kpi",
        "get_sales_summary",
        "get_demand_forecast",
        "generate_business_insight",
    }
)


class SkillValidationError(ValueError):
    """Raised when a SKILL.md manifest or directory fails startup integrity checks."""


class UnknownSkillError(KeyError):
    """Raised when requesting a skill ID that is unregistered or forbidden for the target agent."""


class SkillManifest(BaseModel):
    """Lightweight startup manifest exposed during progressive-disclosure skill selection."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    name: str = Field(min_length=1, max_length=64)
    description: str = Field(min_length=1, max_length=300)
    agent: SkillAgentScope
    version: str = Field(min_length=5, max_length=32)
    tool_candidates: tuple[str, ...] = Field(default_factory=tuple)
    relative_path: str
    char_count: int = Field(ge=1)
    sha256: str = Field(min_length=64, max_length=64)

    @property
    def versioned_id(self) -> str:
        return f"{self.name}@{self.version}"


class LoadedSkill(BaseModel):
    """Activated skill containing both verified manifest and bounded procedural body."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    manifest: SkillManifest
    body: str
    truncated: bool = False
