from __future__ import annotations

import re
from collections.abc import Sequence
from typing import Final

from app.contracts import (
    AgentRoute,
    AgentTrustedActor,
    IntentLabel,
    IntentPredictData,
    RagChatHistoryItem,
)
from app.rag.prompts import OUT_OF_DOMAIN_REPLY, SECURITY_REJECTION_REPLY

_THANKS_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(terima\s*kasih|makasih|thanks?|thank\s+you|matur\s+nuwun|hatur\s+nuhun)\b",
    re.IGNORECASE,
)

_SALAM_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\bass?alamu'?alaikum\b",
    re.IGNORECASE,
)

_TIME_GREETING_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(pagi|siang|sore|malam)\b",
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
    "Maaf ya Kak, saya asisten khusus layanan Catering Si Kembar jadi belum bisa bantu untuk "
    "topik di luar katering. Kalau Kakak mau tanya **daftar menu & harga**, **cara pesan / "
    "estimasi porsi**, **status pesanan**, atau menyampaikan **kendala pesanan**, langsung "
    "kabari saja ya."
)

EXTERNAL_TOOL_FORBIDDEN_REPLY: Final[str] = (
    "Maaf ya Kak, untuk detail data tersebut saya belum bisa mengeceknya langsung di sini. "
    "Kalau Kakak mau lihat **daftar menu**, **hitung estimasi porsi**, atau menyampaikan "
    "**kendala pesanan** untuk diteruskan ke admin Catering Si Kembar, silakan langsung "
    "tuliskan detailnya ya."
)

ACCESS_DENIED_EXTERNAL_REPLY: Final[str] = (
    "Maaf ya Kak, informasi operasional internal (seperti omzet, jadwal dapur, atau SOP "
    "internal) tidak tersedia untuk akses pelanggan/umum. Saya bisa bantu info **katalog "
    "menu**, **estimasi & cara pesan**, atau **catat keluhan pesanan** — mau lanjut ke yang "
    "mana?"
)

ACCESS_DENIED_INTERNAL_REPLY: Final[str] = (
    "Maaf ya, data tersebut khusus untuk akses pengelola (ADMIN) jadi belum bisa ditampilkan di "
    "akun STAFF. Kalau perlu pengecekan lanjutan, silakan koordinasi dengan admin Catering Si "
    "Kembar ya."
)

CLASSIFIER_UNAVAILABLE_REPLY: Final[str] = (
    "Maaf, modul pengarah topik asisten cerdas sedang tidak tersedia sementara. "
    "Agar tidak salah memproses permintaan Anda, mohon jelaskan singkat apakah Anda ingin "
    "menanyakan **menu/FAQ**, **pesanan/pembayaran**, atau **kendala pesanan**, atau coba lagi "
    "beberapa saat."
)


def _build_greeting_opener(message: str, *, use_kak: bool) -> str:
    """Return a warm Indonesian opener matching salam or time-of-day cues."""
    salutation = ", Kak" if use_kak else ""
    if _SALAM_PATTERN.search(message):
        return f"Waalaikumsalam{salutation}!"
    time_match = _TIME_GREETING_PATTERN.search(message)
    if time_match is not None:
        period = time_match.group(1).lower()
        return f"Halo, selamat {period}{salutation}!"
    return f"Halo{salutation}!"


def build_general_reply(
    actor: AgentTrustedActor,
    message: str,
    *,
    history: Sequence[RagChatHistoryItem] = (),
) -> str:
    """Deterministic handler for intent='other' (greetings, thanks, general capabilities)."""
    use_kak = actor.audience == "external" and actor.channel == "whatsapp"
    if _THANKS_PATTERN.search(message):
        if use_kak:
            return (
                "Sama-sama, Kak! Senang bisa bantu. Kalau nanti mau tanya menu lagi, hitung "
                "estimasi porsi, atau ada kendala pesanan, langsung chat saja ya."
            )
        return (
            "Sama-sama! Senang bisa membantu. Kalau ada pertanyaan lain seputar layanan "
            "Catering Si Kembar, langsung kirim saja ya."
        )

    opener = _build_greeting_opener(message, use_kak=use_kak)
    has_prior_context = len(history) > 0

    if actor.audience == "external":
        if actor.channel == "whatsapp":
            if has_prior_context:
                return (
                    f"{opener} Ada yang mau dilanjutkan dari obrolan tadi, atau mau dibantu "
                    "cek **menu & harga**, **hitung estimasi porsi**, atau **kendala pesanan**?"
                )
            return (
                f"{opener} Selamat datang di **Catering Si Kembar**. Saya asisten virtual "
                "yang siap bantu Kakak.\n\n"
                "Mau dibantu apa dulu hari ini?\n"
                "- **Menu & harga**: pilihan paket nasi box, prasmanan, dan tumpeng\n"
                "- **Estimasi & cara pesan**: hitung perkiraan biaya sesuai jumlah porsi\n"
                "- **Kendala pesanan**: catat laporan kendala agar segera diteruskan ke tim\n\n"
                "Langsung ketik saja kebutuhannya ya, Kak."
            )
        if has_prior_context:
            return (
                f"{opener} Ada yang ingin dilanjutkan dari percakapan sebelumnya, atau ingin "
                "mengecek **menu & harga**, **estimasi pesanan**, atau **kendala pesanan**?"
            )
        return (
            f"{opener} Saya **Asisten AI Catering Si Kembar**. Saya siap membantu Anda dengan:\n"
            "- **Menu & FAQ**: pilihan paket nasi box, prasmanan, tumpeng, minimal order, "
            "dan aturan DP\n"
            "- **Konsultasi pesanan**: estimasi kebutuhan porsi dan informasi pembayaran\n"
            "- **Kendala & keluhan**: mencatat laporan kendala pesanan atau pengiriman untuk "
            "tim kami\n\n"
            "Mau mulai dari yang mana dulu hari ini?"
        )

    if actor.role == "ADMIN":
        if has_prior_context:
            return (
                f"{opener} Ada lagi yang mau dicek? Bisa lanjut cek **jadwal dapur**, "
                "**pesanan & tagihan**, **takaran bahan**, atau **ringkasan omzet** ya."
            )
        return (
            f"{opener} Saya asisten operasional **Catering Si Kembar** (akses ADMIN), siap bantu "
            "tim hari ini. Mau cek yang mana dulu?\n"
            "- **Jadwal dapur & bahan**: jadwal masak harian/mingguan dan hitung takaran resep\n"
            "- **Pesanan & tagihan**: pesanan terbaru, status DP, dan invoice belum lunas\n"
            "- **Omzet, menu, & SOP**: ringkasan penjualan, katalog menu, dan panduan internal\n\n"
            "Langsung ketik saja ya!"
        )

    if has_prior_context:
        return (
            f"{opener} Ada lagi yang mau dicek? Bisa lanjut cek **jadwal produksi**, "
            "**takaran bahan**, atau **detail pesanan** ya."
        )
    return (
        f"{opener} Saya asisten operasional **Catering Si Kembar** (akses STAFF), siap bantu tim "
        "dapur hari ini. Mau cek yang mana dulu?\n"
        "- **Jadwal dapur & bahan**: jadwal masak harian/mingguan dan hitung takaran resep\n"
        "- **Pesanan**: cek detail pesanan dan status pengerjaan\n"
        "- **Menu & SOP dapur**: katalog menu dan panduan operasional harian\n\n"
        "Langsung ketik saja ya!"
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
