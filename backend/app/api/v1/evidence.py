from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.config import Settings, get_settings
from app.db.enums import EvidenceModality, UploadStatus, UserRole
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.evidence import (
    EvidenceItemResponse,
    EvidenceListResponse,
    EvidenceVerifyResponse,
)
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
