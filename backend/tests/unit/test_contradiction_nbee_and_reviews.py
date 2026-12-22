from __future__ import annotations

import hashlib
import uuid
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from alembic import command
from app.db.base import Base
from app.db.enums import (
    ClaimType,
    ContradictionSeverity,
    ContradictionStatus,
    ContradictionType,
    EvidenceModality,
    RequirementPriority,
    RequirementStatus,
    ReviewDecision,
    UploadStatus,
    UserRole,
)
from app.db.models import (
    Case,
    Contradiction,
    EvidenceClaim,
    EvidenceItem,
    HumanReview,
    Requirement,
    User,
)
from app.db.session import ImmutableRecordError, build_engine
from app.services.contradiction_service import detect_case_contradictions
from app.services.recommendation_service import build_case_recommendations


def _sha256(seed: str) -> str:
    return hashlib.sha256(seed.encode("utf-8")).hexdigest()


def _seed_case_and_user(db: Session) -> tuple[User, Case]:
    user = User(
        email=f"inv-{uuid.uuid4().hex[:8]}@example.com",
        full_name="Investigator",
        role=UserRole.INVESTIGATOR,
    )
    db.add(user)
    db.flush()
    case = Case(
        case_code=f"CASE-{uuid.uuid4().hex[:8]}",
        title="Deterministic Conflict Test Case",
        created_by_id=user.id,
    )
    db.add(case)
    db.flush()
    return user, case


def _add_evidence(
    db: Session,
    *,
    case: Case,
    user: User,
    filename: str,
    status: UploadStatus = UploadStatus.PROCESSED,
    modality: EvidenceModality = EvidenceModality.TEXT,
) -> EvidenceItem:
    ev = EvidenceItem(
        case_id=case.id,
        uploaded_by_id=user.id,
        original_filename=filename,
        storage_key=f"{case.id}/{uuid.uuid4().hex}_{filename}",
        mime_type="text/plain",
        file_size_bytes=128,
        sha256_hash=_sha256(f"{filename}:{uuid.uuid4().hex}"),
        modality=modality,
        upload_status=status,
    )
    db.add(ev)
    db.flush()
    return ev


def _add_claim(
    db: Session,
    *,
    case: Case,
    ev: EvidenceItem,
    user: User,
    claim_type: ClaimType,
    predicate: str,
    value: str,
    unit: str | None = None,
    confidence: float = 0.9,
    extractor_mode: str = "deterministic_local",
    subject: str | None = None,
) -> EvidenceClaim:
    claim = EvidenceClaim(
        case_id=case.id,
        evidence_id=ev.id,
        claim_type=claim_type,
        subject=subject or ev.original_filename,
        predicate=predicate,
        value=value,
        unit=unit,
        confidence=confidence,
        source_excerpt=f"{predicate}: {value}{(' ' + unit) if unit else ''}",
        source_location={"line": 1},
        extractor_name="unit_fixture",
        extractor_mode=extractor_mode,
        created_by_id=user.id,
    )
    db.add(claim)
    db.flush()
    return claim


