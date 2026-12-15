from __future__ import annotations

import csv
import json
from pathlib import Path

import pytest

import scripts.intent_data.build_and_validate as build_module
from scripts.intent_data.build_and_validate import (
    COLUMNS,
    INTENT_ROUTES,
    INTENTS,
    LEGACY_CSV,
    LEGACY_RELABEL,
    MANIFEST_JSON,
    SEEN_CHALLENGE_CSV,
    Row,
    assign_groups,
    assign_splits,
    challenge_errors,
    content_tokens,
    cross_table_errors,
    deduplicate,
    find_pii,
    frozen_errors,
    group_and_split,
    grouping_similarity,
    legacy_split_labels,
    legacy_template_key,
    load_legacy,
    load_supplement,
    make_row,
    normalize_text,
    run_validation,
    sha256_file,
    validate_rows,
)


def _row(rid: str, text: str, intent: str = "other", **extra: str) -> Row:
    values = {
        "id": rid,
        "text": text,
        "intent": intent,
        "audience": "both",
        "source": "synthetic",
        "group_id": f"G-{rid}",
        "variant": "test",
        "split": "train",
        "source_reference": "unit-test",
        "source_record_id": rid,
        "license": "internal-synthetic",
        "annotation_status": "generated_label",
        "ambiguity_flag": "0",
    }
    values.update(extra)
    return make_row(**values)


def test_normalize_text_folds_unicode_case_punctuation_and_whitespace() -> None:
    assert normalize_text("ＨＡＬＯ   Kak!!") == "halo kak"
    assert normalize_text("Halo,\tkak.") == normalize_text("halo kak")


def test_negation_survives_normalization() -> None:
    assert "tidak" in normalize_text("Saya pesan TIDAK pedas")
    assert normalize_text("sudah lunas") != normalize_text("belum lunas")


@pytest.mark.parametrize(
    "text",
    [
        "hubungi 0812-3456-7890 ya",
        "wa +62 812 3456 7890",
        "email budi@example.com",
        "NIK 3273012345678901",
        "kirim ke Jl. Merdeka Raya No. 12",
        "cek https://contoh.id",
    ],
)
def test_find_pii_flags_contact_and_identity_patterns(text: str) -> None:
    assert find_pii(text)


@pytest.mark.parametrize(
    "text",
    [
        "Status pesanan ORD-202612-0009 apakah sudah lunas?",
        "Cek invoice INV-202611-0034",
        "Total Rp3.750.000 untuk 150 box",
        "kirim jam 08.00 tanggal 20",
    ],
)
def test_find_pii_ignores_order_ids_amounts_and_times(text: str) -> None:
    assert find_pii(text) == []


def test_validate_rows_accepts_well_formed_row() -> None:
    assert validate_rows([_row("a", "halo kak")], "train") == []


def test_validate_rows_reports_schema_label_route_and_review_errors() -> None:
    bad_label = _row("a", "halo", intent="other")
    bad_label["intent"] = "greeting"
    wrong_route = _row("b", "omzet bulan ini", intent="business_operations")
    wrong_route["expected_route"] = "knowledge_agent"
    missing = _row("c", "   ")
    unreviewed = _row("d", "cek pesanan", intent="transaction", annotation_status="human_reviewed")
    pii = _row("e", "nomor saya 081234567890")
    errors = "\n".join(validate_rows([bad_label, wrong_route, missing, unreviewed, pii], "train"))
    assert "invalid intent 'greeting'" in errors
    assert "b: expected_route does not match intent" in errors
    assert "c: missing required ['text']" in errors
    assert "d: human_reviewed row needs reviewer_id" in errors
    assert "e: PII pattern ['phone_id']" in errors


def test_validate_rows_rejects_split_mismatch_and_extra_columns() -> None:
    row = _row("a", "halo")
    extended = {**row, "label_hint": "x"}
    errors = validate_rows([_row("b", "hai")], "test") + validate_rows([extended])
    assert any("split 'train' in test file" in e for e in errors)
    assert any("columns differ from schema" in e for e in errors)


