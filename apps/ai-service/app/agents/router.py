from __future__ import annotations

import asyncio
import re
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime
from typing import Final, Literal

from app.agents.configs import AGENT_CONFIGS, INTENT_TO_ROUTE, SPECIALIZED_AGENT_ROUTES
from app.agents.intent_signals import (
    asks_about_packaging_strength,
    asks_menu_availability,
    has_catering_estimate_signal,
    has_reported_incident,
    is_internal_operational_query,
    reports_late_catering_delivery,
    route_from_signals,
)
from app.agents.policy import PolicyEngine
from app.agents.state import RouteDecision
from app.contracts import (
    ActiveWorkflowState,
    AgentRoute,
    AgentTrustedActor,
    IntentPredictData,
    RagChatHistoryItem,
    SpecializedAgentId,
)
from app.ml.intent.inference import IntentClassifierService
from app.rag.guardrails import is_conversational_followup, sanitize_untrusted_text

# Calibrated strictly on data/intent/validation.csv for intent_v2.1.0 (never tuned on challenge):
# - Worst in-domain false OOD prediction in validation.csv is 0.525 -> 0.62 keeps +0.095 safety
#   margin (0/303 in-domain false rejections) while improving OOD rejection from 54/86 to 71/86.
# - In-domain topic switches stabilize at 0.60 (222/303 correct vs 192/303 at 0.70, 2 wrong).
OOD_REJECTION_MIN_CONFIDENCE: Final[float] = 0.62
TOPIC_SWITCH_MIN_CONFIDENCE: Final[float] = 0.60

WorkflowReplyKind = Literal["confirm", "cancel", "unclear"]

# Entity flag carried inside pending_confirmation once the user has switched topic.
COMPLAINT_DRAFT_PAUSED_KEY: Final[str] = "confirmation_paused"

_OOD_HINT_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b("
    r"python|javascript|typescript|react|html|css|coding|kode\s+program|algoritma|"
    r"presiden|pemilu|politik|partai|prabowo|subianto|jokowi|anies|ganjar|gibran|"
    r"menteri|gubernur|bupati|wali\s*kota|pilkada|caleg|dpr|mpr|saham|bitcoin|kripto|crypto|cuaca|hujan|gempa|"
    r"sepak\s*bola|piala\s+dunia|world\s+cup|liga|skor\s+pertandingan|olahraga|"
    r"mie?\s+instan|indomie|puisi|pantun|cerpen|terjemahkan|translate|film|musik|lagu|artis|selebriti|"
    r"rumus\s+fisika|integral|turunan|sejarah\s+dunia|planet|galaksi|"
    r"tiket\s+(?:pesawat|konser|bioskop|kereta)|booking\s+hotel|ramalan\s+zodiak|"
    r"resep\s+dokter|(?:minum\s+)?obat\s+apa|apotek|"
    r"ojek\s+online|ojol|kulkas|mesin\s+cuci|tukang\s+servis|"
    r"servis(?:nya)?\s+(?:ke\s+mana|dimana|di\s+mana)|"
    r"servis\s+motor|bengkel\s+motor|motor\s+saya\s+terlambat\s+diservis"
    r")\b",
    re.IGNORECASE,
)

# Pure casual greetings/pings without an actual catering question or incident.
_PURE_GREETING_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"^(?:"
    r"(?:h+a+l+o+|h+a+i+|h+e+y+|h+e+i+|h+i+|p+|ping|tes+t?|permisi|"
    r"ass?alamu'?alaikum(?:\s+w(?:r\.?\s*w(?:b\.?)?|arahmatullahi(?:\s+wabarakatuh)?))?|"
    r"salam|selamat\s+(?:pagi|siang|sore|malam)|pagi|siang|sore|malam)"
    r"(?:[\s,!?.]+(?:kak|kakak|min|admin|mba|mbak|mas|pak|bu|bos|bro|sis|"
    r"catering|katering|si\s+kembar|semua|ya+))*"
    r")[\s,!?.]*$",
    re.IGNORECASE,
)

# Safety net addressing PR #125 challenge-set error analysis where natural complaints
# (food safety, wrong/missing items, rude courier, leaking packaging) were predicted OOD.
_NON_CATERING_COMPLAINT_EXCLUSION: Final[re.Pattern[str]] = re.compile(
    r"\b(servis\s+motor|bengkel\s+motor|motor\s+saya\s+terlambat\s+diservis|"
    r"laptop|smartphone|toko\s+(?:daring|online|sebelah)|marketplace)\b",
    re.IGNORECASE,
)

