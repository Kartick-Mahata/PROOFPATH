from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.db.enums import ContradictionStatus, UserRole
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.contradiction import ContradictionListResponse
from app.schemas.recommendation import (
    CaseAnalysisResponse,
    NextBestEvidenceListResponse,
)
from app.schemas.review import (
    HumanReviewCreateRequest,
    HumanReviewCreateResponse,
    HumanReviewListResponse,
)
from app.services.contradiction_service import list_case_contradictions
from app.services.recommendation_service import build_case_recommendations
from app.services.review_service import (
    analyze_case,
    create_human_review,
    list_case_reviews,
)

router = APIRouter(tags=["analysis-and-governance"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.post("/cases/{case_id}/analyze", response_model=CaseAnalysisResponse)
def analyze_case_endpoint(
    case_id: uuid.UUID,
    request: Request,
    current_user: Annotated[
        User,
        Depends(
            require_roles(
                UserRole.INVESTIGATOR,
                UserRole.REVIEWER,
                UserRole.ADMIN,
            )
        ),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> CaseAnalysisResponse:
    """Run contradiction detection and Next-Best-Evidence analysis for a case."""
    return analyze_case(
        db,
        case_id=case_id,
        actor=current_user,
        ip_address=_client_ip(request),
    )


@router.get("/cases/{case_id}/contradictions", response_model=ContradictionListResponse)
def list_contradictions_endpoint(
    case_id: uuid.UUID,
    _current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    status_filter: Annotated[
        ContradictionStatus | None,
        Query(alias="status"),
    ] = None,
) -> ContradictionListResponse:
    """List contradictions detected in a case."""
    return list_case_contradictions(
        db,
        case_id=case_id,
        status_filter=status_filter,
    )


@router.get(
    "/cases/{case_id}/recommendations",
    response_model=NextBestEvidenceListResponse,
)
def list_recommendations_endpoint(
    case_id: uuid.UUID,
    _current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> NextBestEvidenceListResponse:
    """Return ranked Next-Best-Evidence recommendations for a case."""
    return build_case_recommendations(db, case_id=case_id)


@router.post(
    "/cases/{case_id}/reviews",
    response_model=HumanReviewCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_review_endpoint(
    case_id: uuid.UUID,
    payload: HumanReviewCreateRequest,
    request: Request,
    current_user: Annotated[
        User,
        Depends(require_roles(UserRole.REVIEWER, UserRole.ADMIN)),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> HumanReviewCreateResponse:
    """Record an immutable human review decision (reviewer or admin only)."""
    return create_human_review(
        db,
        case_id=case_id,
        payload=payload,
        reviewer=current_user,
        ip_address=_client_ip(request),
    )


@router.get("/cases/{case_id}/reviews", response_model=HumanReviewListResponse)
def list_reviews_endpoint(
    case_id: uuid.UUID,
    _current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> HumanReviewListResponse:
    """List immutable human governance reviews for a case."""
    return list_case_reviews(db, case_id=case_id)
