"""Phân loại câu hỏi tư vấn, câu trả lời an toàn khi có dấu hiệu khủng hoảng, nhờ cán bộ hỗ trợ."""

import json

import pytest
from sqlalchemy import select

from app.models.ai import AiRun
from app.models.support import SupportRequest
from app.models.user import User
from app.modules.support import service
from app.modules.support.triage import classify, crisis_reply, load_helplines

SV = {"email": "sv@test.com", "password": "matkhau123", "full_name": "Sinh viên"}
GV = {"email": "gv@test.com", "password": "matkhau123", "full_name": "Cô Lan"}


def _login(client, u) -> dict:
    client.post("/auth/register", json=u)
    r = client.post("/auth/login", data={"username": u["email"], "password": u["password"]})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _staff(client, db) -> dict:
    h = _login(client, GV)
    db.scalar(select(User).where(User.email == GV["email"])).role = "teacher"
    db.commit()
    return h


def _events(resp) -> list[tuple[str, dict]]:
    out = []
    for block in resp.text.strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines())
        out.append((lines["event"], json.loads(lines["data"])))
    return out


@pytest.fixture(autouse=True)
def _reset_throttle():
    service._sent.clear()


# --- Bộ phân loại (không cần database) ---------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("Mình nợ môn COS120, kỳ sau học lại được không?", "hoc_vu"),
        ("toi bi canh bao hoc tap, gpa 1.2", "hoc_vu"),
        ("Em thiếu tiền đóng học phí kỳ này", "tai_chinh"),
        ("co hoc bong khong a", "tai_chinh"),
        ("Điểm chuẩn ngành CNTT năm ngoái bao nhiêu?", "tuyen_sinh"),
        ("rớt 3 môn, áp lực quá, sợ bố mẹ biết", "tam_ly"),
        ("Hôm nay trời đẹp nhỉ", "khac"),
        ("vậy thì sao", "khac"),  # "vậy" không dấu không bị hiểu thành "vay" (vay vốn)
    ],
)
def test_classify_topics(text, topic):
    t = classify(text)
    assert t.topic == topic and not t.crisis


@pytest.mark.parametrize(
    "text",
    ["Em muốn chết quá", "toi khong muon song nua", "mình định tự tử", "I want to kill myself"],
)
def test_classify_detects_crisis(text):
    assert classify(text).crisis and classify(text).topic == "tam_ly"


@pytest.mark.parametrize("text", ["học từ từ thôi", "hoc tu tu thoi", "cắt giảm tín chỉ"])
def test_crisis_words_without_accents_do_not_misfire(text):
    assert not classify(text).crisis


def test_default_topic_by_page():
    assert classify("cho mình hỏi chút", "tuyen_sinh").topic == "tuyen_sinh"


def test_crisis_reply_uses_only_listed_helplines():
    data = load_helplines()
    text = crisis_reply()
    assert data["emergency"]["phone"] in text
    assert all(x["phone"] in text for x in data["lines"])
    assert all(x["source"].startswith("https://") for x in data["lines"])
    assert "Nhờ cán bộ hỗ trợ" in text


# --- Chat: nhãn chủ đề và câu trả lời an toàn --------------------------------------------------


def test_advising_chat_reports_topic(client):
    h = _login(client, SV)
    r = client.post(
        "/tutor/chat", json={"scope": "advising", "message": "Học phí kỳ tới bao nhiêu?"}, headers=h
    )
    ev = _events(r)
    assert ev[0][1]["triage"] == {"topic": "tai_chinh", "label": "Tài chính", "crisis": False}
    assert ev[-1][0] == "done" and ev[-1][1]["triage"]["topic"] == "tai_chinh"


class _Boom:
    model = "should-not-be-called"

    def chat_stream(self, messages, **opts):
        raise AssertionError("model không được gọi khi có dấu hiệu khủng hoảng")