# Consumer appliance repair, outside-vendor medical advice, and ride-hailing issues are excluded
# from the catering complaint safety net unless the message explicitly references catering/orders.
_EXPLICIT_CATERING_CONTEXT_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:catering|katering|pesanan|pesenan|order(?:an)?|ORD-\w|"
    r"nasi\s*box|prasmanan|tumpeng|snack\s*box|si\s+kembar)\b",
    re.IGNORECASE,
)
_NON_CATERING_GENERAL_ISSUE_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:"
    r"kulkas|mesin\s+cuci|televisi|elektronik|tukang\s+servis|"
    r"servis(?:nya)?\s+(?:ke\s+mana|dimana|di\s+mana)|"
    r"(?:minum\s+)?obat\s+apa|resep\s+dokter|apotek|"
    r"jajan(?:an)?\s+(?:di\s+)?(?:pinggir\s+jalan|kaki\s+lima)|"
    r"pinggir\s+jalan|kaki\s+lima|ojek\s+online|ojol"
    r")\b",
    re.IGNORECASE,
)

# Only stock/quantity wording marks "mentah" as an inventory question. Food names alone must not:
# "ayam gorengnya masih mentah" is a food-safety complaint.
_RAW_INGREDIENT_INVENTORY_EXCLUSION: Final[re.Pattern[str]] = re.compile(
    r"(?:\b(?:stok|persediaan|bahan(?:nya)?|baku(?:nya)?)\b[\w\s]{0,28}\bmentah\b|"
    r"\bmentah\b[\w\s]{0,24}\b(?:stok|persediaan|tersedia|belanja|tinggal\s+berapa|"
    r"berapa\s+(?:kilo|kg|gram)|cukup(?=\s*(?:\?|$|untuk\b|buat\b)))(?!\w))",
    re.IGNORECASE,
)

_COMPLAINT_SAFETY_NON_RAW_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:basi|keracunan|sakit\s+perut|mual|muntah|diare|"
    r"berbau|bau\s+(?:aneh|busuk|asam|tidak\s+sedap|ga\s+enak|nggak\s+enak)|"
    r"keasinan|terlalu\s+asin|gosong|ada\s+(?:rambut|ulat|serangga|lalat)|"
    r"salah\s+kirim|kurang\s+(?:box|boks|kotak|porsi|nasi|lauk)|"
    r"(?:box|boks|kotak|porsi|pesanan)(?:nya)?\s+kurang|"
    r"kemasan(?:nya)?\s+(?:bocor|rusak|penyok|tumpah|berantakan)|"
    r"kuah(?:nya)?\s+(?:tumpah|bocor)|"
    r"kurir(?:nya)?\s+(?:kasar|tidak\s+sopan|marah|salah\s+alamat)|"
    r"komplain|keluhan|tagihan\s+ganda|double\s+charge|"
    r"(?:pesanan|makanan|catering|katering|nasi\s*box)(?:nya)?\s+"
    r"(?:belum\s+(?:sampai|datang|tiba)|terlambat|telat))\b",
    re.IGNORECASE,
)

_RAW_FOOD_COMPLAINT_PATTERN: Final[re.Pattern[str]] = re.compile(r"\bmentah\b", re.IGNORECASE)

_WORKFLOW_CONFIRM_LEADERS: Final[frozenset[str]] = frozenset(
    {
        "benar",
        "bener",
        "betul",
        "bikinin",
        "boleh",
        "buatin",
        "buatkan",
        "catat",
        "catatkan",
        "confirm",
        "dibuatin",
        "dibuatkan",
        "diproses",
        "gas",
        "iya",
        "iyaa",
        "jadi",
        "konfirm",
        "konfirmasi",
        "lanjut",
        "lanjutkan",
        "ok",
        "oke",
        "okey",
        "setuju",
        "siap",
        "sip",
        "y",
        "ya",
        "yes",
    }
)

_WORKFLOW_CANCEL_TOKENS: Final[frozenset[str]] = frozenset(
    {
        "batal",
        "batalin",
        "batalkan",
        "cancel",
        "dibatalkan",
        "gajadi",
        "gausah",
        "jangan",
        "tahan",
        "urung",
    }
)

_WORKFLOW_NEGATION_TOKENS: Final[frozenset[str]] = frozenset(
    {
        "enggak",
        "ga",
        "gak",
        "nggak",
        "tidak",
    }
)

_WORKFLOW_NEGATED_INTENT_TOKENS: Final[frozenset[str]] = frozenset(
    {"jadi", "usah", "perlu", "mau", "dulu"}
)

