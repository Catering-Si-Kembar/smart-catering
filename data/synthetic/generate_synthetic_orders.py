"""Deterministic Prisma/FS-02-compliant synthetic dataset generator for Smart Catering.

Generates 9 relational raw CSV tables into ``data/raw/`` (gitignored) strictly matching
``packages/db/prisma/schema.prisma`` (PostgreSQL 17 + Prisma 7):
- 25-character CUIDs (``cm4a1...``) on every primary key ``id``
- ISO-8601 UTC timestamps (``YYYY-MM-DDTHH:MM:SS.000Z``); ``createdAt`` & ``updatedAt`` on all tables
  except ``feedbacks`` (``createdAt`` only)
- Integer Rupiah money fields, E.164-like phone ``+62...``, 24h ``HH:mm`` ``eventTime``
- Official enums: ``OrderStatus``, ``PaymentStatus``, ``PaymentType``
- ``Invoice.minDpPercentage = 0.60``, ``minDpAmount = ceil(totalAmount * 0.60)``, ``dueDate`` = H-1
- ``Payment.invoiceId`` references ``Invoice.id`` (1:1 ``Invoice.orderId -> Order.id``)
- ``Ingredient.baseUnit`` in ``{gram, ml, butir, lembar}`` and ``shoppingUnit`` in ``{kg, liter, pack}``
- ``isSynthetic = true`` on 100% of customers, orders, and feedbacks
- 125 orders across Jan-Nov 2026 with a realistic Syawal 1447 H peak starting one week after
  Idul Fitri (20-21 Mar 2026 -> peak 27 Mar - 19 Apr 2026).

Usage:
    python data/synthetic/generate_synthetic_orders.py
"""

from __future__ import annotations

import datetime as dt
import hashlib
import math
import random
from pathlib import Path

import pandas as pd

RANDOM_SEED = 42
TARGET_ORDERS = 125
MIN_DP_PCT = 0.60

REPO_ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = REPO_ROOT / "data" / "raw"

ALPHANUM = "0123456789abcdefghijklmnopqrstuvwxyz"


def make_cuid(prefix: str, key: str) -> str:
    """Return a deterministic 25-char CUID-like string (starts with 'cm4a1' + prefix)."""
    base = f"cm4a1{prefix}"
    digest = hashlib.sha256(f"{RANDOM_SEED}:{prefix}:{key}".encode("utf-8")).digest()
    chars = []
    val = int.from_bytes(digest[:16], "big")
    needed = 25 - len(base)
    for _ in range(needed):
        chars.append(ALPHANUM[val % 36])
        val //= 36
    cuid = base + "".join(chars)
    assert len(cuid) == 25 and cuid.isalnum() and cuid.islower(), f"Bad CUID: {cuid}"
    return cuid


def iso_utc(d: dt.datetime) -> str:
    """Format naive UTC datetime as ISO-8601 UTC with milliseconds."""
    return d.strftime("%Y-%m-%dT%H:%M:%S.000Z")


# 25 synthetic customers (100% fictional identities, zero real PII)
CUSTOMERS_SPEC: list[tuple[str, str, str, str]] = [
    ("PT Sinar Merapi Sejahtera", "+6281200010001", "Jl. Simulasi Malioboro No. 12, Yogyakarta", "Korporat rutin rapat & halal bihalal"),
    ("Budi Santoso (Simulasi)", "+6281200010002", "Jl. Simulasi Kaliurang Km 7, Sleman", "Pelanggan keluarga Sleman"),
    ("CV Karya Bantul Mandiri", "+6281200010003", "Jl. Simulasi Parangtritis No. 45, Bantul", "Korporat manufaktur Bantul"),
    ("Siti Rahmawati (Simulasi)", "+6281200010004", "Jl. Simulasi Palagan No. 18, Sleman", "Acara arisan & keluarga"),
    ("Klinik Sehat Sentosa Klaten", "+6281200010005", "Jl. Simulasi Pemuda No. 88, Klaten", "Instansi kesehatan"),
    ("Agus Prasetyo (Simulasi)", "+6281200010006", "Jl. Simulasi Gejayan No. 23, Sleman", "Kegiatan pengajian warga"),
    ("PT Borobudur Niaga Utama", "+6281200010007", "Jl. Simulasi Magelang No. 9, Magelang", "Korporat distribusi"),
    ("Rina Kusuma (Simulasi)", "+6281200010008", "Jl. Simulasi Wates No. 31, Kulon Progo", "Acara keluarga Kulon Progo"),
    ("CV Wonosari Agro Lestari", "+6281200010009", "Jl. Simulasi Wonosari No. 14, Gunungkidul", "Usaha agribisnis"),
    ("Hendra Wijaya (Simulasi)", "+6281200010010", "Jl. Simulasi Slamet Riyadi No. 77, Solo", "Acara keluarga & khitanan"),
    ("PT Mataram Digital Nusantara", "+6281200010011", "Jl. Simulasi Sudirman No. 50, Yogyakarta", "Kantor teknologi Yogyakarta"),
    ("Dinas Pendidikan Wilayah DIY (Simulasi)", "+6281200010012", "Jl. Simulasi Cendana No. 5, Yogyakarta", "Instansi pemerintah"),
    ("Yayasan Cendekia Sleman", "+6281200010013", "Jl. Simulasi Ringroad Utara No. 64, Sleman", "Yayasan pendidikan"),
    ("Sekolah Harapan Bangsa Bantul", "+6281200010014", "Jl. Simulasi Imogiri Timur No. 19, Bantul", "Sekolah swasta"),
    ("UD Sumber Rejeki Jogja", "+6281200010015", "Jl. Simulasi Solo Km 5, Yogyakarta", "Usaha dagang lokal"),
    ("Dewi Anggraini (Simulasi)", "+6281200010016", "Jl. Simulasi Godean Km 6, Sleman", "Pelanggan acara keluarga"),
    ("RS Pratama Kasih Bunda (Simulasi)", "+6281200010017", "Jl. Simulasi Bantul Km 8, Bantul", "Instansi rumah sakit"),
    ("PT Prambanan Logistik Prima", "+6281200010018", "Jl. Simulasi Solo Km 14, Klaten", "Korporat logistik"),
    ("Fajar Nugroho (Simulasi)", "+6281200010019", "Jl. Simulasi Kusumanegara No. 28, Yogyakarta", "Komunitas & reuni alumni"),
    ("CV Tugu Kreasi Bersama", "+6281200010020", "Jl. Simulasi Diponegoro No. 33, Yogyakarta", "Event organizer lokal"),
    ("Puskesmas Condongcatur (Simulasi)", "+6281200010021", "Jl. Simulasi Anggajaya No. 4, Sleman", "Instansi layanan kesehatan"),
    ("Lestari Handayani (Simulasi)", "+6281200010022", "Jl. Simulasi Wonosari Km 9, Bantul", "Acara tasyakuran"),
    ("PT Merbabu Tekstil Jaya", "+6281200010023", "Jl. Simulasi Pemuda No. 41, Magelang", "Korporat garmen"),
    ("Eko Saputro (Simulasi)", "+6281200010024", "Jl. Simulasi Wates Km 12, Kulon Progo", "Pengajian & hajatan"),
    ("Yayasan Al-Hidayah Jogja", "+6281200010025", "Jl. Simulasi Kotagede No. 16, Yogyakarta", "Yayasan sosial & keagamaan"),
]

