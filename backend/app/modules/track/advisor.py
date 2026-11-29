"""Cố vấn cấp chương trình: lời khuyên liên môn cho mục tiêu đang xem.

Bản tổng hợp tức thời (fallback) sinh thẳng từ ma trận và tín hiệu thật, luôn có ngay. Bản AI
(qwen3) được cache trong track_advices theo dấu vân tay dữ liệu: dữ liệu chưa đổi thì đọc lại
bản cũ, không gọi AI lần nữa.
"""

import hashlib
import json
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from app.models.ai import BehaviorInsight, SkillAssessment
from app.models.content import Skill
from app.models.track import TrackAdvice
from app.models.user import User
from app.modules.ai.behavior import last_result
from app.modules.ai.mastery import LEVEL_LABEL
from app.modules.track.schemas import AdviceFocus, MatrixNode, TrackAdviceOut, TrackMatrixOut
from app.modules.track.service import build_matrix

IMPORTANCE_LABEL = {
    "core": "cốt lõi",
    "important": "quan trọng",
    "elective": "bổ trợ",
    "optional": "không bắt buộc",
}
WEAK_LEVELS = ("attempted", "familiar")
MAX_FOCUS = 2
MAX_WEAK_SKILLS = 2
MAX_BEHAVIORS = 2
SEVERITY_RANK = {"high": 0, "medium": 1}


def short_name(title: str, subject_code: str) -> str:
    """Tên gọn của môn để chèn vào câu: bỏ tiền tố mã môn, cắt phần phụ đề sau dấu ':'."""
    name = title
    for sep in (" · ", " - ", ": "):
        head, _, tail = name.partition(sep)
        if tail and head.strip().upper() == subject_code.upper():
            name = tail
    return name.split(":")[0].strip()


def _label(n: MatrixNode) -> str:
    return f"{short_name(n.title, n.subject_code)} ({n.subject_code})"


def gather_signals(db: Session, user_id: int, out: TrackMatrixOut) -> dict:
    """Kỹ năng yếu nhất và nhận định hành vi đáng lưu ý ở các môn đang học dở."""
    learning = {
        n.course_id: n
        for n in out.nodes
        if n.readiness in ("in_progress", "completed") and not n.is_background_known
    }
    weak: list[dict] = []
    behaviors: list[dict] = []
    if not learning:
        return {"weak_skills": weak, "behaviors": behaviors}

    latest = db.execute(
        select(Skill.course_id, Skill.name, SkillAssessment.level)
        .join(Skill, Skill.id == SkillAssessment.skill_id)
        .where(SkillAssessment.user_id == user_id, Skill.course_id.in_(list(learning)))
        .order_by(
            SkillAssessment.skill_id,
            SkillAssessment.created_at.desc(),
            SkillAssessment.id.desc(),
        )
        .ext(distinct_on(SkillAssessment.skill_id))
    ).all()
    for cid, name, level in latest:
        if level in WEAK_LEVELS:
            weak.append(
                {
                    "subject_code": learning[cid].subject_code,
                    "skill": name,
                    "level": level,
                    "level_label": LEVEL_LABEL[level],
                }
            )
    weak.sort(key=lambda w: (WEAK_LEVELS.index(w["level"]), w["subject_code"], w["skill"]))

    for cid, node in learning.items():
        run = last_result(db, user_id, cid)
        if run is None:
            continue
        for ins in db.scalars(
            select(BehaviorInsight)
            .where(
                BehaviorInsight.run_id == run.id,
                BehaviorInsight.severity.in_(tuple(SEVERITY_RANK)),
            )
            .order_by(BehaviorInsight.id)
        ).all():
            if ins.user_feedback == "disagree":
                continue
            behaviors.append(
                {
                    "subject_code": node.subject_code,
                    "kind": ins.kind,
                    "severity": ins.severity,
                    "summary": ins.summary,
                }
            )
    behaviors.sort(key=lambda b: (SEVERITY_RANK[b["severity"]], b["subject_code"]))
    return {"weak_skills": weak[:MAX_WEAK_SKILLS], "behaviors": behaviors[:MAX_BEHAVIORS]}


