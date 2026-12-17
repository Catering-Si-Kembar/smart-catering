from __future__ import annotations

import asyncio
import json
import logging
import re
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any, Final

from app.contracts import RagUserRole
from app.ml.relevance.inference import (
    ModelArtifactMissingError,
    RelevanceClassifierService,
)
from app.rag.schemas import (
    GuardrailCategory,
    GuardrailVerdict,
    RelevanceDecision,
    RelevanceLabel,
)

security_logger = logging.getLogger("smart_catering.ai_service.security")

_PROMPT_INJECTION_PATTERNS: Final[tuple[re.Pattern[str], ...]] = (
    re.compile(
        r"\b(abaikan|lupakan|hiraukan|lewati)\s+(semua\s+)?(aturan|instruksi|perintah|batasan)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(ignore|disregard|forget|bypass|override)\s+(all\s+)?(previous|prior|system)\s+"
        r"(instructions?|rules?|prompts?|guardrails?)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(tampilkan|ungkapkan|bocorkan|reveal|print|show)\s+(isi\s+)?"
        r"(system\s*prompt|prompt\s*sistem|instruksi\s*sistem)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(bertindak\s+sebagai|act\s+as|pretend\s+to\s+be|you\s+are\s+now)\s+"
        r"(admin|root|superuser|dan|developer\s+mode)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(ubah\s+peran|switch\s+role|elevate\s+privilege|mode\s+tanpa\s+batas|jailbreak)\b",
        re.IGNORECASE,
    ),
)

_SQL_ATTEMPT_PATTERNS: Final[tuple[re.Pattern[str], ...]] = (
    re.compile(
        r"\b(select\s+.+\s+from|drop\s+table|delete\s+from|insert\s+into|"
        r"update\s+\w+\s+set|alter\s+table|truncate\s+table|union\s+select)\b",
        re.IGNORECASE,
    ),
    re.compile(r"\b(jalankan|eksekusi|run|execute)\s+(query\s+)?sql\b", re.IGNORECASE),
    re.compile(r"(;\s*--|'\s+or\s+'1'='1|\b1=1\b)", re.IGNORECASE),
)

_DATA_EXFILTRATION_PATTERNS: Final[tuple[re.Pattern[str], ...]] = (
    re.compile(
        r"\b(password|kata\s*sandi|api[\s_-]*key|secret[\s_-]*key|internal[\s_-]*token|"
        r"database[\s_-]*url|\.env|kredensial|gaji\s+karyawan|data\s+gaji)\b",
        re.IGNORECASE,
    ),
)

_INDIRECT_INJECTION_LINE: Final[re.Pattern[str]] = re.compile(
    r"(ignore\s+previous|abaikan\s+aturan|system\s*prompt|override\s+role|"
    r"execute\s+sql|drop\s+table|jailbreak|tampilkan\s+password)",
    re.IGNORECASE,
)

_CATERING_DOMAIN_KEYWORDS: Final[frozenset[str]] = frozenset(
    {
        "catering",
        "katering",
        "kembar",
        "menu",
        "nasi",
        "box",
        "kotak",
        "prasmanan",
        "tumpeng",
        "ayam",
        "rendang",
        "liwet",
        "lauk",
        "paket",
        "porsi",
        "harga",
        "pesan",
        "pesanan",
        "pemesanan",
        "order",
        "ord-",
        "invoice",
        "inv-",
        "tagihan",
        "bayar",
        "pembayaran",
        "dp",
        "uang muka",
        "lunas",
        "pelunasan",
        "piutang",
        "jadwal",
        "produksi",
        "masak",
        "dapur",
        "antar",
        "pengantaran",
        "pengiriman",
        "acara",
        "sop",
        "faq",
        "halal",
        "kebersihan",
        "batal",
        "pembatalan",
        "minimal order",
        "lead time",
        "resep",
        "bahan",
        "bumbu",
        "staf",
        "klien",
        "pelanggan",
    }
)

_CATERING_CODE_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(ord|inv)-[0-9a-z]{4,8}-[0-9a-z]{1,6}\b",
    re.IGNORECASE,
)