# 14 standard menus (strictly aligned with schema.prisma Menu.category: 'Nasi Box' | 'Prasmanan' | 'Snack Box')
# Keyed by short slug for readable recipe mapping; stored with 25-char CUIDs in menus.csv
MENUS_SPEC: list[tuple[str, str, str, int, str, float]] = [
    ("mnu_10k_a", "Paket Nasi Box Hemat A - Ayam Crispy", "Nasi Box", 10000, "Paket 10K: nasi putih, ayam crispy, sambal, lalapan, kerupuk.", 0.065),
    ("mnu_10k_b", "Paket Nasi Box Hemat B - Ayam Tongseng", "Nasi Box", 10000, "Paket 10K: nasi putih, ayam tongseng, sambal, lalapan, kerupuk.", 0.045),
    ("mnu_10k_c", "Paket Nasi Box Hemat C - Ayam Rendang", "Nasi Box", 10000, "Paket 10K: nasi putih, ayam rendang, sambal, lalapan, kerupuk.", 0.050),
    ("mnu_10k_d", "Paket Nasi Box Hemat D - Ayam Semur", "Nasi Box", 10000, "Paket 10K: nasi putih, ayam semur, sambal, lalapan, kerupuk.", 0.035),
    ("mnu_13k_a", "Paket Nasi Box Standar A - Ayam Crispy & Oseng Tempe", "Nasi Box", 13000, "Paket 13K: nasi putih, ayam crispy, oseng tempe, sambal, kerupuk.", 0.135),
    ("mnu_13k_b", "Paket Nasi Box Standar B - Telur Semur & Tempe Kering", "Nasi Box", 13000, "Paket 13K: nasi putih, telur semur, tempe kering, mie bihun, kerupuk.", 0.060),
    ("mnu_13k_c", "Paket Nasi Box Standar C - Telur Balado & Orak-arik Tempe", "Nasi Box", 13000, "Paket 13K: nasi putih, telur balado, orak-arik tempe, sambal, kerupuk.", 0.095),
    ("mnu_13k_d", "Paket Nasi Box Standar D - Ayam Tongseng & Mie Kuning", "Nasi Box", 13000, "Paket 13K: nasi putih, ayam tongseng/rendang, mie kuning, kerupuk.", 0.080),
    ("mnu_16k_a", "Paket Nasi Box Spesial A - Ayam Crispy/Bacem Lengkap", "Nasi Box", 16000, "Paket 16K: nasi putih, ayam crispy/bacem, tempe, mie kuning, buah, kerupuk.", 0.130),
    ("mnu_16k_b", "Paket Nasi Box Spesial B - Nasi Uduk Ayam Crispy", "Nasi Box", 16000, "Paket 16K: nasi uduk santan, ayam crispy, tempe, sambal, buah, kerupuk.", 0.080),
    ("mnu_16k_c", "Paket Nasi Box Spesial C - Nasi Kuning Ayam Bacem", "Nasi Box", 16000, "Paket 16K: nasi kuning santan, ayam bacem, telur, tempe, buah, kerupuk.", 0.095),
    ("mnu_16k_d", "Paket Nasi Box Spesial D - Ayam Semur & Sayur", "Nasi Box", 16000, "Paket 16K: nasi putih, ayam semur, tempe, mie kuning, buah, kerupuk.", 0.055),
    ("mnu_16k_e", "Paket Nasi Box Spesial E - Ayam Rendang & Krecek", "Nasi Box", 16000, "Paket 16K: nasi putih, ayam rendang, krecek, kentang, acar, buah, kerupuk.", 0.040),
    ("mnu_16k_f", "Paket Nasi Box Spesial F - Ayam Tongseng & Tempe Lombok Ijo", "Nasi Box", 16000, "Paket 16K: nasi putih, ayam tongseng, tempe lombok ijo, mie bihun, buah.", 0.035),
]

