from __future__ import annotations

import hashlib
import io
import uuid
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

TEST_JWT_SECRET = "integration-test-jwt-secret-key-min-32-bytes!"


def _make_png_bytes(color: tuple[int, int, int] = (15, 90, 180)) -> bytes:
    img = Image.new("RGB", (32, 24), color=color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_pdf_bytes() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _count_stored_files(storage_root: Path) -> int:
    if not storage_root.exists():
        return 0
    return sum(
        1
        for path in storage_root.rglob("*")
        if path.is_file() and ".tmp" not in path.parts
    )


@pytest.fixture()
def evidence_api_context(
    tmp_path: Path,
) -> Generator[tuple[TestClient, sessionmaker[Session], Path], None, None]:
    db_file = tmp_path / "evidence_api.db"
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
        max_upload_mb=1,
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


def _seed_user_and_token(
    client: TestClient,
    session_factory: sessionmaker[Session],
    *,
    email: str,
    role: UserRole,
) -> str:
    password = "Strong-Evidence-Password-2026!"
    with session_factory() as db:
        user = User(
            email=email,
            full_name=f"Role {role.value}",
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


def test_evidence_upload_provenance_requirement_link_and_rbac(
    evidence_api_context: tuple[TestClient, sessionmaker[Session], Path],
) -> None:
    client, session_factory, storage_root = evidence_api_context

    viewer_token = _seed_user_and_token(
        client, session_factory, email="viewer@example.com", role=UserRole.VIEWER
    )
    reviewer_token = _seed_user_and_token(
        client, session_factory, email="reviewer@example.com", role=UserRole.REVIEWER
    )
    inv_token = _seed_user_and_token(
        client,
        session_factory,
        email="investigator@example.com",
        role=UserRole.INVESTIGATOR,
    )

    case_a = client.post(
        "/api/v1/cases",
        headers={"Authorization": f"Bearer {inv_token}"},
        json={"case_code": "CASE-EV-1", "title": "Evidence Case 1"},
    ).json()
    case_b = client.post(
        "/api/v1/cases",
        headers={"Authorization": f"Bearer {inv_token}"},
        json={"case_code": "CASE-EV-2", "title": "Evidence Case 2"},
    ).json()
    req_a = client.post(
        f"/api/v1/cases/{case_a['id']}/requirements",
        headers={"Authorization": f"Bearer {inv_token}"},
        json={"requirement_code": "REQ-IMG", "title": "Site photo"},
    ).json()
    req_b = client.post(
        f"/api/v1/cases/{case_b['id']}/requirements",
        headers={"Authorization": f"Bearer {inv_token}"},
        json={"requirement_code": "REQ-OTHER", "title": "Other case req"},
    ).json()

    png_bytes = _make_png_bytes()
    expected_sha = hashlib.sha256(png_bytes).hexdigest()

    # Viewer and Reviewer cannot upload evidence.
    for denied_token in (viewer_token, reviewer_token):
        denied = client.post(
            f"/api/v1/cases/{case_a['id']}/evidence",
            headers={"Authorization": f"Bearer {denied_token}"},
            files={"file": ("site.png", png_bytes, "image/png")},
        )
        assert denied.status_code == 403

    # Cross-case requirement_id is rejected without leaving files.
    cross_case = client.post(
        f"/api/v1/cases/{case_a['id']}/evidence",
        headers={"Authorization": f"Bearer {inv_token}"},
        files={"file": ("site.png", png_bytes, "image/png")},
        data={"requirement_id": req_b["id"]},
    )
    assert cross_case.status_code == 404
    assert _count_stored_files(storage_root) == 0

    # Valid upload with traversal filename gets sanitized and stored cleanly.
    upload = client.post(
        f"/api/v1/cases/{case_a['id']}/evidence",
        headers={"Authorization": f"Bearer {inv_token}"},
        files={"file": ("../../traversal/site_photo.png", png_bytes, "image/png")},
        data={
            "source_uri": "camera://field-unit-02",
            "requirement_id": req_a["id"],
        },
    )
    assert upload.status_code == 201
    ev = upload.json()
    assert ev["original_filename"] == "site_photo.png"
    assert ev["sha256_hash"] == expected_sha
    assert ev["modality"] == "image"
    assert ev["upload_status"] == UploadStatus.STORED.value
    assert ev["provenance_metadata"]["width"] == 32
    assert ev["provenance_metadata"]["height"] == 24
    assert _count_stored_files(storage_root) == 1

    # Linked requirement moved from missing -> partial.
    with session_factory() as db:
        req_row = db.scalar(select(Requirement).where(Requirement.id == uuid.UUID(req_a["id"])))
        assert req_row is not None
        assert req_row.satisfied_by_evidence_id == uuid.UUID(ev["id"])
        assert req_row.status == RequirementStatus.PARTIAL

    # Duplicate upload in same case returns 409 and leaves zero extra files.
    dup = client.post(
        f"/api/v1/cases/{case_a['id']}/evidence",
        headers={"Authorization": f"Bearer {inv_token}"},
        files={"file": ("duplicate.png", png_bytes, "image/png")},
    )
    assert dup.status_code == 409
    assert _count_stored_files(storage_root) == 1

    # Same bytes in Case B succeeds with independent storage_key.
    case_b_upload = client.post(
        f"/api/v1/cases/{case_b['id']}/evidence",
        headers={"Authorization": f"Bearer {inv_token}"},
        files={"file": ("site_photo.png", png_bytes, "image/png")},
    )
    assert case_b_upload.status_code == 201
    assert case_b_upload.json()["storage_key"] != ev["storage_key"]
    assert _count_stored_files(storage_root) == 2

    # Any active role can list and inspect evidence details.
    listed = client.get(
        f"/api/v1/cases/{case_a['id']}/evidence",
        headers={"Authorization": f"Bearer {viewer_token}"},
    )
    assert listed.status_code == 200
    assert listed.json()["total"] == 1

    detail = client.get(
        f"/api/v1/evidence/{ev['id']}",
        headers={"Authorization": f"Bearer {reviewer_token}"},
    )
    assert detail.status_code == 200
    assert detail.json()["sha256_hash"] == expected_sha


def test_oversized_and_disallowed_uploads_leave_zero_orphans(
    evidence_api_context: tuple[TestClient, sessionmaker[Session], Path],
) -> None:
    client, session_factory, storage_root = evidence_api_context
    inv_token = _seed_user_and_token(
        client,
        session_factory,
        email="inv2@example.com",
        role=UserRole.INVESTIGATOR,
    )
    case_id = client.post(
        "/api/v1/cases",
        headers={"Authorization": f"Bearer {inv_token}"},
        json={"case_code": "CASE-LIMIT-1", "title": "Limit Checks"},
    ).json()["id"]

    # Exceeds test max_upload_mb=1 -> 413 Payload Too Large.
    oversized = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers={"Authorization": f"Bearer {inv_token}"},
        files={"file": ("huge.txt", b"A" * (1024 * 1024 + 512), "text/plain")},
    )
    assert oversized.status_code == 413
    assert _count_stored_files(storage_root) == 0
    assert list((storage_root / ".tmp").glob("*")) == []

    # Spoofed/blocked file -> 415 Unsupported Media Type.
    blocked = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers={"Authorization": f"Bearer {inv_token}"},
        files={"file": ("xss.svg", b"<svg onload=alert(1)></svg>", "image/svg+xml")},
    )
    assert blocked.status_code == 415
    assert _count_stored_files(storage_root) == 0
    assert list((storage_root / ".tmp").glob("*")) == []