def test_numeric_unit_conversion_and_tolerance(tmp_path: Path) -> None:
    engine = build_engine(f"sqlite+pysqlite:///{(tmp_path / 'num.db').as_posix()}")
    Base.metadata.create_all(engine)
    session_factory: sessionmaker[Session] = sessionmaker(
        bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
    )

    with session_factory() as db:
        user, case = _seed_case_and_user(db)
        ev_a = _add_evidence(db, case=case, user=user, filename="sensor_a.txt")
        ev_b = _add_evidence(db, case=case, user=user, filename="sensor_b.txt")

        # Compatible unit conversions within tolerance -> no contradiction
        _add_claim(
            db,
            case=case,
            ev=ev_a,
            user=user,
            claim_type=ClaimType.MEASUREMENT,
            predicate="mass_load",
            value="1000",
            unit="g",
        )
        _add_claim(
            db,
            case=case,
            ev=ev_b,
            user=user,
            claim_type=ClaimType.MEASUREMENT,
            predicate="mass_load",
            value="1.0",
            unit="kg",
        )
        _add_claim(
            db,
            case=case,
            ev=ev_a,
            user=user,
            claim_type=ClaimType.MEASUREMENT,
            predicate="boiler_temp",
            value="100.0",
            unit="C",
        )
        _add_claim(
            db,
            case=case,
            ev=ev_b,
            user=user,
            claim_type=ClaimType.MEASUREMENT,
            predicate="boiler_temp",
            value="212.0",
            unit="F",
        )
        # Tolerance check: 42.5 C vs 43.0 C (~1.16% <= 2%) -> no contradiction
        _add_claim(
            db,
            case=case,
            ev=ev_a,
            user=user,
            claim_type=ClaimType.MEASUREMENT,
            predicate="ambient_temp",
            value="42.5",
            unit="C",
        )
        _add_claim(
            db,
            case=case,
            ev=ev_b,
            user=user,
            claim_type=ClaimType.MEASUREMENT,
            predicate="ambient_temp",
            value="43.0",
            unit="C",
        )
        # Conflict: 42.5 C vs 68.0 C -> triggers NUMERIC_MISMATCH
        _add_claim(
            db,
            case=case,
            ev=ev_a,
            user=user,
            claim_type=ClaimType.MEASUREMENT,
            predicate="core_temp",
            value="42.5",
            unit="C",
        )
        _add_claim(
            db,
            case=case,
            ev=ev_b,
            user=user,
            claim_type=ClaimType.MEASUREMENT,
            predicate="core_temp",
            value="68.0",
            unit="C",
        )
        db.commit()

        newly_detected, contradictions = detect_case_contradictions(db, case_id=case.id)
        db.commit()

        assert newly_detected == 1
        assert len(contradictions) == 1
        assert contradictions[0].contradiction_type == ContradictionType.NUMERIC_MISMATCH
        assert contradictions[0].severity == ContradictionSeverity.HIGH
        assert contradictions[0].details["predicate"] == "core_temp"
    engine.dispose()


def test_timestamp_status_categorical_and_exclusions(tmp_path: Path) -> None:
    engine = build_engine(f"sqlite+pysqlite:///{(tmp_path / 'rules.db').as_posix()}")
    Base.metadata.create_all(engine)
    session_factory: sessionmaker[Session] = sessionmaker(
        bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
    )

    with session_factory() as db:
        user, case = _seed_case_and_user(db)
        ev_a = _add_evidence(db, case=case, user=user, filename="log_a.txt")
        ev_b = _add_evidence(db, case=case, user=user, filename="log_b.txt")
        ev_quarantined = _add_evidence(
            db,
            case=case,
            user=user,
            filename="bad.txt",
            status=UploadStatus.QUARANTINED,
        )

        # Equivalent UTC timestamp -> NO contradiction
        _add_claim(
            db,
            case=case,
            ev=ev_a,
            user=user,
            claim_type=ClaimType.TIMESTAMP,
            predicate="closed_at",
            value="2026-12-20T10:30:00Z",
        )
        _add_claim(
            db,
            case=case,
            ev=ev_b,
            user=user,
            claim_type=ClaimType.TIMESTAMP,
            predicate="closed_at",
            value="2026-12-20T10:30:00+00:00",
        )
        # Conflicting timestamps (>60s) -> TIMESTAMP_MISMATCH
        _add_claim(
            db,
            case=case,
            ev=ev_a,
            user=user,
            claim_type=ClaimType.TIMESTAMP,
            predicate="observed_at",
            value="2026-12-20T10:30:00Z",
        )
        _add_claim(
            db,
            case=case,
            ev=ev_b,
            user=user,
            claim_type=ClaimType.TIMESTAMP,
            predicate="observed_at",
            value="2026-12-20T10:35:00Z",
        )
        # Status conflict -> STATUS_CONFLICT (CRITICAL)
        _add_claim(
            db,
            case=case,
            ev=ev_a,
            user=user,
            claim_type=ClaimType.STATUS,
            predicate="status",
            value="SAFE",
        )
        _add_claim(
            db,
            case=case,
            ev=ev_b,
            user=user,
            claim_type=ClaimType.STATUS,
            predicate="status",
            value="UNSAFE",
        )
        # Categorical conflict -> CATEGORICAL_CONFLICT
        _add_claim(
            db,
            case=case,
            ev=ev_a,
            user=user,
            claim_type=ClaimType.STATEMENT,
            predicate="inspector",
            value="Valve-A",
        )
        _add_claim(
            db,
            case=case,
            ev=ev_b,
            user=user,
            claim_type=ClaimType.STATEMENT,
            predicate="inspector",
            value="Valve-B",
        )
        # Mock placeholder banners & quarantined claims must NEVER produce contradictions
        _add_claim(
            db,
            case=case,
            ev=ev_a,
            user=user,
            claim_type=ClaimType.OBSERVATION,
            predicate="mock_modality_placeholder",
            value="[MOCK OCR] file A",
            extractor_mode="mock",
        )
        _add_claim(
            db,
            case=case,
            ev=ev_b,
            user=user,
            claim_type=ClaimType.OBSERVATION,
            predicate="mock_modality_placeholder",
            value="[MOCK OCR] file B",
            extractor_mode="mock",
        )
        _add_claim(
            db,
            case=case,
            ev=ev_quarantined,
            user=user,
            claim_type=ClaimType.STATUS,
            predicate="quarantined_check",
            value="PASS",
        )
        _add_claim(
            db,
            case=case,
            ev=ev_a,
            user=user,
            claim_type=ClaimType.STATUS,
            predicate="quarantined_check",
            value="FAIL",
        )
        db.commit()

        newly_detected, items = detect_case_contradictions(db, case_id=case.id)
        db.commit()

        assert newly_detected == 3
        types = {item.contradiction_type for item in items}
        assert types == {
            ContradictionType.TIMESTAMP_MISMATCH,
            ContradictionType.STATUS_CONFLICT,
            ContradictionType.CATEGORICAL_CONFLICT,
        }
    engine.dispose()


