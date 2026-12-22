from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict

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
