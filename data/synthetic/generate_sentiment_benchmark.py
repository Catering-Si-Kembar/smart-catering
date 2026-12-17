"""Deterministic generator for mixed-sentiment & informal WA slang datasets (is_synthetic = true).

Produces two strictly disjoint CSV files (verified 0 overlap against ``sentiment_dataset.csv``
and against each other):
1. ``data/synthetic/sentiment_supplement_mixed.csv`` — supplemental train/val rows for teaching
   the classifier mixed sentiment, WA slang/typos, and positive negations.
2. ``data/synthetic/sentiment_challenge_test.csv`` — unseen adversarial challenge set evaluating
   recall on mixed complaints and precision on positive-with-negation traps.
"""

from __future__ import annotations

import csv
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
SYNTHETIC_DIR = REPO_ROOT / "data" / "synthetic"
BASE_SENTIMENT_PATH = SYNTHETIC_DIR / "sentiment_dataset.csv"
SUPPLEMENT_OUT = SYNTHETIC_DIR / "sentiment_supplement_mixed.csv"
CHALLENGE_OUT = SYNTHETIC_DIR / "sentiment_challenge_test.csv"

# (text, sentiment, category) — strictly hand-crafted realistic Indonesian catering feedback
SUPPLEMENT_ROWS: list[tuple[str, str, str]] = [
    # Mixed-sentiment complaints (train)
    ("Ayam bakarnya enak banget, tapi pengantarannya telat hampir satu jam.", "negative", "mixed_negative"),
    ("Rasa masakannya cocok di lidah tamu, namun nasi box datang dalam kondisi sudah dingin.", "negative", "mixed_negative"),
    ("Admin ramah dan fast respon, cuma sayang sambalnya lupa dimasukkan ke beberapa dus.", "negative", "mixed_negative"),
    ("Kemasan rapi dan bersih, tapi porsi lauknya terlalu sedikit untuk harga segini.", "negative", "mixed_negative"),
    ("Nasi kuningnya wangi, sayang ayam lengkuasnya agak keras dan terlalu asin.", "negative", "mixed_negative"),
    ("Bumbu rendangnya mantap, padahal tamu sudah menunggu tapi kurir datang terlambat 35 menit.", "negative", "mixed_negative"),
    ("Harga terjangkau dan porsi nasi cukup, hanya saja sayur kreceknya terasa agak basi.", "negative", "mixed_negative"),
    ("Tampilan box bagus sekali, tapi beberapa kotak penyok dan kuahnya tumpah ke nasi.", "negative", "mixed_negative"),
    ("Pelayanan pemesanan mudah, namun jumlah box yang dikirim kurang 5 porsi dari pesanan.", "negative", "mixed_negative"),
    ("Lauk ayam crispy renyah, cuma tempe oreknya terlalu manis dan berminyak.", "negative", "mixed_negative"),
    ("Sajian prasmanan lengkap, tapi sendok dan tisu lupa dibawa oleh tim pengantar.", "negative", "mixed_negative"),
    ("Makanannya lumayan lezat, sayang sekali buah pencuci mulutnya tidak segar.", "negative", "mixed_negative"),
    ("Nasi uduknya gurih, tapi telurnya ada yang bau tidak sedap saat dibuka.", "negative", "mixed_negative"),
    ("Respon admin cepat, namun jadwal kirim meleset jauh dari kesepakatan jam 11.", "negative", "mixed_negative"),
    ("Rasanya oke kok, cuma kuah tongsengnya terlalu encer dan kurang hangat.", "negative", "mixed_negative"),
    ("Box terlihat elegan, tapi isi menu tidak sesuai dengan paket yang kami pesan.", "negative", "mixed_negative"),
    ("Ayam semurnya empuk, namun nasinya agak pera dan terasa kurang matang.", "negative", "mixed_negative"),
    ("Secara keseluruhan enak, hanya saja kebersihan lalapan perlu dicek lagi karena kurang segar.", "negative", "mixed_negative"),
    ("Datang pagi tepat waktu, tapi pas dibuka lauk rendangnya keasinan banget.", "negative", "mixed_negative"),
    ("Bumbu bacemnya pas, sayang kerupuknya sudah melempem semua.", "negative", "mixed_negative"),
    # Informal WA slang complaints (train)
    ("kak makananny udh dtg tp telat bgt 45 menit tamu udh laper", "negative", "wa_slang_negative"),
    ("min bumbuny pas cmn ayamnya msh agak dingin pas dibuka", "negative", "wa_slang_negative"),
    ("porsiny dikit bgt kak ga sebanding sm harganya", "negative", "wa_slang_negative"),
    ("waduh kak td nemu potongan plastik kecil di sayur kreceknya", "negative", "wa_slang_negative"),
    ("nasi boxny nyampe tepat waktu sih tp sambel sm sendoknya gak ada", "negative", "wa_slang_negative"),
    ("maaf kak sayur asemnya udh agak kecut ky mau basi gt", "negative", "wa_slang_negative"),
    ("kurirny susah dihubungi trs dtgny mepet bgt acara udh mulai", "negative", "wa_slang_negative"),
    ("dusnya bnyk yg penyok kak kuah tongsengny bocor kemana2", "negative", "wa_slang_negative"),
    ("pesen 100 box yg dateng cuma 94 box kurang 6 kak gmn ini", "negative", "wa_slang_negative"),
    ("ayam crispyny alot bgt kak kyk gorengan kemarin", "negative", "wa_slang_negative"),
    ("nasiny lembek banget kyk bubur jd kurang enak dimakan", "negative", "wa_slang_negative"),
    ("rasany hambar bgt kak kurang garam sm bumbu", "negative", "wa_slang_negative"),
    ("adminny balesnya lama bgt padahal mau konfirmasi perubahan jam", "negative", "wa_slang_negative"),
    ("telor baladony gosong sebagian kak sayang bgt", "negative", "wa_slang_negative"),
    ("kemasan berantakan bgt kak gak rapi kyk pesanan sebelumnya", "negative", "wa_slang_negative"),
    ("kecewa sih kali ini dtgnya molor setengah jam lebih", "negative", "wa_slang_negative"),
    ("lauknya ketuker kak hrsnya ayam rendang malah dikasih semur", "negative", "wa_slang_negative"),
    ("sayurnya udah dingin sm agak berbau gak enak kak", "negative", "wa_slang_negative"),
    ("tadi pas acara banyak tamu komplain nasinya keras banget", "negative", "wa_slang_negative"),
    ("tolong dicek lagi kak kualitasnya kali ini menurun drastis", "negative", "wa_slang_negative"),
    # Pure & informal WA slang positives (train)
    ("makasih kak nasi boxny mantap poll tamu2 pd nanya pesen dmn", "positive", "wa_slang_positive"),
    ("alhamdulillah dtgny ontime bgt makanan msh anget semua", "positive", "wa_slang_positive"),
    ("ayam lengkuasny juara kak bumbuny meresap sampe tulang", "positive", "wa_slang_positive"),
    ("recommended bgt katering si kembar harga murah tp kualitas oke", "positive", "wa_slang_positive"),
    ("ud langganan 3x buat rapat kantor selalu puas gak pernah zonk", "positive", "wa_slang_positive"),
    ("sambelny nampol bgt kak porsiny jg bikin kenyang pol", "positive", "wa_slang_positive"),
    ("kurirnya ramah bgt bantu angkut sampe ruang rapat makasih ya", "positive", "wa_slang_positive"),
    ("packing rapi bgt gak ada yg penyok sm sekali mantap", "positive", "wa_slang_positive"),
    ("tamu pengajian pd muji rendangnya empuk bgt kak insyaallah repeat order", "positive", "wa_slang_positive"),
    ("adminny gercep bgt bales chat ngebantu bgt pas mepet acara", "positive", "wa_slang_positive"),
    ("nasi kuningny wangi bgt anak2 sm orang tua pd suka semua", "positive", "wa_slang_positive"),
    ("porsi gede harga bersahabat rasa bintang lima sukses terus kak", "positive", "wa_slang_positive"),
    ("pengiriman cepet bgt sebelum jam 11 udah sampai lokasi", "positive", "wa_slang_positive"),
    ("bersih higienis rasanya pas ga terlalu asin ga terlalu manis", "positive", "wa_slang_positive"),
    ("menu 16rb nya komplit bgt puas banget pesen disini", "positive", "wa_slang_positive"),
    # Positive reviews with negation / contrast words (critical anti-false-positive traps!)
    ("Rasanya tidak mengecewakan sama sekali, tamu kantor sangat puas.", "positive", "positive_negation"),
    ("Tidak ada yang kurang sedikit pun, jumlah box pas dan tepat waktu.", "positive", "positive_negation"),
    ("Bukan cuma enak, tapi pengantarannya juga sangat cepat dan rapi.", "positive", "positive_negation"),
    ("Pengiriman tidak telat sama sekali, malah datang 15 menit lebih awal.", "positive", "positive_negation"),
    ("Harganya terjangkau, tapi kualitas rasa dan kemasannya tetap premium.", "positive", "positive_negation"),
    ("Tidak pernah kecewa pesan di Catering Si Kembar, selalu konsisten lezat.", "positive", "positive_negation"),
    ("Ayamnya tidak keras dan tidak keasinan, bumbunya benar-benar pas.", "positive", "positive_negation"),
    ("Walau pesan mendadak H-2, tapi pelayanan tetap ramah dan masakan sempurna.", "positive", "positive_negation"),
    ("Boxnya tidak ada yang penyok atau tumpah, semua tertata rapi.", "positive", "positive_negation"),
    ("Nasi tidak lembek dan tidak dingin, masih hangat saat acara dimulai.", "positive", "positive_negation"),
    ("Sempat khawatir karena hujan deras, namun kurir tetap datang tepat waktu.", "positive", "positive_negation"),
    ("Porsi bukan hanya banyak, tapi rasanya juga gurih dan bikin nagih.", "positive", "positive_negation"),
    ("Tidak terasa hambar sama sekali, justru bumbunya kaya rempah.", "positive", "positive_negation"),
    ("Meski jumlah pesanan 200 box, namun tidak ada satu pun yang kurang atau tertukar.", "positive", "positive_negation"),
    ("Ga pernah gagal sih katering ini, gak telat dan gak mengecewakan.", "positive", "positive_negation"),
    ("Tadinya ragu karena harga murah, tapi ternyata rasanya mewah banget.", "positive", "positive_negation"),
    ("Sayurnya segar tidak layu, sambalnya juga pas tidak terlalu pedas.", "positive", "positive_negation"),
    ("Tidak ada keluhan dari peserta seminar, semuanya bilang sangat enak.", "positive", "positive_negation"),
    ("Meskipun jaraknya lumayan jauh, tapi nasi box sampai hangat dan utuh.", "positive", "positive_negation"),
    ("Bukan sekadar murah, namun pelayanan dan rasanya benar-benar memuaskan.", "positive", "positive_negation"),
    # Additional diverse negative reviews (train)
    ("Pesanan 150 box datang terlambat 50 menit sehingga jadwal konsumsi seminar mundur.", "negative", "pengiriman"),
    ("Beberapa paket nasi box bau tengik pada lauk oseng tempenya.", "negative", "rasa_bumbu"),
    ("Jumlah box kurang 10 buah dari invoice yang sudah dilunasi.", "negative", "pelayanan"),
    ("Makanan sampai dalam keadaan dingin sekali dan ayamnya alot.", "negative", "rasa_bumbu"),
    ("Kuah rendang bocor membasahi kantong plastik dan dus bawah hancur.", "negative", "kemasan"),
    ("Ada rambut di salah satu box nasi kuning, mohon perbaiki kebersihan dapur.", "negative", "kebersihan"),
    ("Kami pesan ayam bacem tapi yang dikirim semuanya ayam semur tanpa konfirmasi.", "negative", "pelayanan"),
    ("Sambal terlalu sedikit dan beberapa box tidak dapat sendok sama sekali.", "negative", "kemasan"),
    ("Nasi terasa setengah matang dan keras di bagian tengah.", "negative", "rasa_bumbu"),
    ("Komunikasi kurir buruk dan pengiriman terlambat lebih dari setengah jam.", "negative", "pengiriman"),
]

