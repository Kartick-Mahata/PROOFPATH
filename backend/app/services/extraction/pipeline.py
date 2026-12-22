from __future__ import annotations

import hmac
import uuid
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.exceptions import ConflictError, NotFoundError
from app.db.enums import (
    ClaimType,
    EvidenceModality,
    RequirementStatus,
    UploadStatus,
)
from app.db.models.case import Case
from app.db.models.evidence_claim import EvidenceClaim
from app.db.models.evidence_item import EvidenceItem
from app.db.models.requirement import Requirement
from app.db.models.user import User
from app.schemas.extraction import ExtractionBundle
from app.services.audit_service import record_audit_log
from app.services.extraction.claim_extractor import get_claim_extraction_service
from app.services.extraction.document_extractor import LocalDocumentTextExtractor
from app.services.extraction.ocr_service import get_ocr_service
from app.services.extraction.transcription_service import get_transcription_service
from app.services.storage_service import compute_file_sha256, resolve_storage_path


def _verify_stored_blob_before_extraction(
    db: Session,
    *,
    evidence: EvidenceItem,
    storage_root: Path,
    actor: User,
    ip_address: str | None,
) -> Path:
    """Verify stored file exists and matches recorded SHA-256 before extraction."""
    stored_path = resolve_storage_path(storage_root, evidence.storage_key)

    if not stored_path.exists():
        evidence.upload_status = UploadStatus.FAILED
        record_audit_log(
            db,
            action="evidence.integrity_mismatch",
            resource_type="evidence_item",
            resource_id=str(evidence.id),
            actor_id=actor.id,
            actor_type="user",
            case_id=evidence.case_id,
            evidence_id=evidence.id,
            details={
                "reason": "stored_file_missing_before_extraction",
                "expected_sha256": evidence.sha256_hash,
            },
            ip_address=ip_address,
        )
        db.commit()
        raise ConflictError("Stored evidence file is missing; extraction aborted.")

    actual_sha256 = compute_file_sha256(stored_path)
    if not hmac.compare_digest(
        actual_sha256.encode("ascii"),
        evidence.sha256_hash.encode("ascii"),
    ):
        evidence.upload_status = UploadStatus.QUARANTINED
        record_audit_log(
            db,
            action="evidence.integrity_mismatch",
            resource_type="evidence_item",
            resource_id=str(evidence.id),
            actor_id=actor.id,
            actor_type="user",
            case_id=evidence.case_id,
            evidence_id=evidence.id,
            details={
                "reason": "sha256_mismatch_before_extraction",
                "expected_sha256": evidence.sha256_hash,
                "actual_sha256": actual_sha256,
            },
            ip_address=ip_address,
        )
        db.commit()
        raise ConflictError(
            "Evidence integrity check failed; item quarantined and extraction aborted."
        )

    return stored_path


