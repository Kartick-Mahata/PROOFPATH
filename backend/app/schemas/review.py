from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.db.enums import CaseStatus, ContradictionStatus, ReviewDecision

_CONTRADICTION_TARGET_DECISIONS = frozenset(
    {
        ReviewDecision.RESOLVE_CONTRADICTION,
        ReviewDecision.DISMISS_CONTRADICTION,
        ReviewDecision.MARK_REQUIRES_CORROBORATION,
    }
)


class HumanReviewCreateRequest(BaseModel):
    """Request payload for submitting an immutable human governance review."""

    model_config = ConfigDict(extra="forbid")

    decision: ReviewDecision
    rationale: str = Field(min_length=1, max_length=4000)
    contradiction_id: uuid.UUID | None = None
    requirement_id: uuid.UUID | None = None

    @field_validator("rationale")
    @classmethod
    def _validate_non_blank_rationale(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Rationale must not be blank.")
        return cleaned

    @model_validator(mode="after")
    def _validate_target_references(self) -> HumanReviewCreateRequest:
        if (
            self.decision in _CONTRADICTION_TARGET_DECISIONS
            and self.contradiction_id is None
        ):
            raise ValueError(
                "contradiction_id is required when resolving, dismissing, or flagging a contradiction."
            )
        return self


class HumanReviewResponse(BaseModel):
    """Immutable human review audit entry."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    case_id: uuid.UUID
    contradiction_id: uuid.UUID | None
    requirement_id: uuid.UUID | None
    reviewer_id: uuid.UUID
    decision: ReviewDecision
    rationale: str
    created_at: datetime


class HumanReviewCreateResponse(BaseModel):
    """Response returned after recording a human review and applying transitions."""

    review: HumanReviewResponse
    case_status: CaseStatus
    contradiction_status: ContradictionStatus | None = None


class HumanReviewListResponse(BaseModel):
    """Chronological list of immutable human reviews for a case."""

    case_id: uuid.UUID
    total: int
    items: list[HumanReviewResponse]
