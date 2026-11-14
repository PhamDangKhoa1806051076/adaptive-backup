from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import InvalidTokenError, decode_access_token
from app.models.user import User

oauth2 = OAuth2PasswordBearer(tokenUrl="/auth/login")


def get_current_user(
    token: Annotated[str, Depends(oauth2)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    """Resolve and validate the authenticated active user from the bearer token."""
    err = HTTPException(
        status.HTTP_401_UNAUTHORIZED,
        "Token không hợp lệ",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        user_id = int(decode_access_token(token)["sub"])
    except (InvalidTokenError, KeyError, TypeError, ValueError):
        raise err from None

    user = db.get(User, user_id)
    if not user or not user.is_active:
        raise err
    return user
