from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.db.enums import ClaimType, UploadStatus


class ExtractedTextSegment(BaseModel):
    """Normalized text/OCR/transcript segment with provenance coordinates."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1)
    source_excerpt: str = Field(min_length=1)
    location: dict[str, Any] = Field(default_factory=dict)
    confidence: float = Field(ge=0.0, le=1.0)
    extractor_name: str = Field(min_length=1, max_length=100)
    extractor_mode: str = Field(min_length=1, max_length=32)


class StructuredClaimCandidate(BaseModel):
    """Validated structured claim before persistence into evidence_claims."""

    model_config = ConfigDict(extra="forbid")

    claim_type: ClaimType
    subject: str = Field(min_length=1, max_length=255)
    predicate: str = Field(min_length=1, max_length=128)
    value: str = Field(min_length=1, max_length=512)
    unit: str | None = Field(default=None, max_length=64)
    confidence: float = Field(ge=0.0, le=1.0)
    source_excerpt: str = Field(min_length=1)
    source_location: dict[str, Any] = Field(default_factory=dict)


class ExtractionBundle(BaseModel):
    """Validated output from the modular extraction pipeline."""

    model_config = ConfigDict(extra="forbid")

    segments: list[ExtractedTextSegment] = Field(default_factory=list)
    claims: list[StructuredClaimCandidate] = Field(default_factory=list)
    extractor_name: str = Field(min_length=1, max_length=100)
    extractor_mode: str = Field(min_length=1, max_length=32)
    warnings: list[str] = Field(default_factory=list)


class EvidenceClaimResponse(BaseModel):
    """Serialized EvidenceClaim record."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    case_id: uuid.UUID
    evidence_id: uuid.UUID
    claim_type: ClaimType
    subject: str
    predicate: str
    value: str
    unit: str | None
    confidence: float
    source_excerpt: str
    source_location: dict[str, Any]
    extractor_name: str
    extractor_mode: str
    created_by_id: uuid.UUID | None
    created_at: datetime


class EvidenceClaimListResponse(BaseModel):
    """Paginated list of extracted claims for a case."""

    items: list[EvidenceClaimResponse]
    total: int
    limit: int
    offset: int


class EvidenceExtractionResponse(BaseModel):
    """Response returned by POST /api/v1/evidence/{evidence_id}/extract."""

    evidence_id: uuid.UUID
    case_id: uuid.UUID
    upload_status: UploadStatus
    extractor_name: str
    extractor_mode: str
    claims_created: int
    claims: list[EvidenceClaimResponse]
    warnings: list[str] = Field(default_factory=list)
