"""Gia sư trò chuyện: hỏi đáp nhiều lượt, dựa trên nội dung khóa học (RAG) và hồ sơ người học.

Hai phạm vi hội thoại:
- theo bài (trang bài học): tìm trong khóa của bài, ưu tiên đoạn của chính bài; hồ sơ gồm kỹ năng
  của bài, mức nắm vững AI đánh giá gần nhất và các câu làm sai gần đây.
- theo mục tiêu (trang Định hướng): tìm trong mọi môn của mục tiêu; hồ sơ là dữ kiện vòng Gần – Xa
  mà cố vấn liên môn dùng (mức quan trọng, tiên quyết, kỹ năng yếu, thói quen học).

Mỗi câu hỏi: lưu tin người học, tìm đoạn trích, ghép prompt (lịch sử gần nhất + hồ sơ + đoạn
trích), stream câu trả lời về trình duyệt, rồi hậu kiểm (số nguồn trích có thật, mã môn có thật)
và lưu tin trả lời cùng một dòng ai_runs để chấm sau.
"""

import json
import logging
import re
import threading
import time
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime

from fastapi import HTTPException, status
from sqlalchemy import Engine, delete, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.activity import Attempt, LessonProgress
from app.models.ai import AiRun, SkillAssessment, TutorMessage
from app.models.content import Course, Lesson, LessonSkill, Question, QuestionOption, Skill, Unit
from app.models.user import User
from app.modules.advising.profile import advising_profile
from app.modules.advising.rules import load_curriculum
from app.modules.ai.client import AiError, FakeClient, get_embedder, get_stream_client, model_for
from app.modules.ai.mastery import ERROR_LABEL, LEVEL_LABEL
from app.modules.enrollment import published_course
from app.modules.support.triage import Triage, classify, crisis_reply
from app.modules.track.advisor import CODE_RE, advice_input, gather_signals
from app.modules.track.service import build_matrix
from app.modules.tutor import knowledge
from app.modules.tutor.knowledge import Hit

log = logging.getLogger(__name__)

TASK = "tutor"  # khóa trong AI_TASK_MODELS và giá trị ai_runs.task
PROMPT_VERSION = "tutor-v1"
HISTORY_CHARS = 700  # tin cũ dài thì cắt bớt khi đưa lại cho model
RECENT_WRONG = 3
SHORT_FOLLOWUP = 40  # câu hỏi ngắn hơn (vd "còn LEFT JOIN?") thì tìm kèm câu hỏi trước
CITE_RE = re.compile(r"\[(\d{1,2})\]")
# Nguồn ghi bằng chữ, vd "[gợi ý cải thiện]", "[tài liệu 2]": không phải [n] hợp lệ. Bỏ qua ô đánh
# dấu "[ ]"/"[x]", liên kết markdown "[chữ](url)", chỉ số kiểu arr[i] (dính chữ phía trước) và
# [1, 2] (nhiều số đoạn).
LABEL_CITE_RE = re.compile(r" ?(?<![\w`])\[(?![xX ]\])(?![\d,\s]+\])([^\[\]\n]{1,60})\](?!\()")
CODE_SPAN_RE = re.compile(r"(```.*?```|`[^`\n]*`)", re.S)
LABEL_NUM_RE = re.compile(r"(?:tài liệu|đoạn|nguồn)\s*(\d{1,2})$", re.I)
NUM_CITE_RE = re.compile(r" ?(?<![\w`])\[(\d{1,2})\](?!\()")


def tidy_citations(answer: str, labels: list[str] | None = None) -> str:
    """Nguồn ghi bằng chữ → [n]: "[tài liệu 2]" → "[2]", tên đoạn trùng nhãn tài liệu thứ n → "[n]";
    còn lại (vd tên mục hồ sơ "[gợi ý cải thiện]") thì bỏ đi. Có danh sách tài liệu thì bỏ luôn [n]
    vượt số tài liệu."""
    names = [x.lower() for x in labels or []]

    def fix(m: re.Match) -> str:
        text = m.group(1).strip()
        if CODE_RE.fullmatch(text):  # mã môn "[CMP172]" là nội dung, không phải nguồn
            return m.group(0)
        num = LABEL_NUM_RE.search(text)
        if num:
            return f" [{num.group(1)}]"
        low = text.lower()
        for n, name in enumerate(names, start=1):
            if len(low) >= 4 and (low in name or name in low):
                return f" [{n}]"
        return ""

    def keep_num(m: re.Match) -> str:  # "[5]" khi chỉ có 3 tài liệu: nguồn bịa, bỏ đi
        return m.group(0) if 1 <= int(m.group(1)) <= len(names) else ""

    def tidy(p: str) -> str:
        p = LABEL_CITE_RE.sub(fix, p)
        return NUM_CITE_RE.sub(keep_num, p) if labels is not None else p

    # không đụng vào code: `...` và khối ```
    parts = CODE_SPAN_RE.split(answer)
    return "".join(p if i % 2 else tidy(p) for i, p in enumerate(parts))


