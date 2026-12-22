from __future__ import annotations

import uuid
from typing import TYPE_CHECKING

from sqlalchemy import Enum, ForeignKey, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.db.enums import EvidenceModality, RequirementPriority, RequirementStatus

if TYPE_CHECKING:
    from app.db.models.case import Case
    from app.db.models.evidence_item import EvidenceItem
    from app.db.models.user import User


class Requirement(TimestampMixin, Base):
    """Evidence checklist item or verification requirement scoped to a case."""

    __tablename__ = "requirements"
    __table_args__ = (
        UniqueConstraint(
            "case_id",
            "requirement_code",
            name="uq_requirements_case_code",
        ),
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
    requirement_code: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    expected_modality: Mapped[EvidenceModality | None] = mapped_column(
        Enum(
            EvidenceModality,
            native_enum=False,
            length=32,
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        nullable=True,
    )
    priority: Mapped[RequirementPriority] = mapped_column(
        Enum(
            RequirementPriority,
            native_enum=False,
            length=32,
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        default=RequirementPriority.MEDIUM,
        index=True,
        nullable=False,
    )
    status: Mapped[RequirementStatus] = mapped_column(
        Enum(
            RequirementStatus,
            native_enum=False,
            length=32,
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        default=RequirementStatus.MISSING,
        index=True,
        nullable=False,
    )
    satisfied_by_evidence_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("evidence_items.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    rationale: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
        nullable=False,
    )

    case: Mapped[Case] = relationship(
        back_populates="requirements",
        foreign_keys=[case_id],
    )
    satisfied_by_evidence: Mapped[EvidenceItem | None] = relationship(
        back_populates="satisfied_requirements",
        foreign_keys=[satisfied_by_evidence_id],
    )
    created_by: Mapped[User] = relationship(
        back_populates="created_requirements",
        foreign_keys=[created_by_id],
    )
