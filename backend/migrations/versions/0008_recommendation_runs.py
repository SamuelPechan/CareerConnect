"""Persist recommendation runs so revisits do not spend provider tokens.

Revision ID: 0008_recommendation_runs
Revises: 0007_password_reset_tokens
Create Date: 2026-12-01
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "0008_recommendation_runs"
down_revision: str | None = "0007_password_reset_tokens"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    uuid_type = postgresql.UUID(as_uuid=True)
    op.create_table(
        "recommendation_runs",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("user_id", uuid_type, nullable=False),
        sa.Column("opportunity_id", uuid_type, nullable=False),
        sa.Column("run_number", sa.Integer(), nullable=False),
        sa.Column("recommendations", postgresql.JSONB(), nullable=False),
        sa.Column("provider_note", sa.Text(), nullable=False),
        sa.Column("can_find_more", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["opportunity_id"], ["job_opportunities.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "opportunity_id", "run_number"),
    )
    op.create_index(
        "ix_recommendation_runs_user_opportunity",
        "recommendation_runs",
        ["user_id", "opportunity_id", "run_number"],
    )


def downgrade() -> None:
    op.drop_index("ix_recommendation_runs_user_opportunity", table_name="recommendation_runs")
    op.drop_table("recommendation_runs")
