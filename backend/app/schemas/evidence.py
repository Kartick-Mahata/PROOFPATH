from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.db.enums import EvidenceModality, UploadStatus


class EvidenceItemResponse(BaseModel):
    """Serialized evidence item preserving provenance and SHA-256 metadata."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    case_id: uuid.UUID
    uploaded_by_id: uuid.UUID
    original_filename: str
    storage_key: str
    mime_type: str
    file_size_bytes: int
    sha256_hash: str
    modality: EvidenceModality
    upload_status: UploadStatus
    source_uri: str | None
    captured_at: datetime | None
    provenance_metadata: dict[str, Any]
    is_immutable: bool
    created_at: datetime


class EvidenceListResponse(BaseModel):
    """Paginated evidence list for a case."""

    items: list[EvidenceItemResponse]
    total: int
    limit: int
    offset: int


class EvidenceVerifyResponse(BaseModel):
    """Result of recomputing SHA-256 on disk and comparing against DB provenance."""

    evidence_id: uuid.UUID
    case_id: uuid.UUID
    expected_sha256: str
    actual_sha256: str | None
    integrity_valid: bool
    upload_status: UploadStatus
    verified_at: datetime
    message: str


LanguageProfileLiteral = Literal["bn-rarh", "bn-IN", "hi-IN", "en-IN"]
UrgencyLevelLiteral = Literal["critical", "warning", "normal"]


class DialectDecodeRequest(BaseModel):
    """Input payload for deterministic zero-network regional dialect decoding."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(..., min_length=1, max_length=5000)
    language_profile: LanguageProfileLiteral = "bn-rarh"

    @field_validator("text")
    @classmethod
    def _validate_non_blank_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Input text must not be blank.")
        return value


class DialectTermMatchResponse(BaseModel):
    """Matched regional dialect phrase/term and its standard normalization."""

    source_term: str
    standard_term: str


class InspectionSignalsResponse(BaseModel):
    """Extracted frontline safety signals from normalized statement."""

    detected_temperature_celsius: float | None
    oil_leak_detected: bool
    smoke_detected: bool
    work_completed: bool
    urgency: UrgencyLevelLiteral


class DialectDecodeResponse(BaseModel):
    """Structured offline dialect decoding result."""

    language_profile: LanguageProfileLiteral
    detected_dialect: str
    original_text: str
    normalized_standard_text: str
    english_summary: str
    matched_dialect_terms: list[DialectTermMatchResponse]
    signals: InspectionSignalsResponse
    decoder_mode: Literal["deterministic_local"] = "deterministic_local"
