"""Xoá sạch database (mọi bảng, kể cả tài khoản), tạo lại bảng theo migration rồi nạp dữ liệu.

Chạy từ thư mục backend/:

    python -m scripts.reset_db --yes

Dùng cho môi trường phát triển: xoá mọi bảng và kiểu enum trong schema public của database
ở DATABASE_URL (gồm cả bảng alembic_version của các migration cũ), chạy alembic upgrade head,
rồi chạy scripts.seed. Không hoàn tác được.
"""

import argparse
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import make_url

from app.core.config import settings
from app.core.db import SessionLocal, engine
from scripts import seed

BACKEND_DIR = Path(__file__).resolve().parents[1]


def drop_everything() -> list[str]:
    """Xoá mọi bảng, view và kiểu enum trong schema public. Trả về tên các bảng đã xoá."""
    with engine.begin() as conn:
        tables = conn.scalars(
            text("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")
        ).all()
        views = conn.scalars(
            text("SELECT viewname FROM pg_views WHERE schemaname = 'public' ORDER BY 1")
        ).all()
        enums = conn.scalars(
            text(
                "SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace "
                "WHERE n.nspname = 'public' AND t.typtype = 'e' ORDER BY 1"
            )
        ).all()
        for name in views:
            conn.execute(text(f'DROP VIEW IF EXISTS public."{name}" CASCADE'))
        for name in tables:
            conn.execute(text(f'DROP TABLE IF EXISTS public."{name}" CASCADE'))
        for name in enums:
            conn.execute(text(f'DROP TYPE IF EXISTS public."{name}" CASCADE'))
    return list(tables)


def migrate() -> None:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    command.upgrade(cfg, "head")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--yes", action="store_true", help="xác nhận xoá sạch database")
    parser.add_argument("--no-demo-users", action="store_true", help="không tạo tài khoản mẫu")
    args = parser.parse_args()

    url = make_url(settings.DATABASE_URL)
    target = f"{url.database} trên {url.host or 'localhost'}"
    if not args.yes:
        raise SystemExit(f"Lệnh này xoá sạch database {target}. Chạy lại kèm --yes để xác nhận.")

    dropped = drop_everything()
    print(f"Đã xoá {len(dropped)} bảng trong database {target}.")
    migrate()
    print("Đã tạo bảng theo migration mới nhất.")
    with SessionLocal() as db:
        seed.seed(db, demo_users=not args.no_demo_users)
        print("Đã nạp:")
        print(seed.summary(db))
    if not args.no_demo_users:
        print("Tài khoản mẫu:")
        for u in seed.DEMO_USERS:
            print(f"  {u['role']}: {u['email']} / {u['password']}")


if __name__ == "__main__":
    main()
