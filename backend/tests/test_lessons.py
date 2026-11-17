import json
import threading
import time

import pytest
from sqlalchemy import event, func, select
from sqlalchemy.engine import Engine

from app.models.content import Skill, Subject
from app.models.learning import (
    LearningEvent,
    LearningEventType,
    Lesson,
    LessonProgress,
    SkillPrerequisite,
    VideoProvider,
)
from app.models.mastery import SkillMastery
from app.models.user import User
from app.modules.lessons import service as lessons_service
from app.modules.lessons.schemas import LessonProgressIn
from scripts.seed_toeic import seed
from tests.conftest import TestSession

VIDEO = {
    "provider": "youtube",
    "id": "abcDEF123_-",
    "source": "Test Channel",
    "duration_sec": 100,
}


def _register_and_login(
    client,
    email="learner@test.com",
    password="matkhau123",
    full_name="Hoc Vien",
):
    r = client.post(
        "/auth/register",
        json={"email": email, "password": password, "full_name": full_name},
    )
    assert r.status_code == 201
    tok = client.post("/auth/login", data={"username": email, "password": password})
    assert tok.status_code == 200
    return {"Authorization": f"Bearer {tok.json()['access_token']}"}


def _seed_toeic():
    with TestSession() as db:
        seed(db)
        # Dữ liệu thật đã gắn video cho mọi bài; test tự gắn video bằng _attach_video
        for lesson in db.scalars(select(Lesson)):
            lesson.video_provider = None
            lesson.video_id = None
            lesson.video_source = None
            lesson.duration_sec = None
        db.commit()
        toeic = db.scalar(select(Subject).where(Subject.code == "toeic"))
        skills = list(
            db.scalars(select(Skill).where(Skill.subject_id == toeic.id).order_by(Skill.id))
        )
        lessons = list(db.scalars(select(Lesson).order_by(Lesson.id)))
        return (
            toeic.id,
            {s.code: s.id for s in skills},
            {lesson.code: lesson.id for lesson in lessons},
        )


def _attach_video(
    lesson_id: int,
    duration_sec: int = 100,
    video_id: str = VIDEO["id"],
    source: str = VIDEO["source"],
    is_active: bool = True,
) -> None:
    with TestSession() as db:
        lesson = db.get(Lesson, lesson_id)
        lesson.video_provider = VideoProvider.YOUTUBE
        lesson.video_id = video_id
        lesson.video_source = source
        lesson.duration_sec = duration_sec
        lesson.is_active = is_active
        db.commit()


def _user_id_by_email(email: str) -> int:
    with TestSession() as db:
        return db.scalar(select(User.id).where(User.email == email))


def test_lesson_endpoints_require_auth(client):
    """Missing or invalid bearer token returns 401 on all 5 lesson endpoints."""
    progress_body = {"position_sec": 10, "event": "heartbeat"}
    invalid_headers = {"Authorization": "Bearer invalid-token"}

    requests = [
        ("get", "/subjects/1/lessons", {}),
        ("get", "/lessons/1", {}),
        ("post", "/lessons/1/open", {}),
        ("post", "/lessons/1/progress", {"json": progress_body}),
        ("post", "/lessons/1/complete", {}),
    ]

    for method, url, kwargs in requests:
        assert getattr(client, method)(url, **kwargs).status_code == 401
        assert getattr(client, method)(url, headers=invalid_headers, **kwargs).status_code == 401


def test_missing_subject_and_missing_lesson_return_404(client):
    """Non-existent subject or lesson ID returns 404 across all lesson endpoints."""
    headers = _register_and_login(client)

    assert client.get("/subjects/999999/lessons", headers=headers).status_code == 404
    assert client.get("/lessons/999999", headers=headers).status_code == 404
    assert client.post("/lessons/999999/open", headers=headers).status_code == 404
    assert (
        client.post(
            "/lessons/999999/progress",
            json={"position_sec": 10, "event": "heartbeat"},
            headers=headers,
        ).status_code
        == 404
    )
    assert client.post("/lessons/999999/complete", headers=headers).status_code == 404


def test_inactive_lessons_return_404_and_are_excluded_from_listing(client):
    """Inactive lessons return 404 on all 4 endpoints even with video, and empty skills vanish."""
    subject_id, skill_map, lesson_map = _seed_toeic()
    headers = _register_and_login(client)

    noun_lesson_1_id = lesson_map["pos_noun_01"]
    adv_lesson_1_id = lesson_map["pos_adverb_01"]

    # Attach video to both lessons before deactivating them.
    _attach_video(noun_lesson_1_id, duration_sec=100, is_active=False)
    _attach_video(adv_lesson_1_id, duration_sec=100, is_active=False)

    with TestSession() as db:
        # pos_noun keeps 1 active lesson at position=2; pos_adverb has 0 active lessons.
        db.add(
            Lesson(
                code="pos_noun_02",
                skill_id=skill_map["pos_noun"],
                title="Danh từ nâng cao",
                position=2,
                body="# Danh từ nâng cao",
                is_active=True,
            )
        )
        # Skill with no lessons at all on the same subject.
        db.add(Skill(subject_id=subject_id, code="empty_skill", name="Kỹ năng trống"))

        # Subject whose only skill has only an inactive lesson.
        subj_inactive = Subject(code="only_inactive", name="Only Inactive")
        db.add(subj_inactive)
        db.flush()
        sk_inactive = Skill(subject_id=subj_inactive.id, code="sk_inact", name="Inactive Skill")
        db.add(sk_inactive)
        db.flush()
        db.add(
            Lesson(
                code="inact_01",
                skill_id=sk_inactive.id,
                title="Bài tắt",
                position=1,
                body="Ẩn",
                is_active=False,
            )
        )

        # Subject with zero skills.
        subj_empty = Subject(code="zero_skills", name="Zero Skills")
        db.add(subj_empty)
        db.commit()
        subj_inactive_id = subj_inactive.id
        subj_empty_id = subj_empty.id

    # Inactive lessons (both video and text-only) must 404 on all 4 lesson endpoints.
    text_inactive_id = lesson_map["pronoun_01"]
    with TestSession() as db:
        db.get(Lesson, text_inactive_id).is_active = False
        db.commit()

    for inactive_id in (noun_lesson_1_id, adv_lesson_1_id, text_inactive_id):
        assert client.get(f"/lessons/{inactive_id}", headers=headers).status_code == 404
        assert client.post(f"/lessons/{inactive_id}/open", headers=headers).status_code == 404
        assert (
            client.post(
                f"/lessons/{inactive_id}/progress",
                json={"position_sec": 10, "event": "heartbeat"},
                headers=headers,
            ).status_code
            == 404
        )
        assert client.post(f"/lessons/{inactive_id}/complete", headers=headers).status_code == 404

    with TestSession() as db:
        assert db.scalar(select(func.count()).select_from(LessonProgress)) == 0
        assert db.scalar(select(func.count()).select_from(LearningEvent)) == 0

    # Subject listing excludes inactive lessons and omits skills with 0 active lessons.
    r_list = client.get(f"/subjects/{subject_id}/lessons", headers=headers)
    assert r_list.status_code == 200
    groups = r_list.json()
    returned_codes = {g["skill"]["code"] for g in groups}
    assert "pos_adverb" not in returned_codes
    assert "pronoun" not in returned_codes
    assert "empty_skill" not in returned_codes
    assert "pos_noun" in returned_codes

    noun_group = next(g for g in groups if g["skill"]["code"] == "pos_noun")
    assert [lesson["code"] for lesson in noun_group["lessons"]] == ["pos_noun_02"]

    # Subjects with zero active lessons return 200 [].
    r_only_inact = client.get(f"/subjects/{subj_inactive_id}/lessons", headers=headers)
    assert r_only_inact.status_code == 200
    assert r_only_inact.json() == []

    r_zero_sk = client.get(f"/subjects/{subj_empty_id}/lessons", headers=headers)
    assert r_zero_sk.status_code == 200
    assert r_zero_sk.json() == []