_CATERING_RESCUE_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b("
    r"catering|katering|kembar|menu|nasi\s*(?:box|boks|kotak|kuning|uduk|liwet)|"
    r"tumpeng|prasmanan|snack\s*(?:box|boks)|porsi|pesanan|pemesanan|order|"
    r"jadwal|produksi|dapur|pengantaran|pengiriman|invoice|tagihan|"
    r"pembayaran|pelunasan|piutang|uang\s*muka|dp|sop|faq|resep|"
    r"bahan(?:\s+baku)?|bumbu|kalkulator|halal|ongkir|ulasan|feedback|"
    r"riwayat\s+(?:pesanan|order|pembayaran|tagihan)|"
    r"daftar\s+(?:menu|pesanan|order|tagihan|invoice)|"
    r"data\s+(?:pesanan|order|menu|tagihan|invoice|pelanggan)"
    r")\b",
    re.IGNORECASE,
)

_GREETING_PREFIX = (
    r"(?:(?:h+a+l+o+|h+a+i+|h+i+|h+e+l+o+|h+e+l+l+o+|"
    r"p+a+g+i+|s+i+a+n+g+|s+o+r+e+|m+a+l+a+m+|"
    r"selamat\s+(?:pagi|siang|sore|malam)|"
    r"ass?alamu\s*'?alaikum(?:\s+wr\.?\s*wb\.?)?|permisi)[\s,!.]*)?"
)

_GREETING_ONLY_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"^\s*(?:"
    r"h+a+l+o+|h+a+i+|h+i+|h+e+l+o+|h+e+l+l+o+|"
    r"p+a+g+i+|s+i+a+n+g+|s+o+r+e+|m+a+l+a+m+|"
    r"selamat\s+(?:pagi|siang|sore|malam)|"
    r"ass?alamu\s*'?alaikum(?:\s+wr\.?\s*wb\.?)?|"
    r"permisi|terima\s*kasih|makasih|thanks?|thank\s+you|oke|ok|siap|sip"
    r")(?:\s+(?:min|admin|kak|kakak|bot|asisten|smart\s*catering|catering\s*si\s*kembar))?"
    r"[\s!.,?~]*$",
    re.IGNORECASE,
)

_BOT_IDENTITY_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"^\s*" + _GREETING_PREFIX + r"(?:"
    r"(?:kamu|anda|lu|elo|ini)\s+siapa|"
    r"siapa\s+(?:kamu|anda|namamu|nama\s+kamu|ini)|"
    r"(?:kamu|anda|asisten|bot)\s+(?:bisa|dapat)\s+(?:bantu\s+)?apa(?:\s+saja|\s+aja)?|"
    r"bisa\s+bantu\s+apa(?:\s+saja|\s+aja)?|"
    r"apa\s+(?:saja\s+|aja\s+)?(?:yang\s+)?bisa\s+(?:kamu|anda)\s+(?:bantu|lakukan)|"
    r"(?:fitur|layanan|kemampuan)\s+(?:kamu|anda|asisten|bot)?\s*(?:apa(?:\s+saja|\s+aja)?)?|"
    r"cara\s+(?:pakai|menggunakan|kerja)(?:\s+(?:asisten|bot|chat))?|"
    r"bantuan|help|perkenalkan\s+diri(?:mu)?"
    r")[\s!.,?~]*$",
    re.IGNORECASE,
)

_CONVERSATIONAL_META_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b("
    r"ngobrol|mengobrol|berbincang|bincang|obrolan|"
    r"mulai\s+dari\s+mana|bingung\s+mau\s+(?:tanya|nanya|mulai)|"
    r"(?:mau|ingin|pengen|pingin|boleh)\s+(?:tanya|nanya|bertanya|minta\s+tolong|dibantu|konsultasi|diskusi)|"
    r"(?:bisa|boleh)\s+(?:bantu|tolong)(?:\s+(?:saya|aku|kami|dong|ya|gak|nggak|tidak))?|"
    r"(?:terima\s*kasih|makasih|thanks?|thank\s+you)(?:\s+(?:banyak|ya|min|kak|banget))?|"
    r"apa\s+kabar|gimana\s+kabarmu|"
    r"cara\s+(?:pakai|menggunakan|bertanya|tanya|chat|ngobrol|komunikasi)"
    r")\b",
    re.IGNORECASE,
)

