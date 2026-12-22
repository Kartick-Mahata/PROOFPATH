from __future__ import annotations

from pathlib import Path

from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.db.models.evidence_item import EvidenceItem
from app.schemas.extraction import ExtractedTextSegment
from app.services.extraction.base import TranscriptionService


class MockTranscriptionService:
    """Zero-cost deterministic mock ASR service for offline development & tests."""

    def transcribe(
        self,
        evidence: EvidenceItem,
        file_path: Path,
    ) -> tuple[list[ExtractedTextSegment], list[str]]:
        _ = file_path
        meta = evidence.provenance_metadata or {}
        duration_ms = int(meta.get("duration_ms", 5000) or 5000)
        text = (
            f"[MOCK ASR] Placeholder transcript segment for '{evidence.original_filename}' "
            f"(sha256:{evidence.sha256_hash[:12]})."
        )
        segment = ExtractedTextSegment(
            text=text,
            source_excerpt=text,
            location={"start_ms": 0, "end_ms": duration_ms},
            confidence=0.65,
            extractor_name="mock_asr_extractor",
            extractor_mode="mock",
        )
        warning = "ASR_MODE=mock active; speech transcription is a deterministic placeholder."
        return [segment], [warning]


def get_transcription_service(settings: Settings) -> TranscriptionService:
    """Resolve the active TranscriptionService respecting zero-cost mock guardrails."""
    if settings.asr_mode == "mock":
        return MockTranscriptionService()
    raise ConfigurationError(
        "ASR_MODE=faster_whisper requires Stage 1B dependencies, which are not enabled."
    )
