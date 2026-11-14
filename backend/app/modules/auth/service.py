from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password, verify_password
from app.models.user import User


def get_by_email(db: Session, email: str) -> User | None:
    """Return the user matching the normalized email address, if any."""
    stmt = select(User).where(User.email == email.strip().lower())
    return db.scalar(stmt)


def register(db: Session, email: str, password: str, full_name: str) -> User:
    """Create and persist a new user with a normalized email and hashed password."""
    user = User(
        email=email.strip().lower(),
        password_hash=hash_password(password),
        full_name=full_name.strip(),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def authenticate(db: Session, email: str, password: str) -> User | None:
    """Verify credentials and return the active user, or None on failure."""
    user = get_by_email(db, email)
    if not user or not user.is_active or not verify_password(password, user.password_hash):
        return None
    return user
