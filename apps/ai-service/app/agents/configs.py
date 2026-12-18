from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Final

from app.contracts import (
    AgentActorRole,
    AgentAudience,
    AgentRoute,
    IntentLabel,
    SpecializedAgentId,
)


@dataclass(frozen=True, slots=True)
class AgentConfig:
    """Declarative configuration for a specialized AI V2 sub-agent running on the shared harness."""

    id: SpecializedAgentId
    intents: frozenset[IntentLabel]
    prompt_ref: str
    role_summary: str
    skill_ids: tuple[str, ...]
    tool_ids: tuple[str, ...]
    audience_policy: frozenset[AgentAudience]
    allowed_roles: frozenset[AgentActorRole]
    max_iterations: int = 3
    fallback_policy: str = "safe_unavailable"


INTENT_TO_ROUTE: Final[Mapping[IntentLabel, AgentRoute]] = {
    "product_inquiry": "knowledge_agent",
    "transaction": "transaction_agent",
    "complaint": "complaint_agent",
    "business_operations": "operations_agent",
    "other": "general_handler",
    "out_of_domain": "rejection_handler",
}

SPECIALIZED_AGENT_ROUTES: Final[frozenset[AgentRoute]] = frozenset(
    {
        "knowledge_agent",
        "transaction_agent",
        "complaint_agent",
        "operations_agent",
    }
)

AGENT_CONFIGS: Final[Mapping[SpecializedAgentId, AgentConfig]] = {
    "knowledge_agent": AgentConfig(
        id="knowledge_agent",
        intents=frozenset({"product_inquiry"}),
        prompt_ref="agents.knowledge.v1",
        role_summary=(
            "Menjawab pertanyaan katalog menu, harga satuan, paket, pilihan bahan, "
            "halal/dietary, minimal order, dan FAQ resmi Catering Si Kembar berbasis fakta."
        ),
        skill_ids=(
            "menu-inquiry",
            "product-recommendation",
            "dietary-inquiry",
            "catering-faq",
        ),
        tool_ids=(
            "search_catering_knowledge",
            "get_menu_catalog",
        ),
        audience_policy=frozenset({"internal", "external"}),
        allowed_roles=frozenset({"ADMIN", "STAFF", "CUSTOMER", "GUEST"}),
        max_iterations=3,
        fallback_policy="safe_unavailable",
    ),
    "transaction_agent": AgentConfig(
        id="transaction_agent",
        intents=frozenset({"transaction"}),
        prompt_ref="agents.transaction.v1",
        role_summary=(
            "Membantu konsultasi pesanan, estimasi harga baca-saja, pengecekan status pesanan, "
            "aturan DP/pelunasan, dan status tagihan sesuai hak akses pemanggil."
        ),
        skill_ids=(
            "order-consultation",
            "price-estimation",
            "order-tracking",
            "payment-inquiry",
        ),
        tool_ids=(
            "search_catering_knowledge",
            "get_order_details",
            "get_invoice_and_payment_status",
            "get_menu_catalog",
            "calculate_order_estimate",
        ),
        audience_policy=frozenset({"internal", "external"}),
        allowed_roles=frozenset({"ADMIN", "STAFF", "CUSTOMER", "GUEST"}),
        max_iterations=3,
        fallback_policy="safe_unavailable",
    ),
    "complaint_agent": AgentConfig(
        id="complaint_agent",
        intents=frozenset({"complaint"}),
        prompt_ref="agents.complaint.v1",
        role_summary=(
            "Menerima dan memverifikasi keluhan produk, pengiriman, atau pembayaran dengan empati, "
            "mengumpulkan detail yang kurang, dan tidak pernah menjanjikan refund otomatis."
        ),
        skill_ids=(
            "complaint-intake",
            "delivery-complaint",
            "food-quality-complaint",
            "complaint-escalation",
        ),
        tool_ids=(
            "get_order_details",
            "predict_sentiment",
            "create_complaint_ticket",
            "get_complaint_status",
        ),
        audience_policy=frozenset({"internal", "external"}),
        allowed_roles=frozenset({"ADMIN", "STAFF", "CUSTOMER", "GUEST"}),
        max_iterations=3,
        fallback_policy="human_handoff",
    ),
    "operations_agent": AgentConfig(
        id="operations_agent",
        intents=frozenset({"business_operations"}),
        prompt_ref="agents.operations.v1",
        role_summary=(
            "Mendukung tim internal Catering Si Kembar untuk jadwal produksi dapur, kalkulasi "
            "bahan baku resep, SOP internal, status pesanan/tagihan, KPI, dan analisis bisnis."
        ),
        skill_ids=(
            "production-planning",
            "sales-analysis",
            "demand-forecasting",
            "business-insight",
            "complaint-monitoring",
        ),
        tool_ids=(
            "search_catering_knowledge",
            "get_production_schedule",
            "calculate_menu_ingredients",
            "get_order_details",
            "get_invoice_and_payment_status",
            "get_complaint_status",
            "get_business_kpi",
            "get_sales_summary",
            "get_demand_forecast",
            "generate_business_insight",
        ),
        audience_policy=frozenset({"internal"}),
        allowed_roles=frozenset({"ADMIN", "STAFF"}),
        max_iterations=3,
        fallback_policy="safe_unavailable",
    ),
}


def get_agent_config(agent_id: SpecializedAgentId) -> AgentConfig:
    """Return the immutable AgentConfig for a specialized V2 agent."""
    return AGENT_CONFIGS[agent_id]
