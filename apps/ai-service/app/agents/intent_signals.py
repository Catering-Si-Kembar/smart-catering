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

# A catering delivery that was late by a stated time.
_LATE: Final[str] = r"(?:telat|terlambat|ngaret|molor)"
_LATE_DELIVERY_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:ORD-\w|(?:pesanan|pesenan|order(?:an)?|makanan|catering|katering|kurir|kiriman|"
    r"pengiriman|nasi|box|boks)(?:nya|ku)?\b)"
    rf"[^?]{{0,40}}\b{_LATE}\s+(?:(?:hampir|sekitar|lebih\s+dari|sampai)\s+)?"
    r"(?:sejam|sehari|(?:\d+(?:[.,]\d+)?|setengah|satu|dua|tiga|empat|lima)\s*(?:jam|menit|hari))\b",
    re.IGNORECASE,
)
# Past its schedule and still not here.
_OVERDUE_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:sudah|udah|udh|sdh)\s+(?:lewat|lebih)\b"
    rf"[^?]{{0,50}}\b(?:belum|blm|blom)\s+(?:juga\s+)?{_ARRIVE}\b",
    re.IGNORECASE,
)
# Not reports: hypothetical lateness, a request to deliver later, the customer's own late payment,
# and lists for staff.
_NOT_A_LATE_REPORT_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:kalau|kalo|klo|jika|bila|apabila|misal(?:nya|kan)?|seandainya|semisal|jangan\s+sampai|"
    r"bayar|pembayaran(?:nya)?|transfer|tf|dp|pelunasan(?:nya)?|tagihan(?:nya)?|"
    r"mana\s+(?:saja|aja|yang|yg)|siapa|mundur|diundur|digeser|telat\s+\S+\s+\S+\s+(?:aja|saja))\b",
    re.IGNORECASE,
)

# The total for a stated quantity needs the price calculator of the transaction agent.
_QUANTITY: Final[str] = (
    r"(?:\d+|dua|tiga|empat|lima)\s*(?:box|boks|kotak|porsi|pax|orang|org|paket|tumpeng)"
)
_HOW_MUCH: Final[str] = r"(?:berapa|brapa|brp)"
_QUANTITY_TOTAL_PATTERN: Final[re.Pattern[str]] = re.compile(
    rf"\b{_QUANTITY}\b[^?]{{0,45}}\b(?:(?:jadi|total|semua|habis|jatuh|estimasi)(?:nya)?|kena)\s+"
    rf"{_HOW_MUCH}\b|"
    rf"\b{_QUANTITY}\b[^?]{{0,45}}\b{_HOW_MUCH}\s+(?:total|semua|estimasi)(?:nya)?\b|"
    # The unit may be missing when the question is clearly about a total.
    rf"\b(?:pesan|pesen|order|ambil)\s+\d+\b[^?]{{0,20}}\b(?:total|estimasi)(?:nya)?\s+{_HOW_MUCH}\b|"
    # A bare "kalau 150 box?" continues a price question.
    rf"^\W*(?:(?:oke|ok|terus|trus|lalu)\W+)?(?:kalau|kalo|klo)\s+(?:yang\s+tadi\s+)?(?:{_QUANTITY}|\d{{2,}})\W*$",
    re.IGNORECASE,
)

_CATERING_CONSUMPTION_TERM_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:konsumsi|catering|katering|nasi\s*box|prasmanan|tumpeng|"
    r"snack\s*box|kotak\s+makan|kali\s+makan|paket\s+makan)\b",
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

# Catering-specific delivery coverage, shipping fee, & minimum-order policy questions (FAQ).
_DELIVERY_POLICY_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:ongkir(?:nya)?|ongkos\s+kirim|gratis\s+ongkir|free\s+ongkir|biaya\s+(?:antar|kirim)|"
    r"(?:bisa|bs|melayani)\s+(?:di)?antar(?:kan)?\s+(?:ke|sampai|area|wilayah)?|"
    r"(?:wilayah|area|cakupan|jangkauan)\s+(?:antar|pengantaran|pengiriman|layanan)|"
    r"(?:minimal|minimum|min)\s+(?:order|pesan(?:an)?|pemesanan|pesen))\b",
    re.IGNORECASE,
)

_BEST_SELLER_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:terlaris|best\s*seller|paling\s+(?:laris|laku|favorit|banyak\s+(?:dipesan|dipesen)))\b",
    re.IGNORECASE,
)

_MENU_CONTENTS_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:isi(?:nya)?\s+(?:apa|dapat|dapet)|(?:dapat|dapet)\s+apa\s+(?:saja|aja)|"
    r"lauk(?:nya)?\s+apa\s+(?:saja|aja))\b",
    re.IGNORECASE,
)

