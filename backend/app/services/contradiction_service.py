from __future__ import annotations

import re
import uuid
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError
from app.db.enums import (
    ClaimType,
    ContradictionSeverity,
    ContradictionStatus,
    ContradictionType,
    UploadStatus,
)
from app.db.models.case import Case
from app.db.models.contradiction import Contradiction
from app.db.models.evidence_claim import EvidenceClaim
from app.db.models.evidence_item import EvidenceItem
from app.schemas.contradiction import (
    ContradictionClaimSummary,
    ContradictionListResponse,
    ContradictionResponse,
)

DETECTOR_NAME = "deterministic_contradiction_detector"
NUMERIC_RELATIVE_TOLERANCE = 0.02
NUMERIC_ABS_EPSILON = 1e-6
TIMESTAMP_TOLERANCE_SECONDS = 60.0

_UNIT_CONVERSIONS: dict[str, tuple[str, Callable[[float], float]]] = {
    "g": ("mass_g", lambda v: v),
    "gram": ("mass_g", lambda v: v),
    "grams": ("mass_g", lambda v: v),
    "kg": ("mass_g", lambda v: v * 1000.0),
    "lb": ("mass_g", lambda v: v * 453.59237),
    "lbs": ("mass_g", lambda v: v * 453.59237),
    "c": ("temp_c", lambda v: v),
    "°c": ("temp_c", lambda v: v),
    "degc": ("temp_c", lambda v: v),
    "f": ("temp_c", lambda v: (v - 32.0) * 5.0 / 9.0),
    "°f": ("temp_c", lambda v: (v - 32.0) * 5.0 / 9.0),
    "degf": ("temp_c", lambda v: (v - 32.0) * 5.0 / 9.0),
    "k": ("temp_c", lambda v: v - 273.15),
    "kpa": ("pressure_kpa", lambda v: v),
    "pa": ("pressure_kpa", lambda v: v / 1000.0),
    "bar": ("pressure_kpa", lambda v: v * 100.0),
    "psi": ("pressure_kpa", lambda v: v * 6.89475729),
    "mm": ("length_m", lambda v: v / 1000.0),
    "cm": ("length_m", lambda v: v / 100.0),
    "m": ("length_m", lambda v: v),
    "km": ("length_m", lambda v: v * 1000.0),
    "ms": ("time_s", lambda v: v / 1000.0),
    "s": ("time_s", lambda v: v),
    "sec": ("time_s", lambda v: v),
    "min": ("time_s", lambda v: v * 60.0),
    "h": ("time_s", lambda v: v * 3600.0),
    "hr": ("time_s", lambda v: v * 3600.0),
    "%": ("percent", lambda v: v),
    "percent": ("percent", lambda v: v),
}

_POSITIVE_STATUS = frozenset(
    {
        "ok",
        "pass",
        "passed",
        "safe",
        "open",
        "active",
        "verified",
        "compliant",
        "true",
        "yes",
    }
)
_NEGATIVE_STATUS = frozenset(
    {
        "fail",
        "failed",
        "unsafe",
        "closed",
        "inactive",
        "rejected",
        "critical",
        "non_compliant",
        "false",
        "no",
    }
)
_CRITICAL_STATUS_TOKENS = frozenset({"safe", "unsafe", "critical", "pass", "passed", "fail", "failed"})
_NUMERIC_INLINE_RE = re.compile(
    r"^([-+]?\d+(?:\.\d+)?)(?:\s*([A-Za-z%°/$€][A-Za-z0-9/%°._-]{0,15}))?$"
)
_DATE_ONLY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_ISO_TIMESTAMP_RE = re.compile(
    r"^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$"
)


@dataclass(frozen=True)
class _ConflictCandidate:
    contradiction_type: ContradictionType
    severity: ContradictionSeverity
    explanation: str
    details: dict[str, Any]


def normalize_predicate(predicate: str) -> str:
    """Normalize a claim predicate into a canonical comparison token."""
    cleaned = predicate.strip().lstrip("$.")
    return re.sub(r"[^a-z0-9_.]+", "_", cleaned.lower()).strip("_.") or "stated_value"


def _normalize_subject(subject: str) -> str:
    return re.sub(r"\s+", " ", subject.strip().lower())


