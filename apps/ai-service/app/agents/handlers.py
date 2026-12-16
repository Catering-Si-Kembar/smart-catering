from __future__ import annotations

import re
from typing import Final

from app.contracts import AgentRoute, AgentTrustedActor, IntentLabel, IntentPredictData
from app.rag.prompts import OUT_OF_DOMAIN_REPLY, SECURITY_REJECTION_REPLY

_THANKS_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(terima\s*kasih|makasih|thanks?|thank\s+you|matur\s+nuwun|hatur\s+nuhun)\b",
    re.IGNORECASE,
)

_INTENT_CLARIFICATION_HINTS: Final[dict[IntentLabel, str]] = {
    "product_inquiry": "informasi menu, paket, atau ketentuan umum katering",
    "transaction": "konsultasi pesanan, estimasi harga, atau status pembayaran",
    "complaint": "penyampaian kendala/keluhan pesanan atau pengiriman",
    "business_operations": "jadwal produksi, kebutuhan bahan baku, atau operasional internal",
    "other": "bantuan umum seputar layanan Catering Si Kembar",
    "out_of_domain": "pertanyaan seputar layanan Catering Si Kembar",
}

ACCESS_DENIED_EXTERNAL_REPLY: Final[str] = (
    "Maaf, informasi operasional internal seperti omzet, KPI bisnis, jadwal produksi dapur, "
    "maupun SOP internal tidak tersedia untuk akses pelanggan/umum. "
    "Saya dapat membantu informasi katalog menu, ketentuan pemesanan, atau menyampaikan keluhan."
)

ACCESS_DENIED_INTERNAL_REPLY: Final[str] = (
    "Maaf, akun Anda saat ini tidak memiliki hak akses untuk fitur operasional yang diminta. "
    "Silakan hubungi pengelola (ADMIN) Catering Si Kembar apabila memerlukan akses tambahan."
)

CLASSIFIER_UNAVAILABLE_REPLY: Final[str] = (
    "Maaf, modul pengarah topik asisten cerdas sedang tidak tersedia sementara. "
    "Agar tidak salah memproses permintaan Anda, mohon jelaskan singkat apakah Anda ingin "
    "menanyakan **menu/FAQ**, **pesanan/pembayaran**, atau **kendala pesanan**, atau coba lagi "
    "beberapa saat."
)


def build_general_reply(actor: AgentTrustedActor, message: str) -> str:
    """Deterministic handler for intent='other' (greetings, thanks, general capabilities)."""
    if _THANKS_PATTERN.search(message):
        return (
            "Sama-sama! Senang bisa membantu. Jika ada pertanyaan lain seputar layanan "
            "Catering Si Kembar, silakan langsung sampaikan."
        )

    if actor.audience == "external":
        return (
            "Halo! Saya **Asisten AI Catering Si Kembar**. Saya siap membantu Anda dengan:\n"
            "- **Menu & FAQ**: pilihan paket nasi box, prasmanan, tumpeng, minimal order, "
            "dan aturan DP\n"
            "- **Konsultasi pesanan**: estimasi kebutuhan porsi dan informasi pembayaran\n"
            "- **Kendala & keluhan**: mencatat laporan kendala pesanan atau pengiriman untuk "
            "tim kami\n\n"
            "Ada yang bisa saya bantu hari ini?"
        )

    if actor.role == "ADMIN":
        return (
            "Halo! Saya **Asisten Operasional Catering Si Kembar**. Untuk peran ADMIN, saya dapat "
            "membantu:\n"
            "- **Jadwal produksi & bahan baku**: jadwal dapur harian/mingguan dan hitung resep\n"
            "- **Pesanan & tagihan**: detail pesanan, status invoice, DP, dan pelunasan\n"
            "- **Menu, FAQ, & SOP**: informasi katalog dan standar operasional internal\n\n"
            "Silakan sampaikan kebutuhan operasional yang ingin dicek."
        )

    return (
        "Halo! Saya **Asisten Operasional Catering Si Kembar**. Untuk peran STAFF, saya dapat "
        "membantu:\n"
        "- **Jadwal produksi & bahan baku**: jadwal dapur harian/mingguan dan hitung takaran "
        "resep\n"
        "- **Pesanan**: pengecekan detail pesanan dan status pengerjaan\n"
        "- **Menu, FAQ, & SOP**: informasi katalog dan panduan operasional dapur\n\n"
        "Silakan sampaikan hal yang ingin Anda cek."
    )


def build_rejection_reply(*, security_blocked: bool) -> str:
    """Deterministic polite rejection for security guardrail blocks or out-of-domain prompts."""
    if security_blocked:
        return SECURITY_REJECTION_REPLY
    return OUT_OF_DOMAIN_REPLY


def build_access_denied_reply(
    actor: AgentTrustedActor,
    *,
    attempted_route: AgentRoute | None = None,
) -> str:
    """Deterministic RBAC denial without disclosing internal metrics or restricted data."""
    _ = attempted_route
    if actor.audience == "external":
        return ACCESS_DENIED_EXTERNAL_REPLY
    return ACCESS_DENIED_INTERNAL_REPLY


def build_clarification_reply(
    actor: AgentTrustedActor,
    prediction: IntentPredictData | None,
    *,
    reason: str,
) -> str:
    """Deterministic clarification prompt for low confidence, narrow margin, or model failure."""
    if reason == "intent_classifier_unavailable":
        return CLASSIFIER_UNAVAILABLE_REPLY

    candidate_options: list[str] = []
    if prediction is not None:
        for candidate in prediction.top_candidates:
            if candidate.intent in {"out_of_domain", "other"}:
                continue
            if candidate.intent == "business_operations" and actor.audience != "internal":
                continue
            hint = _INTENT_CLARIFICATION_HINTS[candidate.intent]
            if hint not in candidate_options:
                candidate_options.append(hint)
            if len(candidate_options) == 2:
                break

    if len(candidate_options) == 2:
        return (
            "Maaf, saya ingin memastikan maksud Anda agar tidak salah membantu. "
            f"Apakah yang Anda maksud terkait **{candidate_options[0]}** atau "
            f"**{candidate_options[1]}**? Silakan tambahkan sedikit detail ya."
        )

    if actor.audience == "internal":
        return (
            "Maaf, pesan Anda masih kurang spesifik. Mohon jelaskan apakah Anda ingin mengecek "
            "**menu/SOP**, **detail pesanan**, **jadwal produksi/bahan baku**, atau "
            "**keluhan pelanggan**?"
        )

    return (
        "Maaf, pesan Anda masih kurang spesifik. Mohon jelaskan apakah Anda ingin menanyakan "
        "**menu & harga**, **konsultasi pesanan/pembayaran**, atau menyampaikan "
        "**keluhan pesanan**?"
    )