_EXTERNAL_ESTIMATE_PATTERN: Final[re.Pattern[str]] = re.compile(
    rf"\b(?:h?itung(?:kan|in)?|estimasi|total(?:nya)?)\b[^?]{{0,45}}\b{_QUANTITY}\b|"
    rf"\b{_QUANTITY}\b[^?]{{0,45}}\b(?:dp|uang\s*muka|biaya|estimasi|total)\b",
    re.IGNORECASE,
)

_BUSINESS_REPORT_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:kpi|insight|omzet|omset|piutang(?:nya)?|sisa\s+tagihan|"
    r"(?:tagihan|invoice)\s+(?:yang\s+)?(?:belum\s+(?:lunas|dibayar|bayar)|(?:me)?nunggak)|"
    r"belum\s+(?:lunas|melunasi)|(?:me)?nunggak|"
    r"laporan\s+penjualan|ringkasan\s+penjualan|"
    r"jadwal\s+(?:masak|produksi|dapur)|ada\s+(?:masakan|masak|produksi)|"
    r"forecast|prediksi\s+(?:kebutuhan|permintaan|porsi)|proyeksi\s+permintaan)\b",
    re.IGNORECASE,
)

# Internal-only operational patterns (active ONLY when actor.audience == "internal").
_INTERNAL_ORDER_OPS_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:pesanan|orderan|order)\s+(?:terbaru|aktif|masuk|hari\s+ini|minggu\s+ini|bulan\s+ini)\b|"
    r"\b(?:cek|lihat|tampilkan|daftar|list|rekap)\s+(?:semua\s+)?(?:pesanan|orderan)\b|"
    r"\b(?:pesanan|orderan)\b[^?]{0,55}\b(?:lewat\s+(?:tanggal|jadwal)|jatuh\s+tempo|"
    r"terlewat\s+tanggal|belum\s+(?:dikirim|diantar|terkirim|selesai))\b",
    re.IGNORECASE,
)

_INTERNAL_INGREDIENT_CALC_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:berapa|brp|brapa|hitung(?:kan|in)?|kalkulasi|daftar\s+belanja|"
    r"kebutuhan|takaran|resep)\b[^?]{0,35}\b(?:bahan(?:\s+baku)?|bumbu|belanja)\b|"
    r"\bbahan(?:\s+baku)?\s+(?:untuk|buat)\s+\d+\s*(?:box|boks|kotak|porsi|pax|orang)\b",
    re.IGNORECASE,
)

_INTERNAL_COMPLAINT_AUDIT_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:cek|cekin|lihat|tampilkan|daftar|list|rekap|apakah\s+ada|ada)\b"
    r"[^?]{0,35}\b(?:komplain|komflain|komplen|komplein|keluhan|tiket\s+keluhan|laporan\s+kendala)\b|"
    r"\b(?:komplain|komflain|komplen|komplein|keluhan)\s+(?:dari\s+)?(?:customer|cust|pelanggan|pembeli)\b",
    re.IGNORECASE,
)


# Short dietary questions that the classifier tends to read as complaints.
_DIETARY_QUESTION_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\bhalal(?:nya)?\s*(?:ga|gak|nggak|enggak|tidak|kan|ya|\?)|"
    r"\bada\s+(?:(?:menu|pilihan|opsi)\s+)?(?:(?:yang|yg|buat|untuk)\s+)?(?:vegan|vegetarian)\b",
    re.IGNORECASE,
)

# "Is the packaging strong enough?" asked before ordering. The classifier tends to read it as a
# complaint because packaging words mostly appear in complaints.
_PACKAGING_TERM: Final[str] = (
    r"(?:kemasan|wadah|packaging|bungkus(?:an)?|mika|styrofoam|thinwall|box|boks|kotak|dus|kardus)"
    r"(?:nya)?"
)
_PACKAGING_STRENGTH: Final[str] = r"(?:kuat|tahan|aman|awet|kokoh)"
_PACKAGING_QUESTION_PATTERN: Final[re.Pattern[str]] = re.compile(
    rf"\b{_PACKAGING_TERM}\b[^.!?]{{0,40}}\b{_PACKAGING_STRENGTH}\b[^.!]{{0,25}}"
    r"(?:\?|\b(?:nggak|ngga|nggk|gak|ga|enggak|engga|tidak|kah|ya|kan)\b)|"
    rf"\b(?:apakah|apa)\b[^?]{{0,40}}\b{_PACKAGING_TERM}\b[^?]{{0,40}}\b{_PACKAGING_STRENGTH}\b",
    re.IGNORECASE,
)
# Signs the packaging already failed: a past event, a negated strength, or damage outside a
# "what if" question.
_PACKAGING_PROBLEM_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:tadi|kemarin|kemaren|barusan|sudah|udah|udh|sdh|ternyata|malah|kok)\b|"
    r"\b(?:yang|yg)\s+(?:dikirim|diantar|datang|dateng|sampai|sampe|nyampe|tiba)\b|"
    rf"\b(?:nggak|ngga|gak|ga|enggak|tidak|kurang)\s+{_PACKAGING_STRENGTH}\b",
    re.IGNORECASE,
)
_PACKAGING_DAMAGE_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:tumpah|bocor|penyok|rusak|basi|hancur|jebol|sobek|berantakan|lembek|basah)\b",
    re.IGNORECASE,
)
# Without a complaint prediction, packaging questions need a catering word, so a lunch box or a
# parcel question stays out of domain.
_PACKAGING_CATERING_CONTEXT_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:catering|katering|nasi|lauk|acara|pesan(?:an)?|pesen(?:an)?|order(?:an)?|porsi|"
    r"tumpeng|prasmanan|snack|konsumsi)\b",
    re.IGNORECASE,
)
_HYPOTHETICAL_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:kalau|kalo|klo|kl|misal(?:nya)?|seandainya|andaikan|jika|bila)\b", re.IGNORECASE
)

