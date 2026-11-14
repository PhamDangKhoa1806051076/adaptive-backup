from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import get_current_user
from app.core.security import create_access_token
from app.models.user import User
from app.modules.auth import service
from app.modules.auth.schemas import RegisterIn, TokenOut, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])
DB = Annotated[Session, Depends(get_db)]

_EMAIL_IN_USE_DETAIL = "Email đã được dùng"


@router.post("/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def register(data: RegisterIn, db: DB):
    """Register a new learner account."""
    if service.get_by_email(db, data.email):
        raise HTTPException(status.HTTP_409_CONFLICT, _EMAIL_IN_USE_DETAIL)
    try:
        return service.register(db, data.email, data.password, data.full_name)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, _EMAIL_IN_USE_DETAIL) from None


@router.post("/login", response_model=TokenOut)
def login(form: Annotated[OAuth2PasswordRequestForm, Depends()], db: DB):
    """Authenticate email/password credentials and return an access token."""
    user = service.authenticate(db, form.username, form.password)
    if not user:
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            "Sai email hoặc mật khẩu",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return TokenOut(access_token=create_access_token(str(user.id)))


@router.get("/me", response_model=UserOut)
def me(user: Annotated[User, Depends(get_current_user)]):
    """Return the authenticated user's profile."""
    return user