def test_cross_table_errors_catch_normalized_duplicates_and_group_overlap() -> None:
    train = [_row("a", "Berapa harga nasi box?", group_id="G1")]
    test = [_row("b", "berapa  HARGA nasi box", group_id="G2", split="test")]
    overlap = [_row("c", "teks lain", group_id="G1", split="validation")]
    errors = cross_table_errors({"train": train, "test": test, "validation": overlap})
    assert any("exact duplicate: b (test) = a (train)" in e for e in errors)
    assert any("group overlap: G1" in e for e in errors)
    assert cross_table_errors({"train": train}) == []


def test_deduplicate_drops_rows_matching_locked_base() -> None:
    base = [_row("v1", "Halo, selamat pagi.")]
    kept, dropped = deduplicate(base, [_row("n1", "halo selamat pagi"), _row("n2", "omzet")])
    assert [r["id"] for r in kept] == ["n2"]
    assert dropped == [{"id": "n1", "text": "halo selamat pagi", "duplicate_of": "v1"}]


def test_grouping_similarity_requires_identity_for_short_texts() -> None:
    assert grouping_similarity(content_tokens("halo"), content_tokens("halo apa")) == 0.0
    assert grouping_similarity(content_tokens("kamu siapa"), content_tokens("siapa kamu")) == 1.0


def test_assign_groups_inherits_locked_v1_split_for_near_duplicate() -> None:
    base = [_row("v1", "Kak, berapa harga paket nasi box ayam?", group_id="G01", split="test")]
    new = [
        _row("n1", "berapa harga paket nasi box ayam", group_id="", split=""),
        _row("n2", "jadwal produksi besok pagi apa saja", group_id="", split=""),
    ]
    assign_groups(base, new)
    assert (new[0]["group_id"], new[0]["split"]) == ("G01", "test")
    assert new[1]["group_id"].startswith("NEW-") and new[1]["split"] == ""


def test_assign_splits_keeps_groups_whole_and_near_80_10_10() -> None:
    rows = [
        _row(f"r{g}-{i}", f"teks {g} {i}", group_id=f"G{g:03d}", split="")
        for g in range(100)
        for i in range(3)
    ]
    assign_splits(rows)
    split_by_group: dict[str, set[str]] = {}
    for row in rows:
        split_by_group.setdefault(row["group_id"], set()).add(row["split"])
    assert all(len(splits) == 1 for splits in split_by_group.values())
    counts = {s: sum(r["split"] == s for r in rows) for s in ("train", "validation", "test")}
    assert counts == {"train": 240, "validation": 30, "test": 30}


def test_reviewed_labels_never_move_rows_between_splits() -> None:
    def build(reviewed: bool) -> list[Row]:
        rows = [
            _row(f"r{g}-{i}", f"teks {g} {i}", intent, group_id=f"G{intent}{g:03d}", split="")
            for intent in ("product_inquiry", "transaction")
            for g in range(40)
            for i in range(2)
        ]
        for index, row in enumerate(rows):
            row["id"] = f"row-{index}"
        draft = {r["id"]: r["intent"] for r in rows}
        if reviewed:
            for row in rows[:30]:
                row["intent"] = "transaction"
        assign_splits(rows, draft)
        return rows

    before, after = build(False), build(True)
    assert [r["split"] for r in before] == [r["split"] for r in after]
    assert [r["intent"] for r in before] != [r["intent"] for r in after]


def test_legacy_relabel_records_draft_label_and_review_changes() -> None:
    with LEGACY_RELABEL.open(encoding="utf-8", newline="") as handle:
        relabel = list(csv.DictReader(handle))
    assert {r["draft_intent"] for r in relabel} <= set(INTENTS)
    changed = [r for r in relabel if r["intent"] != r["draft_intent"]]
    assert changed
    assert all(r["annotation_status"] == "human_reviewed" for r in changed)
    # Every row still flagged ambiguous went through human review, not just the AI draft.
    assert all(
        r["annotation_status"] == "human_reviewed" for r in relabel if r["ambiguity_flag"] == "1"
    )
    labels = legacy_split_labels()
    assert labels == {f"leg-{r['legacy_id']}": r["draft_intent"] for r in relabel}


