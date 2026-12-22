from __future__ import annotations

import io
import uuid
import wave
from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import SecretStr
from pypdf import PdfWriter
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.core.security import hash_password
from app.db.base import Base
from app.db.enums import RequirementStatus, UploadStatus, UserRole
from app.db.models import AuditLog, Requirement, User
from app.db.session import build_engine, get_db
from app.main import create_app

TEST_JWT_SECRET = "extraction-integration-jwt-secret-min-32-bytes!"


def _make_png() -> bytes:
    img = Image.new("RGB", (40, 30), color=(20, 140, 90))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_wav() -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(16000)
        wav.writeframes(b"\x00\x00" * 3200)
    return buf.getvalue()


def _make_blank_pdf() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


@pytest.fixture()
def extraction_api_context(
    tmp_path: Path,
) -> Generator[tuple[TestClient, sessionmaker[Session], Path], None, None]:
    db_file = tmp_path / "extraction_api.db"
    storage_root = tmp_path / "evidence_storage"
    db_url = f"sqlite+pysqlite:///{db_file.as_posix()}"

    engine = build_engine(db_url)
    Base.metadata.create_all(engine)
    session_factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )

    test_settings = Settings(
        database_url=SecretStr(db_url),
        jwt_secret_key=SecretStr(TEST_JWT_SECRET),
        evidence_storage_dir=storage_root,
        ai_mode="mock",
        ocr_mode="mock",
        asr_mode="mock",
        allow_external_ai_upload=False,
    )

    app = create_app()

    def _override_db() -> Generator[Session, None, None]:
        db = session_factory()
        try:
            yield db
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_settings] = lambda: test_settings

    with TestClient(app) as client:
        yield client, session_factory, storage_root

    app.dependency_overrides.clear()
    engine.dispose()


def _seed_and_login(
    client: TestClient,
    session_factory: sessionmaker[Session],
    *,
    email: str,
    role: UserRole,
) -> str:
    password = "Strong-Extract-Password-2026!"
    with session_factory() as db:
        user = User(
            email=email,
            full_name=f"User {role.value}",
            role=role,
            hashed_password=hash_password(password),
            is_active=True,
        )
        db.add(user)
        db.commit()

    resp = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert resp.status_code == 200
    return str(resp.json()["access_token"])


def test_multimodal_extract_claims_and_edg_end_to_end(
    extraction_api_context: tuple[TestClient, sessionmaker[Session], Path],
) -> None:
    client, session_factory, _ = extraction_api_context

    viewer_token = _seed_and_login(
        client, session_factory, email="v5@example.com", role=UserRole.VIEWER
    )
    reviewer_token = _seed_and_login(
        client, session_factory, email="rev5@example.com", role=UserRole.REVIEWER
    )
    inv_token = _seed_and_login(
        client, session_factory, email="inv5@example.com", role=UserRole.INVESTIGATOR
    )

    case_id = client.post(
        "/api/v1/cases",
        headers={"Authorization": f"Bearer {inv_token}"},
        json={"case_code": "CASE-M5-01", "title": "Multimodal EDG Case"},
    ).json()["id"]

    req = client.post(
        f"/api/v1/cases/{case_id}/requirements",
        headers={"Authorization": f"Bearer {inv_token}"},
        json={"requirement_code": "REQ-LOG", "title": "Sensor log"},
    ).json()

    txt_ev = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers={"Authorization": f"Bearer {inv_token}"},
        files={
            "file": (
                "sensor.txt",
                b"temperature: 42.5 C\nobserved_at: 2026-12-21T08:00:00Z\nstatus: FAILED\n",
                "text/plain",
            )
        },
        data={"requirement_id": req["id"]},
    ).json()
    img_ev = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers={"Authorization": f"Bearer {inv_token}"},
        files={"file": ("panel.png", _make_png(), "image/png")},
    ).json()
    wav_ev = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers={"Authorization": f"Bearer {inv_token}"},
        files={"file": ("call.wav", _make_wav(), "audio/wav")},
    ).json()
    pdf_ev = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers={"Authorization": f"Bearer {inv_token}"},
        files={"file": ("scan.pdf", _make_blank_pdf(), "application/pdf")},
    ).json()

    # Viewer and Reviewer cannot trigger extraction.
    for denied in (viewer_token, reviewer_token):
        assert (
            client.post(
                f"/api/v1/evidence/{txt_ev['id']}/extract",
                headers={"Authorization": f"Bearer {denied}"},
            ).status_code
            == 403
        )

    # Extract TXT evidence -> 3 claims, status=processed, linked requirement=satisfied.
    ext_txt = client.post(
        f"/api/v1/evidence/{txt_ev['id']}/extract",
        headers={"Authorization": f"Bearer {inv_token}"},
    )
    assert ext_txt.status_code == 200
    txt_data = ext_txt.json()
    assert txt_data["upload_status"] == UploadStatus.PROCESSED.value
    assert txt_data["claims_created"] == 3
    assert txt_data["extractor_mode"] == "local_rules"

    with session_factory() as db:
        req_row = db.scalar(
            select(Requirement).where(Requirement.id == uuid.UUID(req["id"]))
        )
        assert req_row is not None
        assert req_row.status == RequirementStatus.SATISFIED

    # Extract PNG, WAV, and blank PDF (routed to mock OCR/ASR).
    ext_img = client.post(
        f"/api/v1/evidence/{img_ev['id']}/extract",
        headers={"Authorization": f"Bearer {inv_token}"},
    )
    assert ext_img.status_code == 200
    assert ext_img.json()["extractor_mode"] == "mock"
    assert ext_img.json()["claims_created"] == 1

    ext_wav = client.post(
        f"/api/v1/evidence/{wav_ev['id']}/extract",
        headers={"Authorization": f"Bearer {inv_token}"},
    )
    assert ext_wav.status_code == 200
    assert ext_wav.json()["extractor_mode"] == "mock"
    assert ext_wav.json()["claims_created"] == 1

    ext_pdf = client.post(
        f"/api/v1/evidence/{pdf_ev['id']}/extract",
        headers={"Authorization": f"Bearer {inv_token}"},
    )
    assert ext_pdf.status_code == 200
    assert ext_pdf.json()["extractor_mode"] == "mock"
    assert ext_pdf.json()["warnings"]

    # Re-extracting processed evidence returns 409 Conflict.
    assert (
        client.post(
            f"/api/v1/evidence/{txt_ev['id']}/extract",
            headers={"Authorization": f"Bearer {inv_token}"},
        ).status_code
        == 409
    )

    # Claims endpoint & filters (accessible by viewer).
    all_claims = client.get(
        f"/api/v1/cases/{case_id}/claims",
        headers={"Authorization": f"Bearer {viewer_token}"},
    )
    assert all_claims.status_code == 200
    assert all_claims.json()["total"] == 6

    meas_claims = client.get(
        f"/api/v1/cases/{case_id}/claims?claim_type=measurement",
        headers={"Authorization": f"Bearer {viewer_token}"},
    )
    assert meas_claims.status_code == 200
    assert meas_claims.json()["total"] == 1

    # NetworkX EDG endpoint (accessible by reviewer).
    graph_resp = client.get(
        f"/api/v1/cases/{case_id}/graph",
        headers={"Authorization": f"Bearer {reviewer_token}"},
    )
    assert graph_resp.status_code == 200
    graph_data = graph_resp.json()
    metrics = graph_data["metrics"]
    assert metrics["requirement_count"] == 1
    assert metrics["satisfied_or_partial_requirements"] == 1
    assert metrics["requirement_coverage_ratio"] == 1.0
    assert metrics["evidence_count"] == 4
    assert metrics["processed_evidence_count"] == 4
    assert metrics["unlinked_evidence_count"] == 3
    assert metrics["claim_count"] == 6
    assert metrics["mock_claim_count"] == 3

    relations = {edge["relation"] for edge in graph_data["edges"]}
    assert relations == {
        "HAS_REQUIREMENT",
        "HAS_EVIDENCE",
        "SATISFIES",
        "EXTRACTED_CLAIM",
    }

    with session_factory() as db:
        extracted_logs = list(
            db.scalars(
                select(AuditLog).where(
                    AuditLog.case_id == uuid.UUID(case_id),
                    AuditLog.action == "evidence.extracted",
                )
            ).all()
        )
        assert len(extracted_logs) == 4