# 18 standard ingredients strictly aligned with schema.prisma:
# baseUnit: 'gram' | 'ml' | 'butir' | 'lembar'
# shoppingUnit: 'kg' | 'liter' | 'pack'
INGREDIENTS_SPEC: list[tuple[str, str, str, str, int, str]] = [
    ("ing_001", "Beras Putih", "gram", "kg", 1000, "Beras pulen standar katering"),
    ("ing_002", "Daging Ayam Potong", "gram", "kg", 1000, "Ayam broiler potong standar"),
    ("ing_003", "Telur Ayam", "butir", "kg", 16, "Estimasi 16 butir per kg"),
    ("ing_004", "Tempe", "gram", "pack", 250, "1 pack/papan standar 250 gram"),
    ("ing_005", "Mie Kuning Kering", "gram", "pack", 200, "1 pack 200 gram"),
    ("ing_006", "Mie Bihun Kering", "gram", "pack", 200, "1 pack 200 gram"),
    ("ing_007", "Mie Soun Kering", "gram", "pack", 250, "1 pack 250 gram"),
    ("ing_008", "Kerupuk Mentah", "gram", "kg", 1000, "Kerupuk udang/bawang"),
    ("ing_009", "Buah (Pisang/Jeruk)", "butir", "kg", 10, "Estimasi 10 buah per kg"),
    ("ing_010", "Sambal & Cabai", "gram", "kg", 1000, "Cabai merah, rawit, bawang"),
    ("ing_011", "Sayuran Lalapan (Timun/Kemangi/Kubis)", "gram", "kg", 1000, "Sayuran segar potong"),
    ("ing_012", "Sayuran Acar (Timun/Wortel)", "gram", "kg", 1000, "Timun dan wortel segar"),
    ("ing_013", "Krecek Kulit Sapi", "gram", "kg", 1000, "Krecek kering untuk sambal goreng"),
    ("ing_014", "Kentang", "gram", "kg", 1000, "Kentang potong dadu"),
    ("ing_015", "Santan & Bumbu Nasi Uduk/Kuning", "ml", "liter", 1000, "Santan cair + rempah aromatik"),
    ("ing_016", "Bumbu Masak (Rendang/Tongseng/Semur/Bacem)", "gram", "kg", 1000, "Bumbu dasar olahan lauk"),
    ("ing_017", "Minyak Goreng", "ml", "liter", 1000, "Minyak goreng kemasan"),
    ("ing_018", "Kemasan Nasi Box (Dus & Kertas Alas)", "lembar", "pack", 50, "1 pack isi 50 lembar dus + alas"),
]

# Recipe map (menu_slug -> list of (ingredient_slug, quantity_per_portion))
RECIPES_MAP: dict[str, list[tuple[str, float]]] = {
    "mnu_10k_a": [("ing_001", 100.0), ("ing_002", 80.0), ("ing_010", 15.0), ("ing_011", 20.0), ("ing_008", 15.0), ("ing_017", 15.0), ("ing_018", 1.0)],
    "mnu_10k_b": [("ing_001", 100.0), ("ing_002", 80.0), ("ing_016", 20.0), ("ing_011", 20.0), ("ing_008", 15.0), ("ing_018", 1.0)],
    "mnu_10k_c": [("ing_001", 100.0), ("ing_002", 80.0), ("ing_016", 25.0), ("ing_011", 15.0), ("ing_008", 15.0), ("ing_018", 1.0)],
    "mnu_10k_d": [("ing_001", 100.0), ("ing_002", 80.0), ("ing_016", 20.0), ("ing_011", 15.0), ("ing_008", 15.0), ("ing_018", 1.0)],
    "mnu_13k_a": [("ing_001", 110.0), ("ing_002", 95.0), ("ing_004", 35.0), ("ing_010", 15.0), ("ing_011", 20.0), ("ing_008", 15.0), ("ing_017", 20.0), ("ing_018", 1.0)],
    "mnu_13k_b": [("ing_001", 110.0), ("ing_003", 1.0), ("ing_004", 40.0), ("ing_006", 40.0), ("ing_016", 15.0), ("ing_008", 15.0), ("ing_018", 1.0)],
    "mnu_13k_c": [("ing_001", 110.0), ("ing_003", 1.0), ("ing_004", 40.0), ("ing_007", 40.0), ("ing_010", 20.0), ("ing_008", 15.0), ("ing_017", 15.0), ("ing_018", 1.0)],
    "mnu_13k_d": [("ing_001", 110.0), ("ing_002", 95.0), ("ing_005", 45.0), ("ing_016", 20.0), ("ing_008", 15.0), ("ing_018", 1.0)],
    "mnu_16k_a": [("ing_001", 120.0), ("ing_002", 110.0), ("ing_004", 40.0), ("ing_005", 40.0), ("ing_010", 15.0), ("ing_009", 1.0), ("ing_008", 15.0), ("ing_017", 20.0), ("ing_018", 1.0)],
    "mnu_16k_b": [("ing_001", 120.0), ("ing_015", 40.0), ("ing_002", 110.0), ("ing_004", 40.0), ("ing_010", 20.0), ("ing_009", 1.0), ("ing_008", 15.0), ("ing_018", 1.0)],
    "mnu_16k_c": [("ing_001", 120.0), ("ing_015", 40.0), ("ing_002", 110.0), ("ing_004", 40.0), ("ing_003", 1.0), ("ing_009", 1.0), ("ing_008", 15.0), ("ing_018", 1.0)],
    "mnu_16k_d": [("ing_001", 120.0), ("ing_002", 110.0), ("ing_004", 45.0), ("ing_005", 45.0), ("ing_009", 1.0), ("ing_008", 15.0), ("ing_017", 25.0), ("ing_018", 1.0)],
    "mnu_16k_e": [("ing_001", 120.0), ("ing_002", 110.0), ("ing_016", 30.0), ("ing_013", 30.0), ("ing_014", 40.0), ("ing_012", 30.0), ("ing_009", 1.0), ("ing_008", 15.0), ("ing_018", 1.0)],
    "mnu_16k_f": [("ing_001", 120.0), ("ing_002", 110.0), ("ing_016", 25.0), ("ing_004", 45.0), ("ing_006", 45.0), ("ing_009", 1.0), ("ing_008", 15.0), ("ing_018", 1.0)],
}

