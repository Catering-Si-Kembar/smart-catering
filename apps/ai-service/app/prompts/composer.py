"""Pure layered prompt composer for AI V2. It performs no I/O and calls no model."""

from __future__ import annotations

import json
import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Final, Literal, Protocol

from app.contracts import AgentAudience, AgentChannel, SpecializedAgentId
from app.prompts.base import (
    BASE_POLICY,
    RESERVED_TAGS,
    STATE_HEADER,
    UNTRUSTED_DATA_TAG,
    USER_MESSAGE_TAG,
    neutralize_untrusted_text,
)
from app.prompts.few_shot import render_few_shot, select_few_shot
from app.prompts.personas import PersonaId, render_persona, resolve_persona_id
from app.prompts.profiles import (
    GenerationProfile,
    get_generation_profile,
    get_prompt_version,
    reply_profile_name,
)

ActorRole = Literal["ADMIN", "STAFF", "CUSTOMER", "GUEST"]
IntentLabel = Literal[
    "product_inquiry",
    "transaction",
    "complaint",
    "business_operations",
    "other",
    "out_of_domain",
]
UntrustedKind = Literal["tool_output", "document", "session_data"]

MAX_HISTORY_TURNS: Final[int] = 8
MAX_HISTORY_TURN_CHARS: Final[int] = 2000
MAX_UNTRUSTED_BLOCK_CHARS: Final[int] = 4800

_INTERNAL_ROLES: Final[frozenset[str]] = frozenset({"ADMIN", "STAFF"})
_INTENTS: Final[frozenset[str]] = frozenset(
    {
        "product_inquiry",
        "transaction",
        "complaint",
        "business_operations",
        "other",
        "out_of_domain",
    }
)
_UNTRUSTED_KINDS: Final[frozenset[str]] = frozenset({"tool_output", "document", "session_data"})
_ORDER_NUMBER_RE: Final[re.Pattern[str]] = re.compile(r"ORD-\d{6}-[0-9A-F]{4}")
_LABEL_RE: Final[re.Pattern[str]] = re.compile(r"[A-Za-z0-9_.:/-]{1,80}")
_RESERVED_TAG_RE: Final[re.Pattern[str]] = re.compile(
    rf"<\s*/?\s*(?:{'|'.join(RESERVED_TAGS)})\b", re.IGNORECASE
)


class HistoryTurn(Protocol):
    """Shape shared with RagChatHistoryItem."""

    @property
    def role(self) -> str: ...

    @property
    def content(self) -> str: ...


@dataclass(frozen=True, slots=True)
class SkillLayer:
    """Body of one reviewed SKILL.md, loaded by the trusted skill registry."""

    skill_id: str
    version: str
    body: str


@dataclass(frozen=True, slots=True)
class TrustedState:
    """Server-verified facts. Only closed or strictly validated values are accepted.

    Free text that came from a person or a database (menu names, complaint summaries, history
    summaries) must be passed as an UntrustedBlock of kind "session_data" instead.
    """

    audience: AgentAudience
    role: ActorRole
    channel: AgentChannel
    identity_verified: bool
    current_date_wib: str
    active_intent: IntentLabel | None = None
    verified_order_number: str | None = None
    portions: int | None = None
    event_date: str | None = None
    pending_confirmation: bool = False

    def __post_init__(self) -> None:
        if self.audience not in {"internal", "external"}:
            raise ValueError("audience must be 'internal' or 'external'.")
        if self.channel not in {"web", "whatsapp"}:
            raise ValueError("channel must be 'web' or 'whatsapp'.")
        if self.role not in _INTERNAL_ROLES | {"CUSTOMER", "GUEST"}:
            raise ValueError("role is not a known server role.")
        if (self.role in _INTERNAL_ROLES) != (self.audience == "internal"):
            raise ValueError("role does not match audience.")
        if self.active_intent is not None and self.active_intent not in _INTENTS:
            raise ValueError("active_intent is not a known intent.")
        if self.verified_order_number is not None and not _ORDER_NUMBER_RE.fullmatch(
            self.verified_order_number
        ):
            raise ValueError("verified_order_number must look like ORD-YYYYMM-XXXX (hex suffix).")
        if self.portions is not None and (
            type(self.portions) is not int or not 1 <= self.portions <= 100_000
        ):
            raise ValueError("portions must be an integer within 1-100000.")
        for value in (self.current_date_wib, self.event_date):
            if value is not None and date.fromisoformat(value).isoformat() != value:
                raise ValueError("dates must use YYYY-MM-DD.")


@dataclass(frozen=True, slots=True)
class UntrustedBlock:
    """Tool output, retrieved text, or conversational free text. Always rendered as data."""

    kind: UntrustedKind
    source: str
    content: str


