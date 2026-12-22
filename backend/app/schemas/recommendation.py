from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel, Field

from app.db.enums import EvidenceModality
from app.schemas.contradiction import ContradictionResponse
from app.schemas.graph import GraphMetricsResponse

RecommendationCategory = Literal[
    "quarantined_or_failed_evidence",
    "open_contradiction",
    "missing_requirement",
    "unverified_or_unprocessed_evidence",
    "low_confidence_or_mock_claim",
]
PriorityLabel = Literal["critical", "high", "medium", "low"]


class NextBestEvidenceItemResponse(BaseModel):
    """Explainable ranked follow-up evidence recommendation."""

    priority_score: int = Field(ge=0, le=100)
    priority_label: PriorityLabel
    category: RecommendationCategory
    title: str
    recommended_action: str
    expected_modality: EvidenceModality | None = None
    rationale: str
    linked_ids: dict[str, str] = Field(default_factory=dict)


class NextBestEvidenceListResponse(BaseModel):
    """Ranked list of next-best-evidence actions for a case."""

    case_id: uuid.UUID
    total: int
    items: list[NextBestEvidenceItemResponse]


class CaseAnalysisResponse(BaseModel):
    """Combined output of contradiction detection, NBEE, and EDG metrics."""

    case_id: uuid.UUID
    newly_detected_contradictions: int
    total_contradictions: int
    open_contradictions: int
    contradictions: list[ContradictionResponse]
    recommendations: list[NextBestEvidenceItemResponse]
    graph_metrics: GraphMetricsResponse