# Monthly seasonal plan (Total = 125 orders; event dates Jan-Nov 2026)
# Idul Fitri 1447 H = 20-21 Mar 2026; 19-25 Mar kitchen Lebaran holiday;
# Syawal peak starting 1 week after Idul Fitri: 27 Mar - 19 Apr 2026 (37 orders = 29.6%)
SEASON_SLOTS: list[tuple[str, dt.date, dt.date, int]] = [
    ("jan_reg", dt.date(2026, 1, 10), dt.date(2026, 1, 31), 8),
    ("feb_pre_ramadan", dt.date(2026, 2, 1), dt.date(2026, 2, 18), 5),
    ("ramadan_bukber", dt.date(2026, 2, 19), dt.date(2026, 3, 18), 13),
    ("syawal_peak_w1_w2", dt.date(2026, 3, 27), dt.date(2026, 4, 12), 28),
    ("syawal_late", dt.date(2026, 4, 13), dt.date(2026, 4, 19), 9),
    ("apr_post_syawal", dt.date(2026, 4, 20), dt.date(2026, 4, 30), 4),
    ("may_kurban", dt.date(2026, 5, 1), dt.date(2026, 5, 31), 10),
    ("jun_reg", dt.date(2026, 6, 1), dt.date(2026, 6, 30), 8),
    ("jul_reg", dt.date(2026, 7, 1), dt.date(2026, 7, 31), 8),
    ("aug_hutri", dt.date(2026, 8, 1), dt.date(2026, 8, 31), 10),
    ("sep_reg", dt.date(2026, 9, 1), dt.date(2026, 9, 30), 7),
    ("oct_reg", dt.date(2026, 10, 1), dt.date(2026, 10, 31), 8),
    ("nov_reg", dt.date(2026, 11, 1), dt.date(2026, 11, 29), 7),
]
assert sum(s[3] for s in SEASON_SLOTS) == TARGET_ORDERS

DOW_WEIGHTS_DEFAULT = {0: 0.6, 1: 0.7, 2: 1.2, 3: 1.1, 4: 1.8, 5: 2.4, 6: 1.5}
DOW_WEIGHTS_SYAWAL = {0: 0.9, 1: 1.0, 2: 1.4, 3: 1.5, 4: 2.0, 5: 2.6, 6: 2.2}

PAYMENT_METHODS = ["TRANSFER_BRI", "TRANSFER_MANDIRI", "TRANSFER_BCA", "QRIS", "CASH"]
PAYMENT_METHOD_WEIGHTS = [0.34, 0.28, 0.24, 0.08, 0.06]

ORDER_NOTES_BY_SEASON = {
    "syawal": ["Acara halal bihalal kantor", "Syawalan keluarga besar, sambal dipisah", "Reuni alumni & open house Syawal", "Walimahan Syawal, mohon datang 30 menit lebih awal"],
    "ramadan": ["Acara buka bersama, harap tiba sebelum adzan maghrib", "Bukber karyawan, sambal sedang", "Pengajian menjelang berbuka puasa"],
    "regular": ["Rapat koordinasi, mohon sertakan nota", "Acara arisan keluarga, level pedas sedang", "Kegiatan pengajian rutin warga", "Seminar/pelatihan, kotak diberi label menu", "Acara khitanan/tasyakuran keluarga"],
}

FEEDBACK_BY_RATING: dict[int, dict[str, list[str]]] = {
    5: {
        "syawal": [
            "Halal bihalal kantor berjalan sangat lancar, nasi box hangat dan lauknya pas semua.",
            "Pesanan syawalan keluarga besar datang tepat waktu, ayamnya empuk dan kemasan rapi.",
            "Tamu reuni dan halal bihalal memuji nasi kuning bacemnya, porsi mantap dan tidak tumpah.",
            "Sangat membantu untuk acara open house Syawal, admin responsif dan rasa konsisten enak.",
            "Acara walimahan Syawal sukses besar, seluruh box lengkap dan rasanya disukai tamu.",
        ],
        "ramadan": [
            "Menu buka bersama tiba sebelum adzan maghrib, makanan masih hangat dan porsinya pas.",
            "Karyawan puas sekali dengan paket bukber, sambal dan lauknya nikmat.",
            "Buka puasa bersama di kantor jadi praktis, pengantaran cepat dan rapi.",
        ],
        "regular": [
            "Nasinya pulen, ayam crispy-nya renyah dan datang tepat waktu. Rapat berjalan lancar!",
            "Nasi uduknya wangi dan gurih, tamu arisan banyak yang menanyakan kateringnya.",
            "Paket lengkap dengan harga terjangkau, cocok untuk pengajian dan acara keluarga.",
            "Acara khitanan lancar, kemasan rapi dan lauknya masih hangat saat dibagikan.",
            "Pelayanan ramah, tagihan jelas, dan kualitas rasa selalu terjaga. Pasti pesan lagi.",
        ],
    },
    4: {
        "syawal": [
            "Halal bihalal lancar dan rasa enak, sayang porsi sambalnya bisa ditambah sedikit.",
            "Pesanan syawalan tepat waktu dan kemasan rapi, hanya kerupuknya ada beberapa yang agak melempem.",
            "Untuk acara halal bihalal 250+ box rasa tetap konsisten, pengiriman sangat terbantu.",
        ],
        "ramadan": [
            "Menu bukber enak dan mengenyangkan, sempat telat 10 menit tapi masih aman sebelum adzan.",
            "Rasa lauk buka bersama mantap, hanya kemasan sendok di beberapa box perlu dicek ulang.",
        ],
        "regular": [
            "Rasa enak dan porsi sesuai untuk rapat dinas, kemasan bisa dibuat lebih kokoh.",
            "Telur balado dan ayam crispy disukai peserta seminar, admin cepat merespons konfirmasi.",
            "Porsi cukup dan masih hangat saat tiba, sangat membantu kegiatan warga dan pengajian.",
        ],
    },
    3: {
        "syawal": [
            "Rasa lauk syawalan oke, tapi pengantaran sempat mundur 25 menit karena padatnya jadwal.",
            "Menu halal bihalal cukup enak, namun beberapa box nasinya agak keras.",
        ],
        "ramadan": [
            "Menu bukber rasanya enak, tapi pengiriman hampir mepet waktu berbuka.",
        ],
        "regular": [
            "Rasa oke dan porsi sesuai, namun pengantaran terlambat sekitar 20-30 menit dari jadwal.",
            "Ayamnya gurih, hanya sambal di beberapa box kurang merata. Semoga makin konsisten.",
        ],
    },
    2: {
        "syawal": [
            "Pengantaran acara halal bihalal terlambat lebih dari 30 menit dan beberapa dus penyok.",
        ],
        "ramadan": [
            "Pengiriman paket buka bersama terlalu mepet maghrib dan nasi sudah agak dingin.",
        ],
        "regular": [
            "Ada kekurangan sendok di beberapa box dan pengantaran melewati jam yang disepakati.",
        ],
    },
}


