"""Cố vấn cấp chương trình: lời khuyên liên môn cho mục tiêu đang xem.

Bản tổng hợp tức thời (fallback) sinh thẳng từ ma trận và tín hiệu thật, luôn có ngay. Bản AI
(qwen3) được cache trong track_advices theo dấu vân tay dữ liệu: dữ liệu chưa đổi thì đọc lại
bản cũ, không gọi AI lần nữa.
"""

import hashlib
import json
import logging
import re
import threading
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.ai import AiRun, BehaviorInsight, SkillAssessment
from app.models.content import Skill
from app.models.track import TrackAdvice
from app.models.user import User
from app.modules.ai.client import AiError, get_client, model_for
from app.modules.ai.mastery import LEVEL_LABEL
from app.modules.ai.service import DONE, HAS_RESULT
from app.modules.track.schemas import (
    AdviceFocus,
    MatrixNode,
    TrackAdviceOut,
    TrackMatrixOut,
)
from app.modules.track.service import build_matrix

log = logging.getLogger(__name__)
TASK = "track_advice"  # khóa trong AI_TASK_MODELS nếu muốn dùng model riêng cho việc này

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
    """Kỹ năng yếu nhất và nhận định hành vi đáng lưu ý ở các môn đang học dở (chưa vững)."""
    learning = {n.course_id: n for n in out.nodes if n.readiness == "in_progress"}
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
        # Cùng lần phân tích mà trang Hành vi học tập đang hiển thị
        run = db.scalar(
            select(AiRun)
            .where(
                AiRun.user_id == user_id,
                AiRun.course_id == cid,
                AiRun.task == "behavior",
                AiRun.status.in_(DONE),
                HAS_RESULT,
            )
            .order_by(AiRun.id.desc())
            .limit(1)
        )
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


def current_model() -> str:
    return "fake" if settings.AI_PROVIDER == "fake" else model_for(TASK)


def fingerprint(out: TrackMatrixOut, signals: dict) -> str:
    """Đổi khi vòng, trạng thái, mức vững của môn, tín hiệu hoặc model đổi; AI cache theo giá trị
    này (đổi sang máy chạy model thật thì bản của AI giả không còn được dùng)."""
    state = {
        "model": current_model(),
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
    fp = fingerprint(out, signals)
    key = (user.id, out.track.id)
    with _lock:
        pending = key in _running
        failed = _failed.get(key) == fp
    row = cached_ai(db, user.id, out.track.id, fp)
    if row is not None:
        return TrackAdviceOut(
            **row.content,
            track_code=out.track.code,
            source="ai",
            model=row.model,
            generated_at=row.created_at,
            ai_pending=pending,
        )
    return fallback_advice(out, signals).model_copy(
        update={"ai_pending": pending, "ai_error": failed}
    )


# --- Phân tích sâu bằng AI -------------------------------------------------------------------

# Việc đang chạy và lần lỗi gần nhất, theo (người học, mục tiêu). Giữ trong bộ nhớ: backend chạy
# một tiến trình, mất khi khởi động lại cũng không sao (bấm lại là chạy lại).
_lock = threading.Lock()
_running: set[tuple[int, int]] = set()
_failed: dict[tuple[int, int], str] = {}

SYSTEM_PROMPT = """Bạn là cố vấn học tập của khoa Công nghệ thông tin. Người học đã chọn một \
mục tiêu (chuyên ngành hoặc vai trò nghề nghiệp). Hệ thống đã tính sẵn cho từng môn: mức quan \
trọng trong mục tiêu, vòng gần – xa (vòng 1 học ngay, vòng 2 học tiếp, vòng 3 bổ trợ, đã vững), \
trạng thái sẵn sàng, tỉ lệ nắm vững, môn tiên quyết còn thiếu; kèm kỹ năng yếu và thói quen học \
đáng lưu ý ở các môn đang học.

Viết lời khuyên ngắn gọn bằng tiếng Việt, xưng "bạn", chỉ dựa trên dữ kiện được cho:
- headline: một câu nêu việc quan trọng nhất cần làm lúc này.
- focus_now: 1–2 môn nên tập trung ngay (chỉ chọn môn ở trạng thái ready hoặc in_progress, không \
trùng mã; nếu tất cả các môn đều đã vững thì để mảng rỗng []), mỗi môn một câu "why" có dẫn chứng \
từ dữ kiện (mức quan trọng, môn được mở khóa, tỉ lệ nắm vững).
- warnings: 0–3 cảnh báo về lỗ hổng kiến thức hoặc thói quen học, dựa trên weak_skills, behaviors \
hoặc môn cốt lõi đang bị khóa.
- can_defer: một câu nêu các môn ở vòng 3 (bổ trợ) chưa cần vội.
Chỉ nhắc mã môn có trong dữ kiện (ví dụ CMP1074). Không tự đặt ra con số phần trăm: chỉ dùng \
đúng các phần trăm có trong dữ kiện. Không nhắc tên trường dữ liệu tiếng Anh."""

FIX_PROMPT = """Kết quả trên chưa đạt vì:
{errors}
Hãy sửa đúng các lỗi này và trả lại TOÀN BỘ JSON."""

CODE_RE = re.compile(r"\b(?:[A-Z]{3}\d{3,4}|ENC)\b")
PERCENT_RE = re.compile(r"(\d{1,3})\s?%")


def advice_schema(codes: list[str]) -> dict:
    text = {"type": "string", "minLength": 1, "maxLength": 400}
    return {
        "type": "object",
        "properties": {
            "headline": text,
            "focus_now": {
                "type": "array",
                "maxItems": 2,
                "items": {
                    "type": "object",
                    "properties": {"subject_code": {"type": "string", "enum": codes}, "why": text},
                    "required": ["subject_code", "why"],
                },
            },
            "warnings": {"type": "array", "maxItems": 3, "items": text},
            "can_defer": text,
        },
        "required": ["headline", "focus_now", "warnings", "can_defer"],
    }


def advice_input(out: TrackMatrixOut, signals: dict) -> dict:
    """Dữ kiện gửi AI: chỉ những gì code đã tính, không có id nội bộ."""
    code_of = {n.course_id: n.subject_code for n in out.nodes}
    return {
        "goal": {"title": out.track.title, "kind": out.track.kind},
        "courses": [
            {
                "subject_code": n.subject_code,
                "name": short_name(n.title, n.subject_code),
                "importance": IMPORTANCE_LABEL[n.importance],
                "ring": n.ring,
                "readiness": n.readiness,
                "mastery_percent": round(n.mastery_ratio * 100),
                "missing_prerequisites": [m.subject_code for m in n.missing_prerequisites],
                "unlocks": [code_of[u.course_id] for u in n.unlocks],
            }
            for n in out.nodes
        ],
        "weak_skills": signals.get("weak_skills", []),
        "behaviors": signals.get("behaviors", []),
    }


def messages_for(data: dict) -> list[dict]:
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": "Dữ kiện:\n" + json.dumps(data, ensure_ascii=False)},
    ]


