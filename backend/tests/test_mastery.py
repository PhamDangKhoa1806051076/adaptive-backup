"""Việc AI đánh giá năng lực (task "mastery"): phần code tính, hậu kiểm, lưu, API, đối chiếu."""

import json
from datetime import UTC, datetime

import pytest
from sqlalchemy import func, select

from app.models.ai import AiRun, ScorePrediction, SkillAssessment
from app.models.content import Course, Skill
from app.modules.ai import mastery
from app.modules.ai.client import FakeClient
from app.modules.ai.queue import claim_next, enqueue
from app.modules.ai.runner import execute
from app.modules.ai.worker import run_one
from scripts import eval_ai, simulate_learners
from tests.test_ai import NOW, _login, learner, toeic  # noqa: F401


def _skill(
    code="pos_noun", answers=20, rate=0.6, recent=0.6, rapid=0, repeated=(0, 0), easy=(5, 5)
):
    return {
        "skill": code,
        "name": f"Kỹ năng {code}",
        "sample": "ok" if answers >= 5 else ("low" if answers else "none"),
        "answers": answers,
        "correct_rate": rate,
        "recent_answers": 5,
        "recent_correct_rate": recent,
        "by_difficulty": {"1": {"answers": easy[0], "correct": easy[1]}},
        "median_answer_sec": 20.0,
        "rapid_guesses_excluded": rapid,
        "skipped": 0,
        "repeated_wrong": {"questions": repeated[0], "same_choice": repeated[1]},
        "frequent_wrong_choices": [
            {"question": "q1", "chosen": "B", "times": 2, "why_wrong": "Nhầm thì hiện tại"}
        ],
        "days_since_practice": 1,
    }


def _data(*skills, sessions=None) -> dict:
    done = {"date": "2026-11-20", "end": "submitted", "total": 5, "answered": 5, "correct": 3}
    profile = {"skills": list(skills), "recent_sessions": sessions or [done, done]}
    ready = [s for s in skills if s["sample"] == "ok"]
    return {
        "skills": {s["skill"]: s for s in ready},
        "assess": {s["skill"]: mastery.assess_skill(s) for s in ready},
        "not_enough_data": [mastery.fixed_assessment(s) for s in skills if s["sample"] != "ok"],
        "recent_sessions": profile["recent_sessions"],
        "prediction": mastery.reference_prediction(profile),
    }


def test_reference_level_follows_correct_rate():
    assert mastery.reference_level(0.3, 20) == "attempted"
    assert mastery.reference_level(0.55, 20) == "familiar"
    assert mastery.reference_level(0.75, 20) == "proficient"
    assert mastery.reference_level(0.9, 20) == "mastered"
    assert mastery.reference_level(0.9, 8) == "proficient"  # làm ít câu thì chưa "thành thạo"
    assert [mastery.confidence(n) for n in (5, 10, 20)] == ["low", "medium", "high"]


