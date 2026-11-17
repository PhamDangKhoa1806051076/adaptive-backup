from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.core.config import settings

# Phiên Postgres luôn ở UTC để thời gian đọc từ DB có cùng múi giờ với datetime.now(UTC)
is_sqlite = settings.DATABASE_URL.startswith("sqlite")
CONNECT_ARGS = {"check_same_thread": False} if is_sqlite else {"options": "-c timezone=UTC"}

engine = create_engine(
    settings.DATABASE_URL,
    pool_pre_ping=not is_sqlite,
    connect_args=CONNECT_ARGS,
)
SessionLocal = sessionmaker(bind=engine, autoflush=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
