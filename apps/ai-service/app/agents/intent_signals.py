"""Narrow wording rules that correct known confusions of the intent classifier.

The rules follow the label boundaries in data/intent/annotation_guideline.md. Each one needs an
explicit wording, so an ordinary message keeps the classifier's decision. They only choose a
route; PolicyEngine still decides whether the caller may use it.
"""

from __future__ import annotations

import re
from typing import Final

from app.contracts import AgentRoute, AgentTrustedActor, IntentPredictData

_ARRIVE: Final[str] = r"(?:sampai|sampe|nyampe|datang|dateng|tiba)"

# Problems the customer says already happened. Questions about policy must not match.
_REPORTED_INCIDENT_PATTERN: Final[re.Pattern[str]] = re.compile(
    # Charged twice: passive verbs only, so "bisa bayar 2x?" stays a payment question.
    r"\b(?:ke|ter|di)(?:tarik|potong|debit|debet|tagih|charge)\b[\w\s,]{0,20}"
    r"\b(?:2\s*(?:x|kali)|dua\s+kali|dobel|double)\b|"
    # Late now: a schedule or "until now" together with "has not arrived".
    r"\b(?:harusnya|hrsnya|seharusnya|jadwalnya|janjinya|skrg|sekarang|dari\s+tadi|jam\s+segini)\b"
    rf"[^?]{{0,50}}\b(?:belum|blm|blom)\s+(?:juga\s+)?{_ARRIVE}(?:2|an)?\b|"
    # Paid, but the bill disagrees.
    r"\b(?:sudah|udah|udh|sdh)\s+(?:saya\s+|sy\s+|aku\s+)?"
    r"(?:melunasi|lunas(?:i)?|transfer|tf|bayar|dibayar)\b"
    r"[^?]{0,60}\b(?:tapi|tetapi|tp|namun|padahal|kok)\b[^?]{0,60}"
    r"\b(?:masih|belum|blm)\b|"
    # Ordered one thing, received another: a contrast word or another menu must follow, so
    # "pesan nasi box yang dikirim ke kantor" stays an order.
    r"\b(?:pesan|pesen|order)(?:nya|an(?:nya)?)?\b[^?]{1,50}"
    rf"\b(?:yang|yg)\s+(?:{_ARRIVE}|dikirim|diantar)\s+(?:kok\s+)?"
    r"(?:malah|justru|ternyata|salah|beda|cuma|cuman|cm|hanya|kurang|"
    r"(?:nasi|ayam|geprek|rendang|lele|ikan|daging|snack|tumpeng|prasmanan|liwet)\b)",
    re.IGNORECASE,
)

_PAYMENT_OR_CANCEL_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:dp|uang\s*muka(?:nya)?|refund|pelunasan|melunasi|invoice|tagihan(?:nya)?|rekening|"
    r"bukti\s+(?:transfer|tf|bayar|pembayaran)(?:nya)?|(?:di)?batal(?:kan|in)?|pembatalan)\b",
    re.IGNORECASE,
)
_ORDER_CODE_PATTERN: Final[re.Pattern[str]] = re.compile(r"\b(?:ORD|INV)-\w", re.IGNORECASE)

