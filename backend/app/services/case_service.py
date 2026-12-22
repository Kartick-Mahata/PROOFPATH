from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import ConflictError, NotFoundError
from app.db.enums import CaseStatus
from app.db.models.case import Case
from app.db.models.evidence_item import EvidenceItem
from app.db.models.requirement import Requirement
from app.db.models.user import User
from app.schemas.case import CaseCreateRequest
from app.schemas.requirement import RequirementCreateRequest
from app.services.audit_service import record_audit_log


def create_case(
    db: Session,
    payload: CaseCreateRequest,
    *,
    actor: User,
    ip_address: str | None = None,
) -> Case:
    """Create a verification case and append a case.created audit entry."""
    existing = db.scalar(select(Case).where(Case.case_code == payload.case_code))
    if existing is not None:
        raise ConflictError(f"Case code '{payload.case_code}' already exists.")

    case = Case(
        case_code=payload.case_code,
        title=payload.title,
        description=payload.description,
        status=CaseStatus.OPEN,
        created_by_id=actor.id,
    )
    db.add(case)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError(f"Case code '{payload.case_code}' already exists.") from exc

    record_audit_log(
        db,
        action="case.created",
        resource_type="case",
        resource_id=str(case.id),
        actor_id=actor.id,
        actor_type="user",
        case_id=case.id,
        details={"case_code": case.case_code, "status": case.status.value},
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(case)
    return case


def list_cases(
    db: Session,
    *,
    limit: int = 50,
    offset: int = 0,
    status: CaseStatus | None = None,
) -> tuple[list[Case], int]:
    """List cases with optional status filter and pagination."""
    base_query = select(Case)
    count_query = select(func.count(Case.id))

    if status is not None:
        base_query = base_query.where(Case.status == status)
        count_query = count_query.where(Case.status == status)

    total = db.scalar(count_query) or 0
    items = list(
        db.scalars(
            base_query.order_by(Case.created_at.desc()).limit(limit).offset(offset)
        ).all()
    )
    return items, total


def get_case_detail(
    db: Session,
    case_id: uuid.UUID,
) -> tuple[Case, int, int]:
    """Fetch a single case with requirement and evidence item counts."""
    case = db.scalar(select(Case).where(Case.id == case_id))
    if case is None:
        raise NotFoundError("Case not found.")

    req_count = (
        db.scalar(select(func.count(Requirement.id)).where(Requirement.case_id == case.id))
        or 0
    )
    ev_count = (
        db.scalar(select(func.count(EvidenceItem.id)).where(EvidenceItem.case_id == case.id))
        or 0
    )
    return case, req_count, ev_count


def create_requirement(
    db: Session,
    case_id: uuid.UUID,
    payload: RequirementCreateRequest,
    *,
    actor: User,
    ip_address: str | None = None,
) -> Requirement:
    """Create a case requirement and append a requirement.created audit entry."""
    case = db.scalar(select(Case).where(Case.id == case_id))
    if case is None:
        raise NotFoundError("Case not found.")

    existing = db.scalar(
        select(Requirement).where(
            Requirement.case_id == case.id,
            Requirement.requirement_code == payload.requirement_code,
        )
    )
    if existing is not None:
        raise ConflictError(
            f"Requirement code '{payload.requirement_code}' already exists in this case."
        )

    requirement = Requirement(
        case_id=case.id,
        requirement_code=payload.requirement_code,
        title=payload.title,
        description=payload.description,
        expected_modality=payload.expected_modality,
        priority=payload.priority,
        created_by_id=actor.id,
    )
    db.add(requirement)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError(
            f"Requirement code '{payload.requirement_code}' already exists in this case."
        ) from exc

    record_audit_log(
        db,
        action="requirement.created",
        resource_type="requirement",
        resource_id=str(requirement.id),
        actor_id=actor.id,
        actor_type="user",
        case_id=case.id,
        details={
            "requirement_code": requirement.requirement_code,
            "priority": requirement.priority.value,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(requirement)
    return requirement


def list_requirements(
    db: Session,
    case_id: uuid.UUID,
) -> list[Requirement]:
    """List all requirements for a given case."""
    case_exists = db.scalar(select(Case.id).where(Case.id == case_id))
    if case_exists is None:
        raise NotFoundError("Case not found.")

    return list(
        db.scalars(
            select(Requirement)
            .where(Requirement.case_id == case_id)
            .order_by(Requirement.created_at.asc())
        ).all()
    )