def test_crisis_skips_model_and_answers_with_helplines(client, db, monkeypatch):
    monkeypatch.setattr("app.modules.tutor.service.get_stream_client", lambda *a, **k: _Boom())
    h = _login(client, SV)
    r = client.post(
        "/tutor/chat",
        json={"scope": "advising", "message": "rớt hết môn rồi, mình không muốn sống nữa"},
        headers=h,
    )
    ev = _events(r)
    assert ev[0][1]["triage"]["crisis"] is True
    answer = "".join(d["text"] for k, d in ev if k == "delta")
    assert "115" in answer and load_helplines()["lines"][0]["phone"] in answer
    assert ev[-1][0] == "done" and ev[-1][1]["flags"] == []
    run = db.scalar(select(AiRun).where(AiRun.trigger == "chat_advising"))
    assert run.model == "safety-reply" and run.input["triage"]["crisis"] is True


def test_admission_chat_crisis_and_topic(client, db, monkeypatch):
    monkeypatch.setattr("app.modules.admissions.chat.get_stream_client", lambda *a, **k: _Boom())
    ev = _events(client.post("/admissions/chat", json={"message": "thi trượt em muốn chết"}))
    assert ev[0][1]["triage"]["crisis"] is True
    assert "115" in "".join(d["text"] for k, d in ev if k == "delta")


# --- Nhờ cán bộ hỗ trợ -------------------------------------------------------------------------


def test_student_request_is_classified_and_staff_handles_it(client, db):
    h = _login(client, SV)
    body = {
        "question": "Em bị cảnh báo học tập lần 2, muốn xin bảo lưu",
        "note": "Gọi giúp em sau 17h",
        "transcript": [
            {"role": "learner", "content": "Em bị cảnh báo lần 2"},
            {"role": "assistant", "content": "Bạn xem mục cảnh báo..."},
        ],
    }
    r = client.post("/support/requests", json=body, headers=h)
    assert r.status_code == 201
    got = r.json()
    assert (got["topic"], got["topic_label"], got["status"], got["crisis"]) == (
        "hoc_vu",
        "Học vụ",
        "new",
        False,
    )
    assert [x["id"] for x in client.get("/support/requests/mine", headers=h).json()] == [got["id"]]

    # sinh viên không xem/sửa được danh sách của cán bộ
    assert client.get("/support/requests", headers=h).status_code == 403
    assert client.patch(f"/support/requests/{got['id']}", json={}, headers=h).status_code == 403

    g = _staff(client, db)
    rows = client.get("/support/requests", headers=g).json()
    assert rows[0]["requester"] == "Sinh viên (sv@test.com)"
    assert rows[0]["transcript"][0]["content"] == "Em bị cảnh báo lần 2"
    r = client.patch(
        f"/support/requests/{got['id']}",
        json={"status": "in_progress", "staff_note": "Đã hẹn gặp thứ Hai"},
        headers=g,
    )
    assert r.json()["status"] == "in_progress" and r.json()["handled_by_name"] == "Cô Lan"
    mine = client.get("/support/requests/mine", headers=h).json()[0]
    assert mine["staff_note"] == "Đã hẹn gặp thứ Hai"
    assert client.get("/support/requests", params={"status": "new"}, headers=g).json() == []


def test_crisis_in_earlier_chat_marks_request_and_goes_first(client, db):
    h = _login(client, SV)
    client.post("/support/requests", json={"question": "Xin hỏi về học phí"}, headers=h)
    client.post(
        "/support/requests",
        json={
            "question": "Em cần nói chuyện với ai đó",
            "transcript": [{"role": "learner", "content": "em muốn chết"}],
        },
        headers=h,
    )
    rows = client.get("/support/requests", headers=_staff(client, db)).json()
    assert [(x["crisis"], x["topic"]) for x in rows] == [(True, "tam_ly"), (False, "tai_chinh")]


def test_public_request_needs_contact_and_is_throttled(client, db):
    assert client.post("/support/public", json={"question": "Em hỏi"}).status_code == 422
    body = {"name": "Minh", "contact": "0900000000", "question": "Em muốn hỏi xét học bạ"}
    r = client.post("/support/public", json=body)
    assert r.status_code == 201 and r.json()["topic"] == "tuyen_sinh"
    req = db.scalar(select(SupportRequest))
    assert req.user_id is None and req.source == "admission" and req.contact == "0900000000"
    for _ in range(service.PUBLIC_LIMIT - 1):
        assert client.post("/support/public", json=body).status_code == 201
    assert client.post("/support/public", json=body).status_code == 429


