from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, utc_now
from app.db.enums import EvidenceModality, UploadStatus

if TYPE_CHECKING:
    from app.db.models.audit_log import AuditLog
    from app.db.models.case import Case
    from app.db.models.evidence_claim import EvidenceClaim
    from app.db.models.requirement import Requirement
    from app.db.models.user import User


class EvidenceItem(Base):
    """Immutable original evidence metadata, SHA-256 hash, and provenance anchor."""

    __tablename__ = "evidence_items"
    __table_args__ = (
        UniqueConstraint(
            "case_id",
            "sha256_hash",
            name="uq_evidence_items_case_sha256",
        ),
        CheckConstraint("file_size_bytes > 0", name="file_size_positive"),
        CheckConstraint("length(sha256_hash) = 64", name="sha256_length"),
        Index("ix_evidence_items_case_status", "case_id", "upload_status"),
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
    uploaded_by_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
        nullable=False,
    )
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    storage_key: Mapped[str] = mapped_column(
        String(512),
        unique=True,
        nullable=False,
    )
    mime_type: Mapped[str] = mapped_column(String(127), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    sha256_hash: Mapped[str] = mapped_column(
        String(64),
        index=True,
        nullable=False,
    )
    modality: Mapped[EvidenceModality] = mapped_column(
        Enum(
            EvidenceModality,
            native_enum=False,
            length=32,
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        index=True,
        nullable=False,
    )
    upload_status: Mapped[UploadStatus] = mapped_column(
        Enum(
            UploadStatus,
            native_enum=False,
            length=32,
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        default=UploadStatus.PENDING,
        index=True,
        nullable=False,
    )
    source_uri: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    captured_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    provenance_metadata: Mapped[dict[str, Any]] = mapped_column(
        JSON,
        default=dict,
        nullable=False,
    )
    is_immutable: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        index=True,
        nullable=False,
    )

    case: Mapped[Case] = relationship(
        back_populates="evidence_items",
        foreign_keys=[case_id],
    )
    uploaded_by: Mapped[User] = relationship(
        back_populates="uploaded_evidence",
        foreign_keys=[uploaded_by_id],
    )
    satisfied_requirements: Mapped[list[Requirement]] = relationship(
        back_populates="satisfied_by_evidence",
        foreign_keys="Requirement.satisfied_by_evidence_id",
    )
    audit_logs: Mapped[list[AuditLog]] = relationship(
        back_populates="evidence",
        foreign_keys="AuditLog.evidence_id",
    )
    claims: Mapped[list[EvidenceClaim]] = relationship(
        back_populates="evidence",
        foreign_keys="EvidenceClaim.evidence_id",
    )
