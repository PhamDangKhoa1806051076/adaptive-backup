"""Seed bài giảng, kỹ năng tiên quyết và các ràng buộc DB của phần học bài (C1)."""

import json
import shutil
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.models.content import Skill, Subject
from app.models.learning import (
    CompletedVia,
    LearningEvent,
    LearningEventType,
    Lesson,
    LessonProgress,
    SkillPrerequisite,
    VideoProvider,
)
from app.models.user import User
from scripts.seed_toeic import DEFAULT_DATA_DIR, seed

VIDEO = {
    "provider": "youtube",
    "id": "abcDEF123_-",
    "source": "Kênh thử nghiệm",
    "duration_sec": 600,
}


@pytest.fixture
def data_dir(tmp_path) -> Path:
    path = tmp_path / "toeic"
    shutil.copytree(DEFAULT_DATA_DIR, path)
    return path


def _read(data_dir: Path, name: str):
    return json.loads((data_dir / name).read_text(encoding="utf-8"))


def _write(data_dir: Path, name: str, data) -> None:
    (data_dir / name).write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def _add_lesson(
    data_dir: Path, code: str, skill: str, position: int, body: str = "Nội dung."
) -> None:
    lessons = _read(data_dir, "lessons.json")
    lessons.append(
        {"code": code, "skill": skill, "position": position, "title": code, "video": None}
    )
    _write(data_dir, "lessons.json", lessons)
    (data_dir / "lessons" / f"{code}.md").write_text(body, encoding="utf-8")


def _edges(db) -> set[tuple[str, str]]:
    skill_code = {s.id: s.code for s in db.scalars(select(Skill))}
    return {
        (skill_code[r.skill_id], skill_code[r.prerequisite_id])
        for r in db.scalars(select(SkillPrerequisite))
    }


def _lessons(db) -> dict[str, Lesson]:
    db.expire_all()
    return {lesson.code: lesson for lesson in db.scalars(select(Lesson))}


# --- Dữ liệu thật trong repo -------------------------------------------------------------


def test_seed_loads_lessons_and_prerequisites_and_is_idempotent(db):
    stats = seed(db)
    db.commit()

    skills = _read(DEFAULT_DATA_DIR, "skills.json")
    expected_edges = {(s["code"], p) for s in skills for p in s.get("prerequisites", [])}
    assert stats["prerequisites_added"] == len(expected_edges)
    assert _edges(db) == expected_edges

    lessons = _lessons(db)
    assert stats["lessons_created"] == len(lessons) == len(_read(DEFAULT_DATA_DIR, "lessons.json"))
    skill_ids_with_lesson = {lesson.skill_id for lesson in lessons.values()}
    assert skill_ids_with_lesson == set(db.scalars(select(Skill.id)))
    for lesson in lessons.values():
        assert lesson.is_active and lesson.position >= 1
        assert lesson.body.strip() == lesson.body and len(lesson.body) > 200

    second = seed(db)
    db.commit()
    assert sum(second.values()) == 0


def test_seed_without_lessons_json_skips_lessons(db, data_dir):
    (data_dir / "lessons.json").unlink()
    stats = seed(db, data_dir)
    db.commit()
    assert "lessons_created" not in stats
    assert db.scalar(select(func.count()).select_from(Lesson)) == 0
    assert stats["prerequisites_added"] > 0


# --- Kỹ năng tiên quyết ------------------------------------------------------------------


def test_seed_syncs_prerequisites_with_file(db, data_dir):
    seed(db, data_dir)
    db.commit()

    skills = _read(data_dir, "skills.json")
    by_code = {s["code"]: s for s in skills}
    by_code["comparative"].pop("prerequisites")  # bỏ comparative <- pos_adverb
    by_code["pos_noun"]["prerequisites"] = ["vocab_collocation"]  # thêm mới
    _write(data_dir, "skills.json", skills)

    stats = seed(db, data_dir)
    db.commit()
    assert stats["prerequisites_removed"] == 1
    assert stats["prerequisites_added"] == 1
    edges = _edges(db)
    assert ("comparative", "pos_adverb") not in edges
    assert ("pos_noun", "vocab_collocation") in edges


