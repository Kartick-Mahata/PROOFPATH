from __future__ import annotations

import hashlib
import io
import uuid
from pathlib import Path

import google.genai as google_genai
import pytest
from alembic.config import Config
from pypdf import PdfWriter
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from alembic import command
from app.core.config import Settings
from app.core.exceptions import AuthorizationError
from app.db.base import Base
from app.db.enums import (
    ClaimType,
    EvidenceModality,
    RequirementPriority,
    RequirementStatus,
    UploadStatus,
    UserRole,
)
from app.db.models import Case, EvidenceClaim, EvidenceItem, Requirement, User
from app.db.session import ImmutableRecordError, build_engine
from app.services.extraction.claim_extractor import (
    MockStructuredClaimExtractor,
    get_claim_extraction_service,
)
from app.services.extraction.document_extractor import LocalDocumentTextExtractor
from app.services.extraction.ocr_service import MockOCRService
from app.services.graph_service import build_case_evidence_graph


def _sha256(label: str) -> str:
    return hashlib.sha256(label.encode("utf-8")).hexdigest()


def _make_blank_pdf() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_local_text_json_and_blank_pdf_extractors(tmp_path: Path) -> None:
    doc_extractor = LocalDocumentTextExtractor()
    claim_extractor = MockStructuredClaimExtractor()

    txt_path = tmp_path / "inspection.txt"
    txt_path.write_text(
        "temperature: 42.5 C\nobserved_at: 2026-12-20T10:30:00Z\nstatus: FAILED\ninspector: Jane Doe\n",
        encoding="utf-8",
    )
    txt_ev = EvidenceItem(
        id=uuid.uuid4(),
        case_id=uuid.uuid4(),
        uploaded_by_id=uuid.uuid4(),
        original_filename="inspection.txt",
        storage_key="c/inspection.txt",
        mime_type="text/plain",
        file_size_bytes=txt_path.stat().st_size,
        sha256_hash=_sha256("txt"),
        modality=EvidenceModality.TEXT,
        upload_status=UploadStatus.STORED,
    )
    segments, warnings = doc_extractor.extract(txt_ev, txt_path)
    assert warnings == []
    assert len(segments) == 4
    claims = claim_extractor.extract_claims(txt_ev, segments)
    assert [c.claim_type for c in claims] == [
        ClaimType.MEASUREMENT,
        ClaimType.TIMESTAMP,
        ClaimType.STATUS,
        ClaimType.STATEMENT,
    ]
    assert claims[0].predicate == "temperature"
    assert claims[0].value == "42.5"
    assert claims[0].unit == "C"

    json_path = tmp_path / "telemetry.json"
    json_path.write_text('{"sensor": {"pressure": "120 psi"}}', encoding="utf-8")
    json_ev = EvidenceItem(
        id=uuid.uuid4(),
        case_id=uuid.uuid4(),
        uploaded_by_id=uuid.uuid4(),
        original_filename="telemetry.json",
        storage_key="c/telemetry.json",
        mime_type="application/json",
        file_size_bytes=json_path.stat().st_size,
        sha256_hash=_sha256("json"),
        modality=EvidenceModality.TEXT,
        upload_status=UploadStatus.STORED,
    )
    json_segments, _ = doc_extractor.extract(json_ev, json_path)
    json_claims = claim_extractor.extract_claims(json_ev, json_segments)
    assert len(json_claims) == 1
    assert json_claims[0].claim_type == ClaimType.MEASUREMENT
    assert json_claims[0].predicate == "sensor.pressure"
    assert json_claims[0].value == "120"
    assert json_claims[0].unit == "psi"

    pdf_path = tmp_path / "scanned.pdf"
    pdf_path.write_bytes(_make_blank_pdf())
    pdf_ev = EvidenceItem(
        id=uuid.uuid4(),
        case_id=uuid.uuid4(),
        uploaded_by_id=uuid.uuid4(),
        original_filename="scanned.pdf",
        storage_key="c/scanned.pdf",
        mime_type="application/pdf",
        file_size_bytes=pdf_path.stat().st_size,
        sha256_hash=_sha256("pdf"),
        modality=EvidenceModality.DOCUMENT,
        upload_status=UploadStatus.STORED,
    )
    pdf_segments, pdf_warnings = doc_extractor.extract(pdf_ev, pdf_path)
    assert pdf_segments == []
    assert pdf_warnings
    ocr_segments, _ = MockOCRService().extract_text(pdf_ev, pdf_path)
    assert ocr_segments[0].extractor_mode == "mock"