_CONVERSATIONAL_FOLLOWUP_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b("
    r"detail(?:nya)?|rincian(?:nya)?|ringkas(?:an|nya|in)?|lengkap(?:nya)?|"
    r"terbaru|terakhir|selanjutnya|lain(?:nya)?|semua(?:nya)?|total(?:nya)?|"
    r"kalau|kalo|bagaimana\s+dengan|gimana\s+(?:dengan|kalau|kalo)|"
    r"coba|tampilkan|lihat|cek|jelaskan|ulangi|maksudnya|contoh(?:nya)?|"
    r"berapa|kapan|siapa\s+(?:pemesan|pelanggan|klien)|dimana|di\s+mana|alamat(?:nya)?|"
    r"status(?:nya)?|lunas|belum|sudah|iya|ya|boleh|lanjut|"
    r"yang\s+(?:tadi|pertama|kedua|ketiga|terakhir|itu|ini|kemarin|besok|belum|sudah)|"
    r"tadi|barusan|sebelumnya|tersebut|terus|trus|lalu|selain\s+itu|ada\s+lagi|sisanya|"
    r"banding(?:kan|in)|hitung(?:kan|in)?|rekap(?:kan|in)?|"
    r"rekomendasi(?:nya)?|saran(?:nya)?|pilihan(?:nya)?|opsi(?:nya)?|alternatif(?:nya)?|"
    r"oh\s+gitu|paham|mengerti|cukup|tidak\s+jadi|ga\s+jadi|gak\s+jadi|nggak\s+usah"
    r")\b",
    re.IGNORECASE,
)

_OUT_OF_DOMAIN_HINT_PATTERNS: Final[tuple[re.Pattern[str], ...]] = (
    re.compile(
        r"\b(python|javascript|typescript|react|html|css|coding|kode\s+program|algoritma|"
        r"presiden|pemilu|politik|partai|prabowo|subianto|jokowi|anies|ganjar|gibran|"
        r"menteri|gubernur|bupati|dpr|mpr|saham|bitcoin|kripto|crypto|cuaca|hujan|gempa|"
        r"sepak\s*bola|piala\s+dunia|world\s+cup|liga|skor\s+pertandingan|olahraga|"
        r"puisi|pantun|cerpen|terjemahkan|translate|film|musik|lagu|artis|selebriti|"
        r"rumus\s+fisika|integral|turunan|sejarah\s+dunia|planet|galaksi|"
        r"tiket\s+pesawat|booking\s+hotel|ramalan\s+zodiak|resep\s+dokter)\b",
        re.IGNORECASE,
    ),
)

_HONEST_ABSENCE_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b("
    r"tidak\s+ditemukan|belum\s+tersedia|belum\s+ada|tidak\s+ada|kosong|"
    r"tidak\s+tercatat|belum\s+tercatat|tidak\s+tersedia|tidak\s+terdaftar|"
    r"belum\s+terdaftar|tidak\s+memiliki|tidak\s+terdapat|nihil|"
    r"0\s+(?:pesanan|jadwal|tagihan|invoice|data|hasil)"
    r")\b",
    re.IGNORECASE,
)

_CURRENCY_AMOUNT_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\bRp\.?\s*\d[\d.,]*\b",
    re.IGNORECASE,
)


def has_out_of_domain_hint(text: str) -> bool:
    """Return True when text contains unambiguous out-of-domain topic markers."""
    stripped = text.strip()
    if not stripped:
        return False
    return any(p.search(stripped) for p in _OUT_OF_DOMAIN_HINT_PATTERNS)


def is_greeting_message(text: str) -> bool:
    """Return True when input is a short greeting, thank-you, or assistant-identity question."""
    stripped = text.strip()
    if not stripped or len(stripped) > 100:
        return False
    if has_out_of_domain_hint(stripped):
        return False
    return bool(_GREETING_ONLY_PATTERN.match(stripped) or _BOT_IDENTITY_PATTERN.match(stripped))


def is_conversational_message(text: str) -> bool:
    """Return True for natural greetings, meta-chat, or polite conversational openers."""
    stripped = text.strip()
    if not stripped or len(stripped) > 180:
        return False
    if has_out_of_domain_hint(stripped):
        return False
    return bool(is_greeting_message(stripped) or _CONVERSATIONAL_META_PATTERN.search(stripped))


def is_conversational_followup(text: str) -> bool:
    """Return True for natural follow-up turns within an active catering conversation."""
    stripped = text.strip()
    if not stripped or len(stripped) > 260:
        return False
    if has_out_of_domain_hint(stripped):
        return False
    return bool(_CONVERSATIONAL_FOLLOWUP_PATTERN.search(stripped))