def test_assess_allows_trend_levels_and_signalled_errors():
    up = mastery.assess_skill(_skill(rate=0.6, recent=1.0))
    assert up["allowed_levels"] == ["familiar", "proficient"]
    down = mastery.assess_skill(_skill(rate=0.75, recent=0.4))
    assert down["allowed_levels"] == ["proficient", "familiar"]

    plain = mastery.assess_skill(_skill(rate=0.6))
    assert plain["allowed_errors"] == ["none"]
    guess = mastery.assess_skill(_skill(rapid=10))
    assert "guessing" in guess["allowed_errors"]
    wrong = mastery.assess_skill(_skill(rate=0.2, repeated=(3, 3)))
    assert "misconception" in wrong["allowed_errors"]
    assert "misconception" not in mastery.assess_skill(_skill(repeated=(3, 1)))["allowed_errors"]
    careless = mastery.assess_skill(_skill(rate=0.8, easy=(5, 3)))
    assert "careless" in careless["allowed_errors"]
    one_slip = mastery.assess_skill(_skill(rate=0.84, easy=(10, 9)))  # sai 1 câu dễ: chưa đủ
    assert "careless" not in one_slip["allowed_errors"]
    # Đang tiến bộ rõ: câu dễ sai từ lúc mới học, không gắn bất cẩn cạnh lời "nên nâng mức"
    rising = mastery.assess_skill(_skill(rate=0.8, recent=1.0, easy=(5, 3)))
    assert "careless" not in rising["allowed_errors"]
    assert rising["allowed_levels"] == ["proficient", "mastered"]
    assert any("nên chọn level 'mastered'" in n for n in rising["notes"])
    # Đúng hết mà chưa đủ câu để "Thành thạo": chỉ cho "Khá", không thêm ghi chú "cần 10 câu"
    # (model 4B áp nhầm ghi chú đó sang kỹ năng khác đủ câu, ca tienbo)
    short = mastery.assess_skill(_skill(answers=6, rate=1.0, recent=1.0))
    assert short["allowed_levels"] == ["proficient"] and short["notes"] == []
    # 9 câu: 5 câu gần nhất là quá nửa lịch sử, 2 câu sai chưa đủ để cho hạ mức
    few = mastery.assess_skill(_skill(answers=9, rate=0.78, recent=0.6))
    assert few["allowed_levels"] == ["proficient"]
    assert mastery.assess_skill(_skill(answers=10, rate=0.78, recent=0.6))["allowed_levels"] == [
        "proficient",
        "familiar",
    ]


def test_reference_prediction_is_a_wide_enough_band():
    pred = _data(_skill())["prediction"]
    assert pred["session_size"] == 5 and pred["min_width"] == 20
    assert pred["reference_low"] % 5 == 0 and pred["reference_high"] % 5 == 0
    assert pred["reference_low"] < 60 < pred["reference_high"]
    assert pred["reference_high"] - pred["reference_low"] >= pred["min_width"]


def _reply(data: dict, **changes) -> str:
    code = next(iter(data["assess"]))
    skill = {
        "skill": code,
        "level": data["assess"][code]["reference_level"],
        "main_error": "none",
        "reason": "Bạn đúng 60% trong 20 câu.",
        "evidence": [{"metric": f"skills.{code}.correct_rate", "value": 0.6}],
    } | changes.pop("skill", {})
    pred = data["prediction"]
    prediction = {
        "low": pred["reference_low"],
        "high": pred["reference_high"],
        "reason": "Tỉ lệ đúng gần đây là 60%.",
    } | changes.pop("prediction", {})
    return json.dumps({"skills": [skill], "prediction": prediction}, ensure_ascii=False)


def test_check_accepts_grounded_output_and_adds_code_rows():
    data = _data(_skill(), _skill("verb", answers=3))
    reply = _reply(data, skill={"reason": "Bạn đúng 60%. Hãy ôn lại."})
    result, errors = mastery.check(reply, data)
    assert errors == []
    assert [s["skill"] for s in result["skills"]] == ["pos_noun", "verb"]
    assert result["skills"][0]["reason"] == "Bạn đúng 60%."  # câu khuyên bị bỏ
    assert result["skills"][0]["confidence"] == "high"
    assert result["skills"][1]["confidence"] == "insufficient_data"
    assert result["reference"] == data["prediction"]


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        ({"skill": {"level": "mastered"}}, "level 'mastered' không được phép"),
        ({"skill": {"skill": "verb"}}, "không có trong assess"),
        ({"skill": {"reason": "Bạn đúng 73%."}}, "con số 73"),
        ({"skill": {"reason": "Bạn có hint_rate thấp."}}, "không dùng tên trường 'hint_rate'"),
        ({"prediction": {"low": 0, "high": 100}}, "phải nằm trong"),
    ],
)
def test_check_rejects_ungrounded_output(changes, expected):
    data = _data(_skill())
    result, errors = mastery.check(_reply(data, **changes), data)
    assert result is None
    assert any(expected in e for e in errors), errors


def test_check_widens_narrow_prediction_inside_reference():
    data = _data(_skill())
    pred = data["prediction"]
    lo = pred["reference_low"]
    result, errors = mastery.check(_reply(data, prediction={"low": lo, "high": lo + 1}), data)
    assert errors == []
    got = result["prediction"]
    assert pred["reference_low"] <= got["low"] <= got["high"] <= pred["reference_high"]
    assert got["high"] - got["low"] >= pred["min_width"]
    assert any("nới thành" in a for a in result["adjusted"])


