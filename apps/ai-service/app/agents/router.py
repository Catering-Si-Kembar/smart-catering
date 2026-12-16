from __future__ import annotations

import asyncio
import re
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime
from typing import Final

from app.agents.configs import AGENT_CONFIGS, INTENT_TO_ROUTE, SPECIALIZED_AGENT_ROUTES
from app.agents.policy import PolicyEngine
from app.agents.state import RouteDecision
from app.contracts import (
    ActiveWorkflowState,
    AgentRoute,
    AgentTrustedActor,
    IntentPredictData,
    RagChatHistoryItem,
    SpecializedAgentId,
)
from app.ml.intent.inference import IntentClassifierService
from app.rag.guardrails import is_conversational_followup, sanitize_untrusted_text

# Calibrated strictly on data/intent/validation.csv for intent_v2.1.0 (never tuned on challenge):
# - Worst in-domain false OOD prediction in validation.csv is 0.525 -> 0.62 keeps +0.095 safety
#   margin (0/303 in-domain false rejections) while improving OOD rejection from 54/86 to 71/86.
# - In-domain topic switches stabilize at 0.60 (222/303 correct vs 192/303 at 0.70, 2 wrong).
OOD_REJECTION_MIN_CONFIDENCE: Final[float] = 0.62
TOPIC_SWITCH_MIN_CONFIDENCE: Final[float] = 0.60

_OOD_HINT_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b("
    r"python|javascript|typescript|react|html|css|coding|kode\s+program|algoritma|"
    r"presiden|pemilu|politik|partai|prabowo|subianto|jokowi|anies|ganjar|gibran|"
    r"menteri|gubernur|bupati|dpr|mpr|saham|bitcoin|kripto|crypto|cuaca|hujan|gempa|"
    r"sepak\s*bola|piala\s+dunia|world\s+cup|liga|skor\s+pertandingan|olahraga|"
    r"puisi|pantun|cerpen|terjemahkan|translate|film|musik|lagu|artis|selebriti|"
    r"rumus\s+fisika|integral|turunan|sejarah\s+dunia|planet|galaksi|"
    r"tiket\s+pesawat|booking\s+hotel|ramalan\s+zodiak|resep\s+dokter|"
    r"servis\s+motor|bengkel\s+motor|motor\s+saya\s+terlambat\s+diservis"
    r")\b",
    re.IGNORECASE,
)

# Safety net addressing PR #125 challenge-set error analysis where natural complaints
# (food safety, wrong/missing items, rude courier, leaking packaging) were predicted OOD.
_NON_CATERING_COMPLAINT_EXCLUSION: Final[re.Pattern[str]] = re.compile(
    r"\b(servis\s+motor|bengkel\s+motor|motor\s+saya\s+terlambat\s+diservis)\b",
    re.IGNORECASE,
)

# Only stock/quantity wording marks "mentah" as an inventory question. Food names alone must not:
# "ayam gorengnya masih mentah" is a food-safety complaint.
_RAW_INGREDIENT_INVENTORY_EXCLUSION: Final[re.Pattern[str]] = re.compile(
    r"(?:\b(?:stok|persediaan|bahan(?:nya)?|baku(?:nya)?)\b[\w\s]{0,28}\bmentah\b|"
    r"\bmentah\b[\w\s]{0,24}\b(?:stok|persediaan|tersedia|belanja|tinggal\s+berapa|"
    r"berapa\s+(?:kilo|kg|gram)|cukup(?=\s*(?:\?|$|untuk\b|buat\b)))(?!\w))",
    re.IGNORECASE,
)

_COMPLAINT_SAFETY_NON_RAW_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(?:basi|keracunan|sakit\s+perut|mual|muntah|diare|"
    r"berbau|bau\s+(?:aneh|busuk|asam|tidak\s+sedap|ga\s+enak|nggak\s+enak)|"
    r"keasinan|terlalu\s+asin|gosong|ada\s+(?:rambut|ulat|serangga|lalat)|"
    r"salah\s+kirim|kurang\s+(?:box|boks|kotak|porsi|nasi|lauk)|"
    r"(?:box|boks|kotak|porsi|pesanan)(?:nya)?\s+kurang|"
    r"kemasan(?:nya)?\s+(?:bocor|rusak|penyok|tumpah|berantakan)|"
    r"kuah(?:nya)?\s+(?:tumpah|bocor)|"
    r"kurir(?:nya)?\s+(?:kasar|tidak\s+sopan|marah|salah\s+alamat)|"
    r"komplain|keluhan|tagihan\s+ganda|double\s+charge|"
    r"(?:pesanan|makanan|catering|katering|nasi\s*box)(?:nya)?\s+"
    r"(?:belum\s+(?:sampai|datang|tiba)|terlambat|telat))\b",
    re.IGNORECASE,
)