def test_contradiction_constraints_idempotency_and_review_immutability(
    tmp_path: Path,
) -> None:
    engine = build_engine(f"sqlite+pysqlite:///{(tmp_path / 'immut.db').as_posix()}")
    Base.metadata.create_all(engine)
    session_factory: sessionmaker[Session] = sessionmaker(
        bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
    )

    with session_factory() as db:
        user, case = _seed_case_and_user(db)
        reviewer = User(
            email="rev@example.com",
            full_name="Reviewer",
            role=UserRole.REVIEWER,
        )
        db.add(reviewer)
        ev_a = _add_evidence(db, case=case, user=user, filename="a.txt")
        ev_b = _add_evidence(db, case=case, user=user, filename="b.txt")
        c1 = _add_claim(
            db,
            case=case,
            ev=ev_a,
            user=user,
            claim_type=ClaimType.STATUS,
            predicate="status",
            value="PASS",
        )
        c2 = _add_claim(
            db,
            case=case,
            ev=ev_b,
            user=user,
            claim_type=ClaimType.STATUS,
            predicate="status",
            value="FAIL",
        )
        db.commit()

        # Non-canonical ordering (larger UUID in claim_a_id) must fail CheckConstraint
        high_id, low_id = (c1.id, c2.id) if c1.id.hex > c2.id.hex else (c2.id, c1.id)
        bad_order = Contradiction(
            case_id=case.id,
            claim_a_id=high_id,
            claim_b_id=low_id,
            contradiction_type=ContradictionType.STATUS_CONFLICT,
            severity=ContradictionSeverity.CRITICAL,
            status=ContradictionStatus.OPEN,
            explanation="Invalid ordering",
            details={},
            detector_name="test",
        )
        db.add(bad_order)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()

        first_new, first_items = detect_case_contradictions(db, case_id=case.id)
        db.commit()
        assert first_new == 1
        assert len(first_items) == 1

        # Re-running is idempotent and preserves resolved status
        stored_c = db.get(Contradiction, first_items[0].id)
        assert stored_c is not None
        stored_c.status = ContradictionStatus.RESOLVED
        db.commit()

        second_new, second_items = detect_case_contradictions(db, case_id=case.id)
        db.commit()
        assert second_new == 0
        assert len(second_items) == 1
        assert second_items[0].status == ContradictionStatus.RESOLVED

        # Contradiction delete blocked by before_flush guard
        db.delete(stored_c)
        with pytest.raises(ImmutableRecordError):
            db.flush()
        db.rollback()

        # Blank rationale rejected by CheckConstraint
        blank_rev = HumanReview(
            case_id=case.id,
            contradiction_id=stored_c.id,
            reviewer_id=reviewer.id,
            decision=ReviewDecision.RESOLVE_CONTRADICTION,
            rationale="   ",
        )
        db.add(blank_rev)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()

        review = HumanReview(
            case_id=case.id,
            contradiction_id=stored_c.id,
            reviewer_id=reviewer.id,
            decision=ReviewDecision.RESOLVE_CONTRADICTION,
            rationale="Verified with calibrated backup gauge.",
        )
        db.add(review)
        db.commit()

        review.rationale = "Rewritten later"
        with pytest.raises(ImmutableRecordError):
            db.flush()
        db.rollback()

        db.delete(review)
        with pytest.raises(ImmutableRecordError):
            db.flush()
        db.rollback()
    engine.dispose()


