"""Đọc mục tiêu và tiến độ thật của người học từ tầng học sâu, dựng ma trận Gần – Xa."""

from dataclasses import dataclass

from fastapi import HTTPException, status
from sqlalchemy import case, delete, func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from app.models.activity import Attempt, LessonProgress
from app.models.ai import SkillAssessment
from app.models.content import Course, Lesson, Skill, Unit
from app.models.track import (
    CoursePrerequisite,
    Track,
    TrackCourse,
    UserCourseBackground,
    UserTrack,
)
from app.models.user import User
from app.modules.enrollment import published_course
from app.modules.track import matrix
from app.modules.track.schemas import (
    CourseRef,
    MatrixEdge,
    MatrixNode,
    MatrixSummary,
    TrackBrief,
    TrackListItem,
    TrackListOut,
    TrackMatrixOut,
)

# Thang điểm mức năng lực, dùng chung với Frontend
LEVEL_SCORE = {
    "not_started": 0.0,
    "attempted": 0.25,
    "familiar": 0.50,
    "proficient": 0.85,
    "mastered": 1.0,
}
FEW_ANSWERS = 10  # chưa đủ 10 câu thì tỉ lệ đúng chỉ được tính tối đa 70%
FEW_ANSWERS_FACTOR = 0.7
LESSONS_ONLY_FACTOR = 0.35  # chỉ đọc lý thuyết chưa đủ để coi là vững


@dataclass(frozen=True)
class CourseProgress(matrix.Progress):
    assessed_skills: int = 0
    total_skills: int = 0


def _published_tracks(db: Session) -> list[Track]:
    return list(
        db.scalars(
            select(Track).where(Track.status == "published").order_by(Track.position, Track.id)
        ).all()
    )


def get_track(db: Session, code: str) -> Track:
    track = db.scalar(select(Track).where(Track.code == code, Track.status == "published"))
    if track is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy mục tiêu định hướng")
    return track


def active_track(db: Session, user_id: int) -> Track | None:
    return db.scalar(
        select(Track)
        .join(UserTrack, UserTrack.track_id == Track.id)
        .where(UserTrack.user_id == user_id, Track.status == "published")
    )


def _track_courses(db: Session, track_id: int) -> list[tuple[TrackCourse, Course]]:
    return [
        (tc, c)
        for tc, c in db.execute(
            select(TrackCourse, Course)
            .join(Course, Course.id == TrackCourse.course_id)
            .where(TrackCourse.track_id == track_id, Course.status == "published")
            .order_by(TrackCourse.position, Course.id)
        ).all()
    ]


def list_tracks(db: Session, user: User) -> TrackListOut:
    tracks = _published_tracks(db)
    counts = {
        track_id: (total, core)
        for track_id, total, core in db.execute(
            select(
                TrackCourse.track_id,
                func.count(),
                func.count().filter(TrackCourse.importance == "core"),
            )
            .join(Course, Course.id == TrackCourse.course_id)
            .where(Course.status == "published")
            .group_by(TrackCourse.track_id)
        ).all()
    }
    active = active_track(db, user.id)
    return TrackListOut(
        active_track_code=active.code if active else None,
        tracks=[
            TrackListItem(
                **_brief(t).model_dump(),
                total_courses=counts.get(t.id, (0, 0))[0],
                core_count=counts.get(t.id, (0, 0))[1],
            )
            for t in tracks
        ],
    )


def _brief(t: Track) -> TrackBrief:
    return TrackBrief(id=t.id, code=t.code, title=t.title, kind=t.kind, description=t.description)


