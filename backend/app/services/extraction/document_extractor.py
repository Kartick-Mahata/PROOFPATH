from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from pypdf import PdfReader

from app.db.models.evidence_item import EvidenceItem
from app.schemas.extraction import ExtractedTextSegment


def _flatten_json(data: Any, prefix: str = "$") -> list[tuple[str, str]]:
    """Flatten nested JSON scalars into deterministic (json_path, string_value) pairs."""
    pairs: list[tuple[str, str]] = []
    if isinstance(data, dict):
        for key in sorted(data.keys()):
            pairs.extend(_flatten_json(data[key], f"{prefix}.{key}"))
    elif isinstance(data, list):
        for idx, item in enumerate(data):
            pairs.extend(_flatten_json(item, f"{prefix}[{idx}]"))
    elif data is not None:
        pairs.append((prefix, str(data)))
    return pairs


class LocalDocumentTextExtractor:
    """Deterministic local extractor for UTF-8 text/JSON and text-layer PDFs."""

    def extract(
        self,
        evidence: EvidenceItem,
        file_path: Path,
    ) -> tuple[list[ExtractedTextSegment], list[str]]:
        ext = Path(evidence.original_filename).suffix.lower()
        warnings: list[str] = []

        if ext == ".json":
            raw_text = file_path.read_text(encoding="utf-8")
            parsed = json.loads(raw_text)
            segments: list[ExtractedTextSegment] = []
            for json_path, scalar_val in _flatten_json(parsed):
                line = f"{json_path}: {scalar_val}"
                segments.append(
                    ExtractedTextSegment(
                        text=line,
                        source_excerpt=line[:300],
                        location={"json_path": json_path},
                        confidence=1.0,
                        extractor_name="local_json_extractor",
                        extractor_mode="local",
                    )
                )
            if not segments:
                warnings.append("JSON document contained no scalar fields.")
            return segments, warnings

        if ext in {".txt", ".md", ".csv"}:
            raw_text = file_path.read_text(encoding="utf-8")
            segments = []
            for line_num, raw_line in enumerate(raw_text.splitlines(), start=1):
                stripped = raw_line.strip()
                if not stripped:
                    continue
                segments.append(
                    ExtractedTextSegment(
                        text=stripped,
                        source_excerpt=stripped[:300],
                        location={"line_start": line_num, "line_end": line_num},
                        confidence=1.0,
                        extractor_name="local_text_extractor",
                        extractor_mode="local",
                    )
                )
            if not segments:
                warnings.append("Text document contained only whitespace.")
            return segments, warnings

        if ext == ".pdf":
            with file_path.open("rb") as handle:
                reader = PdfReader(handle, strict=False)
                if reader.is_encrypted:
                    warnings.append(
                        "PDF is encrypted; text layer unavailable, routing to OCR fallback."
                    )
                    return [], warnings

                segments = []
                for page_num, page in enumerate(reader.pages, start=1):
                    page_text = (page.extract_text() or "").strip()
                    if not page_text:
                        continue
                    segments.append(
                        ExtractedTextSegment(
                            text=page_text,
                            source_excerpt=page_text[:300],
                            location={"page": page_num},
                            confidence=0.95,
                            extractor_name="pypdf_text_extractor",
                            extractor_mode="local",
                        )
                    )
                if not segments:
                    warnings.append(
                        "PDF contains no embedded text layer; routing to OCR fallback."
                    )
                return segments, warnings

        warnings.append(f"No local text extractor configured for extension '{ext}'.")
        return [], warnings
