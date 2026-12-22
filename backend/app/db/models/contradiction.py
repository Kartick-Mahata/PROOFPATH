from __future__ import annotations

import uuid
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    Enum,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.db.enums import ContradictionSeverity, ContradictionStatus, ContradictionType

if TYPE_CHECKING:
    from app.db.models.case import Case
    from app.db.models.evidence_claim import EvidenceClaim
    from app.db.models.human_review import HumanReview


class Contradiction(TimestampMixin, Base):
    """Detected cross-evidence conflict between two canonicalized EvidenceClaims."""

    __tablename__ = "contradictions"
    __table_args__ = (
        CheckConstraint("claim_a_id < claim_b_id", name="canonical_claim_order"),
        UniqueConstraint(
            "case_id",
            "claim_a_id",
            "claim_b_id",
            name="uq_contradictions_case_pair",
        ),
        Index("ix_contradictions_case_status", "case_id", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    case_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("cases.id", ondelete="RESTRICT"),
        index=True,
        nullable=False,
    )
    claim_a_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("evidence_claims.id", ondelete="RESTRICT"),
        index=True,
        nullable=False,
    )
    claim_b_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("evidence_claims.id", ondelete="RESTRICT"),
        index=True,
        nullable=False,
    )
    contradiction_type: Mapped[ContradictionType] = mapped_column(
        Enum(
            ContradictionType,
            native_enum=False,
            length=32,
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        index=True,
        nullable=False,
    )
    severity: Mapped[ContradictionSeverity] = mapped_column(
        Enum(
            ContradictionSeverity,
            native_enum=False,
            length=16,
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        index=True,
        nullable=False,
    )
    status: Mapped[ContradictionStatus] = mapped_column(
        Enum(
            ContradictionStatus,
            native_enum=False,
            length=32,
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        default=ContradictionStatus.OPEN,
        index=True,
        nullable=False,
    )
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    details: Mapped[dict[str, Any]] = mapped_column(
        JSON,
        default=dict,
        nullable=False,
    )
    detector_name: Mapped[str] = mapped_column(String(100), nullable=False)

    case: Mapped[Case] = relationship(
        back_populates="contradictions",
        foreign_keys=[case_id],
    )
    claim_a: Mapped[EvidenceClaim] = relationship(
        back_populates="contradictions_as_a",
        foreign_keys=[claim_a_id],
    )
    claim_b: Mapped[EvidenceClaim] = relationship(
        back_populates="contradictions_as_b",
        foreign_keys=[claim_b_id],
    )
    reviews: Mapped[list[HumanReview]] = relationship(
        back_populates="contradiction",
        foreign_keys="HumanReview.contradiction_id",
    )
