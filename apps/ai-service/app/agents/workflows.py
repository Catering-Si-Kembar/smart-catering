from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Final

from app.agents.handlers import EXTERNAL_TOOL_FORBIDDEN_REPLY
from app.agents.router import (
    COMPLAINT_DRAFT_PAUSED_KEY,
    classify_workflow_reply,
    is_complaint_draft_paused,
)
from app.agents.state import ToolResultRecord
from app.agents.tools import ScopedToolExecutor
from app.contracts import (
    ActiveWorkflowState,
    AgentStatus,
    AgentTrustedActor,
    EntityScalar,
    RagSourceItem,
)
from app.rag.ports import RagTimeoutError, RagUpstreamError
from app.rag.prompts import FORBIDDEN_DATA_REPLY

COMPLAINT_WORKFLOW_TYPE: Final[str] = "complaint_escalation"
DEFAULT_CONFIRMATION_TTL_MINUTES: Final[int] = 15

_ORDER_NUMBER_RE: Final[re.Pattern[str]] = re.compile(
    r"\b(ORD-[0-9A-Za-z-]{4,32})\b",
    re.IGNORECASE,
)
_TICKET_NUMBER_RE: Final[re.Pattern[str]] = re.compile(
    r"\b(CMP-[0-9A-Za-z-]{4,32})\b",
    re.IGNORECASE,
)
_STATUS_LOOKUP_INTENT_RE: Final[re.Pattern[str]] = re.compile(
    r"(?:"
    r"\b(?:cek|cekin|lihat|tampilkan|daftar|list|gimana|bagaimana|berapa|apakah|sudah)\b"
    r".{0,45}\b(?:status|progres|progress|perkembangan|update|tindak\s*lanjut|diproses|selesai|"
    r"tiket|daftar)\b"
    r".{0,45}\b(?:keluhan|komplain|komflain|komplen|tiket|laporan)\b"
    r"|"
    r"\b(?:cek|cekin|lihat|tampilkan|rekap)\b.{0,30}\b(?:apakah\s+ada|ada)\b.{0,25}"
    r"\b(?:keluhan|komplain|komflain|komplen|tiket|laporan)\b"
    r"|"
    r"\b(?:status|progres|progress|perkembangan|update|tindak\s*lanjut|daftar|riwayat)\b"
    r".{0,35}\b(?:keluhan|komplain|komflain|komplen|tiket|laporan)\b"
    r"|"
    r"\b(?:keluhan|komplain|komflain|komplen|tiket|laporan)\b.{0,30}\b(?:sudah\s+diproses|"
    r"sampai\s+mana|statusnya|gimana\s+kelanjutannya)\b"
    r")",
    re.IGNORECASE,
)
_FOOD_SAFETY_RE: Final[re.Pattern[str]] = re.compile(
    r"\b(basi|bau(?:\s+(?:aneh|busuk|asam|tidak\s+sedap|ga\s+enak|nggak\s+enak))?|"
    r"keracunan|sakit\s+perut|mual|muntah|diare|benda\s+asing|rambut|ulat|serangga|lalat|"
    r"mentah|tidak\s+layak|alergi|higienis|higiene)\b",
    re.IGNORECASE,
)
_FOOD_QUALITY_RE: Final[re.Pattern[str]] = re.compile(
    r"\b(dingin|keras|keasinan|terlalu\s+asin|asin|hambar|gosong|rasa\s+tidak\s+sesuai|"
    r"lauk\s+(?:keras|dingin|gosong|basi)|kualitas\s+makanan)\b",
    re.IGNORECASE,
)
_DELIVERY_RE: Final[re.Pattern[str]] = re.compile(
    r"\b(telat|terlambat|belum\s+(?:sampai|datang|tiba)|kurir|pengiriman|antar|"
    r"salah\s+alamat|salah\s+kirim|kurang\s+(?:\d+|box|boks|kotak|porsi|nasi|lauk)|"
    r"(?:box|boks|kotak|porsi|pesanan)(?:nya)?\s+kurang|tumpah|bocor|rusak|penyok|"
    r"berantakan|kemasan)\b",
    re.IGNORECASE,
)
_PAYMENT_RE: Final[re.Pattern[str]] = re.compile(
    r"\b(tagihan\s+ganda|double\s+charge|salah\s+transfer|kelebihan\s+bayar|"
    r"invoice|tagihan|pembayaran|dp|refund)\b",
    re.IGNORECASE,
)
_CATEGORY_LABELS: Final[Mapping[str, str]] = {
    "FOOD_QUALITY": "Kualitas & Keamanan Makanan",
    "DELIVERY": "Pengiriman & Kelengkapan Pesanan",
    "PAYMENT": "Pembayaran & Tagihan",
    "GENERAL": "Keluhan Umum Layanan",
}


