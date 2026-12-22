from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.db.enums import CaseStatus, UserRole
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.case import (
    CaseCreateRequest,
    CaseDetailResponse,
    CaseListResponse,
    CaseResponse,
)
from app.schemas.requirement import (
    RequirementCreateRequest,
    RequirementListResponse,
    RequirementResponse,
)
from app.services.case_service import (
    create_case,
    create_requirement,
    get_case_detail,
    list_cases,
    list_requirements,
)

router = APIRouter(prefix="/cases", tags=["cases"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


@router.post(
    "",
    response_model=CaseResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_case_endpoint(
    payload: CaseCreateRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
    current_user: Annotated[
        User, Depends(require_roles(UserRole.INVESTIGATOR, UserRole.ADMIN))
    ],
) -> CaseResponse:
    """Create a new verification case (investigator or admin only)."""
    case = create_case(db, payload, actor=current_user, ip_address=_client_ip(request))
    return CaseResponse.model_validate(case)


@router.get(
    "",
    response_model=CaseListResponse,
    status_code=status.HTTP_200_OK,
)
def list_cases_endpoint(
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
    status_filter: Annotated[CaseStatus | None, Query(alias="status")] = None,
) -> CaseListResponse:
    """List verification cases for any authenticated active user."""
    items, total = list_cases(db, limit=limit, offset=offset, status=status_filter)
    return CaseListResponse(
        items=[CaseResponse.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{case_id}",
    response_model=CaseDetailResponse,
    status_code=status.HTTP_200_OK,
)
def get_case_endpoint(
    case_id: uuid.UUID,
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
) -> CaseDetailResponse:
    """Retrieve a single case and summary counts."""
    case, req_count, ev_count = get_case_detail(db, case_id)
    base_data = CaseResponse.model_validate(case).model_dump()
    return CaseDetailResponse(
        **base_data,
        requirement_count=req_count,
        evidence_count=ev_count,
    )


@router.post(
    "/{case_id}/requirements",
    response_model=RequirementResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_requirement_endpoint(
    case_id: uuid.UUID,
    payload: RequirementCreateRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
    current_user: Annotated[
        User, Depends(require_roles(UserRole.INVESTIGATOR, UserRole.ADMIN))
    ],
) -> RequirementResponse:
    """Add an evidence requirement to a case (investigator or admin only)."""
    req = create_requirement(
        db,
        case_id,
        payload,
        actor=current_user,
        ip_address=_client_ip(request),
    )
    return RequirementResponse.model_validate(req)


@router.get(
    "/{case_id}/requirements",
    response_model=RequirementListResponse,
    status_code=status.HTTP_200_OK,
)
def list_requirements_endpoint(
    case_id: uuid.UUID,
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
) -> RequirementListResponse:
    """List requirements attached to a case."""
    items = list_requirements(db, case_id)
    return RequirementListResponse(
        items=[RequirementResponse.model_validate(item) for item in items],
        total=len(items),
    )
