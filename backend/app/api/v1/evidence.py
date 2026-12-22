from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.config import Settings, get_settings
from app.core.exceptions import RateLimitExceededError
from app.core.rate_limit import dialect_rate_limiter
from app.db.enums import EvidenceModality, UploadStatus, UserRole
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.evidence import (
    DialectDecodeRequest,
    DialectDecodeResponse,
    DialectTermMatchResponse,
    EvidenceItemResponse,
    EvidenceListResponse,
    EvidenceVerifyResponse,
    InspectionSignalsResponse,
)
from app.services.dialect_normalizer import decode_regional_dialect
from app.services.evidence_service import (
    get_evidence_item,
    ingest_evidence,
    list_case_evidence,
    verify_evidence_integrity,
)

router = APIRouter(tags=["evidence"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


@router.post(
    "/cases/{case_id}/evidence",
    response_model=EvidenceItemResponse,
    status_code=status.HTTP_201_CREATED,
)
def upload_evidence_endpoint(
    case_id: uuid.UUID,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    current_user: Annotated[
        User, Depends(require_roles(UserRole.INVESTIGATOR, UserRole.ADMIN))
    ],
    file: Annotated[UploadFile, File(...)],
    source_uri: Annotated[str | None, Form(max_length=1024)] = None,
    captured_at: Annotated[datetime | None, Form()] = None,
    requirement_id: Annotated[uuid.UUID | None, Form()] = None,
) -> EvidenceItemResponse:
    """Upload, validate, hash, and immutably store case evidence."""
    max_bytes = settings.max_upload_mb * 1024 * 1024
    item = ingest_evidence(
        db,
        case_id=case_id,
        actor=current_user,
        raw_filename=file.filename,
        declared_mime=file.content_type,
        file_stream=file.file,
        storage_root=settings.get_evidence_storage_path(),
        max_upload_bytes=max_bytes,
        source_uri=source_uri,
        captured_at=captured_at,
        requirement_id=requirement_id,
        ip_address=_client_ip(request),
    )
    return EvidenceItemResponse.model_validate(item)


@router.get(
    "/cases/{case_id}/evidence",
    response_model=EvidenceListResponse,
    status_code=status.HTTP_200_OK,
)
def list_case_evidence_endpoint(
    case_id: uuid.UUID,
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
    modality: Annotated[EvidenceModality | None, Query()] = None,
    upload_status: Annotated[UploadStatus | None, Query()] = None,
) -> EvidenceListResponse:
    """List evidence items for a case."""
    items, total = list_case_evidence(
        db,
        case_id=case_id,
        limit=limit,
        offset=offset,
        modality=modality,
        upload_status=upload_status,
    )
    return EvidenceListResponse(
        items=[EvidenceItemResponse.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/evidence/{evidence_id}",
    response_model=EvidenceItemResponse,
    status_code=status.HTTP_200_OK,
)
def get_evidence_endpoint(
    evidence_id: uuid.UUID,
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
) -> EvidenceItemResponse:
    """Retrieve a single evidence item and its provenance metadata."""
    item = get_evidence_item(db, evidence_id)
    return EvidenceItemResponse.model_validate(item)


@router.post(
    "/evidence/{evidence_id}/verify",
    response_model=EvidenceVerifyResponse,
    status_code=status.HTTP_200_OK,
)
def verify_evidence_endpoint(
    evidence_id: uuid.UUID,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    current_user: Annotated[
        User,
        Depends(
            require_roles(
                UserRole.INVESTIGATOR, UserRole.REVIEWER, UserRole.ADMIN
            )
        ),
    ],
) -> EvidenceVerifyResponse:
    """Recompute stored evidence SHA-256 and compare against recorded provenance."""
    item, actual_sha256, integrity_valid, verified_at, message = (
        verify_evidence_integrity(
            db,
            evidence_id=evidence_id,
            storage_root=settings.get_evidence_storage_path(),
            actor=current_user,
            ip_address=_client_ip(request),
        )
    )
    return EvidenceVerifyResponse(
        evidence_id=item.id,
        case_id=item.case_id,
        expected_sha256=item.sha256_hash,
        actual_sha256=actual_sha256,
        integrity_valid=integrity_valid,
        upload_status=item.upload_status,
        verified_at=verified_at,
        message=message,
    )


@router.post(
    "/evidence/decode-dialect",
    response_model=DialectDecodeResponse,
    status_code=status.HTTP_200_OK,
)
def decode_dialect_endpoint(
    payload: DialectDecodeRequest,
    request: Request,
    current_user: Annotated[User, Depends(get_current_user)],
) -> DialectDecodeResponse:
    """Decode Purulia/Bankura Rarh Bengali, Standard Bengali, Hindi, or English offline."""
    client_ip = _client_ip(request) or "unknown"
    allowed, retry_after = dialect_rate_limiter.check_and_record(
        f"decode:{current_user.id}:{client_ip}",
        max_attempts=60,
        window_seconds=60,
    )
    if not allowed:
        raise RateLimitExceededError(
            "Too many dialect decode requests. Please retry shortly.",
            retry_after_seconds=retry_after,
        )

    decoded = decode_regional_dialect(
        text=payload.text,
        language_profile=payload.language_profile,
    )
    return DialectDecodeResponse(
        language_profile=decoded.language_profile,
        detected_dialect=decoded.detected_dialect,
        original_text=decoded.original_text,
        normalized_standard_text=decoded.normalized_standard_text,
        english_summary=decoded.english_summary,
        matched_dialect_terms=[
            DialectTermMatchResponse(
                source_term=m.source_term,
                standard_term=m.standard_term,
            )
            for m in decoded.matched_dialect_terms
        ],
        signals=InspectionSignalsResponse(
            detected_temperature_celsius=decoded.signals.detected_temperature_celsius,
            oil_leak_detected=decoded.signals.oil_leak_detected,
            smoke_detected=decoded.signals.smoke_detected,
            work_completed=decoded.signals.work_completed,
            urgency=decoded.signals.urgency,
        ),
        decoder_mode="deterministic_local",
    )
