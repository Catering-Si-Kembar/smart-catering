"""Deterministic 52-week realistic synthetic catering dataset generator (Demo & Forecasting Benchmark).

Generates two clearly tagged synthetic artifacts (``is_synthetic = true``, zero real PII):
1. ``data/synthetic/forecast_benchmark_52w.csv`` — Order-item history across 52 weeks (Jan–Dec 2026)
   for rigorous walk-forward forecasting experiments.
2. ``data/synthetic/demo_upload_rekap_12_bulan.csv`` — Exact CSV schema matching
   ``apps/web/public/templates/template-rekap-pesanan.csv`` for one-click upload on ``/analitik``
   with "Tandai sebagai data simulasi" enabled.

Does NOT modify ``data/processed/orders_clean.csv`` so existing M4 audit tests stay intact.
"""

from __future__ import annotations

import csv
import math
import random
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path

RANDOM_SEED = 42
REPO_ROOT = Path(__file__).resolve().parents[2]
SYNTHETIC_DIR = REPO_ROOT / "data" / "synthetic"
MENUS_CLEAN_PATH = REPO_ROOT / "data" / "processed" / "menus_clean.csv"
BENCHMARK_OUT = SYNTHETIC_DIR / "forecast_benchmark_52w.csv"
DEMO_UPLOAD_OUT = SYNTHETIC_DIR / "demo_upload_rekap_12_bulan.csv"


@dataclass(frozen=True)
class MenuSpec:
    menu_id: str
    menu_name: str
    price_tier: str
    unit_price: int
    base_weight: float
    typical_portions: tuple[int, int]


CUSTOMERS: tuple[tuple[str, str], ...] = (
    ("PT Sinar Merapi Sejahtera (Simulasi)", "Jl. Malioboro No. 12, Yogyakarta"),
    ("Kantor Kelurahan Condongcatur (Simulasi)", "Jl. Anggajaya, Sleman"),
    ("Pengajian Al-Ikhlas (Simulasi)", "Jl. Palagan KM 8, Sleman"),
    ("CV Karya Bantul Mandiri (Simulasi)", "Jl. Parangtritis KM 5, Bantul"),
    ("Klinik Sehat Mandiri (Simulasi)", "Jl. Ringroad Utara, Sleman"),
    ("SMK Harapan Bangsa (Simulasi)", "Jl. Kusumanegara, Yogyakarta"),
    ("Ibu Rina Wijaya (Simulasi)", "Jl. Kaliurang KM 6, Sleman"),
    ("Bapak Hendra Kusuma (Simulasi)", "Jl. Gejayan No. 14, Yogyakarta"),
    ("PT Nusantara Sejahtera (Simulasi)", "Jl. Sudirman No. 40, Yogyakarta"),
    ("Ibu Dewi Santoso (Simulasi)", "Jl. Monjali No. 22, Sleman"),
    ("Bapak Agung Nugroho (Simulasi)", "Jl. Godean KM 5, Sleman"),
    ("Komunitas Alumni UGM (Simulasi)", "Jl. Kaliurang KM 5, Sleman"),
)

PAYMENT_METHODS: tuple[str, ...] = ("TRANSFER_BCA", "TRANSFER_MANDIRI", "QRIS", "TUNAI")

# Core 6 menus carry ~72% of weekly catering demand (realistic Pareto distribution)
CORE_MENU_WEIGHTS: dict[str, tuple[float, tuple[int, int]]] = {
    "Paket Nasi Boks A - Ayam Crispy (Rp. 10.000)": (0.20, (60, 150)),
    "Paket Nasi Boks B - Ayam Tongseng (Rp. 10.000)": (0.14, (50, 120)),
    "Paket Nasi Boks A - Ayam Crispy & Oseng Tempe (Rp. 13.000)": (0.13, (45, 110)),
    "Paket Nasi Boks D - Ayam Tongseng/Rendang & Mie (Rp. 13.000)": (0.09, (40, 100)),
    "Paket Nasi Boks A - Ayam Crispy/Bacem Lengkap (Rp. 16.000)": (0.09, (40, 100)),
    "Paket Nasi Boks E - Ayam Rendang & Krecek (Rp. 16.000)": (0.07, (35, 90)),
}