def test_schema_pins_prediction_to_reference():
    data = _data(_skill())
    pred = data["prediction"]
    props = mastery.schema(data)["properties"]["prediction"]["properties"]
    assert props["low"]["minimum"] == pred["reference_low"]
    assert props["high"]["maximum"] == pred["reference_high"]
    assert props["low"]["maximum"] <= pred["reference_high"] - pred["min_width"]


def test_check_keeps_causal_nen_but_drops_advice():
    data = _data(_skill())
    reason = "Gần đây bạn đúng 60% nên được xếp mức này. Bạn nên ôn lại. Nên làm thêm bài."
    result = mastery.check(_reply(data, skill={"reason": reason}), data)[0]
    assert result["skills"][0]["reason"] == "Gần đây bạn đúng 60% nên được xếp mức này."


def test_check_writes_plain_vietnamese_and_its_own_error_sentence():
    data = _data(_skill(rate=0.2, recent=0.6, repeated=(3, 3)))
    reason = (
        "Recent_correct_rate 60% gần đây, cao hơn correct_rate 20%, chưa tới 50%."
        " Bạn hay chọn sai, có dấu hiệu 'misconception'. Evidence: correct_rate 20%."
    )
    reply = _reply(data, skill={"main_error": "misconception", "reason": reason})
    result, errors = mastery.check(reply, data)
    assert errors == []
    assert result["skills"][0]["reason"] == (
        "Tỉ lệ đúng gần đây 60%, cao hơn tỉ lệ đúng 20%, chưa tới 50%."
        " Có 3 câu sai lặp lại, lần nào cũng chọn cùng một đáp án sai."
    )


def test_check_fixes_unsignalled_error_and_bad_evidence_itself():
    data = _data(_skill())
    bad = [{"metric": "skills.pos_noun.frequent_wrong_choices", "value": 2}]
    reason = "Bạn đúng 60%. Có thể do bất cẩn."
    reply = _reply(data, skill={"main_error": "guessing", "evidence": bad, "reason": reason})
    result, errors = mastery.check(reply, data)
    assert errors == []
    skill = result["skills"][0]
    assert (skill["main_error"], skill["reason"]) == ("none", "Bạn đúng 60%.")
    assert skill["evidence"] == {"skills.pos_noun.correct_rate": 0.6}
    assert result["adjusted"] == ["pos_noun: main_error guessing không có dấu hiệu, đổi thành none"]


def test_prediction_reason_drops_unsupported_error_talk_and_reference_band():
    data = _data(_skill())
    reason = "Base_rate của bạn là 60%. Khoảng tham khảo rộng. Bạn hay đoán mò."
    result = mastery.check(_reply(data, prediction={"reason": reason}), data)[0]
    assert result["prediction"]["reason"] == "Tỉ lệ đúng ước tính của bạn là 60%."


def test_check_maps_skill_names_to_codes_and_keeps_last_entry():
    data = _data(_skill(), _skill("pos_adverb"))
    data["skills"]["pos_noun"]["name"] = "Danh từ: vị trí và hậu tố"
    data["skills"]["pos_adverb"]["name"] = "Trạng từ"
    first = json.loads(_reply(data, skill={"skill": "Danh từ", "reason": "Bạn đúng 60%."}))
    entries = first["skills"] + [
        first["skills"][0] | {"skill": "Trạng từ (pos_adverb)"},
        first["skills"][0] | {"skill": "pos_noun", "reason": "Gần đây bạn đúng 60%."},
    ]
    reply = json.dumps(first | {"skills": entries}, ensure_ascii=False)
    result, errors = mastery.check(reply, data)
    assert errors == []
    reasons = {s["skill"]: s["reason"] for s in result["skills"]}
    assert reasons == {"pos_noun": "Gần đây bạn đúng 60%.", "pos_adverb": "Bạn đúng 60%."}


