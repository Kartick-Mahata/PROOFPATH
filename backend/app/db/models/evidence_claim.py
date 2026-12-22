from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Index,
    String,
    Text,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, utc_now
from app.db.enums import ClaimType

if TYPE_CHECKING:
    from app.db.models.case import Case
    from app.db.models.contradiction import Contradiction
    from app.db.models.evidence_item import EvidenceItem
    from app.db.models.user import User


class EvidenceClaim(Base):
    """Immutable structured claim extracted from an evidence item with provenance."""

    __tablename__ = "evidence_claims"
    __table_args__ = (
        CheckConstraint(
            "confidence >= 0.0 AND confidence <= 1.0",
            name="confidence_range",
        ),
        Index("ix_evidence_claims_case_evidence", "case_id", "evidence_id"),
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
    evidence_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("evidence_items.id", ondelete="RESTRICT"),
        index=True,
        nullable=False,
    )
    claim_type: Mapped[ClaimType] = mapped_column(
        Enum(
            ClaimType,
            native_enum=False,
            length=32,
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        index=True,
        nullable=False,
    )
    subject: Mapped[str] = mapped_column(String(255), index=True, nullable=False)
    predicate: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    value: Mapped[str] = mapped_column(String(512), nullable=False)
    unit: Mapped[str | None] = mapped_column(String(64), nullable=True)
    confidence: Mapped[float] = mapped_column(Float, nullable=False)
    source_excerpt: Mapped[str] = mapped_column(Text, nullable=False)
    source_location: Mapped[dict[str, Any]] = mapped_column(
        JSON,
        default=dict,
        nullable=False,
    )
    extractor_name: Mapped[str] = mapped_column(String(100), nullable=False)
    extractor_mode: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        index=True,
        nullable=False,
    )

    case: Mapped[Case] = relationship(
        back_populates="claims",
        foreign_keys=[case_id],
    )
    evidence: Mapped[EvidenceItem] = relationship(
        back_populates="claims",
        foreign_keys=[evidence_id],
    )
    created_by: Mapped[User | None] = relationship(
        foreign_keys=[created_by_id],
    )
    contradictions_as_a: Mapped[list[Contradiction]] = relationship(
        back_populates="claim_a",
        foreign_keys="Contradiction.claim_a_id",
    )
    contradictions_as_b: Mapped[list[Contradiction]] = relationship(
        back_populates="claim_b",
        foreign_keys="Contradiction.claim_b_id",
    )