def test_tampered_evidence_blocked_from_extraction_and_flagged_in_graph(
    extraction_api_context: tuple[TestClient, sessionmaker[Session], Path],
) -> None:
    client, session_factory, storage_root = extraction_api_context
    inv_token = _seed_and_login(
        client, session_factory, email="inv_tamper@example.com", role=UserRole.INVESTIGATOR
    )

    case_id = client.post(
        "/api/v1/cases",
        headers={"Authorization": f"Bearer {inv_token}"},
        json={"case_code": "CASE-TAMPER-5", "title": "Tamper Extract Guard"},
    ).json()["id"]

    ev = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers={"Authorization": f"Bearer {inv_token}"},
        files={"file": ("note.txt", b"temperature: 21.0 C\n", "text/plain")},
    ).json()

    # Tamper stored blob on disk before extraction.
    stored_path = storage_root / Path(*ev["storage_key"].split("/"))
    stored_path.write_bytes(b"temperature: 999.0 C\n")

    resp = client.post(
        f"/api/v1/evidence/{ev['id']}/extract",
        headers={"Authorization": f"Bearer {inv_token}"},
    )
    assert resp.status_code == 409

    # Calling extract again on quarantined evidence remains blocked.
    assert (
        client.post(
            f"/api/v1/evidence/{ev['id']}/extract",
            headers={"Authorization": f"Bearer {inv_token}"},
        ).status_code
        == 409
    )

    # Zero claims created, item flagged as quarantined in EDG, mismatch audited.
    claims = client.get(
        f"/api/v1/cases/{case_id}/claims",
        headers={"Authorization": f"Bearer {inv_token}"},
    )
    assert claims.json()["total"] == 0

    graph = client.get(
        f"/api/v1/cases/{case_id}/graph",
        headers={"Authorization": f"Bearer {inv_token}"},
    ).json()
    assert graph["metrics"]["quarantined_or_failed_evidence_ids"] == [ev["id"]]

    with session_factory() as db:
        mismatch = db.scalar(
            select(AuditLog).where(
                AuditLog.evidence_id == uuid.UUID(ev["id"]),
                AuditLog.action == "evidence.integrity_mismatch",
            )
        )
        assert mismatch is not None

    # 404 for unknown evidence/case IDs.
    missing = str(uuid.uuid4())
    assert (
        client.post(
            f"/api/v1/evidence/{missing}/extract",
            headers={"Authorization": f"Bearer {inv_token}"},
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/v1/cases/{missing}/claims",
            headers={"Authorization": f"Bearer {inv_token}"},
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/v1/cases/{missing}/graph",
            headers={"Authorization": f"Bearer {inv_token}"},
        ).status_code
        == 404
    )
