from __future__ import annotations

import pytest

from app.agents.intent_signals import has_reported_incident
from app.agents.router import DeterministicRoleAwareRouter
from app.agents.tools import V2_REGISTERED_TOOLS
from app.contracts import AgentTrustedActor
from app.ml.intent.inference import IntentClassifierService

GUEST = AgentTrustedActor(audience="external", role="GUEST", channel="whatsapp")
ADMIN = AgentTrustedActor(
    audience="internal", role="ADMIN", channel="web", principal_id="uji-admin"
)
STAFF = AgentTrustedActor(audience="internal", role="STAFF", channel="web", principal_id="uji-staf")


@pytest.fixture(scope="module")
def classifier() -> IntentClassifierService:
    return IntentClassifierService()


def _route(classifier: IntentClassifierService, message: str, actor: AgentTrustedActor) -> str:
    decision = DeterministicRoleAwareRouter().decide(
        message=message,
        actor=actor,
        prediction=classifier.predict(message),
        active_workflow=None,
        available_tools=V2_REGISTERED_TOOLS,
    )
    return decision.route


@pytest.mark.parametrize(
    "message",
    [
        "kartu saya terdebit 2x",
        "Saya ditagih dobel untuk pesanan yang sama",
        "harusnya jam 11 tp sampe skrg blm dateng jg makanannya",
        "udah tf dari kemarin tapi statusnya masih belum lunas",
        "pesen rendang yg dikirim malah geprek",
    ],
)
def test_reported_problems_reach_the_complaint_agent(
    classifier: IntentClassifierService, message: str
) -> None:
    assert _route(classifier, message, GUEST) == "complaint_agent"


@pytest.mark.parametrize(
    "message",
    [
        "bisa bayar 2x ga kak, dp dulu baru lunas",
        "Tagihannya bisa dibagi dua kali bayar?",
        "Saya mau pesan nasi box yang dikirim ke kantor besok",
        "order 50 box yang diantar jam 9 pagi bisa?",
        "Mau order snack box yang datang jam 7 pagi ya",
        "saya pesan tumpeng yang diantar ke gedung serbaguna",
        "sudah bayar dp, sekarang statusnya gimana?",
        "udah bayar, masih bisa ganti menu?",
    ],
)
def test_orders_and_payment_questions_are_not_complaints(
    classifier: IntentClassifierService, message: str
) -> None:
    assert has_reported_incident(message) is False
    assert _route(classifier, message, GUEST) == "transaction_agent"


@pytest.mark.parametrize(
    "message",
    [
        "cuma 15 porsi bisa pesan ga?",
        "hanya butuh 10 kotak, boleh?",
        "paling lambat pesan kapan ya kalau buat sabtu",
        "h-berapa harus order tumpeng",
        "ayamnya halal ga?",
        "ada vegan ga",
        "bagusan prasmanan atau nasi box buat 100 orang?",
        "menu terlaris bulan ini apa",
    ],
)
def test_product_questions_reach_the_knowledge_agent(
    classifier: IntentClassifierService, message: str
) -> None:
    assert _route(classifier, message, GUEST) == "knowledge_agent"


@pytest.mark.parametrize(
    "message",
    [
        "saya pesan 40 box, alergi udang ya tolong dicatat",
        "Hanya 30 porsi yang bisa dikirim pagi, sisanya siang",
        "saya mau batalin pesanan dp balik ga",
        "Kalau batal H-3, uang muka kembali?",
    ],
)
def test_orders_with_diet_or_quantity_stay_transactions(
    classifier: IntentClassifierService, message: str
) -> None:
    assert _route(classifier, message, GUEST) == "transaction_agent"


@pytest.mark.parametrize("message", ["omzet nov", "bandingin omzet okt sama nov"])
def test_business_reports_need_an_internal_caller(
    classifier: IntentClassifierService, message: str
) -> None:
    assert _route(classifier, message, ADMIN) == "operations_agent"
    assert _route(classifier, message, GUEST) != "operations_agent"


def test_staff_can_ask_about_the_kitchen_and_order_codes_stay_transactions(
    classifier: IntentClassifierService,
) -> None:
    assert _route(classifier, "besok ada masakan apa aja?", STAFF) == "operations_agent"
    assert _route(classifier, "pesanan ORD-202612-0311 sudah dikirim?", ADMIN) == (
        "transaction_agent"
    )


