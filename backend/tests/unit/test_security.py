from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app.core.config import settings
from app.core.security import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    ACCESS_TOKEN_TYPE,
    ALGORITHM,
    InvalidTokenError,
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)

TEST_JWT_SECRET = "test-secret-key-with-at-least-32-bytes!"


@pytest.fixture()
def jwt_secret(monkeypatch):
    monkeypatch.setattr(settings, "JWT_SECRET", TEST_JWT_SECRET)
    return TEST_JWT_SECRET


@pytest.fixture(scope="module")
def sample_hash():
    return hash_password("SecretPass123!")


def test_hash_password_uses_bcrypt_with_unique_salts():
    h1 = hash_password("SecretPass123!")
    h2 = hash_password("SecretPass123!")

    assert h1.startswith("$2b$")
    assert h1 != "SecretPass123!"
    assert h1 != h2
    assert verify_password("SecretPass123!", h1) is True
    assert verify_password("SecretPass123!", h2) is True


def test_verify_password_rejects_wrong_password(sample_hash):
    assert verify_password("WrongPass123!", sample_hash) is False
    assert verify_password("", sample_hash) is False


def test_password_unicode_within_72_bytes():
    pw = "mật_khẩu_tiếng_việt_🔐"
    assert len(pw.encode("utf-8")) <= 72
    hashed = hash_password(pw)

    assert verify_password(pw, hashed) is True
    assert verify_password(pw + "x", hashed) is False


def test_password_72_byte_boundary():
    pw_72 = "a" * 72
    hashed = hash_password(pw_72)

    assert verify_password(pw_72, hashed) is True
    assert verify_password(pw_72 + "b", hashed) is False

    with pytest.raises(ValueError, match="72"):
        hash_password("a" * 73)

    # 25 chars * 3 UTF-8 bytes = 75 bytes (> 72 bytes even though len(str) == 25)
    with pytest.raises(ValueError, match="72"):
        hash_password("ế" * 25)


@pytest.mark.parametrize(
    "bad_hash",
    [
        "",
        "not-a-bcrypt-hash",
        "$2b$99$" + "A" * 53,
        "$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQ$RdescudvJCsgt3ub+b+dWRWJTmaaJObG",
    ],
)
def test_verify_password_handles_malformed_or_unknown_hashes(bad_hash):
    assert verify_password("SecretPass123!", bad_hash) is False


def test_password_type_validation(sample_hash):
    with pytest.raises(TypeError):
        hash_password(None)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        verify_password(None, sample_hash)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        verify_password("SecretPass123!", None)  # type: ignore[arg-type]


def test_create_and_decode_access_token_with_int_subject(jwt_secret):
    token = create_access_token(42)
    payload = decode_access_token(token)

    assert payload["sub"] == "42"
    assert payload["type"] == ACCESS_TOKEN_TYPE
    assert payload["exp"] - payload["iat"] == ACCESS_TOKEN_EXPIRE_MINUTES * 60


def test_create_access_token_with_extra_claims_does_not_mutate_input(jwt_secret):
    claims = {"role": "learner"}
    token = create_access_token("user-1", expires_delta=timedelta(minutes=15), extra_claims=claims)
    payload = decode_access_token(token)

    assert claims == {"role": "learner"}
    assert payload["sub"] == "user-1"
    assert payload["role"] == "learner"
    assert payload["exp"] - payload["iat"] == 15 * 60


@pytest.mark.parametrize("delta", [timedelta(seconds=-1), timedelta(seconds=0)])
def test_decode_access_token_rejects_expired_token(jwt_secret, delta):
    token = create_access_token(1, expires_delta=delta)

    with pytest.raises(InvalidTokenError):
        decode_access_token(token)
    with pytest.raises(jwt.ExpiredSignatureError):
        decode_access_token(token)


def test_decode_access_token_rejects_wrong_secret(jwt_secret, monkeypatch):
    token = create_access_token(1)
    monkeypatch.setattr(settings, "JWT_SECRET", "another-different-secret-key-32bytes!")

    with pytest.raises(InvalidTokenError):
        decode_access_token(token)


def test_decode_access_token_rejects_tampered_token(jwt_secret):
    token = create_access_token(1)
    header, body, sig = token.split(".")
    tampered_sig = ("A" if sig[0] != "A" else "B") + sig[1:]

    with pytest.raises(InvalidTokenError):
        decode_access_token(f"{header}.{body}.{tampered_sig}")


def test_decode_access_token_rejects_disallowed_algorithms(jwt_secret):
    exp = datetime.now(UTC) + timedelta(minutes=10)
    none_token = jwt.encode({"sub": "1", "type": "access", "exp": exp}, "", algorithm="none")
    hs512_token = jwt.encode(
        {"sub": "1", "type": "access", "exp": exp},
        jwt_secret * 2,
        algorithm="HS512",
    )

    with pytest.raises(InvalidTokenError):
        decode_access_token(none_token)
    with pytest.raises(InvalidTokenError):
        decode_access_token(hs512_token)


@pytest.mark.parametrize(
    "raw_payload",
    [
        {"type": "access", "exp": datetime.now(UTC) + timedelta(minutes=5)},
        {"sub": "1", "type": "access"},
        {"sub": "   ", "type": "access", "exp": datetime.now(UTC) + timedelta(minutes=5)},
        {"sub": "1", "exp": datetime.now(UTC) + timedelta(minutes=5)},
        {"sub": "1", "type": "refresh", "exp": datetime.now(UTC) + timedelta(minutes=5)},
    ],
)
def test_decode_access_token_rejects_invalid_claims(jwt_secret, raw_payload):
    token = jwt.encode(raw_payload, jwt_secret, algorithm=ALGORITHM)

    with pytest.raises(InvalidTokenError):
        decode_access_token(token)


@pytest.mark.parametrize("bad_token", ["", "   ", "not-a-jwt", "a.b", "a.b.c", None, 123])
def test_decode_access_token_rejects_malformed_tokens(jwt_secret, bad_token):
    with pytest.raises(InvalidTokenError):
        decode_access_token(bad_token)  # type: ignore[arg-type]


@pytest.mark.parametrize("bad_subject", ["", "   "])
def test_create_access_token_rejects_empty_subject(jwt_secret, bad_subject):
    with pytest.raises(ValueError):
        create_access_token(bad_subject)


@pytest.mark.parametrize("bad_subject", [True, False, None, 1.5])
def test_create_access_token_rejects_invalid_subject_type(jwt_secret, bad_subject):
    with pytest.raises(TypeError):
        create_access_token(bad_subject)  # type: ignore[arg-type]


@pytest.mark.parametrize("reserved_key", ["sub", "type", "iat", "exp"])
def test_create_access_token_rejects_reserved_extra_claims(jwt_secret, reserved_key):
    with pytest.raises(ValueError, match="reserved"):
        create_access_token(1, extra_claims={reserved_key: "override"})


def test_jwt_rejects_empty_secret(monkeypatch):
    monkeypatch.setattr(settings, "JWT_SECRET", "   ")

    with pytest.raises(ValueError, match="JWT_SECRET"):
        create_access_token(1)
    with pytest.raises(ValueError, match="JWT_SECRET"):
        decode_access_token("a.b.c")
