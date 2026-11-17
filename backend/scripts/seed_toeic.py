"""Nạp nội dung TOEIC Part 5–6 từ data/courses/toeic-p56 vào database.

Chạy từ thư mục backend/:

    python -m scripts.seed_toeic

Idempotent: tìm theo mã (subject.code, skill.code, question.code, option label, lesson.code)
rồi tạo mới hoặc cập nhật cho khớp với file JSON, nên chạy lại nhiều lần không sinh bản ghi trùng.
Câu hỏi và bài giảng có trong database nhưng đã bị xoá khỏi file sẽ bị tắt (is_active = false)
chứ không xoá, vì có thể đã có lượt trả lời hoặc tiến độ học tham chiếu tới.

Kỹ năng tiên quyết khai báo trong skills.json ("prerequisites": [mã kỹ năng]) được đồng bộ
đúng như file: thêm cái mới, bỏ cái đã xoá khỏi file.

Bài giảng: lessons.json chứa thông tin bài, nội dung markdown nằm ở lessons/<code>.md.
Không có lessons.json thì bỏ qua phần bài giảng. Toàn bộ dữ liệu được kiểm tra trước khi
ghi vào database; gặp lỗi thì dừng và báo mã gây lỗi.
"""

import argparse
import json
import re
from collections import Counter
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import SessionLocal
from app.models.content import Passage, Question, QuestionOption, Skill, Subject, Unit
from app.models.learning import Lesson, SkillPrerequisite, VideoProvider

DEFAULT_DATA_DIR = Path(__file__).resolve().parents[2] / "data" / "courses" / "toeic-p56"
OPTION_LABELS = ("A", "B", "C", "D")
BKT_FIELDS = ("p_init", "p_learn", "p_guess", "p_slip")
LESSON_CODE_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*$")
YOUTUBE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")


def _load(data_dir: Path, name: str) -> Any:
    return json.loads((data_dir / name).read_text(encoding="utf-8"))


def _apply(obj: Any, values: dict[str, Any]) -> bool:
    """Gán các giá trị khác với hiện tại, trả về True nếu có thay đổi."""
    changed = False
    for key, value in values.items():
        if getattr(obj, key) != value:
            setattr(obj, key, value)
            changed = True
    return changed


def _validate_question(item: dict[str, Any]) -> None:
    code = item["code"]
    options = item["options"]
    if len(options) != len(OPTION_LABELS):
        raise ValueError(f"{code}: cần đúng {len(OPTION_LABELS)} phương án")
    if sum(bool(o["correct"]) for o in options) != 1:
        raise ValueError(f"{code}: cần đúng 1 phương án đúng")
    if item["difficulty"] not in (1, 2, 3):
        raise ValueError(f"{code}: difficulty phải là 1, 2 hoặc 3")
    if not item.get("explanation"):
        raise ValueError(f"{code}: thiếu explanation")


def _validate_prerequisites(skills_data: list[dict[str, Any]]) -> dict[str, list[str]]:
    """Kiểm tra kỹ năng tiên quyết, trả về {mã kỹ năng: [mã tiên quyết]}."""
    codes = {item["code"] for item in skills_data}
    graph: dict[str, list[str]] = {}
    for item in skills_data:
        code = item["code"]
        prerequisites = item.get("prerequisites", [])
        if not isinstance(prerequisites, list):
            raise ValueError(f"{code}: prerequisites phải là danh sách mã kỹ năng")
        if len(set(prerequisites)) != len(prerequisites):
            raise ValueError(f"{code}: kỹ năng tiên quyết bị lặp")
        for prerequisite in prerequisites:
            if prerequisite == code:
                raise ValueError(f"{code}: kỹ năng không thể là tiên quyết của chính nó")
            if prerequisite not in codes:
                raise ValueError(
                    f"{code}: kỹ năng tiên quyết '{prerequisite}' không có trong skills.json "
                    "của môn này"
                )
        graph[code] = prerequisites

    # Tìm vòng bằng DFS: gặp lại đỉnh đang nằm trên đường đi hiện tại là có vòng
    visiting: list[str] = []
    done: set[str] = set()

    def visit(code: str) -> None:
        if code in done:
            return
        if code in visiting:
            cycle = [*visiting[visiting.index(code) :], code]
            raise ValueError(f"Kỹ năng tiên quyết tạo thành vòng: {' -> '.join(cycle)}")
        visiting.append(code)
        for prerequisite in graph[code]:
            visit(prerequisite)
        visiting.pop()
        done.add(code)

    for code in graph:
        visit(code)
    return graph


