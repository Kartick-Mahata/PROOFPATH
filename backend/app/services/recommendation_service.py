from __future__ import annotations

import uuid
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError
from app.db.enums import (
    ContradictionSeverity,
    ContradictionStatus,
    EvidenceModality,
    RequirementPriority,
    RequirementStatus,
    UploadStatus,
)
from app.db.models.case import Case
from app.db.models.contradiction import Contradiction
from app.db.models.evidence_claim import EvidenceClaim
from app.db.models.evidence_item import EvidenceItem
from app.db.models.requirement import Requirement
from app.schemas.recommendation import (
    NextBestEvidenceItemResponse,
    NextBestEvidenceListResponse,
    PriorityLabel,
    RecommendationCategory,
)
from app.services.contradiction_service import normalize_predicate

_CATEGORY_ORDER: dict[RecommendationCategory, int] = {
    "quarantined_or_failed_evidence": 1,
    "open_contradiction": 2,
    "missing_requirement": 3,
    "unverified_or_unprocessed_evidence": 4,
    "low_confidence_or_mock_claim": 5,
}
_CONTRADICTION_BASE_SCORE: dict[ContradictionSeverity, int] = {
    ContradictionSeverity.CRITICAL: 92,
    ContradictionSeverity.HIGH: 84,
    ContradictionSeverity.MEDIUM: 72,
    ContradictionSeverity.LOW: 58,
}
_REQUIREMENT_BASE_SCORE: dict[RequirementPriority, int] = {
    RequirementPriority.CRITICAL: 82,
    RequirementPriority.HIGH: 70,
    RequirementPriority.MEDIUM: 55,
    RequirementPriority.LOW: 40,
}


def _priority_label(score: int) -> PriorityLabel:
    if score >= 85:
        return "critical"
    if score >= 65:
        return "high"
    if score >= 45:
        return "medium"
    return "low"


