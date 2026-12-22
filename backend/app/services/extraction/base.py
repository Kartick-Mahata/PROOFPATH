from __future__ import annotations

from pathlib import Path
from typing import Protocol

from app.db.models.evidence_item import EvidenceItem
from app.schemas.extraction import ExtractedTextSegment, StructuredClaimCandidate


class DocumentTextExtractor(Protocol):
    """Interface for extracting text segments from documents and text files."""

    def extract(
        self,
        evidence: EvidenceItem,
        file_path: Path,
    ) -> tuple[list[ExtractedTextSegment], list[str]]: ...


class OCRService(Protocol):
    """Interface for OCR text extraction from images or scanned PDFs."""

    def extract_text(
        self,
        evidence: EvidenceItem,
        file_path: Path,
    ) -> tuple[list[ExtractedTextSegment], list[str]]: ...


class TranscriptionService(Protocol):
    """Interface for speech-to-text transcription from audio evidence."""

    def transcribe(
        self,
        evidence: EvidenceItem,
        file_path: Path,
    ) -> tuple[list[ExtractedTextSegment], list[str]]: ...


class ClaimExtractionService(Protocol):
    """Interface for converting extracted segments into Pydantic-validated claims."""

    extractor_name: str
    extractor_mode: str

    def extract_claims(
        self,
        evidence: EvidenceItem,
        segments: list[ExtractedTextSegment],
    ) -> list[StructuredClaimCandidate]: ...
