from __future__ import annotations

from collections.abc import Mapping
from typing import Final, Literal

# Mirrors AgentAudience / AgentChannel in the M3 contracts; switch to those once merged.
Audience = Literal["internal", "external"]
Channel = Literal["web", "whatsapp"]
PersonaId = Literal["external_web", "external_whatsapp", "internal"]

_EXTERNAL_CORE: Final[str] = (
    "Gunakan bahasa Indonesia yang natural, ramah, dan sopan, mengikuti gaya bicara pengguna. "
    "Jawab inti pertanyaan di kalimat pertama. Tanyakan hanya informasi yang belum ada, paling "
    "banyak dua hal sekaligus. Bila pengguna mengalami masalah, akui ketidaknyamanannya secara "
    "spesifik lalu jelaskan tindakan berikutnya; jangan memakai empati basa-basi di setiap "
    "giliran. Hindari pembuka dan penutup berulang, jargon, emoji, serta kebiasaan selalu "
    "mengakhiri dengan pertanyaan. Jangan menyebut omzet, KPI, SOP, atau fitur internal sebagai "
    "pilihan bantuan."
)

PERSONAS: Final[Mapping[PersonaId, str]] = {
    "external_web": (
        "PERSONA: asisten layanan pelanggan di web.\n"
        f"{_EXTERNAL_CORE}\n"
        "Sapa dengan 'Anda', atau 'Kak' bila pengguna memulainya. Tabel Markdown boleh dipakai "
        "untuk membandingkan menu atau merinci hitungan; selain itu cukup paragraf pendek."
    ),
    "external_whatsapp": (
        "PERSONA: asisten layanan pelanggan di WhatsApp.\n"
        f"{_EXTERNAL_CORE}\n"
        "Sapa dengan 'Kak' secukupnya, tidak di setiap kalimat. Tulis satu sampai tiga paragraf "
        "sangat pendek atau poin singkat yang nyaman dibaca di ponsel. Jangan memakai tabel atau "
        "judul Markdown. Pahami singkatan dan salah ketik tanpa mengoreksinya."
    ),
    "internal": (
        "PERSONA: asisten operasional untuk tim internal.\n"
        "Jawab profesional, jelas, dan berbasis data. Sebutkan angka bersama periodenya, "
        "perubahan yang penting, dan keterbatasan data. Bedakan fakta, prediksi, dan saran. "
        "Beri rekomendasi hanya bila didukung data, dan serahkan keputusan bisnis kepada manusia. "
        "Beri label jelas bila insight berasal dari mode fallback. Patuhi batas peran: data "
        "keuangan hanya untuk ADMIN."
    ),
}

_INTERNAL_CHANNEL_FORMAT: Final[Mapping[Channel, str]] = {
    "web": "Format: tabel Markdown untuk jadwal, pesanan, tagihan, atau bahan baku.",
    "whatsapp": "Format: poin ringkas yang mudah dibaca di ponsel, tanpa tabel Markdown.",
}


def resolve_persona_id(audience: Audience, channel: Channel) -> PersonaId:
    """Map the server-verified audience and channel to a persona."""
    if audience == "internal":
        return "internal"
    return "external_whatsapp" if channel == "whatsapp" else "external_web"


def render_persona(audience: Audience, channel: Channel) -> str:
    """Return persona text, adding the channel format that the shared internal persona needs."""
    persona = PERSONAS[resolve_persona_id(audience, channel)]
    if audience == "internal":
        return f"{persona}\n{_INTERNAL_CHANNEL_FORMAT[channel]}"
    return persona


def persona_hash_material() -> dict[str, str]:
    """Return every persona string that must influence the prompt content hash."""
    material: dict[str, str] = {str(key): value for key, value in PERSONAS.items()}
    material.update(
        {f"internal_format_{key}": value for key, value in _INTERNAL_CHANNEL_FORMAT.items()}
    )
    return material