@dataclass
class Scope:
    kind: str  # "lesson" | "track" | "advising"
    title: str
    course_ids: list[int]
    lesson_id: int | None = None  # chỉ lưu id: session của request đóng trước khi stream xong
    course_id: int | None = None
    track_id: int | None = None
    track_code: str | None = None
    codes: dict[int, str] = field(default_factory=dict)  # course_id -> mã môn (theo mục tiêu)

    def where(self, user_id: int):
        cond = TutorMessage.user_id == user_id
        if self.kind == "lesson":
            return cond & (TutorMessage.lesson_id == self.lesson_id)
        if self.kind == "advising":
            return cond & TutorMessage.lesson_id.is_(None) & TutorMessage.track_id.is_(None)
        return cond & (TutorMessage.track_id == self.track_id)


ADVISING_TITLE = "Cố vấn học vụ"


def resolve_scope(
    db: Session,
    user: User,
    lesson_id: int | None,
    track_code: str | None,
    advising: bool = False,
) -> Scope:
    if advising:
        return Scope(kind="advising", title=ADVISING_TITLE, course_ids=[])
    if lesson_id is not None:
        lesson = db.get(Lesson, lesson_id)
        if lesson is None or lesson.status != "active":
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy bài học")
        unit = db.get(Unit, lesson.unit_id)
        course = published_course(db, unit.course_id)
        return Scope(
            kind="lesson",
            title=lesson.title,
            course_ids=[course.id],
            lesson_id=lesson.id,
            course_id=course.id,
        )
    out = build_matrix(db, user, track_code).out
    return Scope(
        kind="track",
        title=out.track.title,
        course_ids=[n.course_id for n in out.nodes],
        track_id=out.track.id,
        track_code=out.track.code,
        codes={n.course_id: n.subject_code for n in out.nodes},
    )


def list_messages(db: Session, user: User, scope: Scope, limit: int = 100) -> list[TutorMessage]:
    rows = db.scalars(
        select(TutorMessage)
        .where(scope.where(user.id))
        .order_by(TutorMessage.id.desc())
        .limit(limit)
    ).all()
    return list(reversed(rows))


def clear_messages(db: Session, user: User, scope: Scope) -> int:
    n = db.execute(delete(TutorMessage).where(scope.where(user.id))).rowcount
    db.commit()
    return n or 0


# --- Hồ sơ người học -------------------------------------------------------------------------


def lesson_profile(db: Session, user: User, scope: Scope) -> dict:
    """Dữ kiện về người học trong bài đang mở; chỉ những gì hệ thống đã đo, không id nội bộ."""
    lesson = db.get(Lesson, scope.lesson_id)
    unit = db.get(Unit, lesson.unit_id)
    course = db.get(Course, scope.course_id)
    skills = db.execute(
        select(Skill.id, Skill.name)
        .join(LessonSkill, LessonSkill.skill_id == Skill.id)
        .where(LessonSkill.lesson_id == lesson.id)
        .order_by(Skill.position)
    ).all()
    skill_ids = [sid for sid, _ in skills]
    progress = db.scalar(
        select(LessonProgress).where(
            LessonProgress.user_id == user.id, LessonProgress.lesson_id == lesson.id
        )
    )
    latest = (
        {
            a.skill_id: a
            for a in db.scalars(
                select(SkillAssessment)
                .where(SkillAssessment.user_id == user.id, SkillAssessment.skill_id.in_(skill_ids))
                .order_by(
                    SkillAssessment.skill_id,
                    SkillAssessment.created_at.desc(),
                    SkillAssessment.id.desc(),
                )
                .ext(distinct_on(SkillAssessment.skill_id))
            ).all()
        }
        if skill_ids
        else {}
    )
    attempts = (
        db.execute(
            select(Attempt.is_correct)
            .where(
                Attempt.user_id == user.id,
                Attempt.skill_id.in_(skill_ids),
                Attempt.is_rapid_guess.is_(False),
            )
            .order_by(Attempt.answered_at.desc())
            .limit(20)
        )
        .scalars()
        .all()
        if skill_ids
        else []
    )

    skill_rows = []
    for sid, name in skills:
        row: dict = {"kỹ năng": name}
        a = latest.get(sid)
        if a is not None:
            row["mức nắm vững"] = LEVEL_LABEL[a.level]
            if a.main_error in ERROR_LABEL:
                row["lỗi chính"] = ERROR_LABEL[a.main_error]
            row["nhận xét gần nhất"] = a.reason
        else:
            row["mức nắm vững"] = "chưa được đánh giá"
        skill_rows.append(row)

    profile: dict = {
        "khóa học": course.title,
        "chương": unit.title,
        "bài đang học": lesson.title,
        "trạng thái bài": "đã hoàn thành"
        if progress and progress.completed_at
        else ("đang học" if progress else "mới mở"),
        "kỹ năng của bài": skill_rows,
    }
    if attempts:
        profile["20 câu gần nhất của các kỹ năng này"] = f"đúng {sum(attempts)}/{len(attempts)} câu"
    wrong = recent_wrong(db, user.id, skill_ids)
    if wrong:
        profile["câu làm sai gần đây"] = wrong
    return profile