def test_legacy_template_key_groups_by_category_and_opening() -> None:
    a = legacy_template_key("harga_porsi", "Berapa harga tumpeng mini?")
    b = legacy_template_key("harga_porsi", "berapa HARGA paket prasmanan?")
    assert a == b == "LEG-harga_porsi-berapa-harga"


def test_challenge_errors_enforce_size_ood_and_coverage() -> None:
    rows = [_row(f"c{i}", f"pertanyaan {i}", intent="other") for i in range(5)]
    errors = challenge_errors(rows)
    assert any(">= 120" in e for e in errors)
    assert any("out_of_domain" in e for e in errors)
    assert any("misses intents" in e for e in errors)


# ---------------------------------------------------------------- committed dataset


def test_committed_dataset_passes_all_quality_gates() -> None:
    assert run_validation() == []


def test_every_legacy_row_has_a_valid_relabel() -> None:
    with LEGACY_CSV.open(encoding="utf-8", newline="") as handle:
        legacy_ids = {r["id"] for r in csv.DictReader(handle)}
    with LEGACY_RELABEL.open(encoding="utf-8", newline="") as handle:
        relabel = list(csv.DictReader(handle))
    assert {r["legacy_id"] for r in relabel} == legacy_ids
    assert {r["intent"] for r in relabel} <= set(INTENTS)
    assert {r["ambiguity_flag"] for r in relabel} <= {"0", "1"}
    assert {r["annotation_status"] for r in relabel} <= {"ai_draft_relabel", "human_reviewed"}
    assert all(r["reviewer_id"] for r in relabel if r["annotation_status"] == "human_reviewed")


def test_load_legacy_keeps_ds_review_status_and_reviewer(tmp_path: Path) -> None:
    legacy = tmp_path / "legacy.csv"
    legacy.write_text(
        "id,text,label,category,is_synthetic,split\n"
        "rel_a,Ada menu ayam bakar?,relevant,menu,true,train\n"
        "rel_b,Siapa presiden pertama?,out_of_domain,hard_negatives,true,train\n",
        encoding="utf-8",
    )
    relabel = tmp_path / "relabel.csv"
    relabel.write_text(
        "legacy_id,legacy_label,legacy_category,intent,ambiguity_flag,audience,rule,"
        "annotation_status,reviewer_id\n"
        "rel_a,relevant,menu,product_inquiry,0,external,category,human_reviewed,Andrian206\n"
        "rel_b,out_of_domain,hard_negatives,out_of_domain,0,both,ood_kept,,\n",
        encoding="utf-8",
    )
    rows = {r["source_record_id"]: r for r in load_legacy(legacy, relabel)}
    assert rows["rel_a"]["annotation_status"] == "human_reviewed"
    assert rows["rel_a"]["reviewer_id"] == "Andrian206"
    assert rows["rel_b"]["annotation_status"] == "ai_draft_relabel"
    assert rows["rel_b"]["reviewer_id"] == ""


def test_frozen_errors_gate_release_until_challenge_is_reviewed() -> None:
    reviewed = _row("c1", "halo", annotation_status="human_reviewed", reviewer_id="r1")
    draft = _row("c2", "permisi", annotation_status="draft_pending_human_review")
    assert frozen_errors({"challenge_set": {"frozen": True}}, [reviewed]) == []
    errors = frozen_errors({"challenge_set": {"frozen": False}}, [reviewed, draft])
    assert len(errors) == 2
    assert "not frozen" in errors[0] and "c2" in errors[1]


def test_sha256_file_ignores_crlf_line_endings(tmp_path: Path) -> None:
    lf, crlf = tmp_path / "lf.csv", tmp_path / "crlf.csv"
    lf.write_bytes(b"id,text\n1,halo\n")
    crlf.write_bytes(b"id,text\r\n1,halo\r\n")
    assert sha256_file(lf) == sha256_file(crlf)


