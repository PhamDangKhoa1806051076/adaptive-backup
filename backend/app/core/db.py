from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.core.config import settings

# Phiên Postgres luôn ở UTC để thời gian đọc từ DB có cùng múi giờ với datetime.now(UTC)
CONNECT_ARGS = {"options": "-c timezone=UTC"}

engine = create_engine(settings.DATABASE_URL, pool_pre_ping=True, connect_args=CONNECT_ARGS)
SessionLocal = sessionmaker(bind=engine, autoflush=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