@dataclass(frozen=True, slots=True)
class ComplaintWorkflowOutcome:
    """Deterministic output produced by ComplaintEscalationWorkflow for SharedAgentHarness."""

    reply: str
    status: AgentStatus = "completed"
    is_fallback: bool = False
    pending_confirmation: dict[str, EntityScalar] | None = None
    tools_called: list[str] = field(default_factory=list)
    tool_results: list[ToolResultRecord] = field(default_factory=list)
    sources: list[RagSourceItem] = field(default_factory=list)


def _extract_wrapped_json(content_for_llm: str) -> dict[str, Any]:
    """Extract JSON object from wrap_tool_output(...) payload safely."""
    start = content_for_llm.find("{")
    end = content_for_llm.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return {}
    try:
        parsed = json.loads(content_for_llm[start : end + 1])
    except ValueError:
        return {}
    return parsed if isinstance(parsed, dict) else {}


def _classify_complaint(message: str) -> tuple[str, bool]:
    """Return (category, is_food_safety) deterministically."""
    is_food_safety = bool(_FOOD_SAFETY_RE.search(message))
    if is_food_safety or _FOOD_QUALITY_RE.search(message):
        return "FOOD_QUALITY", is_food_safety
    if _DELIVERY_RE.search(message):
        return "DELIVERY", False
    if _PAYMENT_RE.search(message):
        return "PAYMENT", False
    return "GENERAL", False


def _build_idempotency_key(
    *,
    session_id: str,
    actor: AgentTrustedActor,
    category: str,
    summary: str,
    draft_created_at: str = "",
) -> str:
    normalized = re.sub(r"\s+", " ", summary.strip().lower())
    actor_anchor = actor.principal_id or actor.verified_phone or actor.role
    anchor = f"{session_id}|{actor_anchor}|{category}|{normalized}"
    if draft_created_at.strip():
        anchor = f"{anchor}|{draft_created_at.strip()}"
    digest = hashlib.sha256(anchor.encode()).hexdigest()[:24]
    return f"cmp_{digest}"


def _resolve_wire_channel(actor: AgentTrustedActor) -> str:
    if actor.audience == "internal":
        return "INTERNAL"
    return "WHATSAPP" if actor.channel == "whatsapp" else "WEB"


def _resolve_customer_name(actor: AgentTrustedActor, verified_order_name: str | None = None) -> str:
    if verified_order_name and verified_order_name.strip():
        return verified_order_name.strip()[:120]
    if actor.audience == "internal":
        return f"Tim Internal ({actor.role})"
    if actor.principal_id and actor.principal_id.strip():
        return f"Pelanggan ({actor.principal_id.strip()[:48]})"
    return "Pelanggan Catering Si Kembar"


def _is_expired(expires_at_raw: EntityScalar | None, now: datetime) -> bool:
    """Fail-closed expiry check: missing or malformed timestamps require fresh confirmation."""
    if not isinstance(expires_at_raw, str) or not expires_at_raw.strip():
        return True
    try:
        parsed = datetime.fromisoformat(expires_at_raw.replace("Z", "+00:00"))
    except ValueError:
        return True
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return now >= parsed