_WORKFLOW_CREATE_TOKENS: Final[frozenset[str]] = frozenset(
    {
        "bikin",
        "bikinin",
        "buat",
        "buatin",
        "buatkan",
        "catat",
        "catatkan",
        "dibuatin",
        "dibuatkan",
        "dicatat",
        "diproses",
        "kirim",
        "lanjut",
        "lanjutkan",
        "proses",
    }
)

_WORKFLOW_NO_PROBLEM_TOKENS: Final[frozenset[str]] = frozenset({"gpp", "gapapa", "papa"})

_WORKFLOW_POLITE_FILLERS: Final[frozenset[str]] = frozenset(
    {
        "admin",
        "aja",
        "aku",
        "bang",
        "banget",
        "bapak",
        "bro",
        "bu",
        "deh",
        "ditunggu",
        "dong",
        "dulu",
        "eskalasi",
        "gapapa",
        "gpp",
        "ibu",
        "kak",
        "kakak",
        "kasih",
        "keluhan",
        "keluhannya",
        "kok",
        "komplain",
        "komplainnya",
        "lah",
        "laporan",
        "laporannya",
        "maaf",
        "makasih",
        "mas",
        "mau",
        "mba",
        "mbak",
        "min",
        "mohon",
        "nanti",
        "nih",
        "pak",
        "papa",
        "perlu",
        "saja",
        "saya",
        "segera",
        "sekarang",
        "silahkan",
        "silakan",
        "sis",
        "sudah",
        "terima",
        "thanks",
        "tiket",
        "tiketnya",
        "tolong",
        "tq",
        "trims",
        "tunggu",
        "udah",
        "usah",
        "yaa",
    }
)

_WORKFLOW_REPLY_VOCABULARY: Final[frozenset[str]] = (
    _WORKFLOW_CONFIRM_LEADERS
    | _WORKFLOW_CANCEL_TOKENS
    | _WORKFLOW_NEGATION_TOKENS
    | _WORKFLOW_CREATE_TOKENS
    | _WORKFLOW_POLITE_FILLERS
)

# After a topic switch, only replies naming the ticket/complaint or the taught phrases
# ("Ya, konfirmasi" / "Batal") may act on the paused draft.
_WORKFLOW_EXPLICIT_TOKENS: Final[frozenset[str]] = frozenset(
    {
        "konfirmasi",
        "konfirm",
        "confirm",
        "tiket",
        "tiketnya",
        "keluhan",
        "keluhannya",
        "komplain",
        "komplainnya",
        "laporan",
        "laporannya",
        "batal",
        "batalkan",
        "batalin",
        "dibatalkan",
        "cancel",
    }
)

_WORKFLOW_PREFIX_IGNORE: Final[frozenset[str]] = frozenset(
    {"tolong", "silakan", "silahkan", "mohon", "udah", "sudah", "maaf"}
)

# "jangan batalkan" / "ga jadi batal" keep the draft; "jangan, batalkan saja" does not match.
_WORKFLOW_KEEP_DRAFT_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:jangan|(?:tidak|nggak|enggak|gak?)\s+jadi)\s+(?:di)?batal",
    re.IGNORECASE,
)

_AFFIRMATIVE_EMOJI_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"^(?:[\U0001F44D\U0001F44C\u2705][\U0001F3FB-\U0001F3FF\uFE0F]?\s*)+$"
)

_COMPLAINT_ORDER_REF_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\bORD-[0-9A-Za-z-]{4,32}\b",
    re.IGNORECASE,
)

_COMPLAINT_PHONE_DETAIL_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"(?:\b(?:no(?:mor)?\s*(?:hp|wa|whatsapp|telepon|telp)|hp\s+saya|wa\s+saya)\b|"
    r"(?:\+?62|0)8\d{7,12}\b)",
    re.IGNORECASE,
)

_COMPLAINT_DETAIL_SIGNAL_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(jam\s+\d|pukul\s+\d|kantor|alamat|lokasi|gedung|jalan|jl\.?|telat|terlambat|"
    r"kurir|hujan|macet|antar|pengiriman|porsi|box|boks|kotak|pesanan|lunas|transfer|"
    r"atas\s+nama|penerima|waktu\s+itu|tadi|kemarin|pagi|siang|sore|malam)\b",
    re.IGNORECASE,
)