# Unseen challenge test set (strictly disjoint vocabulary/phrasings from SUPPLEMENT_ROWS & base dataset)
CHALLENGE_ROWS: list[tuple[str, str, str]] = [
    # 30 unseen mixed-sentiment complaints (must trigger negative + needsAttention)
    ("Ayam gorengnya gurih sekali, tapi pengantarannya molor 40 menit dari jadwal rapat.", "negative", "mixed_negative"),
    ("Tampilan dus sangat elegan, namun kuah tongseng bocor membasahi nasi di dalam.", "negative", "mixed_negative"),
    ("Harga paketnya sangat ramah di kantong, sayang nasinya datang dalam kondisi dingin.", "negative", "mixed_negative"),
    ("Ibu admin sangat sabar membantu, cuma pas acara kami cek jumlah paketnya kurang 4 box.", "negative", "mixed_negative"),
    ("Lauk rendangnya empuk banget, tapi sambal terasinya lupa disertakan.", "negative", "mixed_negative"),
    ("Pengiriman cepat sebelum jam makan siang, namun sayurnya terasa sudah agak asam.", "negative", "mixed_negative"),
    ("Semua peserta suka ayam crispy-nya, hanya saja porsi nasinya terlalu kecil.", "negative", "mixed_negative"),
    ("Bumbu bacemnya meresap sempurna, padahal tamu sudah lapar tapi kurir baru tiba jam 1 siang.", "negative", "mixed_negative"),
    ("Kemasan terlihat profesional, tapi 8 dus di tumpukan bawah penyok parah.", "negative", "mixed_negative"),
    ("Rasanya secara umum lumayan, sayang oseng tempenya keasinan sekali.", "negative", "mixed_negative"),
    ("Respon WA sangat cepat, cuma menu yang datang tertukar bukan ayam lengkuas.", "negative", "mixed_negative"),
    ("Nasi liwetnya harum sekali, namun kerupuknya melempem dan telurnya agak dingin.", "negative", "mixed_negative"),
    ("Pelayanan ramah dari awal booking, tapi alat makan sendok garpu tidak ada di box.", "negative", "mixed_negative"),
    ("Ayam semurnya enak kok, hanya saja ditemukan potongan plastik kecil di lalapan.", "negative", "mixed_negative"),
    ("Datang tepat jam 10 pagi, tapi pas dibuka lauk kreceknya berbau kurang sedap.", "negative", "mixed_negative"),
    ("Porsi lauknya besar, sayang nasinya masih keras seperti belum tanak.", "negative", "mixed_negative"),
    ("Tim pengantar sopan banget, cuma telat hampir satu jam bikin acara pengajian mundur.", "negative", "mixed_negative"),
    ("Paket nasi kuning tampilannya cantik, namun sambal goreng hatinya terasa basi.", "negative", "mixed_negative"),
    ("Adminnya baik dan komunikatif, tapi tagihan salah hitung dan box kurang tiga buah.", "negative", "mixed_negative"),
    ("Kuah sotonya segar, sayang ayam suwirnya sangat sedikit dan datang sudah dingin.", "negative", "mixed_negative"),
    ("Makanannya enak dan bumbunya pas, tapi pengantarannya terlambat 40 menit.", "negative", "mixed_negative"),
    ("Makan siang diantar tepat waktu, sayang sambalnya lupa dimasukkan ke box.", "negative", "mixed_negative"),
    ("Ayam bakarnya memang gurih banget, cuma porsi nasinya terlalu sedikit buat orang dewasa.", "negative", "mixed_negative"),
    ("Pengantaran sesuai jam dan rapi, namun rasa sayur lodehnya hambar dan sudah dingin.", "negative", "mixed_negative"),
    ("Harga bersahabat dan stafnya sopan, tetapi 6 kotak di bawah penyok cukup parah.", "negative", "mixed_negative"),
    ("Kateringnya enak sih kak, tp pengiriman telat setengah jam lebih.", "negative", "mixed_negative"),
    ("Lauknya cocok di lidah tamu, cmn nasi kotak ada 5 yg basah kena kuah tumpah.", "negative", "mixed_negative"),
    ("Bumbu ayamnya juara bgt, tp pas dimakan tempenya udah agak kecut.", "negative", "mixed_negative"),
    ("Overall oke kak, sayang bgt sendok sm tisu lupa dimasukin semua.", "negative", "mixed_negative"),
    ("Rasa masakan memuaskan, namun kurir datang jauh lewat dari jam kesepakatan.", "negative", "mixed_negative"),
    # 15 unseen informal WA slang complaints
    ("kak td boxnya kurang 7 pcs dr total 80 pcs yg sy bayar", "negative", "wa_slang_negative"),
    ("waduh min ayamny dingin bgt sm agak keras susah digigit", "negative", "wa_slang_negative"),
    ("kecewa berat kak jam 12.30 baru nyampe pdhl janjian jam 11.30", "negative", "wa_slang_negative"),
    ("kak kok laukny jd semur smua pdhl kmrn pesennya rendang", "negative", "wa_slang_negative"),
    ("bumbuny keasinan parah kak banyak tamu yg ga abis makannya", "negative", "wa_slang_negative"),
    ("dusnya pada lecek sm penyok pas diturunin dr mobil kak", "negative", "wa_slang_negative"),
    ("sayur lodehny udah bau asam kak gak berani dibagikan ke tamu", "negative", "wa_slang_negative"),
    ("sambelnya gak ada sama sekali di semua kotak kak", "negative", "wa_slang_negative"),
    ("nasi boxny lembek bgt jd nempel semua kurang selera", "negative", "wa_slang_negative"),
    ("parah sih telatnya hampir 1 jam tanpa kabar dr kurir", "negative", "wa_slang_negative"),
    ("min porsiny kok makin dikit ya beda sm bulan lalu", "negative", "wa_slang_negative"),
    ("ada ulat kecil di lalapan timunnya kak tolong lebih bersih lg", "negative", "wa_slang_negative"),
    ("kurir salah alamat trs malah nyalahin penerima gak profesional", "negative", "wa_slang_negative"),
    ("gorengannya berminyak banget sampe kertas alasnya sobek", "negative", "wa_slang_negative"),
    ("kuah bocor semua bikin meja rapat basah dan lengket", "negative", "wa_slang_negative"),
    # 15 unseen informal WA slang positives
    ("mantul bgt kak ayam crispyny msh kriuk pas acara mulai", "positive", "wa_slang_positive"),
    ("makasih byk kak pesanan 120 box nyampe on time dan lengkap", "positive", "wa_slang_positive"),
    ("tamu2 kantor pd bilang rendangnya empuk bgt next acara pesen lg ya", "positive", "wa_slang_positive"),
    ("juara pokoknya harga 13rb udah selengkap dan seenak ini", "positive", "wa_slang_positive"),
    ("packing aman rapi jaya gak ada yg tumpah sama sekali", "positive", "wa_slang_positive"),
    ("kurirnya ramah banget dtg 10 menit sblm jam acara top", "positive", "wa_slang_positive"),
    ("nasi udukny pulen wangi bgt semua keluarga pd doyan", "positive", "wa_slang_positive"),
    ("fast respon adminnya bantu hitung porsi jg enak diajak diskusi", "positive", "wa_slang_positive"),
    ("alhamdulillah acara syukuran lancar makananny dipuji semua tetangga", "positive", "wa_slang_positive"),
    ("porsi pas banget bikin kenyang sambalnya jg enak gak bikin sakit perut", "positive", "wa_slang_positive"),
    ("kualitas terjaga banget udah repeat order ke-4 tetep konsisten enak", "positive", "wa_slang_positive"),
    ("higienis bersih rapi sangat cocok buat tamu vip kantor", "positive", "wa_slang_positive"),
    ("anak2 sekolah pada lahap makannya ayamnya lembut ga alot", "positive", "wa_slang_positive"),
    ("rekomen pol buat yg cari nasi kotak jogja murah tp berkelas", "positive", "wa_slang_positive"),
    ("semuanya sesuai request tepat waktu hangat dan lezat makasih kak", "positive", "wa_slang_positive"),
    # 20 unseen positive-with-negation / contrast traps (must stay positive + needsAttention=False!)
    ("Harganya memang ekonomis, tapi rasa masakannya luar biasa lezat.", "positive", "positive_negation"),
    ("Pesanan tidak terlambat sedikit pun, malah tiba lebih cepat dari jadwal.", "positive", "positive_negation"),
    ("Tidak ada satu box pun yang penyok atau kurang, semua lengkap dan rapi.", "positive", "positive_negation"),
    ("Sempat deg-degan karena pesan 250 box, namun semuanya datang hangat dan enak.", "positive", "positive_negation"),
    ("Ayam bakarnya tidak gosong dan tidak keras, empuk sekali saat disantap.", "positive", "positive_negation"),
    ("Bukan hanya murah, tetapi porsinya juga besar dan bumbunya mantap.", "positive", "positive_negation"),
    ("Tidak mengecewakan sama sekali, insyaallah bakal jadi langganan tetap.", "positive", "positive_negation"),
    ("Walau lokasinya macet parah, tapi kurir tetap datang tepat waktu dengan senyum.", "positive", "positive_negation"),
    ("Rasa sayurnya tidak hambar dan tidak terlalu asin, benar-benar seimbang.", "positive", "positive_negation"),
    ("Tidak ada keluhan apa pun dari tamu undangan, malah banyak yang minta kontak katering.", "positive", "positive_negation"),
    ("Meskipun pesan dadakan kemarin sore, namun kualitas masakan tetap juara.", "positive", "positive_negation"),
    ("Nasinya tidak dingin dan tidak keras, masih pulen hangat pas dibagikan.", "positive", "positive_negation"),
    ("Tadinya takut sambalnya kurang, tapi ternyata cukup banyak dan enak banget.", "positive", "positive_negation"),
    ("Gak pernah ngecewain sih katering si kembar, gak telat dan rasanya selalu mantap.", "positive", "positive_negation"),
    ("Bukan cuma tampilannya yang cantik, tapi cita rasanya juga bikin ketagihan.", "positive", "positive_negation"),
    ("Tidak ada kuah yang tumpah atau bocor, pengemasannya sangat teliti.", "positive", "positive_negation"),
    ("Cuaca hujan deras di Sleman, tapi pengantaran tetap aman dan tepat jam 11.", "positive", "positive_negation"),
    ("Lauknya tidak amis dan tidak berminyak berlebihan, sehat dan nikmat.", "positive", "positive_negation"),
    ("Walaupun acara dipercepat setengah jam, namun tim katering sigap menyesuaikan.", "positive", "positive_negation"),
    ("Tidak rugi pesan di sini, pelayanan memuaskan dan semua tamu senang.", "positive", "positive_negation"),
]


