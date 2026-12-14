from __future__ import annotations

from typing import Final

from app.contracts import InsightGenerateData, InsightGenerateRequest
from app.insight.prompts import sanitize_prompt_text
from app.insight.schemas import DerivedKPIFacts

DETERMINISTIC_FALLBACK_MODEL: Final[str] = "deterministic-template-fallback"


def build_deterministic_insight(
    request: InsightGenerateRequest,
    facts: DerivedKPIFacts,
    *,
    model_used: str = DETERMINISTIC_FALLBACK_MODEL,
    latency_ms: int = 0,
) -> InsightGenerateData:
    """Build an executive-ready deterministic insight guaranteed 100% numerically faithful."""
    period = sanitize_prompt_text(request.period)

    if facts.total_orders == 0:
        executive_summary = (
            f"Pada periode {period}, belum tercatat pesanan masuk (0 pesanan) dengan total "
            f"omzet {facts.formatted_revenue} dan {facts.unpaid_invoices} invoice belum lunas. "
            "Kondisi ini menjadi momen tepat untuk memastikan pencatatan pesanan lengkap dan "
            "menyiapkan penawaran paket untuk pelanggan."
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

    executive_summary = (
        f"Sepanjang {period}, Catering Si Kembar mencatat {facts.total_orders} pesanan "
        f"dengan total omzet {facts.formatted_revenue} (rata-rata "
        f"{facts.formatted_average_order_value} per pesanan). Tingkat penyelesaian dapur "
        f"mencapai {facts.completion_rate_pct}% ({facts.completed_orders} dari "
        f"{facts.total_orders} pesanan selesai) dengan {facts.unpaid_invoices} invoice belum "
        "lunas."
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
            f"Arus Kas & Tagihan: Estimasi rasio pelunasan mencapai {facts.settled_rate_pct}% "
            f"dengan {facts.unpaid_invoices} invoice belum lunas."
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
