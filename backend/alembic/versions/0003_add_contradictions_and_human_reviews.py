"""Add contradictions and human_reviews tables for conflict tracking and governance.

Revision ID: 0003_add_contradictions_and_reviews
Revises: 0002_add_evidence_claims
Create Date: 2026-12-21
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0003_add_contradictions_and_reviews"
down_revision: str | Sequence[str] | None = "0002_add_evidence_claims"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "contradictions",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("case_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("claim_a_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("claim_b_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column(
            "contradiction_type",
            sa.Enum(
                "numeric_mismatch",
                "timestamp_mismatch",
                "status_conflict",
                "categorical_conflict",
                name="contradictiontype",
                native_enum=False,
                length=32,
            ),
            nullable=False,
        ),
        sa.Column(
            "severity",
            sa.Enum(
                "low",
                "medium",
                "high",
                "critical",
                name="contradictionseverity",
                native_enum=False,
                length=16,
            ),
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.Enum(
                "open",
                "resolved",
                "dismissed",
                "requires_corroboration",
                name="contradictionstatus",
                native_enum=False,
                length=32,
            ),
            nullable=False,
        ),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("detector_name", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "claim_a_id < claim_b_id",
            name=op.f("ck_contradictions_canonical_claim_order"),
        ),
        sa.ForeignKeyConstraint(
            ["case_id"],
            ["cases.id"],
            name=op.f("fk_contradictions_case_id_cases"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["claim_a_id"],
            ["evidence_claims.id"],
            name=op.f("fk_contradictions_claim_a_id_evidence_claims"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["claim_b_id"],
            ["evidence_claims.id"],
            name=op.f("fk_contradictions_claim_b_id_evidence_claims"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_contradictions")),
        sa.UniqueConstraint(
            "case_id",
            "claim_a_id",
            "claim_b_id",
            name="uq_contradictions_case_pair",
        ),
    )
    op.create_index(
        op.f("ix_contradictions_case_id"),
        "contradictions",
        ["case_id"],
        unique=False,
    )
    op.create_index(
        "ix_contradictions_case_status",
        "contradictions",
        ["case_id", "status"],
        unique=False,
    )
    op.create_index(
        op.f("ix_contradictions_claim_a_id"),
        "contradictions",
        ["claim_a_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_contradictions_claim_b_id"),
        "contradictions",
        ["claim_b_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_contradictions_contradiction_type"),
        "contradictions",
        ["contradiction_type"],
        unique=False,
    )
    op.create_index(
        op.f("ix_contradictions_severity"),
        "contradictions",
        ["severity"],
        unique=False,
    )
    op.create_index(
        op.f("ix_contradictions_status"),
        "contradictions",
        ["status"],
        unique=False,
    )

    op.create_table(
        "human_reviews",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("case_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("contradiction_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("requirement_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("reviewer_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column(
            "decision",
            sa.Enum(
                "approve_case",
                "request_more_evidence",
                "resolve_contradiction",
                "dismiss_contradiction",
                "mark_requires_corroboration",
                "escalate_case",
                name="reviewdecision",
                native_enum=False,
                length=32,
            ),
            nullable=False,
        ),
        sa.Column("rationale", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "length(trim(rationale)) > 0",
            name=op.f("ck_human_reviews_non_empty_rationale"),
        ),
        sa.ForeignKeyConstraint(
            ["case_id"],
            ["cases.id"],
            name=op.f("fk_human_reviews_case_id_cases"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["contradiction_id"],
            ["contradictions.id"],
            name=op.f("fk_human_reviews_contradiction_id_contradictions"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["requirement_id"],
            ["requirements.id"],
            name=op.f("fk_human_reviews_requirement_id_requirements"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["reviewer_id"],
            ["users.id"],
            name=op.f("fk_human_reviews_reviewer_id_users"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_human_reviews")),
    )
    op.create_index(
        "ix_human_reviews_case_created",
        "human_reviews",
        ["case_id", "created_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_human_reviews_case_id"),
        "human_reviews",
        ["case_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_human_reviews_contradiction_id"),
        "human_reviews",
        ["contradiction_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_human_reviews_created_at"),
        "human_reviews",
        ["created_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_human_reviews_decision"),
        "human_reviews",
        ["decision"],
        unique=False,
    )
    op.create_index(
        op.f("ix_human_reviews_requirement_id"),
        "human_reviews",
        ["requirement_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_human_reviews_reviewer_id"),
        "human_reviews",
        ["reviewer_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_human_reviews_reviewer_id"), table_name="human_reviews")
    op.drop_index(op.f("ix_human_reviews_requirement_id"), table_name="human_reviews")
    op.drop_index(op.f("ix_human_reviews_decision"), table_name="human_reviews")
    op.drop_index(op.f("ix_human_reviews_created_at"), table_name="human_reviews")
    op.drop_index(op.f("ix_human_reviews_contradiction_id"), table_name="human_reviews")
    op.drop_index(op.f("ix_human_reviews_case_id"), table_name="human_reviews")
    op.drop_index("ix_human_reviews_case_created", table_name="human_reviews")
    op.drop_table("human_reviews")

    op.drop_index(op.f("ix_contradictions_status"), table_name="contradictions")
    op.drop_index(op.f("ix_contradictions_severity"), table_name="contradictions")
    op.drop_index(op.f("ix_contradictions_contradiction_type"), table_name="contradictions")
    op.drop_index(op.f("ix_contradictions_claim_b_id"), table_name="contradictions")
    op.drop_index(op.f("ix_contradictions_claim_a_id"), table_name="contradictions")
    op.drop_index("ix_contradictions_case_status", table_name="contradictions")
    op.drop_index(op.f("ix_contradictions_case_id"), table_name="contradictions")
    op.drop_table("contradictions")
