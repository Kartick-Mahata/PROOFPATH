from __future__ import annotations

import hashlib
import uuid
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from alembic import command
from app.db.base import Base
from app.db.enums import (
    CaseStatus,
    EvidenceModality,
    RequirementPriority,
    RequirementStatus,
    UploadStatus,
    UserRole,
)
from app.db.models import AuditLog, Case, EvidenceItem, Requirement, User
from app.db.session import ImmutableRecordError, build_engine


def _sha256_hex(label: str) -> str:
    return hashlib.sha256(label.encode("utf-8")).hexdigest()


def _make_session_factory(tmp_path: Path) -> sessionmaker:
    db_file = tmp_path / "test_proofpath.db"
    engine = build_engine(f"sqlite+pysqlite:///{db_file.as_posix()}")
    Base.metadata.create_all(engine)
    return sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def test_sqlite_foreign_keys_pragma_enabled_and_enforced(tmp_path: Path) -> None:
    session_factory = _make_session_factory(tmp_path)
    with session_factory() as db:
        fk_enabled = db.execute(text("PRAGMA foreign_keys")).scalar_one()
        assert fk_enabled == 1

        orphan_case = Case(
            case_code="CASE-ORPHAN-1",
            title="Orphan Case",
            created_by_id=uuid.uuid4(),
        )
        db.add(orphan_case)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()


def test_evidence_constraints_and_case_scoped_dedup(tmp_path: Path) -> None:
    session_factory = _make_session_factory(tmp_path)
    digest = _sha256_hex("sample-invoice-pdf")

    with session_factory() as db:
        user = User(
            email="investigator@example.com",
            full_name="Test Investigator",
            role=UserRole.INVESTIGATOR,
        )
        db.add(user)
        db.flush()

        case_a = Case(
            case_code="CASE-A",
            title="Case A",
            status=CaseStatus.OPEN,
            created_by_id=user.id,
        )
        case_b = Case(
            case_code="CASE-B",
            title="Case B",
            status=CaseStatus.OPEN,
            created_by_id=user.id,
        )
        db.add_all([case_a, case_b])
        db.flush()

        item_a1 = EvidenceItem(
            case_id=case_a.id,
            uploaded_by_id=user.id,
            original_filename="invoice.pdf",
            storage_key=f"{case_a.id}/item1.pdf",
            mime_type="application/pdf",
            file_size_bytes=1024,
            sha256_hash=digest,
            modality=EvidenceModality.DOCUMENT,
            upload_status=UploadStatus.STORED,
            provenance_metadata={"pages": 2},
        )
        db.add(item_a1)
        db.commit()

        # Duplicate SHA-256 inside the same case must be rejected.
        dup_in_same_case = EvidenceItem(
            case_id=case_a.id,
            uploaded_by_id=user.id,
            original_filename="invoice_copy.pdf",
            storage_key=f"{case_a.id}/item2.pdf",
            mime_type="application/pdf",
            file_size_bytes=1024,
            sha256_hash=digest,
            modality=EvidenceModality.DOCUMENT,
        )
        db.add(dup_in_same_case)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()

        # Same bytes in a different case are allowed with independent chain-of-custody.
        item_b1 = EvidenceItem(
            case_id=case_b.id,
            uploaded_by_id=user.id,
            original_filename="invoice.pdf",
            storage_key=f"{case_b.id}/item1.pdf",
            mime_type="application/pdf",
            file_size_bytes=1024,
            sha256_hash=digest,
            modality=EvidenceModality.DOCUMENT,
        )
        db.add(item_b1)
        db.commit()

        # Check constraints reject zero size and malformed SHA-256 length.
        bad_size = EvidenceItem(
            case_id=case_b.id,
            uploaded_by_id=user.id,
            original_filename="empty.txt",
            storage_key=f"{case_b.id}/empty.txt",
            mime_type="text/plain",
            file_size_bytes=0,
            sha256_hash=_sha256_hex("empty"),
            modality=EvidenceModality.TEXT,
        )
        db.add(bad_size)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()

        bad_hash = EvidenceItem(
            case_id=case_b.id,
            uploaded_by_id=user.id,
            original_filename="badhash.txt",
            storage_key=f"{case_b.id}/badhash.txt",
            mime_type="text/plain",
            file_size_bytes=12,
            sha256_hash="not-64-chars",
            modality=EvidenceModality.TEXT,
        )
        db.add(bad_hash)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()


