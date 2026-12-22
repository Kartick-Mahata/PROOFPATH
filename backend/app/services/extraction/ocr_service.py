from __future__ import annotations

from pathlib import Path

from app.core.config import Settings
from app.core.exceptions import ConfigurationError
from app.db.models.evidence_item import EvidenceItem
from app.schemas.extraction import ExtractedTextSegment
from app.services.extraction.base import OCRService


class MockOCRService:
    """Zero-cost deterministic mock OCR service for offline development & tests."""

    def extract_text(
        self,
        evidence: EvidenceItem,
        file_path: Path,
    ) -> tuple[list[ExtractedTextSegment], list[str]]:
        _ = file_path
        meta = evidence.provenance_metadata or {}
        width = int(meta.get("width", 0) or 0)
        height = int(meta.get("height", 0) or 0)
        bbox = [0, 0, width, height] if width > 0 and height > 0 else [0, 0, 100, 100]
        text = (
            f"[MOCK OCR] Placeholder visual region for '{evidence.original_filename}' "
            f"(sha256:{evidence.sha256_hash[:12]})."
        )
        segment = ExtractedTextSegment(
            text=text,
            source_excerpt=text,
            location={"page": 1, "bbox": bbox},
            confidence=0.65,
            extractor_name="mock_ocr_extractor",
            extractor_mode="mock",
        )
        warning = "OCR_MODE=mock active; visual text extraction is a deterministic placeholder."
        return [segment], [warning]


def get_ocr_service(settings: Settings) -> OCRService:
    """Resolve the active OCRService respecting zero-cost mock guardrails."""
    if settings.ocr_mode == "mock":
        return MockOCRService()
    raise ConfigurationError(
        "OCR_MODE=paddleocr requires Stage 1B dependencies, which are not enabled."
    )