_EXPLICIT_SEPARATE_TOPIC_QUESTION_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(daftar\s+menu|menu\s+apa|paket\s+apa|berapa\s+(?:harga|total|biaya|dp|omzet|pendapatan)|"
    r"estimasi|h?itung(?:kan|in)?|mau\s+pesan\s+baru|pesan\s+baru|aturan\s+dp|"
    r"minimal\s+order|jadwal\s+produksi|omzet|pendapatan|laporan\s+penjualan|"
    r"insight\s+bisnis|prediksi\s+permintaan|(?:mau|ingin|bisa)\s+(?:pesan|order)|invoice|"
    r"harga(?:nya)?|rekening|status\s+(?:pesanan|order)|"
    r"(?:wilayah|area|cakupan|jangkauan)\s+(?:antar|pengantaran|pengiriman|layanan)|"
    r"ongkir(?:nya)?|ongkos\s+kirim|biaya\s+(?:antar|kirim)|gratis\s+ongkir)\b",
    re.IGNORECASE,
)

_QUESTION_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\?|\b(?:apa|apakah|berapa|brp|bagaimana|gimana|kapan|siapa|mana|dimana)\b",
    re.IGNORECASE,
)

_ANAPHORIC_FOLLOWUP_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(yang\s+(?:tadi|itu|ini|pertama|kedua|terakhir)|"
    r"(?:yang|yg|versi|paket)\s+(?:rp\.?\s*)?\d+(?:[.,]\d+)?\s*(?:rb|ribu|k)?|"
    r"pembanding(?:nya)?|"
    r"tadi|barusan|sebelumnya|"
    r"kalau\s+\d+|kalo\s+\d+|detailnya|rinciannya|harganya|totalnya|tagihannya|statusnya)\b",
    re.IGNORECASE,
)

# Short conversational follow-ups ("loh kenapa gabisa", "kan saya adminnya", "maksudnya gimana")
# inherit prior user turn context instead of being misclassified in isolation as out_of_domain.
_CONVERSATIONAL_FOLLOWUP_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:(?:loh|lho|lah|kok)\s+)?(?:kenapa|knp|knpa|kenapah)\s+"
    r"(?:ga\s*bisa|gak\s*bisa|nggak\s*bisa|tidak\s*bisa|gabisa|gbs|begitu|gitu|sih|ya)\b|"
    r"\b(?:kan\s+(?:saya|aku|sy)\s+(?:admin(?:nya)?|staf|staff|owner|pemilik)|"
    r"maksudnya\s+(?:gimana|bagaimana)|terus\s+(?:gimana|bagaimana)|"
    r"coba\s+cek\s+lagi|ulang\s+dong)\b",
    re.IGNORECASE,
)

# A short comparison after a sales question ("dibanding okt naik ga", "kalau bulan lalu?") only
# has meaning together with that question.
_PERIOD_COMPARISON_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:(?:di)?banding(?:kan|in)?|naik|turun|(?:bulan|minggu|tahun)\s+(?:lalu|kemarin|"
    r"sebelumnya|ini)|jan(?:uari)?|feb(?:ruari)?|mar(?:et)?|apr(?:il)?|mei|juni?|juli?|"
    r"agu(?:stus)?|agt|sep(?:t|tember)?|okt(?:ober)?|nov(?:ember)?|des(?:ember)?)\b",
    re.IGNORECASE,
)

_BUSINESS_METRIC_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:omzet|omset|penjualan|pendapatan|revenue|kpi|piutang)(?:nya)?\b",
    re.IGNORECASE,
)


def _tokenize_short_reply(text: str) -> list[str]:
    cleaned = re.sub(r"[^0-9a-zA-Z\s]", " ", text.strip().lower())
    return [tok for tok in cleaned.split() if tok]