def _validate_video(code: str, video: Any) -> None:
    if video is None:
        return
    if not isinstance(video, dict) or set(video) != {"provider", "id", "source", "duration_sec"}:
        raise ValueError(f"{code}: video cần đủ provider, id, source, duration_sec hoặc là null")
    if video["provider"] not in {p.value for p in VideoProvider}:
        raise ValueError(f"{code}: video provider '{video['provider']}' không được hỗ trợ")
    if video["provider"] == VideoProvider.YOUTUBE and not (
        isinstance(video["id"], str) and YOUTUBE_ID_RE.fullmatch(video["id"])
    ):
        raise ValueError(f"{code}: mã video YouTube '{video['id']}' không hợp lệ (cần 11 ký tự)")
    if not isinstance(video["source"], str) or not video["source"].strip():
        raise ValueError(f"{code}: video thiếu nguồn (source)")
    duration = video["duration_sec"]
    if isinstance(duration, bool) or not isinstance(duration, int) or duration <= 0:
        raise ValueError(f"{code}: duration_sec phải là số nguyên dương")


def _load_lessons(data_dir: Path, skill_codes: set[str]) -> list[dict[str, Any]] | None:
    """Đọc và kiểm tra lessons.json kèm nội dung markdown. None nếu môn chưa có bài giảng."""
    if not (data_dir / "lessons.json").exists():
        return None
    lessons = _load(data_dir, "lessons.json")
    seen_codes: set[str] = set()
    seen_positions: set[tuple[str, int]] = set()
    for item in lessons:
        code = item["code"]
        if not isinstance(code, str) or not LESSON_CODE_RE.fullmatch(code):
            raise ValueError(f"{code}: mã bài chỉ gồm chữ thường, số, '_' và '-'")
        if code in seen_codes:
            raise ValueError(f"{code}: mã bài bị trùng")
        seen_codes.add(code)
        if item["skill"] not in skill_codes:
            raise ValueError(f"{code}: kỹ năng '{item['skill']}' không có trong skills.json")
        if not isinstance(item.get("title"), str) or not item["title"].strip():
            raise ValueError(f"{code}: thiếu title")
        position = item["position"]
        if isinstance(position, bool) or not isinstance(position, int) or position < 1:
            raise ValueError(f"{code}: position phải là số nguyên từ 1")
        if (item["skill"], position) in seen_positions:
            raise ValueError(f"{code}: trùng position {position} trong kỹ năng '{item['skill']}'")
        seen_positions.add((item["skill"], position))
        _validate_video(code, item.get("video"))

        body_path = data_dir / "lessons" / f"{code}.md"
        if not body_path.is_file():
            raise ValueError(f"{code}: thiếu file nội dung lessons/{code}.md")
        body = body_path.read_text(encoding="utf-8").strip()
        if not body:
            raise ValueError(f"{code}: file nội dung lessons/{code}.md đang trống")
        item["body"] = body

    missing = sorted(skill_codes - {item["skill"] for item in lessons})
    if missing:
        raise ValueError(f"Kỹ năng chưa có bài giảng: {', '.join(missing)}")
    return lessons