def recent_wrong(db: Session, user_id: int, skill_ids: list[int]) -> list[dict]:
    if not skill_ids:
        return []
    rows = db.execute(
        select(Attempt.question_id, Attempt.selected_option_id)
        .where(
            Attempt.user_id == user_id,
            Attempt.skill_id.in_(skill_ids),
            Attempt.is_correct.is_(False),
            Attempt.selected_option_id.is_not(None),
        )
        .order_by(Attempt.answered_at.desc(), Attempt.id.desc())
        .limit(RECENT_WRONG)
    ).all()
    out = []
    for qid, oid in rows:
        q = db.get(Question, qid)
        chosen = db.get(QuestionOption, oid)
        right = db.scalar(
            select(QuestionOption).where(
                QuestionOption.question_id == qid, QuestionOption.is_correct.is_(True)
            )
        )
        item = {"đề": _clip(q.content, 240), "đã chọn": _clip(chosen.content, 160)}
        if chosen.error_code:
            item["kiểu lỗi"] = chosen.error_code
        if right is not None:
            item["đáp án đúng"] = _clip(right.content, 160)
        out.append(item)
    return out


def track_profile(db: Session, user: User, scope: Scope) -> dict:
    out = build_matrix(db, user, scope.track_code).out
    return advice_input(out, gather_signals(db, user.id, out))


def build_profile(db: Session, user: User, scope: Scope) -> dict:
    if scope.kind == "lesson":
        return lesson_profile(db, user, scope)
    if scope.kind == "advising":
        return advising_profile(db, user)
    return track_profile(db, user, scope)


# --- Prompt ----------------------------------------------------------------------------------

BASE_RULES = """Quy tắc:
- Trả lời bằng tiếng Việt, xưng "mình", gọi người học là "bạn", thân thiện và ngắn gọn (thường \
dưới 200 từ). Dùng markdown đơn giản: gạch đầu dòng, `mã`, khối ``` cho câu lệnh dài.
- Dựa trước hết vào phần "Tài liệu tham khảo" trong tin nhắn cuối. Khi dùng ý từ đoạn nào thì \
ghi số đoạn ngay sau ý đó, dạng [1] hoặc [2]. Không ghi số đoạn không có, không ghi tên mục hay \
chữ trong ngoặc vuông (vd [hồ sơ]); số liệu lấy từ hồ sơ thì không cần ghi nguồn.
- Tài liệu không đủ để trả lời thì nói rõ nội dung khóa học chưa đề cập; có thể giải thích ngắn \
bằng kiến thức chung nhưng phải nói đó là kiến thức ngoài khóa học.
- Dùng hồ sơ người học để cá nhân hóa (nhắc kỹ năng còn yếu, lỗi hay gặp, câu vừa làm sai). \
Không bịa thêm con số, phần trăm hay mức năng lực không có trong hồ sơ.
- Người học xin đáp án bài tập thì gợi ý từng bước để họ tự nghĩ trước; họ hỏi lại lần nữa mới \
nêu đáp án kèm lời giải.
- Nói tự nhiên: không nhắc tên trường dữ liệu, không nói "hồ sơ JSON" hay "đoạn tài liệu số"."""