def classify_workflow_reply(text: str, *, paused: bool = False) -> WorkflowReplyKind | None:
    """Classify a short reply to a pending confirmation, or None when it is something else.

    "unclear" means the reply only holds confirmation vocabulary but no safe decision, so the
    caller must ask again instead of writing or discarding the draft. With ``paused=True`` (the
    conversation moved to another topic) the reply must name the ticket or use the taught phrase.
    """
    stripped = text.strip()
    if _AFFIRMATIVE_EMOJI_PATTERN.match(stripped):
        return None if paused else "confirm"

    tokens = _tokenize_short_reply(stripped)
    if not tokens or len(tokens) > 12:
        return None
    if any(tok not in _WORKFLOW_REPLY_VOCABULARY for tok in tokens):
        return None
    if paused and not any(tok in _WORKFLOW_EXPLICIT_TOKENS for tok in tokens):
        return None
    if "?" in stripped or _WORKFLOW_KEEP_DRAFT_PATTERN.search(stripped):
        return "unclear"

    negated_intent = any(
        first in _WORKFLOW_NEGATION_TOKENS and second in _WORKFLOW_NEGATED_INTENT_TOKENS
        for first, second in zip(tokens, tokens[1:], strict=False)
    )
    if negated_intent or any(tok in _WORKFLOW_CANCEL_TOKENS for tok in tokens):
        return "cancel"
    if tokens[0] == "nanti":
        return "cancel"

    says_no_problem = any(tok in _WORKFLOW_NO_PROBLEM_TOKENS for tok in tokens)
    if any(tok in _WORKFLOW_NEGATION_TOKENS for tok in tokens):
        wants_ticket = any(tok in _WORKFLOW_CREATE_TOKENS for tok in tokens)
        return "unclear" if wants_ticket or says_no_problem else "cancel"

    first_meaningful = next((tok for tok in tokens if tok not in _WORKFLOW_PREFIX_IGNORE), None)
    if first_meaningful in _WORKFLOW_CONFIRM_LEADERS and not says_no_problem:
        return "confirm"
    return "unclear"


def is_workflow_confirm_message(text: str) -> bool:
    """Return True for explicit confirmation replies (including polite Indonesian fillers)."""
    return classify_workflow_reply(text) == "confirm"


def is_workflow_cancel_message(text: str) -> bool:
    """Return True for explicit cancellation replies (including polite Indonesian fillers)."""
    return classify_workflow_reply(text) == "cancel"


def is_complaint_draft_paused(active_workflow: ActiveWorkflowState | None) -> bool:
    """Return True when the conversation moved on while a complaint draft awaits confirmation."""
    return active_workflow is not None and bool(
        active_workflow.verified_entities.get(COMPLAINT_DRAFT_PAUSED_KEY, False)
    )


def _is_complaint_detail_message(text: str) -> bool:
    """Return True when text provides additional context for a pending complaint draft."""
    stripped = text.strip()
    if not stripped or len(stripped) > 300:
        return False
    if _EXPLICIT_SEPARATE_TOPIC_QUESTION_PATTERN.search(stripped):
        return False
    return bool(
        _COMPLAINT_ORDER_REF_PATTERN.search(stripped)
        or _COMPLAINT_PHONE_DETAIL_PATTERN.search(stripped)
        or _COMPLAINT_DETAIL_SIGNAL_PATTERN.search(stripped)
    )


def is_workflow_expired(
    active_workflow: ActiveWorkflowState | None,
    *,
    now: datetime | None = None,
) -> bool:
    """Return True when a pending complaint workflow has missing/malformed or past expires_at."""
    if (
        active_workflow is None
        or active_workflow.workflow_type != "complaint_escalation"
        or not active_workflow.pending_confirmation
    ):
        return False
    raw_expires = active_workflow.verified_entities.get("expires_at")
    if not isinstance(raw_expires, str) or not raw_expires.strip():
        return True
    try:
        parsed = datetime.fromisoformat(raw_expires.replace("Z", "+00:00"))
    except ValueError:
        return True
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    current = now if now is not None else datetime.now(UTC)
    return current >= parsed


def has_out_of_domain_hint(text: str) -> bool:
    """Return True when text contains unambiguous non-catering out-of-domain markers."""
    stripped = text.strip()
    if not stripped:
        return False
    return bool(_OOD_HINT_PATTERN.search(stripped))


def is_pure_greeting(text: str) -> bool:
    """Return True for short standalone greetings/pings (e.g. 'halloo', 'permisi kak')."""
    stripped = text.strip()
    if not stripped or len(stripped) > 64:
        return False
    return bool(_PURE_GREETING_PATTERN.match(stripped))


def _is_non_catering_complaint_context(text: str) -> bool:
    if _NON_CATERING_COMPLAINT_EXCLUSION.search(text):
        return True
    return bool(
        _NON_CATERING_GENERAL_ISSUE_PATTERN.search(text)
        and not _EXPLICIT_CATERING_CONTEXT_PATTERN.search(text)
    )


def has_complaint_safety_signal(text: str) -> bool:
    """Return True when text signals a real catering incident that must never be dropped as OOD."""
    stripped = text.strip()
    if not stripped or _is_non_catering_complaint_context(stripped):
        return False
    if _COMPLAINT_SAFETY_NON_RAW_PATTERN.search(stripped) or has_reported_incident(stripped):
        return True
    if _RAW_FOOD_COMPLAINT_PATTERN.search(stripped):
        return not bool(_RAW_INGREDIENT_INVENTORY_EXCLUSION.search(stripped))
    return False


