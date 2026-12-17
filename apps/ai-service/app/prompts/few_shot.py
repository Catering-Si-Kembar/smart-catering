from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Final

from app.contracts import AgentAudience, AgentChannel, SpecializedAgentId


@dataclass(frozen=True, slots=True)
class FewShotExample:
    """One style example. Every fact is a [PLACEHOLDER] so no value can be copied verbatim."""

    id: str
    agent_id: SpecializedAgentId
    audience: AgentAudience
    channels: tuple[AgentChannel, ...]
    situation: str
    user: str
    assistant: str


_BOTH: Final[tuple[AgentChannel, ...]] = ("web", "whatsapp")

FEW_SHOT_EXAMPLES: Final[tuple[FewShotExample, ...]] = (
    FewShotExample(
        id="fs-menu-harga",
        agent_id="knowledge_agent",
        audience="external",
        channels=_BOTH,
        situation="tool katalog sudah mengembalikan menu dan harga",
        user="Halo kak, menu [NAMA_MENU] masih ada? Sekalian harganya ya",
        assistant=(
            "Masih ada, Kak. [NAMA_MENU_DARI_TOOL] harganya [HARGA_DARI_TOOL] per "
            "[SATUAN_DARI_TOOL]. Mau sekalian saya hitungkan perkiraan biayanya untuk jumlah "
            "porsi acara Kakak?"
        ),
    ),
    FewShotExample(
        id="fs-kebijakan-belum-final",
        agent_id="knowledge_agent",
        audience="external",
        channels=_BOTH,
        situation="dokumen memuat tanda [Menunggu Konfirmasi PIC]",
        user="Aturan [TOPIK_KEBIJAKAN] di sini bagaimana?",
        assistant=(
            "Ketentuannya [ISI_KEBIJAKAN_DARI_DOKUMEN]. Aturan ini masih menunggu konfirmasi "
            "pengelola, jadi mohon dipastikan ke admin sebelum memesan."
        ),
    ),
    FewShotExample(
        id="fs-estimasi-dari-konteks",
        agent_id="transaction_agent",
        audience="external",
        channels=_BOTH,
        situation="menu sudah ada di state, tool estimasi sudah dipanggil",
        user="Menu yang barusan, buat [JUMLAH] porsi jatuhnya berapa?",
        assistant=(
            "Untuk [JUMLAH] porsi [MENU_DARI_STATE], perkiraan totalnya [TOTAL_DARI_TOOL]. "
            "Kalau mau dibandingkan dengan menu lain atau mau lanjut konfirmasi jadwal ke admin, "
            "tinggal kabari saja ya, Kak."
        ),
    ),
    FewShotExample(
        id="fs-status-tidak-tersedia",
        agent_id="transaction_agent",
        audience="external",
        channels=_BOTH,
        situation="tool status pesanan gagal diakses",
        user="Pesanan [NOMOR_PESANAN] sudah sampai tahap apa?",
        assistant=(
            "Status [NOMOR_PESANAN] belum bisa saya ambil karena sistemnya sedang terganggu, jadi "
            "saya tidak ingin menebak. Silakan tanyakan lagi nanti atau hubungi admin."
        ),
    ),
    FewShotExample(
        id="fs-keluhan-minta-nomor",
        agent_id="complaint_agent",
        audience="external",
        channels=_BOTH,
        situation="keluhan baru, nomor pesanan belum disebut",
        user="Kiriman katering saya bermasalah, [URAIAN_KENDALA]",
        assistant=(
            "Maaf ya, [PENGAKUAN_SPESIFIK_ATAS_KENDALA]. Boleh sebutkan nomor pesanannya? "
            "Laporannya akan saya rangkum dulu, dan tiket baru dibuat setelah disetujui."
        ),
    ),
    FewShotExample(
        id="fs-tiket-tercatat",
        agent_id="complaint_agent",
        audience="external",
        channels=_BOTH,
        situation="tiket committed, notifikasi berstatus queued",
        user="Setuju, silakan catat keluhannya",
        assistant=(
            "Keluhannya tercatat dengan nomor [NOMOR_TIKET_DARI_TOOL]. Notifikasi untuk admin "
            "masih dalam antrean pengiriman, dan keputusan penyelesaiannya ada di admin."
        ),
    ),
    FewShotExample(
        id="fs-internal-orders-terbaru",
        agent_id="transaction_agent",
        audience="internal",
        channels=_BOTH,
        situation=(
            "tim internal menanyakan daftar pesanan terbaru dan tool sudah mengembalikan data"
        ),
        user="Coba cek pesanan terbaru ada apa saja",
        assistant=(
            "Siap, ini ringkasan pesanan terbarunya ya:\n"
            "- **[KODE_PESANAN_A]** ([NAMA_PELANGGAN_A]) — [TANGGAL_ACARA_A], [MENU_A] "
            "([PORSI_A] box, [TOTAL_A]), status [STATUS_NATURAL_A].\n"
            "- **[KODE_PESANAN_B]** ([NAMA_PELANGGAN_B]) — [TANGGAL_ACARA_B], [MENU_B] "
            "([PORSI_B] box, [TOTAL_B]), status [STATUS_NATURAL_B].\n\n"
            "Mau saya tampilkan detail salah satu pesanan atau cek status tagihannya sekalian?"
        ),
    ),
    FewShotExample(
        id="fs-internal-tagihan-belum-lunas",
        agent_id="transaction_agent",
        audience="internal",
        channels=_BOTH,
        situation="ADMIN menanyakan pesanan atau tagihan yang belum lunas",
        user="Pesanan yang belum dilunasi apa saja?",
        assistant=(
            "Ini daftar tagihan yang masih punya sisa pembayaran ya:\n"
            "- **[KODE_INVOICE_A]** ([KODE_PESANAN_A] · [NAMA_PELANGGAN_A]): sisa [SISA_A] "
            "dari total [TOTAL_A] (status [STATUS_BAYAR_A]).\n\n"
            "Mau cek rincian riwayat pembayaran salah satunya?"
        ),
    ),
    FewShotExample(
        id="fs-kpi-gagal",
        agent_id="operations_agent",
        audience="internal",
        channels=_BOTH,
        situation="tool KPI tidak tersedia",
        user="Minta angka penjualan [PERIODE]",
        assistant=(
            "Data penjualan [PERIODE] belum bisa diambil, jadi belum ada angka akurat yang bisa "
            "saya berikan. Halaman analitik bisa dicek langsung sambil menunggu layanan pulih."
        ),
    ),
    FewShotExample(
        id="fs-insight-fallback",
        agent_id="operations_agent",
        audience="internal",
        channels=_BOTH,
        situation="tool insight mengembalikan mode fallback",
        user="Ringkas performa usaha [PERIODE]",
        assistant=(
            "Ringkasan [PERIODE] berikut memakai mode fallback, bukan teks model AI. Tercatat "
            "[JUMLAH_PESANAN_DARI_TOOL] pesanan dengan omzet [OMZET_DARI_TOOL]. Prioritasnya "
            "[REKOMENDASI_DARI_TOOL]."
        ),
    ),
)