def _sync_prerequisites(
    db: Session,
    graph: dict[str, list[str]],
    skills_by_code: dict[str, Skill],
    stats: Counter[str],
) -> None:
    wanted = {
        (skills_by_code[code].id, skills_by_code[prerequisite].id)
        for code, prerequisites in graph.items()
        for prerequisite in prerequisites
    }
    file_skill_ids = [skill.id for skill in skills_by_code.values()]
    current = {
        (row.skill_id, row.prerequisite_id): row
        for row in db.scalars(
            select(SkillPrerequisite).where(SkillPrerequisite.skill_id.in_(file_skill_ids))
        )
    }
    for key, row in current.items():
        if key not in wanted:
            db.delete(row)
            stats["prerequisites_removed"] += 1
    for skill_id, prerequisite_id in sorted(wanted - current.keys()):
        db.add(SkillPrerequisite(skill_id=skill_id, prerequisite_id=prerequisite_id))
        stats["prerequisites_added"] += 1
    db.flush()


def _sync_lessons(
    db: Session,
    subject: Subject,
    lessons_data: list[dict[str, Any]],
    skills_by_code: dict[str, Skill],
    stats: Counter[str],
) -> None:
    file_codes = {item["code"] for item in lessons_data}
    subject_lessons = list(
        db.scalars(select(Lesson).join(Skill).where(Skill.subject_id == subject.id))
    )

    # Bài đã bị xoá khỏi file: tắt trước để nhả vị trí cho bài khác
    for lesson in subject_lessons:
        if lesson.code not in file_codes and lesson.is_active:
            lesson.is_active = False
            stats["lessons_deactivated"] += 1
    db.flush()

    existing = {
        lesson.code: lesson
        for lesson in db.scalars(select(Lesson).where(Lesson.code.in_(file_codes)))
    }
    planned: list[tuple[dict[str, Any], dict[str, Any]]] = []
    moved = False
    for item in lessons_data:
        video = item.get("video")
        values = {
            "skill_id": skills_by_code[item["skill"]].id,
            "title": item["title"],
            "position": item["position"],
            "body": item["body"],
            "video_provider": VideoProvider(video["provider"]) if video else None,
            "video_id": video["id"] if video else None,
            "video_source": video["source"] if video else None,
            "duration_sec": video["duration_sec"] if video else None,
            "is_active": True,
        }
        planned.append((item, values))
        lesson = existing.get(item["code"])
        # Bài đổi kỹ năng hoặc vị trí: tạm tắt để các bài đổi chỗ cho nhau không vướng
        # unique (skill_id, position) của bài đang dùng
        if (
            lesson is not None
            and lesson.is_active
            and ((lesson.skill_id, lesson.position) != (values["skill_id"], values["position"]))
        ):
            lesson.is_active = False
            moved = True
    if moved:
        db.flush()

    for item, values in planned:
        lesson = existing.get(item["code"])
        if lesson is None:
            db.add(Lesson(code=item["code"], **values))
            stats["lessons_created"] += 1
        elif _apply(lesson, values):
            stats["lessons_updated"] += 1
    db.flush()


def _load_units(data_dir: Path, skill_codes: set[str]) -> list[dict[str, Any]] | None:
    """Đọc và kiểm tra units.json (chương). None nếu môn chưa chia chương."""
    if not (data_dir / "units.json").exists():
        return None
    units = _load(data_dir, "units.json")
    seen_units: set[str] = set()
    seen_skills: set[str] = set()
    for item in units:
        code = item["code"]
        if not isinstance(code, str) or not LESSON_CODE_RE.fullmatch(code):
            raise ValueError(f"{code}: mã chương chỉ gồm chữ thường, số, '_' và '-'")
        if code in seen_units:
            raise ValueError(f"{code}: mã chương bị trùng")
        seen_units.add(code)
        for field in ("title", "short_title"):
            if not isinstance(item.get(field), str) or not item[field].strip():
                raise ValueError(f"{code}: thiếu {field}")
        if not isinstance(item.get("skills"), list) or not item["skills"]:
            raise ValueError(f"{code}: chương cần ít nhất một kỹ năng")
        for skill_code in item["skills"]:
            if skill_code not in skill_codes:
                raise ValueError(f"{code}: kỹ năng '{skill_code}' không có trong skills.json")
            if skill_code in seen_skills:
                raise ValueError(f"{code}: kỹ năng '{skill_code}' đã thuộc chương khác")
            seen_skills.add(skill_code)
    return units


