from __future__ import annotations

import uuid

import networkx as nx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError
from app.db.enums import ContradictionStatus, RequirementStatus, UploadStatus
from app.db.models.case import Case
from app.db.models.contradiction import Contradiction
from app.db.models.evidence_claim import EvidenceClaim
from app.db.models.evidence_item import EvidenceItem
from app.db.models.requirement import Requirement
from app.schemas.graph import (
    EvidenceGraphResponse,
    GraphEdgeResponse,
    GraphMetricsResponse,
    GraphNodeResponse,
)


def build_case_evidence_graph(
    db: Session,
    *,
    case_id: uuid.UUID,
) -> EvidenceGraphResponse:
    """Build a deterministic NetworkX Evidence Dependency Graph for a case."""
    case = db.scalar(select(Case).where(Case.id == case_id))
    if case is None:
        raise NotFoundError("Case not found.")

    requirements = list(
        db.scalars(
            select(Requirement)
            .where(Requirement.case_id == case.id)
            .order_by(Requirement.requirement_code.asc())
        ).all()
    )
    evidence_items = list(
        db.scalars(
            select(EvidenceItem)
            .where(EvidenceItem.case_id == case.id)
            .order_by(EvidenceItem.created_at.asc())
        ).all()
    )
    claims = list(
        db.scalars(
            select(EvidenceClaim)
            .where(EvidenceClaim.case_id == case.id)
            .order_by(EvidenceClaim.created_at.asc())
        ).all()
    )
    contradictions = list(
        db.scalars(
            select(Contradiction)
            .where(Contradiction.case_id == case.id)
            .order_by(Contradiction.created_at.asc())
        ).all()
    )

    graph = nx.DiGraph()

    case_node_id = f"case:{case.id}"
    graph.add_node(
        case_node_id,
        node_type="case",
        label=f"{case.case_code}: {case.title}",
        attributes={
            "case_id": str(case.id),
            "case_code": case.case_code,
            "status": case.status.value,
        },
    )

    for req in requirements:
        req_node_id = f"req:{req.id}"
        graph.add_node(
            req_node_id,
            node_type="requirement",
            label=f"{req.requirement_code}: {req.title}",
            attributes={
                "requirement_id": str(req.id),
                "requirement_code": req.requirement_code,
                "priority": req.priority.value,
                "status": req.status.value,
                "expected_modality": req.expected_modality.value
                if req.expected_modality
                else None,
            },
        )
        graph.add_edge(case_node_id, req_node_id, relation="HAS_REQUIREMENT", attributes={})

    for ev in evidence_items:
        ev_node_id = f"ev:{ev.id}"
        graph.add_node(
            ev_node_id,
            node_type="evidence",
            label=ev.original_filename,
            attributes={
                "evidence_id": str(ev.id),
                "modality": ev.modality.value,
                "upload_status": ev.upload_status.value,
                "sha256_hash": ev.sha256_hash,
                "source_uri": ev.source_uri,
            },
        )
        graph.add_edge(case_node_id, ev_node_id, relation="HAS_EVIDENCE", attributes={})

    evidence_ids_in_case = {ev.id for ev in evidence_items}
    linked_evidence_ids: set[uuid.UUID] = set()
    for req in requirements:
        if (
            req.satisfied_by_evidence_id is not None
            and req.satisfied_by_evidence_id in evidence_ids_in_case
        ):
            linked_evidence_ids.add(req.satisfied_by_evidence_id)
            graph.add_edge(
                f"ev:{req.satisfied_by_evidence_id}",
                f"req:{req.id}",
                relation="SATISFIES",
                attributes={"requirement_status": req.status.value},
            )

    for claim in claims:
        claim_node_id = f"claim:{claim.id}"
        graph.add_node(
            claim_node_id,
            node_type="claim",
            label=f"{claim.predicate}={claim.value}",
            attributes={
                "claim_id": str(claim.id),
                "claim_type": claim.claim_type.value,
                "subject": claim.subject,
                "predicate": claim.predicate,
                "value": claim.value,
                "unit": claim.unit,
                "confidence": claim.confidence,
                "source_excerpt": claim.source_excerpt,
                "extractor_name": claim.extractor_name,
                "extractor_mode": claim.extractor_mode,
            },
        )
        graph.add_edge(
            f"ev:{claim.evidence_id}",
            claim_node_id,
            relation="EXTRACTED_CLAIM",
            attributes={
                "confidence": claim.confidence,
                "extractor_mode": claim.extractor_mode,
            },
        )

    for contradiction in contradictions:
        src_node = f"claim:{contradiction.claim_a_id}"
        dst_node = f"claim:{contradiction.claim_b_id}"
        if graph.has_node(src_node) and graph.has_node(dst_node):
            graph.add_edge(
                src_node,
                dst_node,
                relation="CONTRADICTS",
                attributes={
                    "contradiction_id": str(contradiction.id),
                    "contradiction_type": contradiction.contradiction_type.value,
                    "severity": contradiction.severity.value,
                    "status": contradiction.status.value,
                    "explanation": contradiction.explanation,
                },
            )

    nodes = sorted(
        (
            GraphNodeResponse(
                id=str(node_id),
                node_type=data["node_type"],
                label=data["label"],
                attributes=data["attributes"],
            )
            for node_id, data in graph.nodes(data=True)
        ),
        key=lambda n: (n.node_type, n.id),
    )

    edges = sorted(
        (
            GraphEdgeResponse(
                source=str(src),
                target=str(dst),
                relation=data["relation"],
                attributes=data.get("attributes", {}),
            )
            for src, dst, data in graph.edges(data=True)
        ),
        key=lambda e: (e.source, e.target, e.relation),
    )

    req_count = len(requirements)
    satisfied_or_partial = sum(
        1
        for req in requirements
        if req.status in {RequirementStatus.SATISFIED, RequirementStatus.PARTIAL}
    )
    missing_reqs = sum(
        1 for req in requirements if req.status == RequirementStatus.MISSING
    )
    coverage = (satisfied_or_partial / req_count) if req_count > 0 else 0.0

    quarantined_or_failed = sorted(
        (
            ev.id
            for ev in evidence_items
            if ev.upload_status in {UploadStatus.QUARANTINED, UploadStatus.FAILED}
        ),
        key=str,
    )
    unverified_ids = sorted(
        (
            ev.id
            for ev in evidence_items
            if ev.upload_status in {UploadStatus.PENDING, UploadStatus.STORED}
        ),
        key=str,
    )
    processed_count = sum(
        1 for ev in evidence_items if ev.upload_status == UploadStatus.PROCESSED
    )
    unlinked_count = sum(
        1 for ev in evidence_items if ev.id not in linked_evidence_ids
    )
    mock_claim_count = sum(1 for claim in claims if "mock" in claim.extractor_mode)
    total_contradiction_count = len(contradictions)
    open_contradiction_count = sum(
        1 for c in contradictions if c.status == ContradictionStatus.OPEN
    )

    metrics = GraphMetricsResponse(
        total_nodes=graph.number_of_nodes(),
        total_edges=graph.number_of_edges(),
        requirement_count=req_count,
        satisfied_or_partial_requirements=satisfied_or_partial,
        missing_requirements=missing_reqs,
        requirement_coverage_ratio=round(coverage, 4),
        evidence_count=len(evidence_items),
        processed_evidence_count=processed_count,
        unlinked_evidence_count=unlinked_count,
        quarantined_or_failed_evidence_ids=quarantined_or_failed,
        unverified_evidence_ids=unverified_ids,
        claim_count=len(claims),
        mock_claim_count=mock_claim_count,
        total_contradiction_count=total_contradiction_count,
        open_contradiction_count=open_contradiction_count,
    )

    return EvidenceGraphResponse(
        case_id=case.id,
        nodes=nodes,
        edges=edges,
        metrics=metrics,
    )
