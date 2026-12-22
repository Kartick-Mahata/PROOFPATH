"""Add evidence_claims table for structured extracted claims and provenance.

Revision ID: 0002_add_evidence_claims
Revises: 0001_initial_core
Create Date: 2026-12-21
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0002_add_evidence_claims"
down_revision: str | Sequence[str] | None = "0001_initial_core"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "evidence_claims",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("case_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("evidence_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column(
            "claim_type",
            sa.Enum(
                "measurement",
                "timestamp",
                "status",
                "entity",
                "statement",
                "observation",
                name="claimtype",
                native_enum=False,
                length=32,
            ),
            nullable=False,
        ),
        sa.Column("subject", sa.String(length=255), nullable=False),
        sa.Column("predicate", sa.String(length=128), nullable=False),
        sa.Column("value", sa.String(length=512), nullable=False),
        sa.Column("unit", sa.String(length=64), nullable=True),
        sa.Column("confidence", sa.Float(), nullable=False),
        sa.Column("source_excerpt", sa.Text(), nullable=False),
        sa.Column("source_location", sa.JSON(), nullable=False),
        sa.Column("extractor_name", sa.String(length=100), nullable=False),
        sa.Column("extractor_mode", sa.String(length=32), nullable=False),
        sa.Column("created_by_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "confidence >= 0.0 AND confidence <= 1.0",
            name=op.f("ck_evidence_claims_confidence_range"),
        ),
        sa.ForeignKeyConstraint(
            ["case_id"],
            ["cases.id"],
            name=op.f("fk_evidence_claims_case_id_cases"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["created_by_id"],
            ["users.id"],
            name=op.f("fk_evidence_claims_created_by_id_users"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["evidence_id"],
            ["evidence_items.id"],
            name=op.f("fk_evidence_claims_evidence_id_evidence_items"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_evidence_claims")),
    )
    op.create_index(
        "ix_evidence_claims_case_evidence",
        "evidence_claims",
        ["case_id", "evidence_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_evidence_claims_case_id"),
        "evidence_claims",
        ["case_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_evidence_claims_claim_type"),
        "evidence_claims",
        ["claim_type"],
        unique=False,
    )
    op.create_index(
        op.f("ix_evidence_claims_created_at"),
        "evidence_claims",
        ["created_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_evidence_claims_created_by_id"),
        "evidence_claims",
        ["created_by_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_evidence_claims_evidence_id"),
        "evidence_claims",
        ["evidence_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_evidence_claims_extractor_mode"),
        "evidence_claims",
        ["extractor_mode"],
        unique=False,
    )
    op.create_index(
        op.f("ix_evidence_claims_predicate"),
        "evidence_claims",
        ["predicate"],
        unique=False,
    )
    op.create_index(
        op.f("ix_evidence_claims_subject"),
        "evidence_claims",
        ["subject"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_evidence_claims_subject"), table_name="evidence_claims")
    op.drop_index(op.f("ix_evidence_claims_predicate"), table_name="evidence_claims")
    op.drop_index(
        op.f("ix_evidence_claims_extractor_mode"), table_name="evidence_claims"
    )
    op.drop_index(
        op.f("ix_evidence_claims_evidence_id"), table_name="evidence_claims"
    )
    op.drop_index(
        op.f("ix_evidence_claims_created_by_id"), table_name="evidence_claims"
    )
    op.drop_index(
        op.f("ix_evidence_claims_created_at"), table_name="evidence_claims"
    )
    op.drop_index(
        op.f("ix_evidence_claims_claim_type"), table_name="evidence_claims"
    )
    op.drop_index(op.f("ix_evidence_claims_case_id"), table_name="evidence_claims")
    op.drop_index("ix_evidence_claims_case_evidence", table_name="evidence_claims")
    op.drop_table("evidence_claims")
