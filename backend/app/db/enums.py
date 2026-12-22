from enum import StrEnum


class UserRole(StrEnum):
    """Role-based access control roles."""

    ADMIN = "admin"
    INVESTIGATOR = "investigator"
    REVIEWER = "reviewer"
    VIEWER = "viewer"


class CaseStatus(StrEnum):
    """Lifecycle states for an incident/verification case."""

    OPEN = "open"
    IN_REVIEW = "in_review"
    NEEDS_EVIDENCE = "needs_evidence"
    CLOSED = "closed"
    ARCHIVED = "archived"


class EvidenceModality(StrEnum):
    """Supported evidence modalities."""

    DOCUMENT = "document"
    IMAGE = "image"
    AUDIO = "audio"
    TEXT = "text"
    OTHER = "other"


class UploadStatus(StrEnum):
    """Immutable evidence intake and processing lifecycle statuses."""

    PENDING = "pending"
    STORED = "stored"
    VERIFIED = "verified"
    PROCESSING = "processing"
    PROCESSED = "processed"
    FAILED = "failed"
    QUARANTINED = "quarantined"


class RequirementPriority(StrEnum):
    """Priority ranking for case evidence requirements."""

    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class RequirementStatus(StrEnum):
    """Verification status of a case evidence requirement."""

    MISSING = "missing"
    PARTIAL = "partial"
    SATISFIED = "satisfied"
    CONFLICTED = "conflicted"
    WAIVED = "waived"


class ClaimType(StrEnum):
    """Structured claim categories extracted from evidence items."""

    MEASUREMENT = "measurement"
    TIMESTAMP = "timestamp"
    STATUS = "status"
    ENTITY = "entity"
    STATEMENT = "statement"
    OBSERVATION = "observation"


class ContradictionType(StrEnum):
    """Deterministic categories of cross-source claim contradictions."""

    NUMERIC_MISMATCH = "numeric_mismatch"
    TIMESTAMP_MISMATCH = "timestamp_mismatch"
    STATUS_CONFLICT = "status_conflict"
    CATEGORICAL_CONFLICT = "categorical_conflict"


class ContradictionSeverity(StrEnum):
    """Severity ranking for detected evidence contradictions."""

    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class ContradictionStatus(StrEnum):
    """Lifecycle states for detected contradictions under human review."""

    OPEN = "open"
    RESOLVED = "resolved"
    DISMISSED = "dismissed"
    REQUIRES_CORROBORATION = "requires_corroboration"


class ReviewDecision(StrEnum):
    """Governance decisions recorded by authorized reviewers."""

    APPROVE_CASE = "approve_case"
    REQUEST_MORE_EVIDENCE = "request_more_evidence"
    RESOLVE_CONTRADICTION = "resolve_contradiction"
    DISMISS_CONTRADICTION = "dismiss_contradiction"
    MARK_REQUIRES_CORROBORATION = "mark_requires_corroboration"
    ESCALATE_CASE = "escalate_case"