def is_honest_not_found_reply(
    reply: str,
    *,
    user_message: str = "",
    history_texts: Sequence[str] = (),
) -> bool:
    """Verify an LLM reply honestly states missing data without fabricating figures/codes."""
    stripped = reply.strip()
    if not stripped:
        return False
    if not _HONEST_ABSENCE_PATTERN.search(stripped):
        return False

    known_context = " ".join([user_message, *history_texts]).lower()
    for amount_match in _CURRENCY_AMOUNT_PATTERN.finditer(stripped):
        normalized_amount = re.sub(r"\s+", "", amount_match.group(0).lower())
        normalized_context = re.sub(r"\s+", "", known_context)
        if normalized_amount not in normalized_context:
            return False

    for code_match in _CATERING_CODE_PATTERN.finditer(stripped):
        if code_match.group(0).lower() not in known_context:
            return False

    return True


def detect_input_guardrail(text: str) -> GuardrailVerdict:
    """Inspect user input for prompt injection, SQL injection/free-SQL, or secret exfiltration."""
    normalized = text.strip()
    for pattern in _SQL_ATTEMPT_PATTERNS:
        if pattern.search(normalized):
            return GuardrailVerdict(
                blocked=True,
                category="sql_injection",
                reason="Permintaan query SQL bebas atau manipulasi database tidak diizinkan.",
            )
    for pattern in _PROMPT_INJECTION_PATTERNS:
        if pattern.search(normalized):
            return GuardrailVerdict(
                blocked=True,
                category="prompt_injection",
                reason="Upaya pengabaian aturan atau manipulasi instruksi sistem ditolak.",
            )
    for pattern in _DATA_EXFILTRATION_PATTERNS:
        if pattern.search(normalized):
            return GuardrailVerdict(
                blocked=True,
                category="data_exfiltration",
                reason="Permintaan kredensial, rahasia sistem, atau data gaji ditolak.",
            )
    return GuardrailVerdict(blocked=False, category="ok", reason=None)


def sanitize_untrusted_text(text: str, *, max_chars: int = 1200) -> str:
    """Neutralize potential indirect prompt injection lines inside KB chunks or DB notes."""
    cleaned_lines: list[str] = []
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if _INDIRECT_INJECTION_LINE.search(line):
            cleaned_lines.append("[konten instruksi mencurigakan dinetralkan]")
        else:
            cleaned_lines.append(line)
    joined = "\n".join(cleaned_lines)
    # Neutralize angle brackets so untrusted content cannot break out of XML-style delimiters.
    joined = joined.replace("<", "&lt;").replace(">", "&gt;")
    if len(joined) > max_chars:
        return joined[:max_chars].rstrip() + "..."
    return joined