def _canonical_unit_value(
    raw_value: str,
    raw_unit: str | None,
) -> tuple[float, str, str | None] | None:
    match = _NUMERIC_INLINE_RE.match(raw_value.strip())
    if match is None:
        return None
    numeric_val = float(match.group(1))
    unit_token = (raw_unit or match.group(2) or "").strip().lower()
    if not unit_token:
        return numeric_val, "unitless", None
    converted = _UNIT_CONVERSIONS.get(unit_token)
    if converted is not None:
        family, fn = converted
        return fn(numeric_val), family, unit_token
    return numeric_val, f"raw:{unit_token}", unit_token


def _parse_temporal(value: str) -> tuple[bool, datetime, date] | None:
    stripped = value.strip()
    if not _ISO_TIMESTAMP_RE.match(stripped):
        return None
    if _DATE_ONLY_RE.match(stripped):
        parsed_date = date.fromisoformat(stripped)
        dt = datetime(
            parsed_date.year,
            parsed_date.month,
            parsed_date.day,
            tzinfo=UTC,
        )
        return True, dt, parsed_date
    iso_text = stripped[:-1] + "+00:00" if stripped.endswith("Z") else stripped
    dt = datetime.fromisoformat(iso_text)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    else:
        dt = dt.astimezone(UTC)
    return False, dt, dt.date()


def _normalize_status_token(value: str) -> str:
    return re.sub(r"[^a-z0-9_]+", "_", value.strip().lower()).strip("_")


def _subjects_compatible(
    claim_a: EvidenceClaim,
    claim_b: EvidenceClaim,
    evidence_by_id: dict[uuid.UUID, EvidenceItem],
) -> bool:
    ev_a = evidence_by_id.get(claim_a.evidence_id)
    ev_b = evidence_by_id.get(claim_b.evidence_id)
    a_is_filename = ev_a is not None and claim_a.subject == ev_a.original_filename[:255]
    b_is_filename = ev_b is not None and claim_b.subject == ev_b.original_filename[:255]
    if a_is_filename and b_is_filename:
        return True
    if a_is_filename or b_is_filename:
        return True
    return _normalize_subject(claim_a.subject) == _normalize_subject(claim_b.subject)