def test_list_and_detail_ordering_prerequisites_video_and_readonly_defaults(client):
    """Verify skill/lesson ordering, prerequisites, video metadata, and read-only GETs."""
    subject_id, skill_map, lesson_map = _seed_toeic()
    _attach_video(lesson_map["p6_text_completion_01"], duration_sec=100)

    # Deactivate pos_noun_01 and insert positions 3, 1, 2 out of id order.
    with TestSession() as db:
        noun_old = db.get(Lesson, lesson_map["pos_noun_01"])
        noun_old.is_active = False
        db.flush()

        l_pos3 = Lesson(
            code="pos_noun_p3",
            skill_id=skill_map["pos_noun"],
            title="Danh từ 3",
            position=3,
            body="Bài 3",
        )
        db.add(l_pos3)
        db.flush()
        l_pos1 = Lesson(
            code="pos_noun_p1",
            skill_id=skill_map["pos_noun"],
            title="Danh từ 1",
            position=1,
            body="Bài 1",
        )
        db.add(l_pos1)
        db.flush()
        l_pos2 = Lesson(
            code="pos_noun_p2",
            skill_id=skill_map["pos_noun"],
            title="Danh từ 2",
            position=2,
            body="Bài 2",
        )
        db.add(l_pos2)
        db.commit()
        out_of_order_ids = (l_pos1.id, l_pos2.id, l_pos3.id)
        assert l_pos3.id < l_pos1.id < l_pos2.id

    headers = _register_and_login(client)

    r_list = client.get(f"/subjects/{subject_id}/lessons", headers=headers)
    assert r_list.status_code == 200
    raw_list = json.dumps(r_list.json())
    for hidden in ("p_init", "p_learn", "p_guess", "p_slip"):
        assert hidden not in raw_list

    groups = r_list.json()
    assert len(groups) == 10
    skill_ids = [g["skill"]["id"] for g in groups]
    assert skill_ids == sorted(skill_ids)

    by_code = {g["skill"]["code"]: g for g in groups}
    for g in groups:
        assert set(g["skill"].keys()) == {"id", "code", "name"}

    # Lessons in pos_noun are sorted by position (1, 2, 3), not id.
    noun_lessons = by_code["pos_noun"]["lessons"]
    assert [item["position"] for item in noun_lessons] == [1, 2, 3]
    assert tuple(item["id"] for item in noun_lessons) == out_of_order_ids

    # Prerequisite skill ids are deterministic and sorted ascending.
    expected_p6_prereqs = sorted(
        [
            skill_map["verb_tense_basic"],
            skill_map["conj_vs_prep"],
            skill_map["pronoun"],
        ]
    )
    assert by_code["p6_text_completion"]["prerequisite_skill_ids"] == expected_p6_prereqs
    assert by_code["pos_noun"]["prerequisite_skill_ids"] == []

    # Check summary video fields & default progress across all returned lessons.
    expected_default_progress = {
        "status": "not_started",
        "watched_sec": 0,
        "last_position_sec": 0,
        "completed_at": None,
        "completed_via": None,
    }
    for g in groups:
        for item in g["lessons"]:
            assert item["progress"] == expected_default_progress
            if item["id"] == lesson_map["p6_text_completion_01"]:
                assert item["has_video"] is True
                assert item["duration_sec"] == 100
            else:
                assert item["has_video"] is False
                assert item["duration_sec"] is None

    # Detail endpoint: text-only lesson (with 1 prerequisite).
    comp_id = lesson_map["comparative_01"]
    r_text = client.get(f"/lessons/{comp_id}", headers=headers)
    assert r_text.status_code == 200
    text_detail = r_text.json()
    assert set(text_detail.keys()) == {
        "id",
        "code",
        "title",
        "position",
        "body",
        "skill",
        "prerequisites",
        "video",
        "progress",
    }
    assert text_detail["id"] == comp_id
    assert text_detail["code"] == "comparative_01"
    assert text_detail["position"] == 1
    assert len(text_detail["body"]) > 50
    assert set(text_detail["skill"].keys()) == {"id", "code", "name"}
    assert text_detail["skill"]["code"] == "comparative"
    assert [p["id"] for p in text_detail["prerequisites"]] == [skill_map["pos_adverb"]]
    assert set(text_detail["prerequisites"][0].keys()) == {"id", "code", "name"}
    assert text_detail["video"] is None
    assert text_detail["progress"] == expected_default_progress

    # Detail endpoint: video lesson (with 3 prerequisites).
    p6_id = lesson_map["p6_text_completion_01"]
    r_video = client.get(f"/lessons/{p6_id}", headers=headers)
    assert r_video.status_code == 200
    raw_video = json.dumps(r_video.json())
    for hidden in ("p_init", "p_learn", "p_guess", "p_slip"):
        assert hidden not in raw_video

    video_detail = r_video.json()
    assert [p["id"] for p in video_detail["prerequisites"]] == expected_p6_prereqs
    assert all(set(p.keys()) == {"id", "code", "name"} for p in video_detail["prerequisites"])
    assert video_detail["video"] == VIDEO
    assert video_detail["progress"] == expected_default_progress

    # Read-only GET endpoints must not insert any LessonProgress or LearningEvent rows.
    with TestSession() as db:
        assert db.scalar(select(func.count()).select_from(LessonProgress)) == 0
        assert db.scalar(select(func.count()).select_from(LearningEvent)) == 0


