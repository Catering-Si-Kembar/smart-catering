"""Indonesian text preprocessing utilities for customer feedback sentiment classification."""

from __future__ import annotations

import re

# Indonesian review slang and colloquial word normalization for catering domain
_ABBREVIATIONS: dict[str, str] = {
    "recommended": "rekomendasi",
    "rekomen": "rekomendasi",
    "banget": "sangat",
    "bgtu": "begitu",
    "bbrp": "beberapa",
    "mknan": "makanan",
    "nggak": "tidak",
    "mantul": "mantap",
    "mantap": "mantap",
    "bgt": "sangat",
    "gak": "tidak",
    "ngga": "tidak",
    "gk": "tidak",
    "ga": "tidak",
    "tp": "tetapi",
    "tapi": "tetapi",
    "dtg": "datang",
    "yg": "yang",
    "dgn": "dengan",
    "udh": "sudah",
    "udah": "sudah",
    "blm": "belum",
    "krn": "karena",
    "trs": "terus",
    "mkn": "makanan",
    "hrg": "harga",
    "sy": "saya",
}

_ABBREVIATION_PATTERN = re.compile(
    r"\b("
    + "|".join(re.escape(k) for k in sorted(_ABBREVIATIONS.keys(), key=len, reverse=True))
    + r")\b"
)
_HYPHEN_SLASH_PATTERN = re.compile(r"[-/]")
_PUNCTUATION_PATTERN = re.compile(r"[^0-9a-zA-Z\s]")
_WHITESPACE_PATTERN = re.compile(r"\s+")
_TOKEN_PATTERN = re.compile(r"(?u)\b\w+\b")


def _replace_abbreviation(match: re.Match[str]) -> str:
    return _ABBREVIATIONS.get(match.group(1), match.group(1))


def normalize_sentiment_text(text: str) -> str:
    """Normalize Indonesian customer feedback text for sentiment classification.

    Applies lowercase folding, converts hyphens and slashes to spaces, strips non-alphanumeric
    punctuation, normalizes Indonesian slang and review abbreviations, and collapses extra spaces.
    The transformation is deterministic and idempotent.
    """
    if not text:
        return ""

    lowered = text.lower()
    spaced = _HYPHEN_SLASH_PATTERN.sub(" ", lowered)
    stripped = _PUNCTUATION_PATTERN.sub(" ", spaced)
    expanded = _ABBREVIATION_PATTERN.sub(_replace_abbreviation, stripped)
    return _WHITESPACE_PATTERN.sub(" ", expanded).strip()


def tokenize_sentiment_text(text: str) -> list[str]:
    """Tokenize Indonesian customer feedback text into alphanumeric tokens."""
    normalized = normalize_sentiment_text(text)
    return _TOKEN_PATTERN.findall(normalized)


_NEGATION_SCOPE_TRIGGERS: frozenset[str] = frozenset(
    {"tidak", "tak", "belum", "tanpa", "bukan", "tiada"}
)
_NEGATION_FILLERS: frozenset[str] = frozenset(
    {
        "ada",
        "pernah",
        "terasa",
        "terlalu",
        "yang",
        "satu",
        "pun",
        "box",
        "dus",
        "sama",
        "sekali",
        "sedikit",
        "apa",
    }
)
_NEGATION_COORDINATORS: frozenset[str] = frozenset({"atau", "dan", "maupun"})
_NEGATION_STOP_WORDS: frozenset[str] = frozenset(
    {
        "tetapi",
        "namun",
        "cuma",
        "cuman",
        "sayang",
        "sayangnya",
        "padahal",
        "semua",
        "semuanya",
        "malah",
        "justru",
    }
)


