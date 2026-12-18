"""Text normalization and feature analyzers for the V2 intent classifier (AI-10).

The same analyzer functions are used by scikit-learn during training (as callable
``TfidfVectorizer`` analyzers) and by the pure-Python portable inference, so both artifacts
produce identical features. Negation words are never removed.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Final

# Informal WhatsApp spellings mapped to a canonical form. Negations collapse to one token per
# meaning so "gak pedas", "nggak pedas" and "tidak pedas" share the "tidak" feature.
_CANONICAL: Final[dict[str, str]] = {
    "gak": "tidak",
    "ga": "tidak",
    "gk": "tidak",
    "nggak": "tidak",
    "ngga": "tidak",
    "enggak": "tidak",
    "engga": "tidak",
    "tdk": "tidak",
    "kagak": "tidak",
    "blm": "belum",
    "bkn": "bukan",
    "jgn": "jangan",
    "yg": "yang",
    "brp": "berapa",
    "bbrp": "beberapa",
    "utk": "untuk",
    "dgn": "dengan",
    "tgl": "tanggal",
    "hrg": "harga",
    "sy": "saya",
    "aku": "saya",
    "blh": "boleh",
    "bs": "bisa",
    "bsa": "bisa",
    "jd": "jadi",
    "dlm": "dalam",
    "mhn": "mohon",
    "tlg": "tolong",
    "klo": "kalau",
    "kalo": "kalau",
    "klu": "kalau",
    "kl": "kalau",
    "udh": "sudah",
    "udah": "sudah",
    "sdh": "sudah",
    "dah": "sudah",
    "gimana": "bagaimana",
    "gmn": "bagaimana",
    "makasih": "terima kasih",
    "makasi": "terima kasih",
    "thx": "terima kasih",
    "tf": "transfer",
    "pesen": "pesan",
    "pesenan": "pesanan",
    "orderan": "pesanan",
    "dp": "dp",
    "komflain": "komplain",
    "komplen": "komplain",
    "komplein": "komplain",
    "kenapah": "kenapa",
    "knp": "kenapa",
    "knpa": "kenapa",
    "gabisa": "tidak bisa",
    "gbs": "tidak bisa",
    "boks": "box",
    "brapa": "berapa",
    "cekin": "cek",
    "cust": "customer",
    "pelangan": "pelanggan",
    "piutangnya": "piutang",
}

NEGATION_TOKENS: Final[frozenset[str]] = frozenset({"tidak", "belum", "bukan", "jangan", "tanpa"})

_NUMBER = re.compile(r"\d+(?:[.,]\d+)*")
_REPEATED_LETTER = re.compile(r"([a-z])\1{2,}")
_NON_WORD = re.compile(r"[^\w]+")
_WORD_NGRAM_RANGE: Final[tuple[int, int]] = (1, 2)
_CHAR_NGRAM_RANGE: Final[tuple[int, int]] = (3, 5)


def normalize_text(text: str) -> str:
    """NFKC + casefold, numbers -> ``num``, letter runs collapsed, WA spellings canonicalized."""
    folded = unicodedata.normalize("NFKC", text).casefold()
    folded = _NUMBER.sub(" num ", folded)
    folded = _REPEATED_LETTER.sub(r"\1", folded)
    tokens = _NON_WORD.sub(" ", folded).replace("_", " ").split()
    return " ".join(_CANONICAL.get(token, token) for token in tokens)


def tokenize(text: str) -> list[str]:
    return normalize_text(text).split()


def word_ngrams(text: str, ngram_range: tuple[int, int] = _WORD_NGRAM_RANGE) -> list[str]:
    """Word n-grams over normalized tokens (unigram + bigram by default)."""
    tokens = tokenize(text)
    low, high = ngram_range
    grams: list[str] = []
    for n in range(low, high + 1):
        grams.extend(" ".join(tokens[i : i + n]) for i in range(len(tokens) - n + 1))
    return grams


def char_ngrams(text: str, ngram_range: tuple[int, int] = _CHAR_NGRAM_RANGE) -> list[str]:
    """Character n-grams inside word boundaries (like sklearn ``char_wb``), robust to typos."""
    low, high = ngram_range
    grams: list[str] = []
    for token in tokenize(text):
        padded = f" {token} "
        for n in range(low, high + 1):
            if len(padded) < n:
                grams.append(padded)
                break
            grams.extend(padded[i : i + n] for i in range(len(padded) - n + 1))
    return grams


def word_analyzer(text: str) -> list[str]:
    """Picklable word analyzer used by the sklearn pipeline and the portable weights."""
    return word_ngrams(text)


def char_analyzer(text: str) -> list[str]:
    """Picklable char analyzer used by the sklearn pipeline and the portable weights."""
    return char_ngrams(text)


ANALYZERS: Final = {"word": word_analyzer, "char": char_analyzer}