def test_lesson_progress_isolated_per_user_and_ignores_spoofed_user_id(client):
    """User B never sees User A's progress and spoofed user_id parameters are ignored."""
    subject_id, _, lesson_map = _seed_toeic()
    video_id = lesson_map["pos_noun_01"]
    manual_id = lesson_map["pos_adverb_01"]
    open_id = lesson_map["relative_clause_01"]
    complete_id = lesson_map["pronoun_01"]
    _attach_video(video_id, duration_sec=100)

    headers_a = _register_and_login(client, email="alice@test.com")
    headers_b = _register_and_login(client, email="bob@test.com")
    user_a_id = _user_id_by_email("alice@test.com")
    user_b_id = _user_id_by_email("bob@test.com")

    # User A opens, completes video via 30->60->80, and manually completes another lesson.
    assert client.post(f"/lessons/{video_id}/open", headers=headers_a).status_code == 200
    for pos in (30, 60, 80):
        assert (
            client.post(
                f"/lessons/{video_id}/progress",
                json={"position_sec": pos, "event": "heartbeat"},
                headers=headers_a,
            ).status_code
            == 200
        )
    assert client.post(f"/lessons/{manual_id}/complete", headers=headers_a).status_code == 200

    # User B passes spoofed user_id query params to GET endpoints -> still sees not_started.
    r_b_list = client.get(
        f"/subjects/{subject_id}/lessons",
        params={"user_id": user_a_id},
        headers=headers_b,
    )
    assert r_b_list.status_code == 200
    for g in r_b_list.json():
        for item in g["lessons"]:
            assert item["progress"] == {
                "status": "not_started",
                "watched_sec": 0,
                "last_position_sec": 0,
                "completed_at": None,
                "completed_via": None,
            }

    for lid in (video_id, manual_id):
        r_b_detail = client.get(
            f"/lessons/{lid}",
            params={"user_id": user_a_id},
            headers=headers_b,
        )
        assert r_b_detail.status_code == 200
        assert r_b_detail.json()["progress"]["status"] == "not_started"
        assert r_b_detail.json()["progress"]["watched_sec"] == 0
        assert r_b_detail.json()["progress"]["completed_at"] is None

    # User B sends spoofed user_id in mutations -> only User B is mutated, User A untouched.
    assert (
        client.post(
            f"/lessons/{open_id}/open",
            params={"user_id": user_a_id},
            headers=headers_b,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/lessons/{video_id}/progress",
            params={"user_id": user_a_id},
            json={"position_sec": 15, "event": "play", "user_id": user_a_id},
            headers=headers_b,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/lessons/{complete_id}/complete",
            params={"user_id": user_a_id},
            headers=headers_b,
        ).status_code
        == 200
    )

    # Verify User A's state is completely unaffected.
    assert client.get(f"/lessons/{open_id}", headers=headers_a).json()["progress"] == {
        "status": "not_started",
        "watched_sec": 0,
        "last_position_sec": 0,
        "completed_at": None,
        "completed_via": None,
    }
    assert (
        client.get(f"/lessons/{complete_id}", headers=headers_a).json()["progress"]["status"]
        == "not_started"
    )
    a_video_prog = client.get(f"/lessons/{video_id}", headers=headers_a).json()["progress"]
    assert a_video_prog["watched_sec"] == 80
    assert a_video_prog["last_position_sec"] == 80
    assert a_video_prog["status"] == "completed"

    r_a_list = client.get(f"/subjects/{subject_id}/lessons", headers=headers_a)
    assert r_a_list.status_code == 200
    a_by_id = {lesson["id"]: lesson["progress"] for g in r_a_list.json() for lesson in g["lessons"]}
    assert a_by_id[video_id]["status"] == "completed"
    assert a_by_id[manual_id]["completed_via"] == "manual"
    assert a_by_id[open_id]["status"] == "not_started"
    assert a_by_id[complete_id]["status"] == "not_started"

    # Verify User B's own progress was recorded under user_b_id.
    with TestSession() as db:
        b_video_row = db.scalar(
            select(LessonProgress).where(
                LessonProgress.user_id == user_b_id,
                LessonProgress.lesson_id == video_id,
            )
        )
        assert b_video_row is not None
        assert (b_video_row.watched_sec, b_video_row.last_position_sec) == (15, 15)


def test_list_lessons_uses_fixed_query_count_no_n_plus_1(client):
    """GET /subjects/{id}/lessons executes <= 5 service queries regardless of lesson count."""
    subject_id, skill_map, lesson_map = _seed_toeic()
    headers = _register_and_login(client)

    # Seed some progress rows so the IN query on lesson_progress actually fetches data.
    assert (
        client.post(f"/lessons/{lesson_map['pos_noun_01']}/open", headers=headers).status_code
        == 200
    )
    assert (
        client.post(f"/lessons/{lesson_map['pos_adverb_01']}/complete", headers=headers).status_code
        == 200
    )

    def _measure_queries():
        executed_sql: list[str] = []

        def on_before_cursor(conn, cursor, statement, parameters, context, executemany):
            executed_sql.append(statement)

        event.listen(Engine, "before_cursor_execute", on_before_cursor)
        try:
            resp = client.get(f"/subjects/{subject_id}/lessons", headers=headers)
        finally:
            event.remove(Engine, "before_cursor_execute", on_before_cursor)

        assert resp.status_code == 200
        # Exclude the auth dependency lookup on `users`.
        service_queries = [sql for sql in executed_sql if "FROM users" not in sql]
        return resp.json(), service_queries

    groups_before, queries_before = _measure_queries()
    assert len(groups_before) == 10
    assert len(queries_before) <= 5
    joined_before = "\n".join(queries_before).upper()
    assert " IN (" in joined_before

    # Add 5 extra skills, 15 extra lessons, prerequisites, and progress rows.
    user_id = _user_id_by_email("learner@test.com")
    with TestSession() as db:
        extra_skills = []
        for idx in range(5):
            sk = Skill(subject_id=subject_id, code=f"extra_sk_{idx}", name=f"Extra {idx}")
            db.add(sk)
            extra_skills.append(sk)
        db.flush()

        for idx, sk in enumerate(extra_skills):
            db.add(
                SkillPrerequisite(
                    skill_id=sk.id,
                    prerequisite_id=skill_map["pos_noun"] if idx == 0 else extra_skills[idx - 1].id,
                )
            )
            for pos in range(1, 4):
                lesson = Lesson(
                    code=f"extra_l_{idx}_{pos}",
                    skill_id=sk.id,
                    title=f"Extra Lesson {idx}-{pos}",
                    position=pos,
                    body="Nội dung mở rộng",
                )
                db.add(lesson)
                db.flush()
                if pos <= 2:
                    db.add(
                        LessonProgress(
                            user_id=user_id,
                            lesson_id=lesson.id,
                            watched_sec=pos * 10,
                            last_position_sec=pos * 10,
                        )
                    )
        db.commit()

    groups_after, queries_after = _measure_queries()
    assert len(groups_after) == 15
    assert sum(len(g["lessons"]) for g in groups_after) == 25
    assert len(queries_after) == len(queries_before) <= 5