_NEGATED_DEFECT_TERMS: frozenset[str] = frozenset(
    {
        "telat",
        "terlambat",
        "molor",
        "basi",
        "dingin",
        "lupa",
        "kurang",
        "penyok",
        "lecek",
        "bocor",
        "tumpah",
        "hambar",
        "keasinan",
        "asin",
        "gosong",
        "alot",
        "keras",
        "lembek",
        "berminyak",
        "amis",
        "mengecewakan",
        "kecewa",
        "ngecewain",
        "gagal",
        "zonk",
        "rugi",
        "keluhan",
        "komplain",
        "layu",
        "bau",
        "tertukar",
        "ketuker",
        "cacat",
        "berantakan",
    }
)
_NEGATED_QUALITY_TERMS: frozenset[str] = frozenset(
    {
        "segar",
        "sesuai",
        "sedap",
        "enak",
        "lezat",
        "ramah",
        "hangat",
        "matang",
        "profesional",
        "rapi",
        "bersih",
        "lengkap",
        "cukup",
        "pas",
        "cepat",
        "memuaskan",
        "puas",
        "tepat",
    }
)


def _polarity_neg_tag(target: str) -> str | None:
    if target in _NEGATED_DEFECT_TERMS:
        return "neg_defect_absent"
    if target in _NEGATED_QUALITY_TERMS:
        return "neg_quality_absent"
    return None


def _bind_negation_tokens(tokens: list[str]) -> list[str]:
    """Bind Indonesian negation scopes (e.g. 'tidak ada satu box pun yang penyok atau kurang').

    Distinguishes negated defects ('tidak terlambat' -> positive signal) from negated positive
    qualities ('tidak segar' -> negative signal) while binding coordinated predicates.
    """
    bound: list[str] = []
    idx = 0
    total = len(tokens)
    while idx < total:
        tok = tokens[idx]
        if tok in _NEGATION_SCOPE_TRIGGERS:
            lookahead = idx + 1
            while (
                lookahead < total
                and lookahead <= idx + 5
                and tokens[lookahead] in _NEGATION_FILLERS
            ):
                lookahead += 1
            if (
                lookahead < total
                and tokens[lookahead] not in _NEGATION_SCOPE_TRIGGERS
                and tokens[lookahead] not in _NEGATION_STOP_WORDS
            ):
                target = tokens[lookahead]
                bound.append(f"neg_{target}")
                tag = _polarity_neg_tag(target)
                if tag is not None:
                    bound.append(tag)
                cursor = lookahead + 1
                while cursor < total and tokens[cursor] in _NEGATION_FILLERS:
                    cursor += 1
                if (
                    cursor + 1 < total
                    and tokens[cursor] in _NEGATION_COORDINATORS
                    and tokens[cursor + 1] not in _NEGATION_STOP_WORDS
                ):
                    coord_target = cursor + 1
                    if (
                        coord_target + 1 < total
                        and tokens[coord_target] in _NEGATION_SCOPE_TRIGGERS
                    ):
                        coord_target += 1
                    c_word = tokens[coord_target]
                    bound.append(f"neg_{c_word}")
                    c_tag = _polarity_neg_tag(c_word)
                    if c_tag is not None:
                        bound.append(c_tag)
                    cursor = coord_target + 1
                idx = cursor
                continue
        bound.append(tok)
        idx += 1
    return bound


def sentiment_word_1_2(text: str) -> list[str]:
    """Extract negation-aware 1..2 word n-grams for portable sklearn TF-IDF."""
    tokens = _bind_negation_tokens(tokenize_sentiment_text(text))
    out = list(tokens)
    for idx in range(len(tokens) - 1):
        out.append(f"{tokens[idx]} {tokens[idx + 1]}")
    return out


def sentiment_char_wb_3_5(text: str) -> list[str]:
    """Extract negation-aware char_wb 3..5 n-grams matching sklearn TfidfVectorizer."""
    tokens = _bind_negation_tokens(tokenize_sentiment_text(text))
    out: list[str] = []
    for token in tokens:
        if token.startswith("neg_"):
            out.append(token)
            continue
        padded = f" {token} "
        length = len(padded)
        for n in (3, 4, 5):
            if length >= n:
                for start in range(length - n + 1):
                    out.append(padded[start : start + n])
    return out


SENTIMENT_ANALYZERS = {
    "sentiment_word_1_2": sentiment_word_1_2,
    "sentiment_char_wb_3_5": sentiment_char_wb_3_5,
}
