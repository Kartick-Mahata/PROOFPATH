from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import JSON, DateTime, ForeignKey, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, utc_now

if TYPE_CHECKING:
    from app.db.models.case import Case
    from app.db.models.evidence_item import EvidenceItem
    from app.db.models.user import User


class AuditLog(Base):
    """Append-only audit trail recording who did what and when."""

    __tablename__ = "audit_logs"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    case_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("cases.id", ondelete="RESTRICT"),
        index=True,
        nullable=True,
    )
    evidence_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("evidence_items.id", ondelete="RESTRICT"),
        index=True,
        nullable=True,
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
        nullable=True,
    )
    actor_type: Mapped[str] = mapped_column(
        String(32),
        default="user",
        nullable=False,
    )
    action: Mapped[str] = mapped_column(
        String(100),
        index=True,
        nullable=False,
    )
    resource_type: Mapped[str] = mapped_column(
        String(64),
        index=True,
        nullable=False,
    )
    resource_id: Mapped[str] = mapped_column(
        String(64),
        index=True,
        nullable=False,
    )
    details: Mapped[dict[str, Any]] = mapped_column(
        JSON,
        default=dict,
        nullable=False,
    )
    ip_address: Mapped[str | None] = mapped_column(String(45), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        index=True,
        nullable=False,
    )

    case: Mapped[Case | None] = relationship(
        back_populates="audit_logs",
        foreign_keys=[case_id],
    )
    evidence: Mapped[EvidenceItem | None] = relationship(
        back_populates="audit_logs",
        foreign_keys=[evidence_id],
    )
    actor: Mapped[User | None] = relationship(
        back_populates="audit_logs",
        foreign_keys=[actor_id],
    )