def test_audit_log_and_evidence_immutability_guards(tmp_path: Path) -> None:
    session_factory = _make_session_factory(tmp_path)

    with session_factory() as db:
        user = User(email="auditor@example.com", full_name="Auditor")
        db.add(user)
        db.flush()

        case = Case(
            case_code="CASE-IMMUT-1",
            title="Immutability Case",
            created_by_id=user.id,
        )
        db.add(case)
        db.flush()

        evidence = EvidenceItem(
            case_id=case.id,
            uploaded_by_id=user.id,
            original_filename="audio.wav",
            storage_key=f"{case.id}/audio.wav",
            mime_type="audio/wav",
            file_size_bytes=2048,
            sha256_hash=_sha256_hex("audio-bytes"),
            modality=EvidenceModality.AUDIO,
            upload_status=UploadStatus.PENDING,
        )
        db.add(evidence)
        db.flush()

        requirement = Requirement(
            case_id=case.id,
            requirement_code="REQ-01",
            title="Dispatch audio recording",
            expected_modality=EvidenceModality.AUDIO,
            priority=RequirementPriority.HIGH,
            status=RequirementStatus.SATISFIED,
            satisfied_by_evidence_id=evidence.id,
            rationale="Primary audio submitted.",
            created_by_id=user.id,
        )
        audit = AuditLog(
            case_id=case.id,
            evidence_id=evidence.id,
            actor_id=user.id,
            actor_type="user",
            action="evidence.ingested",
            resource_type="evidence_item",
            resource_id=str(evidence.id),
            details={"sha256_prefix": evidence.sha256_hash[:12]},
        )
        db.add_all([requirement, audit])
        db.commit()

        # Allowed lifecycle status transition.
        evidence.upload_status = UploadStatus.VERIFIED
        db.commit()
        assert evidence.upload_status == UploadStatus.VERIFIED

        # Disallowed immutable field mutation.
        evidence.sha256_hash = _sha256_hex("tampered")
        with pytest.raises(ImmutableRecordError):
            db.flush()
        db.rollback()

        # Disallowed deletion of EvidenceItem.
        db.delete(evidence)
        with pytest.raises(ImmutableRecordError):
            db.flush()
        db.rollback()

        # Disallowed mutation of AuditLog.
        audit.action = "tampered.action"
        with pytest.raises(ImmutableRecordError):
            db.flush()
        db.rollback()

        # Disallowed deletion of AuditLog.
        db.delete(audit)
        with pytest.raises(ImmutableRecordError):
            db.flush()
        db.rollback()

        # ON DELETE RESTRICT blocks deleting User referenced by Case/Evidence/AuditLog.
        db.delete(user)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()


def test_alembic_upgrade_and_downgrade_roundtrip(tmp_path: Path) -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    db_file = tmp_path / "alembic_roundtrip.db"
    db_url = f"sqlite+pysqlite:///{db_file.as_posix()}"

    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(cfg, "head")
    engine = build_engine(db_url)
    tables_at_head = set(inspect(engine).get_table_names())
    assert {
        "users",
        "cases",
        "evidence_items",
        "requirements",
        "audit_logs",
    }.issubset(tables_at_head)
    engine.dispose()

    command.downgrade(cfg, "base")
    engine = build_engine(db_url)
    tables_at_base = set(inspect(engine).get_table_names())
    assert tables_at_base.issubset({"alembic_version"})
    engine.dispose()
