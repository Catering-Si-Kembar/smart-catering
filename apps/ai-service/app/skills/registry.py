from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import TYPE_CHECKING, Final

from app.contracts import SpecializedAgentId
from app.skills.loader import DEFAULT_MAX_SKILL_CHARS, load_skill_manifest
from app.skills.schemas import (
    KNOWN_V2_TOOL_NAMES,
    LoadedSkill,
    SkillAgentScope,
    SkillManifest,
    SkillValidationError,
    UnknownSkillError,
)

if TYPE_CHECKING:
    from app.agents.configs import AgentConfig


def _get_agent_configs() -> Mapping[SpecializedAgentId, AgentConfig]:
    from app.agents.configs import AGENT_CONFIGS

    return AGENT_CONFIGS


DEFAULT_SKILLS_ROOT: Final[Path] = Path(__file__).resolve().parent

_AGENT_ID_TO_SCOPE: Final[Mapping[SpecializedAgentId, SkillAgentScope]] = {
    "knowledge_agent": "knowledge",
    "transaction_agent": "transaction",
    "complaint_agent": "complaint",
    "operations_agent": "operations",
}

_SKILL_SELECTION_RULES: Final[
    Mapping[SpecializedAgentId, tuple[tuple[str, re.Pattern[str]], ...]]
] = {
    "knowledge_agent": (
        (
            "dietary-inquiry",
            re.compile(
                r"\b(halal|alergi|alergen|kacang|vegan|vegetarian|msg|pedas|diet|bebas\s+gluten|"
                r"tanpa\s+pengawet|sehat)\b",
                re.IGNORECASE,
            ),
        ),
        (
            "product-recommendation",
            re.compile(
                r"\b(rekomendasi|saran|cocok|favorit|terlaris|best\s*seller|pilihan\s+terbaik|"
                r"budget|anggaran|untuk\s+acara)\b",
                re.IGNORECASE,
            ),
        ),
        (
            "menu-inquiry",
            re.compile(
                r"\b(menu|paket|nasi\s*box|prasmanan|tumpeng|liwet|snack\s*box|ayam|rendang|"
                r"harga(?:nya)?|hrg(?:nya)?|brp(?:an)?|brapa(?:an)?|berapaan|isi(?:nya)?|"
                r"daftar\s+menu|katalog|lauk)\b",
                re.IGNORECASE,
            ),
        ),
        (
            "catering-faq",
            re.compile(
                r"\b(faq|minimal\s+order|min\s+order|lead\s*time|h-\d|ongkir|antar|wilayah|"
                r"area|revisi|jadwal|syarat|ketentuan)\b",
                re.IGNORECASE,
            ),
        ),
    ),
    "transaction_agent": (
        (
            "payment-inquiry",
            re.compile(
                r"\b(invoice|inv-|tagihan|bayar|pembayaran|dp|uang\s*muka|pelunasan|lunas|"
                r"transfer|rekening|refund|batal|pembatalan)\b",
                re.IGNORECASE,
            ),
        ),
        (
            "order-tracking",
            re.compile(
                # Delivery verbs alone do not mean tracking when the message asks for a calculation.
                r"^(?![\s\S]*\b(?:(?:h?itung|total)(?:kan|in|nya)?|estimasi|biaya)\b)"
                r"[\s\S]*\b(?:diantar|dikirim|diproses)\b|"
                r"\b(ord-|status\s+pesanan|status\s+order|statusnya|cek\s+pesanan|cek\s+order|"
                r"lacak|tracking|sudah\s+sampai|sampai\s+mana|pesanan\s+saya|pesananku|orderan|"
                r"pesanan\s+terbaru)\b",
                re.IGNORECASE,
            ),
        ),
        (
            "price-estimation",
            re.compile(
                r"\b(estimasi|(?:h?itung|total)(?:kan|in|nya)?|biaya|"
                r"jadi(?:nya)?\s+(?:berapa|brapa|brp)|"
                r"\d+\s*(?:box|boks|kotak|porsi|pax|orang))\b",
                re.IGNORECASE,
            ),
        ),
        (
            "order-consultation",
            re.compile(
                r"\b(pesan|pesanan|pemesanan|order|konsultasi|acara|kantor|rapat|syukuran|"
                r"pernikahan)\b",
                re.IGNORECASE,
            ),
        ),
    ),
    "complaint_agent": (
        (
            "complaint-escalation",
            re.compile(
                r"\b(cmp-|tiket|eskalasi|lapor(?:kan)?\s+(?:ke\s+)?(?:admin|owner|pemilik)|"
                r"status\s+keluhan|konfirmasi|ya\s+buat(?:kan)?)\b",
                re.IGNORECASE,
            ),
        ),
        (
            "food-quality-complaint",
            re.compile(
                r"\b(basi|bau|dingin|keras|asin|hambar|gosong|benda\s+asing|rambut|serangga|"
                r"keracunan|sakit\s+perut|mual|kualitas\s+makanan|tidak\s+layak|alergi|"
                r"higienis|higiene)\b",
                re.IGNORECASE,
            ),
        ),
        (
            "delivery-complaint",
            re.compile(
                r"\b(telat|terlambat|belum\s+sampai|belum\s+datang|kurir|pengiriman|antar|"
                r"salah\s+alamat|kurang\s+\d+|porsi\s+kurang|box\s+kurang|rusak|tumpah|"
                r"kemasan)\b",
                re.IGNORECASE,
            ),
        ),
        (
            "complaint-intake",
            re.compile(
                r"\b(komplain|keluhan|kecewa|parah|buruk|tidak\s+sesuai|masalah|kendala)\b",
                re.IGNORECASE,
            ),
        ),
    ),
    "operations_agent": (
        (
            "complaint-monitoring",
            re.compile(
                r"\b(komplain|komflain|komplen|komplein|keluhan|tiket\s+keluhan|"
                r"laporan\s+kendala|cmp-)\b",
                re.IGNORECASE,
            ),
        ),
        (
            "business-insight",
            re.compile(
                r"\b(insight|rekomendasi\s+bisnis|rekomendasi\s+operasional|evaluasi\s+bisnis|"
                r"ringkasan\s+eksekutif|saran\s+bisnis|analisis\s+bisnis)\b",
                re.IGNORECASE,
            ),
        ),
        (
            "demand-forecasting",
            re.compile(
                r"\b(forecast|prediksi|proyeksi|perkiraan\s+permintaan|minggu\s+depan|"
                r"bulan\s+depan|permintaan\s+porsi)\b",
                re.IGNORECASE,
            ),
        ),
        (
            "sales-analysis",
            re.compile(
                r"\b(omzet|omset|penjualan|revenue|pendapatan|kpi|piutang|tagihan|invoice|"
                r"melunasi|belum\s+(?:lunas|dibayar|bayar)|(?:me)?nunggak|"
                r"performa\s+penjualan|laporan\s+penjualan|top\s+menu|menu\s+terlaris)\b",
                re.IGNORECASE,
            ),
        ),
        (
            "production-planning",
            re.compile(
                r"\b(jadwal\s+produksi|jadwal\s+dapur|produksi|masak|dapur|bahan(?:\s+baku)?|resep|"
                r"belanja|kebutuhan\s+bahan|takaran|persiapan|sop|kebersihan|food\s+safety|"
                r"pengemasan|prosedur\s+dapur|standar\s+dapur|"
                r"pesanan\s+(?:terbaru|aktif|masuk)|daftar\s+pesanan|lewat\s+tanggal)\b",
                re.IGNORECASE,
            ),
        ),
    ),
}