def test_check_requires_every_assessed_skill():
    data = _data(_skill(), _skill("verb"))
    errors = mastery.check(_reply(data), data)[1]
    assert any("Còn thiếu đánh giá cho kỹ năng: verb" in e for e in errors)


def _fake() -> FakeClient:
    return FakeClient(default=mastery.fake_reply)


def _run(db, user, course) -> AiRun:
    enqueue(db, user.id, course.id, "mastery", "user_click")
    db.commit()
    return claim_next(db, now=NOW)


def test_execute_saves_assessments_and_prediction(db, toeic, learner):  # noqa: F811
    run = execute(db, _run(db, learner, toeic), client=_fake(), now=NOW)
    assert (run.status, run.prompt_version) == ("ok", mastery.PROMPT_VERSION)
    rows = db.scalars(select(SkillAssessment).where(SkillAssessment.run_id == run.id)).all()
    skills = db.scalars(select(Skill).where(Skill.course_id == toeic.id)).all()
    assert len(rows) == len(skills)  # cả kỹ năng chưa đủ dữ liệu cũng có dòng (code ghi)
    pred = db.scalar(select(ScorePrediction).where(ScorePrediction.run_id == run.id))
    ref = run.output["result"]["reference"]
    assert ref["reference_low"] <= pred.predicted_low <= pred.predicted_high
    assert pred.predicted_high <= ref["reference_high"]


def test_too_little_data_reports_insufficient(client, db, toeic):  # noqa: F811
    from app.models.user import User

    user = db.scalar(select(User).where(User.email == "hocvien@example.com"))
    run = execute(db, _run(db, user, toeic), client=FakeClient(), now=NOW)
    assert run.output == {"result": None, "insufficient_data": True}
    auth = _login(client, "hocvien@example.com", "hocvien123")
    r = client.get(f"/insights/mastery?course_id={toeic.id}", headers=auth).json()
    assert r["state"] == "insufficient_data"


def test_mastery_api_shows_latest_result_and_teacher_view(client, db, toeic, learner):  # noqa: F811
    execute(db, _run(db, learner, toeic), client=_fake(), now=NOW)
    auth = _login(client, learner.email, simulate_learners.PASSWORD)
    r = client.get(f"/insights/mastery?course_id={toeic.id}", headers=auth).json()
    assert r["state"] == "ready" and not r["pending"]
    expected_skills = db.scalars(
        select(Skill.code).where(Skill.course_id == toeic.id).order_by(Skill.position)
    ).all()
    assert [s["skill"] for s in r["skills"]] == expected_skills
    assert len(r["skills"]) == 16
    assert r["prediction"]["low"] <= r["prediction"]["high"]
    assert r["history"] == []

    url = f"/insights/mastery/refresh?course_id={toeic.id}"
    assert client.post(url, headers=auth).json() == {"queued": True, "reason": "queued"}
    assert client.post(url, headers=auth).json() == {"queued": False, "reason": "already_pending"}
    assert client.get(f"/insights/mastery?course_id={toeic.id}", headers=auth).json()["pending"]

    teacher = _login(client, "giangvien@example.com", "giangvien123")
    t_url = f"/courses/{toeic.id}/learners/{learner.id}/insights/mastery"
    assert client.get(t_url, headers=teacher).json()["state"] == "ready"
    assert client.get(t_url, headers=auth).status_code == 403


def test_mastery_refresh_reasons(client, db, toeic):  # noqa: F811
    hocvien_auth = _login(client, "hocvien@example.com", "hocvien123")
    r = client.post(f"/insights/mastery/refresh?course_id={toeic.id}", headers=hocvien_auth)
    assert r.status_code == 202
    assert r.json() == {"queued": False, "reason": "insufficient_data"}
    assert db.scalar(select(func.count()).select_from(AiRun)) == 0

    user = simulate_learners.simulate(db, "toeic", personas=(simulate_learners.PERSONAS[1],))[
        "doanmo"
    ]
    db.query(AiRun).delete()
    db.commit()
    auth = _login(client, user.email, simulate_learners.PASSWORD)
    url = f"/insights/mastery/refresh?course_id={toeic.id}"
    assert client.post(url, headers=auth).json() == {"queued": True, "reason": "queued"}
    assert client.post(url, headers=auth).json() == {"queued": False, "reason": "already_pending"}
    assert run_one(db) is not None
    assert client.post(url, headers=auth).json() == {"queued": False, "reason": "up_to_date"}

    noun = db.scalar(select(Skill).where(Skill.course_id == toeic.id, Skill.code == "pos_noun"))
    body = {"course_id": toeic.id, "mode": "practice", "skill_id": noun.id}
    client.post("/practice/sessions", json=body, headers=auth)
    assert client.post(url, headers=auth).json() == {"queued": True, "reason": "queued"}