@pytest.mark.parametrize(
    ("skill", "prerequisites", "message"),
    [
        ("pos_noun", ["pos_noun"], "chính nó"),
        ("pos_noun", ["khong_ton_tai"], "khong_ton_tai"),
        ("pos_noun", ["pronoun", "pronoun"], "bị lặp"),
        ("pos_noun", "pronoun", "danh sách"),
        # verb_tense_basic -> pos_noun -> verb_passive -> verb_tense_basic
        ("verb_tense_basic", ["pos_noun"], "vòng"),
    ],
)
def test_seed_rejects_invalid_prerequisites(db, data_dir, skill, prerequisites, message):
    skills = _read(data_dir, "skills.json")
    by_code = {s["code"]: s for s in skills}
    by_code[skill]["prerequisites"] = prerequisites
    if message == "vòng":
        by_code["pos_noun"]["prerequisites"] = ["verb_passive"]
    _write(data_dir, "skills.json", skills)

    with pytest.raises(ValueError, match=message):
        seed(db, data_dir)
    # Kiểm tra xong mới ghi: lỗi dữ liệu không để lại gì trong DB
    assert db.scalar(select(func.count()).select_from(Subject)) == 0


# --- Bài giảng ---------------------------------------------------------------------------


def _set_field(data_dir: Path, lesson_code: str, /, **fields) -> None:
    lessons = _read(data_dir, "lessons.json")
    for lesson in lessons:
        if lesson["code"] == lesson_code:
            lesson.update(fields)
    _write(data_dir, "lessons.json", lessons)


@pytest.mark.parametrize(
    ("mutate", "message"),
    [
        (lambda d: (d / "lessons" / "pos_noun_01.md").unlink(), "thiếu file nội dung"),
        (lambda d: (d / "lessons" / "pos_noun_01.md").write_text("  \n"), "đang trống"),
        (lambda d: _set_field(d, "pos_noun_01", skill="khong_ton_tai"), "khong_ton_tai"),
        (lambda d: _set_field(d, "pos_noun_01", title=" "), "thiếu title"),
        (lambda d: _set_field(d, "pos_noun_01", position=0), "position"),
        (lambda d: _set_field(d, "pos_noun_01", code="../ngoai"), "mã bài"),
        (lambda d: _add_lesson(d, "pos_noun_01", "pos_noun", 2), "bị trùng"),
        (lambda d: _add_lesson(d, "pos_noun_02", "pos_noun", 1), "trùng position"),
        (
            lambda d: _write(
                d, "lessons.json", [x for x in _read(d, "lessons.json") if x["skill"] != "pronoun"]
            ),
            "chưa có bài giảng: pronoun",
        ),
        (lambda d: _set_field(d, "pos_noun_01", video={**VIDEO, "id": "ngan"}), "YouTube"),
        (lambda d: _set_field(d, "pos_noun_01", video={**VIDEO, "provider": "vimeo"}), "vimeo"),
        (lambda d: _set_field(d, "pos_noun_01", video={**VIDEO, "source": ""}), "nguồn"),
        (lambda d: _set_field(d, "pos_noun_01", video={**VIDEO, "duration_sec": 0}), "duration"),
        (lambda d: _set_field(d, "pos_noun_01", video={"provider": "youtube"}), "cần đủ"),
    ],
)
def test_seed_rejects_invalid_lessons(db, data_dir, mutate, message):
    mutate(data_dir)
    with pytest.raises(ValueError, match=message):
        seed(db, data_dir)
    assert db.scalar(select(func.count()).select_from(Subject)) == 0


def test_seed_stores_and_clears_video(db, data_dir):
    _set_field(data_dir, "pos_noun_01", video=VIDEO)
    seed(db, data_dir)
    db.commit()
    lesson = _lessons(db)["pos_noun_01"]
    assert lesson.video_provider == VideoProvider.YOUTUBE
    assert (lesson.video_id, lesson.video_source, lesson.duration_sec) == (
        VIDEO["id"],
        VIDEO["source"],
        VIDEO["duration_sec"],
    )

    _set_field(data_dir, "pos_noun_01", video=None)
    stats = seed(db, data_dir)
    db.commit()
    assert stats["lessons_updated"] == 1
    lesson = _lessons(db)["pos_noun_01"]
    assert lesson.video_provider is None and lesson.duration_sec is None


def test_seed_updates_body_from_markdown(db, data_dir):
    seed(db, data_dir)
    db.commit()
    (data_dir / "lessons" / "pronoun_01.md").write_text("## Mới\n\nNội dung đã sửa.\n")
    stats = seed(db, data_dir)
    db.commit()
    assert stats["lessons_updated"] == 1
    assert _lessons(db)["pronoun_01"].body == "## Mới\n\nNội dung đã sửa."