def test_hard_zero_network_guard_never_calls_google_genai(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _forbid_genai(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("google.genai.Client must never be called!")

    monkeypatch.setattr(google_genai, "Client", _forbid_genai)

    mock_service = get_claim_extraction_service(
        Settings(ai_mode="mock", allow_external_ai_upload=False)
    )
    assert isinstance(mock_service, MockStructuredClaimExtractor)

    with pytest.raises(AuthorizationError):
        get_claim_extraction_service(
            Settings(ai_mode="gemini", allow_external_ai_upload=False)
        )


def test_evidence_claim_immutability_and_confidence_constraint(tmp_path: Path) -> None:
    db_file = tmp_path / "claims_immut.db"
    engine = build_engine(f"sqlite+pysqlite:///{db_file.as_posix()}")
    Base.metadata.create_all(engine)
    session_factory: sessionmaker[Session] = sessionmaker(
        bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
    )

    with session_factory() as db:
        user = User(email="u@example.com", full_name="User", role=UserRole.INVESTIGATOR)
        db.add(user)
        db.flush()
        case = Case(case_code="CASE-CL-1", title="Claim Case", created_by_id=user.id)
        db.add(case)
        db.flush()
        ev = EvidenceItem(
            case_id=case.id,
            uploaded_by_id=user.id,
            original_filename="log.txt",
            storage_key=f"{case.id}/log.txt",
            mime_type="text/plain",
            file_size_bytes=20,
            sha256_hash=_sha256("log"),
            modality=EvidenceModality.TEXT,
            upload_status=UploadStatus.STORED,
        )
        db.add(ev)
        db.commit()

        bad_claim = EvidenceClaim(
            case_id=case.id,
            evidence_id=ev.id,
            claim_type=ClaimType.STATEMENT,
            subject="log.txt",
            predicate="status",
            value="OK",
            confidence=1.5,
            source_excerpt="status: OK",
            extractor_name="test",
            extractor_mode="mock",
            created_by_id=user.id,
        )
        db.add(bad_claim)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()

        good_claim = EvidenceClaim(
            case_id=case.id,
            evidence_id=ev.id,
            claim_type=ClaimType.STATEMENT,
            subject="log.txt",
            predicate="status",
            value="OK",
            confidence=0.85,
            source_excerpt="status: OK",
            extractor_name="test",
            extractor_mode="mock",
            created_by_id=user.id,
        )
        db.add(good_claim)
        db.commit()

        good_claim.value = "TAMPERED"
        with pytest.raises(ImmutableRecordError):
            db.flush()
        db.rollback()

        db.delete(good_claim)
        with pytest.raises(ImmutableRecordError):
            db.flush()
        db.rollback()
    engine.dispose()


def test_alembic_0002_upgrade_and_downgrade_roundtrip(tmp_path: Path) -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    db_file = tmp_path / "alembic_0002.db"
    db_url = f"sqlite+pysqlite:///{db_file.as_posix()}"

    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(cfg, "head")
    engine = build_engine(db_url)
    assert "evidence_claims" in set(inspect(engine).get_table_names())
    engine.dispose()

    command.downgrade(cfg, "0001_initial_core")
    engine = build_engine(db_url)
    tables_0001 = set(inspect(engine).get_table_names())
    assert "evidence_claims" not in tables_0001
    assert {"users", "cases", "evidence_items", "requirements", "audit_logs"}.issubset(
        tables_0001
    )
    engine.dispose()

    command.upgrade(cfg, "head")


def test_networkx_graph_determinism_and_metrics(tmp_path: Path) -> None:
    db_file = tmp_path / "edg_unit.db"
    engine = build_engine(f"sqlite+pysqlite:///{db_file.as_posix()}")
    Base.metadata.create_all(engine)
    session_factory: sessionmaker[Session] = sessionmaker(
        bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
    )

    with session_factory() as db:
        user = User(email="g@example.com", full_name="Graph User", role=UserRole.ADMIN)
        db.add(user)
        db.flush()
        case = Case(case_code="CASE-EDG-1", title="EDG Case", created_by_id=user.id)
        db.add(case)
        db.flush()

        ev_ok = EvidenceItem(
            case_id=case.id,
            uploaded_by_id=user.id,
            original_filename="ok.txt",
            storage_key=f"{case.id}/ok.txt",
            mime_type="text/plain",
            file_size_bytes=50,
            sha256_hash=_sha256("ok"),
            modality=EvidenceModality.TEXT,
            upload_status=UploadStatus.PROCESSED,
        )
        ev_bad = EvidenceItem(
            case_id=case.id,
            uploaded_by_id=user.id,
            original_filename="bad.txt",
            storage_key=f"{case.id}/bad.txt",
            mime_type="text/plain",
            file_size_bytes=50,
            sha256_hash=_sha256("bad"),
            modality=EvidenceModality.TEXT,
            upload_status=UploadStatus.QUARANTINED,
        )
        db.add_all([ev_ok, ev_bad])
        db.flush()

        req1 = Requirement(
            case_id=case.id,
            requirement_code="REQ-1",
            title="Primary log",
            priority=RequirementPriority.HIGH,
            status=RequirementStatus.SATISFIED,
            satisfied_by_evidence_id=ev_ok.id,
            created_by_id=user.id,
        )
        req2 = Requirement(
            case_id=case.id,
            requirement_code="REQ-2",
            title="Secondary photo",
            priority=RequirementPriority.MEDIUM,
            status=RequirementStatus.MISSING,
            created_by_id=user.id,
        )
        db.add_all([req1, req2])
        db.flush()

        claim1 = EvidenceClaim(
            case_id=case.id,
            evidence_id=ev_ok.id,
            claim_type=ClaimType.MEASUREMENT,
            subject="ok.txt",
            predicate="voltage",
            value="24.0",
            unit="V",
            confidence=0.9,
            source_excerpt="voltage: 24.0 V",
            extractor_name="mock_structured_claim_extractor",
            extractor_mode="local_rules",
            created_by_id=user.id,
        )
        db.add(claim1)
        db.commit()

        graph_a = build_case_evidence_graph(db, case_id=case.id)
        graph_b = build_case_evidence_graph(db, case_id=case.id)
        assert graph_a.model_dump() == graph_b.model_dump()

        m = graph_a.metrics
        assert m.total_nodes == 6  # 1 case + 2 reqs + 2 evidence + 1 claim
        assert m.total_edges == 6  # 2 HAS_REQUIREMENT + 2 HAS_EVIDENCE + 1 SATISFIES + 1 EXTRACTED_CLAIM
        assert m.requirement_count == 2
        assert m.satisfied_or_partial_requirements == 1
        assert m.missing_requirements == 1
        assert m.requirement_coverage_ratio == 0.5
        assert m.evidence_count == 2
        assert m.processed_evidence_count == 1
        assert m.unlinked_evidence_count == 1
        assert m.quarantined_or_failed_evidence_ids == [ev_bad.id]
        assert m.claim_count == 1
    engine.dispose()