# "Is there a 30-portion tumpeng?": a question about what the catalog offers, not an order.
_MENU_AVAILABILITY_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"^\s*(?:(?:kak|min|halo|permisi)[\s,]+)?(?:apakah\s+)?ada\s+(?:menu\s+|paket\s+)?"
    r"(?:tumpeng|prasmanan|snack\s*(?:box|boks)|nasi\s*(?:box|boks|kotak|liwet|kuning|uduk))\b"
    r"[^?]{0,40}\b(?:ukuran|varian|pilihan|jenis|isi)\b[^?]{0,40}"
    r"(?:\?|\b(?:nggak|ngga|gak|ga|enggak|tidak|kah|ya)\b)",
    re.IGNORECASE,
)

# Placing an order that also mentions a diet or a small quantity is still an order.
_ORDER_STATEMENT_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:saya|sy|aku|mau|tolong)\s+(?:mau\s+)?(?:pesan|pesen|order)\b[^?]{0,20}\d",
    re.IGNORECASE,
)

# Explicit how-to-order questions (e.g., "bagaimana cara memesan di catering ini").
_ORDERING_HOW_TO_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:"
    r"(?:bagaimana|gimana|gmn)\s+(?:ya\s+)?(?:cara\s+)?(?:pesan|pesen|memesan|order|pemesanan)"
    r"|cara\s+(?:pesan|pesen|memesan|order|pemesanan)(?:nya)?"
    r"|(?:mau|ingin|pengen|pingin)\s+(?:pesan|pesen|memesan|order)\s+(?:di\s+)?(?:catering|katering|nasi|box|boks|paket|tumpeng|prasmanan)"
    r")\b",
    re.IGNORECASE,
)


def asks_about_packaging_strength(text: str) -> bool:
    """Return True for a pre-order question about how sturdy the packaging is."""
    if not _PACKAGING_QUESTION_PATTERN.search(text) or _ORDER_CODE_PATTERN.search(text):
        return False
    if _PACKAGING_PROBLEM_PATTERN.search(text) or has_reported_incident(text):
        return False
    return not (_PACKAGING_DAMAGE_PATTERN.search(text) and not _HYPOTHETICAL_PATTERN.search(text))


def asks_menu_availability(text: str) -> bool:
    """Return True for a question about whether the catalog has a given menu size or variant."""
    return bool(
        _MENU_AVAILABILITY_PATTERN.search(text)
        and not _ORDER_STATEMENT_PATTERN.search(text)
        and not asks_total_for_quantity(text)
        and not _PAYMENT_OR_CANCEL_PATTERN.search(text)
    )


def has_reported_incident(text: str) -> bool:
    """Return True when the text reports a delivery, order, or payment problem that happened."""
    if _REPORTED_INCIDENT_PATTERN.search(text) or reports_late_catering_delivery(text):
        return True
    return bool(_OVERDUE_PATTERN.search(text) and not _NOT_A_LATE_REPORT_PATTERN.search(text))


def reports_late_catering_delivery(text: str) -> bool:
    """Return True when the text names a catering order or courier that was late by some time."""
    return bool(_LATE_DELIVERY_PATTERN.search(text) and not _NOT_A_LATE_REPORT_PATTERN.search(text))


def asks_total_for_quantity(text: str) -> bool:
    """Return True when the text asks what a stated number of portions costs in total."""
    return bool(_QUANTITY_TOTAL_PATTERN.search(text))


def has_catering_estimate_signal(text: str) -> bool:
    """Return True when text asks for a catering/consumption cost estimate for a stated quantity."""
    return bool(_CATERING_CONSUMPTION_TERM_PATTERN.search(text) and asks_total_for_quantity(text))