def _sync_units(
    db: Session,
    subject: Subject,
    units_data: list[dict[str, Any]],
    skills_by_code: dict[str, Skill],
    stats: Counter[str],
) -> None:
    """Tạo/cập nhật chương theo file, xếp kỹ năng vào chương. Kỹ năng không có trong file
    được đưa ra khỏi chương (unit_id = null); chương bị xoá khỏi file được giữ nhưng không còn
    kỹ năng nào."""
    existing = {u.code: u for u in db.scalars(select(Unit).where(Unit.subject_id == subject.id))}
    # Đẩy vị trí cũ ra xa để đổi thứ tự không đụng nhau (position chỉ cần >= 1)
    for unit in existing.values():
        unit.position += 1000
    db.flush()
    placed: set[str] = set()
    for position, item in enumerate(units_data, start=1):
        values = {
            "title": item["title"],
            "short_title": item["short_title"],
            "position": position,
        }
        unit = existing.get(item["code"])
        if unit is None:
            unit = Unit(subject_id=subject.id, code=item["code"], **values)
            db.add(unit)
            db.flush()
            stats["units_created"] += 1
        else:
            unit.position -= 1000
            if _apply(unit, values):
                stats["units_updated"] += 1
        for skill_position, skill_code in enumerate(item["skills"], start=1):
            skill = skills_by_code[skill_code]
            if _apply(skill, {"unit_id": unit.id, "position": skill_position}):
                stats["skills_placed"] += 1
            placed.add(skill_code)
    for code, skill in skills_by_code.items():
        if code not in placed and skill.unit_id is not None:
            skill.unit_id = None
            stats["skills_unplaced"] += 1
    db.flush()