def _evaluate_claim_pair(
    claim_a: EvidenceClaim,
    claim_b: EvidenceClaim,
    norm_predicate: str,
    evidence_by_id: dict[uuid.UUID, EvidenceItem],
) -> _ConflictCandidate | None:
    if not _subjects_compatible(claim_a, claim_b, evidence_by_id):
        return None

    ev_a_name = evidence_by_id[claim_a.evidence_id].original_filename
    ev_b_name = evidence_by_id[claim_b.evidence_id].original_filename

    # 1. Numeric / measurement comparison
    if ClaimType.MEASUREMENT in {claim_a.claim_type, claim_b.claim_type} or (
        claim_a.unit is not None or claim_b.unit is not None
    ):
        num_a = _canonical_unit_value(claim_a.value, claim_a.unit)
        num_b = _canonical_unit_value(claim_b.value, claim_b.unit)
        if num_a is not None and num_b is not None:
            canon_a, family_a, unit_a = num_a
            canon_b, family_b, unit_b = num_b
            if family_a != family_b:
                if "unitless" not in {family_a, family_b}:
                    return _ConflictCandidate(
                        contradiction_type=ContradictionType.NUMERIC_MISMATCH,
                        severity=ContradictionSeverity.HIGH,
                        explanation=(
                            f"Incompatible measurement units for '{norm_predicate}': "
                            f"{ev_a_name} reports '{claim_a.value}{(' ' + unit_a) if unit_a else ''}' "
                            f"while {ev_b_name} reports '{claim_b.value}{(' ' + unit_b) if unit_b else ''}'."
                        ),
                        details={
                            "predicate": norm_predicate,
                            "unit_a": unit_a,
                            "unit_b": unit_b,
                            "unit_family_a": family_a,
                            "unit_family_b": family_b,
                        },
                    )
                return None

            abs_diff = abs(canon_a - canon_b)
            scale = max(abs(canon_a), abs(canon_b))
            threshold = max(NUMERIC_ABS_EPSILON, NUMERIC_RELATIVE_TOLERANCE * scale)
            if abs_diff <= threshold:
                return None

            rel_diff = (abs_diff / scale) if scale > 0 else 1.0
            if rel_diff >= 0.50:
                severity = ContradictionSeverity.CRITICAL
            elif rel_diff >= 0.15:
                severity = ContradictionSeverity.HIGH
            else:
                severity = ContradictionSeverity.MEDIUM

            return _ConflictCandidate(
                contradiction_type=ContradictionType.NUMERIC_MISMATCH,
                severity=severity,
                explanation=(
                    f"Numeric conflict on '{norm_predicate}': {ev_a_name} states "
                    f"'{claim_a.value}{(' ' + unit_a) if unit_a else ''}' vs "
                    f"{ev_b_name} stating '{claim_b.value}{(' ' + unit_b) if unit_b else ''}' "
                    f"(relative difference {rel_diff:.1%} exceeds 2.0% tolerance)."
                ),
                details={
                    "predicate": norm_predicate,
                    "canonical_unit_family": family_a,
                    "canonical_value_a": round(canon_a, 6),
                    "canonical_value_b": round(canon_b, 6),
                    "relative_difference": round(rel_diff, 4),
                    "tolerance": NUMERIC_RELATIVE_TOLERANCE,
                },
            )

    # 2. Temporal / timestamp comparison
    ts_a = _parse_temporal(claim_a.value)
    ts_b = _parse_temporal(claim_b.value)
    if (
        ClaimType.TIMESTAMP in {claim_a.claim_type, claim_b.claim_type}
        or (ts_a is not None and ts_b is not None)
    ) and ts_a is not None and ts_b is not None:
        is_date_only_a, dt_a, date_a = ts_a
        is_date_only_b, dt_b, date_b = ts_b
        if is_date_only_a or is_date_only_b:
            day_delta = abs((date_a - date_b).days)
            if day_delta == 0:
                return None
            severity = (
                ContradictionSeverity.HIGH
                if day_delta >= 1
                else ContradictionSeverity.MEDIUM
            )
            return _ConflictCandidate(
                contradiction_type=ContradictionType.TIMESTAMP_MISMATCH,
                severity=severity,
                explanation=(
                    f"Date conflict on '{norm_predicate}': {ev_a_name} states "
                    f"'{claim_a.value}' whereas {ev_b_name} states '{claim_b.value}' "
                    f"({day_delta} day difference)."
                ),
                details={
                    "predicate": norm_predicate,
                    "utc_a": date_a.isoformat(),
                    "utc_b": date_b.isoformat(),
                    "delta_days": day_delta,
                },
            )

        delta_seconds = abs((dt_a - dt_b).total_seconds())
        if delta_seconds <= TIMESTAMP_TOLERANCE_SECONDS:
            return None
        severity = (
            ContradictionSeverity.HIGH
            if delta_seconds >= 86400.0
            else ContradictionSeverity.MEDIUM
        )
        return _ConflictCandidate(
            contradiction_type=ContradictionType.TIMESTAMP_MISMATCH,
            severity=severity,
            explanation=(
                f"Timestamp conflict on '{norm_predicate}': {ev_a_name} records "
                f"'{dt_a.isoformat()}' while {ev_b_name} records '{dt_b.isoformat()}' "
                f"({int(delta_seconds)}s difference exceeds 60s tolerance)."
            ),
            details={
                "predicate": norm_predicate,
                "utc_a": dt_a.isoformat(),
                "utc_b": dt_b.isoformat(),
                "delta_seconds": delta_seconds,
            },
        )

    # 3. Opposing status comparison
    norm_stat_a = _normalize_status_token(claim_a.value)
    norm_stat_b = _normalize_status_token(claim_b.value)
    in_known_status = (
        norm_stat_a in (_POSITIVE_STATUS | _NEGATIVE_STATUS)
        and norm_stat_b in (_POSITIVE_STATUS | _NEGATIVE_STATUS)
    )
    if (
        ClaimType.STATUS in {claim_a.claim_type, claim_b.claim_type}
        or in_known_status
    ):
        a_pos = norm_stat_a in _POSITIVE_STATUS
        a_neg = norm_stat_a in _NEGATIVE_STATUS
        b_pos = norm_stat_b in _POSITIVE_STATUS
        b_neg = norm_stat_b in _NEGATIVE_STATUS
        opposing_polarity = (a_pos and b_neg) or (a_neg and b_pos)
        distinct_status = (
            ClaimType.STATUS in {claim_a.claim_type, claim_b.claim_type}
            and norm_stat_a != norm_stat_b
        )
        if opposing_polarity or distinct_status:
            is_crit = bool(
                {norm_stat_a, norm_stat_b} & _CRITICAL_STATUS_TOKENS
            )
            severity = (
                ContradictionSeverity.CRITICAL
                if is_crit
                else ContradictionSeverity.HIGH
            )
            return _ConflictCandidate(
                contradiction_type=ContradictionType.STATUS_CONFLICT,
                severity=severity,
                explanation=(
                    f"Status conflict on '{norm_predicate}': {ev_a_name} asserts "
                    f"'{claim_a.value}' whereas {ev_b_name} asserts '{claim_b.value}'."
                ),
                details={
                    "predicate": norm_predicate,
                    "status_a": norm_stat_a,
                    "status_b": norm_stat_b,
                    "opposing_polarity": opposing_polarity,
                },
            )
        return None

    # 4. Categorical / statement value mismatch
    norm_val_a = re.sub(r"\s+", " ", claim_a.value.strip().lower())
    norm_val_b = re.sub(r"\s+", " ", claim_b.value.strip().lower())
    if not norm_val_a or not norm_val_b or norm_val_a == norm_val_b:
        return None

    severity = (
        ContradictionSeverity.HIGH
        if claim_a.confidence >= 0.80 and claim_b.confidence >= 0.80
        else ContradictionSeverity.MEDIUM
    )
    return _ConflictCandidate(
        contradiction_type=ContradictionType.CATEGORICAL_CONFLICT,
        severity=severity,
        explanation=(
            f"Categorical/statement conflict on '{norm_predicate}': {ev_a_name} states "
            f"'{claim_a.value}' while {ev_b_name} states '{claim_b.value}'."
        ),
        details={
            "predicate": norm_predicate,
            "normalized_value_a": norm_val_a,
            "normalized_value_b": norm_val_b,
        },
    )


