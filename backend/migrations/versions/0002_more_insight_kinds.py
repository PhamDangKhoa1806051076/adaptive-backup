"""Thêm 3 loại nhận định hành vi: xao nhãng, chậm, nghỉ học lâu

Revision ID: 0002_more_insight_kinds
Revises: 0001_v2_base
Create Date: 2026-11-22 01:30:00

"""

from collections.abc import Sequence

from alembic import op

revision: str = "0002_more_insight_kinds"
down_revision: str | Sequence[str] | None = "0001_v2_base"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD = ("cramming", "rushing", "guessing", "abandoning", "skipping_video", "irregular", "other")
NEW = OLD[:-1] + ("distracted", "slow_pace", "inactive", "other")


def _set(kinds: tuple[str, ...]) -> None:
    listed = ", ".join(f"'{k}'" for k in kinds)
    op.drop_constraint("ck_behavior_insights_kind", "behavior_insights", type_="check")
    op.create_check_constraint(
        "ck_behavior_insights_kind", "behavior_insights", f"kind IN ({listed})"
    )


def upgrade() -> None:
    _set(NEW)


def downgrade() -> None:
    op.execute(
        "UPDATE behavior_insights SET kind = 'other' "
        "WHERE kind IN ('distracted', 'slow_pace', 'inactive')"
    )
    _set(OLD)