def pick_event_date(rng: random.Random, start: dt.date, end: dt.date, is_syawal: bool) -> dt.date:
    days = [start + dt.timedelta(days=i) for i in range((end - start).days + 1)]
    dow_w = DOW_WEIGHTS_SYAWAL if is_syawal else DOW_WEIGHTS_DEFAULT
    weights = [dow_w[d.weekday()] for d in days]
    return rng.choices(days, weights=weights, k=1)[0]


def main() -> None:
    rng = random.Random(RANDOM_SEED)
    RAW_DIR.mkdir(parents=True, exist_ok=True)

    base_ts = iso_utc(dt.datetime(2026, 1, 1, 1, 0, 0))
    cust_ts = iso_utc(dt.datetime(2026, 1, 2, 2, 0, 0))

    # 1. customers.csv
    customers_rows = []
    for idx, (name, phone, addr, notes) in enumerate(CUSTOMERS_SPEC, start=1):
        customers_rows.append({
            "id": make_cuid("c", f"{idx:03d}"),
            "name": name,
            "phone": phone,
            "address": addr,
            "notes": notes,
            "isSynthetic": "true",
            "createdAt": cust_ts,
            "updatedAt": cust_ts,
        })
    customers_df = pd.DataFrame(customers_rows)
    cust_by_id = {r["id"]: r for r in customers_rows}
    cust_ids = [r["id"] for r in customers_rows]

    # 2. menus.csv
    menus_rows = []
    menu_slug_to_id: dict[str, str] = {}
    menu_meta: dict[str, dict] = {}
    menu_weights_list: list[float] = []
    for slug, name, category, price, desc, weight in MENUS_SPEC:
        mid = make_cuid("m", slug)
        menu_slug_to_id[slug] = mid
        menu_meta[mid] = {"slug": slug, "name": name, "category": category, "price": price}
        menu_weights_list.append(weight)
        menus_rows.append({
            "id": mid,
            "name": name,
            "category": category,
            "price": price,
            "description": desc,
            "isActive": "true",
            "createdAt": base_ts,
            "updatedAt": base_ts,
        })
    menus_df = pd.DataFrame(menus_rows)
    menu_ids = [r["id"] for r in menus_rows]

    # 3. ingredients.csv
    ingredients_rows = []
    ing_slug_to_id: dict[str, str] = {}
    for slug, name, base_unit, shop_unit, conv, notes in INGREDIENTS_SPEC:
        iid = make_cuid("g", slug)
        ing_slug_to_id[slug] = iid
        ingredients_rows.append({
            "id": iid,
            "name": name,
            "baseUnit": base_unit,
            "shoppingUnit": shop_unit,
            "conversionFactor": conv,
            "notes": notes,
            "createdAt": base_ts,
            "updatedAt": base_ts,
        })
    ingredients_df = pd.DataFrame(ingredients_rows)

    # 4. recipe_items.csv
    recipe_rows = []
    r_seq = 0
    for m_slug, ing_list in RECIPES_MAP.items():
        mid = menu_slug_to_id[m_slug]
        for i_slug, qty in ing_list:
            r_seq += 1
            recipe_rows.append({
                "id": make_cuid("r", f"{r_seq:03d}"),
                "menuId": mid,
                "ingredientId": ing_slug_to_id[i_slug],
                "quantityPerPortion": f"{qty:.2f}",
                "notes": "",
                "createdAt": base_ts,
                "updatedAt": base_ts,
            })
    recipe_items_df = pd.DataFrame(recipe_rows)

    # 5. Generate 125 realistic orders sorted chronologically
    plans = []
    for slot_name, start_d, end_d, count in SEASON_SLOTS:
        is_syawal = slot_name.startswith("syawal")
        is_ramadan = slot_name == "ramadan_bukber"
        for _ in range(count):
            ev_date = pick_event_date(rng, start_d, end_d, is_syawal)
            if is_syawal:
                lead_days = rng.randint(10, 28)
            elif is_ramadan:
                lead_days = rng.randint(7, 21)
            else:
                lead_days = rng.randint(5, 22)
            ord_date = max(dt.date(2026, 1, 2), ev_date - dt.timedelta(days=lead_days))
            ord_dt = dt.datetime.combine(ord_date, dt.time(rng.randint(1, 12), rng.randint(0, 59), rng.randint(0, 59)))
            plans.append({
                "slot": slot_name,
                "is_syawal": is_syawal,
                "is_ramadan": is_ramadan,
                "event_date": ev_date,
                "order_dt": ord_dt,
            })

    plans.sort(key=lambda x: (x["order_dt"], x["event_date"]))

    orders_rows = []
    order_items_rows = []
    invoices_rows = []
    payments_rows = []
    feedbacks_rows = []

    seen_business_keys: set[tuple] = set()
    item_seq = 0
    pay_seq = 0
    fb_seq = 0

    for idx, plan in enumerate(plans, start=1):
        ord_id = make_cuid("o", f"{idx:03d}")
        inv_id = make_cuid("v", f"{idx:03d}")
        ord_dt: dt.datetime = plan["order_dt"]
        ord_date = ord_dt.date()
        ev_date: dt.date = plan["event_date"]
        ord_num = f"ORD-{ord_date.strftime('%Y%m%d')}-{idx:03d}"
        inv_num = f"INV-{ord_date.strftime('%Y%m%d')}-{idx:03d}"

        if plan["is_ramadan"]:
            ev_time = rng.choice(["16:30", "17:00", "17:15", "17:30"])
            theme = "ramadan"
        elif plan["is_syawal"]:
            ev_time = rng.choice(["09:30", "10:00", "10:30", "11:00", "11:30", "12:00"])
            theme = "syawal"
        else:
            ev_time = rng.choice(["09:00", "09:30", "10:00", "11:00", "11:30", "12:00", "13:00"])
            theme = "regular"

        hh, mm = map(int, ev_time.split(":"))
        ev_dt_utc = dt.datetime.combine(ev_date, dt.time(max(0, hh - 7), mm, 0))
        due_dt_utc = dt.datetime.combine(ev_date - dt.timedelta(days=1), dt.time(16, 59, 59))

        for _attempt in range(30):
            cust_id = rng.choice(cust_ids)
            cust = cust_by_id[cust_id]
            cust_name = cust["name"]
            is_corp_or_inst = cust_name.startswith(("PT ", "CV ", "UD ", "Klinik", "RS ", "Dinas", "Yayasan", "Sekolah", "Puskesmas"))

            n_items = 2 if rng.random() < (0.58 if plan["is_syawal"] else 0.42) else 1
            chosen_menus: list[str] = []
            while len(chosen_menus) < n_items:
                m_cand = rng.choices(menu_ids, weights=menu_weights_list, k=1)[0]
                if m_cand not in chosen_menus:
                    chosen_menus.append(m_cand)

            if plan["is_syawal"]:
                base_total = rng.choices(
                    [100, 120, 150, 180, 200, 250, 300, 350, 400, 500],
                    weights=[4, 6, 12, 10, 18, 16, 14, 9, 8, 3],
                    k=1,
                )[0]
            elif is_corp_or_inst:
                base_total = rng.choices(
                    [80, 100, 120, 150, 200, 250, 300, 350],
                    weights=[8, 18, 14, 20, 18, 11, 7, 4],
                    k=1,
                )[0]
            else:
                base_total = rng.choices(
                    [50, 60, 75, 80, 100, 120, 150, 200],
                    weights=[10, 10, 12, 16, 22, 13, 11, 6],
                    k=1,
                )[0]

            if n_items == 1:
                portions_list = [base_total]
            else:
                first_share = rng.choice([0.5, 0.6, 0.65, 0.7])
                p1 = max(25, int(round((base_total * first_share) / 5.0) * 5))
                p2 = max(25, base_total - p1)
                portions_list = [p1, p2]

            total_portions = sum(portions_list)
            bkey = (ord_date.isoformat(), ev_date.isoformat(), cust_id, " | ".join(chosen_menus), total_portions)
            if bkey not in seen_business_keys:
                seen_business_keys.add(bkey)
                break

        total_amount = 0
        for mid, qty in zip(chosen_menus, portions_list):
            item_seq += 1
            u_price = menu_meta[mid]["price"]
            sub = qty * u_price
            total_amount += sub
            order_items_rows.append({
                "id": make_cuid("i", f"{item_seq:03d}"),
                "orderId": ord_id,
                "menuId": mid,
                "menuName": menu_meta[mid]["name"],
                "unitPrice": u_price,
                "portion": qty,
                "subtotal": sub,
                "notes": "",
                "createdAt": iso_utc(ord_dt),
                "updatedAt": iso_utc(ord_dt),
            })

        # Official OrderStatus enum: DELIVERED | CONFIRMED | CANCELLED
        is_cancelled = (idx % 14 == 2)  # 9 cancelled (~7.2%)
        is_late_nov = ev_date >= dt.date(2026, 11, 18)
        if is_cancelled:
            order_status = "CANCELLED"
        elif is_late_nov and rng.random() < 0.45:
            order_status = "CONFIRMED"
        else:
            order_status = "DELIVERED"

        # Invoice DP = 60% matching schema.prisma default(0.60) & minDpAmount = ceil(totalAmount * 0.60)
        min_dp_amount = int(math.ceil(total_amount * MIN_DP_PCT))

        paid_amount = 0
        last_activity_dt = ord_dt

        if is_cancelled:
            if rng.random() < 0.45:
                dp_dt = ord_dt + dt.timedelta(days=rng.randint(0, 2), hours=rng.randint(1, 5))
                if dp_dt.date() >= ev_date:
                    dp_dt = ord_dt + dt.timedelta(hours=2)
                pay_seq += 1
                payments_rows.append({
                    "id": make_cuid("p", f"{pay_seq:03d}"),
                    "invoiceId": inv_id,
                    "paymentType": "DOWN_PAYMENT",
                    "amount": min_dp_amount,
                    "method": rng.choices(PAYMENT_METHODS, weights=PAYMENT_METHOD_WEIGHTS, k=1)[0],
                    "paidAt": iso_utc(dp_dt),
                    "notes": "DP masuk sebelum pembatalan",
                    "receiptUrl": "",
                    "createdAt": iso_utc(dp_dt),
                    "updatedAt": iso_utc(dp_dt),
                })
                paid_amount = min_dp_amount
                last_activity_dt = dp_dt
                pay_status = "PARTIALLY_PAID"
            else:
                pay_status = "UNPAID"
        elif order_status == "CONFIRMED":
            # Active late-Nov confirmed orders: paid DP >= 60%, awaiting final settlement
            dp_dt = ord_dt + dt.timedelta(days=rng.randint(0, 2), hours=rng.randint(1, 5))
            pay_seq += 1
            payments_rows.append({
                "id": make_cuid("p", f"{pay_seq:03d}"),
                "invoiceId": inv_id,
                "paymentType": "DOWN_PAYMENT",
                "amount": min_dp_amount,
                "method": rng.choices(PAYMENT_METHODS, weights=PAYMENT_METHOD_WEIGHTS, k=1)[0],
                "paidAt": iso_utc(dp_dt),
                "notes": "DP minimal 60% konfirmasi jadwal",
                "receiptUrl": "",
                "createdAt": iso_utc(dp_dt),
                "updatedAt": iso_utc(dp_dt),
            })
            paid_amount = min_dp_amount
            last_activity_dt = dp_dt
            pay_status = "PARTIALLY_PAID"
        else:
            # DELIVERED orders: ~97% PAID, ~3% PARTIALLY_PAID (recent Nov invoice awaiting final transfer)
            if ev_date >= dt.date(2026, 11, 15) and rng.random() < 0.35:
                dp_dt = ord_dt + dt.timedelta(days=rng.randint(0, 2), hours=rng.randint(1, 4))
                pay_seq += 1
                payments_rows.append({
                    "id": make_cuid("p", f"{pay_seq:03d}"),
                    "invoiceId": inv_id,
                    "paymentType": "DOWN_PAYMENT",
                    "amount": min_dp_amount,
                    "method": rng.choices(PAYMENT_METHODS, weights=PAYMENT_METHOD_WEIGHTS, k=1)[0],
                    "paidAt": iso_utc(dp_dt),
                    "notes": "DP 60%, pelunasan menyusul",
                    "receiptUrl": "",
                    "createdAt": iso_utc(dp_dt),
                    "updatedAt": iso_utc(dp_dt),
                })
                paid_amount = min_dp_amount
                last_activity_dt = dp_dt
                pay_status = "PARTIALLY_PAID"
            else:
                pay_mode = rng.random()
                if pay_mode < 0.12:
                    # Direct full settlement (FINAL_PAYMENT)
                    lunas_dt = ord_dt + dt.timedelta(days=rng.randint(0, 3), hours=rng.randint(1, 5))
                    if lunas_dt.date() > ev_date:
                        lunas_dt = dt.datetime.combine(ev_date - dt.timedelta(days=1), dt.time(7, rng.randint(0, 59), 0))
                        if lunas_dt < ord_dt:
                            lunas_dt = ord_dt + dt.timedelta(hours=2)
                    pay_seq += 1
                    payments_rows.append({
                        "id": make_cuid("p", f"{pay_seq:03d}"),
                        "invoiceId": inv_id,
                        "paymentType": "FINAL_PAYMENT",
                        "amount": total_amount,
                        "method": rng.choices(PAYMENT_METHODS, weights=PAYMENT_METHOD_WEIGHTS, k=1)[0],
                        "paidAt": iso_utc(lunas_dt),
                        "notes": "Pelunasan langsung 100%",
                        "receiptUrl": "",
                        "createdAt": iso_utc(lunas_dt),
                        "updatedAt": iso_utc(lunas_dt),
                    })
                    paid_amount = total_amount
                    last_activity_dt = lunas_dt
                    pay_status = "PAID"
                else:
                    # DOWN_PAYMENT (>=60% usually, ~18% special 50% repeat customer approval) + FINAL_PAYMENT
                    dp_ratio = rng.choices([0.60, 0.70, 0.50], weights=[0.74, 0.08, 0.18], k=1)[0]
                    dp_amt = int(math.ceil(total_amount * dp_ratio))
                    dp_amt = max(1000, min(dp_amt, total_amount - 1000))
                    dp_delay = rng.randint(0, min(3, max(0, (ev_date - ord_date).days - 1)))
                    dp_dt = ord_dt + dt.timedelta(days=dp_delay, hours=rng.randint(1, 5))
                    if dp_dt.date() >= ev_date:
                        dp_dt = dt.datetime.combine(ev_date - dt.timedelta(days=1), dt.time(3, 0, 0))
                        if dp_dt < ord_dt:
                            dp_dt = ord_dt + dt.timedelta(hours=1)
                    pay_seq += 1
                    payments_rows.append({
                        "id": make_cuid("p", f"{pay_seq:03d}"),
                        "invoiceId": inv_id,
                        "paymentType": "DOWN_PAYMENT",
                        "amount": dp_amt,
                        "method": rng.choices(PAYMENT_METHODS, weights=PAYMENT_METHOD_WEIGHTS, k=1)[0],
                        "paidAt": iso_utc(dp_dt),
                        "notes": "Pembayaran uang muka (DP)",
                        "receiptUrl": "",
                        "createdAt": iso_utc(dp_dt),
                        "updatedAt": iso_utc(dp_dt),
                    })

                    remaining = total_amount - dp_amt
                    # Final payment timing vs dueDate (H-1): ~58% H-1 to H-3 (on-time), ~8% H-0, ~34% H+1..H+10 (late)
                    t_roll = rng.random()
                    if t_roll < 0.58:
                        fin_date = ev_date - dt.timedelta(days=rng.randint(1, 3))
                    elif t_roll < 0.66:
                        fin_date = ev_date
                    else:
                        fin_date = ev_date + dt.timedelta(days=rng.randint(1, 10))
                    fin_dt = dt.datetime.combine(fin_date, dt.time(rng.randint(2, 10), rng.randint(0, 59), rng.randint(0, 59)))
                    if fin_dt <= dp_dt:
                        fin_dt = dp_dt + dt.timedelta(hours=3)
                    pay_seq += 1
                    payments_rows.append({
                        "id": make_cuid("p", f"{pay_seq:03d}"),
                        "invoiceId": inv_id,
                        "paymentType": "FINAL_PAYMENT",
                        "amount": remaining,
                        "method": rng.choices(PAYMENT_METHODS, weights=PAYMENT_METHOD_WEIGHTS, k=1)[0],
                        "paidAt": iso_utc(fin_dt),
                        "notes": "Pelunasan sisa tagihan",
                        "receiptUrl": "",
                        "createdAt": iso_utc(fin_dt),
                        "updatedAt": iso_utc(fin_dt),
                    })
                    paid_amount = total_amount
                    last_activity_dt = fin_dt
                    pay_status = "PAID"

        orders_rows.append({
            "id": ord_id,
            "orderNumber": ord_num,
            "customerId": cust_id,
            "customerName": cust_name,
            "customerPhone": cust["phone"],
            "eventDate": iso_utc(ev_dt_utc),
            "eventTime": ev_time,
            "deliveryAddress": cust["address"],
            "notes": rng.choice(ORDER_NOTES_BY_SEASON[theme]),
            "status": order_status,
            "totalAmount": total_amount,
            "isSynthetic": "true",
            "createdAt": iso_utc(ord_dt),
            "updatedAt": iso_utc(max(ord_dt, last_activity_dt)),
        })

        invoices_rows.append({
            "id": inv_id,
            "invoiceNumber": inv_num,
            "orderId": ord_id,
            "totalAmount": total_amount,
            "minDpPercentage": f"{MIN_DP_PCT:.2f}",
            "minDpAmount": min_dp_amount,
            "paidAmount": paid_amount,
            "paymentStatus": pay_status,
            "issuedAt": iso_utc(ord_dt),
            "dueDate": iso_utc(due_dt_utc),
            "createdAt": iso_utc(ord_dt),
            "updatedAt": iso_utc(max(ord_dt, last_activity_dt)),
        })

        # Feedback (~88% of DELIVERED orders; strictly follows Feedback schema: createdAt only, includes sentiment)
        if order_status == "DELIVERED" and rng.random() < 0.88:
            fb_seq += 1
            rating = rng.choices([5, 4, 3, 2], weights=[0.50, 0.34, 0.12, 0.04], k=1)[0]
            sentiment = "positive" if rating >= 4 else "negative"
            comment = rng.choice(FEEDBACK_BY_RATING[rating][theme])
            fb_dt = dt.datetime.combine(
                ev_date + dt.timedelta(days=rng.randint(1, 4)),
                dt.time(rng.randint(2, 13), rng.randint(0, 59), rng.randint(0, 59)),
            )
            feedbacks_rows.append({
                "id": make_cuid("f", f"{fb_seq:03d}"),
                "orderId": ord_id,
                "customerName": cust_name,
                "rating": rating,
                "comment": comment,
                "sentiment": sentiment,
                "isSynthetic": "true",
                "createdAt": iso_utc(fb_dt),
            })

    raw_tables = {
        "customers.csv": customers_df,
        "menus.csv": menus_df,
        "ingredients.csv": ingredients_df,
        "recipe_items.csv": recipe_items_df,
        "orders.csv": pd.DataFrame(orders_rows),
        "order_items.csv": pd.DataFrame(order_items_rows),
        "invoices.csv": pd.DataFrame(invoices_rows),
        "payments.csv": pd.DataFrame(payments_rows),
        "feedbacks.csv": pd.DataFrame(feedbacks_rows),
    }

    for fname, df in raw_tables.items():
        df.to_csv(RAW_DIR / fname, index=False, lineterminator="\n")

    orders_df = raw_tables["orders.csv"]
    syawal_mask = (orders_df["eventDate"].str[:10] >= "2026-03-27") & (orders_df["eventDate"].str[:10] <= "2026-04-19")
    print(f"Generated 9 Prisma/FS-02-compliant raw CSV tables in {RAW_DIR} (seed={RANDOM_SEED}):")
    for fname, df in raw_tables.items():
        print(f"  - {fname:18s}: {len(df):4d} rows x {df.shape[1]:2d} cols | cols={list(df.columns)}")
    print(f"Event date range : {orders_df['eventDate'].str[:10].min()} to {orders_df['eventDate'].str[:10].max()}")
    print(f"Order date range : {orders_df['createdAt'].str[:10].min()} to {orders_df['createdAt'].str[:10].max()}")
    print(f"Syawal peak (27 Mar - 19 Apr 2026): {int(syawal_mask.sum())} / {len(orders_df)} orders ({syawal_mask.mean() * 100:.1f}%)")


if __name__ == "__main__":
    main()
