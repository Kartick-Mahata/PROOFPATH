from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.db.enums import ContradictionSeverity, ContradictionStatus, ContradictionType


class ContradictionClaimSummary(BaseModel):
    """Source-grounded summary of one conflicting claim and its provenance."""

    claim_id: uuid.UUID
    evidence_id: uuid.UUID
    original_filename: str
    subject: str
    predicate: str
    value: str
    unit: str | None
    confidence: float
    source_excerpt: str


class ContradictionResponse(BaseModel):
    """API representation of a detected cross-evidence contradiction."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    case_id: uuid.UUID
    claim_a_id: uuid.UUID
    claim_b_id: uuid.UUID
    contradiction_type: ContradictionType
    severity: ContradictionSeverity
    status: ContradictionStatus
    explanation: str
    details: dict[str, Any] = Field(default_factory=dict)
    detector_name: str
    created_at: datetime
    updated_at: datetime
    claim_a: ContradictionClaimSummary | None = None
    claim_b: ContradictionClaimSummary | None = None


class ContradictionListResponse(BaseModel):
    """Filtered or complete list of contradictions detected for a case."""

    case_id: uuid.UUID
    total: int
    open_count: int
    items: list[ContradictionResponse]
