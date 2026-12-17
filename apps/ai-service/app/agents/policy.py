from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Final, cast

from app.agents.configs import AGENT_CONFIGS, SPECIALIZED_AGENT_ROUTES, AgentConfig
from app.contracts import AgentActorRole, AgentRoute, AgentTrustedActor, SpecializedAgentId

# Default tool allowlists per server-verified role (M5: adds complaint & operations tools,
# preserving strict ADMIN-only boundary for KPI, sales summary, insight, and invoices).
_DEFAULT_ROLE_TOOLS: Final[Mapping[AgentActorRole, frozenset[str]]] = {
    "ADMIN": frozenset(
        {
            "search_catering_knowledge",
            "get_menu_catalog",
            "calculate_order_estimate",
            "get_order_details",
            "get_production_schedule",
            "get_invoice_and_payment_status",
            "calculate_menu_ingredients",
            "predict_sentiment",
            "create_complaint_ticket",
            "get_complaint_status",
            "get_business_kpi",
            "get_sales_summary",
            "get_demand_forecast",
            "generate_business_insight",
        }
    ),
    "STAFF": frozenset(
        {
            "search_catering_knowledge",
            "get_menu_catalog",
            "calculate_order_estimate",
            "get_order_details",
            "get_production_schedule",
            "calculate_menu_ingredients",
            "predict_sentiment",
            "create_complaint_ticket",
            "get_complaint_status",
            "get_demand_forecast",
        }
    ),
    "CUSTOMER": frozenset(
        {
            "search_catering_knowledge",
            "get_menu_catalog",
            "calculate_order_estimate",
            "predict_sentiment",
            "create_complaint_ticket",
        }
    ),
    "GUEST": frozenset(
        {
            "search_catering_knowledge",
            "get_menu_catalog",
            "calculate_order_estimate",
            "predict_sentiment",
            "create_complaint_ticket",
        }
    ),
}

_VERIFIED_CUSTOMER_OWNERSHIP_TOOLS: Final[frozenset[str]] = frozenset(
    {
        "get_order_details",
        "get_invoice_and_payment_status",
        "get_complaint_status",
    }
)

# Mapping of explicit server-issued permission tokens -> permitted tool names.
_PERMISSION_TO_TOOLS: Final[Mapping[str, frozenset[str]]] = {
    "knowledge:read": frozenset({"search_catering_knowledge"}),
    "knowledge:read_public": frozenset({"search_catering_knowledge"}),
    "knowledge:read_internal": frozenset({"search_catering_knowledge"}),
    "menus:read": frozenset({"get_menu_catalog"}),
    "estimate:read": frozenset({"calculate_order_estimate"}),
    "orders:read": frozenset({"get_order_details"}),
    "orders:read_all": frozenset({"get_order_details"}),
    "orders:read_own": frozenset({"get_order_details"}),
    "schedule:read": frozenset({"get_production_schedule"}),
    "ingredients:read": frozenset({"calculate_menu_ingredients"}),
    "invoices:read": frozenset({"get_invoice_and_payment_status"}),
    "invoices:read_own": frozenset({"get_invoice_and_payment_status"}),
    "finance:read": frozenset(
        {
            "get_invoice_and_payment_status",
            "get_business_kpi",
            "get_sales_summary",
        }
    ),
    "operations:read": frozenset(
        {
            "search_catering_knowledge",
            "get_menu_catalog",
            "get_production_schedule",
            "calculate_menu_ingredients",
            "get_order_details",
            "get_demand_forecast",
        }
    ),
    "kpi:read": frozenset(
        {
            "get_invoice_and_payment_status",
            "get_business_kpi",
            "get_sales_summary",
            "generate_business_insight",
        }
    ),
    "insight:read": frozenset({"generate_business_insight", "get_business_kpi"}),
    "forecast:read": frozenset({"get_demand_forecast"}),
    "complaints:write": frozenset({"predict_sentiment", "create_complaint_ticket"}),
    "complaints:read": frozenset({"get_complaint_status"}),
}

_OPERATIONS_REQUIRED_ANY_PERMISSIONS: Final[frozenset[str]] = frozenset(
    {
        "operations:read",
        "schedule:read",
        "ingredients:read",
        "orders:read",
        "orders:read_all",
        "invoices:read",
        "finance:read",
        "kpi:read",
        "insight:read",
        "forecast:read",
        "knowledge:read_internal",
    }
)


class PolicyEngine:
    """Server-side authorization engine enforcing audience, role, and tool allowlists."""

    def allows_route(
        self,
        actor: AgentTrustedActor,
        route: AgentRoute,
    ) -> tuple[bool, str | None]:
        """Return (allowed, denial_reason) for routing a trusted actor to the target route."""
        if route in {
            "general_handler",
            "rejection_handler",
            "clarification",
            "access_denied",
        }:
            return True, None

        if route not in SPECIALIZED_AGENT_ROUTES:
            return False, "unknown_route"

        config = AGENT_CONFIGS[cast(SpecializedAgentId, route)]

        if actor.audience not in config.audience_policy:
            return False, f"audience_{actor.audience}_forbidden_for_{route}"

        if actor.role not in config.allowed_roles:
            return False, f"role_{actor.role}_forbidden_for_{route}"

        if route == "operations_agent" and actor.permissions:
            granted = set(actor.permissions)
            if not (granted & _OPERATIONS_REQUIRED_ANY_PERMISSIONS):
                return False, "missing_operations_permission"

        return True, None

    def resolve_allowed_tools(
        self,
        *,
        actor: AgentTrustedActor,
        config: AgentConfig,
        available_tools: Iterable[str],
        skill_tool_candidates: Iterable[str] | None = None,
    ) -> list[str]:
        """Compute strict intersection: agent & skill & role & permissions & registered tools."""
        registered = frozenset(available_tools)
        role_allowed = set(_DEFAULT_ROLE_TOOLS.get(actor.role, frozenset()))

        if actor.audience == "external":
            has_verified_customer_identity = actor.role == "CUSTOMER" and bool(
                (actor.principal_id and actor.principal_id.strip())
                or (actor.verified_phone and actor.verified_phone.strip())
            )
            if has_verified_customer_identity:
                role_allowed.update(_VERIFIED_CUSTOMER_OWNERSHIP_TOOLS)
            else:
                role_allowed.difference_update(_VERIFIED_CUSTOMER_OWNERSHIP_TOOLS)

        if actor.permissions:
            perm_tools: set[str] = set()
            for perm in actor.permissions:
                perm_tools.update(_PERMISSION_TO_TOOLS.get(perm, frozenset()))
            effective_actor_tools = frozenset(role_allowed) & frozenset(perm_tools)
        else:
            effective_actor_tools = frozenset(role_allowed)

        if skill_tool_candidates is not None:
            skill_set = frozenset(skill_tool_candidates)
            if skill_set:
                effective_actor_tools = effective_actor_tools & skill_set

        return [
            tool_name
            for tool_name in config.tool_ids
            if tool_name in effective_actor_tools and tool_name in registered
        ]

    def resolve_allowed_agent_ids(self, actor: AgentTrustedActor) -> frozenset[SpecializedAgentId]:
        """Return all specialized agent IDs the given actor is permitted to enter."""
        allowed: set[SpecializedAgentId] = set()
        for agent_id in AGENT_CONFIGS:
            ok, _ = self.allows_route(actor, agent_id)
            if ok:
                allowed.add(agent_id)
        return frozenset(allowed)