LESSON_INTRO = """Bạn là gia sư AI của một hệ thống học tập thích ứng. Người học đang mở bài \
"{title}" và hỏi bạn trong khung trò chuyện bên cạnh bài giảng."""

TRACK_INTRO = """Bạn là cố vấn học tập AI của khoa Công nghệ thông tin. Người học đang xem bản đồ \
định hướng cho mục tiêu "{title}": các môn được hệ thống xếp theo vòng (near: học ngay, mid: học \
tiếp, far: bổ trợ, completed: đã vững), mức quan trọng, tiên quyết còn thiếu và tỉ lệ nắm vững. \
Bạn trả lời câu hỏi về nên học gì, vì sao, theo thứ tự nào, và giải thích kiến thức trong các môn. \
Chỉ nhắc mã môn có trong hồ sơ (ví dụ CMP1074)."""

ADVISING_INTRO = """Bạn là cố vấn học vụ AI của khoa Công nghệ thông tin. Sinh viên hỏi về \
tình huống học tập thực tế của họ: nợ môn, học lại, cải thiện điểm, GPA, cảnh báo học tập, \
nên đăng ký môn nào kỳ tới.
- Mọi con số (GPA, tín chỉ, ngưỡng, GPA sau khi học lại, trung bình cần đạt) đã được hệ thống tính \
sẵn trong hồ sơ: chỉ dùng đúng các số đó, không tự tính ra số mới. Câu hỏi cần con số hồ sơ không \
có thì hướng dẫn sinh viên dùng mục "Thử tính" trên trang.
- Điểm môn là thang 10, GPA là thang 4: không tự quy đổi hay cộng trừ để ra GPA mới. GPA sau khi \
học lại hoặc cải thiện đã có sẵn trong hồ sơ (mục "nếu học lại", "nếu chỉ cải thiện riêng môn \
này"): chỉ đọc lại đúng số đó, và đó là GPA khi chỉ học riêng một môn, không cộng dồn nhiều môn. \
Mức điểm hay tổ hợp nhiều môn không có trong hồ sơ thì nói dùng mục "Thử tính". Xếp loại \
(Giỏi, Khá…) sau khi học lại / cải thiện đã ghi sẵn cạnh từng GPA: chỉ nói "đủ loại Giỏi" khi \
hồ sơ ghi đúng xếp loại đó, không tự so ngưỡng.
- Quy định thì dựa vào tài liệu tham khảo (quy chế mẫu) và nhắc sinh viên xác nhận lại với cố vấn \
học tập hoặc phòng Đào tạo của trường.
- Lời khuyên phải cụ thể: môn nào học lại trước và vì sao (đang chặn môn nào), kỳ tới đăng ký gì, \
môn nào đáng cải thiện. Môn có khóa ôn trong hệ thống thì gợi ý ôn trước khi học lại.
- Học phí, phương án đăng ký kỳ tới (tiết kiệm / đủ tải), số kỳ tới tốt nghiệp, xét học bổng: \
dùng đúng số trong mục "tài chính" của hồ sơ (số mẫu, nhắc đối chiếu thông báo học phí của \
trường). Miễn giảm học phí, vay vốn, học bổng, gia hạn học phí: dựa vào tài liệu tham khảo và \
trích nguồn; không hứa chắc sinh viên được miễn, được vay hay được học bổng, mà nói điều kiện và \
nơi nộp hồ sơ (phòng Công tác sinh viên, phòng Kế hoạch - Tài chính, UBND xã/phường với vay vốn).
- Sinh viên thiếu tiền: nêu đủ các hướng có trong tài liệu tham khảo (giảm tín chỉ, gia hạn/chia \
đợt học phí, miễn giảm học phí, vay vốn, học bổng, việc làm thêm), mỗi hướng một dòng kèm \
điều kiện và số đoạn tài liệu ở cuối dòng, dạng [1].
- Không bao giờ tự đưa số điện thoại, đường dây nóng, địa chỉ hay trang web không có trong tài \
liệu tham khảo.
- Sinh viên căng thẳng, chán nản hay lo vì tiền thì động viên một câu ngắn trước khi tư vấn. Chỉ \
khi có dấu hiệu muốn tự làm hại bản thân mới khuyên họ nói ngay với người thân, cố vấn học tập \
hoặc đường dây hỗ trợ, và không tư vấn học vụ lúc đó.
- Việc cần người thật quyết (xin ngoại lệ, phúc khảo, hoàn cảnh đặc biệt, áp lực kéo dài) thì \
gợi ý bấm nút "Nhờ cán bộ hỗ trợ" trong khung chat để cán bộ của khoa liên hệ."""