def test_legacy_v1_source_is_unchanged_since_build() -> None:
    manifest = json.loads(MANIFEST_JSON.read_text(encoding="utf-8"))
    legacy = next(
        s for s in manifest["sources"] if s.get("path") == "data/synthetic/relevance_dataset.csv"
    )
    assert legacy["sha256"] == sha256_file(LEGACY_CSV)


def test_seen_challenge_is_archived_hashed_and_kept_out_of_every_table() -> None:
    manifest = json.loads(MANIFEST_JSON.read_text(encoding="utf-8"))
    seen = manifest["seen_challenge_sets"][0]
    assert seen["status"] == "seen"
    assert manifest["outputs_sha256"]["archive/challenge_test_v1_seen.csv"] == sha256_file(
        SEEN_CHALLENGE_CSV
    )
    assert manifest["challenge_set"]["version"] == 2
    seen_ids = {row["id"] for row in csv.DictReader(SEEN_CHALLENGE_CSV.open(encoding="utf-8"))}
    assert seen["rows"] == len(seen_ids) == 120


def test_manifest_states_honest_status_for_every_candidate_source() -> None:
    manifest = json.loads(MANIFEST_JSON.read_text(encoding="utf-8"))
    statuses = {s["name"]: s["status"] for s in manifest["sources"]}
    assert statuses["Amazon MASSIVE 1.1 (id-ID)"] == "imported_subset"
    for source in manifest["sources"]:
        assert source["license"]
        if source["status"].startswith("imported"):
            assert source.get("sha256")
        else:
            assert source.get("reason")


def test_schema_constants_match_issue_contract() -> None:
    assert COLUMNS[:9] == (
        "id",
        "text",
        "intent",
        "audience",
        "source",
        "group_id",
        "variant",
        "split",
        "expected_route",
    )
    assert set(INTENT_ROUTES) == {
        "product_inquiry",
        "transaction",
        "complaint",
        "business_operations",
        "other",
        "out_of_domain",
    }


def _stage_rows(prefix: str, intent: str, count: int) -> list[Row]:
    return [
        _row(f"{prefix}-{n}", f"{prefix} kalimat unik nomor {n} {intent}", intent, split="")
        for n in range(count)
    ]


def test_group_and_split_keeps_earlier_stage_splits_when_data_is_added() -> None:
    def build(with_v21: bool) -> dict[str, str]:
        v20 = [r for intent in ("complaint", "other") for r in _stage_rows("a", intent, 30)]
        for row in v20:
            row["group_id"] = ""
        stages = [v20]
        if with_v21:
            v21 = [r for intent in ("complaint", "other") for r in _stage_rows("b", intent, 12)]
            stages.append(v21)
        group_and_split([], stages)
        return {r["id"]: r["split"] for stage in stages for r in stage}

    alone, extended = build(False), build(True)
    assert {k: extended[k] for k in alone} == alone
    assert {extended[k] for k in extended if k.startswith("b-")} <= {"train", "validation", "test"}


def test_load_supplement_carries_review_status_and_row_version(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    source = tmp_path / "data" / "intent" / "sources" / "sup.csv"
    source.parent.mkdir(parents=True)
    source.write_text(
        "sup_id,text,intent,audience,group_key,context,ambiguity_flag,note,"
        "annotation_status,reviewer_id\n"
        "x-1,kurirnya ketus,complaint,external,x-1,,0,uji,human_reviewed,NanCyfeuy\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(build_module, "REPO_ROOT", tmp_path)
    (row,) = load_supplement(source, "sup21", "SUP21", "2.1.0")
    assert row["id"] == "sup21-x-1" and row["group_id"] == "SUP21-x-1"
    assert row["annotation_status"] == "human_reviewed" and row["reviewer_id"] == "NanCyfeuy"
    assert row["dataset_version"] == "2.1.0"
    assert row["source_reference"] == "data/intent/sources/sup.csv"


def test_make_row_defaults_to_base_row_version() -> None:
    assert _row("v", "halo")["dataset_version"] == "2.0.0"