def is_workflow_followup_message(text: str) -> bool:
    """Return True for bounded follow-up or confirmation turns inside an active workflow."""
    stripped = text.strip()
    if not stripped or len(stripped) > 160 or has_out_of_domain_hint(stripped):
        return False
    return bool(
        is_workflow_confirm_message(stripped)
        or is_workflow_cancel_message(stripped)
        or _ANAPHORIC_FOLLOWUP_PATTERN.search(stripped)
        or is_conversational_followup(stripped)
    )


def _find_compared_metric_turn(message: str, user_turns: Sequence[str]) -> str | None:
    """Return the business-metric question that a period comparison ("dibanding okt") refers to."""
    if not _PERIOD_COMPARISON_PATTERN.search(message):
        return None
    for turn in reversed(user_turns):
        if _BUSINESS_METRIC_PATTERN.search(turn):
            return turn
        if not _PERIOD_COMPARISON_PATTERN.search(turn):
            return None
    return None


def resolve_context(
    *,
    message: str,
    history: Sequence[RagChatHistoryItem],
    active_workflow: ActiveWorkflowState | None,
    max_history_turns: int = 4,
) -> tuple[str, str]:
    """Build (resolved_text_for_classifier, context_summary_as_data) without elevating trust."""
    summary_lines: list[str] = []
    if active_workflow is not None:
        _hidden_entity_keys = {"idempotency_key", "principal_id", "session_id", "verified_phone"}
        entities_repr = ", ".join(
            f"{key}={sanitize_untrusted_text(str(val), max_chars=220)}"
            for key, val in sorted(active_workflow.verified_entities.items())
            if key not in _hidden_entity_keys
        )
        summary_lines.append(
            f"active_workflow={active_workflow.workflow_type} "
            f"(agent={active_workflow.agent_id}, step={active_workflow.step}, "
            f"pending_confirmation={active_workflow.pending_confirmation})"
        )
        if entities_repr:
            summary_lines.append(f"verified_entities: {entities_repr}")

    recent = list(history[-max_history_turns:]) if max_history_turns > 0 else []
    for turn in recent:
        safe_content = sanitize_untrusted_text(turn.content, max_chars=220)
        summary_lines.append(f"{turn.role}: {safe_content}")

    context_summary = "\n".join(summary_lines)

    stripped = message.strip()
    if (
        len(stripped) <= 80
        and not has_out_of_domain_hint(stripped)
        and not has_complaint_safety_signal(stripped)
    ):
        user_turns = [turn.content for turn in recent if turn.role == "user"]
        referenced = _find_compared_metric_turn(stripped, user_turns)
        if (
            referenced is None
            and user_turns
            and (
                _ANAPHORIC_FOLLOWUP_PATTERN.search(stripped)
                or _CONVERSATIONAL_FOLLOWUP_PATTERN.search(stripped)
            )
        ):
            referenced = user_turns[-1]
        if referenced is not None:
            prior = sanitize_untrusted_text(referenced, max_chars=120)
            return f"{prior} | {stripped}", context_summary

    return stripped, context_summary


class IntentClassifierAdapter:
    """Async adapter wrapping the singleton synchronous M2 IntentClassifierService."""

    def __init__(self, service: IntentClassifierService) -> None:
        self._service = service

    async def predict(self, text: str) -> IntentPredictData:
        return await asyncio.to_thread(self._service.predict, text)