PROFILE_MARK = "Hồ sơ người học (JSON):\n"
DOCS_MARK = "Tài liệu tham khảo:\n"
QUESTION_MARK = "\n\nCâu hỏi của người học: "


INTROS = {"lesson": LESSON_INTRO, "track": TRACK_INTRO, "advising": ADVISING_INTRO}


def system_prompt(scope: Scope, profile: dict) -> str:
    intro = INTROS[scope.kind].format(title=scope.title)
    return f"{intro}\n\n{BASE_RULES}\n\n{PROFILE_MARK}{json.dumps(profile, ensure_ascii=False)}"


def doc_label(hit: Hit, scope: Scope) -> str:
    code = scope.codes.get(hit.course_id)
    return f"{code} · {hit.locator}" if code else hit.locator


def user_turn(question: str, hits: list[Hit], scope: Scope) -> str:
    if hits:
        docs = "\n\n".join(
            f"[{i}] {doc_label(h, scope)}\n{h.content}" for i, h in enumerate(hits, start=1)
        )
    elif scope.kind == "advising":
        docs = "(không tìm thấy đoạn nào liên quan trong quy chế)"
    else:
        docs = "(không tìm thấy đoạn nào liên quan trong nội dung khóa học)"
    return f"{DOCS_MARK}{docs}{QUESTION_MARK}{question}"


def build_messages(
    scope: Scope, profile: dict, history: list[TutorMessage], hits: list[Hit], question: str
) -> list[dict]:
    msgs = [{"role": "system", "content": system_prompt(scope, profile)}]
    for m in history[-settings.TUTOR_HISTORY_TURNS :]:
        msgs.append(
            {
                "role": "user" if m.role == "learner" else "assistant",
                "content": _clip(m.content, HISTORY_CHARS),
            }
        )
    # Lịch sử bắt đầu bằng câu trả lời (bị cắt mất câu hỏi) thì bỏ để giữ thứ tự hỏi – đáp
    while len(msgs) > 1 and msgs[1]["role"] == "assistant":
        msgs.pop(1)
    msgs.append({"role": "user", "content": user_turn(question, hits, scope)})
    return msgs


def search_query(question: str, history: list[TutorMessage]) -> str:
    """Câu hỏi nối tiếp ngắn ("còn LEFT JOIN thì sao?") được tìm kèm câu hỏi trước đó."""
    if len(question) >= SHORT_FOLLOWUP:
        return question
    prev = next((m.content for m in reversed(history) if m.role == "learner"), None)
    return f"{prev} {question}" if prev else question


# --- AI giả ----------------------------------------------------------------------------------


def fake_reply(messages: list[dict]) -> str:
    """AI giả (AI_PROVIDER=fake): trả lời bằng chính đoạn trích tìm được và hồ sơ người học, để
    thử toàn bộ đường đi (tìm kiếm, stream, trích nguồn, lưu lịch sử) mà không cần model."""
    last = messages[-1]["content"]
    docs_part, _, question = last.partition(QUESTION_MARK)
    docs_part = docs_part.removeprefix(DOCS_MARK)
    blocks = re.findall(r"^\[(\d+)\] (.+)\n((?:.+\n?)+)", docs_part, flags=re.M)
    profile: dict = {}
    sys_content = messages[0]["content"]
    if PROFILE_MARK in sys_content:
        try:
            profile = json.loads(sys_content.split(PROFILE_MARK, 1)[1])
        except ValueError:
            profile = {}

    if "GPA tích lũy (thang 4)" in profile or "bảng điểm" in profile:
        return fake_advising_reply(question, blocks, profile)
    parts = [f'*(Chế độ AI thử nghiệm)* Về câu hỏi "{_clip(question.strip(), 80)}":']
    if blocks:
        n, label, body = blocks[0]
        parts.append(f"\n\nTheo **{label}**, {_first_sentences(body)} [{n}]")
        if len(blocks) > 1:
            n2, label2, _ = blocks[1]
            parts.append(f"\n\nBạn có thể đọc thêm phần **{label2}** [{n2}].")
    else:
        parts.append(
            "\n\nMình chưa tìm thấy nội dung nào trong khóa học khớp với câu hỏi này. "
            "Bạn thử hỏi cụ thể hơn, ví dụ nêu tên khái niệm hoặc câu lệnh."
        )
    weak = [
        s["kỹ năng"]
        for s in profile.get("kỹ năng của bài", [])
        if s.get("mức nắm vững") in ("Mới làm", "Làm quen")
    ] or [w["skill"] for w in profile.get("weak_skills", [])]
    if weak:
        parts.append(f"\n\nGợi ý riêng cho bạn: kỹ năng **{weak[0]}** còn yếu, nên luyện thêm.")
    return "".join(parts)