def test_mastery_prompt_subject_schema_and_names_with_numbers(db, toeic, learner):  # noqa: F811
    assert "TOEIC" not in mastery.SYSTEM_PROMPT
    sql = db.scalar(select(Course).where(Course.code == "sql"))
    run = _run(db, learner, toeic)
    data = mastery.build_input(db, run, NOW)
    subject = toeic.config["ai"]["subject"]
    assert data["course"] == {"code": "toeic", "subject": subject}
    assert "_fingerprint" in data
    msgs = mastery.messages(data)
    assert subject in msgs[0]["content"] and "<<" not in msgs[0]["content"]
    assert "_fingerprint" not in msgs[1]["content"]

    # Không khai báo subject riêng thì dùng tên khóa
    toeic.config = {}
    db.commit()
    plain = mastery.build_input(db, run, NOW)
    assert plain["course"] == {"code": "toeic", "subject": toeic.title}
    assert toeic.title in mastery.messages(plain)[0]["content"]

    toeic.config = {"ai": {"subject": "Ngữ pháp Part 10"}}
    db.commit()
    data2 = mastery.build_input(db, run, NOW)
    assert data2["course"]["subject"] == "Ngữ pháp Part 10"
    skill_schema = mastery.schema(data2)["properties"]["skills"]["items"]["properties"]["skill"]
    assert skill_schema["enum"] == list(data2["assess"])
    assert sql is not None

    # Số trong tên khóa/kỹ năng ("Part 10") không bị coi là số bịa trong reason
    synth = _data(_skill()) | {"course": {"code": "toeic", "subject": "Ngữ pháp Part 10"}}
    synth["skills"]["pos_noun"]["name"] = "Mục 15 nâng cao"
    reply = _reply(synth, skill={"reason": "Ở Mục 15 nâng cao trong Part 10, bạn đúng 60%."})
    result, errors = mastery.check(reply, synth)
    assert errors == [] and "60%" in result["skills"][0]["reason"]


def test_mastery_keeps_prior_result_when_later_run_is_insufficient(client, db, toeic, learner):  # noqa: F811
    execute(db, _run(db, learner, toeic), client=_fake(), now=NOW)
    db.add(AiRun(user_id=learner.id, course_id=toeic.id, task="mastery", trigger="session_end"))
    db.commit()
    early = datetime(2020, 1, 1, tzinfo=UTC)
    later = execute(db, claim_next(db, now=early), client=FakeClient(), now=early)
    assert later.output == {"result": None, "insufficient_data": True}

    auth = _login(client, learner.email, simulate_learners.PASSWORD)
    r = client.get(f"/insights/mastery?course_id={toeic.id}", headers=auth).json()
    assert r["state"] == "ready" and len(r["skills"]) == 16


def test_eval_mastery_supports_fake_and_gate(db, toeic):  # noqa: F811
    personas = tuple(
        p for p in simulate_learners.PERSONAS if p.key in ("vung", "doanmo", "moi", "bohoc")
    )
    simulate_learners.simulate(db, "toeic", personas=personas)
    rows = eval_ai.evaluate(
        db,
        FakeClient(default=mastery.fake_reply),
        toeic,
        [p.key for p in personas],
        repeat=2,
        task="mastery",
    )
    assert all(r["pass"] for r in rows), [(r["persona"], r["note"]) for r in rows]
    assert eval_ai.gate(rows, repeat=2)["passed"]


