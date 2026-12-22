from __future__ import annotations

import hmac
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import BinaryIO

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import ConflictError, NotFoundError
from app.db.enums import EvidenceModality, RequirementStatus, UploadStatus
from app.db.models.case import Case
from app.db.models.evidence_item import EvidenceItem
from app.db.models.requirement import Requirement
from app.db.models.user import User
from app.services.audit_service import record_audit_log
from app.services.media_validator import validate_uploaded_media
from app.services.storage_service import (
    cleanup_file,
    commit_staged_file,
    compute_file_sha256,
    resolve_storage_path,
    sanitize_filename,
    stage_upload_stream,
)


def ingest_evidence(
    db: Session,
    *,
    case_id: uuid.UUID,
    actor: User,
    raw_filename: str | None,
    declared_mime: str | None,
    file_stream: BinaryIO,
    storage_root: Path,
    max_upload_bytes: int,
    source_uri: str | None = None,
    captured_at: datetime | None = None,
    requirement_id: uuid.UUID | None = None,
    ip_address: str | None = None,
) -> EvidenceItem:
    """Validate, hash, immutably store, and audit an uploaded evidence file."""
    case = db.scalar(select(Case).where(Case.id == case_id))
    if case is None:
        raise NotFoundError("Case not found.")

    requirement: Requirement | None = None
    if requirement_id is not None:
        requirement = db.scalar(
            select(Requirement).where(
                Requirement.id == requirement_id,
                Requirement.case_id == case.id,
            )
        )
        if requirement is None:
            raise NotFoundError("Requirement not found in this case.")

    safe_filename = sanitize_filename(raw_filename)
    staged = stage_upload_stream(
        file_stream,
        storage_root=storage_root,
        max_bytes=max_upload_bytes,
    )

    final_path: Path | None = None
    try:
        validated = validate_uploaded_media(
            staged.temp_path,
            sanitized_filename=safe_filename,
            declared_mime=declared_mime,
        )

        duplicate = db.scalar(
            select(EvidenceItem).where(
                EvidenceItem.case_id == case.id,
                EvidenceItem.sha256_hash == staged.sha256_hash,
            )
        )
        if duplicate is not None:
            raise ConflictError(
                "Duplicate evidence bytes already exist in this case."
            )

        evidence_id = uuid.uuid4()
        storage_key = f"{case.id}/{evidence_id}{validated.extension}"
        final_path = commit_staged_file(
            staged.temp_path,
            storage_root=storage_root,
            storage_key=storage_key,
        )

        evidence = EvidenceItem(
            id=evidence_id,
            case_id=case.id,
            uploaded_by_id=actor.id,
            original_filename=safe_filename,
            storage_key=storage_key,
            mime_type=validated.canonical_mime,
            file_size_bytes=staged.file_size_bytes,
            sha256_hash=staged.sha256_hash,
            modality=validated.modality,
            upload_status=UploadStatus.STORED,
            source_uri=source_uri.strip() if source_uri else None,
            captured_at=captured_at,
            provenance_metadata=validated.provenance_metadata,
            is_immutable=True,
        )
        db.add(evidence)
        db.flush()

        if requirement is not None:
            requirement.satisfied_by_evidence_id = evidence.id
            if requirement.status == RequirementStatus.MISSING:
                requirement.status = RequirementStatus.PARTIAL
                requirement.rationale = (
                    "Evidence uploaded; awaiting integrity and content verification."
                )

        record_audit_log(
            db,
            action="evidence.uploaded",
            resource_type="evidence_item",
            resource_id=str(evidence.id),
            actor_id=actor.id,
            actor_type="user",
            case_id=case.id,
            evidence_id=evidence.id,
            details={
                "sha256_hash": evidence.sha256_hash,
                "modality": evidence.modality.value,
                "file_size_bytes": evidence.file_size_bytes,
                "requirement_id": str(requirement.id) if requirement else None,
            },
            ip_address=ip_address,
        )
        db.commit()
        db.refresh(evidence)
        return evidence
    except IntegrityError as exc:
        db.rollback()
        cleanup_file(final_path)
        cleanup_file(staged.temp_path)
        raise ConflictError(
            "Duplicate evidence bytes already exist in this case."
        ) from exc
    except Exception:
        db.rollback()
        cleanup_file(final_path)
        cleanup_file(staged.temp_path)
        raise