def fake_advising_reply(question: str, blocks: list, profile: dict) -> str:
    """AI giả cho cố vấn học vụ: ghép số liệu hồ sơ (nợ môn, cải thiện, cảnh báo) và quy chế."""
    parts = [f'*(Chế độ AI thử nghiệm)* Về câu hỏi "{_clip(question.strip(), 80)}":']
    if profile.get("bảng điểm") == "chưa nhập":
        parts.append("\n\nBạn chưa nhập bảng điểm nên mình chưa tư vấn theo số liệu riêng được.")
    else:
        parts.append(
            f"\n\nGPA tích lũy của bạn là **{profile.get('GPA tích lũy (thang 4)')}** "
            f"({profile.get('xếp loại hiện tại')}), đã tích lũy "
            f"{profile.get('tín chỉ đã tích lũy')} tín chỉ."
        )
        debts = [d for d in profile.get("môn đang nợ", []) if isinstance(d, dict)]
        if debts:
            d = debts[0]
            blocks_txt = ", ".join(d["đang chặn các môn"][:3]) or "không môn nào"
            retake = next(iter(d["nếu học lại"].items()), None)
            parts.append(
                f"\n\n- Nên học lại **{d['môn']}** trước vì đang chặn: {blocks_txt}."
                + (f" Nếu {retake[0]} thì {retake[1]}." if retake else "")
            )
        imp = [i for i in profile.get("gợi ý cải thiện điểm", []) if isinstance(i, dict)]
        if imp:
            parts.append(f"\n- Môn đáng cải thiện nhất: **{imp[0]['môn']}**.")
        warns = [w for w in profile.get("cảnh báo học tập", []) if w != "không có"]
        if warns:
            parts.append(f"\n- Lưu ý: {warns[0]}.")
    if blocks:
        n, label, body = blocks[0]
        parts.append(f"\n\nTheo **{label}**, {_first_sentences(body, 200)} [{n}]")
    parts.append("\n\nBạn nên xác nhận lại với cố vấn học tập hoặc phòng Đào tạo nhé.")
    return "".join(parts)


def _first_sentences(text: str, limit: int = 260) -> str:
    flat = " ".join(line.strip() for line in text.splitlines() if line.strip())
    flat = re.sub(r"[*`#|]", "", flat)
    return _clip(flat, limit)


def _clip(text: str, limit: int) -> str:
    text = text.strip()
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


# --- Hậu kiểm --------------------------------------------------------------------------------


GPA_RE = re.compile(r"(?<![\d.,])([0-4][.,]\d{1,2})(?![\d.,]*\d)")


def unknown_numbers(answer: str, profile: dict, hits: list[Hit]) -> list[str]:
    """Số dạng GPA (vd 2.35, 3,2) trong câu trả lời mà hồ sơ và quy chế trích dẫn không có:
    dấu hiệu AI tự tính hoặc bịa số."""
    pool = json.dumps(profile, ensure_ascii=False) + " " + " ".join(h.content for h in hits)
    have = {float(x.replace(",", ".")) for x in GPA_RE.findall(pool)}
    have |= {float(x) for x in re.findall(r"(?<![\d.])([0-4])(?![\d.,])", pool)}
    flags = []
    for raw in GPA_RE.findall(answer):
        if float(raw.replace(",", ".")) not in have:
            flags.append(f"Số {raw} không có trong số liệu hệ thống tính.")
    return sorted(set(flags))


