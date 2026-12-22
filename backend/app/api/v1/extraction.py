from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.config import Settings, get_settings
from app.db.enums import ClaimType, UserRole
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.extraction import (
    EvidenceClaimListResponse,
    EvidenceClaimResponse,
    EvidenceExtractionResponse,
)
from app.schemas.graph import EvidenceGraphResponse
from app.services.extraction import extract_evidence_claims, list_case_claims
from app.services.graph_service import build_case_evidence_graph

router = APIRouter(tags=["extraction-and-graph"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


@router.post(
    "/evidence/{evidence_id}/extract",
    response_model=EvidenceExtractionResponse,
    status_code=status.HTTP_200_OK,
)
def extract_evidence_endpoint(
    evidence_id: uuid.UUID,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    current_user: Annotated[
        User, Depends(require_roles(UserRole.INVESTIGATOR, UserRole.ADMIN))
    ],
) -> EvidenceExtractionResponse:
    """Extract structured claims from stored evidence using mock-safe modular services."""
    evidence, claims, bundle = extract_evidence_claims(
        db,
        evidence_id=evidence_id,
        settings=settings,
        actor=current_user,
        ip_address=_client_ip(request),
    )
    return EvidenceExtractionResponse(
        evidence_id=evidence.id,
        case_id=evidence.case_id,
        upload_status=evidence.upload_status,
        extractor_name=bundle.extractor_name,
        extractor_mode=bundle.extractor_mode,
        claims_created=len(claims),
        claims=[EvidenceClaimResponse.model_validate(item) for item in claims],
        warnings=bundle.warnings,
    )


@router.get(
    "/cases/{case_id}/claims",
    response_model=EvidenceClaimListResponse,
    status_code=status.HTTP_200_OK,
)
def list_case_claims_endpoint(
    case_id: uuid.UUID,
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
    evidence_id: Annotated[uuid.UUID | None, Query()] = None,
    claim_type: Annotated[ClaimType | None, Query()] = None,
    extractor_mode: Annotated[str | None, Query(max_length=32)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> EvidenceClaimListResponse:
    """List extracted claims for a case with provenance filters."""
    items, total = list_case_claims(
        db,
        case_id=case_id,
        evidence_id=evidence_id,
        claim_type=claim_type,
        extractor_mode=extractor_mode,
        limit=limit,
        offset=offset,
    )
    return EvidenceClaimListResponse(
        items=[EvidenceClaimResponse.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/cases/{case_id}/graph",
    response_model=EvidenceGraphResponse,
    status_code=status.HTTP_200_OK,
)
def get_case_graph_endpoint(
    case_id: uuid.UUID,
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
) -> EvidenceGraphResponse:
    """Build and return the NetworkX Evidence Dependency Graph for a case."""
    return build_case_evidence_graph(db, case_id=case_id)
