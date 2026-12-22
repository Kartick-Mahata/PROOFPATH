from __future__ import annotations

import re
import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.db.enums import CaseStatus

CASE_CODE_REGEX = re.compile(r"^[A-Z0-9][A-Z0-9_-]{2,63}$")


class CaseCreateRequest(BaseModel):
    """Request payload for creating a verification case."""

    model_config = ConfigDict(extra="forbid")

    case_code: str = Field(min_length=3, max_length=64)
    title: str = Field(min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=5000)

    @field_validator("case_code")
    @classmethod
    def validate_case_code(cls, value: str) -> str:
        normalized = value.strip().upper()
        if not CASE_CODE_REGEX.match(normalized):
            raise ValueError(
                "case_code must be 3-64 characters of A-Z, 0-9, '_' or '-'."
            )
        return normalized

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("title cannot be blank.")
        return cleaned


class CaseResponse(BaseModel):
    """Serialized case record."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    case_code: str
    title: str
    description: str | None
    status: CaseStatus
    created_by_id: uuid.UUID
    created_at: datetime
    updated_at: datetime


class CaseDetailResponse(CaseResponse):
    """Case record enriched with summary counts."""

    requirement_count: int
    evidence_count: int


class CaseListResponse(BaseModel):
    """Paginated case listing."""

    items: list[CaseResponse]
    total: int
    limit: int
    offset: int