def test_video_progress_heartbeat_progression_to_80_percent_and_beyond(client):
    """Heartbeats 10..70 stay in_progress; 80 completes once; 90/100/80 stay idempotent."""
    _, _, lesson_map = _seed_toeic()
    lesson_id = lesson_map["pos_noun_01"]
    _attach_video(lesson_id, duration_sec=100)
    headers = _register_and_login(client)

    for pos in range(10, 80, 10):
        r = client.post(
            f"/lessons/{lesson_id}/progress",
            json={"position_sec": pos, "event": "heartbeat"},
            headers=headers,
        )
        assert r.status_code == 200
        body = r.json()
        assert body["status"] == "in_progress"
        assert body["watched_sec"] == pos
        assert body["last_position_sec"] == pos
        assert body["just_completed"] is False
        assert body["completed_at"] is None
        assert body["completed_via"] is None

    # Heartbeats never create LearningEvent rows before completion.
    with TestSession() as db:
        assert db.scalar(select(func.count()).select_from(LearningEvent)) == 0

    # Reaching 80 (80% of 100) completes the lesson via "video" and logs 1 COMPLETE event.
    r_80 = client.post(
        f"/lessons/{lesson_id}/progress",
        json={"position_sec": 80, "event": "heartbeat"},
        headers=headers,
    )
    assert r_80.status_code == 200
    body_80 = r_80.json()
    assert body_80["status"] == "completed"
    assert body_80["watched_sec"] == 80
    assert body_80["last_position_sec"] == 80
    assert body_80["completed_via"] == "video"
    assert body_80["completed_at"] is not None
    assert body_80["just_completed"] is True
    first_completed_at = body_80["completed_at"]

    # Continuing to 90, 100, and re-sending 80 keeps just_completed=False and completed_at intact.
    for pos, expected_watched in [(90, 90), (100, 100), (80, 100)]:
        r_next = client.post(
            f"/lessons/{lesson_id}/progress",
            json={"position_sec": pos, "event": "heartbeat"},
            headers=headers,
        )
        assert r_next.status_code == 200
        body_next = r_next.json()
        assert body_next["status"] == "completed"
        assert body_next["watched_sec"] == expected_watched
        assert body_next["last_position_sec"] == pos
        assert body_next["just_completed"] is False
        assert body_next["completed_via"] == "video"
        assert body_next["completed_at"] == first_completed_at

    with TestSession() as db:
        events = list(db.scalars(select(LearningEvent).order_by(LearningEvent.id)))
        assert len(events) == 1
        assert events[0].type == LearningEventType.COMPLETE
        assert events[0].position_sec == 80