_DEFAULT_AGENT_SKILL: Final[Mapping[SpecializedAgentId, str]] = {
    "knowledge_agent": "catering-faq",
    "transaction_agent": "order-consultation",
    "complaint_agent": "complaint-intake",
    "operations_agent": "production-planning",
}


class SkillRegistry:
    """Trusted-directory Agent Skills registry with progressive disclosure & version caching."""

    def __init__(
        self,
        *,
        skills_root: Path | None = None,
        known_tools: frozenset[str] = KNOWN_V2_TOOL_NAMES,
        max_skill_chars: int = DEFAULT_MAX_SKILL_CHARS,
    ) -> None:
        self._skills_root = (skills_root or DEFAULT_SKILLS_ROOT).resolve()
        self._known_tools = known_tools
        self._max_skill_chars = max_skill_chars
        self._manifests: dict[str, SkillManifest] = {}
        self._paths: dict[str, Path] = {}
        self._body_cache: dict[tuple[str, str, str], str] = {}
        self.discover()

    @property
    def skills_root(self) -> Path:
        return self._skills_root

    def discover(self) -> list[SkillManifest]:
        """Discover and validate all SKILL.md manifests under skills_root without caching bodies."""
        if not self._skills_root.exists() or not self._skills_root.is_dir():
            raise SkillValidationError(
                f"Trusted skills directory does not exist: {self._skills_root}"
            )

        manifests: dict[str, SkillManifest] = {}
        paths: dict[str, Path] = {}

        for skill_file in sorted(self._skills_root.rglob("SKILL.md")):
            manifest, _body = load_skill_manifest(
                skill_file,
                skills_root=self._skills_root,
                known_tools=self._known_tools,
                max_skill_chars=self._max_skill_chars,
            )
            if manifest.name in manifests:
                raise SkillValidationError(
                    f"Duplicate skill name '{manifest.name}' found in '{manifest.relative_path}'."
                )
            manifests[manifest.name] = manifest
            paths[manifest.name] = skill_file.resolve()

        self._manifests = manifests
        self._paths = paths
        self._body_cache.clear()
        return list(manifests.values())

    def all_manifests(self) -> list[SkillManifest]:
        """Return all discovered skill manifests sorted by name."""
        return [self._manifests[name] for name in sorted(self._manifests)]

    def get_manifest(self, skill_name: str) -> SkillManifest:
        """Return manifest for a registered skill or raise UnknownSkillError."""
        manifest = self._manifests.get(skill_name)
        if manifest is None:
            raise UnknownSkillError(f"Unknown skill ID: {skill_name!r}")
        return manifest

    def list_metadata_for_agent(
        self,
        agent_id: SpecializedAgentId,
        *,
        include_shared: bool = True,
    ) -> list[SkillManifest]:
        """Progressive disclosure step 1: return only metadata authorized for this agent."""
        config = _get_agent_configs()[agent_id]
        allowed_ids = frozenset(config.skill_ids)
        target_scope = _AGENT_ID_TO_SCOPE[agent_id]
        result: list[SkillManifest] = []

        for name in sorted(self._manifests):
            manifest = self._manifests[name]
            if manifest.agent == target_scope and manifest.name in allowed_ids:
                result.append(manifest)
            elif include_shared and manifest.agent == "shared":
                result.append(manifest)
        return result

    def load_body(
        self,
        skill_name: str,
        *,
        allowed_agent: SpecializedAgentId | None = None,
        max_chars: int = 3200,
    ) -> LoadedSkill:
        """Progressive disclosure step 2: load & cache SKILL.md body on-demand with budget."""
        manifest = self.get_manifest(skill_name)
        if allowed_agent is not None:
            config = _get_agent_configs()[allowed_agent]
            target_scope = _AGENT_ID_TO_SCOPE[allowed_agent]
            is_agent_skill = manifest.agent == target_scope and manifest.name in config.skill_ids
            is_shared_skill = manifest.agent == "shared"
            if not (is_agent_skill or is_shared_skill):
                raise UnknownSkillError(
                    f"Skill {skill_name!r} is not authorized for agent {allowed_agent!r}."
                )

        cache_key = (manifest.name, manifest.version, manifest.sha256)
        body = self._body_cache.get(cache_key)
        if body is None:
            skill_path = self._paths[manifest.name]
            _, loaded_body = load_skill_manifest(
                skill_path,
                skills_root=self._skills_root,
                known_tools=self._known_tools,
                max_skill_chars=self._max_skill_chars,
            )
            self._body_cache[cache_key] = loaded_body
            body = loaded_body

        truncated = False
        if max_chars > 0 and len(body) > max_chars:
            body = body[:max_chars].rstrip() + "\n[...skill content truncated to token budget]"
            truncated = True

        return LoadedSkill(manifest=manifest, body=body, truncated=truncated)

    def select_skills_for_turn(
        self,
        *,
        agent_id: SpecializedAgentId,
        message: str,
        allowed_tools: Sequence[str],
        max_skills: int = 2,
        resolved_text: str | None = None,
    ) -> list[SkillManifest]:
        """Deterministically select authorized skill(s) for a turn without extra LLM calls.

        ``resolved_text`` (the message joined with the turn it refers to) is only consulted when
        the message alone matches no skill, so an explicit request always wins.
        """
        authorized_manifests = {
            manifest.name: manifest
            for manifest in self.list_metadata_for_agent(agent_id, include_shared=False)
        }
        if not authorized_manifests:
            return []

        selected: list[SkillManifest] = []
        rules = _SKILL_SELECTION_RULES.get(agent_id, ())
        for text in (message, resolved_text):
            if selected or not text:
                continue
            for skill_name, pattern in rules:
                if skill_name not in authorized_manifests:
                    continue
                if pattern.search(text):
                    selected.append(authorized_manifests[skill_name])
                    if len(selected) >= max_skills:
                        break

        if not selected:
            default_skill = _DEFAULT_AGENT_SKILL.get(agent_id)
            if default_skill and default_skill in authorized_manifests:
                selected.append(authorized_manifests[default_skill])

        # Prefer skills whose tool candidates overlap with currently authorized tools when tied.
        allowed_tool_set = frozenset(allowed_tools)
        if len(selected) > 1 and allowed_tool_set:
            selected.sort(
                key=lambda m: 0 if (frozenset(m.tool_candidates) & allowed_tool_set) else 1
            )
        return selected[:max_skills]