@pytest.mark.parametrize(
    "message",
    [
        "restoran halal di Tokyo yang enak mana ya",
        "enaknya liburan ke Bali atau Lombok?",
        "obat alergi yang bagus apa ya",
        "mending beli mobil bekas atau baru?",
    ],
)
def test_other_domains_do_not_reach_a_catering_agent(
    classifier: IntentClassifierService, message: str
) -> None:
    assert _route(classifier, message, GUEST) in {"rejection_handler", "clarification"}


def test_complaint_about_another_shop_is_not_taken_as_ours(
    classifier: IntentClassifierService,
) -> None:
    message = "Paket laptop saya dari toko online terlambat, tolong buatkan komplain"

    assert _route(classifier, message, GUEST) != "complaint_agent"


@pytest.mark.parametrize(
    "message",
    [
        "Acaranya di taman terbuka, kalau cuaca mendung kemasannya kuat nggak?",
        "Kemasan nasi boksnya kuat nggak kalau dibawa ke lapangan?",
        "Kotaknya tahan panas ga kak buat acara siang?",
        "apakah wadah nasi boksnya aman dibawa naik motor jauh?",
        "Kalau hujan, boksnya kuat nggak? biar nggak bocor pas acara",
    ],
)
def test_packaging_questions_before_ordering_reach_the_knowledge_agent(
    classifier: IntentClassifierService, message: str
) -> None:
    assert _route(classifier, message, GUEST) == "knowledge_agent"


@pytest.mark.parametrize(
    "message",
    [
        "Tadi siang hujan deras, pas sampai kardusnya basah dan nasinya lembek semua",
        "Kemasannya nggak kuat, kuahnya tumpah semua ke mobil",
        "kotaknya penyok pas sampai, ini gimana kak?",
        "Box yang dikirim kemarin nggak kuat, sambalnya bocor kemana-mana",
        "kok kemasannya rusak gini, kuat nggak sih sebenarnya?",
    ],
)
def test_packaging_problems_still_reach_the_complaint_agent(
    classifier: IntentClassifierService, message: str
) -> None:
    assert _route(classifier, message, GUEST) == "complaint_agent"


@pytest.mark.parametrize(
    "message",
    [
        "wadah plastik buat simpan beras di rumah awet nggak?",
        "Kardus paket kiriman ekspedisi kuat nggak buat barang pecah belah?",
    ],
)
def test_packaging_questions_outside_catering_are_not_routed_to_an_agent(
    classifier: IntentClassifierService, message: str
) -> None:
    assert _route(classifier, message, GUEST) not in {"knowledge_agent", "complaint_agent"}


@pytest.mark.parametrize(
    "message",
    [
        "Menurut kamu calon wali kota mana yang paling bagus?",
        "Satu bungkus mi instan goreng pakai telur itu berapa kalori?",
    ],
)
def test_unsure_out_of_domain_questions_with_a_clear_topic_are_rejected(
    classifier: IntentClassifierService, message: str
) -> None:
    assert _route(classifier, message, GUEST) == "rejection_handler"


def test_catering_order_for_a_mayor_event_is_not_rejected(
    classifier: IntentClassifierService,
) -> None:
    message = "Mau pesan 100 nasi box buat syukuran pelantikan wali kota hari Sabtu"
    assert _route(classifier, message, GUEST) == "transaction_agent"


@pytest.mark.parametrize(
    "message",
    [
        "Ada tumpeng ukuran 30 porsi nggak buat penutupan lomba olahraga tujuhbelasan?",
        "kak ada nasi box pilihan vegetarian ga?",
    ],
)
def test_menu_availability_questions_reach_the_knowledge_agent(
    classifier: IntentClassifierService, message: str
) -> None:
    assert _route(classifier, message, GUEST) == "knowledge_agent"


def test_ordering_a_menu_size_stays_a_transaction(classifier: IntentClassifierService) -> None:
    assert (
        _route(classifier, "Saya mau pesan tumpeng ukuran 30 porsi buat Sabtu", GUEST)
        == "transaction_agent"
    )
