U = {"email": "a@test.com", "password": "matkhau123", "full_name": "A"}


def login(client, pw="matkhau123"):
    return client.post("/auth/login", data={"username": U["email"], "password": pw})


def test_register_ok(client):
    r = client.post("/auth/register", json=U)
    assert r.status_code == 201
    assert "password_hash" not in r.json()


def test_register_duplicate(client):
    client.post("/auth/register", json=U)
    assert client.post("/auth/register", json=U).status_code == 409


def test_login_wrong_password(client):
    client.post("/auth/register", json=U)
    assert login(client, "sai").status_code == 401


def test_me(client):
    client.post("/auth/register", json=U)
    token = login(client).json()["access_token"]
    r = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200 and r.json()["email"] == U["email"]


def test_me_no_token(client):
    assert client.get("/auth/me").status_code == 401


def test_register_password_needs_digit(client):
    r = client.post("/auth/register", json={**U, "password": "khongcoso"})
    assert r.status_code == 422
