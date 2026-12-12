"""Generator data sintetis deterministik untuk DS-03 — Catering Si Kembar."""

import csv
import os
import random
from datetime import date, timedelta

SEED = 42
TRAIN_RATIO = 0.8
N_ORDERS = 400
N_RELEVANCE = 600
N_SENTIMENT = 600
DATE_START = date(2025, 1, 1)
DATE_END = date(2026, 12, 31)

OUTPUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)))

MENUS = [
    ("MNU-001", "Paket Nasi Box Ayam Bakar Madu", 28000, "ayam"),
    ("MNU-002", "Paket Nasi Box Ayam Goreng Lengkuas", 26000, "ayam"),
    ("MNU-003", "Paket Nasi Box Rendang Daging Sapi", 36000, "daging"),
    ("MNU-004", "Paket Nasi Box Empal Gepuk Spesial", 35000, "daging"),
    ("MNU-005", "Paket Nasi Box Ikan Kakap Asam Manis", 30000, "ikan"),
    ("MNU-006", "Paket Nasi Box Telur Balado Hemat", 19000, "vegetarian"),
    ("MNU-007", "Paket Nasi Kuning Komplit", 29000, "nasi_spesial"),
    ("MNU-008", "Paket Nasi Uduk Ayam Kremes", 27000, "nasi_spesial"),
    ("MNU-009", "Paket Nasi Box Rawon Daging Sapi", 34000, "daging"),
    ("MNU-010", "Paket Nasi Box Soto Ayam Lamongan", 25000, "ayam"),
]

MENU_BY_ID = {m[0]: m for m in MENUS}

ADDONS = [
    ("Air Mineral Botol 600 ml", 4000),
    ("Air Mineral Gelas 220 ml", 2500),
    ("Teh Kotak 200 ml", 3000),
    ("Puding Cup Mini", 5000),
    ("Salak Pondoh @2 buah", 8000),
    ("Jeruk Mandarin", 6000),
    ("Pisang Ambon", 7000),
    ("Kerupuk Udang Tambahan", 3000),
    ("Tempe Mendoan", 6000),
    ("Sambal Terasi Cup", 4000),
]

CUSTOMER_CATEGORIES = [
    "Tidak Tercatat",
    "Perusahaan Swasta",
    "Instansi Pemerintahan",
    "Sekolah / Yayasan",
    "Rumah Ibadah",
    "Komunitas Sosial",
    "Acara Keluarga",
]

