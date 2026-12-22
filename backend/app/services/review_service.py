from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import ConflictError, NotFoundError
from app.db.enums import (
    CaseStatus,
    ContradictionStatus,
    RequirementPriority,
    RequirementStatus,
    ReviewDecision,
)
from app.db.models.case import Case
from app.db.models.contradiction import Contradiction
from app.db.models.human_review import HumanReview
from app.db.models.requirement import Requirement
from app.db.models.user import User
from app.schemas.recommendation import CaseAnalysisResponse
from app.schemas.review import (
    HumanReviewCreateRequest,
    HumanReviewCreateResponse,
    HumanReviewListResponse,
    HumanReviewResponse,
)
from app.services.audit_service import record_audit_log
from app.services.contradiction_service import detect_case_contradictions
from app.services.graph_service import build_case_evidence_graph
from app.services.recommendation_service import build_case_recommendations


def analyze_case(
    db: Session,
    *,
    case_id: uuid.UUID,
    actor: User,
    ip_address: str | None = None,
) -> CaseAnalysisResponse:
    """Run contradiction detection, NBEE scoring, and EDG metrics, logging audit trail."""
    case = db.scalar(select(Case).where(Case.id == case_id))
    if case is None:
        raise NotFoundError("Case not found.")

    newly_detected, contradictions = detect_case_contradictions(db, case_id=case.id)
    recommendations = build_case_recommendations(db, case_id=case.id)
    graph = build_case_evidence_graph(db, case_id=case.id)
    open_count = sum(1 for item in contradictions if item.status == ContradictionStatus.OPEN)

    record_audit_log(
        db,
        action="case.analyzed",
        resource_type="case",
        resource_id=str(case.id),
        actor_id=actor.id,
        case_id=case.id,
        ip_address=ip_address,
        details={
            "newly_detected_contradictions": newly_detected,
            "total_contradictions": len(contradictions),
            "open_contradictions": open_count,
            "recommendation_count": recommendations.total,
        },
    )
    db.commit()

    return CaseAnalysisResponse(
        case_id=case.id,
        newly_detected_contradictions=newly_detected,
        total_contradictions=len(contradictions),
        open_contradictions=open_count,
        contradictions=contradictions,
        recommendations=recommendations.items,
        graph_metrics=graph.metrics,
    )


def create_human_review(
    db: Session,
    *,
    case_id: uuid.UUID,
    payload: HumanReviewCreateRequest,
    reviewer: User,
    ip_address: str | None = None,
) -> HumanReviewCreateResponse:
    """Record an immutable human review decision and enforce closure safety gates."""
    case = db.scalar(select(Case).where(Case.id == case_id))
    if case is None:
        raise NotFoundError("Case not found.")

    target_contradiction: Contradiction | None = None
    if payload.contradiction_id is not None:
        target_contradiction = db.scalar(
            select(Contradiction).where(
                Contradiction.id == payload.contradiction_id,
                Contradiction.case_id == case.id,
            )
        )
        if target_contradiction is None:
            raise NotFoundError("Contradiction not found for this case.")

    if payload.requirement_id is not None:
        target_requirement = db.scalar(
            select(Requirement).where(
                Requirement.id == payload.requirement_id,
                Requirement.case_id == case.id,
            )
        )
        if target_requirement is None:
            raise NotFoundError("Requirement not found for this case.")

    if payload.decision == ReviewDecision.RESOLVE_CONTRADICTION:
        assert target_contradiction is not None
        target_contradiction.status = ContradictionStatus.RESOLVED
    elif payload.decision == ReviewDecision.DISMISS_CONTRADICTION:
        assert target_contradiction is not None
        target_contradiction.status = ContradictionStatus.DISMISSED
    elif payload.decision == ReviewDecision.MARK_REQUIRES_CORROBORATION:
        assert target_contradiction is not None
        target_contradiction.status = ContradictionStatus.REQUIRES_CORROBORATION
    elif payload.decision == ReviewDecision.REQUEST_MORE_EVIDENCE:
        case.status = CaseStatus.NEEDS_EVIDENCE
    elif payload.decision == ReviewDecision.ESCALATE_CASE:
        case.status = CaseStatus.IN_REVIEW
    elif payload.decision == ReviewDecision.APPROVE_CASE:
        open_contradictions = list(
            db.scalars(
                select(Contradiction).where(
                    Contradiction.case_id == case.id,
                    Contradiction.status == ContradictionStatus.OPEN,
                )
            ).all()
        )
        missing_high_critical = list(
            db.scalars(
                select(Requirement).where(
                    Requirement.case_id == case.id,
                    Requirement.status == RequirementStatus.MISSING,
                    Requirement.priority.in_(
                        [RequirementPriority.CRITICAL, RequirementPriority.HIGH]
                    ),
                )
            ).all()
        )
        if open_contradictions or missing_high_critical:
            raise ConflictError(
                "Cannot approve case for closure: "
                f"{len(open_contradictions)} open contradiction(s) and "
                f"{len(missing_high_critical)} missing critical/high requirement(s) remain."
            )
        case.status = CaseStatus.CLOSED

    review = HumanReview(
        case_id=case.id,
        contradiction_id=payload.contradiction_id,
        requirement_id=payload.requirement_id,
        reviewer_id=reviewer.id,
        decision=payload.decision,
        rationale=payload.rationale,
    )
    db.add(review)
    db.flush()

    record_audit_log(
        db,
        action="case.reviewed",
        resource_type="human_review",
        resource_id=str(review.id),
        actor_id=reviewer.id,
        case_id=case.id,
        ip_address=ip_address,
        details={
            "decision": payload.decision.value,
            "contradiction_id": (
                str(payload.contradiction_id) if payload.contradiction_id else None
            ),
            "requirement_id": (
                str(payload.requirement_id) if payload.requirement_id else None
            ),
            "resulting_case_status": case.status.value,
            "resulting_contradiction_status": (
                target_contradiction.status.value if target_contradiction else None
            ),
        },
    )
    db.commit()
    db.refresh(review)

    return HumanReviewCreateResponse(
        review=HumanReviewResponse.model_validate(review),
        case_status=case.status,
        contradiction_status=(
            target_contradiction.status if target_contradiction is not None else None
        ),
    )


def list_case_reviews(
    db: Session,
    *,
    case_id: uuid.UUID,
) -> HumanReviewListResponse:
    """Return chronological immutable human reviews for a case."""
    case = db.scalar(select(Case).where(Case.id == case_id))
    if case is None:
        raise NotFoundError("Case not found.")

    rows = list(
        db.scalars(
            select(HumanReview)
            .where(HumanReview.case_id == case.id)
            .order_by(HumanReview.created_at.asc(), HumanReview.id.asc())
        ).all()
    )
    return HumanReviewListResponse(
        case_id=case.id,
        total=len(rows),
        items=[HumanReviewResponse.model_validate(row) for row in rows],
    )