_RAW_FOOD_COMPLAINT_PATTERN: Final[re.Pattern[str]] = re.compile(r"\bmentah\b", re.IGNORECASE)

_WORKFLOW_CONFIRM_LEADERS: Final[frozenset[str]] = frozenset(
    {
        "ya",
        "iya",
        "iyaa",
        "y",
        "yes",
        "oke",
        "ok",
        "okey",
        "sip",
        "siap",
        "setuju",
        "betul",
        "benar",
        "lanjut",
        "lanjutkan",
        "boleh",
        "gas",
        "jadi",
        "konfirmasi",
    }
)

_WORKFLOW_CANCEL_LEADERS: Final[frozenset[str]] = frozenset(
    {
        "batal",
        "batalkan",
        "batalin",
        "tidak",
        "nggak",
        "enggak",
        "ga",
        "gak",
        "jangan",
        "cancel",
        "urung",
        "gausah",
        "gajadi",
    }
)

_WORKFLOW_POLITE_FILLERS: Final[frozenset[str]] = frozenset(
    {
        "pak",
        "bapak",
        "bu",
        "ibu",
        "kak",
        "kakak",
        "min",
        "admin",
        "mas",
        "mbak",
        "mba",
        "bang",
        "bro",
        "sis",
        "makasih",
        "terima",
        "kasih",
        "trims",
        "tq",
        "thanks",
        "tolong",
        "silakan",
        "silahkan",
        "mohon",
        "dibuatin",
        "buatkan",
        "buat",
        "bikin",
        "bikinin",
        "tiket",
        "tiketnya",
        "kirim",
        "eskalasi",
        "catat",
        "catatkan",
        "proses",
        "aja",
        "saja",
        "dulu",
        "deh",
        "dong",
        "lah",
        "kok",
        "nih",
        "ya",
        "iya",
        "iyaa",
        "yaa",
        "y",
        "yes",
        "boleh",
        "oke",
        "ok",
        "okey",
        "sip",
        "siap",
        "lanjut",
        "lanjutkan",
        "setuju",
        "betul",
        "benar",
        "konfirmasi",
        "jadi",
        "usah",
        "gausah",
        "gajadi",
        "perlu",
        "batal",
        "batalkan",
        "batalin",
        "cancel",
        "tidak",
        "nggak",
        "enggak",
        "ga",
        "gak",
        "udah",
        "sudah",
        "jangan",
        "maaf",
    }
)

_WORKFLOW_PREFIX_IGNORE: Final[frozenset[str]] = frozenset(
    {"tolong", "silakan", "silahkan", "mohon", "udah", "sudah", "maaf"}
)

_COMPLAINT_ORDER_REF_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\bORD-[0-9A-Za-z-]{4,32}\b",
    re.IGNORECASE,
)

_COMPLAINT_PHONE_DETAIL_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"(?:\b(?:no(?:mor)?\s*(?:hp|wa|whatsapp|telepon|telp)|hp\s+saya|wa\s+saya)\b|"
    r"(?:\+?62|0)8\d{7,12}\b)",
    re.IGNORECASE,
)

_COMPLAINT_DETAIL_SIGNAL_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(jam\s+\d|pukul\s+\d|kantor|alamat|lokasi|gedung|jalan|jl\.?|telat|terlambat|"
    r"kurir|hujan|macet|antar|pengiriman|porsi|box|boks|kotak|pesanan|lunas|transfer|"
    r"atas\s+nama|penerima|waktu\s+itu|tadi|kemarin|pagi|siang|sore|malam)\b",
    re.IGNORECASE,
)

_EXPLICIT_SEPARATE_TOPIC_QUESTION_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(daftar\s+menu|menu\s+apa|paket\s+apa|berapa\s+(?:harga|total|biaya|dp|omzet|pendapatan)|"
    r"estimasi|hitung(?:kan|in)?|mau\s+pesan\s+baru|pesan\s+baru|aturan\s+dp|"
    r"minimal\s+order|jadwal\s+produksi|omzet|pendapatan|laporan\s+penjualan|"
    r"insight\s+bisnis|prediksi\s+permintaan)\b",
    re.IGNORECASE,
)

