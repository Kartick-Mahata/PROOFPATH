from __future__ import annotations

import re

from app.core.config import Settings
from app.core.exceptions import AuthorizationError
from app.db.enums import ClaimType
from app.db.models.evidence_item import EvidenceItem
from app.schemas.extraction import ExtractedTextSegment, StructuredClaimCandidate
from app.services.extraction.base import ClaimExtractionService

_KV_RE = re.compile(r"^([A-Za-z0-9_.\-$ \[\]]+?)\s*[:=]\s*(.+)$")
_TIMESTAMP_RE = re.compile(
    r"^(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?)?)$"
)
_MEASUREMENT_RE = re.compile(
    r"^([-+]?\d+(?:\.\d+)?)(?:\s*([A-Za-z%°/$€][A-Za-z0-9/%°._-]{0,15}))?$"
)
_STATUS_KEYS = frozenset({"status", "state", "result", "verdict", "outcome", "condition"})
_STATUS_VALUES = frozenset(
    {
        "pass",
        "passed",
        "fail",
        "failed",
        "ok",
        "open",
        "closed",
        "verified",
        "rejected",
        "critical",
        "safe",
        "unsafe",
    }
)


def _normalize_predicate(raw_key: str) -> str:
    cleaned = raw_key.strip().lstrip("$.")
    normalized = re.sub(r"[^a-z0-9_.]+", "_", cleaned.lower()).strip("_.")
    return (normalized or "stated_value")[:128]


class MockStructuredClaimExtractor:
    """Deterministic zero-network structured claim extractor for mock/local mode."""

    extractor_name = "mock_structured_claim_extractor"
    extractor_mode = "mock"

    def extract_claims(
        self,
        evidence: EvidenceItem,
        segments: list[ExtractedTextSegment],
    ) -> list[StructuredClaimCandidate]:
        claims: list[StructuredClaimCandidate] = []
        subject = evidence.original_filename[:255]

        for segment in segments:
            if segment.extractor_mode == "mock":
                claims.append(
                    StructuredClaimCandidate(
                        claim_type=ClaimType.OBSERVATION,
                        subject=subject,
                        predicate="mock_modality_placeholder",
                        value=segment.text[:512],
                        unit=None,
                        confidence=segment.confidence,
                        source_excerpt=segment.source_excerpt,
                        source_location=segment.location,
                    )
                )
                continue

            matched_in_segment = False
            for raw_line in segment.text.splitlines():
                line = raw_line.strip()
                if not line:
                    continue

                kv_match = _KV_RE.match(line)
                if kv_match is None:
                    continue

                raw_key, raw_val = kv_match.group(1), kv_match.group(2).strip()
                if not raw_val:
                    continue

                matched_in_segment = True
                predicate = _normalize_predicate(raw_key)
                excerpt = line[:300]

                ts_match = _TIMESTAMP_RE.match(raw_val)
                if ts_match is not None:
                    claims.append(
                        StructuredClaimCandidate(
                            claim_type=ClaimType.TIMESTAMP,
                            subject=subject,
                            predicate=predicate,
                            value=ts_match.group(1)[:512],
                            unit=None,
                            confidence=0.90,
                            source_excerpt=excerpt,
                            source_location=segment.location,
                        )
                    )
                    continue

                meas_match = _MEASUREMENT_RE.match(raw_val)
                if meas_match is not None:
                    unit = meas_match.group(2)
                    claims.append(
                        StructuredClaimCandidate(
                            claim_type=ClaimType.MEASUREMENT,
                            subject=subject,
                            predicate=predicate,
                            value=meas_match.group(1)[:512],
                            unit=unit[:64] if unit else None,
                            confidence=0.90,
                            source_excerpt=excerpt,
                            source_location=segment.location,
                        )
                    )
                    continue

                is_status = (
                    any(token in predicate for token in _STATUS_KEYS)
                    or raw_val.lower() in _STATUS_VALUES
                )
                claims.append(
                    StructuredClaimCandidate(
                        claim_type=ClaimType.STATUS if is_status else ClaimType.STATEMENT,
                        subject=subject,
                        predicate=predicate,
                        value=raw_val[:512],
                        unit=None,
                        confidence=0.85,
                        source_excerpt=excerpt,
                        source_location=segment.location,
                    )
                )

            if not matched_in_segment:
                first_line = next(
                    (ln.strip() for ln in segment.text.splitlines() if ln.strip()),
                    segment.text.strip(),
                )
                claims.append(
                    StructuredClaimCandidate(
                        claim_type=ClaimType.STATEMENT,
                        subject=subject,
                        predicate="stated_text",
                        value=first_line[:512],
                        unit=None,
                        confidence=0.75,
                        source_excerpt=segment.source_excerpt,
                        source_location=segment.location,
                    )
                )

        return claims


def get_claim_extraction_service(settings: Settings) -> ClaimExtractionService:
    """Resolve ClaimExtractionService while enforcing hard zero-external-AI guardrails."""
    if settings.ai_mode == "mock":
        return MockStructuredClaimExtractor()

    if not settings.allow_external_ai_upload:
        raise AuthorizationError(
            "External AI upload is disabled (ALLOW_EXTERNAL_AI_UPLOAD=false)."
        )

    raise AuthorizationError(
        "Live Gemini extraction requires explicit configuration and is disabled in this phase."
    )