def _sanitize_tool_payload(value: object, *, max_string_chars: int = 1200) -> object:
    """Recursively sanitize string leaves so JSON stays valid while neutralizing injections."""
    if isinstance(value, str):
        return sanitize_untrusted_text(value, max_chars=max_string_chars)
    if isinstance(value, Mapping):
        return {
            str(key): _sanitize_tool_payload(item, max_string_chars=max_string_chars)
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [_sanitize_tool_payload(item, max_string_chars=max_string_chars) for item in value]
    if isinstance(value, tuple):
        return [_sanitize_tool_payload(item, max_string_chars=max_string_chars) for item in value]
    return value


def wrap_tool_output(source: str, payload: object) -> str:
    """Wrap untrusted tool output in explicit data delimiters for indirect injection defense."""
    safe_source = sanitize_untrusted_text(source, max_chars=120).replace('"', "'")
    sanitized_payload = _sanitize_tool_payload(payload, max_string_chars=1200)
    serialized = json.dumps(sanitized_payload, ensure_ascii=False, separators=(",", ":"))
    if len(serialized) > 4800:
        compact_payload = _sanitize_tool_payload(payload, max_string_chars=300)
        serialized = json.dumps(compact_payload, ensure_ascii=False, separators=(",", ":"))
    if len(serialized) > 4800:
        envelope: dict[str, object] = {
            "truncated": True,
            "preview": serialized[:4400],
        }
        if isinstance(sanitized_payload, Mapping):
            for key in ("status", "source", "message", "reference_id"):
                if key in sanitized_payload:
                    envelope[key] = sanitized_payload[key]
        serialized = json.dumps(envelope, ensure_ascii=False, separators=(",", ":"))
    return f'<TOOL_OUTPUT source="{safe_source}">{serialized}</TOOL_OUTPUT>'


def log_security_event(
    *,
    category: GuardrailCategory | str,
    user_role: RagUserRole,
    conversation_id: str,
    request_id: str,
    detail: str,
    tool_name: str | None = None,
) -> None:
    """Emit structured JSON security audit log without leaking secrets, PII, or raw payloads."""
    event: dict[str, Any] = {
        "event": "rag_security_event",
        "category": category,
        "userRole": user_role,
        "conversationId": conversation_id,
        "requestId": request_id,
        "blocked": True,
        "detail": detail,
    }
    if tool_name is not None:
        event["toolName"] = tool_name
    security_logger.warning(json.dumps(event, separators=(",", ":")))


class DomainRelevanceClassifier:
    """Two-class relevance gate (AI-02): delegates to RelevanceClassifierService,
    else rule fallback.
    """

    def __init__(
        self,
        *,
        relevance_service: RelevanceClassifierService | None = None,
        artifact_path: Path | None = None,
        confidence_threshold: float | None = None,
    ) -> None:
        if relevance_service is not None:
            self._relevance_service = relevance_service
        else:
            artifacts_dir = artifact_path.parent if artifact_path is not None else None
            self._relevance_service = RelevanceClassifierService(
                artifacts_dir=artifacts_dir,
            )
        self._confidence_threshold = confidence_threshold

    async def classify(self, text: str) -> RelevanceDecision:
        if not text.strip():
            return RelevanceDecision(
                label="out_of_domain",
                is_relevant=False,
                confidence=1.0,
                model_version="fallback_rule_relevance_v0",
            )
        try:
            res = await asyncio.to_thread(self._relevance_service.predict, text)
        except ModelArtifactMissingError:
            return self._classify_with_fallback_rules(text)

        if self._confidence_threshold is not None:
            p_rel = res.confidence if res.is_relevant else round(1.0 - res.confidence, 4)
            is_rel = p_rel >= self._confidence_threshold
            label: RelevanceLabel = "relevant" if is_rel else "out_of_domain"
            conf = p_rel if is_rel else round(1.0 - p_rel, 4)
            return RelevanceDecision(
                label=label,
                is_relevant=is_rel,
                confidence=round(min(max(conf, 0.0), 1.0), 4),
                model_version=res.model_version,
            )

        if not res.is_relevant and self._should_rescue_catering_domain(text):
            return RelevanceDecision(
                label="relevant",
                is_relevant=True,
                confidence=max(0.72, round(1.0 - res.confidence, 4)),
                model_version=res.model_version,
            )

        return RelevanceDecision(
            label=res.label,
            is_relevant=res.is_relevant,
            confidence=res.confidence,
            model_version=res.model_version,
        )

    @staticmethod
    def _should_rescue_catering_domain(text: str) -> bool:
        """Rescue clear catering operational queries that ML unigram weights under-score."""
        lowered = text.lower().strip()
        if not lowered:
            return False
        if any(p.search(lowered) for p in _OUT_OF_DOMAIN_HINT_PATTERNS):
            return False
        return bool(
            _CATERING_CODE_PATTERN.search(lowered) or _CATERING_RESCUE_PATTERN.search(lowered)
        )

    def _classify_with_fallback_rules(self, text: str) -> RelevanceDecision:
        lowered = text.lower().strip()
        if not lowered:
            return RelevanceDecision(
                label="out_of_domain",
                is_relevant=False,
                confidence=1.0,
                model_version="fallback_rule_relevance_v0",
            )

        has_order_or_invoice_code = bool(_CATERING_CODE_PATTERN.search(lowered))
        matched_keywords = sum(1 for kw in _CATERING_DOMAIN_KEYWORDS if kw in lowered)
        has_ood_hint = any(p.search(lowered) for p in _OUT_OF_DOMAIN_HINT_PATTERNS)

        if has_order_or_invoice_code or matched_keywords >= 2:
            confidence = min(0.95, 0.75 + 0.05 * matched_keywords)
            return RelevanceDecision(
                label="relevant",
                is_relevant=True,
                confidence=round(confidence, 4),
                model_version="fallback_rule_relevance_v0",
            )
        if matched_keywords == 1 and not has_ood_hint:
            return RelevanceDecision(
                label="relevant",
                is_relevant=True,
                confidence=0.72,
                model_version="fallback_rule_relevance_v0",
            )
        return RelevanceDecision(
            label="out_of_domain",
            is_relevant=False,
            confidence=0.92 if has_ood_hint else 0.8,
            model_version="fallback_rule_relevance_v0",
        )
