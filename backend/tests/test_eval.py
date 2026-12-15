"""Học viên mẫu ca biên và script chấm AI (với AI giả)."""

import json
from datetime import UTC, date, datetime

import pytest
from sqlalchemy import func, select

from app.models.ai import AiRun
from app.models.content import Course
from app.models.user import User
from app.modules.ai import behavior
from app.modules.ai.client import FakeClient
from scripts import eval_ai, seed, simulate_learners

TODAY = date(2026, 11, 21)
NOW = datetime(2026, 11, 21, 5, 0, tzinfo=UTC)


@pytest.fixture
def toeic(db):
    seed.seed(db)
    return db.scalar(select(Course).where(Course.code == "toeic"))


def _inputs(db, course, personas, seed_no=7):
    users = simulate_learners.simulate(
        db, course.code, today=TODAY, personas=personas, seed=seed_no
    )
    out = {}
    for key, user in users.items():
        run = AiRun(user_id=user.id, course_id=course.id, task="behavior", trigger="x")
        out[key] = behavior.build_input(db, run, NOW)
    return out


def test_signals_match_expectations_for_every_persona(db, toeic):
    personas = simulate_learners.PERSONAS + simulate_learners.EDGE_PERSONAS
    for key, data in _inputs(db, toeic, personas).items():
        exp = eval_ai.EXPECTED[key]
        assert (data is None) is exp.insufficient, key
        if data is None:
            continue
        kinds = {s["kind"]: s for s in data["signals"]}
        assert exp.keep | exp.dismiss <= set(kinds), (key, set(kinds))
        assert set(kinds) <= exp.keep | exp.may | exp.dismiss, (key, set(kinds))
        assert all(kinds[k]["dismissible"] for k in exp.dismiss), key


def test_late_rush_shows_up_as_context(db, toeic):
    (persona,) = [p for p in simulate_learners.EDGE_PERSONAS if p.key == "voicuoiphien"]
    data = _inputs(db, toeic, (persona,))["voicuoiphien"]
    late = data["behavior"]["late_session"]
    assert late["second_half_rapid_rate"] >= late["first_half_rapid_rate"] + 0.3
    (sig,) = [s for s in data["signals"] if s["kind"] == "guessing"]
    assert "behavior.late_session.second_half_rapid_rate" in {x["metric"] for x in sig["context"]}


def test_simulation_leaves_no_ai_work_behind(db, toeic):
    subset = simulate_learners.PERSONAS[:2]
    simulate_learners.simulate(db, "sql", today=TODAY, personas=subset)
    users = simulate_learners.simulate(db, "toeic", today=TODAY, personas=subset)
    assert db.scalar(select(func.count()).select_from(AiRun)) == 0
    sql = db.scalar(select(Course).where(Course.code == "sql"))
    for course in (sql, toeic):
        db.add(
            AiRun(
                user_id=users["vung"].id,
                course_id=course.id,
                task="behavior",
                trigger="x",
                status="ok",
            )
        )
    db.commit()
    simulate_learners.simulate(db, "toeic", today=TODAY, personas=subset)
    assert db.scalars(select(AiRun.course_id)).all() == [sql.id]  # chỉ xóa đúng khóa


def test_eval_stops_on_learners_simulated_another_day(db, toeic):
    """Cửa sổ 7/30 ngày tính đến hôm nay: học viên mẫu tạo ngày khác cho số chấm sai."""
    subset = simulate_learners.PERSONAS[:1]
    key = subset[0].key
    old = simulate_learners.simulate(db, "toeic", today=TODAY, personas=subset)
    with pytest.raises(SystemExit, match="không phải hôm nay"):
        eval_ai._check_fresh(db, old[key], toeic, key)
    fresh = simulate_learners.simulate(db, "toeic", personas=subset)
    eval_ai._check_fresh(db, fresh[key], toeic, key)


def test_default_simulation_has_no_edge_personas(db, toeic):
    simulate_learners.simulate(db, "toeic", today=TODAY)
    n = db.scalar(select(func.count()).select_from(User).where(User.email.like("sim-%")))
    assert n == len(simulate_learners.PERSONAS) == 11


@pytest.mark.parametrize(
    ("kept", "dismissed", "expected"),
    [
        ({"guessing"}, set(), []),
        ({"guessing", "rushing"}, set(), []),
        ({"guessing"}, {"rushing"}, []),
        (set(), {"guessing"}, ["bác sai guessing"]),
        (set(), set(), ["thiếu guessing"]),
        ({"guessing", "cramming"}, set(), ["thừa cramming"]),
    ],
)
def test_judge_keeping(kept, dismissed, expected):
    assert eval_ai.judge(eval_ai.EXPECTED["doanmo"], kept, dismissed) == expected