KELURAHAN_BY_KECAMATAN = {


def _rand_date(start: date, end: date) -> date:
    delta = (end - start).days
    return start + timedelta(days=rng.randint(0, delta))


def _is_weekend(d: date) -> bool:
    return d.weekday() >= 5


def _is_in_period(d: date, periods) -> bool:
    return any(start <= d <= end for start, end in periods)


def _seasonal_multiplier(d: date) -> float:
    """Faktor pengali pola musiman/hari kerja vs akhir pekan."""
    m = 1.0
    if _is_weekend(d):
        m *= 1.35
    if _is_in_period(d, RAMADAN_PERIODS):
        m *= 1.45
    if _is_in_period(d, EID_PERIODS):
        m *= 1.75
    if d.day >= 25:
        m *= 1.2
    return m


def _generate_customer_id(idx: int) -> str:
    return f"SYN-CUST-{idx:04d}"


def _random_customer(idx: int):
    cust_id = _generate_customer_id(idx)
    category = rng.choice(CUSTOMER_CATEGORIES)
    kecamatan = rng.choice(KECAMATAN_LIST)
    kelurahan = rng.choice(KELURAHAN_BY_KECAMATAN[kecamatan])
    return cust_id, category, kelurahan, kecamatan, CITY



def generate_synthetic_orders(n: int) -> list[dict]:
    """Hasilkan daftar pesanan sintetis dengan pola musiman & runtun waktu."""
    rows = []
    for i in range(1, n + 1):
        order_date = _rand_date(DATE_START, DATE_END)
        mult = _seasonal_multiplier(order_date)

        if rng.random() > mult / 3.0:
            continue

        cust_id, category, kelurahan, kecamatan, city = _random_customer(i)
        menu_id, menu_name, price, menu_group = _random_menu()

        base_portions = rng.randint(15, 120)
        portions = int(base_portions * mult)
        portions = min(max(portions, 15), 400)

        item_count = rng.choice([1, 1, 1, 2, 2, 3])
        unit = "box"

        total_price = portions * price
        addons_subtotal, addons_note = _random_addons()
        gross_total_price = total_price + addons_subtotal

        order_status = rng.choice(ORDER_STATUSES)
        if order_status == "CANCELLED":
            payment_status = "UNPAID"
        else:
            payment_status = rng.choice(PAYMENT_STATUSES)

        lead_days = rng.randint(3, 14)
        event_date = order_date + timedelta(days=lead_days)
        is_event_date_missing = rng.random() < 0.05

        notes_pool = [
            "Level pedas sedang untuk peserta umum",
            "Tanpa MSG berlebih",
            "Pengiriman pagi pukul 07.30 WIB",
            "Pengiriman siang pukul 11.30 WIB",
            "Pesanan rutin rapat bulanan",
            "Mohon kotak diberi stiker acara",
            "Sambal dipisah di cup kecil",
            "Kirim ke pos satpam gedung utama",
            "Hubungi PIC sebelum tiba",
        ]
        order_note = rng.choice(notes_pool) if rng.random() < 0.6 else ""

        order_ref_id = f"SYN-ORD-{i:04d}"
        split = "train" if order_date <= date(2026, 6, 30) else "test"

        rows.append({
            "order_ref_id": order_ref_id,
            "order_date": order_date.isoformat(),


LOKASI_WA = ["Dago", "Lembang", "Cimahi", "Padalarang", "Jatinangor", "gedung dinas", "gedung kantor"]
HARI_WA = ["senin", "selasa", "rabu", "kamis", "jumat", "sabtu", "minggu"]
TGL_WA = ["15", "20", "25", "30", "5", "10", "12", "18", "22", "28"]


def _fill_relevant(tpl: str) -> str:
    s = tpl
    s = s.replace("{n}", str(rng.randint(20, 300)))
    s = s.replace("{j}", str(rng.randint(6, 11)))
    s = s.replace("{lok}", rng.choice(LOKASI_WA))
    s = s.replace("{hari}", rng.choice(HARI_WA))
    s = s.replace("{tgl}", rng.choice(TGL_WA))
    if rng.random() < 0.15:
        s = s.replace("min", "mn")
    if rng.random() < 0.10:
        s = s.replace("apa", "apa aja")
    if rng.random() < 0.10:
        s = s.replace("yg", "yang")
    return s
            "event_date": event_date.isoformat() if not is_event_date_missing else "",
            "is_event_date_missing": str(is_event_date_missing),
            "customer_id": cust_id,
            "customer_category": category,
RELEVANT_TEMPLATES = [
    "halo min blh tny paket nasi box ayam bakar utk {n} org ya",
    "min apa bs antar nasi box jam {j} pagi ke {lok} bbrp hari lg",
    "dp katering brp persen ya min apa bs transfer via bca",
    "klo mau order tumpeng mini {n} porsi minimal hrg brp per box",
    "sy mau pesen snack box {n} kotak utk seminar kampus {hari} bsk",
    "min menu sop kimlo apa bs diganti soto bandung di prasmanan",
    "klo pesen tumpeng karakter ultah anak minimal brp porsi ya",
    "blh minta tester makanan katering dl gak sblm fiks pesen",
    "min porsi nasi tumpeng nya apa nampung buat org dewasa kenyang",
    "klo rubah jumlah pesanan h-2 sblm acara msh blh gak ya",
    "halo min catering si kembar hari minggu ttp buka delivery kan",
    "blh minta katalog foto paket prasmanan dekorasi sunda min",
    "klo mau sewa gubukan siomay aja {n} porsi bs gak min",
    "hrg paket nasi liwet komplit brp ya kl buat {n} porsi",
    "min ada paket snack box isi lemper pastel sm bolu gak brp hrgnya",
    "mhn info batas akhir bayar dp katering biar tgl gak diambil org",
    "mhn info menu ayam lengkuas sm rendang apa ada di paket hemat",
    "min mau tny apa sewa alat makan prasmanan udh free biaya cuci",
    "brp biaya ongkir kirim catering nasi box ke cimahi min",
    "min alamat dapur katering nya di mana mau mampir liat menu",
    "brp no wa kurir katering yg anter nasi box ke gedung dinas",
    "sy mau tny paket prasmanan buat acara lamaran tgl {tgl} bs gak",
    "Apakah ada paket prasmanan buka puasa bersama?",
    "Berapa kisaran harga nasi box lauk rendang sapi untuk makan siang?",
    "Bisa bayar uang muka katering sebesar 60 persen via internet banking?",
    "Apakah ada variasi menu ikan gurame asam manis di paket prasmanan?",
    "Berapa minimal pemesanan nasi box untuk wilayah pengantaran Bandung kota?",
    "Apakah Catering Si Kembar memiliki sertifikat halal resmi dari BPJPH Kemenag?",
    "Berapa persen potongan pph 23 yang dipotong dari tagihan katering?",
    "Kami butuh nasi box isi rendang daging dan perkedel untuk 80 orang.",
    "Apakah pengantaran catering nasi box tersedia di hari libur nasional?",
    "Apakah ada jaminan uang kembali jika pesanan katering tidak sesuai kesepakatan?",
    "Bisa cetak kwitansi fisik dengan stempel basah Catering Si Kembar?",
    "Apakah jadwal pengantaran nasi box bisa dijadwalkan setiap hari kerja?",
    "Apakah pelayan katering prasmanan mengenakan seragam rapi dan sopan?",
    "Berapa biaya paket prasmanan syukuran wisuda untuk 50 porsi?",
    "Apakah bukti potong pajak PPh pasal 23 bisa kami serahkan bulan depan?",
    "Apakah invoice pesanan katering bisa mencantumkan nomor PO pengadaan kantor?",
    "Kami mau paket prasmanan gathering alumni 100 pax menu nusantara.",
    "Apakah pengantaran nasi box untuk acara car free day bisa masuk area pagi hari?",
    "Bagaimana prosedur pembatalan tiket pesawat terbang domestik agar dapat refund?",
    "Kapan batas waktu konfirmasi perubahan alamat pengiriman katering?",
    "mhn info pricelist katering nasi box hemat buat rapat kantor dong",
    "min invoice katering nya tlg di email kuitansi kantor ya",
    "Berapa minimal order paket prasmanan luar kota seperti Cimahi?",
    "Bagaimana SOP kebersihan pengolahan makanan dan sanitasi dapur katering?",
    "Apakah ada biaya minimum transaksi untuk pesan catering makan siang?",
    "Berapa hari lead time minimal untuk pemesanan katering prasmanan 200 pax?",
    "klo mau nambah porsi prasmanan pas hari h msh bs dilayani gak min",
    "Tampilkan rincian pesanan katering ORD-202611-0077 beserta catatan alergi.",
    "Bagaimana mekanisme pengajuan rancangan undang-undang dalam sidang paripurna DPR?",
    "Tolong buatkan sinopsis film drama petualangan fiksi ilmiah luar angkasa.",
    "Berapa biaya tambahan untuk kemasan nasi box custom sablon logo kantor?",
    "Tolong rekomendasi paket nasi box budget 25 ribu dengan lauk ayam goreng.",
OUT_OF_DOMAIN_TEMPLATES = [
    "Bagaimana prosedur menutup kartu kredit perbankan tanpa dikenakan denda tahunan?",
    "Apakah tren harga saham bursa efek sedang menunjukkan kenaikan grafik perdagangan?",
    "Apa arti majas personifikasi dan metafora dalam sebuah karya sastra puisi?",
    "Bagaimana pembagian kewenangan antara pemerintah pusat dan pemerintah daerah otonom?",
    "Paket kursus intensif persiapan ujian TOEFL di lembaga bahasa biayanya berapa?",
    "Jadwal keberangkatan kereta api cepat Whoosh stasiun Halim sore ini jam berapa?",
    "Berapa skor akhir pertandingan final turnamen bulutangkis All England kemarin malam?",
    "Bagaimana prakiraan cuaca ekstrim di wilayah Jabodetabek selama sepekan ke depan?",
    "Siapa menteri koordinator bidang perekonomian yang dilantik presiden kabinet baru?",
    "Berapa kadar kolesterol total yang dianjurkan dalam hasil pemeriksaan darah?",
    "Bagaimana teknik servis smash menukik yang efektif pada permainan bola voli?",
    "Berapa luas permukaan dan volume bola jika diketahui jari-jari sepuluh centimeter?",
    "Siapa pemain sepak bola peraih penghargaan Ballon d'Or terbanyak sepanjang sejarah?",
    "Berapa tinggi puncak gunung Everest di pegunungan Himalaya dari permukaan laut?",
    "Bagaimana cara membatalkan langganan aplikasi streaming musik di ponsel pintar?",
    "Bagaimana cara setup CI CD pipeline menggunakan GitHub Actions untuk deploy aplikasi?",
    "Berapa estimasi biaya servis motor matic berkala di bengkel resmi?",
    "Bagaimana cara membuat fungsi asynchronous di JavaScript dengan async await?",
    "Apakah ada paket tour wisata liburan ke Jepang lima hari empat malam?",
    "Kapan jadwal balapan Formula 1 Grand Prix Monaco berlangsung akhir pekan ini?",
    "Siapa atlet renang gaya bebas yang memecahkan rekor dunia di olimpiade musim panas?",
    "Berapa harga sewa kamar apartemen studio bulanan di kawasan Jakarta Selatan?",
    "Siapakah pahlawan nasional dari Maluku yang memimpin perlawanan benteng Duurstede?",
    "Berapa jumlah anggota Dewan Perwakilan Rakyat Republik Indonesia periode sekarang?",
    "Apa perbedaan tema cerita pendek cerpen dengan novel fiksi bertema romansa?",
    "Bagaimana sejarah transisi pemerintahan orde lama menuju orde baru di Indonesia?",
    "Bagaimana mekanisme replikasi rantai DNA pada inti sel eukariotik?",
    "Apa fungsi smart contract pada jaringan blockchain Ethereum dalam ekosistem DeFi?",
    "Apa dampak kenaikan tarif pajak pertambahan nilai terhadap daya beli masyarakat?",
    "Bagaimana tata cara penjadwalan test food menu katering sebelum pernikahan?",
    "Apakah jadwal penerbangan pesawat carter sedang mengalami penundaan jadwal minggu ini?",
    "Bagaimana pergerakan nilai tukar rupiah terhadap dollar di pasar spot valuta asing?",
    "Kapan jadwal praktek dokter spesialis anak di rumah sakit Hermina pasteur?",
    "Apa saja gejala klinis demam berdarah dengue akibat gigitan nyamuk Aedes aegypti?",
    "Kapan candi Borobudur diperkirakan selesai dibangun pada masa dinasti Syailendra?",
    "Bagaimana mengatasi error CORS origin saat fetching API dari browser?",
    "Berapa estimasi harga beli rumah cluster subsidi di kawasan pinggiran kota?",
    "Siapa tokoh penjelajah samudera asal Portugis yang pertama kali mendarat di Malaka?",
    "Bagaimana indeks kualitas udara dan konsentrasi partikel PM2.5 di kota metropolitan?",
    "Bagaimana proses penghitungan suara pemilu legislatif dengan metode Sainte-Lague?",
    "Berapa tarif ongkir kirim paket kilat dokumen satu hari sampai antar kota?",
    "Apakah jadwal penerbangan maskapai Garuda ke Bali besok pagi tepat waktu?",
    "Mau pesan kamar kost putri dekat kampus perguruan tinggi negeri untuk semester baru.",
    "Bagaimana cara menghitung determinan dan invers matriks ordo tiga kali tiga?",
    "Bagaimana cara pesan tiket kapal feri penyeberangan pelabuhan Merak secara daring?",
    "Berapa perkiraan total biaya katering nasi box untuk workshop 3 hari?",
    "Berapa estimasi biaya makan siang prasmanan 80 staf kantor sebulan?",
    "Apakah tim katering menyediakan tempat sampah dan kantong plastik di lokasi?",
]


def generate_relevance_data(n: int) -> list[dict]:
    """Hasilkan data relevansi 2 kelas, seimbang antara relevant & out_of_domain."""
    half = n // 2
    rows = []
    for i in range(1, half + 1):
        text = _fill_relevant(rng.choice(RELEVANT_TEMPLATES))
        rows.append({
            "id": f"rel_syn_{i:04d}",
            "text": text,
            "label": "relevant",
            "category": "catering_umum",
            "is_synthetic": "True",
            "split": "",
        })
    for i in range(1, half + 1):
        text = rng.choice(OUT_OF_DOMAIN_TEMPLATES)
        rows.append({
            "id": f"ood_syn_{i:04d}",
            "text": text,
            "label": "out_of_domain",
            "category": "non_catering",
            "is_synthetic": "True",
            "split": "",
        })
    rng.shuffle(rows)
    return _stratified_split(rows, "label")
    "Bagaimana syarat pengajuan term of payment 14 hari untuk instansi BUMN?",
    "Bisa minta invoice resmi dan kwitansi bermaterai untuk klaim kantor?",
    "klo pesen tumpeng karakter ultah anak minimal brp porsi ya",
    "Bisa berikan contoh query SQL join dan group by pada database PostgreSQL?",
    "Berapa harga paket prasmanan mewah lauk lidah sapi dan sup iga?",
    "Apakah semua menu makanan di Catering Si Kembar dijamin 100 persen halal?",
    "blh minta tester makanan katering dl gak sblm fiks pesen",
POSITIVE_PHRASES = [
    "rasa enak dan memuaskan",
    "bumnya mantap dan bikin nagih",
    "pengantaran tepat waktu",
    "makanan masih hangat",
    "pelayanan sangat ramah",
    "harga sesuai kualitas",
    "kemasan rapi dan tertata",
    "allhamdulillah acara sukses",
    "tamu undangan semua memuji",
    "porsi pas kenyang",
    "bumbu meresap sempurna",
    "kualitas bumbu luar biasa",
    "higienis dan bersih",
    "cocok untuk acara resmi",
    "pastı pesan lagi",
    "recommended untuk keluarga",
    "cinta rasa nusantara",
    "tidak terlalu berlebihan tapi enak",
    "ayam empuk dan gurih",
    "nasi pulen wangi",
]

NEGATIVE_PHRASES = [
    "pengantaran terlambat hampir satu jam",
    "kurir lambat dan tidak ramah",
    "nasinya keras dan dingin",
    "lauk terlalu asin",
    "pelayanan sangat buruk dan tidak profesional",
    "kualitasnya sangat parah dan tidak layak santap",
    "panitia sangat malu kepada para tamu undangan",
    "tidak ada itikad baik dari pihak catering",
    "sangat mengecewakan kami tidak akan order lagi",
    "kemasan dus makanan banyak yang rusak penyok",
    "kuah sayur tumpah ke mana mana",
    "porsi sangat sedikit dan pelit",
    "membuat acara kantor jadi kacau dan berantakan",
    "tidak akan order lagi di catering ini",
    "sangat tidak recommended pelayanan mengecewakan",
    "terlalu mahal untuk kualitas yang diberikan",
    "makanan tiba dalam kondisi dingin",
    "sambal terlalu pedas tanpa keterangan",
    "nasi kurang pulen",
    "tidak ada pilihan menu vegetarian",
]

POSITIVE_TEMPLATES = [
    "{makanan}, {frase}.",
    "{makanan}. {frase}, sangat recommended untuk acara resmi maupun keluarga.",
    "Seluruh tamu acara memuji {makanan}. {frase}.",
    "Kami sekeluarga sangat puas dengan {makanan}. {frase}.",
    "{makanan}, {frase} dan harga sangat sepadan dengan rasa yang sangat lezat.",
    "{makanan}. {frase}, selalu jadi langganan andalan kami.",
    "Alhamdulillah acara syukuran sukses berkat {makanan}. {frase}.",
]

NEGATIVE_TEMPLATES = [
    "{makanan}, {frase}.",
    "{makanan}. {frase}, sangat kecewa dan kapok pesan di catering ini.",
    "{frase}. {makanan} pun jadi tidak enak dikonsumsi.",
    "Pesanan {makanan} tetapi {frase}.",
    "{makanan}. {frase}, tidak akan order lagi di catering ini.",
]

MAKANAN_POS = [
    "Nasi liwet sunda wangi pulen sedap, lauk ayam bakar sangat enak",
    "Rendang daging sapi sangat empuk gurih, bumbu rempah kelapa medok",
    "Ayam goreng lengkuas renyah gurih lezat, sambal terasi mantap",
    "Sayur asem segar kuah segar sedap, kacang panjang kriuk nikmat",
    "Nasi tumpeng syukuran tampilan cantik menawan, rasa gurih juara",


def _fill_sentiment(tpl: str, frase: str, makanan: str) -> str:
    s = tpl.replace("{frase}", frase).replace("{makanan}", makanan)
    if rng.random() < 0.12:
        s = s.replace("min", "mn")
    if rng.random() < 0.08:
        s = s.replace("yg", "yang")
    if rng.random() < 0.08:
        s = s.replace("gak", "ga")
    return s


def generate_sentiment_data(n: int) -> list[dict]:
    """Hasilkan data sentimen 2 kelas, seimbang antara positive & negative."""
    half = n // 2
    rows = []
    for i in range(1, half + 1):
        tpl = rng.choice(POSITIVE_TEMPLATES)
        frase = rng.choice(POSITIVE_PHRASES)
        makanan = rng.choice(MAKANAN_POS)
        text = _fill_sentiment(tpl, frase, makanan)
        rows.append({
            "id": f"rev_pos_{i:04d}",
            "text": text,
            "sentiment": "positive",
            "category": "rasa_bumbu",
            "is_synthetic": "True",
            "split": "",
        })
    for i in range(1, half + 1):
        tpl = rng.choice(NEGATIVE_TEMPLATES)
        frase = rng.choice(NEGATIVE_PHRASES)
        makanan = rng.choice(MAKANAN_NEG)
        text = _fill_sentiment(tpl, frase, makanan)
        rows.append({
            "id": f"rev_neg_{i:04d}",
            "text": text,
            "sentiment": "negative",
            "category": "kualitas_keluhan",
            "is_synthetic": "True",
            "split": "",
        })
    rng.shuffle(rows)
    return _stratified_split(rows, "sentiment")
    "Paket prasmanan kantor sangat higienis halal, variasi lauk melimpah",
    "Snack box seminar kue manis gurih fresh, pastel dan lemper empuk",
    "Nasi box ayam kecap daging empuk bumbu meresap, porsi mengenyangkan pas",
    "Soto ayam kuah bening segar gurih berempah, jeruk nipis wangi sedap",
    "Nasi kuning komplit gurih wangi pandan, lauk perkedel dan serundeng",
    "Ayam bakar madu manis gurih meresap tulang, lalapan segar bersih",
    "Dendeng batokok balado renyah gurih mantap, cabai merah segar nikmat",
    "Ikan gurame bakar tidak bau tanah gurih, bumbu kecap pedas nikmat",
    "Lontong opor ayam kuah santan kental gurih, sambal goreng ati sedap",
    "Nasi kebuli kambing rempah harum kaya rasa, daging empuk tanpa bau",


def _stratified_split(rows: list[dict], label_col: str) -> list[dict]:
    """Split stratified 80:20 per kelas, pastikan tidak ada overlap train/test."""
    by_label = {}
    for r in rows:
        by_label.setdefault(r[label_col], []).append(r)

    train_rows = []
    test_rows = []
    for label, items in by_label.items():
        rng.shuffle(items)
        cut = int(len(items) * TRAIN_RATIO)
        for item in items[:cut]:
            item["split"] = "train"
            train_rows.append(item)
        for item in items[cut:]:
            item["split"] = "test"
            test_rows.append(item)

    rng.shuffle(train_rows)
    rng.shuffle(test_rows)
    return train_rows + test_rows


def write_csv(path: str, fieldnames: list[str], rows: list[dict]):
    with open(path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow(row)


FIELDNAMES_ORDERS = [
    "order_ref_id", "order_date", "event_date", "is_event_date_missing",
    "customer_id", "customer_category", "kelurahan", "kecamatan", "city",
    "menu_id", "menu_name", "menu_group", "item_count", "portions", "unit",
    "unit_price", "total_price", "addons_subtotal", "gross_total_price",
    "payment_status", "order_status", "order_note", "addons_note",
    "is_synthetic", "split",
]

FIELDNAMES_RELEVANCE = ["id", "text", "label", "category", "is_synthetic", "split"]
FIELDNAMES_SENTIMENT = ["id", "text", "sentiment", "category", "is_synthetic", "split"]
]

MAKANAN_NEG = [
    "Nasi box ayam bakar nasinya keras dan dingin, lauk ayamnya juga terlalu asin",
    "Pengantaran catering terlambat hampir satu jam, kurir lambat dan tidak ramah",
    "Jumlah pesanan prasmanan kurang banyak dari nota, porsi sangat sedikit dan pelit",
def main():
    os.makedirs(OUTPUT_DIR, exist_ok=True)

    # 1. Synthetic orders history (chronological split)
    orders = generate_synthetic_orders(N_ORDERS)
    write_csv(
        os.path.join(OUTPUT_DIR, "synthetic_orders_history.csv"),
        FIELDNAMES_ORDERS,
        orders,
    )

    # 2. Relevance (stratified split)
    relevance_rows = generate_relevance_data(N_RELEVANCE)
    train_rel = [r for r in relevance_rows if r["split"] == "train"]
    test_rel = [r for r in relevance_rows if r["split"] == "test"]
    write_csv(
        os.path.join(OUTPUT_DIR, "train_relevance.csv"),
        FIELDNAMES_RELEVANCE,
        train_rel,
    )
    write_csv(
        os.path.join(OUTPUT_DIR, "test_relevance.csv"),
        FIELDNAMES_RELEVANCE,
        test_rel,
    )
    # ============================================================================
    # VERIFIKASI OTOMATIS (assert)
    # ============================================================================
    def _assert_synthetic_true(rows, name):
        for r in rows:
            assert str(r.get("is_synthetic")).strip().lower() == "true", (
                f"{name}: baris {r.get('id', r.get('order_ref_id'))} "
                "tidak memiliki is_synthetic = True"
            )

    def _assert_no_null_required(rows, required, name):
        for r in rows:
            for col in required:
                assert r.get(col) not in (None, ""), (
                    f"{name}: kolom wajib '{col}' kosong pada baris {r.get('id', r.get('order_ref_id'))}"
                )

    def _assert_no_overlap(train_rows, test_rows, id_col, text_col, name):
        train_ids = {r[id_col] for r in train_rows}
        test_ids = {r[id_col] for r in test_rows}
        assert not (train_ids & test_ids), (
            f"{name}: terdapat ID overlap antara train dan test: {train_ids & test_ids}"
        )
        train_texts = {r[text_col] for r in train_rows}
        test_texts = {r[text_col] for r in test_rows}
        assert not (train_texts & test_texts), (
            f"{name}: terdapat teks overlap antara train dan test"
        )

    # Orders verification
    _assert_synthetic_true(orders, "synthetic_orders_history")
    _assert_no_null_required(
        orders,
        ["order_ref_id", "order_date", "menu_id", "portions", "is_synthetic"],
        "synthetic_orders_history",
    )
    for r in orders:
        assert r["is_synthetic"] == "True"
        assert int(r["portions"]) > 0
        assert int(r["total_price"]) >= 0
        assert int(r["gross_total_price"]) >= int(r["total_price"])
        assert r["order_status"] in ORDER_STATUSES
        assert r["payment_status"] in PAYMENT_STATUSES
        assert r["menu_id"] in MENU_BY_ID

    # Relevance verification
    _assert_synthetic_true(train_rel + test_rel, "relevance")
    _assert_no_null_required(
        train_rel + test_rel,
        ["id", "text", "label", "is_synthetic", "split"],
        "relevance",
    )
    for r in train_rel + test_rel:
        assert r["label"] in ("relevant", "out_of_domain"), f"label invalid: {r['label']}"
        assert r["split"] in ("train", "test")
    _assert_no_overlap(train_rel, test_rel, "id", "text", "relevance")

    # Sentiment verification
    _assert_synthetic_true(train_sent + test_sent, "sentiment")
    _assert_no_null_required(
        train_sent + test_sent,
        ["id", "text", "sentiment", "is_synthetic", "split"],
        "sentiment",
    )
    for r in train_sent + test_sent:
        assert r["sentiment"] in ("positive", "negative"), f"sentiment invalid: {r['sentiment']}"
        assert r["split"] in ("train", "test")
    _assert_no_overlap(train_sent, test_sent, "id", "text", "sentiment")

    # Cross-dataset leakage check
    rel_texts = {r["text"] for r in train_rel + test_rel}
    sent_texts = {r["text"] for r in train_sent + test_sent}
    assert not (rel_texts & sent_texts), "terdapat teks overlap antara dataset relevansi dan sentimen"

    print("[OK] Semua file sintetis berhasil dibuat dan lolos verifikasi assert.")
    print(f"  - synthetic_orders_history.csv : {len(orders)} baris")
    print(f"  - train_relevance.csv          : {len(train_rel)} baris")
    print(f"  - test_relevance.csv           : {len(test_rel)} baris")
    print(f"  - train_sentiment.csv          : {len(train_sent)} baris")
    print(f"  - test_sentiment.csv           : {len(test_sent)} baris")
    print(f"  - is_synthetic = True          : 100% semua baris")
    print(f"  - Zero leakage train/test      : terverifikasi")


if __name__ == "__main__":
    main()

    # 3. Sentiment (stratified split)
    sentiment_rows = generate_sentiment_data(N_SENTIMENT)
    train_sent = [r for r in sentiment_rows if r["split"] == "train"]
    test_sent = [r for r in sentiment_rows if r["split"] == "test"]
    write_csv(
        os.path.join(OUTPUT_DIR, "train_sentiment.csv"),
        FIELDNAMES_SENTIMENT,
        train_sent,
    )
    write_csv(
        os.path.join(OUTPUT_DIR, "test_sentiment.csv"),
        FIELDNAMES_SENTIMENT,
        test_sent,
    )
    "Kemasan dus makanan banyak yang rusak penyok, kuah sayur tumpah ke mana mana",
]
    "Tolong info daftar menu prasmanan khas sunda untuk hajatan keluarga.",
    "Apakah ada paket tumpeng nasi uduk komplit dengan telur balado?",
    "Tolong kirimkan katalog paket nasi box reguler dan VIP Catering Si Kembar.",
    "Apakah paket prasmanan seminar sudah termasuk air mineral galon dan dispenser?",
    "Kami perlu nasi box 200 porsi lauk ayam bakar kecap dan oseng buncis.",
    "Cek jadwal masak dapur untuk katering syukuran 200 porsi lusa pagi.",
    "Apakah ada paket prasmanan akad nikah lengkap dengan gubukan soto?",
    "Berapa harga paket sarapan bubur ayam katering untuk 100 porsi?",
    "Bisa request makanan katering tanpa bahan pengawet dan micin berlebih?",
    "Bagaimana mekanisme transaksi obligasi negara ritel ORI bagi investor perorangan?",
    "Bisa request bumbu sambal dipisah agar anak-anak bisa makan lauknya?",
    "Apakah ada diskon potongan harga untuk pelanggan langganan mingguan?",
    "Bagaimana cara pesan tiket kapal feri penyeberangan pelabuhan Merak secara daring?",
    "Berapa perkiraan total biaya katering nasi box untuk workshop 3 hari?",
    "Berapa estimasi biaya makan siang prasmanan 80 staf kantor sebulan?",
    "Apakah tim katering menyediakan tempat sampah dan kantong plastik di lokasi?",
    "Bisa sediakan paket gubukan siomay bandung dan bakso malang?",
    "Berapa biaya tambahan bila memesan nasi box dengan wadah bento sekat?",
]
            "kelurahan": kelurahan,
            "kecamatan": kecamatan,
            "city": city,
            "menu_id": menu_id,
            "menu_name": menu_name,
            "menu_group": menu_group,
            "item_count": item_count,
            "portions": portions,
            "unit": unit,
            "unit_price": price,
            "total_price": total_price,
            "addons_subtotal": addons_subtotal,
            "gross_total_price": gross_total_price,
            "payment_status": payment_status,
            "order_status": order_status,
            "order_note": order_note,
            "addons_note": addons_note,
            "is_synthetic": "True",
            "split": split,
        })
    rows.sort(key=lambda r: r["order_date"])
    return rows

def _random_menu():
    return rng.choice(MENUS)


def _random_addons():
    """Hasilkan add-ons acak (0-2 item), kembalikan (subtotal, catatan)."""
    n = rng.choice([0, 0, 0, 1, 1, 2])
    chosen = rng.sample(ADDONS, n) if n else []
    subtotal = 0
    notes = []
    for name, price in chosen:
        qty = rng.randint(1, 5)
        subtotal += price * qty
        notes.append(f"{name} @{qty}")
    return subtotal, "; ".join(notes)
    "Gondomanan": ["Prawirodirjan", "Gedongkiwo", "Ngupasan"],
    "Danurejan": ["Bausasran", "Wirogunan", "Baciro", "Suryatmajan"],
    "Jetis": ["Cokrodiningratan", "Bumijo", "Tegalrejo", "Kricak"],
    "Kraton": ["Kadipaten", "Panembahan", "Gunungketur", "Patehan"],
    "Gondokusuman": ["Demangan", "Sorosutan", "Klitren", "Pringgokusuman"],
    "Mantrijeron": ["Kricak", "Mantrijeron", "Suryodiningratan"],
    "Wirobrajan": ["Patangpuluhan", "Rejowinangun", "Pakuncen", "Wirobrajan"],
    "Kotagede": ["Prenggan", "Tegal Panggung", "Purbayan"],
    "Umbulharjo": ["Muja Muju", "Pandeyan", "Suryatmajan", "Gondokusuman"],
    "Pakualaman": ["Purwokinanti", "Gunungketur", "Suryatmajan"],
    "Ngampilan": ["Ngampilan", "Notoprajan", "Kricak"],
}

KECAMATAN_LIST = list(KELURAHAN_BY_KECAMATAN.keys())
CITY = "Kota Yogyakarta"

ORDER_STATUSES = ["CONFIRMED", "CONFIRMED", "CONFIRMED", "CONFIRMED", "CANCELLED"]
PAYMENT_STATUSES = ["PAID", "PAID", "PAID", "PAID", "PARTIALLY_PAID", "UNPAID"]

RAMADAN_PERIODS = [
    (date(2025, 3, 1), date(2025, 3, 29)),
    (date(2026, 2, 17), date(2026, 3, 19)),
]
EID_PERIODS = [
    (date(2025, 3, 30), date(2025, 4, 2)),
    (date(2026, 3, 20), date(2026, 3, 22)),
]

rng = random.Random(SEED)