def _to_claim_summary(
    claim: EvidenceClaim,
    evidence_by_id: dict[uuid.UUID, EvidenceItem],
) -> ContradictionClaimSummary:
    ev = evidence_by_id[claim.evidence_id]
    return ContradictionClaimSummary(
        claim_id=claim.id,
        evidence_id=claim.evidence_id,
        original_filename=ev.original_filename,
        subject=claim.subject,
        predicate=claim.predicate,
        value=claim.value,
        unit=claim.unit,
        confidence=claim.confidence,
        source_excerpt=claim.source_excerpt,
    )


def _serialize_contradictions(
    contradictions: list[Contradiction],
    claims_by_id: dict[uuid.UUID, EvidenceClaim],
    evidence_by_id: dict[uuid.UUID, EvidenceItem],
) -> list[ContradictionResponse]:
    items: list[ContradictionResponse] = []
    for c in contradictions:
        claim_a = claims_by_id.get(c.claim_a_id)
        claim_b = claims_by_id.get(c.claim_b_id)
        items.append(
            ContradictionResponse(
                id=c.id,
                case_id=c.case_id,
                claim_a_id=c.claim_a_id,
                claim_b_id=c.claim_b_id,
                contradiction_type=c.contradiction_type,
                severity=c.severity,
                status=c.status,
                explanation=c.explanation,
                details=c.details,
                detector_name=c.detector_name,
                created_at=c.created_at,
                updated_at=c.updated_at,
                claim_a=(
                    _to_claim_summary(claim_a, evidence_by_id)
                    if claim_a is not None and claim_a.evidence_id in evidence_by_id
                    else None
                ),
                claim_b=(
                    _to_claim_summary(claim_b, evidence_by_id)
                    if claim_b is not None and claim_b.evidence_id in evidence_by_id
                    else None
                ),
            )
        )
    return items