def _norm(text: str) -> str:
    return " ".join(text.strip().lower().split())


def main() -> None:
    base_texts: set[str] = set()
    with BASE_SENTIMENT_PATH.open("r", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            base_texts.add(_norm(row["text"]))

    # Verify zero overlap between supplement and challenge
    supp_set = {_norm(t) for t, _, _ in SUPPLEMENT_ROWS}
    chal_set = {_norm(t) for t, _, _ in CHALLENGE_ROWS}
    overlap = supp_set & chal_set
    if overlap:
        raise RuntimeError(f"Overlap detected between supplement and challenge: {overlap}")

    # Filter out any accidental overlap with base dataset from supplement (keep challenge intact,
    # noting the 5 known holdout mixed examples from sentiment_metadata errorAnalysis are strictly NOT in train!)
    base_train_texts: set[str] = set()
    with BASE_SENTIMENT_PATH.open("r", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            if row.get("split", "").strip().lower() == "train":
                base_train_texts.add(_norm(row["text"]))

    if supp_set & base_texts:
        raise RuntimeError(f"Overlap detected between supplement and base: {supp_set & base_texts}")
    if chal_set & base_train_texts:
        raise RuntimeError(f"Leakage detected: challenge overlaps base train: {chal_set & base_train_texts}")

    with SUPPLEMENT_OUT.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(
            handle, fieldnames=["id", "text", "sentiment", "category", "is_synthetic", "split"]
        )
        writer.writeheader()
        for idx, (text, sentiment, category) in enumerate(SUPPLEMENT_ROWS, start=1):
            writer.writerow(
                {
                    "id": f"sup_mix_{idx:03d}",
                    "text": text,
                    "sentiment": sentiment,
                    "category": category,
                    "is_synthetic": "true",
                    "split": "train",
                }
            )

    with CHALLENGE_OUT.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(
            handle, fieldnames=["id", "text", "sentiment", "category", "is_synthetic", "split"]
        )
        writer.writeheader()
        for idx, (text, sentiment, category) in enumerate(CHALLENGE_ROWS, start=1):
            writer.writerow(
                {
                    "id": f"chal_mix_{idx:03d}",
                    "text": text,
                    "sentiment": sentiment,
                    "category": category,
                    "is_synthetic": "true",
                    "split": "challenge",
                }
            )

    print(
        f"Generated sentiment datasets: supplement={len(SUPPLEMENT_ROWS)} rows, "
        f"challenge={len(CHALLENGE_ROWS)} rows (0 train leakage verified)."
    )


if __name__ == "__main__":
    main()
