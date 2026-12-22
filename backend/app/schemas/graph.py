from __future__ import annotations

import uuid
from typing import Any, Literal

from pydantic import BaseModel, Field


class GraphNodeResponse(BaseModel):
    """Serializable NetworkX Evidence Dependency Graph node."""

    id: str
    node_type: Literal["case", "requirement", "evidence", "claim"]
    label: str
    attributes: dict[str, Any] = Field(default_factory=dict)


class GraphEdgeResponse(BaseModel):
    """Serializable NetworkX Evidence Dependency Graph directed edge."""

    source: str
    target: str
    relation: Literal[
        "HAS_REQUIREMENT",
        "HAS_EVIDENCE",
        "SATISFIES",
        "EXTRACTED_CLAIM",
        "CONTRADICTS",
    ]
    attributes: dict[str, Any] = Field(default_factory=dict)


class GraphMetricsResponse(BaseModel):
    """Deterministic summary metrics derived from the NetworkX EDG."""

    total_nodes: int
    total_edges: int
    requirement_count: int
    satisfied_or_partial_requirements: int
    missing_requirements: int
    requirement_coverage_ratio: float = Field(ge=0.0, le=1.0)
    evidence_count: int
    processed_evidence_count: int
    unlinked_evidence_count: int
    quarantined_or_failed_evidence_ids: list[uuid.UUID] = Field(default_factory=list)
    unverified_evidence_ids: list[uuid.UUID] = Field(default_factory=list)
    claim_count: int
    mock_claim_count: int
    total_contradiction_count: int = 0
    open_contradiction_count: int = 0


class EvidenceGraphResponse(BaseModel):
    """Full JSON representation of a case's NetworkX Evidence Dependency Graph."""

    case_id: uuid.UUID
    nodes: list[GraphNodeResponse]
    edges: list[GraphEdgeResponse]
    metrics: GraphMetricsResponse