def check_answer(
    answer: str, hits: list[Hit], scope: Scope, profile: dict | None = None
) -> tuple[list[dict], list[str]]:
    """Nguồn đã trích (đúng số đoạn được đưa) và các điểm đáng ngờ để giao diện cảnh báo."""
    flags: list[str] = []
    cited: list[int] = []
    for n in (int(x) for x in CITE_RE.findall(answer)):
        if 1 <= n <= len(hits):
            if n not in cited:
                cited.append(n)
        else:
            flags.append(f"Trích nguồn [{n}] không có thật.")
    if scope.kind == "track":
        known = set(scope.codes.values())
        for code in sorted(set(CODE_RE.findall(answer))):
            if code not in known:
                flags.append(f"Nhắc mã môn {code} không có trong mục tiêu này.")
    if scope.kind == "advising":
        known = set(load_curriculum().subjects) | set(CODE_RE.findall(json.dumps(profile or {})))
        for code in sorted(set(CODE_RE.findall(answer))):
            if code not in known:
                flags.append(f"Nhắc mã môn {code} không có trong chương trình.")
        flags.extend(unknown_numbers(answer, profile or {}, hits))
    citations = [citation(i, hits[i - 1], scope, i in cited) for i in range(1, len(hits) + 1)]
    return citations, sorted(set(flags))


def citation(n: int, hit: Hit, scope: Scope, cited: bool) -> dict:
    return {
        "n": n,
        "chunk_id": hit.id,
        "label": doc_label(hit, scope),
        "source_type": hit.source_type,
        "lesson_id": hit.lesson_id,
        "course_id": hit.course_id,
        "cited": cited,
    }


# --- Một lượt hỏi đáp ------------------------------------------------------------------------

# Mỗi người học chỉ một câu đang được trả lời (máy chỉ CPU chạy model tuần tự). Lưu thời điểm
# bắt đầu: stream không bao giờ chạy (trình duyệt đóng trước) thì tự hết hạn
_lock = threading.Lock()
_busy: dict[int, float] = {}


@dataclass
class Turn:
    user_id: int
    scope: Scope
    question: str
    question_id: int
    messages: list[dict]
    hits: list[Hit]
    retrieval_ms: int
    profile: dict
    triage: Triage = field(default_factory=lambda: Triage("khac", False))


DEFAULT_TOPIC = {"advising": "hoc_vu"}


def crisis_client() -> FakeClient:
    """Có dấu hiệu khủng hoảng: không hỏi model, trả câu cố định kèm đường dây hỗ trợ."""
    return FakeClient(replies=[crisis_reply()], model="safety-reply")


def prepare_turn(db: Session, user: User, scope: Scope, question: str) -> Turn:
    """Phần chạy trước khi stream: lưu câu hỏi, tìm đoạn trích, ghép prompt."""
    question = question.strip()
    if not question:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Câu hỏi trống")
    now = time.monotonic()
    with _lock:
        since = _busy.get(user.id)
        if since is not None and now - since < settings.AI_TIMEOUT_SEC + 60:
            raise HTTPException(
                status.HTTP_429_TOO_MANY_REQUESTS, "Gia sư đang trả lời câu trước của bạn"
            )
        _busy[user.id] = now
    try:
        history = list_messages(db, user, scope, limit=settings.TUTOR_HISTORY_TURNS)
        profile = build_profile(db, user, scope)
        t0 = time.monotonic()
        hits = knowledge.search(
            db,
            scope.course_ids,
            search_query(question, history),
            settings.TUTOR_TOP_K,
            get_embedder(),
            lesson_id=scope.lesson_id,
            regulation=scope.kind == "advising",
        )
        retrieval_ms = round((time.monotonic() - t0) * 1000)
        msg = TutorMessage(
            user_id=user.id,
            lesson_id=scope.lesson_id,
            track_id=scope.track_id,
            role="learner",
            content=question,
        )
        db.add(msg)
        db.commit()
        return Turn(
            user_id=user.id,
            scope=scope,
            question=question,
            question_id=msg.id,
            messages=build_messages(scope, profile, history, hits, question),
            hits=hits,
            retrieval_ms=retrieval_ms,
            profile=profile,
            triage=classify(question, DEFAULT_TOPIC.get(scope.kind, "khac")),
        )
    except BaseException:
        release(user.id)
        raise


def turn_labels(turn: Turn) -> list[str]:
    return [doc_label(h, turn.scope) for h in turn.hits]


def release(user_id: int) -> None:
    with _lock:
        _busy.pop(user_id, None)


def sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def stream_turn(bind: Engine, turn: Turn, client=None) -> Iterator[str]:
    """Stream câu trả lời dạng Server-Sent Events: meta (nguồn) → delta… → done | error.

    Sau cùng (kể cả khi trình duyệt ngắt giữa chừng) lưu phần đã trả lời và một dòng ai_runs.
    """
    started = datetime.now(UTC)
    t0 = time.monotonic()
    pieces: list[str] = []
    error: str | None = None
    saved = False
    if turn.triage.crisis:
        client = crisis_client()
    client = client or get_stream_client(fake_reply, model=model_for(TASK))
    model = getattr(client, "model", None)
    try:
        yield sse(
            "meta",
            {
                "question_id": turn.question_id,
                "triage": turn.triage.as_dict(),
                "sources": [
                    citation(i, h, turn.scope, False) for i, h in enumerate(turn.hits, start=1)
                ],
            },
        )
        try:
            for piece in client.chat_stream(
                turn.messages,
                num_predict=settings.TUTOR_NUM_PREDICT,
                temperature=settings.TUTOR_TEMPERATURE,
            ):
                pieces.append(piece)
                yield sse("delta", {"text": piece})
        except AiError as e:
            error = str(e)
            log.warning("Gia sư AI lỗi (user %s): %s", turn.user_id, e)
        raw = "".join(pieces).strip()
        answer = tidy_citations(raw, turn_labels(turn)) if turn.scope.kind == "advising" else raw
        citations, flags = check_answer(answer, turn.hits, turn.scope, turn.profile)
        if turn.triage.crisis:
            flags = []
        last = getattr(client, "last", None)
        if last is not None and last.truncated:
            flags.append("Câu trả lời bị cắt vì quá dài.")
        message_id = _save(bind, turn, answer, citations, flags, error, model, started, t0, last)
        saved = True
        if error and not answer:
            yield sse("error", {"detail": "Gia sư AI đang bận hoặc chưa bật, bạn thử lại sau nhé."})
        else:
            yield sse(
                "done",
                {
                    "message_id": message_id,
                    "citations": citations,
                    "flags": flags,
                    "triage": turn.triage.as_dict(),
                    # trình duyệt thay phần chữ đã hiện bằng bản đã sửa nguồn (nếu có sửa)
                    **({"text": answer} if answer != raw else {}),
                },
            )
    except GeneratorExit:  # trình duyệt đóng kết nối: vẫn lưu phần đã có (nếu chưa lưu)
        if not saved:
            answer = "".join(pieces).strip()
            if turn.scope.kind == "advising":
                answer = tidy_citations(answer, turn_labels(turn))
            citations, flags = check_answer(answer, turn.hits, turn.scope, turn.profile)
            _save(bind, turn, answer, citations, flags, "client_closed", model, started, t0, None)
        raise
    finally:
        release(turn.user_id)


def _save(
    bind: Engine,
    turn: Turn,
    answer: str,
    citations: list[dict],
    flags: list[str],
    error: str | None,
    model: str | None,
    started: datetime,
    t0: float,
    last,
) -> int | None:
    """Lưu tin trả lời và nhật ký ai_runs bằng session riêng (request gốc đã đóng)."""
    try:
        with Session(bind=bind) as db:
            run = AiRun(
                user_id=turn.user_id,
                course_id=turn.scope.course_id,
                task=TASK,
                trigger=f"chat_{turn.scope.kind}",
                status="failed" if error and not answer else "ok",
                model=model,
                prompt_version=PROMPT_VERSION,
                input={
                    "scope": turn.scope.kind,
                    "lesson_id": turn.scope.lesson_id,
                    "track_code": turn.scope.track_code,
                    "question": turn.question,
                    "retrieval_ms": turn.retrieval_ms,
                    "triage": turn.triage.as_dict(),
                    "profile": turn.profile,
                    "prompt_tokens": getattr(last, "prompt_tokens", None),
                    "output_tokens": getattr(last, "output_tokens", None),
                },
                output={"answer": answer, "flags": flags},
                chunk_ids=[h.id for h in turn.hits],
                errors=[error] if error else None,
                latency_ms=round((time.monotonic() - t0) * 1000),
                started_at=started,
                finished_at=datetime.now(UTC),
            )
            db.add(run)
            db.flush()
            message_id = None
            if answer:
                msg = TutorMessage(
                    user_id=turn.user_id,
                    lesson_id=turn.scope.lesson_id,
                    track_id=turn.scope.track_id,
                    role="assistant",
                    content=answer,
                    citations=citations,
                    run_id=run.id,
                )
                db.add(msg)
                db.flush()
                message_id = msg.id
            db.commit()
            return message_id
    except Exception:  # không làm hỏng luồng trả lời vì lỗi ghi nhật ký
        log.exception("Không lưu được lượt chat của user %s", turn.user_id)
        return None