def test_video_progress_rewind_jump_clamp_and_ended_rules(client):
    """Verify monotonic watched_sec, +30s jump guard, duration clamping, and ended behavior."""
    _, _, lesson_map = _seed_toeic()
    headers = _register_and_login(client)

    rewind_id = lesson_map["pos_noun_01"]
    jump_id = lesson_map["pos_adverb_01"]
    boundary_id = lesson_map["verb_tense_basic_01"]
    clamp_zero_id = lesson_map["verb_passive_01"]
    clamp_complete_id = lesson_map["conj_vs_prep_01"]
    ended_id = lesson_map["pronoun_01"]

    for lid in (rewind_id, jump_id, boundary_id, clamp_zero_id, clamp_complete_id, ended_id):
        _attach_video(lid, duration_sec=100)

    # 1. Send 100 (via 30, 60, 90, 100) then 50 -> watched_sec stays 100, last_position_sec=50.
    for pos in (30, 60, 90, 100):
        assert (
            client.post(
                f"/lessons/{rewind_id}/progress",
                json={"position_sec": pos, "event": "heartbeat"},
                headers=headers,
            ).status_code
            == 200
        )
    r_rewind = client.post(
        f"/lessons/{rewind_id}/progress",
        json={"position_sec": 50, "event": "heartbeat"},
        headers=headers,
    ).json()
    assert r_rewind["watched_sec"] == 100
    assert r_rewind["last_position_sec"] == 50

    # 2. Jump from 0 to 90 -> watched_sec stays 0, last_position_sec=90, not completed.
    r_jump = client.post(
        f"/lessons/{jump_id}/progress",
        json={"position_sec": 90, "event": "heartbeat"},
        headers=headers,
    ).json()
    assert r_jump["watched_sec"] == 0
    assert r_jump["last_position_sec"] == 90
    assert r_jump["status"] == "in_progress"
    assert r_jump["just_completed"] is False

    # 2b. Exact +30s step boundary: 0 -> 31 rejected for watched_sec, 0 -> 30 accepted.
    r_31 = client.post(
        f"/lessons/{boundary_id}/progress",
        json={"position_sec": 31, "event": "heartbeat"},
        headers=headers,
    ).json()
    assert r_31["watched_sec"] == 0
    r_30 = client.post(
        f"/lessons/{boundary_id}/progress",
        json={"position_sec": 30, "event": "heartbeat"},
        headers=headers,
    ).json()
    assert r_30["watched_sec"] == 30

    # 3. Clamp 500 to 100 (from 0 with seek) -> last_position_sec=100, seek event logged at 100.
    r_clamp0 = client.post(
        f"/lessons/{clamp_zero_id}/progress",
        json={"position_sec": 500, "event": "seek"},
        headers=headers,
    ).json()
    assert r_clamp0["last_position_sec"] == 100
    assert r_clamp0["watched_sec"] == 0
    assert r_clamp0["just_completed"] is False

    # 3b. Clamp 500 to 100 when watched_sec=75 -> advances watched_sec to 100 & completes.
    for pos in (30, 60, 75):
        client.post(
            f"/lessons/{clamp_complete_id}/progress",
            json={"position_sec": pos, "event": "heartbeat"},
            headers=headers,
        )
    r_clamp_done = client.post(
        f"/lessons/{clamp_complete_id}/progress",
        json={"position_sec": 500, "event": "seek"},
        headers=headers,
    ).json()
    assert r_clamp_done["watched_sec"] == 100
    assert r_clamp_done["last_position_sec"] == 100
    assert r_clamp_done["status"] == "completed"
    assert r_clamp_done["just_completed"] is True
    assert r_clamp_done["completed_via"] == "video"

    # 4. Event "ended" at 100 from watched_sec=0 does NOT complete the lesson.
    r_ended = client.post(
        f"/lessons/{ended_id}/progress",
        json={"position_sec": 100, "event": "ended"},
        headers=headers,
    ).json()
    assert r_ended["status"] == "in_progress"
    assert r_ended["watched_sec"] == 0
    assert r_ended["last_position_sec"] == 100
    assert r_ended["just_completed"] is False
    assert r_ended["completed_at"] is None
    assert r_ended["completed_via"] is None

    with TestSession() as db:
        clamp0_events = list(
            db.scalars(
                select(LearningEvent)
                .where(LearningEvent.lesson_id == clamp_zero_id)
                .order_by(LearningEvent.id)
            )
        )
        assert [(e.type, e.position_sec) for e in clamp0_events] == [(LearningEventType.SEEK, 100)]

        clamp_done_events = list(
            db.scalars(
                select(LearningEvent)
                .where(LearningEvent.lesson_id == clamp_complete_id)
                .order_by(LearningEvent.id)
            )
        )
        assert [(e.type, e.position_sec) for e in clamp_done_events] == [
            (LearningEventType.SEEK, 100),
            (LearningEventType.COMPLETE, 100),
        ]

        ended_events = list(
            db.scalars(
                select(LearningEvent)
                .where(LearningEvent.lesson_id == ended_id)
                .order_by(LearningEvent.id)
            )
        )
        assert [(e.type, e.position_sec) for e in ended_events] == [(LearningEventType.ENDED, 100)]


def test_player_events_logged_with_expected_types_and_positions(client):
    """open (twice), play, pause, seek (clamped), and ended all append LearningEvent rows."""
    _, _, lesson_map = _seed_toeic()
    lesson_id = lesson_map["pos_noun_01"]
    _attach_video(lesson_id, duration_sec=100)
    headers = _register_and_login(client)

    r_open_1 = client.post(f"/lessons/{lesson_id}/open", headers=headers)
    assert r_open_1.status_code == 200
    assert r_open_1.json() == {
        "status": "in_progress",
        "watched_sec": 0,
        "last_position_sec": 0,
        "completed_at": None,
        "completed_via": None,
    }

    r_open_2 = client.post(f"/lessons/{lesson_id}/open", headers=headers)
    assert r_open_2.status_code == 200
    assert r_open_2.json()["status"] == "in_progress"

    for pos, ev in [(10, "play"), (25, "pause"), (500, "seek"), (100, "ended")]:
        r = client.post(
            f"/lessons/{lesson_id}/progress",
            json={"position_sec": pos, "event": ev},
            headers=headers,
        )
        assert r.status_code == 200

    # Calling /open on an already-completed lesson preserves "completed" status and logs open.
    manual_id = lesson_map["pos_adverb_01"]
    assert client.post(f"/lessons/{manual_id}/complete", headers=headers).status_code == 200
    r_open_after = client.post(f"/lessons/{manual_id}/open", headers=headers)
    assert r_open_after.status_code == 200
    assert r_open_after.json()["status"] == "completed"

    with TestSession() as db:
        video_events = list(
            db.scalars(
                select(LearningEvent)
                .where(LearningEvent.lesson_id == lesson_id)
                .order_by(LearningEvent.id)
            )
        )
        assert [(e.type, e.position_sec) for e in video_events] == [
            (LearningEventType.OPEN, None),
            (LearningEventType.OPEN, None),
            (LearningEventType.PLAY, 10),
            (LearningEventType.PAUSE, 25),
            (LearningEventType.SEEK, 100),
            (LearningEventType.ENDED, 100),
        ]

        manual_events = list(
            db.scalars(
                select(LearningEvent)
                .where(LearningEvent.lesson_id == manual_id)
                .order_by(LearningEvent.id)
            )
        )
        assert [(e.type, e.position_sec) for e in manual_events] == [
            (LearningEventType.COMPLETE, None),
            (LearningEventType.OPEN, None),
        ]


@pytest.mark.parametrize(
    ("lesson_code", "duration_sec", "below_pos", "exact_pos"),
    [
        ("pos_noun_01", 15, 11, 12),  # 11*10=110 < 15*8=120; 12*10=120 >= 120
        ("pos_adverb_01", 13, 10, 11),  # 10*10=100 < 13*8=104; 11*10=110 >= 104
    ],
)
def test_video_80_percent_integer_threshold_precision(
    client,
    lesson_code,
    duration_sec,
    below_pos,
    exact_pos,
):
    """Integer cross-multiplication (watched_sec * 10 >= duration_sec * 8) avoids float drift."""
    _, _, lesson_map = _seed_toeic()
    lesson_id = lesson_map[lesson_code]
    _attach_video(lesson_id, duration_sec=duration_sec)
    headers = _register_and_login(client)

    r_below = client.post(
        f"/lessons/{lesson_id}/progress",
        json={"position_sec": below_pos, "event": "heartbeat"},
        headers=headers,
    )
    assert r_below.status_code == 200
    assert r_below.json()["status"] == "in_progress"
    assert r_below.json()["just_completed"] is False

    r_exact = client.post(
        f"/lessons/{lesson_id}/progress",
        json={"position_sec": exact_pos, "event": "heartbeat"},
        headers=headers,
    )
    assert r_exact.status_code == 200
    assert r_exact.json()["status"] == "completed"
    assert r_exact.json()["just_completed"] is True
    assert r_exact.json()["completed_via"] == "video"


