from __future__ import annotations

import uuid
from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.core.security import hash_password
from app.db.base import Base
from app.db.enums import UploadStatus, UserRole
from app.db.models import AuditLog, EvidenceItem, User
from app.db.session import build_engine, get_db
from app.main import create_app

TEST_JWT_SECRET = "analysis-governance-jwt-secret-min-32-bytes!"


@pytest.fixture()
def governance_api_context(
    tmp_path: Path,
) -> Generator[tuple[TestClient, sessionmaker[Session], Path], None, None]:
    db_file = tmp_path / "governance_api.db"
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


def _create_user_and_token(
    client: TestClient,
    session_factory: sessionmaker[Session],
    *,
    email: str,
    role: UserRole,
) -> dict[str, str]:
    password = "StrongPassword!123"
    with session_factory() as db:
        user = User(
            email=email,
            full_name=f"{role.value.title()} User",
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
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_analyze_contradictions_edg_and_nbee_end_to_end(
    governance_api_context: tuple[TestClient, sessionmaker[Session], Path],
) -> None:
    client, session_factory, _ = governance_api_context
    inv_headers = _create_user_and_token(
        client,
        session_factory,
        email="inv-analysis@example.com",
        role=UserRole.INVESTIGATOR,
    )

    case_resp = client.post(
        "/api/v1/cases",
        headers=inv_headers,
        json={"case_code": "CASE-M6-001", "title": "Thermal Sensor Conflict"},
    )
    assert case_resp.status_code == 201
    case_id = case_resp.json()["id"]

    req_resp = client.post(
        f"/api/v1/cases/{case_id}/requirements",
        headers=inv_headers,
        json={
            "requirement_code": "REQ-TEMP",
            "title": "Independent Calibration Sheet",
            "expected_modality": "document",
            "priority": "critical",
        },
    )
    assert req_resp.status_code == 201

    ev1 = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers=inv_headers,
        files={
            "file": (
                "sensor_a.txt",
                b"temperature: 42.5 C\nobserved_at: 2026-12-20T10:30:00Z\nstatus: SAFE\n",
                "text/plain",
            )
        },
    )
    ev2 = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers=inv_headers,
        files={
            "file": (
                "audit_b.txt",
                b"temperature: 75.0 C\nobserved_at: 2026-12-20T14:00:00Z\nstatus: UNSAFE\n",
                "text/plain",
            )
        },
    )
    assert ev1.status_code == 201 and ev2.status_code == 201
    ev1_id = ev1.json()["id"]
    ev2_id = ev2.json()["id"]

    assert client.post(f"/api/v1/evidence/{ev1_id}/extract", headers=inv_headers).status_code == 200
    assert client.post(f"/api/v1/evidence/{ev2_id}/extract", headers=inv_headers).status_code == 200

    analyze1 = client.post(f"/api/v1/cases/{case_id}/analyze", headers=inv_headers)
    assert analyze1.status_code == 200
    body1 = analyze1.json()
    assert body1["newly_detected_contradictions"] == 3
    assert body1["total_contradictions"] == 3
    assert body1["open_contradictions"] == 3
    assert body1["graph_metrics"]["total_contradiction_count"] == 3
    assert body1["graph_metrics"]["open_contradiction_count"] == 3
    assert {c["contradiction_type"] for c in body1["contradictions"]} == {
        "numeric_mismatch",
        "timestamp_mismatch",
        "status_conflict",
    }

    # Graph endpoint includes CONTRADICTS edges
    graph_resp = client.get(f"/api/v1/cases/{case_id}/graph", headers=inv_headers)
    assert graph_resp.status_code == 200
    contradict_edges = [
        e for e in graph_resp.json()["edges"] if e["relation"] == "CONTRADICTS"
    ]
    assert len(contradict_edges) == 3

    # Contradictions & Recommendations endpoints
    list_c = client.get(
        f"/api/v1/cases/{case_id}/contradictions?status=open",
        headers=inv_headers,
    )
    assert list_c.status_code == 200
    assert list_c.json()["total"] == 3
    assert list_c.json()["items"][0]["claim_a"]["source_excerpt"]

    recs_resp = client.get(f"/api/v1/cases/{case_id}/recommendations", headers=inv_headers)
    assert recs_resp.status_code == 200
    assert recs_resp.json()["items"][0]["category"] == "open_contradiction"

    # Re-analyzing is idempotent
    analyze2 = client.post(f"/api/v1/cases/{case_id}/analyze", headers=inv_headers)
    assert analyze2.status_code == 200
    assert analyze2.json()["newly_detected_contradictions"] == 0
    assert analyze2.json()["total_contradictions"] == 3

    with session_factory() as db:
        audit_actions = list(
            db.scalars(
                select(AuditLog.action).where(AuditLog.case_id == uuid.UUID(case_id))
            ).all()
        )
        assert "case.analyzed" in audit_actions