_ANAPHORIC_FOLLOWUP_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(yang\s+(?:tadi|itu|ini|pertama|kedua|terakhir)|tadi|barusan|sebelumnya|"
    r"kalau\s+\d+|kalo\s+\d+|detailnya|rinciannya|harganya|totalnya|statusnya)\b",
    re.IGNORECASE,
)


def _tokenize_short_reply(text: str) -> list[str]:
    cleaned = re.sub(r"[^0-9a-zA-Z\s]", " ", text.strip().lower())
    return [tok for tok in cleaned.split() if tok]


def is_workflow_confirm_message(text: str) -> bool:
    """Return True for explicit confirmation replies (including polite Indonesian fillers)."""
    tokens = _tokenize_short_reply(text)
    if not tokens or len(tokens) > 8:
        return False
    if any(tok in _WORKFLOW_CANCEL_LEADERS for tok in tokens):
        return False
    first_meaningful = next((tok for tok in tokens if tok not in _WORKFLOW_PREFIX_IGNORE), None)
    if first_meaningful not in _WORKFLOW_CONFIRM_LEADERS:
        return False
    return all(tok in _WORKFLOW_POLITE_FILLERS for tok in tokens)


def is_workflow_cancel_message(text: str) -> bool:
    """Return True for explicit cancellation replies (including polite Indonesian fillers)."""
    tokens = _tokenize_short_reply(text)
    if not tokens or len(tokens) > 8:
        return False
    first_meaningful = next((tok for tok in tokens if tok not in _WORKFLOW_PREFIX_IGNORE), None)
    if first_meaningful not in _WORKFLOW_CANCEL_LEADERS:
        return False
    return all(tok in _WORKFLOW_POLITE_FILLERS for tok in tokens)


def _is_complaint_detail_message(text: str) -> bool:
    """Return True when text provides additional context for a pending complaint draft."""
    stripped = text.strip()
    if not stripped or len(stripped) > 300:
        return False
    if _EXPLICIT_SEPARATE_TOPIC_QUESTION_PATTERN.search(stripped):
        return False
    return bool(
        _COMPLAINT_ORDER_REF_PATTERN.search(stripped)
        or _COMPLAINT_PHONE_DETAIL_PATTERN.search(stripped)
        or _COMPLAINT_DETAIL_SIGNAL_PATTERN.search(stripped)
    )


def is_workflow_expired(
    active_workflow: ActiveWorkflowState | None,
    *,
    now: datetime | None = None,
) -> bool:
    """Return True when a pending complaint workflow has missing/malformed or past expires_at."""
    if (
        active_workflow is None
        or active_workflow.workflow_type != "complaint_escalation"
        or not active_workflow.pending_confirmation
    ):
        return False
    raw_expires = active_workflow.verified_entities.get("expires_at")
    if not isinstance(raw_expires, str) or not raw_expires.strip():
        return True
    try:
        parsed = datetime.fromisoformat(raw_expires.replace("Z", "+00:00"))
    except ValueError:
        return True
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    current = now if now is not None else datetime.now(UTC)
    return current >= parsed


def has_out_of_domain_hint(text: str) -> bool:
    """Return True when text contains unambiguous non-catering out-of-domain markers."""
    stripped = text.strip()
    if not stripped:
        return False
    return bool(_OOD_HINT_PATTERN.search(stripped))


def has_complaint_safety_signal(text: str) -> bool:
    """Return True when text signals a real catering incident that must never be dropped as OOD."""
    stripped = text.strip()
    if not stripped or _NON_CATERING_COMPLAINT_EXCLUSION.search(stripped):
        return False
    if _COMPLAINT_SAFETY_NON_RAW_PATTERN.search(stripped):
        return True
    if _RAW_FOOD_COMPLAINT_PATTERN.search(stripped):
        return not bool(_RAW_INGREDIENT_INVENTORY_EXCLUSION.search(stripped))
    return False


def is_workflow_followup_message(text: str) -> bool:
    """Return True for bounded follow-up or confirmation turns inside an active workflow."""
    stripped = text.strip()
    if not stripped or len(stripped) > 160 or has_out_of_domain_hint(stripped):
        return False
    return bool(
        is_workflow_confirm_message(stripped)
        or is_workflow_cancel_message(stripped)
        or _ANAPHORIC_FOLLOWUP_PATTERN.search(stripped)
        or is_conversational_followup(stripped)
    )