def test_evidence_verify_and_tamper_detection(
    evidence_api_context: tuple[TestClient, sessionmaker[Session], Path],
) -> None:
    client, session_factory, storage_root = evidence_api_context

    viewer_token = _seed_user_and_token(
        client, session_factory, email="v3@example.com", role=UserRole.VIEWER
    )
    reviewer_token = _seed_user_and_token(
        client, session_factory, email="rev3@example.com", role=UserRole.REVIEWER
    )
    inv_token = _seed_user_and_token(
        client, session_factory, email="inv3@example.com", role=UserRole.INVESTIGATOR
    )

    case_id = client.post(
        "/api/v1/cases",
        headers={"Authorization": f"Bearer {inv_token}"},
        json={"case_code": "CASE-VERIFY-1", "title": "Verify Case"},
    ).json()["id"]

    pdf_bytes = _make_pdf_bytes()
    upload = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers={"Authorization": f"Bearer {inv_token}"},
        files={"file": ("report.pdf", pdf_bytes, "application/pdf")},
    )
    assert upload.status_code == 201
    ev = upload.json()
    evidence_id = ev["id"]
    stored_path = storage_root / Path(*ev["storage_key"].split("/"))

    # Viewer cannot trigger verification.
    assert (
        client.post(
            f"/api/v1/evidence/{evidence_id}/verify",
            headers={"Authorization": f"Bearer {viewer_token}"},
        ).status_code
        == 403
    )

    # Reviewer verifies intact evidence -> upload_status=verified.
    ok_verify = client.post(
        f"/api/v1/evidence/{evidence_id}/verify",
        headers={"Authorization": f"Bearer {reviewer_token}"},
    )
    assert ok_verify.status_code == 200
    ok_data = ok_verify.json()
    assert ok_data["integrity_valid"] is True
    assert ok_data["expected_sha256"] == ok_data["actual_sha256"]
    assert ok_data["upload_status"] == UploadStatus.VERIFIED.value

    # Simulate out-of-band disk tampering -> integrity_valid=False, quarantined.
    stored_path.write_bytes(pdf_bytes + b"\n%tampered")
    tamper_verify = client.post(
        f"/api/v1/evidence/{evidence_id}/verify",
        headers={"Authorization": f"Bearer {reviewer_token}"},
    )
    assert tamper_verify.status_code == 200
    tamper_data = tamper_verify.json()
    assert tamper_data["integrity_valid"] is False
    assert tamper_data["expected_sha256"] == ev["sha256_hash"]
    assert tamper_data["actual_sha256"] != ev["sha256_hash"]
    assert tamper_data["upload_status"] == UploadStatus.QUARANTINED.value

    # Missing file on disk -> integrity_valid=False, upload_status=failed.
    stored_path.unlink()
    missing_verify = client.post(
        f"/api/v1/evidence/{evidence_id}/verify",
        headers={"Authorization": f"Bearer {inv_token}"},
    )
    assert missing_verify.status_code == 200
    missing_data = missing_verify.json()
    assert missing_data["integrity_valid"] is False
    assert missing_data["actual_sha256"] is None
    assert missing_data["upload_status"] == UploadStatus.FAILED.value

    with session_factory() as db:
        actions = list(
            db.scalars(
                select(AuditLog.action).where(
                    AuditLog.evidence_id == uuid.UUID(evidence_id)
                )
            ).all()
        )
        assert actions.count("evidence.uploaded") == 1
        assert actions.count("evidence.verified") == 1
        assert actions.count("evidence.integrity_mismatch") == 2