def is_internal_operational_query(text: str) -> bool:
    """Return True for internal operational queries (orders, ingredients, AR, complaint audit)."""
    if _ORDER_CODE_PATTERN.search(text):
        return False
    return bool(
        _BUSINESS_REPORT_PATTERN.search(text)
        or _INTERNAL_ORDER_OPS_PATTERN.search(text)
        or _INTERNAL_INGREDIENT_CALC_PATTERN.search(text)
        or _INTERNAL_COMPLAINT_AUDIT_PATTERN.search(text)
    )


def route_from_signals(
    *, message: str, actor: AgentTrustedActor, prediction: IntentPredictData
) -> tuple[AgentRoute, str] | None:
    """Return (route, reason) when an explicit wording outweighs the classifier, else None."""
    intent, unsure = prediction.intent, prediction.needs_clarification

    # Audience-aware internal operational routing runs BEFORE complaint/product fallbacks so
    # internal queries (overdue orders, ingredient math, receivables, complaint audits) reach
    # operations_agent instead of knowledge_agent or customer complaint intake.
    if actor.audience == "internal" and not _ORDER_CODE_PATTERN.search(message):
        if _INTERNAL_COMPLAINT_AUDIT_PATTERN.search(message):
            return "operations_agent", "signal:internal_complaint_audit"
        if _INTERNAL_INGREDIENT_CALC_PATTERN.search(message):
            return "operations_agent", "signal:internal_ingredient_calc"
        if _INTERNAL_ORDER_OPS_PATTERN.search(message):
            return "operations_agent", "signal:internal_order_ops"
        if (
            unsure or intent in {"transaction", "product_inquiry", "out_of_domain", "complaint"}
        ) and _BUSINESS_REPORT_PATTERN.search(message):
            return "operations_agent", "signal:business_report"

    if intent != "complaint" and (intent != "business_operations" or unsure):
        if has_reported_incident(message):
            return "complaint_agent", "signal:reported_incident"

    if (
        actor.audience == "external"
        and intent == "business_operations"
        and _BEST_SELLER_PATTERN.search(message)
        and not _BUSINESS_REPORT_PATTERN.search(message)
    ):
        return "knowledge_agent", "signal:best_seller"

    if (
        actor.audience == "external"
        and intent == "business_operations"
        and not _BUSINESS_REPORT_PATTERN.search(message)
        and (
            _EXTERNAL_ESTIMATE_PATTERN.search(message)
            or asks_total_for_quantity(message)
            or _PAYMENT_OR_CANCEL_PATTERN.search(message)
        )
    ):
        return "transaction_agent", "signal:external_price_estimate"

    if (
        intent == "product_inquiry"
        or (unsure and intent == "transaction")
        or (
            intent == "out_of_domain"
            and prediction.confidence < 0.62
            and has_catering_estimate_signal(message)
        )
    ) and asks_total_for_quantity(message):
        return "transaction_agent", "signal:quantity_total"

    about_payment = bool(
        _PAYMENT_OR_CANCEL_PATTERN.search(message) or _ORDER_CODE_PATTERN.search(message)
    )
    if (
        (unsure or intent == "transaction")
        and not about_payment
        and not asks_total_for_quantity(message)
        and not _ORDER_STATEMENT_PATTERN.search(message)
        and _MENU_CONTENTS_PATTERN.search(message)
    ):
        return "knowledge_agent", "signal:product_contents"
    if (
        (intent == "transaction" or (unsure and intent != "complaint"))
        and not about_payment
        and not _ORDER_STATEMENT_PATTERN.search(message)
        and _PRODUCT_POLICY_PATTERN.search(message)
    ):
        return "knowledge_agent", "signal:product_policy"

    if (
        (intent in {"out_of_domain", "other"} or (unsure and intent != "complaint"))
        and not about_payment
        and not _ORDER_STATEMENT_PATTERN.search(message)
        and _DELIVERY_POLICY_PATTERN.search(message)
    ):
        return "knowledge_agent", "signal:delivery_policy"

    if intent == "complaint" and _DIETARY_QUESTION_PATTERN.search(message):
        return "knowledge_agent", "signal:product_policy"

    if asks_about_packaging_strength(message) and (
        intent == "complaint"
        or (
            (unsure or intent in {"out_of_domain", "other"})
            and _PACKAGING_CATERING_CONTEXT_PATTERN.search(message)
        )
    ):
        return "knowledge_agent", "signal:packaging_question"

    if intent in {"transaction", "out_of_domain", "other"} and asks_menu_availability(message):
        return "knowledge_agent", "signal:menu_availability"

    if intent == "transaction" and unsure and about_payment:
        return "transaction_agent", "signal:payment_or_cancellation"

    if (
        unsure or intent in {"out_of_domain", "other", "product_inquiry"}
    ) and _ORDERING_HOW_TO_PATTERN.search(message):
        return "transaction_agent", "signal:ordering_how_to"
    return None