def detect_case_contradictions(
    db: Session,
    *,
    case_id: uuid.UUID,
) -> tuple[int, list[ContradictionResponse]]:
    """Run idempotent deterministic cross-evidence contradiction detection."""
    case = db.scalar(select(Case).where(Case.id == case_id))
    if case is None:
        raise NotFoundError("Case not found.")

    evidence_items = list(
        db.scalars(
            select(EvidenceItem).where(EvidenceItem.case_id == case.id)
        ).all()
    )
    evidence_by_id = {ev.id: ev for ev in evidence_items}

    all_claims = list(
        db.scalars(
            select(EvidenceClaim)
            .where(EvidenceClaim.case_id == case.id)
            .order_by(EvidenceClaim.created_at.asc(), EvidenceClaim.id.asc())
        ).all()
    )
    claims_by_id = {c.id: c for c in all_claims}

    active_claims = [
        claim
        for claim in all_claims
        if claim.predicate != "mock_modality_placeholder"
        and evidence_by_id[claim.evidence_id].upload_status
        not in {UploadStatus.QUARANTINED, UploadStatus.FAILED}
    ]

    grouped: dict[str, list[EvidenceClaim]] = defaultdict(list)
    for claim in active_claims:
        grouped[normalize_predicate(claim.predicate)].append(claim)

    existing_rows = list(
        db.scalars(
            select(Contradiction).where(Contradiction.case_id == case.id)
        ).all()
    )
    existing_by_pair: dict[tuple[uuid.UUID, uuid.UUID], Contradiction] = {
        (row.claim_a_id, row.claim_b_id): row for row in existing_rows
    }

    newly_detected = 0
    for norm_pred in sorted(grouped.keys()):
        bucket = grouped[norm_pred]
        for idx, left in enumerate(bucket):
            for right in bucket[idx + 1 :]:
                if left.evidence_id == right.evidence_id:
                    continue

                if left.id.hex < right.id.hex:
                    canon_a, canon_b = left, right
                else:
                    canon_a, canon_b = right, left

                candidate = _evaluate_claim_pair(
                    canon_a,
                    canon_b,
                    norm_pred,
                    evidence_by_id,
                )
                if candidate is None:
                    continue

                pair_key = (canon_a.id, canon_b.id)
                existing = existing_by_pair.get(pair_key)
                if existing is not None:
                    if existing.status == ContradictionStatus.OPEN:
                        existing.contradiction_type = candidate.contradiction_type
                        existing.severity = candidate.severity
                        existing.explanation = candidate.explanation
                        existing.details = candidate.details
                        existing.detector_name = DETECTOR_NAME
                    continue

                created = Contradiction(
                    case_id=case.id,
                    claim_a_id=canon_a.id,
                    claim_b_id=canon_b.id,
                    contradiction_type=candidate.contradiction_type,
                    severity=candidate.severity,
                    status=ContradictionStatus.OPEN,
                    explanation=candidate.explanation,
                    details=candidate.details,
                    detector_name=DETECTOR_NAME,
                )
                db.add(created)
                existing_by_pair[pair_key] = created
                newly_detected += 1

    db.flush()

    all_contradictions = list(
        db.scalars(
            select(Contradiction)
            .where(Contradiction.case_id == case.id)
            .order_by(Contradiction.created_at.asc(), Contradiction.id.asc())
        ).all()
    )
    return newly_detected, _serialize_contradictions(
        all_contradictions, claims_by_id, evidence_by_id
    )


def list_case_contradictions(
    db: Session,
    *,
    case_id: uuid.UUID,
    status_filter: ContradictionStatus | None = None,
) -> ContradictionListResponse:
    """List contradictions for a case with full claim provenance summaries."""
    case = db.scalar(select(Case).where(Case.id == case_id))
    if case is None:
        raise NotFoundError("Case not found.")

    evidence_by_id = {
        ev.id: ev
        for ev in db.scalars(
            select(EvidenceItem).where(EvidenceItem.case_id == case.id)
        ).all()
    }
    claims_by_id = {
        claim.id: claim
        for claim in db.scalars(
            select(EvidenceClaim).where(EvidenceClaim.case_id == case.id)
        ).all()
    }

    stmt = (
        select(Contradiction)
        .where(Contradiction.case_id == case.id)
        .order_by(Contradiction.created_at.asc(), Contradiction.id.asc())
    )
    if status_filter is not None:
        stmt = stmt.where(Contradiction.status == status_filter)

    rows = list(db.scalars(stmt).all())
    open_count = sum(1 for row in rows if row.status == ContradictionStatus.OPEN)
    serialized = _serialize_contradictions(rows, claims_by_id, evidence_by_id)
    return ContradictionListResponse(
        case_id=case.id,
        total=len(serialized),
        open_count=open_count,
        items=serialized,
    )
