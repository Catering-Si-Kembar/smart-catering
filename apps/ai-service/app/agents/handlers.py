from __future__ import annotations

import re
from typing import Final

from app.contracts import AgentRoute, AgentTrustedActor, IntentLabel, IntentPredictData
from app.rag.prompts import OUT_OF_DOMAIN_REPLY, SECURITY_REJECTION_REPLY

_THANKS_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(terima\s*kasih|makasih|thanks?|thank\s+you|matur\s+nuwun|hatur\s+nuhun)\b",
    re.IGNORECASE,
)

_SALAM_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\bass?alamu'?alaikum\b",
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

OUT_OF_DOMAIN_EXTERNAL_REPLY: Final[str] = (
    "Maaf, saya adalah asisten layanan pelanggan Catering Si Kembar dan hanya dapat membantu "
    "pertanyaan seputar katalog menu, paket katering, estimasi pesanan, status pesanan/pembayaran, "
    "atau penyampaian keluhan layanan."
)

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
            "Sama-sama! Senang bisa membantu. Kalau ada pertanyaan lain seputar layanan "
            "Catering Si Kembar, langsung kirim saja ya."
        )

    opener = "Waalaikumsalam! " if _SALAM_PATTERN.search(message) else "Halo! "

    if actor.audience == "external":
        if actor.channel == "whatsapp":
            return (
                f"{opener}Saya **Asisten AI Catering Si Kembar**.\n\n"
                "Langsung ketik saja kebutuhannya ya, Kak. Saya bisa bantu:\n"
                "- **Menu & paket**: pilihan nasi box, prasmanan, tumpeng, minimal order, "
                "dan aturan DP\n"
                "- **Estimasi & pesanan**: hitung kebutuhan porsi atau cek status pesanan "
                "dan pembayaran\n"
                "- **Kendala pesanan**: catat dan teruskan laporan keluhan ke tim kami\n\n"
                "Lagi cari menu atau butuh bantuan apa hari ini?"
            )
        return (
            f"{opener}Saya **Asisten AI Catering Si Kembar**. Saya siap membantu Anda dengan:\n"
            "- **Menu & FAQ**: pilihan paket nasi box, prasmanan, tumpeng, minimal order, "
            "dan aturan DP\n"
            "- **Konsultasi pesanan**: estimasi kebutuhan porsi dan informasi pembayaran\n"
            "- **Kendala & keluhan**: mencatat laporan kendala pesanan atau pengiriman untuk "
            "tim kami\n\n"
            "Ada yang bisa saya bantu hari ini?"
        )

    if actor.role == "ADMIN":
        return (
            f"{opener}Saya **Asisten Operasional Catering Si Kembar**. Untuk peran ADMIN, "
            "saya dapat membantu:\n"
            "- **Jadwal produksi & bahan baku**: jadwal dapur harian/mingguan dan hitung resep\n"
            "- **Pesanan & tagihan**: detail pesanan, status invoice, DP, dan pelunasan\n"
            "- **Menu, FAQ, & SOP**: informasi katalog dan standar operasional internal\n\n"
            "Mau mulai cek yang mana dulu?"
        )

    return (
        f"{opener}Saya **Asisten Operasional Catering Si Kembar**. Untuk peran STAFF, saya dapat "
        "membantu:\n"
        "- **Jadwal produksi & bahan baku**: jadwal dapur harian/mingguan dan hitung takaran "
        "resep\n"
        "- **Pesanan**: pengecekan detail pesanan dan status pengerjaan\n"
        "- **Menu, FAQ, & SOP**: informasi katalog dan panduan operasional dapur\n\n"
        "Mau mulai cek yang mana dulu?"
    )


def build_rejection_reply(
    *,
    security_blocked: bool,
    actor: AgentTrustedActor | None = None,
) -> str:
    """Deterministic polite rejection for security guardrail blocks or out-of-domain prompts."""
    if security_blocked:
        return SECURITY_REJECTION_REPLY
    if actor is not None and actor.audience == "external":
        return OUT_OF_DOMAIN_EXTERNAL_REPLY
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
            "Biar tidak salah bantu, saya ingin memastikan apakah maksud Anda terkait "
            f"**{candidate_options[0]}** atau **{candidate_options[1]}**? "
            "Boleh tambah sedikit detail ya."
        )

    if actor.audience == "internal":
        return (
            "Biar tidak salah cek, saya ingin memastikan apakah Anda ingin melihat "
            "**menu/SOP**, **detail pesanan**, **jadwal produksi/bahan baku**, atau "
            "**keluhan pelanggan**?"
        )

    if actor.channel == "whatsapp":
        return (
            "Halo Kak, biar tidak salah bantu, saya ingin memastikan apakah yang dicari "
            "seputar **menu & harga**, **estimasi/status pesanan**, atau **kendala pesanan**?"
        )

    return (
        "Biar tidak salah membantu, saya ingin memastikan apakah Anda ingin menanyakan "
        "**menu & harga**, **konsultasi pesanan/pembayaran**, atau menyampaikan "
        "**keluhan pesanan**?"
    )