class ComplaintEscalationWorkflow:
    """Mandatory deterministic state machine for complaint intake, confirmation & escalation.

    Guarantees:
    - Zero database writes before explicit user confirmation.
    - Deterministic idempotency_key bound to session & complaint payload (zero duplicates).
    - Honest reporting of partial failures when ticket succeeds but outbox notification fails.
    - Never promises automatic refunds, unilateral compensation, or automatic case closure.
    """

    def __init__(
        self,
        *,
        tool_executor: ScopedToolExecutor,
        now_fn: Callable[[], datetime] | None = None,
        confirmation_ttl_minutes: int = DEFAULT_CONFIRMATION_TTL_MINUTES,
    ) -> None:
        self._tool_executor = tool_executor
        self._now = now_fn or (lambda: datetime.now(UTC))
        self._ttl_minutes = confirmation_ttl_minutes

    def now(self) -> datetime:
        """Return the workflow clock so routing and expiry checks share one time source."""
        return self._now()

    async def execute(
        self,
        *,
        message: str,
        conversation_id: str,
        actor: AgentTrustedActor,
        allowed_tools: Sequence[str],
        active_workflow: ActiveWorkflowState | None,
        request_id: str,
    ) -> ComplaintWorkflowOutcome:
        stripped = message.strip()
        is_pending_complaint = (
            active_workflow is not None
            and active_workflow.workflow_type == COMPLAINT_WORKFLOW_TYPE
            and active_workflow.pending_confirmation
        )

        # Case A: Explicit ticket status lookup (CMP-...) or general status query without CMP code
        # when not confirming a pending write (prevents creating a spurious complaint draft).
        ticket_match = _TICKET_NUMBER_RE.search(stripped)
        if not is_pending_complaint and (ticket_match or _STATUS_LOOKUP_INTENT_RE.search(stripped)):
            return await self._handle_status_lookup(
                ticket_number=ticket_match.group(1).upper() if ticket_match else None,
                conversation_id=conversation_id,
                actor=actor,
                allowed_tools=allowed_tools,
                request_id=request_id,
            )

        # Case B: Pending confirmation turn (confirm / cancel / refine).
        if is_pending_complaint and active_workflow is not None:
            return await self._handle_confirmation_turn(
                message=stripped,
                conversation_id=conversation_id,
                actor=actor,
                allowed_tools=allowed_tools,
                active_workflow=active_workflow,
                request_id=request_id,
            )

        # Case C: Initial complaint intake (strictly zero DB writes).
        return await self._handle_intake_turn(
            message=stripped,
            conversation_id=conversation_id,
            actor=actor,
            allowed_tools=allowed_tools,
            request_id=request_id,
        )

    async def _handle_status_lookup(
        self,
        *,
        ticket_number: str | None,
        conversation_id: str,
        actor: AgentTrustedActor,
        allowed_tools: Sequence[str],
        request_id: str,
    ) -> ComplaintWorkflowOutcome:
        target_label = f" {ticket_number}" if ticket_number else ""
        if "get_complaint_status" not in frozenset(allowed_tools):
            return ComplaintWorkflowOutcome(
                reply=(
                    f"Untuk memeriksa status tiket keluhan{target_label}, diperlukan identitas "
                    "pelanggan yang terverifikasi (akun pelanggan atau nomor WhatsApp terdaftar). "
                    "Silakan lakukan verifikasi nomor pesanan terlebih dahulu, atau sebutkan nomor "
                    "tiket (`CMP-...`) langsung kepada admin Catering Si Kembar."
                ),
                status="clarification",
            )

        lookup_args: dict[str, Any] = {"limit": 5}
        if ticket_number:
            lookup_args["ticket_number"] = ticket_number

        outcome = await self._tool_executor.execute(
            tool_name="get_complaint_status",
            raw_arguments=lookup_args,
            actor=actor,
            allowed_tools=allowed_tools,
            conversation_id=conversation_id,
            request_id=request_id,
        )
        tools_called = ["get_complaint_status"] if outcome.status != "forbidden" else []
        first_src = outcome.sources[0] if outcome.sources else None
        tool_results = [
            ToolResultRecord(
                tool_name="get_complaint_status",
                status=outcome.status,
                source=first_src.source if first_src else None,
                reference_id=first_src.reference_id if first_src else None,
                forbidden=outcome.forbidden,
                not_found=outcome.not_found,
            )
        ]

        if outcome.forbidden:
            return ComplaintWorkflowOutcome(
                reply=(
                    EXTERNAL_TOOL_FORBIDDEN_REPLY
                    if actor.audience == "external"
                    else FORBIDDEN_DATA_REPLY
                ),
                tools_called=tools_called,
                tool_results=tool_results,
            )
        if outcome.status == "unavailable":
            return ComplaintWorkflowOutcome(
                reply=(
                    f"Layanan pengecekan status tiket{target_label} sedang tidak dapat "
                    "dijangkau. Silakan coba beberapa saat lagi atau hubungi admin "
                    "Catering Si Kembar."
                ),
                status="fallback",
                is_fallback=True,
                tools_called=tools_called,
                tool_results=tool_results,
            )
        if outcome.not_found or outcome.status != "ok":
            not_found_msg = (
                f"Tiket keluhan {ticket_number} tidak ditemukan pada data yang dapat "
                "Anda akses. Pastikan nomor tiket sudah benar atau konfirmasi langsung ke admin."
                if ticket_number
                else (
                    "Belum ada tiket keluhan yang tercatat pada akun Anda. Jika Anda memiliki "
                    "nomor tiket (`CMP-...`), silakan sebutkan kodenya agar saya bantu cek."
                )
            )
            return ComplaintWorkflowOutcome(
                reply=not_found_msg,
                tools_called=tools_called,
                tool_results=tool_results,
            )

        wrapped = _extract_wrapped_json(outcome.content_for_llm)
        data = wrapped.get("data")
        tickets: list[Mapping[str, Any]] = []
        if isinstance(data, list):
            tickets = [item for item in data if isinstance(item, Mapping)]
        elif isinstance(data, Mapping):
            tickets = [data]

        if not tickets:
            return ComplaintWorkflowOutcome(
                reply=(
                    f"Tiket keluhan {ticket_number} tidak ditemukan."
                    if ticket_number
                    else "Belum ada tiket keluhan yang ditemukan pada data Anda."
                ),
                tools_called=tools_called,
                tool_results=tool_results,
                sources=list(outcome.sources),
            )

        if ticket_number is None and len(tickets) > 1:
            lines = ["Daftar tiket keluhan terbaru Anda:"]
            for item in tickets[:5]:
                t_num = str(item.get("ticketNumber") or "-")
                t_status = str(item.get("status") or "OPEN")
                t_cat = _CATEGORY_LABELS.get(str(item.get("category") or "GENERAL"), "Keluhan")
                lines.append(f"- **{t_num}** ({t_cat}), status: **{t_status}**")
            lines.append("\nSebutkan nomor tiket (`CMP-...`) jika ingin melihat detail tertentu.")
            return ComplaintWorkflowOutcome(
                reply="\n".join(lines),
                tools_called=tools_called,
                tool_results=tool_results,
                sources=list(outcome.sources),
            )

        ticket = tickets[0]
        t_num = str(ticket.get("ticketNumber") or ticket_number or "-")
        t_status = str(ticket.get("status") or "OPEN")
        t_cat = _CATEGORY_LABELS.get(str(ticket.get("category") or "GENERAL"), "Keluhan")
        priority = " (Prioritas Tinggi)" if ticket.get("needsAttention") else ""
        return ComplaintWorkflowOutcome(
            reply=(
                f"Status tiket keluhan **{t_num}**{priority}:\n"
                f"- Kategori: {t_cat}\n"
                f"- Status saat ini: **{t_status}**\n\n"
                "Tim admin Catering Si Kembar meninjau setiap tiket secara langsung sesuai antrean."
            ),
            tools_called=tools_called,
            tool_results=tool_results,
            sources=list(outcome.sources),
        )

    async def _handle_intake_turn(
        self,
        *,
        message: str,
        conversation_id: str,
        actor: AgentTrustedActor,
        allowed_tools: Sequence[str],
        request_id: str,
    ) -> ComplaintWorkflowOutcome:
        category, is_food_safety = _classify_complaint(message)
        tools_called: list[str] = []
        tool_results: list[ToolResultRecord] = []
        sources: list[RagSourceItem] = []

        # 1. Run AI-03 sentiment analysis (best-effort, never blocks complaint intake).
        sentiment_upper = "NEGATIVE"
        sentiment_needs_attention = False
        if "predict_sentiment" in frozenset(allowed_tools):
            sent_outcome = await self._tool_executor.execute(
                tool_name="predict_sentiment",
                raw_arguments={"text": message},
                actor=actor,
                allowed_tools=allowed_tools,
                conversation_id=conversation_id,
                request_id=request_id,
            )
            if sent_outcome.status != "forbidden":
                tools_called.append("predict_sentiment")
            first_src = sent_outcome.sources[0] if sent_outcome.sources else None
            tool_results.append(
                ToolResultRecord(
                    tool_name="predict_sentiment",
                    status=sent_outcome.status,
                    source=first_src.source if first_src else None,
                    reference_id=first_src.reference_id if first_src else None,
                )
            )
            sources.extend(sent_outcome.sources)
            if sent_outcome.status == "ok":
                wrapped = _extract_wrapped_json(sent_outcome.content_for_llm)
                sent_data = wrapped.get("data")
                if isinstance(sent_data, Mapping):
                    raw_sent = str(sent_data.get("sentiment") or "negative").upper()
                    sentiment_upper = "POSITIVE" if raw_sent == "POSITIVE" else "NEGATIVE"
                    sentiment_needs_attention = bool(sent_data.get("needsAttention", False))

        needs_attention = bool(
            sentiment_needs_attention or is_food_safety or category == "FOOD_QUALITY"
        )

        # 2. Optional verified order lookup ONLY when an explicit ORD-... code is provided
        # AND actor is authorized to call get_order_details (never forced on general complaints).
        order_match = _ORDER_NUMBER_RE.search(message)
        verified_order_number: str | None = None
        verified_customer_name: str | None = None
        order_note = ""

        if order_match:
            candidate_order = order_match.group(1).upper()
            if "get_order_details" in frozenset(allowed_tools):
                order_outcome = await self._tool_executor.execute(
                    tool_name="get_order_details",
                    raw_arguments={"query": candidate_order, "limit": 1},
                    actor=actor,
                    allowed_tools=allowed_tools,
                    conversation_id=conversation_id,
                    request_id=request_id,
                )
                if order_outcome.status != "forbidden":
                    tools_called.append("get_order_details")
                first_src = order_outcome.sources[0] if order_outcome.sources else None
                tool_results.append(
                    ToolResultRecord(
                        tool_name="get_order_details",
                        status=order_outcome.status,
                        source=first_src.source if first_src else None,
                        reference_id=first_src.reference_id if first_src else None,
                        forbidden=order_outcome.forbidden,
                        not_found=order_outcome.not_found,
                    )
                )
                sources.extend(order_outcome.sources)
                if order_outcome.status == "ok":
                    wrapped = _extract_wrapped_json(order_outcome.content_for_llm)
                    data = wrapped.get("data")
                    record: Mapping[str, Any] | None = None
                    if isinstance(data, list) and data and isinstance(data[0], Mapping):
                        record = data[0]
                    elif isinstance(data, Mapping):
                        record = data
                    if record is not None:
                        verified_order_number = str(record.get("orderNumber") or candidate_order)
                        raw_cname = record.get("customerName")
                        if isinstance(raw_cname, str) and raw_cname.strip():
                            verified_customer_name = raw_cname.strip()
                else:
                    order_note = (
                        f"\n- Catatan pesanan: Nomor {candidate_order} belum dapat diverifikasi "
                        "otomatis, namun keluhan tetap dapat kami catat untuk ditinjau admin."
                    )
            else:
                order_note = (
                    f"\n- Catatan pesanan: Referensi {candidate_order} dicatat dalam ringkasan "
                    "(verifikasi detail pesanan memerlukan identitas pelanggan terdaftar)."
                )

        summary = message[:950]
        now_dt = self._now()
        draft_created_at = now_dt.isoformat().replace("+00:00", "Z")
        idempotency_key = _build_idempotency_key(
            session_id=conversation_id,
            actor=actor,
            category=category,
            summary=summary,
            draft_created_at=draft_created_at,
        )
        expires_at = (
            (now_dt + timedelta(minutes=self._ttl_minutes)).isoformat().replace("+00:00", "Z")
        )
        customer_name = _resolve_customer_name(actor, verified_customer_name)

        pending_confirmation: dict[str, EntityScalar] = {
            "workflow_type": COMPLAINT_WORKFLOW_TYPE,
            "session_id": conversation_id,
            "audience": actor.audience,
            "role": actor.role,
            "principal_id": actor.principal_id or "",
            "verified_phone": actor.verified_phone or "",
            "category": category,
            "summary": summary,
            "sentiment": sentiment_upper,
            "needs_attention": needs_attention,
            "order_number": verified_order_number or "",
            "customer_name": customer_name,
            "idempotency_key": idempotency_key,
            "draft_created_at": draft_created_at,
            "expires_at": expires_at,
        }

        reply = self._format_intake_confirmation_reply(
            category=category,
            is_food_safety=is_food_safety,
            needs_attention=needs_attention,
            summary=summary,
            verified_order_number=verified_order_number,
            order_note=order_note,
        )

        return ComplaintWorkflowOutcome(
            reply=reply,
            status="completed",
            pending_confirmation=pending_confirmation,
            tools_called=tools_called,
            tool_results=tool_results,
            sources=sources,
        )

    async def _handle_confirmation_turn(
        self,
        *,
        message: str,
        conversation_id: str,
        actor: AgentTrustedActor,
        allowed_tools: Sequence[str],
        active_workflow: ActiveWorkflowState,
        request_id: str,
    ) -> ComplaintWorkflowOutcome:
        reply_kind = classify_workflow_reply(
            message, paused=is_complaint_draft_paused(active_workflow)
        )
        entities = {
            key: value
            for key, value in active_workflow.verified_entities.items()
            if key != COMPLAINT_DRAFT_PAUSED_KEY
        }

        # 1. Explicit cancel -> clear pending state with zero writes.
        if reply_kind == "cancel":
            return ComplaintWorkflowOutcome(
                reply=(
                    "Baik, pembuatan tiket keluhan telah dibatalkan dan belum ada data yang "
                    "disimpan. Jika suatu saat Anda membutuhkan bantuan atau ingin melaporkan "
                    "keluhan lagi, silakan beri tahu kami."
                ),
                status="completed",
                pending_confirmation=None,
            )

        # PR #132 M5-5: Check expiry BEFORE handling non-confirm follow-up details so an old
        # expired draft is never revived by unrelated messages like "halo" or "terima kasih".
        if _is_expired(entities.get("expires_at"), self._now()) and reply_kind != "confirm":
            return await self._handle_intake_turn(
                message=message,
                conversation_id=conversation_id,
                actor=actor,
                allowed_tools=allowed_tools,
                request_id=request_id,
            )

        # 2. Explicit confirmation -> validate session, actor identity & expiry, then persist.
        if reply_kind == "confirm":
            bound_session = str(entities.get("session_id") or "")
            bound_audience = str(entities.get("audience") or "")
            bound_role = str(entities.get("role") or "")
            has_bound_principal = "principal_id" in entities
            bound_principal = str(entities.get("principal_id") or "")
            has_bound_phone = "verified_phone" in entities
            bound_phone = str(entities.get("verified_phone") or "")

            identity_mismatch = (
                (bool(bound_session) and bound_session != conversation_id)
                or (bool(bound_audience) and bound_audience != actor.audience)
                or (bool(bound_role) and bound_role != actor.role)
                or (has_bound_principal and bound_principal != (actor.principal_id or ""))
                or (has_bound_phone and bound_phone != (actor.verified_phone or ""))
            )
            if identity_mismatch:
                return ComplaintWorkflowOutcome(
                    reply=(
                        "Sesi atau identitas konfirmasi tiket keluhan tidak cocok dengan sesi ini. "
                        "Mohon sampaikan ulang keluhan Anda agar kami dapat menyiapkan konfirmasi "
                        "tiket baru dengan aman."
                    ),
                    status="clarification",
                    pending_confirmation=None,
                )

            if _is_expired(entities.get("expires_at"), self._now()):
                refreshed = dict(entities)
                refreshed["expires_at"] = (
                    (self._now() + timedelta(minutes=self._ttl_minutes))
                    .isoformat()
                    .replace("+00:00", "Z")
                )
                return ComplaintWorkflowOutcome(
                    reply=(
                        "Batas waktu konfirmasi tiket keluhan sebelumnya telah berakhir. "
                        "Apakah Anda masih ingin membuat tiket keluhan dengan ringkasan tersebut? "
                        "Balas **'Ya, konfirmasi'** untuk melanjutkan atau **'Batal'**."
                    ),
                    status="clarification",
                    pending_confirmation=refreshed,
                )

            category = str(entities.get("category") or "GENERAL")
            if category not in {"DELIVERY", "FOOD_QUALITY", "PAYMENT", "GENERAL"}:
                category = "GENERAL"
            summary = str(entities.get("summary") or message).strip()
            if len(summary) < 5:
                summary = f"Keluhan pelanggan: {summary}"
            sentiment_raw = str(entities.get("sentiment") or "NEGATIVE").upper()
            sentiment = "POSITIVE" if sentiment_raw == "POSITIVE" else "NEGATIVE"
            needs_attention = bool(entities.get("needs_attention", category == "FOOD_QUALITY"))
            order_number = str(entities.get("order_number") or "").strip() or None
            customer_name = str(entities.get("customer_name") or "").strip() or (
                _resolve_customer_name(actor)
            )
            idempotency_key = str(entities.get("idempotency_key") or "").strip()
            if len(idempotency_key) < 8:
                idempotency_key = _build_idempotency_key(
                    session_id=conversation_id,
                    actor=actor,
                    category=category,
                    summary=summary,
                )

            tool_args: dict[str, Any] = {
                "idempotency_key": idempotency_key,
                "customer_name": customer_name,
                "summary": summary,
                "channel": _resolve_wire_channel(actor),
                "category": category,
                "sentiment": sentiment,
                "needs_attention": needs_attention,
            }
            if order_number:
                tool_args["order_number"] = order_number

            try:
                outcome = await self._tool_executor.execute(
                    tool_name="create_complaint_ticket",
                    raw_arguments=tool_args,
                    actor=actor,
                    allowed_tools=allowed_tools,
                    conversation_id=conversation_id,
                    request_id=request_id,
                )
            except (RagTimeoutError, RagUpstreamError):
                return ComplaintWorkflowOutcome(
                    reply=(
                        "Mohon maaf, layanan pencatatan tiket keluhan sedang mengalami gangguan "
                        "sementara sehingga tiket belum berhasil disimpan. Draf keluhan Anda masih "
                        "tersimpan, balas **'Ya, konfirmasi'** beberapa saat lagi untuk mencoba "
                        "kembali, atau hubungi admin Catering Si Kembar secara langsung."
                    ),
                    status="fallback",
                    is_fallback=True,
                    pending_confirmation=dict(entities),
                    tools_called=["create_complaint_ticket"],
                    tool_results=[
                        ToolResultRecord(
                            tool_name="create_complaint_ticket",
                            status="unavailable",
                        )
                    ],
                )
            tools_called = ["create_complaint_ticket"] if outcome.status != "forbidden" else []
            first_src = outcome.sources[0] if outcome.sources else None
            tool_results = [
                ToolResultRecord(
                    tool_name="create_complaint_ticket",
                    status=outcome.status,
                    source=first_src.source if first_src else None,
                    reference_id=first_src.reference_id if first_src else None,
                    forbidden=outcome.forbidden,
                    not_found=outcome.not_found,
                )
            ]

            if outcome.forbidden:
                return ComplaintWorkflowOutcome(
                    reply=(
                        EXTERNAL_TOOL_FORBIDDEN_REPLY
                        if actor.audience == "external"
                        else FORBIDDEN_DATA_REPLY
                    ),
                    status="access_denied",
                    pending_confirmation=None,
                    tools_called=tools_called,
                    tool_results=tool_results,
                )
            if outcome.status != "ok":
                # PR #132 M5-3: Preserve pending_confirmation (with the same idempotency_key)
                # on transient backend failures so the user can retry once service recovers.
                return ComplaintWorkflowOutcome(
                    reply=(
                        "Mohon maaf, layanan pencatatan tiket keluhan sedang mengalami gangguan "
                        "sementara sehingga tiket belum berhasil disimpan. Draf keluhan Anda masih "
                        "tersimpan, balas **'Ya, konfirmasi'** beberapa saat lagi untuk mencoba "
                        "kembali, atau hubungi admin Catering Si Kembar secara langsung."
                    ),
                    status="fallback",
                    is_fallback=True,
                    pending_confirmation=dict(entities),
                    tools_called=tools_called,
                    tool_results=tool_results,
                )

            wrapped = _extract_wrapped_json(outcome.content_for_llm)
            data = wrapped.get("data")
            payload = data if isinstance(data, Mapping) else {}
            ticket_raw = payload.get("ticket")
            ticket = ticket_raw if isinstance(ticket_raw, Mapping) else {}
            fallback_ref = first_src.reference_id if first_src is not None else None
            ticket_number = str(ticket.get("ticketNumber") or fallback_ref or "CMP")
            is_duplicate = bool(payload.get("isDuplicate", False))
            notification_status = str(payload.get("notificationStatus") or "queued").lower()
            partial_success = bool(payload.get("partialSuccess", False)) or (
                notification_status == "failed"
            )

            reply = self._format_escalation_result_reply(
                ticket_number=ticket_number,
                category=category,
                needs_attention=needs_attention,
                is_duplicate=is_duplicate,
                notification_status=notification_status,
                partial_success=partial_success,
            )
            return ComplaintWorkflowOutcome(
                reply=reply,
                status="completed",
                pending_confirmation=None,
                tools_called=tools_called,
                tool_results=tool_results,
                sources=list(outcome.sources),
            )

        # 3. Ambiguous short reply ("jangan batalkan", "tidak, buatkan") -> ask again, draft as is.
        if reply_kind == "unclear":
            return ComplaintWorkflowOutcome(
                reply=(
                    "Draf keluhan Anda masih tersimpan dan belum dibuat menjadi tiket.\n"
                    f"- Ringkasan: {entities.get('summary') or '-'}\n\n"
                    "Balas **'Ya, konfirmasi'** untuk membuat tiket atau **'Batal'** untuk "
                    "membatalkan."
                ),
                status="clarification",
                pending_confirmation=dict(entities),
            )

        # 4. User provided additional detail before confirming -> refresh summary (0 writes).
        prior_summary = str(entities.get("summary") or "").strip()
        merged_summary = f"{prior_summary} | Tambahan: {message}".strip(" |")[:950]
        category, is_food_safety = _classify_complaint(merged_summary)
        needs_attention = bool(
            entities.get("needs_attention", False) or is_food_safety or category == "FOOD_QUALITY"
        )

        # If the user supplied an ORD-... reference in the follow-up detail, capture/verify it.
        verified_order_number = str(entities.get("order_number") or "").strip() or None
        customer_name = str(entities.get("customer_name") or "").strip() or _resolve_customer_name(
            actor
        )
        order_note = ""
        detail_tools_called: list[str] = []
        detail_tool_results: list[ToolResultRecord] = []
        detail_sources: list[RagSourceItem] = []

        order_match = _ORDER_NUMBER_RE.search(message)
        if order_match:
            candidate_order = order_match.group(1).upper()
            if "get_order_details" in frozenset(allowed_tools):
                order_outcome = await self._tool_executor.execute(
                    tool_name="get_order_details",
                    raw_arguments={"query": candidate_order, "limit": 1},
                    actor=actor,
                    allowed_tools=allowed_tools,
                    conversation_id=conversation_id,
                    request_id=request_id,
                )
                if order_outcome.status != "forbidden":
                    detail_tools_called.append("get_order_details")
                detail_src = order_outcome.sources[0] if order_outcome.sources else None
                detail_tool_results.append(
                    ToolResultRecord(
                        tool_name="get_order_details",
                        status=order_outcome.status,
                        source=detail_src.source if detail_src else None,
                        reference_id=detail_src.reference_id if detail_src else None,
                        forbidden=order_outcome.forbidden,
                        not_found=order_outcome.not_found,
                    )
                )
                detail_sources.extend(order_outcome.sources)
                if order_outcome.status == "ok":
                    wrapped = _extract_wrapped_json(order_outcome.content_for_llm)
                    data = wrapped.get("data")
                    record: Mapping[str, Any] | None = None
                    if isinstance(data, list) and data and isinstance(data[0], Mapping):
                        record = data[0]
                    elif isinstance(data, Mapping):
                        record = data
                    if record is not None:
                        verified_order_number = str(record.get("orderNumber") or candidate_order)
                        raw_cname = record.get("customerName")
                        if isinstance(raw_cname, str) and raw_cname.strip():
                            customer_name = raw_cname.strip()
                else:
                    order_note = (
                        f"\n- Catatan pesanan: Nomor {candidate_order} belum dapat diverifikasi "
                        "otomatis, namun dicatat dalam ringkasan keluhan untuk ditinjau admin."
                    )
            else:
                order_note = (
                    f"\n- Catatan pesanan: Referensi {candidate_order} dicatat dalam ringkasan "
                    "(verifikasi detail pesanan memerlukan identitas pelanggan terdaftar)."
                )

        draft_created_at = str(entities.get("draft_created_at") or "").strip()
        new_idempotency = _build_idempotency_key(
            session_id=conversation_id,
            actor=actor,
            category=category,
            summary=merged_summary,
            draft_created_at=draft_created_at,
        )
        updated: dict[str, EntityScalar] = {
            **entities,
            "workflow_type": COMPLAINT_WORKFLOW_TYPE,
            "session_id": conversation_id,
            "audience": actor.audience,
            "role": actor.role,
            "principal_id": actor.principal_id or "",
            "verified_phone": actor.verified_phone or "",
            "category": category,
            "summary": merged_summary,
            "needs_attention": needs_attention,
            "order_number": verified_order_number or "",
            "customer_name": customer_name,
            "idempotency_key": new_idempotency,
            "draft_created_at": draft_created_at,
            "expires_at": (
                (self._now() + timedelta(minutes=self._ttl_minutes))
                .isoformat()
                .replace("+00:00", "Z")
            ),
        }
        return ComplaintWorkflowOutcome(
            reply=self._format_intake_confirmation_reply(
                category=category,
                is_food_safety=is_food_safety,
                needs_attention=needs_attention,
                summary=merged_summary,
                verified_order_number=verified_order_number,
                order_note=order_note,
            ),
            status="completed",
            pending_confirmation=updated,
            tools_called=detail_tools_called,
            tool_results=detail_tool_results,
            sources=detail_sources,
        )

    @staticmethod
    def _format_intake_confirmation_reply(
        *,
        category: str,
        is_food_safety: bool,
        needs_attention: bool,
        summary: str,
        verified_order_number: str | None,
        order_note: str,
    ) -> str:
        category_label = _CATEGORY_LABELS.get(category, "Keluhan Umum Layanan")
        safety_block = ""
        if is_food_safety:
            safety_block = (
                "\n\n**Penting terkait keamanan pangan:** Mohon segera hentikan konsumsi "
                "makanan yang terdampak demi keselamatan Anda. Laporan ini kami tandai "
                "sebagai **prioritas tinggi** untuk segera ditinjau admin/pemilik."
            )
        priority_label = "Prioritas Tinggi" if needs_attention else "Normal"
        order_line = (
            f"\n- Referensi pesanan terverifikasi: **{verified_order_number}**"
            if verified_order_number
            else ""
        )
        return (
            "Mohon maaf atas ketidaknyamanan yang Anda alami. Kami menanggapi keluhan Anda "
            "dengan serius."
            f"{safety_block}\n\n"
            "Berikut ringkasan keluhan yang siap kami catat:\n"
            f"- Kategori: **{category_label}** ({priority_label})\n"
            f"- Ringkasan: {summary}"
            f"{order_line}{order_note}\n\n"
            "Belum ada tiket yang dibuat sebelum Anda mengonfirmasi. Apakah Anda setuju untuk "
            "membuat tiket keluhan dan meneruskannya ke admin Catering Si Kembar? "
            "Silakan balas **'Ya, konfirmasi'** untuk melanjutkan atau **'Batal'** untuk "
            "membatalkan.\n\n"
            "_Catatan: Keputusan tindak lanjut atau penanganan lanjutan akan ditinjau langsung "
            "oleh admin Catering Si Kembar._"
        )

    @staticmethod
    def _format_escalation_result_reply(
        *,
        ticket_number: str,
        category: str,
        needs_attention: bool,
        is_duplicate: bool,
        notification_status: str,
        partial_success: bool,
    ) -> str:
        category_label = _CATEGORY_LABELS.get(category, "Keluhan Umum Layanan")
        priority_note = " (Prioritas Tinggi)" if needs_attention else ""

        if is_duplicate:
            base = (
                f"Tiket keluhan **{ticket_number}**{priority_note} ({category_label}) sudah "
                "tercatat sebelumnya pada sistem kami, sehingga tidak dibuat tiket duplikat."
            )
        else:
            base = (
                f"Terima kasih atas konfirmasinya. Tiket keluhan **{ticket_number}**"
                f"{priority_note} ({category_label}) telah berhasil disimpan."
            )

        if partial_success:
            notif_line = (
                "\n\n**Status pemberitahuan admin (Partial Success):** Tiket Anda sudah tersimpan "
                "di sistem, namun **notifikasi otomatis ke admin gagal terkirim**. Mohon hubungi "
                f"admin Catering Si Kembar secara langsung dengan menyebutkan nomor tiket "
                f"**{ticket_number}** agar segera ditangani."
            )
        elif notification_status == "sent":
            notif_line = (
                "\n\nNotifikasi eskalasi ke admin Catering Si Kembar telah terkirim untuk "
                "ditinjau langsung oleh tim kami."
            )
        else:
            notif_line = (
                "\n\nNotifikasi eskalasi ke admin Catering Si Kembar telah masuk antrean "
                "pengiriman untuk segera ditinjau langsung oleh tim kami."
            )

        return (
            f"{base}{notif_line}\n\n"
            "_Tindak lanjut dan keputusan penyelesaian keluhan sepenuhnya berada pada peninjauan "
            "admin Catering Si Kembar._"
        )