def extract_evidence_claims(
    db: Session,
    *,
    evidence_id: uuid.UUID,
    settings: Settings,
    actor: User,
    ip_address: str | None = None,
) -> tuple[EvidenceItem, list[EvidenceClaim], ExtractionBundle]:
    """Run modular mock-safe extraction, persist Pydantic-validated claims, and audit."""
    evidence = db.scalar(select(EvidenceItem).where(EvidenceItem.id == evidence_id))
    if evidence is None:
        raise NotFoundError("Evidence item not found.")

    if evidence.upload_status in {
        UploadStatus.QUARANTINED,
        UploadStatus.FAILED,
        UploadStatus.PENDING,
    }:
        raise ConflictError(
            f"Cannot extract claims from evidence in '{evidence.upload_status.value}' status."
        )

    if evidence.upload_status == UploadStatus.PROCESSED:
        raise ConflictError("Evidence has already been extracted.")

    # Resolve services upfront so disallowed external AI settings fail closed early.
    claim_service = get_claim_extraction_service(settings)
    ocr_service = get_ocr_service(settings)
    transcription_service = get_transcription_service(settings)
    doc_extractor = LocalDocumentTextExtractor()

    stored_path = _verify_stored_blob_before_extraction(
        db,
        evidence=evidence,
        storage_root=settings.get_evidence_storage_path(),
        actor=actor,
        ip_address=ip_address,
    )

    warnings: list[str] = []
    if evidence.modality in {EvidenceModality.DOCUMENT, EvidenceModality.TEXT}:
        segments, doc_warnings = doc_extractor.extract(evidence, stored_path)
        warnings.extend(doc_warnings)
        if not segments and evidence.modality == EvidenceModality.DOCUMENT:
            ocr_segments, ocr_warnings = ocr_service.extract_text(evidence, stored_path)
            segments.extend(ocr_segments)
            warnings.extend(ocr_warnings)
    elif evidence.modality == EvidenceModality.IMAGE:
        segments, ocr_warnings = ocr_service.extract_text(evidence, stored_path)
        warnings.extend(ocr_warnings)
    elif evidence.modality == EvidenceModality.AUDIO:
        segments, asr_warnings = transcription_service.transcribe(evidence, stored_path)
        warnings.extend(asr_warnings)
    else:
        segments = []
        warnings.append(f"No extractor pipeline for modality '{evidence.modality.value}'.")

    claim_candidates = claim_service.extract_claims(evidence, segments)
    segment_modes = {seg.extractor_mode for seg in segments}
    effective_mode = (
        "mock"
        if claim_service.extractor_mode == "mock" and "local" not in segment_modes
        else ("hybrid_local_mock" if "mock" in segment_modes else "local_rules")
    )

    bundle = ExtractionBundle.model_validate(
        {
            "segments": segments,
            "claims": claim_candidates,
            "extractor_name": claim_service.extractor_name,
            "extractor_mode": effective_mode,
            "warnings": warnings,
        }
    )

    persisted_claims: list[EvidenceClaim] = []
    for candidate in bundle.claims:
        row = EvidenceClaim(
            case_id=evidence.case_id,
            evidence_id=evidence.id,
            claim_type=candidate.claim_type,
            subject=candidate.subject,
            predicate=candidate.predicate,
            value=candidate.value,
            unit=candidate.unit,
            confidence=candidate.confidence,
            source_excerpt=candidate.source_excerpt,
            source_location=candidate.source_location,
            extractor_name=bundle.extractor_name,
            extractor_mode=bundle.extractor_mode,
            created_by_id=actor.id,
        )
        db.add(row)
        persisted_claims.append(row)

    evidence.upload_status = UploadStatus.PROCESSED
    db.flush()

    if persisted_claims:
        linked_reqs = list(
            db.scalars(
                select(Requirement).where(
                    Requirement.satisfied_by_evidence_id == evidence.id
                )
            ).all()
        )
        for req in linked_reqs:
            if req.status in {RequirementStatus.MISSING, RequirementStatus.PARTIAL}:
                req.status = RequirementStatus.SATISFIED
                req.rationale = (
                    f"Satisfied by extracted evidence '{evidence.original_filename}' "
                    f"({len(persisted_claims)} claim(s), mode={bundle.extractor_mode})."
                )

    record_audit_log(
        db,
        action="evidence.extracted",
        resource_type="evidence_item",
        resource_id=str(evidence.id),
        actor_id=actor.id,
        actor_type="user",
        case_id=evidence.case_id,
        evidence_id=evidence.id,
        details={
            "claims_created": len(persisted_claims),
            "extractor_name": bundle.extractor_name,
            "extractor_mode": bundle.extractor_mode,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(evidence)
    for row in persisted_claims:
        db.refresh(row)

    return evidence, persisted_claims, bundle


def list_case_claims(
    db: Session,
    *,
    case_id: uuid.UUID,
    evidence_id: uuid.UUID | None = None,
    claim_type: ClaimType | None = None,
    extractor_mode: str | None = None,
    limit: int = 100,
    offset: int = 0,
) -> tuple[list[EvidenceClaim], int]:
    """List extracted claims for a case with provenance filters."""
    case_exists = db.scalar(select(Case.id).where(Case.id == case_id))
    if case_exists is None:
        raise NotFoundError("Case not found.")

    query = select(EvidenceClaim).where(EvidenceClaim.case_id == case_id)
    count_query = select(func.count(EvidenceClaim.id)).where(
        EvidenceClaim.case_id == case_id
    )

    if evidence_id is not None:
        query = query.where(EvidenceClaim.evidence_id == evidence_id)
        count_query = count_query.where(EvidenceClaim.evidence_id == evidence_id)
    if claim_type is not None:
        query = query.where(EvidenceClaim.claim_type == claim_type)
        count_query = count_query.where(EvidenceClaim.claim_type == claim_type)
    if extractor_mode is not None:
        query = query.where(EvidenceClaim.extractor_mode == extractor_mode)
        count_query = count_query.where(EvidenceClaim.extractor_mode == extractor_mode)

    total = db.scalar(count_query) or 0
    items = list(
        db.scalars(
            query.order_by(EvidenceClaim.created_at.asc()).limit(limit).offset(offset)
        ).all()
    )
    return items, total
