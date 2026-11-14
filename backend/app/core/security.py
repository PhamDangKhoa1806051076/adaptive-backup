from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from jwt.exceptions import InvalidTokenError
from pwdlib import PasswordHash
from pwdlib.exceptions import UnknownHashError
from pwdlib.hashers.bcrypt import BcryptHasher

from app.core.config import settings

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60
ACCESS_TOKEN_TYPE = "access"
_RESERVED_CLAIMS = frozenset({"sub", "type", "iat", "exp"})

password_hash = PasswordHash((BcryptHasher(),))

__all__ = [
    "ACCESS_TOKEN_EXPIRE_MINUTES",
    "ACCESS_TOKEN_TYPE",
    "ALGORITHM",
    "InvalidTokenError",
    "create_access_token",
    "decode_access_token",
    "hash_password",
    "password_hash",
    "verify_password",
]


def hash_password(password: str) -> str:
    """Hash a plain-text password using bcrypt (max 72 UTF-8 bytes)."""
    if not isinstance(password, str):
        raise TypeError("password must be a str")
    if len(password.encode("utf-8")) > 72:
        raise ValueError("password cannot be longer than 72 UTF-8 bytes")
    return password_hash.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plain-text password against a stored bcrypt hash."""
    if not isinstance(plain_password, str) or not isinstance(hashed_password, str):
        raise TypeError("plain_password and hashed_password must be str")
    if len(plain_password.encode("utf-8")) > 72:
        return False
    try:
        return password_hash.verify(plain_password, hashed_password)
    except (UnknownHashError, ValueError):
        return False


def _get_jwt_secret() -> str:
    if not settings.JWT_SECRET or not settings.JWT_SECRET.strip():
        raise ValueError("JWT_SECRET must be configured and non-empty")
    return settings.JWT_SECRET


def create_access_token(
    subject: str | int,
    expires_delta: timedelta | None = None,
    extra_claims: dict[str, Any] | None = None,
) -> str:
    """Create a signed HS256 JWT access token for the given subject."""
    if isinstance(subject, bool) or not isinstance(subject, str | int):
        raise TypeError("subject must be a str or int")
    sub = str(subject)
    if not sub.strip():
        raise ValueError("subject must not be empty")

    if extra_claims is not None:
        if not isinstance(extra_claims, dict):
            raise TypeError("extra_claims must be a dict")
        reserved = _RESERVED_CLAIMS & extra_claims.keys()
        if reserved:
            raise ValueError(f"extra_claims cannot override reserved claims: {sorted(reserved)}")

    now = datetime.now(UTC)
    delta = (
        expires_delta
        if expires_delta is not None
        else timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    payload: dict[str, Any] = dict(extra_claims) if extra_claims else {}
    payload.update(
        {
            "sub": sub,
            "type": ACCESS_TOKEN_TYPE,
            "iat": now,
            "exp": now + delta,
        }
    )
    return jwt.encode(payload, _get_jwt_secret(), algorithm=ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any]:
    """Decode and validate an HS256 access JWT and return its payload claims."""
    if not isinstance(token, str) or not token.strip():
        raise InvalidTokenError("Token must be a non-empty string")

    payload = jwt.decode(
        token,
        _get_jwt_secret(),
        algorithms=[ALGORITHM],
        options={"require": ["exp", "sub"]},
    )
    sub = payload.get("sub")
    if not isinstance(sub, str) or not sub.strip():
        raise InvalidTokenError("Token subject must be a non-empty string")
    if payload.get("type") != ACCESS_TOKEN_TYPE:
        raise InvalidTokenError("Invalid token type")
    return payload