def test_progress_validation_errors_400_and_422(client):
    """Text-only lesson rejects /progress with 400; invalid/boundary payloads checked."""
    _, _, lesson_map = _seed_toeic()
    text_lesson_id = lesson_map["pos_noun_01"]
    video_lesson_id = lesson_map["pos_adverb_01"]
    _attach_video(video_lesson_id, duration_sec=100)
    headers = _register_and_login(client)

    # Text-only lesson -> 400 and zero DB mutations.
    r_text = client.post(
        f"/lessons/{text_lesson_id}/progress",
        json={"position_sec": 10, "event": "heartbeat"},
        headers=headers,
    )
    assert r_text.status_code == 400
    with TestSession() as db:
        assert db.scalar(select(func.count()).select_from(LessonProgress)) == 0
        assert db.scalar(select(func.count()).select_from(LearningEvent)) == 0

    # Invalid payloads -> 422.
    invalid_payloads = [
        {"position_sec": -1, "event": "heartbeat"},
        {"position_sec": 86401, "event": "heartbeat"},
        {"position_sec": 10, "event": "open"},
        {"position_sec": 10, "event": "complete"},
        {"position_sec": 10, "event": "stop"},
        {},
    ]
    for payload in invalid_payloads:
        assert (
            client.post(
                f"/lessons/{video_lesson_id}/progress",
                json=payload,
                headers=headers,
            ).status_code
            == 422
        )

    # Boundary values 0 and 86400 are valid according to schema (86400 clamped to 100).
    r_zero = client.post(
        f"/lessons/{video_lesson_id}/progress",
        json={"position_sec": 0, "event": "play"},
        headers=headers,
    )
    assert r_zero.status_code == 200
    assert r_zero.json()["last_position_sec"] == 0

    r_max = client.post(
        f"/lessons/{video_lesson_id}/progress",
        json={"position_sec": 86400, "event": "seek"},
        headers=headers,
    )
    assert r_max.status_code == 200
    assert r_max.json()["last_position_sec"] == 100

    with TestSession() as db:
        evs = list(db.scalars(select(LearningEvent).order_by(LearningEvent.id)))
        assert [(e.type, e.position_sec) for e in evs] == [
            (LearningEventType.PLAY, 0),
            (LearningEventType.SEEK, 100),
        ]


def test_manual_complete_idempotency_and_video_80_interaction(client):
    """/complete is idempotent and preserves completed_via='manual' even after 80% watch."""
    _, _, lesson_map = _seed_toeic()
    text_lesson_id = lesson_map["pos_noun_01"]
    video_lesson_id = lesson_map["pos_adverb_01"]
    _attach_video(video_lesson_id, duration_sec=100)
    headers = _register_and_login(client)

    # 1. Text-only manual completion & second idempotent call.
    r_c1 = client.post(f"/lessons/{text_lesson_id}/complete", headers=headers)
    assert r_c1.status_code == 200
    c1 = r_c1.json()
    assert c1["status"] == "completed"
    assert c1["completed_via"] == "manual"
    assert c1["completed_at"] is not None

    with TestSession() as db:
        row1 = db.scalar(select(LessonProgress).where(LessonProgress.lesson_id == text_lesson_id))
        updated_at_1 = row1.updated_at

    time.sleep(0.02)
    r_c2 = client.post(f"/lessons/{text_lesson_id}/complete", headers=headers)
    assert r_c2.status_code == 200
    c2 = r_c2.json()
    assert c2["completed_at"] == c1["completed_at"]
    assert c2["completed_via"] == "manual"

    with TestSession() as db:
        row2 = db.scalar(select(LessonProgress).where(LessonProgress.lesson_id == text_lesson_id))
        assert row2.updated_at == updated_at_1
        text_events = list(
            db.scalars(select(LearningEvent).where(LearningEvent.lesson_id == text_lesson_id))
        )
        assert [(e.type, e.position_sec) for e in text_events] == [
            (LearningEventType.COMPLETE, None)
        ]

    # 2. Manual completion FIRST on a video lesson, then watching 10..80 via /progress.
    r_vc = client.post(f"/lessons/{video_lesson_id}/complete", headers=headers)
    assert r_vc.status_code == 200
    vc = r_vc.json()
    assert vc["completed_via"] == "manual"
    manual_completed_at = vc["completed_at"]

    for pos in range(10, 90, 10):
        r_prog = client.post(
            f"/lessons/{video_lesson_id}/progress",
            json={"position_sec": pos, "event": "heartbeat"},
            headers=headers,
        )
        assert r_prog.status_code == 200
        prog = r_prog.json()
        assert prog["status"] == "completed"
        assert prog["watched_sec"] == pos
        assert prog["last_position_sec"] == pos
        assert prog["just_completed"] is False
        assert prog["completed_via"] == "manual"
        assert prog["completed_at"] == manual_completed_at

    with TestSession() as db:
        video_events = list(
            db.scalars(select(LearningEvent).where(LearningEvent.lesson_id == video_lesson_id))
        )
        assert [(e.type, e.position_sec) for e in video_events] == [
            (LearningEventType.COMPLETE, None)
        ]

    # 3. Video 80% completion FIRST, then calling /complete preserves completed_via='video'.
    reverse_id = lesson_map["verb_tense_basic_01"]
    _attach_video(reverse_id, duration_sec=100)
    for pos in (30, 60, 80):
        r_rev = client.post(
            f"/lessons/{reverse_id}/progress",
            json={"position_sec": pos, "event": "heartbeat"},
            headers=headers,
        )
        assert r_rev.status_code == 200
    video_completed_at = r_rev.json()["completed_at"]
    assert r_rev.json()["completed_via"] == "video"

    r_rev_complete = client.post(f"/lessons/{reverse_id}/complete", headers=headers)
    assert r_rev_complete.status_code == 200
    assert r_rev_complete.json()["completed_via"] == "video"
    assert r_rev_complete.json()["completed_at"] == video_completed_at

    with TestSession() as db:
        rev_events = list(
            db.scalars(select(LearningEvent).where(LearningEvent.lesson_id == reverse_id))
        )
        assert [(e.type, e.position_sec) for e in rev_events] == [(LearningEventType.COMPLETE, 80)]


