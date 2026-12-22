from __future__ import annotations

import re
import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.db.enums import EvidenceModality, RequirementPriority, RequirementStatus

REQUIREMENT_CODE_REGEX = re.compile(r"^[A-Z0-9][A-Z0-9_-]{1,63}$")


class RequirementCreateRequest(BaseModel):
    """Request payload for adding an evidence requirement to a case."""

    model_config = ConfigDict(extra="forbid")

    requirement_code: str = Field(min_length=2, max_length=64)
    title: str = Field(min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=5000)
    expected_modality: EvidenceModality | None = None
    priority: RequirementPriority = RequirementPriority.MEDIUM

    @field_validator("requirement_code")
    @classmethod
    def validate_requirement_code(cls, value: str) -> str:
        normalized = value.strip().upper()
        if not REQUIREMENT_CODE_REGEX.match(normalized):
            raise ValueError(
                "requirement_code must be 2-64 characters of A-Z, 0-9, '_' or '-'."
            )
        return normalized

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("title cannot be blank.")
        return cleaned


class RequirementResponse(BaseModel):
    """Serialized case requirement record."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    case_id: uuid.UUID
    requirement_code: str
    title: str
    description: str | None
    expected_modality: EvidenceModality | None
    priority: RequirementPriority
    status: RequirementStatus
    satisfied_by_evidence_id: uuid.UUID | None
    rationale: str | None
    created_by_id: uuid.UUID
    created_at: datetime
    updated_at: datetime


class RequirementListResponse(BaseModel):
    """List of requirements for a case."""

    items: list[RequirementResponse]
    total: int