def test_human_review_separation_of_duties_and_closure_safety_gate(
    governance_api_context: tuple[TestClient, sessionmaker[Session], Path],
) -> None:
    client, session_factory, _ = governance_api_context
    viewer_headers = _create_user_and_token(
        client,
        session_factory,
        email="viewer-m6@example.com",
        role=UserRole.VIEWER,
    )
    inv_headers = _create_user_and_token(
        client,
        session_factory,
        email="inv-m6@example.com",
        role=UserRole.INVESTIGATOR,
    )
    rev_headers = _create_user_and_token(
        client,
        session_factory,
        email="rev-m6@example.com",
        role=UserRole.REVIEWER,
    )

    case_id = client.post(
        "/api/v1/cases",
        headers=inv_headers,
        json={"case_code": "CASE-M6-GOV", "title": "Separation of Duties Case"},
    ).json()["id"]

    req_id = client.post(
        f"/api/v1/cases/{case_id}/requirements",
        headers=inv_headers,
        json={
            "requirement_code": "REQ-GOV-1",
            "title": "Primary Evidence Log",
            "expected_modality": "text",
            "priority": "critical",
        },
    ).json()["id"]

    ev_a = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers=inv_headers,
        data={"requirement_id": req_id},
        files={"file": ("field_a.txt", b"status: SAFE\n", "text/plain")},
    ).json()["id"]
    ev_b = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers=inv_headers,
        files={"file": ("field_b.txt", b"status: UNSAFE\n", "text/plain")},
    ).json()["id"]

    client.post(f"/api/v1/evidence/{ev_a}/extract", headers=inv_headers)
    client.post(f"/api/v1/evidence/{ev_b}/extract", headers=inv_headers)

    # Viewer forbidden on analyze and reviews
    assert (
        client.post(f"/api/v1/cases/{case_id}/analyze", headers=viewer_headers).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/cases/{case_id}/reviews",
            headers=viewer_headers,
            json={"decision": "escalate_case", "rationale": "Viewer trying to review."},
        ).status_code
        == 403
    )

    # Investigator strictly forbidden from submitting human reviews (separation of duties)
    assert (
        client.post(
            f"/api/v1/cases/{case_id}/reviews",
            headers=inv_headers,
            json={"decision": "approve_case", "rationale": "Self-approval attempt."},
        ).status_code
        == 403
    )

    analysis = client.post(f"/api/v1/cases/{case_id}/analyze", headers=inv_headers).json()
    contradiction_id = analysis["contradictions"][0]["id"]

    # Blank rationale -> 422; missing contradiction_id on resolve -> 422
    assert (
        client.post(
            f"/api/v1/cases/{case_id}/reviews",
            headers=rev_headers,
            json={"decision": "escalate_case", "rationale": "   "},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/v1/cases/{case_id}/reviews",
            headers=rev_headers,
            json={"decision": "resolve_contradiction", "rationale": "Missing id."},
        ).status_code
        == 422
    )

    # Closure blocked while open contradiction exists (409 Conflict)
    blocked = client.post(
        f"/api/v1/cases/{case_id}/reviews",
        headers=rev_headers,
        json={"decision": "approve_case", "rationale": "Attempt early closure."},
    )
    assert blocked.status_code == 409

    # Reviewer resolves contradiction -> 201 Created
    resolved = client.post(
        f"/api/v1/cases/{case_id}/reviews",
        headers=rev_headers,
        json={
            "decision": "resolve_contradiction",
            "contradiction_id": contradiction_id,
            "rationale": "Verified field_a.txt reflects post-repair status.",
        },
    )
    assert resolved.status_code == 201
    assert resolved.json()["contradiction_status"] == "resolved"

    # Now approve_case succeeds -> CaseStatus becomes closed
    approved = client.post(
        f"/api/v1/cases/{case_id}/reviews",
        headers=rev_headers,
        json={
            "decision": "approve_case",
            "rationale": "All critical requirements satisfied and conflicts resolved.",
        },
    )
    assert approved.status_code == 201
    assert approved.json()["case_status"] == "closed"

    reviews_list = client.get(f"/api/v1/cases/{case_id}/reviews", headers=viewer_headers)
    assert reviews_list.status_code == 200
    assert reviews_list.json()["total"] == 2
    assert [r["decision"] for r in reviews_list.json()["items"]] == [
        "resolve_contradiction",
        "approve_case",
    ]

    with session_factory() as db:
        actions = list(
            db.scalars(
                select(AuditLog.action).where(AuditLog.case_id == uuid.UUID(case_id))
            ).all()
        )
        assert "case.reviewed" in actions


