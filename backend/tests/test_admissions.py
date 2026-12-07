"""Tư vấn tuyển sinh: dữ liệu mẫu, đối chiếu điểm, gợi ý ngành theo sở thích, kho 'admission'."""

import pytest

from app.modules.admissions import calc
from app.modules.admissions.data import load_catalog
from app.modules.ai.client import HashEmbedder
from app.modules.tutor import knowledge

CAT = load_catalog()


# --- Bộ tính (không cần database) --------------------------------------------------------------


def test_catalog_links_programs_to_track_vectors():
    assert [p.track for p in CAT.programs] == ["cnpm", "httt", "mang", "an_ninh_mang"]
    assert all(len(p.vector) == 7 for p in CAT.programs)
    assert CAT.years[-1] == 2026 and set(CAT.combos) == {"A00", "A01", "D01", "D07"}


def test_priority_points_taper_from_22_5():
    assert calc.priority_points(20.0, "KV1", "UT2", CAT) == 1.75  # dưới ngưỡng: cộng đủ
    # (30 − 24) / 7,5 × 0,75 = 0,6
    assert calc.priority_points(24.0, "KV1", "", CAT) == 0.6
    assert calc.priority_points(30.0, "KV1", "UT1", CAT) == 0.0
    assert calc.priority_points(25.0, "KV3", "", CAT) == 0.0
    with pytest.raises(ValueError):
        calc.priority_points(20.0, "KV9", "", CAT)


def test_check_scores_compares_with_latest_cutoff():
    r = calc.check_scores(CAT, "A01", [8, 8, 8], "KV1")
    assert (r["raw_total"], r["priority"], r["total"], r["year"]) == (24.0, 0.6, 24.6, 2026)
    rows = {p["code"]: p for p in r["programs"]}
    assert [p["code"] for p in r["programs"]] == ["TS-MMT", "TS-HTTT", "TS-CNPM", "TS-ANM"]
    assert rows["TS-CNPM"]["cutoff"] == 23.5 and rows["TS-CNPM"]["diff"] == 1.1
    assert rows["TS-CNPM"]["chance"] == "high"
    assert rows["TS-ANM"]["diff"] == 0.6 and rows["TS-ANM"]["chance"] == "consider"
    assert rows["TS-ANM"]["trend"] == {
        "years": [2024, 2025, 2026],
        "values": [22.0, 23.0, 24.0],
        "change": 2.0,
        "direction": "tăng",
    }
    assert r["not_accepting"] == []


def test_check_scores_lists_programs_not_taking_combo():
    r = calc.check_scores(CAT, "D01", [7, 7, 7])
    assert r["total"] == 21.0
    assert {p["code"]: p["chance"] for p in r["programs"]} == {
        "TS-HTTT": "consider",  # 21 − 22 = −1: vẫn trong ±1
        "TS-CNPM": "low",
    }
    assert [p["code"] for p in r["not_accepting"]] == ["TS-MMT", "TS-ANM"]


@pytest.mark.parametrize(
    "combo, scores", [("X99", [5, 5, 5]), ("A00", [5, 5]), ("A00", [5, 5, 11])]
)
def test_check_scores_rejects_bad_input(combo, scores):
    with pytest.raises(ValueError):
        calc.check_scores(CAT, combo, scores)


def test_interest_match_ranks_by_cosine():
    cnpm = list(CAT.program("TS-CNPM").vector)
    ranked = calc.interest_match(CAT, [int(x) for x in cnpm])
    assert ranked[0]["code"] == "TS-CNPM" and ranked[0]["match"] == 100
    assert "lập trình" in ranked[0]["reasons"]
    net = calc.interest_match(CAT, [1, 1, 0, 0, 5, 5, 2])
    assert [r["code"] for r in net[:2]] == ["TS-MMT", "TS-ANM"]
    assert net[0]["reasons"] == ["mạng máy tính", "bảo mật"]
    assert all(r["match"] == 0 for r in calc.interest_match(CAT, [0] * 7))
    with pytest.raises(ValueError):
        calc.interest_match(CAT, [3] * 6)


# --- Kho tri thức tuyển sinh -------------------------------------------------------------------


def test_admission_docs_sync_separately_from_regulations(db, tmp_path):
    (tmp_path / "a.md").write_text(
        "# Tuyển sinh thử\n\n## Điểm chuẩn\n\nĐiểm chuẩn ngành mẫu.\n", encoding="utf-8"
    )
    stats = knowledge.sync_admissions(db, HashEmbedder(), tmp_path)
    db.commit()
    assert stats["added"] == 1 and stats["embedded"] == 1
    hits = knowledge.search(db, [], "điểm chuẩn", 3, HashEmbedder(), source=knowledge.ADMISSION)
    assert hits and all(h.source_type == "admission" and h.course_id is None for h in hits)
    assert knowledge.search(db, [], "điểm chuẩn", 3, None, regulation=True) == []
    # đồng bộ quy chế không xoá kho tuyển sinh
    knowledge.sync_regulations(db, None, tmp_path / "trong")
    db.commit()
    assert knowledge.sync_admissions(db, None, tmp_path)["added"] == 0


def test_real_admission_docs_load():
    rows = knowledge.desired_doc_chunks(knowledge.ADMISSION_DIR, knowledge.ADMISSION)
    assert len(rows) >= 15
    assert any("Điểm ưu tiên" in r["locator"] for r in rows)