def test_assess_handles_float_boundaries_and_error_talk():
    # 0.85 - 0.7 == 0.1499999999999999 trong IEEE 754, vẫn phải đủ ngưỡng TREND_GAP = 0.15
    assert mastery.assess_skill(_skill(rate=0.7, recent=0.85))["allowed_levels"] == [
        "proficient",
        "mastered",
    ]
    assert mastery.assess_skill(_skill(rate=0.7, recent=0.55))["allowed_levels"] == [
        "proficient",
        "familiar",
    ]
    # 1 - 0.7 == 0.30000000000000004, sai 3/10 câu dễ vẫn đủ ngưỡng careless
    assert "careless" in mastery.assess_skill(_skill(rate=0.7, easy=(10, 7)))["allowed_errors"]

    # Có lỗi thật thì prediction.reason được nhắc tới "lỗi", đồng thời vẫn bỏ lỗi không có dấu hiệu
    data = _data(
        _skill("s1", rate=0.2, repeated=(3, 3)),
        _skill("s2", rate=0.7, rapid=5),
        _skill("s3", rate=0.8, easy=(5, 3)),
    )
    pred = data["prediction"]
    reply = json.dumps(
        {
            "skills": [
                {
                    "skill": "s1",
                    "level": "attempted",
                    "main_error": "misconception",
                    "reason": "Bạn mới đúng 20% trong 20 câu",
                    "evidence": [{"metric": "skills.s1.correct_rate", "value": 0.2}],
                },
                {
                    "skill": "s2",
                    "level": "proficient",
                    "main_error": "guessing",
                    "reason": "Bạn đúng 70%.",
                    "evidence": [{"metric": "skills.s2.correct_rate", "value": 0.7}],
                },
                {
                    "skill": "s3",
                    "level": "proficient",
                    "main_error": "careless",
                    "reason": "Bạn đúng 80%.",
                    "evidence": [{"metric": "skills.s3.correct_rate", "value": 0.8}],
                },
            ],
            "prediction": {
                "low": pred["reference_low"],
                "high": pred["reference_high"],
                "reason": "Bạn còn nhiều lỗi hiểu sai nên tỉ lệ đúng có thể dao động.",
            },
        },
        ensure_ascii=False,
    )
    result, errors = mastery.check(reply, data)
    assert errors == []
    # Thiếu dấu chấm trước error_sentence phải được thêm dấu chấm gọn gàng
    assert result["skills"][0]["reason"].startswith("Bạn mới đúng 20% trong 20 câu. Có 3 câu")
    assert "lỗi hiểu sai" in result["prediction"]["reason"]


def test_submitted_session_records_actual_and_queues_reassessment(client, db, toeic, learner):  # noqa: F811
    run = execute(db, _run(db, learner, toeic), client=_fake(), now=NOW)
    pred = db.scalar(select(ScorePrediction).where(ScorePrediction.run_id == run.id))
    assert pred.created_at == NOW

    auth = _login(client, learner.email, simulate_learners.PASSWORD)
    noun = db.scalar(select(Skill).where(Skill.course_id == toeic.id, Skill.code == "pos_noun"))
    body = {"course_id": toeic.id, "mode": "practice", "skill_id": noun.id}
    s = client.post("/practice/sessions", json=body, headers=auth).json()
    client.post(f"/practice/sessions/{s['id']}/finish", json={}, headers=auth)

    db.refresh(pred)
    assert (pred.target_session_id, pred.actual_percent) == (s["id"], 0)
    queued = db.scalars(select(AiRun.task).where(AiRun.status == "queued")).all()
    assert sorted(queued) == ["behavior", "mastery"]
    r = client.get(f"/insights/mastery?course_id={toeic.id}", headers=auth).json()
    assert r["history"][0]["actual_percent"] == 0

    # Phiên bỏ dở: không đối chiếu, không đánh giá lại
    s2 = client.post("/practice/sessions", json=body, headers=auth).json()
    client.post(f"/practice/sessions/{s2['id']}/finish", json={"reason": "abandoned"}, headers=auth)
    assert db.scalar(select(ScorePrediction.target_session_id)) == s["id"]