def list_case_evidence(
    db: Session,
    *,
    case_id: uuid.UUID,
    limit: int = 50,
    offset: int = 0,
    modality: EvidenceModality | None = None,
    upload_status: UploadStatus | None = None,
) -> tuple[list[EvidenceItem], int]:
    """List evidence items attached to a case."""
    case_exists = db.scalar(select(Case.id).where(Case.id == case_id))
    if case_exists is None:
        raise NotFoundError("Case not found.")

    query = select(EvidenceItem).where(EvidenceItem.case_id == case_id)
    count_query = select(func.count(EvidenceItem.id)).where(
        EvidenceItem.case_id == case_id
    )

    if modality is not None:
        query = query.where(EvidenceItem.modality == modality)
        count_query = count_query.where(EvidenceItem.modality == modality)
    if upload_status is not None:
        query = query.where(EvidenceItem.upload_status == upload_status)
        count_query = count_query.where(EvidenceItem.upload_status == upload_status)

    total = db.scalar(count_query) or 0
    items = list(
        db.scalars(
            query.order_by(EvidenceItem.created_at.desc()).limit(limit).offset(offset)
        ).all()
    )
    return items, total


def get_evidence_item(db: Session, evidence_id: uuid.UUID) -> EvidenceItem:
    """Fetch a single evidence item by ID."""
    item = db.scalar(select(EvidenceItem).where(EvidenceItem.id == evidence_id))
    if item is None:
        raise NotFoundError("Evidence item not found.")
    return item


def verify_evidence_integrity(
    db: Session,
    *,
    evidence_id: uuid.UUID,
    storage_root: Path,
    actor: User,
    ip_address: str | None = None,
) -> tuple[EvidenceItem, str | None, bool, datetime, str]:
    """Recompute SHA-256 of the stored blob and compare with recorded provenance."""
    item = get_evidence_item(db, evidence_id)
    verified_at = datetime.now(UTC)
    stored_path = resolve_storage_path(storage_root, item.storage_key)

    if not stored_path.exists():
        item.upload_status = UploadStatus.FAILED
        record_audit_log(
            db,
            action="evidence.integrity_mismatch",
            resource_type="evidence_item",
            resource_id=str(item.id),
            actor_id=actor.id,
            actor_type="user",
            case_id=item.case_id,
            evidence_id=item.id,
            details={
                "reason": "stored_file_missing",
                "expected_sha256": item.sha256_hash,
            },
            ip_address=ip_address,
        )
        db.commit()
        db.refresh(item)
        return (
            item,
            None,
            False,
            verified_at,
            "Stored evidence file is missing from storage.",
        )

    actual_sha256 = compute_file_sha256(stored_path)
    is_match = hmac.compare_digest(
        actual_sha256.encode("ascii"),
        item.sha256_hash.encode("ascii"),
    )

    if is_match:
        if item.upload_status != UploadStatus.PROCESSED:
            item.upload_status = UploadStatus.VERIFIED
        record_audit_log(
            db,
            action="evidence.verified",
            resource_type="evidence_item",
            resource_id=str(item.id),
            actor_id=actor.id,
            actor_type="user",
            case_id=item.case_id,
            evidence_id=item.id,
            details={"sha256_hash": item.sha256_hash},
            ip_address=ip_address,
        )
        db.commit()
        db.refresh(item)
        return (
            item,
            actual_sha256,
            True,
            verified_at,
            "SHA-256 digest matches original recorded provenance.",
        )

    item.upload_status = UploadStatus.QUARANTINED
    record_audit_log(
        db,
        action="evidence.integrity_mismatch",
        resource_type="evidence_item",
        resource_id=str(item.id),
        actor_id=actor.id,
        actor_type="user",
        case_id=item.case_id,
        evidence_id=item.id,
        details={
            "reason": "sha256_mismatch",
            "expected_sha256": item.sha256_hash,
            "actual_sha256": actual_sha256,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(item)
    return (
        item,
        actual_sha256,
        False,
        verified_at,
        "Integrity check failed: stored file SHA-256 does not match provenance.",
    )