def test_lesson_endpoints_leave_skill_mastery_untouched(client):
    """Lesson endpoints must never create or modify rows in skill_mastery."""
    subject_id, skill_map, lesson_map = _seed_toeic()
    video_id = lesson_map["pos_noun_01"]
    manual_id = lesson_map["pos_adverb_01"]
    _attach_video(video_id, duration_sec=100)
    headers = _register_and_login(client)
    user_id = _user_id_by_email("learner@test.com")

    # Part A: No SkillMastery rows exist initially -> stays 0 after all 5 endpoints.
    assert client.get(f"/subjects/{subject_id}/lessons", headers=headers).status_code == 200
    assert client.get(f"/lessons/{video_id}", headers=headers).status_code == 200
    assert client.post(f"/lessons/{video_id}/open", headers=headers).status_code == 200
    for pos in (30, 60, 80):
        assert (
            client.post(
                f"/lessons/{video_id}/progress",
                json={"position_sec": pos, "event": "heartbeat"},
                headers=headers,
            ).status_code
            == 200
        )
    assert client.post(f"/lessons/{manual_id}/complete", headers=headers).status_code == 200

    with TestSession() as db:
        assert db.scalar(select(func.count()).select_from(SkillMastery)) == 0

    # Part B: Pre-existing SkillMastery row remains completely unchanged.
    other_lesson_id = lesson_map["verb_tense_basic_01"]
    _attach_video(other_lesson_id, duration_sec=100)
    with TestSession() as db:
        mastery_row = SkillMastery(
            user_id=user_id,
            skill_id=skill_map["verb_tense_basic"],
            p_mastery=0.42,
            attempts_count=3,
            correct_count=2,
        )
        db.add(mastery_row)
        db.commit()
        mastery_updated_at = mastery_row.updated_at

    assert client.get(f"/subjects/{subject_id}/lessons", headers=headers).status_code == 200
    assert client.get(f"/lessons/{other_lesson_id}", headers=headers).status_code == 200
    assert client.post(f"/lessons/{other_lesson_id}/open", headers=headers).status_code == 200
    for pos in (30, 60, 80):
        assert (
            client.post(
                f"/lessons/{other_lesson_id}/progress",
                json={"position_sec": pos, "event": "heartbeat"},
                headers=headers,
            ).status_code
            == 200
        )
    assert client.post(f"/lessons/{other_lesson_id}/complete", headers=headers).status_code == 200

    with TestSession() as db:
        rows = list(db.scalars(select(SkillMastery)))
        assert len(rows) == 1
        assert rows[0].p_mastery == pytest.approx(0.42)
        assert (rows[0].attempts_count, rows[0].correct_count) == (3, 2)
        assert rows[0].updated_at == mastery_updated_at


def test_concurrent_first_open_and_serialized_progress_updates(client):
    """Concurrent open_lesson and record_progress do not collide or lose updates."""
    _, _, lesson_map = _seed_toeic()
    open_lesson_id = lesson_map["pos_noun_01"]
    video_lesson_id = lesson_map["pos_adverb_01"]
    _attach_video(video_lesson_id, duration_sec=100)
    _register_and_login(client)
    user_id = _user_id_by_email("learner@test.com")

    # 1. Two concurrent open_lesson calls when no LessonProgress row exists yet.
    barrier = threading.Barrier(2)
    open_results: list[object] = []
    open_errors: list[BaseException] = []

    def run_open():
        try:
            with TestSession() as db:
                barrier.wait(timeout=5)
                res = lessons_service.open_lesson(db, user_id, open_lesson_id)
                open_results.append(res)
        except BaseException as exc:  # pragma: no cover - surfaced by assertion below
            open_errors.append(exc)

    t1 = threading.Thread(target=run_open)
    t2 = threading.Thread(target=run_open)
    t1.start()
    t2.start()
    t1.join(timeout=5)
    t2.join(timeout=5)

    assert not open_errors
    assert len(open_results) == 2
    assert all(r.status == "in_progress" for r in open_results)

    with TestSession() as db:
        assert (
            db.scalar(
                select(func.count())
                .select_from(LessonProgress)
                .where(LessonProgress.lesson_id == open_lesson_id)
            )
            == 1
        )
        assert (
            db.scalar(
                select(func.count())
                .select_from(LearningEvent)
                .where(
                    LearningEvent.lesson_id == open_lesson_id,
                    LearningEvent.type == LearningEventType.OPEN,
                )
            )
            == 2
        )

    # 2. Two concurrent record_progress calls (0 -> 30 and 60): row lock serializes them.
    tx1 = TestSession()
    tx2 = TestSession()
    tx1_locked = threading.Event()
    allow_tx1_commit = threading.Event()
    progress_results: dict[str, object] = {}

    orig_commit = tx1.commit

    def paused_commit():
        tx1_locked.set()
        assert allow_tx1_commit.wait(timeout=5)
        orig_commit()

    tx1.commit = paused_commit

    def worker_1():
        try:
            progress_results["first"] = lessons_service.record_progress(
                tx1,
                user_id,
                video_lesson_id,
                LessonProgressIn(position_sec=30, event="heartbeat"),
            )
        except BaseException as exc:  # pragma: no cover - surfaced by assertion below
            progress_results["err1"] = exc

    def worker_2():
        try:
            progress_results["second"] = lessons_service.record_progress(
                tx2,
                user_id,
                video_lesson_id,
                LessonProgressIn(position_sec=60, event="play"),
            )
        except BaseException as exc:  # pragma: no cover - surfaced by assertion below
            progress_results["err2"] = exc

    w1 = threading.Thread(target=worker_1)
    w2 = threading.Thread(target=worker_2)
    try:
        w1.start()
        assert tx1_locked.wait(timeout=5)
        w2.start()
        w2.join(timeout=0.4)
        assert w2.is_alive(), "tx2 must wait for tx1's lock on LessonProgress"
        allow_tx1_commit.set()
        w1.join(timeout=5)
        w2.join(timeout=5)
        assert not w1.is_alive() and not w2.is_alive()
    finally:
        allow_tx1_commit.set()
        tx1.close()
        tx2.close()

    assert "err1" not in progress_results and "err2" not in progress_results
    assert progress_results["first"].watched_sec == 30
    assert progress_results["second"].watched_sec == 60
    assert progress_results["second"].last_position_sec == 60

    with TestSession() as db:
        row = db.scalar(
            select(LessonProgress).where(
                LessonProgress.user_id == user_id,
                LessonProgress.lesson_id == video_lesson_id,
            )
        )
        assert (row.watched_sec, row.last_position_sec) == (60, 60)
        evs = list(
            db.scalars(select(LearningEvent).where(LearningEvent.lesson_id == video_lesson_id))
        )
        assert [(e.type, e.position_sec) for e in evs] == [(LearningEventType.PLAY, 60)]