def seed(db: Session, data_dir: Path = DEFAULT_DATA_DIR) -> Counter[str]:
    """Upsert môn học, kỹ năng, đoạn văn, câu hỏi và phương án. Không commit; trả về thống kê."""
    stats: Counter[str] = Counter()
    subject_data = _load(data_dir, "subject.json")
    skills_data = _load(data_dir, "skills.json")
    passages_data = (
        _load(data_dir, "passages.json") if (data_dir / "passages.json").exists() else []
    )
    questions_data = _load(data_dir, "questions.json")
    for item in questions_data:
        _validate_question(item)
    prerequisite_graph = _validate_prerequisites(skills_data)
    lessons_data = _load_lessons(data_dir, {item["code"] for item in skills_data})
    units_data = _load_units(data_dir, {item["code"] for item in skills_data})

    subject = db.scalar(select(Subject).where(Subject.code == subject_data["code"]))
    subject_values = {"name": subject_data["name"], "description": subject_data.get("description")}
    if subject is None:
        subject = Subject(code=subject_data["code"], **subject_values)
        db.add(subject)
        db.flush()
        stats["subjects_created"] += 1
    elif _apply(subject, subject_values):
        stats["subjects_updated"] += 1

    existing_skills = {s.code: s for s in db.scalars(select(Skill).where(Skill.subject == subject))}
    skills_by_code: dict[str, Skill] = {}
    for item in skills_data:
        values = {"name": item["name"], "description": item.get("description")}
        # Chỉ ghi đè tham số BKT khi file khai báo, để không mất tham số đã hiệu chỉnh
        values.update({f: item[f] for f in BKT_FIELDS if f in item})
        skill = existing_skills.get(item["code"])
        if skill is None:
            skill = Skill(subject=subject, code=item["code"], **values)
            db.add(skill)
            stats["skills_created"] += 1
        elif _apply(skill, values):
            stats["skills_updated"] += 1
        skills_by_code[item["code"]] = skill
    db.flush()

    passage_codes = {item["code"] for item in passages_data}
    existing_passages = (
        {p.code: p for p in db.scalars(select(Passage).where(Passage.code.in_(passage_codes)))}
        if passage_codes
        else {}
    )
    passages_by_code: dict[str, Passage] = {}
    for item in passages_data:
        values = {"content": item["content"]}
        passage = existing_passages.get(item["code"])
        if passage is None:
            passage = Passage(code=item["code"], **values)
            db.add(passage)
            stats["passages_created"] += 1
        elif _apply(passage, values):
            stats["passages_updated"] += 1
        passages_by_code[item["code"]] = passage
    db.flush()

    file_codes = {item["code"] for item in questions_data}
    existing_questions = {
        q.code: q for q in db.scalars(select(Question).where(Question.code.in_(file_codes)))
    }
    for item in questions_data:
        skill = skills_by_code.get(item["skill"])
        if skill is None:
            raise ValueError(
                f"{item['code']}: kỹ năng '{item['skill']}' không có trong skills.json"
            )
        passage_code = item.get("passage_code")
        passage_id: int | None = None
        if passage_code is not None:
            passage = passages_by_code.get(passage_code)
            if passage is None:
                raise ValueError(
                    f"{item['code']}: đoạn văn '{passage_code}' không có trong passages.json"
                )
            passage_id = passage.id
        values = {
            "skill_id": skill.id,
            "content": item["content"],
            "passage_id": passage_id,
            "difficulty": item["difficulty"],
            "explanation": item["explanation"],
            "is_active": True,
        }
        question = existing_questions.get(item["code"])
        if question is None:
            question = Question(code=item["code"], **values)
            db.add(question)
            stats["questions_created"] += 1
            changed = False
        else:
            changed = _apply(question, values)

        current_options = {o.label: o for o in question.options}
        for label, option in zip(OPTION_LABELS, item["options"], strict=True):
            option_values = {
                "content": option["text"],
                "is_correct": bool(option["correct"]),
                "rationale": option.get("rationale"),
            }
            existing_option = current_options.get(label)
            if existing_option is None:
                question.options.append(QuestionOption(label=label, **option_values))
                stats["options_created"] += 1
            elif _apply(existing_option, option_values):
                changed = True
        if changed:
            stats["questions_updated"] += 1

    # Câu thuộc môn này nhưng không còn trong file: tắt đi
    stale = db.scalars(
        select(Question)
        .join(Skill)
        .where(Skill.subject_id == subject.id)
        .where(Question.code.not_in(file_codes))
        .where(Question.is_active.is_(True))
    )
    for question in stale:
        question.is_active = False
        stats["questions_deactivated"] += 1
    db.flush()

    _sync_prerequisites(db, prerequisite_graph, skills_by_code, stats)
    if lessons_data is not None:
        _sync_lessons(db, subject, lessons_data, skills_by_code, stats)
    if units_data is not None:
        _sync_units(db, subject, units_data, skills_by_code, stats)
    return stats


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    args = parser.parse_args()

    with SessionLocal() as db:
        stats = seed(db, args.data_dir)
        db.commit()
        subject_code = _load(args.data_dir, "subject.json")["code"]
        subject = db.scalar(select(Subject).where(Subject.code == subject_code))
        skills = subject.skills if subject else []
        n_skills = len(skills)
        n_questions = sum(1 for s in skills for q in s.questions if q.is_active)
        n_lessons = (
            db.scalar(
                select(func.count())
                .select_from(Lesson)
                .join(Skill)
                .where(Skill.subject_id == subject.id, Lesson.is_active.is_(True))
            )
            if subject
            else 0
        )

    changes = ", ".join(f"{k}={v}" for k, v in sorted(stats.items())) or "không có thay đổi"
    print(f"Seed TOEIC xong: {changes}")
    print(f"Hiện có {n_skills} kỹ năng, {n_questions} câu hỏi, {n_lessons} bài giảng trong môn.")


if __name__ == "__main__":
    main()