def load_menu_specs() -> list[MenuSpec]:
    specs: list[MenuSpec] = []
    with MENUS_CLEAN_PATH.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        secondary_names: list[dict[str, str]] = []
        for row in reader:
            name = row["menu_name"].strip()
            if name in CORE_MENU_WEIGHTS:
                weight, bounds = CORE_MENU_WEIGHTS[name]
                specs.append(
                    MenuSpec(
                        menu_id=row["menu_id"].strip(),
                        menu_name=name,
                        price_tier=row["price_tier"].strip(),
                        unit_price=int(row["unit_price"]),
                        base_weight=weight,
                        typical_portions=bounds,
                    )
                )
            else:
                secondary_names.append(row)

        remaining_weight = max(0.05, 1.0 - sum(s.base_weight for s in specs))
        per_secondary = remaining_weight / max(1, len(secondary_names))
        for row in secondary_names:
            specs.append(
                MenuSpec(
                    menu_id=row["menu_id"].strip(),
                    menu_name=row["menu_name"].strip(),
                    price_tier=row["price_tier"].strip(),
                    unit_price=int(row["unit_price"]),
                    base_weight=per_secondary,
                    typical_portions=(30, 80),
                )
            )
    return specs


def seasonal_multiplier(week_idx: int) -> float:
    """Realistic Yogyakarta catering seasonality across 52 weeks (0-indexed)."""
    # Smooth annual wave + specific local peaks (Syawal, graduation, year-end)
    annual = 1.0 + 0.14 * math.sin(2.0 * math.pi * (week_idx - 6) / 52.0)
    if 8 <= week_idx <= 10:
        return annual * 0.78  # Mid-Ramadan daytime lunch dip
    if 12 <= week_idx <= 16:
        return annual * 1.55  # Syawal / Halal Bihalal peak
    if 19 <= week_idx <= 22:
        return annual * 1.25  # Mid-year campus graduation & seminar peak
    if 43 <= week_idx <= 46:
        return annual * 1.22  # November graduation & corporate wrap-up
    if week_idx >= 48:
        return annual * 1.38  # December year-end events
    return annual