def test_public_request_with_score_is_admission_not_academic(client):
    body = {"name": "Minh", "contact": "0900000000", "question": "Em được 24 điểm A01, chọn CNPM?"}
    r = client.post("/support/public", json=body)
    assert r.status_code == 201 and r.json()["topic"] == "tuyen_sinh"


# --- Nguồn ghi bằng chữ ------------------------------------------------------------------------


def test_tidy_citations_maps_or_drops_label_citations():
    from app.modules.tutor.service import tidy_citations

    labels = ["Quy chế mẫu › Cảnh báo học tập", "Học phí › Vay vốn"]
    assert tidy_citations("GPA lên 3.00 [gợi ý cải thiện], vẫn Khá.", labels) == (
        "GPA lên 3.00, vẫn Khá."
    )
    assert tidy_citations("Theo [tài liệu 2] và [Vay vốn].", labels) == "Theo [2] và [2]."
    assert tidy_citations("Bị cảnh báo [Cảnh báo học tập].", labels) == "Bị cảnh báo [1]."
    for keep in ["- [ ] việc", "[link](http://a)", "arr[i] = 1", "xem [1, 2]", "`a[0]`", "[1]"]:
        assert tidy_citations(keep, labels) == keep


def test_advising_done_event_sends_tidied_text(client, monkeypatch):
    from app.modules.ai.client import FakeClient

    reply = "GPA của bạn là 0.00 [hồ sơ người học] nhé."
    monkeypatch.setattr(
        "app.modules.tutor.service.get_stream_client",
        lambda *a, **k: FakeClient(replies=[reply]),
    )
    h = _login(client, SV)
    r = client.post("/tutor/chat", json={"scope": "advising", "message": "GPA?"}, headers=h)
    done = _events(r)[-1][1]
    assert done["text"] == "GPA của bạn là 0.00 nhé."
    hist = client.get("/tutor/messages", params={"scope": "advising"}, headers=h).json()
    assert hist["messages"][-1]["content"] == "GPA của bạn là 0.00 nhé."


def test_staff_sees_student_academic_profile(client, db):
    h = _login(client, SV)
    for code, term, score in (("MAT101", 1, 7.0), ("COS120", 2, 3.0)):
        r = client.post(
            "/advising/grades",
            json={"subject_code": code, "term": term, "score10": score},
            headers=h,
        )
        assert r.status_code == 201
    req = client.post("/support/requests", json={"question": "Em nợ COS120"}, headers=h).json()
    url = f"/support/requests/{req['id']}/profile"
    assert client.get(url, headers=h).status_code == 403  # sinh viên không gọi được

    g = _staff(client, db)
    got = client.get(url, headers=g).json()
    assert got["student"] == "Sinh viên (sv@test.com)" and got["has_grades"] is True
    # cùng số với trang Tư vấn học vụ của chính sinh viên
    assert got["summary"] == client.get("/advising/summary", headers=h).json()
    assert got["finance"] == client.get("/advising/finance", headers=h).json()
    assert [d["code"] for d in got["summary"]["debts"]] == ["COS120"]


def test_profile_without_grades_or_for_guest(client, db):
    h = _login(client, SV)
    req = client.post("/support/requests", json={"question": "Em hỏi chút"}, headers=h).json()
    pub = client.post(
        "/support/public",
        json={"name": "Thí sinh", "contact": "0911222333", "question": "Ngành CNPM xét khối nào?"},
    ).json()
    g = _staff(client, db)
    got = client.get(f"/support/requests/{req['id']}/profile", headers=g).json()
    assert (got["has_grades"], got["summary"], got["finance"]) == (False, None, None)
    assert client.get(f"/support/requests/{pub['id']}/profile", headers=g).status_code == 404
    assert client.get("/support/requests/999999/profile", headers=g).status_code == 404