def resolve_context(
    *,
    message: str,
    history: Sequence[RagChatHistoryItem],
    active_workflow: ActiveWorkflowState | None,
    max_history_turns: int = 4,
) -> tuple[str, str]:
    """Build (resolved_text_for_classifier, context_summary_as_data) without elevating trust."""
    summary_lines: list[str] = []
    if active_workflow is not None:
        entities_repr = ", ".join(
            f"{key}={val}" for key, val in sorted(active_workflow.verified_entities.items())
        )
        summary_lines.append(
            f"active_workflow={active_workflow.workflow_type} "
            f"(agent={active_workflow.agent_id}, step={active_workflow.step}, "
            f"pending_confirmation={active_workflow.pending_confirmation})"
        )
        if entities_repr:
            summary_lines.append(f"verified_entities: {entities_repr}")

    recent = list(history[-max_history_turns:]) if max_history_turns > 0 else []
    for turn in recent:
        safe_content = sanitize_untrusted_text(turn.content, max_chars=220)
        summary_lines.append(f"{turn.role}: {safe_content}")

    context_summary = "\n".join(summary_lines)

    stripped = message.strip()
    if (
        len(stripped) <= 60
        and _ANAPHORIC_FOLLOWUP_PATTERN.search(stripped)
        and not has_out_of_domain_hint(stripped)
        and not has_complaint_safety_signal(stripped)
        and recent
    ):
        last_user_turns = [turn.content for turn in recent if turn.role == "user"]
        if last_user_turns:
            prior = sanitize_untrusted_text(last_user_turns[-1], max_chars=120)
            return f"{prior} | {stripped}", context_summary

    return stripped, context_summary


class IntentClassifierAdapter:
    """Async adapter wrapping the singleton synchronous M2 IntentClassifierService."""

    def __init__(self, service: IntentClassifierService) -> None:
        self._service = service

    async def predict(self, text: str) -> IntentPredictData:
        return await asyncio.to_thread(self._service.predict, text)


