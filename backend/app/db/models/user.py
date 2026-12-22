from __future__ import annotations

import uuid
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, Enum, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.db.enums import UserRole

if TYPE_CHECKING:
    from app.db.models.audit_log import AuditLog
    from app.db.models.case import Case
    from app.db.models.evidence_item import EvidenceItem
    from app.db.models.human_review import HumanReview
    from app.db.models.requirement import Requirement


class User(TimestampMixin, Base):
    """Registered operator or system account for RBAC and audit attribution."""

    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    email: Mapped[str] = mapped_column(
        String(255),
        unique=True,
        index=True,
        nullable=False,
    )
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    role: Mapped[UserRole] = mapped_column(
        Enum(
            UserRole,
            native_enum=False,
            length=32,
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        default=UserRole.INVESTIGATOR,
        index=True,
        nullable=False,
    )
    hashed_password: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        index=True,
        nullable=False,
    )

    created_cases: Mapped[list[Case]] = relationship(
        back_populates="created_by",
        foreign_keys="Case.created_by_id",
    )
    uploaded_evidence: Mapped[list[EvidenceItem]] = relationship(
        back_populates="uploaded_by",
        foreign_keys="EvidenceItem.uploaded_by_id",
    )
    created_requirements: Mapped[list[Requirement]] = relationship(
        back_populates="created_by",
        foreign_keys="Requirement.created_by_id",
    )
    audit_logs: Mapped[list[AuditLog]] = relationship(
        back_populates="actor",
        foreign_keys="AuditLog.actor_id",
    )
    human_reviews: Mapped[list[HumanReview]] = relationship(
        back_populates="reviewer",
        foreign_keys="HumanReview.reviewer_id",
    )