class DeterministicRoleAwareRouter:
    """Deterministic ML-driven router enforcing workflow continuity, safety nets, and RBAC."""

    def __init__(
        self,
        *,
        policy_engine: PolicyEngine | None = None,
        ood_rejection_min_confidence: float = OOD_REJECTION_MIN_CONFIDENCE,
        topic_switch_min_confidence: float = TOPIC_SWITCH_MIN_CONFIDENCE,
    ) -> None:
        self._policy = policy_engine or PolicyEngine()
        self._ood_rejection_min_confidence = ood_rejection_min_confidence
        self._topic_switch_min_confidence = topic_switch_min_confidence

    def decide(
        self,
        *,
        message: str,
        actor: AgentTrustedActor,
        prediction: IntentPredictData,
        active_workflow: ActiveWorkflowState | None,
        available_tools: Iterable[str],
        now: datetime | None = None,
    ) -> RouteDecision:
        """Compute deterministic final route, override audit reason, and authorized tools."""
        override_reason: str | None = None
        reason = f"intent:{prediction.intent}"

        signal = self._signal_route(message=message, actor=actor, prediction=prediction)
        candidate_route: AgentRoute = signal[0] if signal else INTENT_TO_ROUTE[prediction.intent]

        if active_workflow is not None:
            is_pending_complaint = (
                active_workflow.workflow_type == "complaint_escalation"
                and active_workflow.pending_confirmation
            )
            expired_pending_complaint = is_pending_complaint and is_workflow_expired(
                active_workflow, now=now
            )
            paused = is_pending_complaint and is_complaint_draft_paused(active_workflow)
            reply_kind = classify_workflow_reply(message, paused=paused)
            is_confirm_or_cancel = reply_kind in {"confirm", "cancel"}

            # An expired pending complaint must NOT hijack unrelated fresh messages like "halo"
            # or "terima kasih"; only explicit confirm/cancel reaches complaint_agent to report
            # expiry or confirm cancellation.
            if expired_pending_complaint and not is_confirm_or_cancel:
                candidate_route, reason, override_reason = self._apply_prediction_gates(
                    message=message,
                    actor=actor,
                    prediction=prediction,
                )
            elif active_workflow.pending_confirmation and is_confirm_or_cancel:
                # The persisted agent_id can be the agent of the last topic, so a complaint
                # draft always returns to complaint_agent.
                candidate_route = (
                    "complaint_agent" if is_pending_complaint else active_workflow.agent_id
                )
                override_reason = "active_workflow_followup"
                reason = f"workflow_confirmation:{active_workflow.workflow_type}"
            elif is_pending_complaint:
                candidate_route, reason, override_reason = self._route_pending_complaint(
                    message=message,
                    actor=actor,
                    prediction=prediction,
                    reply_kind=reply_kind,
                    paused=paused,
                )
            elif (
                has_complaint_safety_signal(message)
                and active_workflow.agent_id != "complaint_agent"
            ):
                candidate_route = "complaint_agent"
                override_reason = "explicit_topic_switch"
                reason = "complaint_safety_net_during_workflow"
            elif (
                prediction.intent == "out_of_domain" or prediction.needs_clarification
            ) and has_out_of_domain_hint(message):
                candidate_route = "rejection_handler"
                override_reason = "explicit_topic_switch"
                reason = "ood_hint_during_workflow"
            elif (
                not prediction.needs_clarification
                and prediction.confidence >= self._topic_switch_min_confidence
                and candidate_route != active_workflow.agent_id
                and candidate_route != "general_handler"
            ):
                override_reason = "explicit_topic_switch"
                reason = f"topic_switch_to:{prediction.intent}"
            elif is_workflow_followup_message(message):
                candidate_route = active_workflow.agent_id
                override_reason = "active_workflow_followup"
                reason = f"workflow_followup:{active_workflow.workflow_type}"
            else:
                candidate_route, reason, override_reason = self._apply_prediction_gates(
                    message=message,
                    actor=actor,
                    prediction=prediction,
                )
        else:
            candidate_route, reason, override_reason = self._apply_prediction_gates(
                message=message,
                actor=actor,
                prediction=prediction,
            )

        # Authorization is ALWAYS enforced last (even for pending workflow follow-ups).
        allowed, denial_reason = self._policy.allows_route(actor, candidate_route)
        if not allowed:
            return RouteDecision(
                route="access_denied",
                agent_id=None,
                reason=denial_reason or "policy_denied",
                override_reason=override_reason,
                selected_skills=[],
                allowed_tools=[],
                status="access_denied",
            )

        if candidate_route in SPECIALIZED_AGENT_ROUTES:
            agent_id: SpecializedAgentId = candidate_route  # type: ignore[assignment]
            config = AGENT_CONFIGS[agent_id]
            allowed_tools = self._policy.resolve_allowed_tools(
                actor=actor,
                config=config,
                available_tools=available_tools,
            )
            return RouteDecision(
                route=candidate_route,
                agent_id=agent_id,
                reason=reason,
                override_reason=override_reason,
                selected_skills=[],
                allowed_tools=allowed_tools,
                status="completed",
            )

        status_map = {
            "general_handler": "completed",
            "rejection_handler": "rejected",
            "clarification": "clarification",
            "access_denied": "access_denied",
        }
        return RouteDecision(
            route=candidate_route,
            agent_id=None,
            reason=reason,
            override_reason=override_reason,
            selected_skills=[],
            allowed_tools=[],
            status=status_map[candidate_route],  # type: ignore[arg-type]
        )

    @staticmethod
    def _signal_route(
        *, message: str, actor: AgentTrustedActor, prediction: IntentPredictData
    ) -> tuple[AgentRoute, str] | None:
        """Apply wording rules, except for messages clearly about something else."""
        if _is_non_catering_complaint_context(message):
            return None
        # Rain, traffic, or event themes (e.g. music/film) can appear in genuine catering messages.
        if (
            has_out_of_domain_hint(message)
            and not reports_late_catering_delivery(message)
            and not has_catering_estimate_signal(message)
            and not asks_about_packaging_strength(message)
            and not asks_menu_availability(message)
        ):
            return None
        return route_from_signals(message=message, actor=actor, prediction=prediction)

    def _route_pending_complaint(
        self,
        *,
        message: str,
        actor: AgentTrustedActor,
        prediction: IntentPredictData,
        reply_kind: WorkflowReplyKind | None,
        paused: bool,
    ) -> tuple[AgentRoute, str, str | None]:
        """Route a non-decision message while a complaint draft awaits confirmation.

        The harness keeps the draft on a topic switch, so answering a new question is safe.
        Statements stay with the complaint because they usually add details to it.
        """
        if reply_kind == "unclear":
            return "complaint_agent", "complaint_confirmation_unclear", "active_workflow_followup"

        separate_topic = bool(_EXPLICIT_SEPARATE_TOPIC_QUESTION_PATTERN.search(message))
        tentative_complaint = prediction.needs_clarification and (paused or separate_topic)
        if has_complaint_safety_signal(message) or (
            prediction.intent == "complaint" and not tentative_complaint
        ):
            return "complaint_agent", "complaint_pending_detail", "active_workflow_followup"

        route, reason, override_reason = self._apply_prediction_gates(
            message=message,
            actor=actor,
            prediction=prediction,
        )
        if paused:
            return route, reason, override_reason

        confident = (
            not prediction.needs_clarification
            and prediction.confidence >= self._topic_switch_min_confidence
        )
        switch = (route, f"topic_switch_to:{prediction.intent}", "explicit_topic_switch")
        if separate_topic or (override_reason == "intent_signal" and route != "complaint_agent"):
            return switch
        if confident and route != "general_handler":
            if _QUESTION_PATTERN.search(message):
                return switch
            if route != "rejection_handler" and not _is_complaint_detail_message(message):
                return switch
        return "complaint_agent", "complaint_pending_detail", "active_workflow_followup"

    def _apply_prediction_gates(
        self,
        *,
        message: str,
        actor: AgentTrustedActor,
        prediction: IntentPredictData,
    ) -> tuple[AgentRoute, str, str | None]:
        """Apply complaint safety net, OOD confidence gating, and clarification threshold.

        Order:
        0. Explicit wording rules (`intent_signals`) correct known classifier confusions.
        1. Real catering complaints are rescued first (never overruled by OOD hint words like
           'hujan').
        2. OOD hints only apply when the classifier predicts `out_of_domain` or is uncertain
           (`needs_clarification`), so confident in-domain predictions (e.g. 'partai besar',
           'kantor gubernur', 'nonton film', 'lomba olahraga') are never falsely rejected.
        """
        signal = self._signal_route(message=message, actor=actor, prediction=prediction)
        if signal is not None:
            route, reason = signal
            return route, reason, "intent_signal"

        if is_pure_greeting(message):
            return "general_handler", "greeting_detected", "greeting_rescue"

        internal_ops_query = actor.audience == "internal" and is_internal_operational_query(message)
        if (
            not internal_ops_query
            and prediction.intent != "complaint"
            and (
                prediction.intent != "business_operations"
                or actor.audience != "internal"
                or prediction.needs_clarification
            )
            and has_complaint_safety_signal(message)
        ):
            return "complaint_agent", "complaint_safety_net", "complaint_safety_net"

        if prediction.intent == "out_of_domain":
            if not internal_ops_query and has_complaint_safety_signal(message):
                return "complaint_agent", "complaint_safety_net", "complaint_safety_net"
            if has_out_of_domain_hint(message):
                return "rejection_handler", "ood_hint_detected", None
            if prediction.confidence < self._ood_rejection_min_confidence:
                return (
                    "clarification",
                    "low_confidence_ood",
                    "low_confidence_ood_clarification",
                )
            return "rejection_handler", "intent:out_of_domain", None

        if prediction.needs_clarification:
            if not internal_ops_query and has_complaint_safety_signal(message):
                return "complaint_agent", "complaint_safety_net", "complaint_safety_net"
            return "clarification", "low_confidence_or_margin", None

        return INTENT_TO_ROUTE[prediction.intent], f"intent:{prediction.intent}", None