def fake_reply(messages: list[dict]) -> str:
    """AI giả (AI_PROVIDER=fake): dựng câu trả lời hợp lệ từ chính dữ kiện."""
    data = json.loads(messages[1]["content"].split("\n", 1)[1])
    courses = data["courses"]
    open_ = [c for c in courses if c["readiness"] in ("ready", "in_progress")]
    near = [c for c in open_ if c["ring"] == "near"] or open_
    focus = [
        {
            "subject_code": c["subject_code"],
            "why": f"{c['name']} là môn {c['importance']} của hướng {data['goal']['title']}"
            + (f" và mở khóa {', '.join(c['unlocks'])}" if c["unlocks"] else "")
            + ".",
        }
        for c in near[:2]
    ]
    warnings = [
        f"{w['subject_code']}: kỹ năng {w['skill']} mới ở mức {w['level_label']}, nên củng cố."
        for w in data["weak_skills"]
    ] + [f"{b['subject_code']}: {b['summary']}" for b in data["behaviors"]]
    far = [f"{c['name']} ({c['subject_code']})" for c in courses if c["ring"] == "far"]
    return json.dumps(
        {
            "headline": (
                f"Tập trung vào {focus[0]['subject_code']} trước để đi đúng lộ trình "
                f"{data['goal']['title']}."
                if focus
                else f"Bạn đang đi đúng lộ trình {data['goal']['title']}."
            ),
            "focus_now": focus,
            "warnings": warnings[:3],
            "can_defer": (
                f"Chưa cần vội các môn bổ trợ: {', '.join(far)}."
                if far
                else "Các môn đều quan trọng, cứ học lần lượt theo tiên quyết."
            ),
        },
        ensure_ascii=False,
    )


