"""AI-09 intent dataset pipeline: build the V2 6-class dataset and enforce its quality gates.

Standard library only, so it also runs in CI where the ai-service venv has no pandas/sklearn.

    python scripts/intent_data/build_and_validate.py build     # needs raw sources; rewrites outputs
    python scripts/intent_data/build_and_validate.py validate  # checks committed outputs only
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import re
import sys
import unicodedata
import zipfile
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any

Row = dict[str, str]

REPO_ROOT = Path(__file__).resolve().parents[2]
INTENT_DIR = REPO_ROOT / "data" / "intent"
SOURCES_DIR = INTENT_DIR / "sources"
V1_ZIP = REPO_ROOT / "docs" / "ai-v2" / "assets" / "smart_catering_intent_dataset_v1.zip"
V1_MEMBER = "smart_catering_intent_v1/intent_dataset.csv"
LEGACY_CSV = REPO_ROOT / "data" / "synthetic" / "relevance_dataset.csv"
LEGACY_RELABEL = SOURCES_DIR / "legacy_relabel.csv"
SUPPLEMENT_CSV = SOURCES_DIR / "supplement_v2.csv"
# v2.1 training supplement, written after challenge v2 was frozen (see git history).
SUPPLEMENT_V21_CSV = SOURCES_DIR / "supplement_v2_1.csv"
# v2.3 QA/WA routing supplement (internal operations, receivables, ingredient calc, WA typos).
SUPPLEMENT_V23_CSV = SOURCES_DIR / "supplement_v2_3.csv"
CHALLENGE_CSV = INTENT_DIR / "challenge_test.csv"
# Challenge v1 was frozen, then its errors were inspected after evaluating intent_v2.0.0.
# It is kept read-only for diagnostics; it is never a reference score or a data source.
SEEN_CHALLENGE_CSV = INTENT_DIR / "archive" / "challenge_test_v1_seen.csv"
MANIFEST_JSON = INTENT_DIR / "raw_manifest.json"
REPORT_JSON = INTENT_DIR / "quality_report.json"
DEFAULT_MASSIVE = REPO_ROOT / "data" / "raw" / "massive" / "id-ID.jsonl"

DATASET_VERSION = "2.3.0"
# Rows keep the version they entered with. Earlier stages stay locked in their splits.
BASE_ROW_VERSION = "2.0.0"
V21_ROW_VERSION = "2.1.0"
V23_ROW_VERSION = "2.3.0"
SEED = 42
SPLITS = ("train", "validation", "test")
SPLIT_RATIOS = {"train": 0.8, "validation": 0.1, "test": 0.1}

INTENT_ROUTES: dict[str, str] = {
    "product_inquiry": "knowledge_agent",
    "transaction": "transaction_agent",
    "complaint": "complaint_agent",
    "business_operations": "operations_agent",
    "other": "general_handler",
    "out_of_domain": "rejection_handler",
}
INTENTS = tuple(INTENT_ROUTES)
COLUMNS = (
    "id",
    "text",
    "intent",
    "audience",
    "source",
    "group_id",
    "variant",
    "split",
    "expected_route",
    "source_reference",
    "source_record_id",
    "license",
    "context",
    "annotation_status",
    "reviewer_id",
    "ambiguity_flag",
    "dataset_version",
)
OPTIONAL_COLUMNS = frozenset({"context", "reviewer_id"})
REQUIRED_COLUMNS = tuple(c for c in COLUMNS if c not in OPTIONAL_COLUMNS)
AUDIENCES = frozenset({"internal", "external", "both"})
SOURCES = frozenset({"synthetic", "legacy", "public_adapted", "primary"})
ANNOTATION_STATUSES = frozenset(
    {
        "generated_label",
        "ai_draft_relabel",
        "source_label_mapped",
        "draft_pending_human_review",
        "human_reviewed",
    }
)

# Amazon MASSIVE scenarios that are clearly outside a catering business. takeaway/cooking are
# excluded: food ordering and recipes collide with the catering domain and need human relabel.
MASSIVE_OOD_SCENARIOS = frozenset(
    {
        "alarm",
        "audio",
        "calendar",
        "datetime",
        "email",
        "iot",
        "lists",
        "music",
        "news",
        "play",
        "qa",
        "recommendation",
        "social",
        "transport",
        "weather",
    }
)
MASSIVE_OTHER_INTENTS = frozenset({"general_greet"})
MASSIVE_PER_INTENT = 4
MASSIVE_OTHER_CAP = 20
# Source rows whose MASSIVE label does not match their text.
MASSIVE_EXCLUDE_IDS = frozenset({"1957"})  # general_greet label, but asks for an alarm
MASSIVE_WAKE_WORD = re.compile(r"\bolly\b[\s,]*", re.IGNORECASE)
# Rows touching food, ordering or payment stay out of the automatic OOD mapping.
DOMAIN_COLLISION = re.compile(
    r"makan|masak|resep|pesan|order|kater|cater|nasi|ayam|menu|restor|kue|pizza|minum|kopi|"
    r"\bteh\b|daging|sayur|telur|beras|bahan|snack|lauk|antar|kirim|bayar|tagihan|invoice|"
    r"keluh|komplain|harga|beli|jual|belanja",
    re.IGNORECASE,
)

PII_PATTERNS: dict[str, re.Pattern[str]] = {
    "phone_id": re.compile(r"(?<!\d)(?:\+?62|0)[\s-]?8\d(?:[\s-]?\d){6,11}(?!\d)"),
    "email": re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"),
    "nik_16_digit": re.compile(r"(?<!\d)\d{16}(?!\d)"),
    "street_address": re.compile(
        r"\b(?:jl|jln|jalan)\.?\s+[\w ]{2,40}\bno\.?\s*\d+", re.IGNORECASE
    ),
    "url": re.compile(r"https?://|www\.", re.IGNORECASE),
}

# Address words and fillers that v1 variants add around the same core sentence.
FILLER_TOKENS = frozenset(
    {
        "kak",
        "kakak",
        "min",
        "admin",
        "halo",
        "hai",
        "permisi",
        "ya",
        "mbak",
        "mas",
        "bapak",
        "ibu",
        "dong",
        "sih",
        "nih",
        "deh",
        "tolong",
        "saya",
        "aku",
        "sy",
        "apakah",
        "apa",
        "yang",
        "yg",
        "di",
        "ke",
        "dan",
        "untuk",
        "buat",
        "utk",
        "ini",
        "itu",
    }
)
NEAR_DUP_REPORT_THRESHOLD = 0.8
GROUP_MERGE_THRESHOLD = 0.6
V1_ATTACH_THRESHOLD = 0.75


# ---------------------------------------------------------------- text utilities


def normalize_text(text: str) -> str:
    """NFKC + casefold + punctuation/whitespace collapse; the key for exact-duplicate checks."""
    folded = unicodedata.normalize("NFKC", text).casefold()
    return re.sub(r"[^\w]+", " ", folded).strip()


def content_tokens(text: str) -> frozenset[str]:
    """Token set without address/filler words, used for near-duplicate similarity."""
    tokens = normalize_text(text).split()
    core = frozenset(t for t in tokens if t not in FILLER_TOKENS)
    return core or frozenset(tokens)


def jaccard(a: frozenset[str], b: frozenset[str]) -> float:
    if not a and not b:
        return 1.0
    return len(a & b) / len(a | b)


def grouping_similarity(a: frozenset[str], b: frozenset[str]) -> float:
    """Jaccard for grouping; short texts (< 3 content tokens) only match when identical."""
    if min(len(a), len(b)) < 3:
        return 1.0 if a == b else 0.0
    return jaccard(a, b)


def find_pii(text: str) -> list[str]:
    return [name for name, pattern in PII_PATTERNS.items() if pattern.search(text)]


BINARY_SUFFIXES = frozenset({".zip", ".gz", ".tar"})


def sha256_file(path: Path) -> str:
    """SHA256 of a file; text files hash with LF line endings so Windows and CI agree."""
    data = path.read_bytes()
    if path.suffix not in BINARY_SUFFIXES:
        data = data.replace(b"\r\n", b"\n")
    return hashlib.sha256(data).hexdigest()


def stable_rank(key: str) -> str:
    return hashlib.sha256(f"{SEED}:{key}".encode()).hexdigest()


def clean_text(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def make_row(**values: str) -> Row:
    row = {column: "" for column in COLUMNS}
    row.update(values)
    row["expected_route"] = INTENT_ROUTES[row["intent"]]
    row["dataset_version"] = row["dataset_version"] or BASE_ROW_VERSION
    return row


# ---------------------------------------------------------------- source loaders


def load_v1(zip_path: Path = V1_ZIP) -> list[Row]:
    with zipfile.ZipFile(zip_path) as archive:
        raw = archive.read(V1_MEMBER).decode("utf-8-sig")
    rows = []
    for record in csv.DictReader(io.StringIO(raw)):
        rows.append(
            make_row(
                id=f"v1-{record['id']}",
                text=clean_text(record["text"]),
                intent=record["intent"],
                audience=record["audience"],
                source="synthetic",
                group_id=record["group_id"],
                variant=record["variant"],
                split=record["split"],
                source_reference=f"docs/ai-v2/assets/{zip_path.name}:intent_dataset.csv",
                source_record_id=record["id"],
                license="internal-synthetic",
                annotation_status="generated_label",
                ambiguity_flag="0",
            )
        )
    return rows


def legacy_template_key(category: str, text: str) -> str:
    """Legacy rows were generated per category from opening templates ("Berapa harga ...").

    Rows sharing category and the first two words stay in one group, so an opening template
    seen in train is not reused in validation/test.
    """
    words = normalize_text(text).split()[:2]
    return f"LEG-{category}-{'-'.join(words)}"


def load_legacy(csv_path: Path = LEGACY_CSV, relabel_path: Path = LEGACY_RELABEL) -> list[Row]:
    with relabel_path.open(encoding="utf-8", newline="") as handle:
        relabel = {r["legacy_id"]: r for r in csv.DictReader(handle)}
    rows = []
    with csv_path.open(encoding="utf-8", newline="") as handle:
        for record in csv.DictReader(handle):
            mapping = relabel.get(record["id"])
            if mapping is None:
                raise ValueError(f"legacy row {record['id']} has no entry in {relabel_path.name}")
            rows.append(
                make_row(
                    id=f"leg-{record['id']}",
                    text=clean_text(record["text"]),
                    intent=mapping["intent"],
                    audience=mapping["audience"],
                    source="legacy",
                    group_id=legacy_template_key(record["category"], record["text"]),
                    variant=f"legacy_{record['category']}",
                    split="",
                    source_reference="data/synthetic/relevance_dataset.csv",
                    source_record_id=record["id"],
                    license="internal-synthetic",
                    annotation_status=mapping.get("annotation_status") or "ai_draft_relabel",
                    reviewer_id=mapping.get("reviewer_id") or "",
                    ambiguity_flag=mapping["ambiguity_flag"],
                )
            )
    return rows


def legacy_split_labels(relabel_path: Path = LEGACY_RELABEL) -> dict[str, str]:
    """Labels that decide the split of legacy rows: the draft label from before human review.

    Splits are balanced per intent, so using the reviewed label would reshuffle unrelated groups
    and move locked test rows into train every time a reviewer corrects a label.
    """
    with relabel_path.open(encoding="utf-8", newline="") as handle:
        return {
            f"leg-{r['legacy_id']}": r["draft_intent"] or r["intent"]
            for r in csv.DictReader(handle)
        }


def load_massive(jsonl_path: Path) -> list[Row]:
    by_intent: dict[str, list[dict[str, Any]]] = defaultdict(list)
    with jsonl_path.open(encoding="utf-8") as handle:
        for line in handle:
            record = json.loads(line)
            scenario, intent = record["scenario"], record["intent"]
            if scenario not in MASSIVE_OOD_SCENARIOS and intent not in MASSIVE_OTHER_INTENTS:
                continue
            if str(record["id"]) in MASSIVE_EXCLUDE_IDS:
                continue
            text = clean_text(MASSIVE_WAKE_WORD.sub("", record["utt"]))
            if len(text) < 3 or DOMAIN_COLLISION.search(text) or find_pii(text):
                continue
            by_intent[intent].append({**record, "clean": text})
    rows = []
    for intent in sorted(by_intent):
        candidates = sorted(by_intent[intent], key=lambda r: stable_rank(str(r["id"])))
        is_other = intent in MASSIVE_OTHER_INTENTS
        limit = MASSIVE_OTHER_CAP if is_other else MASSIVE_PER_INTENT
        seen: set[str] = set()
        for record in candidates:
            norm = normalize_text(record["clean"])
            if norm in seen:
                continue
            seen.add(norm)
            rows.append(
                make_row(
                    id=f"mas-{record['id']}",
                    text=record["clean"],
                    intent="other" if is_other else "out_of_domain",
                    audience="both",
                    source="public_adapted",
                    group_id=f"MAS-{intent}",
                    variant="public_wake_word_removed",
                    split="",
                    source_reference="AmazonScience/massive v1.1 locale id-ID",
                    source_record_id=str(record["id"]),
                    license="CC-BY-4.0",
                    annotation_status="source_label_mapped",
                    ambiguity_flag="0",
                )
            )
            if len(seen) >= limit:
                break
    return rows


def load_supplement(
    csv_path: Path = SUPPLEMENT_CSV,
    id_prefix: str = "sup",
    group_prefix: str = "SUP",
    dataset_version: str = BASE_ROW_VERSION,
) -> list[Row]:
    rows = []
    reference = csv_path.relative_to(REPO_ROOT).as_posix()
    with csv_path.open(encoding="utf-8", newline="") as handle:
        for record in csv.DictReader(handle):
            rows.append(
                make_row(
                    id=f"{id_prefix}-{record['sup_id']}",
                    text=clean_text(record["text"]),
                    intent=record["intent"],
                    audience=record["audience"],
                    source="synthetic",
                    group_id=f"{group_prefix}-{record['group_key']}",
                    variant="supplement_context" if record["context"] else "supplement",
                    split="",
                    source_reference=reference,
                    source_record_id=record["sup_id"],
                    license="internal-synthetic",
                    context=clean_text(record["context"]),
                    annotation_status=record.get("annotation_status") or "generated_label",
                    reviewer_id=record.get("reviewer_id") or "",
                    ambiguity_flag=record["ambiguity_flag"],
                    dataset_version=dataset_version,
                )
            )
    return rows


def load_supplement_v21(csv_path: Path = SUPPLEMENT_V21_CSV) -> list[Row]:
    return load_supplement(csv_path, "sup21", "SUP21", V21_ROW_VERSION)


def load_supplement_v23(csv_path: Path = SUPPLEMENT_V23_CSV) -> list[Row]:
    return load_supplement(csv_path, "sup23", "SUP23", V23_ROW_VERSION)


def read_rows(path: Path) -> list[Row]:
    with path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def write_rows(path: Path, rows: Iterable[Row]) -> None:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


# ---------------------------------------------------------------- grouping & split


class _UnionFind:
    def __init__(self, size: int) -> None:
        self.parent = list(range(size))

    def find(self, item: int) -> int:
        while self.parent[item] != item:
            self.parent[item] = self.parent[self.parent[item]]
            item = self.parent[item]
        return item

    def union(self, a: int, b: int) -> None:
        root_a, root_b = self.find(a), self.find(b)
        if root_a != root_b:
            self.parent[max(root_a, root_b)] = min(root_a, root_b)


def _candidate_index(token_sets: Sequence[frozenset[str]]) -> dict[str, list[int]]:
    index: dict[str, list[int]] = defaultdict(list)
    for position, tokens in enumerate(token_sets):
        for token in tokens:
            index[token].append(position)
    return index


def similar_pairs(
    token_sets: Sequence[frozenset[str]],
    threshold: float,
    score_fn: Callable[[frozenset[str], frozenset[str]], float] = jaccard,
) -> list[tuple[int, int, float]]:
    """All index pairs whose token Jaccard >= threshold (blocked by shared tokens)."""
    index = _candidate_index(token_sets)
    pairs = []
    for left, tokens in enumerate(token_sets):
        candidates: set[int] = set()
        for token in tokens:
            candidates.update(p for p in index[token] if p > left)
        for right in candidates:
            score = score_fn(tokens, token_sets[right])
            if score >= threshold:
                pairs.append((left, right, round(score, 3)))
    return pairs


def assign_groups(base: list[Row], new_rows: list[Row]) -> None:
    """Attach near-duplicates of locked v1 rows to that v1 group; cluster the rest together."""
    base_tokens = [content_tokens(r["text"]) for r in base]
    base_index = _candidate_index(base_tokens)
    new_tokens = [content_tokens(r["text"]) for r in new_rows]
    finder = _UnionFind(len(new_rows))
    for left, right, _ in similar_pairs(new_tokens, GROUP_MERGE_THRESHOLD, grouping_similarity):
        finder.union(left, right)
    keyed: dict[str, int] = {}
    for position, row in enumerate(new_rows):
        if row["group_id"]:
            first = keyed.setdefault(row["group_id"], position)
            finder.union(first, position)

    attached: dict[int, Row] = {}
    for position, tokens in enumerate(new_tokens):
        candidates = {p for token in tokens for p in base_index.get(token, [])}
        best = max(
            ((grouping_similarity(tokens, base_tokens[p]), p) for p in candidates),
            default=(0.0, -1),
        )
        root = finder.find(position)
        if best[0] >= V1_ATTACH_THRESHOLD and root not in attached:
            attached[root] = base[best[1]]

    clusters: dict[int, list[int]] = defaultdict(list)
    for position in range(len(new_rows)):
        clusters[finder.find(position)].append(position)
    legacy_counter = 0
    for root in sorted(clusters, key=lambda r: min(new_rows[p]["id"] for p in clusters[r])):
        members = clusters[root]
        anchor = attached.get(root)
        if anchor is not None:
            group, split = anchor["group_id"], anchor["split"]
        else:
            keyed_groups = sorted({new_rows[p]["group_id"] for p in members} - {""})
            if keyed_groups:
                group = keyed_groups[0]
            else:
                legacy_counter += 1
                group = f"NEW-{legacy_counter:03d}"
            split = ""
        for position in members:
            new_rows[position]["group_id"] = group
            new_rows[position]["split"] = split


def assign_splits(rows: list[Row], split_labels: Mapping[str, str] | None = None) -> None:
    """Group-aware ~80/10/10 split per majority intent for rows without a locked split.

    ``split_labels`` overrides the intent used for balancing (by row id), never the gold label.
    """
    labels = split_labels or {}
    groups: dict[str, list[Row]] = defaultdict(list)
    for row in rows:
        if not row["split"]:
            groups[row["group_id"]].append(row)
    by_intent: dict[str, list[str]] = defaultdict(list)
    for group_id, members in groups.items():
        majority = Counter(labels.get(r["id"], r["intent"]) for r in members).most_common(1)[0][0]
        by_intent[majority].append(group_id)
    for intent in sorted(by_intent):
        group_ids = sorted(by_intent[intent], key=stable_rank)
        total = sum(len(groups[g]) for g in group_ids)
        filled = dict.fromkeys(SPLITS, 0)
        for group_id in group_ids:
            target = max(SPLITS, key=lambda s: SPLIT_RATIOS[s] * total - filled[s])
            filled[target] += len(groups[group_id])
            for row in groups[group_id]:
                row["split"] = target


def deduplicate(base: list[Row], new_rows: list[Row]) -> tuple[list[Row], list[dict[str, str]]]:
    seen = {normalize_text(r["text"]): r["id"] for r in base}
    kept, dropped = [], []
    for row in new_rows:
        norm = normalize_text(row["text"])
        if norm in seen:
            dropped.append({"id": row["id"], "text": row["text"], "duplicate_of": seen[norm]})
            continue
        seen[norm] = row["id"]
        kept.append(row)
    return kept, dropped


# ---------------------------------------------------------------- quality gates


def validate_rows(rows: Sequence[Row], expected_split: str | None = None) -> list[str]:
    """Schema, label, required-field, enum and PII checks for one table."""
    errors = []
    seen_ids: set[str] = set()
    for row in rows:
        rid = row.get("id", "?")
        if tuple(row) != COLUMNS:
            errors.append(f"{rid}: columns differ from schema")
            continue
        missing = [c for c in REQUIRED_COLUMNS if not row[c].strip()]
        if missing:
            errors.append(f"{rid}: missing required {missing}")
        if rid in seen_ids:
            errors.append(f"{rid}: duplicate id")
        seen_ids.add(rid)
        if row["intent"] not in INTENT_ROUTES:
            errors.append(f"{rid}: invalid intent {row['intent']!r}")
        elif row["expected_route"] != INTENT_ROUTES[row["intent"]]:
            errors.append(f"{rid}: expected_route does not match intent")
        if expected_split is not None and row["split"] != expected_split:
            errors.append(f"{rid}: split {row['split']!r} in {expected_split} file")
        if row["audience"] not in AUDIENCES:
            errors.append(f"{rid}: invalid audience {row['audience']!r}")
        if row["source"] not in SOURCES:
            errors.append(f"{rid}: invalid source {row['source']!r}")
        if row["annotation_status"] not in ANNOTATION_STATUSES:
            errors.append(f"{rid}: invalid annotation_status {row['annotation_status']!r}")
        if row["annotation_status"] == "human_reviewed" and not row["reviewer_id"].strip():
            errors.append(f"{rid}: human_reviewed row needs reviewer_id")
        if row["ambiguity_flag"] not in {"0", "1"}:
            errors.append(f"{rid}: ambiguity_flag must be 0 or 1")
        pii = find_pii(row["text"]) + find_pii(row["context"])
        if pii:
            errors.append(f"{rid}: PII pattern {pii}")
    return errors


def cross_table_errors(tables: Mapping[str, Sequence[Row]]) -> list[str]:
    """Exact duplicates (normalized) and group_id overlap between any two tables."""
    errors = []
    owner_text: dict[str, tuple[str, str]] = {}
    owner_group: dict[str, str] = {}
    for name, rows in tables.items():
        for row in rows:
            norm = normalize_text(row["text"])
            previous = owner_text.get(norm)
            if previous is not None:
                errors.append(
                    f"exact duplicate: {row['id']} ({name}) = {previous[0]} ({previous[1]})"
                )
            else:
                owner_text[norm] = (row["id"], name)
            group_owner = owner_group.setdefault(row["group_id"], name)
            if group_owner != name:
                errors.append(f"group overlap: {row['group_id']} in {group_owner} and {name}")
    return sorted(set(errors))


def challenge_errors(rows: Sequence[Row]) -> list[str]:
    errors = []
    counts = Counter(r["intent"] for r in rows)
    if len(rows) < 120:
        errors.append(f"challenge set has {len(rows)} rows, needs >= 120")
    if counts["out_of_domain"] < 10:
        errors.append("challenge set needs >= 10 out_of_domain prompts")
    absent = [i for i in INTENTS if counts[i] == 0]
    if absent:
        errors.append(f"challenge set misses intents {absent}")
    return errors


def near_duplicate_report(tables: Mapping[str, Sequence[Row]], limit: int = 40) -> dict[str, Any]:
    flat = [(name, row) for name, rows in tables.items() for row in rows]
    tokens = [content_tokens(row["text"]) for _, row in flat]
    cross_split: list[dict[str, Any]] = []
    label_conflicts: list[dict[str, Any]] = []
    for left, right, score in similar_pairs(tokens, NEAR_DUP_REPORT_THRESHOLD):
        (left_name, a), (right_name, b) = flat[left], flat[right]
        pair = {
            "a": a["id"],
            "b": b["id"],
            "a_text": a["text"],
            "b_text": b["text"],
            "a_split": left_name,
            "b_split": right_name,
            "jaccard": score,
        }
        if left_name != right_name:
            cross_split.append(pair)
        if a["intent"] != b["intent"]:
            label_conflicts.append({**pair, "a_intent": a["intent"], "b_intent": b["intent"]})
    cross_split.sort(key=lambda p: (-float(p["jaccard"]), str(p["a"])))
    label_conflicts.sort(key=lambda p: (-float(p["jaccard"]), str(p["a"])))
    by_pair = Counter(f"{p['a_split']}~{p['b_split']}" for p in cross_split)
    return {
        "threshold_jaccard": NEAR_DUP_REPORT_THRESHOLD,
        "token_rule": "normalized tokens minus address/filler words",
        "cross_split_pairs": len(cross_split),
        "cross_split_pairs_by_table": dict(sorted(by_pair.items())),
        "cross_split_examples": cross_split[:limit],
        "label_conflict_pairs": len(label_conflicts),
        "label_conflict_examples": label_conflicts[:limit],
    }


def challenge_overlap(
    tables: Mapping[str, Sequence[Row]],
    challenge: Sequence[Row],
    threshold: float = 0.5,
) -> dict[str, Any]:
    """Closest training-pool neighbour of every challenge prompt (independence evidence)."""
    pool = [(content_tokens(r["text"]), r) for rows in tables.values() for r in rows]
    index = _candidate_index([tokens for tokens, _ in pool])
    close: list[dict[str, Any]] = []
    for row in challenge:
        tokens = content_tokens(row["text"])
        candidates = {p for token in tokens for p in index.get(token, [])}
        best = max(((jaccard(tokens, pool[p][0]), p) for p in candidates), default=(0.0, -1))
        if best[0] >= threshold:
            neighbour = pool[best[1]][1]
            close.append(
                {
                    "challenge_id": row["id"],
                    "challenge_text": row["text"],
                    "neighbour_id": neighbour["id"],
                    "neighbour_text": neighbour["text"],
                    "neighbour_split": neighbour["split"],
                    "jaccard": round(best[0], 3),
                }
            )
    close.sort(key=lambda c: (-float(c["jaccard"]), str(c["challenge_id"])))
    return {
        "threshold_jaccard": threshold,
        "prompts_at_or_above": len(close),
        "examples": close,
    }


def template_audit(v1_rows: Sequence[Row]) -> dict[str, Any]:
    prefixes = ("kak ", "admin ", "permisi ", "halo ", "min ", "mbak ", "mas ")
    surface: Counter[str] = Counter()
    for row in v1_rows:
        norm = normalize_text(row["text"])
        surface[next((p.strip() for p in prefixes if norm.startswith(p)), "none")] += 1
    variants = Counter(r["variant"] for r in v1_rows)
    return {
        "rows": len(v1_rows),
        "groups": len({r["group_id"] for r in v1_rows}),
        "variants": dict(sorted(variants.items())),
        "leading_address_word": dict(surface.most_common()),
        "note": (
            "Each v1 group = 2 seed sentences x 5 surface templates; the same templates are "
            "used in every split, so v1 test scores mostly measure template recall."
        ),
    }


def distribution(tables: Mapping[str, Sequence[Row]]) -> dict[str, Any]:
    return {
        name: {
            "rows": len(rows),
            "groups": len({r["group_id"] for r in rows}),
            "intent": dict(sorted(Counter(r["intent"] for r in rows).items())),
            "source": dict(sorted(Counter(r["source"] for r in rows).items())),
            "audience": dict(sorted(Counter(r["audience"] for r in rows).items())),
            "ambiguous": sum(r["ambiguity_flag"] == "1" for r in rows),
        }
        for name, rows in tables.items()
    }


# ---------------------------------------------------------------- manifest


def output_hashes() -> dict[str, str]:
    paths = [INTENT_DIR / f"{s}.csv" for s in SPLITS] + [
        CHALLENGE_CSV,
        SEEN_CHALLENGE_CSV,
    ]
    return {path.relative_to(INTENT_DIR).as_posix(): sha256_file(path) for path in paths}


def review_status(path: Path) -> dict[str, int]:
    with path.open(encoding="utf-8", newline="") as handle:
        records = list(csv.DictReader(handle))
    statuses = Counter(r.get("annotation_status") or "generated_label" for r in records)
    return dict(sorted(statuses.items()))


def legacy_review_status(relabel_path: Path = LEGACY_RELABEL) -> dict[str, int]:
    with relabel_path.open(encoding="utf-8", newline="") as handle:
        records = list(csv.DictReader(handle))
    statuses = Counter(r.get("annotation_status") or "ai_draft_relabel" for r in records)
    return dict(sorted(statuses.items()))


def build_manifest(massive_path: Path, challenge: Sequence[Row]) -> dict[str, Any]:
    reviewed = all(r["annotation_status"] == "human_reviewed" for r in challenge)
    return {
        "dataset": "smart-catering-intent",
        "dataset_version": DATASET_VERSION,
        "split_seed": SEED,
        "build_command": "python scripts/intent_data/build_and_validate.py build",
        "sources": [
            {
                "name": "Smart Catering intent dataset v1",
                "status": "imported",
                "path": "docs/ai-v2/assets/smart_catering_intent_dataset_v1.zip",
                "sha256": sha256_file(V1_ZIP),
                "license": "internal-synthetic (generated with ChatGPT, not customer data)",
                "transform": "schema extended; original split and group_id kept (test locked)",
            },
            {
                "name": "Legacy AI-02 relevance dataset",
                "status": "imported",
                "path": "data/synthetic/relevance_dataset.csv",
                "sha256": sha256_file(LEGACY_CSV),
                "relabel_map": "data/intent/sources/legacy_relabel.csv",
                "relabel_map_sha256": sha256_file(LEGACY_RELABEL),
                "license": "internal-synthetic",
                "transform": (
                    "binary label relabelled to 6 intents (AI draft; human review recorded per "
                    "row in annotation_status/reviewer_id, draft label kept in draft_intent); "
                    "exact duplicates against v1 dropped; near-duplicates grouped"
                ),
                "review_status": legacy_review_status(),
            },
            {
                "name": "Amazon MASSIVE 1.1 (id-ID)",
                "status": "imported_subset",
                "origin": (
                    "https://amazon-massive-nlu-dataset.s3.amazonaws.com/"
                    "amazon-massive-dataset-1.1.tar.gz (member 1.1/data/id-ID.jsonl)"
                ),
                "hf_dataset": "AmazonScience/massive",
                "local_raw_path": "data/raw/massive/id-ID.jsonl (git-ignored)",
                "sha256": sha256_file(massive_path),
                "license": "CC-BY-4.0 (Copyright Amazon.com Inc. or its affiliates)",
                "attribution": (
                    "FitzGerald et al. 2022, MASSIVE: A 1M-Example Multilingual NLU Dataset"
                ),
                "transform": (
                    f"out_of_domain: {MASSIVE_PER_INTENT} utterances per intent from "
                    f"{sorted(MASSIVE_OOD_SCENARIOS)}; other: general_greet (cap "
                    f"{MASSIVE_OTHER_CAP}); wake word 'olly' removed; rows mentioning food, "
                    "ordering or payment dropped; grouped by MASSIVE intent"
                ),
            },
            {
                "name": "Bitext Restaurants LLM Chatbot Training Dataset",
                "status": "available_not_imported",
                "hf_dataset": "bitext/Bitext-restaurants-llm-chatbot-training-dataset",
                "hf_revision": "f2f493259852",
                "license": "CDLA-Sharing-1.0",
                "reason": (
                    "English only; needs Indonesian adaptation plus human label review, and the "
                    "share-alike license would apply to the derived rows. Deferred."
                ),
            },
            {
                "name": "Bitext Customer Support LLM Chatbot Training Dataset",
                "status": "available_not_imported",
                "hf_dataset": "bitext/Bitext-customer-support-llm-chatbot-training-dataset",
                "hf_revision": "430d1a89bd93",
                "license": "CDLA-Sharing-1.0",
                "reason": "English e-commerce support; same adaptation and share-alike concerns.",
            },
            {
                "name": "IndoCamRest",
                "status": "not_imported",
                "hf_dataset": "SEACrowd/indocamrest",
                "license": "CC-BY-SA-4.0",
                "reason": (
                    "Restaurant-search dialogues (not catering orders), data only through a "
                    "remote-code loader script, and share-alike license. Not used."
                ),
            },
            {
                "name": "Supplement: greetings and contextual follow-ups",
                "status": "imported",
                "path": "data/intent/sources/supplement_v2.csv",
                "sha256": sha256_file(SUPPLEMENT_CSV),
                "license": "internal-synthetic",
                "transform": "written for PR #99/#100 patterns; follow-ups carry context",
            },
            {
                "name": "Supplement v2.1: targeted coverage from validation error analysis",
                "status": "imported",
                "path": "data/intent/sources/supplement_v2_1.csv",
                "sha256": sha256_file(SUPPLEMENT_V21_CSV),
                "license": "internal-synthetic",
                "review_status": review_status(SUPPLEMENT_V21_CSV),
                "transform": (
                    "written after challenge v2 was frozen; categories from the intent_v2.0.0 "
                    "validation errors and the guideline, never from challenge prompts; "
                    "grouped and split after the v2.0 rows so their splits stay unchanged"
                ),
            },
            {
                "name": "Supplement v2.3: internal ops, receivables, ingredients, and WA typos",
                "status": "imported",
                "path": "data/intent/sources/supplement_v2_3.csv",
                "sha256": sha256_file(SUPPLEMENT_V23_CSV),
                "license": "internal-synthetic",
                "review_status": review_status(SUPPLEMENT_V23_CSV),
                "transform": (
                    "written from live QA & WhatsApp routing audit (never from frozen challenge); "
                    "appended as a locked post-v2.2 stage so earlier splits stay unchanged"
                ),
            },
        ],
        "outputs_sha256": output_hashes(),
        "challenge_set": {
            "path": "data/intent/challenge_test.csv",
            "rows": len(challenge),
            "human_reviewed": reviewed,
            "frozen": reviewed,
            "version": 2,
            "authoring": "AI-drafted from guideline coverage, human-reviewed before freezing",
            "note": (
                "Frozen only when every row is human_reviewed with reviewer_id. Never tune, "
                "few-shot or regenerate from this file."
            ),
        },
        "seen_challenge_sets": [
            {
                "path": "data/intent/archive/challenge_test_v1_seen.csv",
                "rows": len(read_rows(SEEN_CHALLENGE_CSV)),
                "status": "seen",
                "note": (
                    "Frozen v1 challenge whose errors were inspected after evaluating "
                    "intent_v2.0.0. Diagnostic only: not a reference score, never a data source."
                ),
            }
        ],
    }


# ---------------------------------------------------------------- commands


def load_split_tables() -> dict[str, list[Row]]:
    return {s: read_rows(INTENT_DIR / f"{s}.csv") for s in SPLITS}


def frozen_errors(manifest: Mapping[str, Any], challenge: Sequence[Row]) -> list[str]:
    """Release gate: the challenge set must be human-reviewed and frozen in the manifest."""
    errors = []
    if not manifest.get("challenge_set", {}).get("frozen", False):
        errors.append("challenge set is not frozen in raw_manifest.json")
    pending = [r["id"] for r in challenge if r["annotation_status"] != "human_reviewed"]
    if pending:
        errors.append(f"{len(pending)} challenge rows are not human_reviewed (e.g. {pending[0]})")
    return errors


def run_validation(require_frozen: bool = False) -> list[str]:
    tables: dict[str, list[Row]] = load_split_tables()
    challenge = read_rows(CHALLENGE_CSV)
    seen = read_rows(SEEN_CHALLENGE_CSV)
    errors = []
    for split, rows in tables.items():
        errors += validate_rows(rows, split)
    errors += validate_rows(challenge, "challenge")
    errors += validate_rows(seen, "challenge")
    errors += challenge_errors(challenge)
    errors += cross_table_errors({**tables, "challenge": challenge, "challenge_v1_seen": seen})
    manifest = json.loads(MANIFEST_JSON.read_text(encoding="utf-8"))
    for name, digest in output_hashes().items():
        if manifest["outputs_sha256"].get(name) != digest:
            errors.append(f"{name}: sha256 differs from raw_manifest.json (rebuild or re-freeze)")
    if require_frozen:
        errors += frozen_errors(manifest, challenge)
    return errors


def group_and_split(
    base: list[Row],
    stages: Sequence[list[Row]],
    split_labels: Mapping[str, str] | None = None,
) -> None:
    """Group and split each stage in turn, so earlier stages never move when data is added.

    A later stage may attach near-duplicates to an earlier group (inheriting its split);
    its remaining groups are split ~80/10/10 among themselves.
    """
    locked = list(base)
    for stage in stages:
        assign_groups(locked, stage)
        assign_splits(stage, split_labels)
        locked += stage


def run_build(massive_path: Path) -> dict[str, Any]:
    if not massive_path.is_file():
        raise SystemExit(
            f"MASSIVE id-ID not found at {massive_path}. Download the 1.1 tarball named in "
            "raw_manifest.json and extract 1.1/data/id-ID.jsonl there (data/raw is git-ignored)."
        )
    v1 = load_v1()
    v20_candidates = load_legacy() + load_supplement() + load_massive(massive_path)
    v21_candidates = load_supplement_v21()
    v23_candidates = load_supplement_v23()
    new_rows, dropped = deduplicate(v1, v20_candidates + v21_candidates + v23_candidates)
    challenge = read_rows(CHALLENGE_CSV)
    seen = read_rows(SEEN_CHALLENGE_CSV)
    challenge_norms = {normalize_text(r["text"]) for r in challenge + seen}
    leaked = [r for r in new_rows if normalize_text(r["text"]) in challenge_norms]
    dropped += [{"id": r["id"], "text": r["text"], "duplicate_of": "challenge"} for r in leaked]
    new_rows = [r for r in new_rows if r not in leaked]
    v21_ids = {r["id"] for r in v21_candidates}
    v23_ids = {r["id"] for r in v23_candidates}
    group_and_split(
        v1,
        [
            [r for r in new_rows if r["id"] not in v21_ids and r["id"] not in v23_ids],
            [r for r in new_rows if r["id"] in v21_ids],
            [r for r in new_rows if r["id"] in v23_ids],
        ],
        legacy_split_labels(),
    )
    rows = sorted(v1 + new_rows, key=lambda r: r["id"])
    tables = {s: [r for r in rows if r["split"] == s] for s in SPLITS}
    for split, split_rows in tables.items():
        write_rows(INTENT_DIR / f"{split}.csv", split_rows)
    MANIFEST_JSON.write_text(
        json.dumps(build_manifest(massive_path, challenge), indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    report = {
        "dataset_version": DATASET_VERSION,
        "distribution": distribution({**tables, "challenge": challenge}),
        "dropped_exact_duplicates": dropped,
        "v1_template_audit": template_audit(v1),
        "near_duplicates": near_duplicate_report({**tables, "challenge": challenge}),
        "challenge_vs_splits": challenge_overlap(tables, challenge),
        "challenge_vs_seen_v1": challenge_overlap({"challenge_v1_seen": seen}, challenge),
        "gate_errors": run_validation(),
    }
    REPORT_JSON.write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    return report


def run_append_v23() -> dict[str, Any]:
    """Append supplement_v2_3.csv onto locked pre-v2.3 committed splits without touching MASSIVE."""
    existing_tables = load_split_tables()
    locked_rows = [
        row
        for split in SPLITS
        for row in existing_tables[split]
        if row.get("dataset_version") != V23_ROW_VERSION
    ]
    v23_candidates = load_supplement_v23()
    kept_v23, dropped = deduplicate(locked_rows, v23_candidates)
    challenge = read_rows(CHALLENGE_CSV)
    seen = read_rows(SEEN_CHALLENGE_CSV)
    challenge_norms = {normalize_text(r["text"]) for r in challenge + seen}
    leaked = [r for r in kept_v23 if normalize_text(r["text"]) in challenge_norms]
    dropped += [{"id": r["id"], "text": r["text"], "duplicate_of": "challenge"} for r in leaked]
    kept_v23 = [r for r in kept_v23 if r not in leaked]

    group_and_split(locked_rows, [kept_v23])
    all_rows = sorted(locked_rows + kept_v23, key=lambda r: r["id"])
    tables = {s: [r for r in all_rows if r["split"] == s] for s in SPLITS}
    for split, split_rows in tables.items():
        write_rows(INTENT_DIR / f"{split}.csv", split_rows)

    manifest = json.loads(MANIFEST_JSON.read_text(encoding="utf-8"))
    manifest["dataset_version"] = DATASET_VERSION
    v23_entry = {
        "name": "Supplement v2.3: internal operations, receivables, ingredient calc, and WA typos",
        "status": "imported",
        "path": "data/intent/sources/supplement_v2_3.csv",
        "sha256": sha256_file(SUPPLEMENT_V23_CSV),
        "license": "internal-synthetic",
        "review_status": review_status(SUPPLEMENT_V23_CSV),
        "transform": (
            "written from live QA & WhatsApp routing audit (never from frozen challenge); "
            "appended as a locked post-v2.2 stage so earlier v2.0/v2.1/v2.2 splits stay unchanged"
        ),
    }
    manifest["sources"] = [
        src
        for src in manifest["sources"]
        if src.get("path") != "data/intent/sources/supplement_v2_3.csv"
    ] + [v23_entry]
    manifest["outputs_sha256"] = output_hashes()
    MANIFEST_JSON.write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
        newline="\n",
    )

    prev_report = json.loads(REPORT_JSON.read_text(encoding="utf-8"))
    v1_audit = prev_report.get("v1_template_audit") or template_audit(load_v1())
    prev_dropped = [
        d
        for d in prev_report.get("dropped_exact_duplicates", [])
        if not d["id"].startswith("sup23-")
    ]
    report = {
        "dataset_version": DATASET_VERSION,
        "distribution": distribution({**tables, "challenge": challenge}),
        "dropped_exact_duplicates": prev_dropped + dropped,
        "v1_template_audit": v1_audit,
        "near_duplicates": near_duplicate_report({**tables, "challenge": challenge}),
        "challenge_vs_splits": challenge_overlap(tables, challenge),
        "challenge_vs_seen_v1": challenge_overlap({"challenge_v1_seen": seen}, challenge),
        "gate_errors": run_validation(),
    }
    REPORT_JSON.write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    return report


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    sub = parser.add_subparsers(dest="command", required=True)
    build = sub.add_parser("build", help="rebuild splits, manifest and quality report")
    build.add_argument("--massive", type=Path, default=DEFAULT_MASSIVE)
    sub.add_parser("append-v23", help="append supplement_v2_3 onto locked pre-v2.3 splits")
    validate = sub.add_parser("validate", help="run the quality gates on committed files")
    validate.add_argument(
        "--require-frozen",
        action="store_true",
        help="also fail unless the challenge set is human-reviewed and frozen (release gate)",
    )
    args = parser.parse_args(argv)
    if args.command == "build":
        report = run_build(args.massive)
        errors = report["gate_errors"]
        print(json.dumps(report["distribution"], indent=2))
    elif args.command == "append-v23":
        report = run_append_v23()
        errors = report["gate_errors"]
        print(json.dumps(report["distribution"], indent=2))
    else:
        errors = run_validation(require_frozen=args.require_frozen)
    for error in errors:
        print(f"GATE FAIL: {error}", file=sys.stderr)
    print("quality gates:", "FAIL" if errors else "PASS")
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
