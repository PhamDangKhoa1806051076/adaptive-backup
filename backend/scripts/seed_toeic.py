"""Nạp nội dung TOEIC Part 5–6 từ data/courses/toeic-p56 vào database.

Chạy từ thư mục backend/:

    python -m scripts.seed_toeic

Idempotent: tìm theo mã (subject.code, skill.code, question.code, option label) rồi tạo mới
hoặc cập nhật cho khớp với file JSON, nên chạy lại nhiều lần không sinh bản ghi trùng.
Câu hỏi có trong database nhưng đã bị xoá khỏi file sẽ bị tắt (is_active = false) chứ không
xoá, vì có thể đã có lượt trả lời (attempts) tham chiếu tới.
"""

import argparse
import json
from collections import Counter
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import SessionLocal
from app.models.content import Passage, Question, QuestionOption, Skill, Subject

DEFAULT_DATA_DIR = Path(__file__).resolve().parents[2] / "data" / "courses" / "toeic-p56"
OPTION_LABELS = ("A", "B", "C", "D")
BKT_FIELDS = ("p_init", "p_learn", "p_guess", "p_slip")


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

    changes = ", ".join(f"{k}={v}" for k, v in sorted(stats.items())) or "không có thay đổi"
    print(f"Seed TOEIC xong: {changes}")
    print(f"Hiện có {n_skills} kỹ năng, {n_questions} câu hỏi trong môn.")


if __name__ == "__main__":
    main()