def check_advice(
    raw: str, out: TrackMatrixOut, signals: dict | None = None
) -> tuple[dict | None, list[str]]:
    """Hậu kiểm: đúng khuôn, chỉ nhắc mã môn có thật, môn tập trung phải học được ngay, không
    bịa phần trăm. Trả (nội dung đã chuẩn hóa, danh sách lỗi)."""
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return None, ["Kết quả không phải JSON hợp lệ."]
    errors: list[str] = []
    if not isinstance(data, dict):
        return None, ["Kết quả phải là một đối tượng JSON."]
    by_code = {n.subject_code: n for n in out.nodes}
    has_open = any(n.readiness in ("ready", "in_progress") for n in out.nodes)
    texts: list[str] = []
    for key in ("headline", "can_defer"):
        if not isinstance(data.get(key), str) or not data[key].strip():
            errors.append(f"Thiếu {key}.")
        else:
            texts.append(data[key])
    warnings = data.get("warnings")
    if not isinstance(warnings, list) or not all(isinstance(w, str) for w in warnings):
        errors.append("warnings phải là danh sách câu.")
        warnings = []
    texts += warnings
    focus_raw = data.get("focus_now")
    focus: list[AdviceFocus] = []
    if not isinstance(focus_raw, list):
        errors.append("focus_now phải là danh sách.")
    elif has_open and not focus_raw:
        errors.append("focus_now cần 1–2 môn.")
    elif not has_open and focus_raw:
        errors.append("Tất cả các môn đều đã vững, focus_now phải để rỗng.")
    else:
        seen_codes: set[str] = set()
        for f in focus_raw[:2]:
            code = f.get("subject_code") if isinstance(f, dict) else None
            node = by_code.get(code or "")
            why = f.get("why") if isinstance(f, dict) else None
            if node is None:
                errors.append(f"focus_now có mã môn lạ '{code}'.")
            elif code in seen_codes:
                errors.append(f"focus_now bị trùng mã môn {code}.")
            elif node.readiness not in ("ready", "in_progress"):
                errors.append(f"{code} đang {node.readiness}, không đưa vào focus_now.")
            elif not isinstance(why, str) or not why.strip():
                errors.append(f"Thiếu lý do (why) cho {code}.")
            else:
                seen_codes.add(code)
                texts.append(why)
                focus.append(
                    AdviceFocus(
                        course_id=node.course_id,
                        subject_code=code,
                        title=node.title,
                        why=why.strip(),
                    )
                )
    allowed_percent = {round(n.mastery_ratio * 100) for n in out.nodes} | {
        round(n.vector_similarity * 100) for n in out.nodes
    }
    for b in (signals or {}).get("behaviors", []):
        for p in PERCENT_RE.findall(b.get("summary", "")):
            allowed_percent.add(int(p))
    for t in texts:
        for code in CODE_RE.findall(t):
            if code not in by_code:
                errors.append(f"Nhắc mã môn không có thật: {code}.")
        for p in PERCENT_RE.findall(t):
            if int(p) not in allowed_percent:
                errors.append(f"Con số {p}% không có trong dữ kiện.")
    if errors:
        return None, sorted(set(errors))
    return {
        "headline": data["headline"].strip(),
        "focus_now": [f.model_dump() for f in focus],
        "warnings": [w.strip() for w in warnings if w.strip()][:3],
        "can_defer": data["can_defer"].strip(),
    }, []


def request_refresh(db: Session, user: User, track_code: str | None) -> tuple[str, tuple | None]:
    """Xếp một lần phân tích sâu. Trả lý do và tham số để chạy nền (None nếu không cần chạy)."""
    out = build_matrix(db, user, track_code).out
    signals = gather_signals(db, user.id, out)
    fp = fingerprint(out, signals)
    if cached_ai(db, user.id, out.track.id, fp) is not None:
        return "up_to_date", None
    key = (user.id, out.track.id)
    with _lock:
        if key in _running:
            return "already_pending", None
        _running.add(key)
        _failed.pop(key, None)
    return "queued", (user.id, out.track.id, out.track.code, fp)


def run_refresh(bind, user_id: int, track_id: int, track_code: str, fp: str, client=None) -> None:
    """Chạy nền: gọi model, hậu kiểm (sửa một lần nếu sai), đạt thì lưu track_advices."""
    key = (user_id, track_id)
    actual_fp = fp
    with Session(bind=bind) as db:
        try:
            user = db.get(User, user_id)
            if user is None:
                return
            out = build_matrix(db, user, track_code).out
            signals = gather_signals(db, user_id, out)
            actual_fp = fingerprint(out, signals)
            data = advice_input(out, signals)
            messages = messages_for(data)
            client = client or get_client(fake_reply, model=model_for(TASK))
            schema = advice_schema([n.subject_code for n in out.nodes])
            content, errors = None, ["chưa gọi"]
            for _ in range(2):  # lần đầu và một lần sửa
                reply = client.chat(messages, schema)
                content, errors = check_advice(reply.content, out, signals)
                if content is not None:
                    break
                messages = [
                    *messages,
                    {"role": "assistant", "content": reply.content},
                    {"role": "user", "content": FIX_PROMPT.format(errors="\n".join(errors))},
                ]
            if content is None:
                raise AiError("; ".join(errors))
            db.add(
                TrackAdvice(
                    user_id=user_id,
                    track_id=track_id,
                    fingerprint=actual_fp,
                    source="ai",
                    model=getattr(client, "model", None),
                    content=content,
                )
            )
            db.commit()
        except Exception as e:  # lỗi gì cũng phải bật cờ lỗi, không làm sập luồng nền
            log.warning("Cố vấn AI lỗi (user %s, %s): %s", user_id, track_code, e)
            with _lock:
                _failed[key] = actual_fp
        finally:
            with _lock:
                _running.discard(key)