_PRODUCT_POLICY_PATTERN: Final[re.Pattern[str]] = re.compile(
    # Dietary and halal questions.
    r"\b(?:halal(?:nya)?|vegetarian|vegan|alergi|alergen|gluten)\b|"
    # Is a small quantity accepted (minimum order).
    r"\b(?:cuma|cuman|cm|cman|hanya)\s+"
    r"(?:(?:sekitar|buat|untuk|butuh|perlu|pesan|pesen|ada)\s+)?\d+\s*"
    r"(?:box|boks|kotak|porsi|pax|orang|org)\b(?!\s+(?:yang|yg)\b)[^?]{0,50}"
    r"\b(?:bisa|bs|boleh|blh|masih\s+bisa)\b|"
    r"\b(?:minimal|minimum|min)\s+(?:order|pesan(?:an)?|pemesanan|pesen)\b|"
    # How long before the event an order must be placed.
    r"\bh\s*-?\s*(?:berapa|brp|brapa)\b|"
    r"\bberapa\s+hari\s+sebelum(?:nya)?\b|"
    r"\b(?:paling|plg)\s+(?:mepet|lambat|telat)\s+(?:pesan|pesen|order)\b|"
    # Asking for a recommendation between menus.
    r"\b(?:enak(?:an|nya)|mending(?:an)?|bagus(?:an|nya)|cocok(?:an|nya))\b[^?]{0,40}"
    r"\b(?:apa|atau|mana)\b",
    re.IGNORECASE,
)

_BEST_SELLER_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:terlaris|best\s*seller|paling\s+(?:laris|laku|favorit|banyak\s+(?:dipesan|dipesen)))\b",
    re.IGNORECASE,
)

_BUSINESS_REPORT_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:kpi|insight|omzet|omset|laporan\s+penjualan|ringkasan\s+penjualan|"
    r"jadwal\s+(?:masak|produksi|dapur)|ada\s+(?:masakan|masak|produksi))\b",
    re.IGNORECASE,
)


# Short dietary questions that the classifier tends to read as complaints.
_DIETARY_QUESTION_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\bhalal(?:nya)?\s*(?:ga|gak|nggak|enggak|tidak|kan|ya|\?)|"
    r"\bada\s+(?:(?:menu|pilihan|opsi)\s+)?(?:(?:yang|yg|buat|untuk)\s+)?(?:vegan|vegetarian)\b",
    re.IGNORECASE,
)

# Placing an order that also mentions a diet or a small quantity is still an order.
_ORDER_STATEMENT_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:saya|sy|aku|mau|tolong)\s+(?:mau\s+)?(?:pesan|pesen|order)\b[^?]{0,20}\d",
    re.IGNORECASE,
)


def has_reported_incident(text: str) -> bool:
    """Return True when the text reports a delivery, order, or payment problem that happened."""
    return bool(_REPORTED_INCIDENT_PATTERN.search(text))


def route_from_signals(
    *, message: str, actor: AgentTrustedActor, prediction: IntentPredictData
) -> tuple[AgentRoute, str] | None:
    """Return (route, reason) when an explicit wording outweighs the classifier, else None."""
    intent, unsure = prediction.intent, prediction.needs_clarification
    if intent != "complaint" and (intent != "business_operations" or unsure):
        if has_reported_incident(message):
            return "complaint_agent", "signal:reported_incident"

    if (
        actor.audience == "internal"
        and (unsure or intent in {"transaction", "product_inquiry", "out_of_domain"})
        and _BUSINESS_REPORT_PATTERN.search(message)
        and not _ORDER_CODE_PATTERN.search(message)
    ):
        return "operations_agent", "signal:business_report"

    if (
        actor.audience == "external"
        and intent == "business_operations"
        and _BEST_SELLER_PATTERN.search(message)
        and not _BUSINESS_REPORT_PATTERN.search(message)
    ):
        return "knowledge_agent", "signal:best_seller"

    about_payment = bool(
        _PAYMENT_OR_CANCEL_PATTERN.search(message) or _ORDER_CODE_PATTERN.search(message)
    )
    if (
        (intent == "transaction" or (unsure and intent != "complaint"))
        and not about_payment
        and not _ORDER_STATEMENT_PATTERN.search(message)
        and _PRODUCT_POLICY_PATTERN.search(message)
    ):
        return "knowledge_agent", "signal:product_policy"

    if intent == "complaint" and _DIETARY_QUESTION_PATTERN.search(message):
        return "knowledge_agent", "signal:product_policy"

    if intent == "transaction" and unsure and about_payment:
        return "transaction_agent", "signal:payment_or_cancellation"
    return None