def test_lesson_mutations_roll_back_atomically_on_commit_failure(client, monkeypatch):
    """If commit fails in open/complete/record_progress, no progress or event is persisted."""
    _, _, lesson_map = _seed_toeic()
    open_id = lesson_map["pos_noun_01"]
    complete_id = lesson_map["pos_adverb_01"]
    progress_id = lesson_map["verb_tense_basic_01"]
    _attach_video(progress_id, duration_sec=100)
    headers = _register_and_login(client)
    user_id = _user_id_by_email("learner@test.com")

    def _boom():
        raise RuntimeError("Simulated commit failure")

    # 1. open_lesson rollback when no row exists
    with TestSession() as db:
        monkeypatch.setattr(db, "commit", _boom)
        with pytest.raises(RuntimeError, match="Simulated commit failure"):
            lessons_service.open_lesson(db, user_id, open_id)

    # 2. complete_lesson rollback when no row exists
    with TestSession() as db:
        monkeypatch.setattr(db, "commit", _boom)
        with pytest.raises(RuntimeError, match="Simulated commit failure"):
            lessons_service.complete_lesson(db, user_id, complete_id)

    # 3. record_progress rollback when no row exists
    with TestSession() as db:
        monkeypatch.setattr(db, "commit", _boom)
        with pytest.raises(RuntimeError, match="Simulated commit failure"):
            lessons_service.record_progress(
                db,
                user_id,
                progress_id,
                LessonProgressIn(position_sec=20, event="play"),
            )

    with TestSession() as db:
        assert db.scalar(select(func.count()).select_from(LessonProgress)) == 0
        assert db.scalar(select(func.count()).select_from(LearningEvent)) == 0

    # 4. record_progress rollback on an existing progress row leaves prior state untouched
    assert (
        client.post(
            f"/lessons/{progress_id}/progress",
            json={"position_sec": 10, "event": "heartbeat"},
            headers=headers,
        ).status_code
        == 200
    )
    with TestSession() as db:
        monkeypatch.setattr(db, "commit", _boom)
        with pytest.raises(RuntimeError, match="Simulated commit failure"):
            lessons_service.record_progress(
                db,
                user_id,
                progress_id,
                LessonProgressIn(position_sec=30, event="pause"),
            )

    with TestSession() as db:
        row = db.scalar(
            select(LessonProgress).where(
                LessonProgress.user_id == user_id,
                LessonProgress.lesson_id == progress_id,
            )
        )
        assert (row.watched_sec, row.last_position_sec) == (10, 10)
        assert db.scalar(select(func.count()).select_from(LearningEvent)) == 0


def test_lesson_progress_server_updated_at_advances_on_updates(client):
    """Server-generated updated_at advances on /progress and /complete updates."""
    _, _, lesson_map = _seed_toeic()
    lesson_id = lesson_map["pos_noun_01"]
    _attach_video(lesson_id, duration_sec=100)
    headers = _register_and_login(client)

    assert client.post(f"/lessons/{lesson_id}/open", headers=headers).status_code == 200
    with TestSession() as db:
        row_open = db.scalar(select(LessonProgress).where(LessonProgress.lesson_id == lesson_id))
        first_opened_at = row_open.first_opened_at
        updated_open = row_open.updated_at
        assert first_opened_at is not None and updated_open is not None

    time.sleep(0.02)
    assert (
        client.post(
            f"/lessons/{lesson_id}/progress",
            json={"position_sec": 10, "event": "heartbeat"},
            headers=headers,
        ).status_code
        == 200
    )
    with TestSession() as db:
        row_prog = db.scalar(select(LessonProgress).where(LessonProgress.lesson_id == lesson_id))
        updated_prog = row_prog.updated_at
        assert row_prog.first_opened_at == first_opened_at
        assert updated_prog > updated_open

    time.sleep(0.02)
    assert client.post(f"/lessons/{lesson_id}/complete", headers=headers).status_code == 200
    with TestSession() as db:
        row_comp = db.scalar(select(LessonProgress).where(LessonProgress.lesson_id == lesson_id))
        assert row_comp.updated_at > updated_prog
        assert row_comp.completed_at is not None


def test_openapi_and_docs_expose_lesson_endpoints_and_schemas(client):
    """Verify /docs and /openapi.json document all 5 lesson endpoints and schemas."""
    r_docs = client.get("/docs")
    assert r_docs.status_code == 200
    assert "Swagger UI" in r_docs.text

    r_schema = client.get("/openapi.json")
    assert r_schema.status_code == 200
    spec = r_schema.json()

    expected_paths = {
        "/subjects/{subject_id}/lessons": "get",
        "/lessons/{lesson_id}": "get",
        "/lessons/{lesson_id}/open": "post",
        "/lessons/{lesson_id}/progress": "post",
        "/lessons/{lesson_id}/complete": "post",
    }
    for path, method in expected_paths.items():
        assert path in spec["paths"]
        assert method in spec["paths"][path]

    schemas = spec["components"]["schemas"]
    expected_schemas = {
        "SkillLessonsOut": {"skill", "prerequisite_skill_ids", "lessons"},
        "LessonDetailOut": {
            "id",
            "code",
            "title",
            "position",
            "body",
            "skill",
            "prerequisites",
            "video",
            "progress",
        },
        "LessonProgressIn": {"position_sec", "event"},
        "LessonProgressOut": {
            "status",
            "watched_sec",
            "last_position_sec",
            "completed_at",
            "completed_via",
        },
        "LessonProgressRecordOut": {
            "status",
            "watched_sec",
            "last_position_sec",
            "completed_at",
            "completed_via",
            "just_completed",
        },
    }
    for schema_name, expected_props in expected_schemas.items():
        assert schema_name in schemas
        assert set(schemas[schema_name]["properties"].keys()) == expected_props
