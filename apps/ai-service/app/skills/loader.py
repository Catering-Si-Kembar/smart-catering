from __future__ import annotations

import hashlib
import re
from pathlib import Path
from typing import Final, cast

from app.skills.schemas import (
    KNOWN_V2_TOOL_NAMES,
    VALID_SKILL_AGENT_SCOPES,
    SkillAgentScope,
    SkillManifest,
    SkillValidationError,
)

DEFAULT_MAX_SKILL_CHARS: Final[int] = 4000
_SLUG_RE: Final[re.Pattern[str]] = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
_SEMVER_RE: Final[re.Pattern[str]] = re.compile(r"^\d+\.\d+\.\d+$")


def _strip_quotes(value: str) -> str:
    trimmed = value.strip()
    if len(trimmed) >= 2 and trimmed[0] == trimmed[-1] and trimmed[0] in {"'", '"'}:
        return trimmed[1:-1].strip()
    return trimmed


def _parse_inline_list(raw_value: str) -> list[str]:
    inner = raw_value.strip()
    if inner.startswith("[") and inner.endswith("]"):
        body = inner[1:-1].strip()
        if not body:
            return []
        return [_strip_quotes(item) for item in body.split(",") if _strip_quotes(item)]
    cleaned = _strip_quotes(inner)
    return [cleaned] if cleaned else []


def parse_skill_frontmatter(raw_text: str, *, source_label: str) -> tuple[dict[str, object], str]:
    """Parse strict, safe YAML subset frontmatter from a SKILL.md file (no arbitrary YAML eval)."""
    normalized = raw_text.replace("\r\n", "\n")
    lines = normalized.split("\n")
    if not lines or lines[0].strip() != "---":
        raise SkillValidationError(f"{source_label}: missing opening '---' YAML frontmatter.")

    closing_idx = -1
    for idx in range(1, len(lines)):
        if lines[idx].strip() == "---":
            closing_idx = idx
            break
    if closing_idx == -1:
        raise SkillValidationError(f"{source_label}: missing closing '---' YAML frontmatter.")

    top_level: dict[str, object] = {}
    metadata_block: dict[str, object] = {}
    in_metadata = False
    active_list_key: str | None = None

    for line in lines[1:closing_idx]:
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue

        indent = len(line) - len(line.lstrip(" "))
        if indent == 0:
            in_metadata = False
            active_list_key = None
            if ":" not in stripped:
                raise SkillValidationError(f"{source_label}: malformed frontmatter line '{line}'.")
            key, val = stripped.split(":", 1)
            k = key.strip()
            v = val.strip()
            if k == "metadata":
                if v:
                    raise SkillValidationError(
                        f"{source_label}: 'metadata' must be a nested YAML block."
                    )
                in_metadata = True
                continue
            top_level[k] = _strip_quotes(v)
            continue

        if not in_metadata:
            raise SkillValidationError(
                f"{source_label}: unexpected indentation outside 'metadata' block."
            )

        if stripped.startswith("- "):
            if active_list_key is None:
                raise SkillValidationError(
                    f"{source_label}: list item without parent key in metadata."
                )
            item = _strip_quotes(stripped[2:])
            existing = metadata_block.setdefault(active_list_key, [])
            if not isinstance(existing, list):
                raise SkillValidationError(
                    f"{source_label}: metadata key '{active_list_key}' is not a list."
                )
            if item:
                existing.append(item)
            continue

        active_list_key = None
        if ":" not in stripped:
            raise SkillValidationError(f"{source_label}: malformed metadata line '{line}'.")
        key, val = stripped.split(":", 1)
        k = key.strip()
        v = val.strip()
        if k == "tool_candidates":
            if not v:
                metadata_block[k] = []
                active_list_key = k
            else:
                metadata_block[k] = _parse_inline_list(v)
        else:
            metadata_block[k] = _strip_quotes(v)

    top_level["metadata"] = metadata_block
    body = "\n".join(lines[closing_idx + 1 :]).strip()
    return top_level, body


def load_skill_manifest(
    path: Path,
    *,
    skills_root: Path,
    known_tools: frozenset[str] = KNOWN_V2_TOOL_NAMES,
    max_skill_chars: int = DEFAULT_MAX_SKILL_CHARS,
) -> tuple[SkillManifest, str]:
    """Validate and parse one SKILL.md strictly inside skills_root, returning (manifest, body)."""
    resolved_root = skills_root.resolve()
    resolved_path = path.resolve()
    if not resolved_path.is_relative_to(resolved_root):
        raise SkillValidationError(
            f"Skill path '{path}' escapes trusted skills root '{resolved_root}'."
        )

    rel_path = resolved_path.relative_to(resolved_root).as_posix()
    raw_text = resolved_path.read_text(encoding="utf-8")
    normalized = raw_text.replace("\r\n", "\n")
    digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()

    parsed, body = parse_skill_frontmatter(normalized, source_label=rel_path)
    if not body:
        raise SkillValidationError(f"{rel_path}: SKILL.md body must not be empty.")
    if len(body) > max_skill_chars:
        raise SkillValidationError(
            f"{rel_path}: skill body exceeds budget ({len(body)} > {max_skill_chars} chars)."
        )

    name = str(parsed.get("name") or "").strip()
    description = str(parsed.get("description") or "").strip()
    meta = parsed.get("metadata")
    if not isinstance(meta, dict):
        raise SkillValidationError(f"{rel_path}: missing 'metadata' block.")

    version = str(meta.get("version") or "").strip()
    agent_raw = str(meta.get("agent") or "").strip()
    raw_tools = meta.get("tool_candidates", [])

    if not name or not _SLUG_RE.match(name):
        raise SkillValidationError(f"{rel_path}: invalid skill name '{name}'.")
    if not description:
        raise SkillValidationError(f"{rel_path}: missing skill description.")
    if not _SEMVER_RE.match(version):
        raise SkillValidationError(f"{rel_path}: version '{version}' must be semver (X.Y.Z).")
    if agent_raw not in VALID_SKILL_AGENT_SCOPES:
        raise SkillValidationError(f"{rel_path}: invalid metadata.agent '{agent_raw}'.")
    if not isinstance(raw_tools, list):
        raise SkillValidationError(f"{rel_path}: metadata.tool_candidates must be a list.")

    tool_candidates: list[str] = []
    for candidate in raw_tools:
        tool_name = str(candidate).strip()
        if not tool_name:
            continue
        if tool_name not in known_tools:
            raise SkillValidationError(
                f"{rel_path}: unknown tool candidate '{tool_name}' not in registered V2 tools."
            )
        if tool_name not in tool_candidates:
            tool_candidates.append(tool_name)

    manifest = SkillManifest(
        name=name,
        description=description,
        agent=cast(SkillAgentScope, agent_raw),
        version=version,
        tool_candidates=tuple(tool_candidates),
        relative_path=rel_path,
        char_count=len(body),
        sha256=digest,
    )
    return manifest, body
