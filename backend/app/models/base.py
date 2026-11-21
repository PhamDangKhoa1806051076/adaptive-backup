"""Tiện ích dùng chung cho các model.

Giá trị phân loại lưu dạng text + CHECK (không dùng enum của PostgreSQL): thêm hay bớt giá trị
chỉ cần sửa một ràng buộc trong migration nhỏ.
"""

from collections.abc import Iterable
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, func
from sqlalchemy.orm import Mapped, mapped_column


def check_in(column: str, values: Iterable[str], name: str, nullable: bool = False):
    """CHECK (column IN (...)); nullable=True cho phép NULL."""
    listed = ", ".join(f"'{v}'" for v in values)
    expr = f"{column} IN ({listed})"
    if nullable:
        expr = f"{column} IS NULL OR {expr}"
    return CheckConstraint(expr, name=name)


def created_at_column() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now())


def updated_at_column() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