def test_seed_reorders_deactivates_and_reuses_positions(db, data_dir):
    _add_lesson(data_dir, "pos_noun_02", "pos_noun", 2)
    seed(db, data_dir)
    db.commit()

    # Hai bài đổi chỗ cho nhau trong cùng một lần seed
    _set_field(data_dir, "pos_noun_01", position=2)
    _set_field(data_dir, "pos_noun_02", position=1)
    stats = seed(db, data_dir)
    db.commit()
    assert stats["lessons_updated"] == 2
    lessons = _lessons(db)
    assert (lessons["pos_noun_01"].position, lessons["pos_noun_02"].position) == (2, 1)

    # Xoá bài khỏi file: bài bị tắt, không bị xoá
    _write(
        data_dir,
        "lessons.json",
        [x for x in _read(data_dir, "lessons.json") if x["code"] != "pos_noun_02"],
    )
    stats = seed(db, data_dir)
    db.commit()
    assert stats["lessons_deactivated"] == 1
    assert _lessons(db)["pos_noun_02"].is_active is False

    # Bài mới lấy lại vị trí 1 mà bài đã tắt từng giữ
    _add_lesson(data_dir, "pos_noun_03", "pos_noun", 1)
    stats = seed(db, data_dir)
    db.commit()
    assert stats["lessons_created"] == 1
    assert _lessons(db)["pos_noun_03"].position == 1

    # Đưa bài đã tắt trở lại file thì bật lại
    _add_lesson(data_dir, "pos_noun_02", "pos_noun", 3)
    stats = seed(db, data_dir)
    db.commit()
    assert stats["lessons_updated"] == 1
    lesson = _lessons(db)["pos_noun_02"]
    assert lesson.is_active and lesson.position == 3


# --- Ràng buộc DB ------------------------------------------------------------------------


@pytest.fixture
def seeded(db):
    seed(db)
    user = User(email="hocvien@example.com", password_hash="x", full_name="Học viên")
    db.add(user)
    db.flush()
    lesson = db.scalars(select(Lesson).order_by(Lesson.id)).first()
    return db, user, lesson


def _new_lesson(lesson: Lesson, **overrides) -> Lesson:
    values = {
        "code": "tam_01",
        "skill_id": lesson.skill_id,
        "title": "Tạm",
        "position": 99,
        "body": "x",
    }
    values.update(overrides)
    return Lesson(**values)


@pytest.mark.parametrize(
    "overrides",
    [
        {"position": 0},
        {"video_provider": VideoProvider.YOUTUBE},  # thiếu 3 cột video còn lại
        {
            "video_provider": VideoProvider.YOUTUBE,
            "video_id": "abcDEF123_-",
            "video_source": "Kênh",
            "duration_sec": 0,
        },
        {"position": 1},  # trùng vị trí với bài đang dùng của cùng kỹ năng
    ],
)
def test_lesson_constraints(seeded, overrides):
    db, _, lesson = seeded
    db.add(_new_lesson(lesson, **overrides))
    with pytest.raises(IntegrityError):
        db.flush()


def test_inactive_lesson_does_not_hold_position(seeded):
    db, _, lesson = seeded
    db.add(_new_lesson(lesson, position=lesson.position, is_active=False))
    db.flush()


def test_skill_cannot_be_its_own_prerequisite(seeded):
    db, _, lesson = seeded
    db.add(SkillPrerequisite(skill_id=lesson.skill_id, prerequisite_id=lesson.skill_id))
    with pytest.raises(IntegrityError):
        db.flush()


@pytest.mark.parametrize(
    "overrides",
    [
        {"watched_sec": -1},
        {"last_position_sec": -1},
        {"completed_via": CompletedVia.VIDEO},  # thiếu completed_at
    ],
)
def test_lesson_progress_constraints(seeded, overrides):
    db, user, lesson = seeded
    db.add(LessonProgress(user_id=user.id, lesson_id=lesson.id, **overrides))
    with pytest.raises(IntegrityError):
        db.flush()


def test_lesson_progress_is_unique_per_user_and_lesson(seeded):
    db, user, lesson = seeded
    db.add(LessonProgress(user_id=user.id, lesson_id=lesson.id))
    db.flush()
    db.add(LessonProgress(user_id=user.id, lesson_id=lesson.id))
    with pytest.raises(IntegrityError):
        db.flush()


def test_learning_event_position_must_not_be_negative(seeded):
    db, user, lesson = seeded
    db.add(LearningEvent(user_id=user.id, lesson_id=lesson.id, type=LearningEventType.OPEN))
    db.flush()
    db.add(
        LearningEvent(
            user_id=user.id, lesson_id=lesson.id, type=LearningEventType.SEEK, position_sec=-5
        )
    )
    with pytest.raises(IntegrityError):
        db.flush()


def test_lesson_with_progress_cannot_be_deleted(seeded):
    db, user, lesson = seeded
    db.add(LessonProgress(user_id=user.id, lesson_id=lesson.id))
    db.flush()
    db.delete(lesson)
    with pytest.raises(IntegrityError):
        db.flush()
