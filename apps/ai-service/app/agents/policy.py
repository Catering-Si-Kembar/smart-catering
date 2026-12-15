from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Final, cast

from app.agents.configs import AGENT_CONFIGS, SPECIALIZED_AGENT_ROUTES, AgentConfig
from app.contracts import AgentActorRole, AgentRoute, AgentTrustedActor, SpecializedAgentId

# Default tool allowlists per server-verified role (M3 safe boundary: external callers never
# touch internal Express endpoints until M4 adds customer-ownership scoping on Express).
_DEFAULT_ROLE_TOOLS: Final[Mapping[AgentActorRole, frozenset[str]]] = {
    "ADMIN": frozenset(
        {
            "search_catering_knowledge",
            "get_order_details",
            "get_production_schedule",
            "get_invoice_and_payment_status",
            "calculate_menu_ingredients",
        }
    ),
    "STAFF": frozenset(
        {
            "search_catering_knowledge",
            "get_order_details",
            "get_production_schedule",
            "calculate_menu_ingredients",
        }
    ),
    "CUSTOMER": frozenset({"search_catering_knowledge"}),
    "GUEST": frozenset({"search_catering_knowledge"}),
}

# Mapping of explicit server-issued permission tokens -> permitted tool names.
_PERMISSION_TO_TOOLS: Final[Mapping[str, frozenset[str]]] = {
    "knowledge:read": frozenset({"search_catering_knowledge"}),
    "knowledge:read_public": frozenset({"search_catering_knowledge"}),
    "knowledge:read_internal": frozenset({"search_catering_knowledge"}),
    "orders:read": frozenset({"get_order_details"}),
    "orders:read_all": frozenset({"get_order_details"}),
    "schedule:read": frozenset({"get_production_schedule"}),
    "ingredients:read": frozenset({"calculate_menu_ingredients"}),
    "invoices:read": frozenset({"get_invoice_and_payment_status"}),
    "finance:read": frozenset({"get_invoice_and_payment_status"}),
    "operations:read": frozenset(
        {
            "search_catering_knowledge",
            "get_production_schedule",
            "calculate_menu_ingredients",
            "get_order_details",
        }
    ),
    "kpi:read": frozenset({"get_invoice_and_payment_status"}),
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
    ) -> list[str]:
        """Compute strict intersection: agent allowlist & role & permissions & registered tools."""
        registered = frozenset(available_tools)
        role_allowed = _DEFAULT_ROLE_TOOLS.get(actor.role, frozenset())

        if actor.audience != "internal":
            # External callers can never access internal Express DB tools in M3.
            role_allowed = role_allowed & frozenset({"search_catering_knowledge"})

        if actor.permissions:
            perm_tools: set[str] = set()
            for perm in actor.permissions:
                perm_tools.update(_PERMISSION_TO_TOOLS.get(perm, frozenset()))
            effective_actor_tools = role_allowed & frozenset(perm_tools)
        else:
            effective_actor_tools = role_allowed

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
