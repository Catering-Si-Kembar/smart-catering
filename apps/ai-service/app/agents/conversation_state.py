"""Bounded facts carried between turns, read from the user's own messages."""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Final

from app.contracts import RagChatHistoryItem

MAX_STATE_TURNS: Final[int] = 12
MAX_SUMMARY_TURNS: Final[int] = 6
MAX_SUMMARY_TURN_CHARS: Final[int] = 160

_NUMBER: Final[str] = r"(?<![\w.,-])(\d{1,3}(?:\.\d{3})+|\d{1,6})"
_PORTIONS_RE: Final[re.Pattern[str]] = re.compile(
    rf"{_NUMBER}\s*(?:porsi|prsi|box|boks|dus|kotak|pax|bungkus|bks|orang|org|tamu)\b",
    re.IGNORECASE,
)
# "yang tadi 150" or "kalau jadi 175": a bare number that clearly revises the earlier quantity.
_REVISED_PORTIONS_RE: Final[re.Pattern[str]] = re.compile(
    r"\b(?:(?:yang|yg)\s+(?:tadi|itu|barusan)|(?:kalau|kalo|klo)\s+(?:jadi|jd)|jadiin)"
    r"(?:\s+(?:jadi|jd|buat|untuk|utk|ambil))?\s+"
    r"(\d{1,3}(?:\.\d{3})+|\d{1,6})(?![\w%]|[.,:/-]\d|\s*(?:rb|ribu|jt|juta|%|persen|hari|jam|menit))",
    re.IGNORECASE,
)
_ORDER_CODE_RE: Final[re.Pattern[str]] = re.compile(r"\bORD-\d{6}-[0-9A-F]{4}\b", re.IGNORECASE)
_MONTHS: Final[dict[str, int]] = {
    name: number
    for number, names in enumerate(
        (
            ("januari", "jan"),
            ("februari", "feb"),
            ("maret", "mar"),
            ("april", "apr"),
            ("mei",),
            ("juni", "jun"),
            ("juli", "jul"),
            ("agustus", "agu", "ags"),
            ("september", "sep", "sept"),
            ("oktober", "okt"),
            ("november", "nov"),
            ("desember", "des"),
        ),
        start=1,
    )
    for name in names
}
_DATE_RE: Final[re.Pattern[str]] = re.compile(
    rf"\b(\d{{1,2}})\s+({'|'.join(sorted(_MONTHS, key=len, reverse=True))})\b(?:\s+(\d{{4}}))?",
    re.IGNORECASE,
)


@dataclass(frozen=True, slots=True)
class ConversationFacts:
    """Values the user stated. They help follow-ups and never prove ownership of an order."""

    portions: int | None = None
    event_date: str | None = None
    mentioned_order_number: str | None = None


def _portions(text: str) -> tuple[bool, int | None]:
    """Return (mentioned, value). Several different quantities in one message give no value."""
    matches = [*_PORTIONS_RE.finditer(text), *_REVISED_PORTIONS_RE.finditer(text)]
    values = {int(match.group(1).replace(".", "")) for match in matches}
    if not values:
        return False, None
    value = values.pop() if len(values) == 1 else None
    return True, value if value is not None and 1 <= value <= 100_000 else None


def _event_date(text: str, today: date) -> tuple[bool, str | None]:
    """Read an explicit day and month. Relative words are left to the model and today's date."""
    matches = list(_DATE_RE.finditer(text))
    if not matches:
        return False, None
    if len(matches) > 1:
        return True, None
    day, month, year = matches[0].groups()
    try:
        value = date(int(year) if year else today.year, _MONTHS[month.casefold()], int(day))
        if not year and value < today:
            value = value.replace(year=today.year + 1)
    except ValueError:
        return True, None
    return True, value.isoformat() if value >= today else None


def extract_conversation_facts(
    *, message: str, history: Sequence[RagChatHistoryItem], today: date
) -> ConversationFacts:
    """Take each fact from the newest user message that mentions it.

    Messages about an existing order are skipped for portions and dates: a requested change such
    as "ORD-... jadiin 100 porsi" must not look like the quantity of a new estimate.
    """
    user_turns = [turn.content for turn in history if turn.role == "user"][-MAX_STATE_TURNS:]
    portions: int | None = None
    event_date: str | None = None
    order_number: str | None = None
    portions_done = date_done = False
    for text in reversed([*user_turns, message]):
        codes = {code.upper() for code in _ORDER_CODE_RE.findall(text)}
        if codes:
            if order_number is None and len(codes) == 1:
                order_number = codes.pop()
            # Anything older belongs to the conversation before this order came up.
            break
        if not portions_done:
            portions_done, portions = _portions(text)
        if not date_done:
            date_done, event_date = _event_date(text, today)
    return ConversationFacts(portions, event_date, order_number)


def summarize_older_turns(history: Sequence[RagChatHistoryItem], *, recent_turns: int) -> str:
    """Clip the turns that no longer fit the history window. The result is still untrusted."""
    older = history[:-recent_turns] if recent_turns > 0 else history
    lines = []
    for turn in older[-MAX_SUMMARY_TURNS:]:
        text = " ".join(turn.content.split())
        if len(text) > MAX_SUMMARY_TURN_CHARS:
            text = text[:MAX_SUMMARY_TURN_CHARS].rstrip() + "..."
        lines.append(f"{turn.role}: {text}")
    return "\n".join(lines)