def test_nbee_deterministic_ranking_and_drop_off(tmp_path: Path) -> None:
    engine = build_engine(f"sqlite+pysqlite:///{(tmp_path / 'nbee.db').as_posix()}")
    Base.metadata.create_all(engine)
    session_factory: sessionmaker[Session] = sessionmaker(
        bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
    )

    with session_factory() as db:
        user, case = _seed_case_and_user(db)
        ev_quar = _add_evidence(
            db,
            case=case,
            user=user,
            filename="corrupted.pdf",
            status=UploadStatus.QUARANTINED,
            modality=EvidenceModality.DOCUMENT,
        )
        ev_unverified = _add_evidence(
            db,
            case=case,
            user=user,
            filename="pending.txt",
            status=UploadStatus.STORED,
        )
        ev_a = _add_evidence(db, case=case, user=user, filename="a.txt")
        ev_b = _add_evidence(db, case=case, user=user, filename="b.txt")

        req_crit = Requirement(
            case_id=case.id,
            requirement_code="REQ-CRIT",
            title="Critical Primary Receipt",
            expected_modality=EvidenceModality.DOCUMENT,
            priority=RequirementPriority.CRITICAL,
            status=RequirementStatus.MISSING,
            created_by_id=user.id,
        )
        req_linked = Requirement(
            case_id=case.id,
            requirement_code="REQ-LINK",
            title="Quarantined Link",
            expected_modality=EvidenceModality.DOCUMENT,
            priority=RequirementPriority.MEDIUM,
            status=RequirementStatus.SATISFIED,
            satisfied_by_evidence_id=ev_quar.id,
            created_by_id=user.id,
        )
        db.add_all([req_crit, req_linked])

        c1 = _add_claim(
            db,
            case=case,
            ev=ev_a,
            user=user,
            claim_type=ClaimType.STATUS,
            predicate="safety_status",
            value="SAFE",
            confidence=0.95,
            extractor_mode="deterministic_local",
        )
        c2 = _add_claim(
            db,
            case=case,
            ev=ev_b,
            user=user,
            claim_type=ClaimType.STATUS,
            predicate="safety_status",
            value="UNSAFE",
            confidence=0.95,
            extractor_mode="deterministic_local",
        )
        _add_claim(
            db,
            case=case,
            ev=ev_a,
            user=user,
            claim_type=ClaimType.OBSERVATION,
            predicate="mock_modality_placeholder",
            value="[MOCK OCR]",
            confidence=0.65,
            extractor_mode="mock",
        )
        db.commit()

        detect_case_contradictions(db, case_id=case.id)
        db.commit()

        recs = build_case_recommendations(db, case_id=case.id)
        categories = [item.category for item in recs.items]
        assert categories == [
            "quarantined_or_failed_evidence",
            "open_contradiction",
            "missing_requirement",
            "unverified_or_unprocessed_evidence",
            "low_confidence_or_mock_claim",
        ]
        assert recs.items[0].priority_score == 95
        assert recs.items[1].priority_score >= 92
        assert str(ev_unverified.id) == recs.items[3].linked_ids["evidence_id"]

        # Resolve contradiction and verify NBEE drops open_contradiction item
        low_id, high_id = (c1.id, c2.id) if c1.id.hex < c2.id.hex else (c2.id, c1.id)
        row = db.query(Contradiction).filter_by(claim_a_id=low_id, claim_b_id=high_id).one()
        row.status = ContradictionStatus.RESOLVED
        db.commit()

        recs_after = build_case_recommendations(db, case_id=case.id)
        assert "open_contradiction" not in [item.category for item in recs_after.items]
    engine.dispose()


def test_alembic_0003_upgrade_and_downgrade_roundtrip(tmp_path: Path) -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    db_file = tmp_path / "alembic_0003.db"
    db_url = f"sqlite+pysqlite:///{db_file.as_posix()}"

    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(cfg, "head")
    engine = build_engine(db_url)
    tables_head = set(inspect(engine).get_table_names())
    assert {"contradictions", "human_reviews"}.issubset(tables_head)
    engine.dispose()

    command.downgrade(cfg, "0002_add_evidence_claims")
    engine = build_engine(db_url)
    tables_0002 = set(inspect(engine).get_table_names())
    assert "contradictions" not in tables_0002
    assert "human_reviews" not in tables_0002
    assert "evidence_claims" in tables_0002
    engine.dispose()

    command.upgrade(cfg, "head")
    engine = build_engine(db_url)
    assert {"contradictions", "human_reviews"}.issubset(set(inspect(engine).get_table_names()))
    engine.dispose()