def generate_52w_datasets(
    *,
    seed: int = RANDOM_SEED,
    start_monday: date = date(2026, 1, 5),
    num_weeks: int = 52,
    max_event_date: date = date(2026, 12, 31),
    completed_cutoff_date: date = date(2026, 12, 18),
) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    rng = random.Random(seed)
    menus = load_menu_specs()
    weights = [m.base_weight for m in menus]

    benchmark_rows: list[dict[str, object]] = []
    upload_rows: list[dict[str, object]] = []
    order_seq = 1

    for week_idx in range(num_weeks):
        wk_start = start_monday + timedelta(days=7 * week_idx)
        season = seasonal_multiplier(week_idx)
        # 4 to 8 orders per week depending on season + realistic jitter
        expected_orders = 4.6 * season
        orders_this_week = max(3, min(10, int(round(rng.gauss(expected_orders, 0.9)))))

        # Order days bias toward Tue-Thu (corporate) and Fri-Sun (events)
        day_offsets = sorted(
            rng.choices(
                [0, 1, 2, 3, 4, 5, 6],
                weights=[0.08, 0.14, 0.15, 0.14, 0.17, 0.18, 0.14],
                k=orders_this_week,
            )
        )

        for offset in day_offsets:
            # Clamp event dates strictly within calendar year 2026 (prevent week-52 spillover into Jan 2027).
            event_day = min(wk_start + timedelta(days=offset), max_event_date)
            order_number = f"SIM26-W{week_idx + 1:02d}-{order_seq:03d}"
            order_seq += 1
            customer_name, address = rng.choice(CUSTOMERS)
            event_time = rng.choice(
                ["09:30", "11:00", "11:30", "12:00", "17:00", "18:30"]
            )
            method = rng.choice(PAYMENT_METHODS)

            # 70% single-menu orders, 30% dual-menu orders
            item_count = 1 if rng.random() < 0.70 else 2
            chosen_menus: list[MenuSpec] = []
            while len(chosen_menus) < item_count:
                candidate = rng.choices(menus, weights=weights, k=1)[0]
                if candidate not in chosen_menus:
                    chosen_menus.append(candidate)

            order_items_buffer: list[tuple[MenuSpec, int]] = []
            total_amount = 0
            for menu in chosen_menus:
                lo, hi = menu.typical_portions
                mean_p = ((lo + hi) / 2.0) * (0.85 + 0.30 * season)
                sd_p = (hi - lo) * 0.22
                raw_portions = rng.gauss(mean_p, sd_p)
                # Round to multiples of 5 boxes like real catering orders
                portions = max(20, int(round(raw_portions / 5.0) * 5))
                total_amount += portions * menu.unit_price
                order_items_buffer.append((menu, portions))

            # Realistic status distribution: events after completed_cutoff_date are upcoming CONFIRMED
            # orders with 60% DP already paid (never future DELIVERED/SELESAI transactions).
            if event_day > completed_cutoff_date or (
                week_idx >= num_weeks - 2 and rng.random() < 0.35
            ):
                status_label = "DIKONFIRMASI"
                status_code = "CONFIRMED"
                paid_amount = int(math.ceil(total_amount * 0.60 / 1000.0) * 1000)
                paid_date = min(
                    event_day - timedelta(days=2), completed_cutoff_date
                ).isoformat()
            else:
                status_label = "SELESAI"
                status_code = "DELIVERED"
                paid_amount = total_amount
                paid_date = event_day.isoformat()

            for menu, portions in order_items_buffer:
                benchmark_rows.append(
                    {
                        "order_number": order_number,
                        "event_date": event_day.isoformat(),
                        "week_start": wk_start.isoformat(),
                        "menu_id": menu.menu_id,
                        "menu_name": menu.menu_name,
                        "price_tier": menu.price_tier,
                        "portions": portions,
                        "unit_price": menu.unit_price,
                        "status": status_code,
                        "is_synthetic": "true",
                    }
                )
                upload_rows.append(
                    {
                        "no_pesanan": order_number,
                        "tanggal_acara": event_day.isoformat(),
                        "jam_acara": event_time,
                        "nama_pelanggan": customer_name,
                        "alamat": address,
                        "nama_menu": menu.menu_name,
                        "porsi": portions,
                        "harga_satuan": menu.unit_price,
                        "status_pesanan": status_label,
                        "jumlah_dibayar": paid_amount,
                        "tanggal_bayar": paid_date,
                        "metode_bayar": method,
                    }
                )

    return benchmark_rows, upload_rows


def main() -> None:
    benchmark_rows, upload_rows = generate_52w_datasets()
    SYNTHETIC_DIR.mkdir(parents=True, exist_ok=True)

    with BENCHMARK_OUT.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(benchmark_rows[0].keys()))
        writer.writeheader()
        writer.writerows(benchmark_rows)

    with DEMO_UPLOAD_OUT.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(upload_rows[0].keys()))
        writer.writeheader()
        writer.writerows(upload_rows)

    unique_orders = len({r["order_number"] for r in benchmark_rows})
    unique_weeks = len({r["week_start"] for r in benchmark_rows})
    print(
        f"Generated 52w synthetic datasets: {unique_orders} orders, {len(benchmark_rows)} items, "
        f"{unique_weeks} unique weeks -> {BENCHMARK_OUT.name} & {DEMO_UPLOAD_OUT.name}"
    )


if __name__ == "__main__":
    main()