class DeterministicRoleAwareRouter:
    """Deterministic ML-driven router enforcing workflow continuity, safety nets, and RBAC."""

    def __init__(
        self,
        *,
        policy_engine: PolicyEngine | None = None,
        ood_rejection_min_confidence: float = OOD_REJECTION_MIN_CONFIDENCE,
        topic_switch_min_confidence: float = TOPIC_SWITCH_MIN_CONFIDENCE,
    ) -> None:
        self._policy = policy_engine or PolicyEngine()
        self._ood_rejection_min_confidence = ood_rejection_min_confidence
        self._topic_switch_min_confidence = topic_switch_min_confidence

    def decide(
        self,
        *,
        message: str,
        actor: AgentTrustedActor,
        prediction: IntentPredictData,
        active_workflow: ActiveWorkflowState | None,
        available_tools: Iterable[str],
    ) -> RouteDecision:
        """Compute deterministic final route, override audit reason, and authorized tools."""
        override_reason: str | None = None
        reason = f"intent:{prediction.intent}"

        candidate_route: AgentRoute = INTENT_TO_ROUTE[prediction.intent]

        if active_workflow is not None:
            is_pending_complaint = (
                active_workflow.workflow_type == "complaint_escalation"
                and active_workflow.pending_confirmation
            )
            expired_pending_complaint = is_pending_complaint and is_workflow_expired(
                active_workflow
            )
            is_confirm_or_cancel = is_workflow_confirm_message(
                message
            ) or is_workflow_cancel_message(message)

            # PR #132 M5-5: An expired pending complaint must NOT hijack unrelated fresh
            # messages like "halo" or "terima kasih"; only explicit confirm/cancel reaches
            # complaint_agent to report expiry or confirm cancellation.
            if expired_pending_complaint and not is_confirm_or_cancel:
                candidate_route, reason, override_reason = self._apply_prediction_gates(
                    message=message,
                    prediction=prediction,
                )
            elif active_workflow.pending_confirmation and is_confirm_or_cancel:
                candidate_route = active_workflow.agent_id
                override_reason = "active_workflow_followup"
                reason = f"workflow_confirmation:{active_workflow.workflow_type}"
            elif is_pending_complaint and _is_complaint_detail_message(message):
                candidate_route = "complaint_agent"
                override_reason = "active_workflow_followup"
                reason = "complaint_pending_detail"
            elif (
                has_complaint_safety_signal(message)
                and active_workflow.agent_id != "complaint_agent"
            ):
                candidate_route = "complaint_agent"
                override_reason = "explicit_topic_switch"
                reason = "complaint_safety_net_during_workflow"
            elif (
                not is_pending_complaint
                and (prediction.intent == "out_of_domain" or prediction.needs_clarification)
                and has_out_of_domain_hint(message)
            ):
                candidate_route = "rejection_handler"
                override_reason = "explicit_topic_switch"
                reason = "ood_hint_during_workflow"
            elif (
                not prediction.needs_clarification
                and prediction.confidence >= self._topic_switch_min_confidence
                and candidate_route != active_workflow.agent_id
                and candidate_route != "general_handler"
                and not (is_pending_complaint and candidate_route == "rejection_handler")
            ):
                override_reason = "explicit_topic_switch"
                reason = f"topic_switch_to:{prediction.intent}"
            elif is_pending_complaint or is_workflow_followup_message(message):
                candidate_route = active_workflow.agent_id
                override_reason = "active_workflow_followup"
                reason = (
                    "complaint_pending_detail"
                    if is_pending_complaint
                    else f"workflow_followup:{active_workflow.workflow_type}"
                )
            else:
                candidate_route, reason, override_reason = self._apply_prediction_gates(
                    message=message,
                    prediction=prediction,
                )
        else:
            candidate_route, reason, override_reason = self._apply_prediction_gates(
                message=message,
                prediction=prediction,
            )

        # Authorization is ALWAYS enforced last (even for pending workflow follow-ups).
        allowed, denial_reason = self._policy.allows_route(actor, candidate_route)
        if not allowed:
            return RouteDecision(
                route="access_denied",
                agent_id=None,
                reason=denial_reason or "policy_denied",
                override_reason=override_reason,
                selected_skills=[],
                allowed_tools=[],
                status="access_denied",
            )

        if candidate_route in SPECIALIZED_AGENT_ROUTES:
            agent_id: SpecializedAgentId = candidate_route  # type: ignore[assignment]
            config = AGENT_CONFIGS[agent_id]
            allowed_tools = self._policy.resolve_allowed_tools(
                actor=actor,
                config=config,
                available_tools=available_tools,
            )
            return RouteDecision(
                route=candidate_route,
                agent_id=agent_id,
                reason=reason,
                override_reason=override_reason,
                selected_skills=[],
                allowed_tools=allowed_tools,
                status="completed",
            )

        status_map = {
            "general_handler": "completed",
            "rejection_handler": "rejected",
            "clarification": "clarification",
            "access_denied": "access_denied",
        }
        return RouteDecision(
            route=candidate_route,
            agent_id=None,
            reason=reason,
            override_reason=override_reason,
            selected_skills=[],
            allowed_tools=[],
            status=status_map[candidate_route],  # type: ignore[arg-type]
        )

    def _apply_prediction_gates(
        self,
        *,
        message: str,
        prediction: IntentPredictData,
    ) -> tuple[AgentRoute, str, str | None]:
        """Apply complaint safety net, OOD confidence gating, and clarification threshold.

        Order:
        1. Real catering complaints are rescued first (never overruled by OOD hint words like
           'hujan').
        2. OOD hints only apply when the classifier predicts `out_of_domain` or is uncertain
           (`needs_clarification`), so confident in-domain predictions (e.g. 'partai besar',
           'kantor gubernur', 'nonton film', 'lomba olahraga') are never falsely rejected.
        """
        if prediction.intent == "out_of_domain":
            if has_complaint_safety_signal(message):
                return "complaint_agent", "complaint_safety_net", "complaint_safety_net"
            if has_out_of_domain_hint(message):
                return "rejection_handler", "ood_hint_detected", None
            if prediction.confidence < self._ood_rejection_min_confidence:
                return (
                    "clarification",
                    "low_confidence_ood",
                    "low_confidence_ood_clarification",
                )
            return "rejection_handler", "intent:out_of_domain", None

        if prediction.needs_clarification:
            if has_complaint_safety_signal(message):
                return "complaint_agent", "complaint_safety_net", "complaint_safety_net"
            return "clarification", "low_confidence_or_margin", None

        return INTENT_TO_ROUTE[prediction.intent], f"intent:{prediction.intent}", None
