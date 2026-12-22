from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, DateTime, Enum, ForeignKey, Index, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, utc_now
from app.db.enums import ReviewDecision

if TYPE_CHECKING:
    from app.db.models.case import Case
    from app.db.models.contradiction import Contradiction
    from app.db.models.requirement import Requirement
    from app.db.models.user import User


class HumanReview(Base):
    """Append-only human governance review and decision record for a case."""

    __tablename__ = "human_reviews"
    __table_args__ = (
        CheckConstraint("length(trim(rationale)) > 0", name="non_empty_rationale"),
        Index("ix_human_reviews_case_created", "case_id", "created_at"),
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
    contradiction_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("contradictions.id", ondelete="RESTRICT"),
        index=True,
        nullable=True,
    )
    requirement_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("requirements.id", ondelete="RESTRICT"),
        index=True,
        nullable=True,
    )
    reviewer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
        nullable=False,
    )
    decision: Mapped[ReviewDecision] = mapped_column(
        Enum(
            ReviewDecision,
            native_enum=False,
            length=32,
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        index=True,
        nullable=False,
    )
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        index=True,
        nullable=False,
    )

    case: Mapped[Case] = relationship(
        back_populates="human_reviews",
        foreign_keys=[case_id],
    )
    contradiction: Mapped[Contradiction | None] = relationship(
        back_populates="reviews",
        foreign_keys=[contradiction_id],
    )
    requirement: Mapped[Requirement | None] = relationship(
        foreign_keys=[requirement_id],
    )
    reviewer: Mapped[User] = relationship(
        back_populates="human_reviews",
        foreign_keys=[reviewer_id],
    )