def test_tampered_evidence_ranked_top_in_nbee_and_excluded_from_consensus(
    governance_api_context: tuple[TestClient, sessionmaker[Session], Path],
) -> None:
    client, session_factory, storage_root = governance_api_context
    inv_headers = _create_user_and_token(
        client,
        session_factory,
        email="inv-tamper@example.com",
        role=UserRole.INVESTIGATOR,
    )

    case_id = client.post(
        "/api/v1/cases",
        headers=inv_headers,
        json={"case_code": "CASE-M6-TMP", "title": "Quarantine Priority Case"},
    ).json()["id"]

    ev_resp = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers=inv_headers,
        files={"file": ("tamper_target.txt", b"status: SAFE\n", "text/plain")},
    )
    assert ev_resp.status_code == 201
    ev_id = ev_resp.json()["id"]
    storage_key = ev_resp.json()["storage_key"]

    clean_resp = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers=inv_headers,
        files={"file": ("clean_log.txt", b"status: UNSAFE\n", "text/plain")},
    )
    clean_id = clean_resp.json()["id"]
    assert client.post(f"/api/v1/evidence/{ev_id}/extract", headers=inv_headers).status_code == 200
    assert client.post(f"/api/v1/evidence/{clean_id}/extract", headers=inv_headers).status_code == 200

    # Tamper disk bytes for ev_id -> verify quarantines it
    (storage_root / storage_key).write_bytes(b"status: CORRUPTED\n")
    verify_resp = client.post(f"/api/v1/evidence/{ev_id}/verify", headers=inv_headers)
    assert verify_resp.status_code == 200
    assert verify_resp.json()["upload_status"] == UploadStatus.QUARANTINED.value

    analyze = client.post(f"/api/v1/cases/{case_id}/analyze", headers=inv_headers)
    assert analyze.status_code == 200
    body = analyze.json()
    assert body["total_contradictions"] == 0
    assert body["recommendations"][0]["category"] == "quarantined_or_failed_evidence"
    assert body["recommendations"][0]["priority_score"] >= 90
    assert body["recommendations"][0]["linked_ids"]["evidence_id"] == ev_id

    with session_factory() as db:
        stored = db.get(EvidenceItem, uuid.UUID(ev_id))
        assert stored is not None
        assert stored.upload_status == UploadStatus.QUARANTINED