@dataclass(frozen=True, slots=True)
class ComposedPrompt:
    """Messages plus the metadata a trace needs to reproduce or roll back the prompt."""

    messages: tuple[dict[str, str], ...]
    prompt_version: str
    prompt_hash: str
    persona_id: PersonaId
    few_shot_ids: tuple[str, ...]
    skill_ids: tuple[str, ...]
    generation_profile: GenerationProfile


def _require_trusted_text(value: object, label: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{label} must be non-empty text from the repository.")
    if _RESERVED_TAG_RE.search(value):
        raise ValueError(f"{label} contains a reserved data delimiter.")
    return value.strip()


def _require_label(value: str, label: str) -> str:
    if not _LABEL_RE.fullmatch(value):
        raise ValueError(f"{label} must be a short identifier.")
    return value


def _render_state(state: TrustedState) -> str:
    facts: dict[str, str | int | bool | None] = {
        "audience": state.audience,
        "role": state.role,
        "channel": state.channel,
        "identity_verified": state.identity_verified,
        "today_wib": state.current_date_wib,
        "active_intent": state.active_intent,
        "verified_order_number": state.verified_order_number,
        "portions": state.portions,
        "event_date": state.event_date,
        "pending_confirmation": state.pending_confirmation,
    }
    present = {key: value for key, value in facts.items() if value is not None}
    return f"{STATE_HEADER}\n{json.dumps(present, ensure_ascii=False)}"


def _render_untrusted_block(block: UntrustedBlock) -> str:
    if block.kind not in _UNTRUSTED_KINDS:
        raise ValueError(f"Unknown untrusted block kind: {block.kind!r}.")
    source = _require_label(block.source, "source")
    content = neutralize_untrusted_text(block.content, max_chars=MAX_UNTRUSTED_BLOCK_CHARS)
    return (
        f'<{UNTRUSTED_DATA_TAG} kind="{block.kind}" source="{source}">\n'
        f"{content}\n"
        f"</{UNTRUSTED_DATA_TAG}>"
    )


def _render_history(history: Sequence[HistoryTurn], limit: int) -> list[dict[str, str]]:
    messages: list[dict[str, str]] = []
    for turn in history[-limit:] if limit > 0 else ():
        if turn.role not in {"user", "assistant"}:
            raise ValueError("history may only contain user and assistant turns.")
        content = neutralize_untrusted_text(turn.content, max_chars=MAX_HISTORY_TURN_CHARS)
        if content:
            messages.append({"role": turn.role, "content": content})
    return messages


def compose_prompt(
    *,
    agent_id: SpecializedAgentId,
    agent_role: str,
    state: TrustedState,
    user_message: str,
    skills: Sequence[SkillLayer] = (),
    untrusted_blocks: Sequence[UntrustedBlock] = (),
    history: Sequence[HistoryTurn] = (),
    prompt_version: str | None = None,
    generation_profile: str | None = None,
    max_few_shot: int = 2,
    max_history_turns: int = MAX_HISTORY_TURNS,
) -> ComposedPrompt:
    """Assemble the layers in their fixed order.

    System message (trusted): base policy, persona, agent role, active skills, few-shot, verified
    state. Then history. Final user message (data): untrusted blocks, then the user's own text.
    """
    version = get_prompt_version(prompt_version)
    profile = get_generation_profile(generation_profile or reply_profile_name(state.audience))
    examples = select_few_shot(
        agent_id=agent_id,
        audience=state.audience,
        channel=state.channel,
        limit=max_few_shot,
        enabled_ids=version.few_shot_ids,
    )

    sections = [
        BASE_POLICY,
        render_persona(state.audience, state.channel),
        _require_trusted_text(agent_role, "agent_role"),
    ]
    skill_ids: list[str] = []
    for skill in skills:
        skill_id = (
            f"{_require_label(skill.skill_id, 'skill_id')}"
            f"@{_require_label(skill.version, 'skill version')}"
        )
        body = _require_trusted_text(skill.body, f"skill {skill_id}")
        sections.append(f"SKILL AKTIF: {skill_id}\n{body}")
        skill_ids.append(skill_id)
    if examples:
        sections.append(render_few_shot(examples))
    sections.append(_render_state(state))

    question = neutralize_untrusted_text(user_message)
    if not question:
        raise ValueError("user_message must not be empty.")
    final_parts = [_render_untrusted_block(block) for block in untrusted_blocks]
    final_parts.append(f"<{USER_MESSAGE_TAG}>\n{question}\n</{USER_MESSAGE_TAG}>")

    return ComposedPrompt(
        messages=(
            {"role": "system", "content": "\n\n".join(sections)},
            *_render_history(history, max_history_turns),
            {"role": "user", "content": "\n\n".join(final_parts)},
        ),
        prompt_version=version.version,
        prompt_hash=version.content_hash,
        persona_id=resolve_persona_id(state.audience, state.channel),
        few_shot_ids=tuple(example.id for example in examples),
        skill_ids=tuple(skill_ids),
        generation_profile=profile,
    )
