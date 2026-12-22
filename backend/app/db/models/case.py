from __future__ import annotations

import uuid
from typing import TYPE_CHECKING

from sqlalchemy import Enum, ForeignKey, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.db.enums import CaseStatus

if TYPE_CHECKING:
    from app.db.models.audit_log import AuditLog
    from app.db.models.contradiction import Contradiction
    from app.db.models.evidence_claim import EvidenceClaim
    from app.db.models.evidence_item import EvidenceItem
    from app.db.models.human_review import HumanReview
    from app.db.models.requirement import Requirement
    from app.db.models.user import User


class Case(TimestampMixin, Base):
    """Incident or verification workspace grouping evidence, requirements, and audits."""

    __tablename__ = "cases"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    case_code: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        index=True,
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[CaseStatus] = mapped_column(
        Enum(
            CaseStatus,
            native_enum=False,
            length=32,
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        default=CaseStatus.OPEN,
        index=True,
        nullable=False,
    )
    created_by_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
        nullable=False,
    )

    created_by: Mapped[User] = relationship(
        back_populates="created_cases",
        foreign_keys=[created_by_id],
    )
    evidence_items: Mapped[list[EvidenceItem]] = relationship(
        back_populates="case",
        foreign_keys="EvidenceItem.case_id",
    )
    requirements: Mapped[list[Requirement]] = relationship(
        back_populates="case",
        foreign_keys="Requirement.case_id",
    )
    audit_logs: Mapped[list[AuditLog]] = relationship(
        back_populates="case",
        foreign_keys="AuditLog.case_id",
    )
    claims: Mapped[list[EvidenceClaim]] = relationship(
        back_populates="case",
        foreign_keys="EvidenceClaim.case_id",
    )
    contradictions: Mapped[list[Contradiction]] = relationship(
        back_populates="case",
        foreign_keys="Contradiction.case_id",
    )
    human_reviews: Mapped[list[HumanReview]] = relationship(
        back_populates="case",
        foreign_keys="HumanReview.case_id",
    )