def course_progress(db: Session, user_id: int, course_ids: list[int]) -> dict[int, CourseProgress]:
    """Tiến độ thật mỗi khóa: bài đã xong, kỹ năng đã đánh giá, câu đã làm (docs mục 3.2)."""
    if not course_ids:
        return {}
    active_lessons = (
        select(Lesson.id.label("lesson_id"), Unit.course_id.label("course_id"))
        .join(Unit, Unit.id == Lesson.unit_id)
        .where(Unit.course_id.in_(course_ids), Lesson.status == "active")
        .subquery()
    )
    total_lessons = dict(
        db.execute(
            select(active_lessons.c.course_id, func.count()).group_by(active_lessons.c.course_id)
        ).all()
    )
    lesson_rows = db.execute(
        select(
            active_lessons.c.course_id,
            func.count(),
            func.count().filter(LessonProgress.completed_at.is_not(None)),
        )
        .join(LessonProgress, LessonProgress.lesson_id == active_lessons.c.lesson_id)
        .where(LessonProgress.user_id == user_id)
        .group_by(active_lessons.c.course_id)
    ).all()
    opened = {cid: n for cid, n, _ in lesson_rows}
    completed = {cid: done for cid, _, done in lesson_rows}

    total_skills = dict(
        db.execute(
            select(Skill.course_id, func.count())
            .where(Skill.course_id.in_(course_ids))
            .group_by(Skill.course_id)
        ).all()
    )
    # Bản đánh giá mới nhất của từng kỹ năng
    latest = db.execute(
        select(Skill.course_id, SkillAssessment.level)
        .join(Skill, Skill.id == SkillAssessment.skill_id)
        .where(SkillAssessment.user_id == user_id, Skill.course_id.in_(course_ids))
        .order_by(
            SkillAssessment.skill_id,
            SkillAssessment.created_at.desc(),
            SkillAssessment.id.desc(),
        )
        .ext(distinct_on(SkillAssessment.skill_id))
    ).all()
    assessed: dict[int, list[float]] = {}
    for cid, level in latest:
        assessed.setdefault(cid, []).append(LEVEL_SCORE.get(level, 0.0))

    valid = Attempt.is_rapid_guess.is_(False)
    attempt_rows = db.execute(
        select(
            Skill.course_id,
            func.count(),
            func.count().filter(valid),
            func.coalesce(func.sum(case((valid & Attempt.is_correct, 1), else_=0)), 0),
            func.count(func.distinct(case((valid, Attempt.skill_id)))),
        )
        .join(Skill, Skill.id == Attempt.skill_id)
        .where(Attempt.user_id == user_id, Skill.course_id.in_(course_ids))
        .group_by(Skill.course_id)
    ).all()
    attempts = {row[0]: tuple(row[1:]) for row in attempt_rows}

    background = set(
        db.scalars(
            select(UserCourseBackground.course_id).where(
                UserCourseBackground.user_id == user_id,
                UserCourseBackground.course_id.in_(course_ids),
            )
        ).all()
    )

    out: dict[int, CourseProgress] = {}
    for cid in course_ids:
        n_lessons = total_lessons.get(cid, 0)
        done = completed.get(cid, 0)
        lesson_ratio = done / n_lessons if n_lessons else 0.0
        n_skills = total_skills.get(cid, 0)
        scores = assessed.get(cid, [])
        n_all, n_valid, n_correct, n_touched = attempts.get(cid, (0, 0, 0, 0))
        known = cid in background
        if known:
            ratio = 1.0
        elif scores and n_skills:
            ratio = 0.75 * (sum(scores) / n_skills) + 0.25 * lesson_ratio
        elif n_valid and n_skills:
            # Chưa có đánh giá AI: tạm tính theo tỉ lệ đúng, chỉ trên phần kỹ năng đã chạm tới
            accuracy = n_correct / n_valid
            factor = FEW_ANSWERS_FACTOR if n_valid < FEW_ANSWERS else 1.0
            skill_score = accuracy * factor * min(1.0, n_touched / n_skills)
            ratio = 0.75 * skill_score + 0.25 * lesson_ratio
        else:
            ratio = LESSONS_ONLY_FACTOR * lesson_ratio
        out[cid] = CourseProgress(
            mastery_ratio=round(min(1.0, max(0.0, ratio)), 2),
            completed_lessons=done,
            total_lessons=n_lessons,
            is_background_known=known,
            has_activity=bool(opened.get(cid) or n_all),
            assessed_skills=len(scores),
            total_skills=n_skills,
        )
    return out


def _prerequisites(db: Session) -> list[matrix.Prereq]:
    return [
        matrix.Prereq(p.course_id, p.prerequisite_course_id, p.min_mastery_ratio)
        for p in db.scalars(select(CoursePrerequisite)).all()
    ]