@pytest.mark.parametrize(
    ("kept", "dismissed", "expected"),
    [
        (set(), {"rushing"}, []),
        ({"rushing"}, set(), ["lẽ ra phải bác rushing"]),
        (set(), set(), ["không có tín hiệu để bác rushing"]),
    ],
)
def test_judge_dismissing(kept, dismissed, expected):
    assert eval_ai.judge(eval_ai.EXPECTED["nhanhvung"], kept, dismissed) == expected


def test_evaluate_compares_rules_with_ai(db, toeic, capsys):
    """AI biết bác thì hơn chỉ dùng luật ở ca biên; AI giả (giữ hết) thì bằng luật."""
    personas = tuple(
        p
        for p in simulate_learners.PERSONAS + simulate_learners.EDGE_PERSONAS
        if p.key in ("moi", "bohoc", "hocdon", "nhanhvung", "nuocrut")
    )
    simulate_learners.simulate(db, "toeic", personas=personas)

    def advisor(messages):
        data = json.loads(messages[1]["content"].split("\n", 1)[1])
        reply = json.loads(behavior.fake_reply(messages))
        for s in data["signals"]:
            if not s["dismissible"]:
                continue
            reply["insights"] = [x for x in reply["insights"] if x["kind"] != s["kind"]]
            value = {x["metric"]: x["value"] for x in (*s["metrics"], *s["context"])}
            metric = s["dismiss_with"][0]
            reply["dismissed_signals"].append(
                {
                    "kind": s["kind"],
                    "evidence": [{"metric": metric, "value": value[metric]}],
                    "reason": "Có lý do chính đáng.",
                }
            )
        return json.dumps(reply, ensure_ascii=False)

    keys = [p.key for p in personas]
    smart = eval_ai.evaluate(db, FakeClient(default=advisor), toeic, keys, repeat=2)
    assert all(r["pass"] for r in smart), [(r["persona"], r["note"]) for r in smart]
    edge = [r for r in smart if r["edge"]]
    assert len(edge) == 4 and not any(r["rules_pass"] for r in edge)
    assert sum(r["right_dismissals"] for r in edge) == 4
    assert {r["persona"]: r["rules_pass"] for r in smart}["hocdon"] is True
    eval_ai.report("thử", smart, compare_rules=True, repeat=2)
    printed = capsys.readouterr().out
    assert "ca biên" in printed and "0/4" in printed and "4/4" in printed
    assert "ổn định qua 2 lần chạy: 5/5" in printed

    plain = eval_ai.evaluate(db, FakeClient(default=behavior.fake_reply), toeic, keys)
    assert {r["persona"] for r in plain if not r["pass"]} == {"nhanhvung", "nuocrut"}
    assert eval_ai.gate(smart, repeat=2)["passed"]
    verdict = eval_ai.gate(plain, repeat=1)
    assert not verdict["passed"]
    assert [c["name"] for c in verdict["checks"] if not c["ok"]] == ["edge_pass"]


def _row(persona, edge=False, ok=True, status="ok", wrong=0, found=()):
    return {
        "persona": persona,
        "edge": edge,
        "pass": ok,
        "called": True,
        "status": status,
        "wrong_dismissals": wrong,
        "found": list(found),
        "dismissed": [],
    }


def test_gate_checks_every_threshold():
    rows = [_row(f"p{i}") for i in range(10)] + [_row("e", edge=True)]
    assert eval_ai.gate(rows, repeat=1) == {
        "passed": True,
        "checks": [
            {"name": "base_pass", "value": 1.0, "need": 0.85, "at_most": False, "ok": True},
            {"name": "edge_pass", "value": 1.0, "need": 0.8, "at_most": False, "ok": True},
            {"name": "wrong_dismissals", "value": 0, "need": 0, "at_most": True, "ok": True},
            {"name": "failed", "value": 0.0, "need": 0.05, "at_most": True, "ok": True},
        ],
    }
    bad = [_row("a", status="failed", ok=False), _row("a", wrong=1, found=["x"]), _row("b")]
    failing = {c["name"] for c in eval_ai.gate(bad, repeat=2)["checks"] if not c["ok"]}
    assert failing == {"base_pass", "wrong_dismissals", "failed", "stable"}