def fingerprint(out: TrackMatrixOut, signals: dict) -> str:
    """Đổi khi vòng, trạng thái, mức vững của môn hoặc tín hiệu đổi; AI cache theo giá trị này."""
    state = {
        "track": out.track.code,
        "nodes": [
            [n.course_code, n.ring, n.readiness, n.mastery_ratio, n.is_background_known]
            for n in sorted(out.nodes, key=lambda n: n.course_id)
        ],
        "signals": signals,
    }
    raw = json.dumps(state, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(raw.encode()).hexdigest()


def _focus_nodes(out: TrackMatrixOut) -> list[MatrixNode]:
    near = [n for n in out.nodes if n.ring == "near"]
    if near:
        return near[:MAX_FOCUS]
    # Không còn môn ở vòng gần: chọn môn chưa bị khóa ở vòng giữa / ngoài
    open_ = [n for n in out.nodes if n.readiness in ("ready", "in_progress")]
    return open_[:MAX_FOCUS]


def _why(n: MatrixNode, out: TrackMatrixOut, by_id: dict[int, MatrixNode]) -> str:
    parts = [f"Môn {IMPORTANCE_LABEL[n.importance]} của hướng {out.track.title}"]
    met = [
        by_id[e.from_course_id].subject_code
        for e in out.edges
        if e.to_course_id == n.course_id and e.satisfied
    ]
    if met:
        parts.append(f"đã đủ tiên quyết ({', '.join(met)})")
    opens = [u.subject_code for u in n.unlocks if by_id[u.course_id].ring != "completed"]
    if opens:
        parts.append(f"mở khóa trực tiếp cho {', '.join(opens)}")
    why = ", ".join(parts[:-1]) + (" và " if len(parts) > 1 else "") + parts[-1]
    if n.mastery_ratio > 0:
        why += f"; bạn đang nắm khoảng {round(n.mastery_ratio * 100)}%"
    return why + "."


def fallback_advice(out: TrackMatrixOut, signals: dict) -> TrackAdviceOut:
    by_id = {n.course_id: n for n in out.nodes}
    focus = _focus_nodes(out)
    title = out.track.title

    if focus:
        first = focus[0]
        opens = [u.subject_code for u in first.unlocks if by_id[u.course_id].ring != "completed"]
        headline = f"Ưu tiên nắm vững {first.subject_code}"
        headline += f" để mở khóa {', '.join(opens)}" if opens else ""
        headline += f" trên hướng {title}."
    elif out.nodes and all(n.ring == "completed" for n in out.nodes):
        headline = f"Bạn đã vững toàn bộ {len(out.nodes)} môn của hướng {title}."
    else:
        headline = f"Hãy bắt đầu từ môn nền tảng của hướng {title}."

    warnings = [
        f"{w['subject_code']}: kỹ năng {w['skill']} đang ở mức {w['level_label']}, "
        "nên củng cố trước khi sang môn sau."
        for w in signals.get("weak_skills", [])
    ]
    warnings += [f"{b['subject_code']}: {b['summary']}" for b in signals.get("behaviors", [])]
    if not warnings:
        locked_core = [n for n in out.nodes if n.importance == "core" and n.readiness == "locked"]
        if locked_core:
            n = locked_core[0]
            need = ", ".join(m.subject_code for m in n.missing_prerequisites)
            warnings.append(
                f"{_label(n)} là môn cốt lõi nhưng còn chờ {need}; "
                "học theo đúng thứ tự tiên quyết để không hổng kiến thức nền."
            )

    far = [n for n in out.nodes if n.ring == "far"]
    if far:
        names = [_label(n) for n in far[:3]]
        listed = ", ".join(names[:-1]) + " và " + names[-1] if len(names) > 1 else names[0]
        can_defer = (
            f"Các môn ở vòng ngoài như {listed} là phần bổ trợ, "
            "bạn chưa cần học gấp ở giai đoạn này."
        )
    else:
        can_defer = (
            f"Mọi môn của hướng {title} đều đáng học; cứ đi lần lượt theo thứ tự tiên quyết."
        )

    return TrackAdviceOut(
        track_code=out.track.code,
        source="fallback",
        model=None,
        generated_at=datetime.now(UTC),
        headline=headline,
        focus_now=[
            AdviceFocus(
                course_id=n.course_id,
                subject_code=n.subject_code,
                title=n.title,
                why=_why(n, out, by_id),
            )
            for n in focus
        ],
        warnings=warnings,
        can_defer=can_defer,
    )


def cached_ai(db: Session, user_id: int, track_id: int, fp: str) -> TrackAdvice | None:
    return db.scalar(
        select(TrackAdvice)
        .where(
            TrackAdvice.user_id == user_id,
            TrackAdvice.track_id == track_id,
            TrackAdvice.fingerprint == fp,
            TrackAdvice.source == "ai",
        )
        .order_by(TrackAdvice.created_at.desc(), TrackAdvice.id.desc())
        .limit(1)
    )


def get_advice(db: Session, user: User, track_code: str | None) -> TrackAdviceOut:
    """Luôn trả ngay: bản AI còn khớp dữ liệu nếu có, không thì bản tổng hợp tức thời."""
    out = build_matrix(db, user, track_code).out
    signals = gather_signals(db, user.id, out)
    row = cached_ai(db, user.id, out.track.id, fingerprint(out, signals))
    if row is not None:
        return TrackAdviceOut(
            **row.content,
            track_code=out.track.code,
            source="ai",
            model=row.model,
            generated_at=row.created_at,
        )
    return fallback_advice(out, signals)