def build_case_recommendations(
    db: Session,
    *,
    case_id: uuid.UUID,
) -> NextBestEvidenceListResponse:
    """Compute deterministic, graph-grounded Next-Best-Evidence recommendations."""
    case = db.scalar(select(Case).where(Case.id == case_id))
    if case is None:
        raise NotFoundError("Case not found.")

    requirements = list(
        db.scalars(
            select(Requirement).where(Requirement.case_id == case.id)
        ).all()
    )
    evidence_items = list(
        db.scalars(
            select(EvidenceItem).where(EvidenceItem.case_id == case.id)
        ).all()
    )
    claims = list(
        db.scalars(
            select(EvidenceClaim).where(EvidenceClaim.case_id == case.id)
        ).all()
    )
    contradictions = list(
        db.scalars(
            select(Contradiction).where(Contradiction.case_id == case.id)
        ).all()
    )

    evidence_by_id = {ev.id: ev for ev in evidence_items}
    claims_by_id = {claim.id: claim for claim in claims}
    reqs_by_evidence: dict[uuid.UUID, list[Requirement]] = defaultdict(list)
    for req in requirements:
        if req.satisfied_by_evidence_id is not None:
            reqs_by_evidence[req.satisfied_by_evidence_id].append(req)

    # Corroboration count per normalized predicate across active non-placeholder claims.
    evidence_ids_per_predicate: dict[str, set[uuid.UUID]] = defaultdict(set)
    for claim in claims:
        if claim.predicate == "mock_modality_placeholder":
            continue
        ev = evidence_by_id.get(claim.evidence_id)
        if ev is not None and ev.upload_status not in {
            UploadStatus.QUARANTINED,
            UploadStatus.FAILED,
        }:
            evidence_ids_per_predicate[normalize_predicate(claim.predicate)].add(
                claim.evidence_id
            )

    items: list[NextBestEvidenceItemResponse] = []

    # 1. Quarantined or failed evidence
    for ev in evidence_items:
        if ev.upload_status in {UploadStatus.QUARANTINED, UploadStatus.FAILED}:
            linked_reqs = reqs_by_evidence.get(ev.id, [])
            score = 95 if linked_reqs else 90
            linked_ids: dict[str, str] = {"evidence_id": str(ev.id)}
            if linked_reqs:
                linked_ids["requirement_id"] = str(linked_reqs[0].id)
            items.append(
                NextBestEvidenceItemResponse(
                    priority_score=score,
                    priority_label=_priority_label(score),
                    category="quarantined_or_failed_evidence",
                    title=f"Re-collect integrity-failed evidence: {ev.original_filename}",
                    recommended_action=(
                        f"Obtain and upload an intact original copy of '{ev.original_filename}' "
                        "to restore verified SHA-256 provenance."
                    ),
                    expected_modality=ev.modality,
                    rationale=(
                        f"Evidence '{ev.original_filename}' is currently marked "
                        f"'{ev.upload_status.value}' and cannot support case claims."
                    ),
                    linked_ids=linked_ids,
                )
            )

    # 2. Open or corroboration-pending contradictions
    for contradiction in contradictions:
        if contradiction.status not in {
            ContradictionStatus.OPEN,
            ContradictionStatus.REQUIRES_CORROBORATION,
        }:
            continue
        claim_a = claims_by_id.get(contradiction.claim_a_id)
        claim_b = claims_by_id.get(contradiction.claim_b_id)
        if claim_a is None or claim_b is None:
            continue

        base = _CONTRADICTION_BASE_SCORE[contradiction.severity]
        touches_requirement = bool(
            reqs_by_evidence.get(claim_a.evidence_id)
            or reqs_by_evidence.get(claim_b.evidence_id)
        )
        score = min(100, base + (4 if touches_requirement else 0))
        items.append(
            NextBestEvidenceItemResponse(
                priority_score=score,
                priority_label=_priority_label(score),
                category="open_contradiction",
                title=(
                    f"Resolve {contradiction.severity.value} "
                    f"{contradiction.contradiction_type.value}: {claim_a.predicate}"
                ),
                recommended_action=(
                    "Collect independent primary corroborating documentation verifying "
                    f"'{claim_a.predicate}' between '{claim_a.source_excerpt[:80]}' and "
                    f"'{claim_b.source_excerpt[:80]}'."
                ),
                expected_modality=EvidenceModality.DOCUMENT,
                rationale=contradiction.explanation,
                linked_ids={
                    "contradiction_id": str(contradiction.id),
                    "claim_a_id": str(claim_a.id),
                    "claim_b_id": str(claim_b.id),
                    "evidence_a_id": str(claim_a.evidence_id),
                    "evidence_b_id": str(claim_b.evidence_id),
                },
            )
        )

    # 3. Missing or partial requirements
    for req in requirements:
        if req.status not in {RequirementStatus.MISSING, RequirementStatus.PARTIAL}:
            continue
        base = _REQUIREMENT_BASE_SCORE[req.priority]
        score = max(0, base - (10 if req.status == RequirementStatus.PARTIAL else 0))
        items.append(
            NextBestEvidenceItemResponse(
                priority_score=score,
                priority_label=_priority_label(score),
                category="missing_requirement",
                title=f"Fulfill {req.priority.value} requirement {req.requirement_code}: {req.title}",
                recommended_action=(
                    f"Upload primary {req.expected_modality.value if req.expected_modality else 'supporting'} "
                    f"evidence linked to requirement '{req.requirement_code}'."
                ),
                expected_modality=req.expected_modality,
                rationale=(
                    f"Requirement '{req.requirement_code}' is '{req.status.value}' "
                    f"with priority '{req.priority.value}'."
                ),
                linked_ids={"requirement_id": str(req.id)},
            )
        )

    # 4. Unverified or unprocessed evidence items
    for ev in evidence_items:
        if ev.upload_status in {UploadStatus.PENDING, UploadStatus.STORED}:
            score = 50
            action = (
                f"Verify SHA-256 integrity and extract structured claims for '{ev.original_filename}'."
            )
        elif ev.upload_status == UploadStatus.VERIFIED:
            score = 45
            action = f"Run claim extraction on verified evidence '{ev.original_filename}'."
        else:
            continue

        items.append(
            NextBestEvidenceItemResponse(
                priority_score=score,
                priority_label=_priority_label(score),
                category="unverified_or_unprocessed_evidence",
                title=f"Process unextracted evidence: {ev.original_filename}",
                recommended_action=action,
                expected_modality=ev.modality,
                rationale=(
                    f"Evidence '{ev.original_filename}' is in state '{ev.upload_status.value}' "
                    "and has not yet contributed claims to the Evidence Dependency Graph."
                ),
                linked_ids={"evidence_id": str(ev.id)},
            )
        )

    # 5. Low-confidence or mock-only claims
    for claim in claims:
        ev = evidence_by_id.get(claim.evidence_id)
        if ev is None or ev.upload_status in {
            UploadStatus.QUARANTINED,
            UploadStatus.FAILED,
        }:
            continue
        is_mock = "mock" in claim.extractor_mode.lower()
        is_low_conf = claim.confidence < 0.70
        if not (is_mock or is_low_conf):
            continue

        norm_pred = normalize_predicate(claim.predicate)
        corroboration_count = len(evidence_ids_per_predicate.get(norm_pred, set()))
        linked_to_req = bool(reqs_by_evidence.get(claim.evidence_id))
        score = 38 + (8 if linked_to_req else 0) + (5 if corroboration_count <= 1 else 0)
        items.append(
            NextBestEvidenceItemResponse(
                priority_score=score,
                priority_label=_priority_label(score),
                category="low_confidence_or_mock_claim",
                title=f"Corroborate weak/mock claim on '{claim.predicate}'",
                recommended_action=(
                    f"Provide primary human-readable text or verified document confirming "
                    f"'{claim.predicate}' (current value '{claim.value[:80]}')."
                ),
                expected_modality=EvidenceModality.DOCUMENT,
                rationale=(
                    f"Claim extracted via mode '{claim.extractor_mode}' with confidence "
                    f"{claim.confidence:.2f} (corroborating sources: {corroboration_count})."
                ),
                linked_ids={
                    "claim_id": str(claim.id),
                    "evidence_id": str(claim.evidence_id),
                },
            )
        )

    items.sort(
        key=lambda item: (
            -item.priority_score,
            _CATEGORY_ORDER[item.category],
            item.title,
            tuple(sorted(item.linked_ids.items())),
        )
    )

    return NextBestEvidenceListResponse(
        case_id=case.id,
        total=len(items),
        items=items,
    )
