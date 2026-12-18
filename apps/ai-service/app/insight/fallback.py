from __future__ import annotations

from typing import Final

from app.contracts import InsightGenerateData, InsightGenerateRequest
from app.insight.prompts import sanitize_prompt_text
from app.insight.schemas import DerivedKPIFacts

DETERMINISTIC_FALLBACK_MODEL: Final[str] = "deterministic-template-fallback"


def _natural_period_phrase(period: str) -> str:
    if period.lower() == "semua periode":
        return "sepanjang seluruh periode yang tercatat"
    return f"pada periode {period}"


def build_deterministic_insight(
    request: InsightGenerateRequest,
    facts: DerivedKPIFacts,
    *,
    model_used: str = DETERMINISTIC_FALLBACK_MODEL,
    latency_ms: int = 0,
) -> InsightGenerateData:
    """Build an executive-ready deterministic insight guaranteed 100% numerically faithful."""
    period = sanitize_prompt_text(request.period)
    period_phrase = _natural_period_phrase(period)

    if facts.total_orders == 0:
        executive_summary = (
            f"Halo Tim Pengelola Catering Si Kembar, {period_phrase} sistem belum mencatat "
            f"pesanan masuk (0 pesanan) dengan total omzet {facts.formatted_revenue}. "
            f"Saat ini tercatat {facts.unpaid_invoices} invoice belum lunas sehingga tidak ada "
            "tekanan tagihan baru pada rentang tersebut. Situasi yang masih tenang ini bisa "
            "dimanfaatkan dengan baik untuk memastikan seluruh pesanan dari WhatsApp atau telepon "
            "sudah tercatat rapi di sistem. Selain itu, tim dapur dan pengelola dapat menyiapkan "
            "penawaran paket terbaik serta mengecek kesiapan bahan baku utama agar siap bergerak "
            "cepat saat pesanan baru masuk."
        )
        zero_highlights = [
            f"Skala Transaksi: Tercatat 0 pesanan dengan omzet {facts.formatted_revenue} "
            f"sepanjang {period}.",
            "Eksekusi Dapur: Belum ada pesanan selesai (0 dari 0 pesanan) karena belum ada "
            "transaksi aktif pada rentang ini.",
            f"Arus Kas & Tagihan: Tercatat {facts.unpaid_invoices} invoice belum lunas yang "
            "memerlukan pemantauan.",
        ]
        if facts.forecast_next_week_portions is not None:
            zero_highlights.append(
                "Proyeksi Produksi: Estimasi kebutuhan minggu depan sebesar "
                f"{facts.forecast_next_week_portions} porsi."
            )

        zero_recommendations = [
            "Pencatatan Data: Pastikan seluruh pesanan dari WhatsApp dan telepon sudah masuk ke "
            "sistem, serta cek rentang filter periode bila sedang meninjau data historis.",
            "Katalog & Penawaran: Siapkan penawaran paket nasi box dan prasmanan ke klien "
            "korporat, kantor, maupun acara komunitas.",
            "Pengadaan Bahan: Tinjau daftar bahan baku utama dan konfirmasi resep standar "
            "bersama tim dapur agar siap saat pesanan masuk.",
        ]
        if facts.unpaid_invoices > 0:
            zero_recommendations.insert(
                0,
                f"Keuangan & DP: Tindak lanjuti penagihan H-1 untuk {facts.unpaid_invoices} "
                "invoice belum lunas agar arus kas tetap terjaga.",
            )
        if facts.forecast_next_week_portions is not None and facts.forecast_next_week_portions > 0:
            zero_recommendations.append(
                "Produksi Dapur: Rencanakan jadwal belanja lebih awal untuk mengantisipasi "
                f"proyeksi {facts.forecast_next_week_portions} porsi minggu depan."
            )

        return InsightGenerateData(
            period=request.period,
            executive_summary=executive_summary,
            key_highlights=zero_highlights,
            operational_recommendations=zero_recommendations,
            model_used=model_used,
            latency_ms=max(0, latency_ms),
            is_fallback=True,
        )

    top_menu_sentence = ""
    if facts.top_menu_shares:
        top_item = facts.top_menu_shares[0]
        top_menu_sentence = (
            f" Dari sisi permintaan menu, {top_item.name} tampil paling diminati dengan kontribusi "
            f"{top_item.portions} porsi ({top_item.share_pct}% dari "
            f"{facts.total_top_menu_portions} porsi menu unggulan)."
        )

    cashflow_sentence = (
        f"Untuk arus kas, proporsi invoice lunas penuh tercatat {facts.settled_rate_pct}% "
        f"({facts.settled_orders_estimate} dari {facts.total_orders} pesanan) dengan "
        f"{facts.unpaid_invoices} invoice yang masih menunggu pelunasan "
        "(termasuk yang baru berstatus DP)."
        if facts.unpaid_invoices > 0
        else (
            f"Kabar baik di sisi keuangan, seluruh tagihan terpantau tertib dengan proporsi "
            f"invoice lunas penuh {facts.settled_rate_pct}% dan {facts.unpaid_invoices} invoice "
            "belum lunas."
        )
    )

    priority_sentence = (
        f"Fokus utama pengelola saat ini adalah menuntaskan {facts.uncompleted_orders} pesanan "
        f"aktif di dapur sekaligus mengawal penagihan H-1 untuk {facts.unpaid_invoices} invoice "
        "yang belum lunas agar operasional dan arus kas tetap lancar."
        if facts.uncompleted_orders > 0 and facts.unpaid_invoices > 0
        else (
            f"Fokus utama saat ini adalah memastikan {facts.uncompleted_orders} pesanan aktif "
            "di dapur selesai dan terkirim tepat waktu."
            if facts.uncompleted_orders > 0
            else (
                f"Fokus utama saat ini adalah menindaklanjuti penagihan H-1 untuk "
                f"{facts.unpaid_invoices} invoice yang belum lunas."
                if facts.unpaid_invoices > 0
                else (
                    "Secara keseluruhan ritme dapur dan keuangan berjalan sangat baik dan patut "
                    "dipertahankan untuk pesanan berikutnya."
                )
            )
        )
    )

    executive_summary = (
        f"Halo Tim Pengelola Catering Si Kembar, {period_phrase} usaha mencatat "
        f"{facts.total_orders} pesanan dengan total omzet {facts.formatted_revenue} dan rata-rata "
        f"nilai transaksi sebesar {facts.formatted_average_order_value} per pesanan. "
        f"Kinerja eksekusi dapur terpantau solid dengan tingkat penyelesaian "
        f"{facts.completion_rate_pct}% ({facts.completed_orders} dari {facts.total_orders} "
        f"pesanan telah selesai). {cashflow_sentence}{top_menu_sentence} {priority_sentence}"
    )

    key_highlights = [
        (
            f"Skala Transaksi: Total {facts.total_orders} pesanan menghasilkan omzet "
            f"{facts.formatted_revenue} dengan rata-rata {facts.formatted_average_order_value} "
            "per pesanan."
        ),
        (
            f"Eksekusi Dapur: {facts.completed_orders} dari {facts.total_orders} pesanan telah "
            f"selesai ({facts.completion_rate_pct}%), menyisakan {facts.uncompleted_orders} "
            "pesanan aktif yang perlu dikawal."
        ),
        (
            f"Arus Kas & Tagihan: Proporsi invoice lunas penuh mencapai {facts.settled_rate_pct}% "
            f"dengan {facts.unpaid_invoices} invoice masih menunggu pelunasan (termasuk status DP)."
        ),
    ]

    if facts.top_menu_shares:
        top_item = facts.top_menu_shares[0]
        key_highlights.append(
            f"Menu Unggulan: {top_item.name} memimpin volume dengan {top_item.portions} porsi "
            f"({top_item.share_pct}% dari {facts.total_top_menu_portions} porsi menu unggulan)."
        )

    if facts.forecast_next_week_portions is not None:
        key_highlights.append(
            "Proyeksi Produksi: Kebutuhan produksi minggu depan diperkirakan sebesar "
            f"{facts.forecast_next_week_portions} porsi."
        )

    operational_recommendations: list[str] = []
    if facts.unpaid_invoices > 0:
        operational_recommendations.append(
            f"Keuangan & DP: Lakukan penagihan pelunasan H-1 secara proaktif untuk "
            f"{facts.unpaid_invoices} invoice belum lunas guna menjaga kelancaran arus kas."
        )
    else:
        operational_recommendations.append(
            f"Keuangan & DP: Pertahankan disiplin verifikasi DP dan pelunasan setelah 0 invoice "
            f"belum lunas pada periode {period}."
        )

    if facts.uncompleted_orders > 0:
        operational_recommendations.append(
            f"Produksi Dapur: Kawal jadwal masak dan pengantaran untuk "
            f"{facts.uncompleted_orders} pesanan aktif agar selesai tepat waktu."
        )
    else:
        operational_recommendations.append(
            f"Produksi Dapur: Pertahankan standar ketepatan waktu setelah seluruh "
            f"{facts.completed_orders} pesanan terselesaikan."
        )

    if facts.top_menu_shares:
        top_item = facts.top_menu_shares[0]
        operational_recommendations.append(
            f"Pengadaan Bahan: Prioritaskan stok bahan baku utama untuk {top_item.name} "
            f"({top_item.portions} porsi) sebagai pendorong volume tertinggi."
        )

    if facts.forecast_next_week_portions is not None:
        operational_recommendations.append(
            "Perencanaan Kapasitas: Sesuaikan jadwal belanja dan pembagian shift dapur untuk "
            f"proyeksi minggu depan sebesar {facts.forecast_next_week_portions} porsi."
        )

    return InsightGenerateData(
        period=request.period,
        executive_summary=executive_summary,
        key_highlights=key_highlights,
        operational_recommendations=operational_recommendations,
        model_used=model_used,
        latency_ms=max(0, latency_ms),
        is_fallback=True,
    )