@dataclass(frozen=True)
class MatrixData:
    """Ma trận kèm tiến độ đã đọc, để cố vấn dùng lại mà không phải đọc DB lần nữa."""

    out: TrackMatrixOut
    progress: dict[int, CourseProgress]


def build_matrix(db: Session, user: User, track_code: str | None = None) -> MatrixData:
    active = active_track(db, user.id)
    if track_code:
        track = get_track(db, track_code)
    elif active is not None:
        track = active
    else:
        tracks = _published_tracks(db)
        if not tracks:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Chưa có mục tiêu định hướng nào")
        track = tracks[0]

    rows = _track_courses(db, track.id)
    progress = course_progress(db, user.id, [c.id for _, c in rows])
    result = matrix.compute(
        track.skill_vector,
        [
            matrix.CourseIn(
                course_id=c.id,
                weight=tc.weight,
                vector=tc.course_vector,
                position=tc.position,
                progress=progress[c.id],
            )
            for tc, c in rows
        ],
        _prerequisites(db),
    )

    info = {c.id: (tc, c) for tc, c in rows}

    def ref(cid: int) -> CourseRef:
        tc, c = info[cid]
        return CourseRef(
            course_id=c.id, course_code=c.code, subject_code=tc.subject_code, title=c.title
        )

    nodes = []
    for n in result.nodes:
        tc, c = info[n.course_id]
        p = progress[n.course_id]
        nodes.append(
            MatrixNode(
                **ref(n.course_id).model_dump(),
                importance=tc.importance,
                weight=tc.weight,
                vector_similarity=n.vector_similarity,
                effective_importance=n.effective_importance,
                distance=n.distance,
                ring=n.ring,
                readiness=n.readiness,
                prereq_depth=n.prereq_depth,
                mastery_ratio=p.mastery_ratio,
                completed_lessons=p.completed_lessons,
                total_lessons=p.total_lessons,
                is_background_known=p.is_background_known,
                missing_prerequisites=[ref(x) for x in n.missing_prerequisites],
                unlocks=[ref(x) for x in n.unlocks],
                reason=tc.reason,
                angle_deg=n.angle_deg,
            )
        )
    edges = [
        MatrixEdge(
            from_course_id=e.from_course_id,
            from_subject_code=info[e.from_course_id][0].subject_code,
            to_course_id=e.to_course_id,
            to_subject_code=info[e.to_course_id][0].subject_code,
            satisfied=e.satisfied,
        )
        for e in result.edges
    ]

    def count(ring: str) -> int:
        return sum(1 for n in nodes if n.ring == ring)

    core = [n for n in nodes if n.importance == "core"]
    summary = MatrixSummary(
        total_courses=len(nodes),
        completed_count=count("completed"),
        near_count=count("near"),
        mid_count=count("mid"),
        far_count=count("far"),
        core_completed=sum(1 for n in core if n.ring == "completed"),
        core_total=len(core),
    )
    out = TrackMatrixOut(
        has_selected_track=active is not None,
        # Xem thử: đang xem một mục tiêu khác mục tiêu đã lưu (chưa lưu gì cũng tính là xem thử)
        is_preview=bool(track_code) and (active is None or track.id != active.id),
        active_track_code=active.code if active else None,
        track=_brief(track),
        summary=summary,
        nodes=nodes,
        edges=edges,
    )
    return MatrixData(out=out, progress=progress)


def set_active_track(db: Session, user: User, track_code: str) -> None:
    track = get_track(db, track_code)
    row = db.scalar(select(UserTrack).where(UserTrack.user_id == user.id))
    if row is None:
        db.add(UserTrack(user_id=user.id, track_id=track.id))
    else:
        row.track_id = track.id
    db.commit()


def set_background(db: Session, user: User, course_id: int, known: bool) -> None:
    published_course(db, course_id)
    exists = db.get(UserCourseBackground, (user.id, course_id))
    if known and exists is None:
        db.add(UserCourseBackground(user_id=user.id, course_id=course_id))
    elif not known and exists is not None:
        db.execute(
            delete(UserCourseBackground).where(
                UserCourseBackground.user_id == user.id,
                UserCourseBackground.course_id == course_id,
            )
        )
    db.commit()