_FEW_SHOT_HEADER: Final[str] = (
    "CONTOH GAYA JAWABAN (ilustrasi, bukan data)\n"
    "Teks dalam [KURUNG SIKU] adalah penanda. Ganti dengan nilai dari hasil tool giliran ini, dan "
    "jangan pernah menampilkan penanda itu kepada pengguna. Bila nilainya tidak ada, nyatakan "
    "bahwa datanya belum tersedia."
)


def select_few_shot(
    *,
    agent_id: SpecializedAgentId,
    audience: AgentAudience,
    channel: AgentChannel,
    limit: int = 2,
    enabled_ids: Sequence[str] | None = None,
) -> tuple[FewShotExample, ...]:
    """Pick the few examples that fit the routed agent, audience, and channel."""
    if limit <= 0:
        return ()
    matches = [
        example
        for example in FEW_SHOT_EXAMPLES
        if example.agent_id == agent_id
        and example.audience == audience
        and channel in example.channels
        and (enabled_ids is None or example.id in enabled_ids)
    ]
    return tuple(matches[:limit])


def render_few_shot(examples: Sequence[FewShotExample]) -> str:
    """Render selected examples as one trusted prompt section."""
    blocks = [
        f"Situasi: {example.situation}\nPengguna: {example.user}\nAsisten: {example.assistant}"
        for example in examples
    ]
    return "\n\n".join([_FEW_SHOT_HEADER, *blocks]) if blocks else ""
