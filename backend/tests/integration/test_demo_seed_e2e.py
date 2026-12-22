from __future__ import annotations

import uuid
from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.db.base import Base
from app.db.enums import ContradictionType
from app.db.models import (
    AuditLog,
    Case,
    Contradiction,
    EvidenceItem,
    HumanReview,
    Requirement,
    User,
)
from app.db.session import build_engine, get_db
from app.main import create_app
from scripts.seed_demo_data import (
    DEFAULT_DATASET_DIR,
    DEMO_CASE_CODE,
    DEMO_LOCAL_PASSWORD,
    seed_demo_dataset,
)

TEST_JWT_SECRET = "demo-seed-e2e-jwt-secret-min-32-characters!"


@pytest.fixture()
def demo_e2e_context(
    tmp_path: Path,
) -> Generator[tuple[TestClient, sessionmaker[Session], Settings], None, None]:
    db_file = tmp_path / "demo_e2e.db"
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
        yield client, session_factory, test_settings

    app.dependency_overrides.clear()
    engine.dispose()


def _login_headers(client: TestClient, email: str) -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": DEMO_LOCAL_PASSWORD},
    )
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_demo_seed_idempotency_and_full_hackathon_walkthrough(
    demo_e2e_context: tuple[TestClient, sessionmaker[Session], Settings],
) -> None:
    client, session_factory, test_settings = demo_e2e_context

    # 1. First seed run populates synthetic demo dataset cleanly
    with session_factory() as db:
        first = seed_demo_dataset(db, test_settings, dataset_dir=DEFAULT_DATASET_DIR)

    assert first.case_code == DEMO_CASE_CODE
    assert first.users_created == 4
    assert first.case_created is True
    assert first.requirements_created == 4
    assert first.evidence_created == 3
    assert first.evidence_extracted == 3
    assert first.newly_detected_contradictions == 3
    assert first.total_contradictions == 3
    assert first.open_contradictions == 3
    assert first.recommendation_count >= 4

    # 2. Second seed run is strictly idempotent with zero duplicates
    with session_factory() as db:
        second = seed_demo_dataset(db, test_settings, dataset_dir=DEFAULT_DATASET_DIR)
        assert db.scalar(select(func.count(User.id))) == 4
        assert db.scalar(select(func.count(Case.id))) == 1
        assert db.scalar(select(func.count(Requirement.id))) == 4
        assert db.scalar(select(func.count(EvidenceItem.id))) == 3
        assert db.scalar(select(func.count(Contradiction.id))) == 3

    assert second.users_created == 0
    assert second.case_created is False
    assert second.requirements_created == 0
    assert second.evidence_created == 0
    assert second.evidence_extracted == 0
    assert second.newly_detected_contradictions == 0
    assert second.total_contradictions == 3

    inv_headers = _login_headers(client, "investigator@proofpath.local")
    rev_headers = _login_headers(client, "reviewer@proofpath.local")
    case_id = first.case_id

    # 3. Verify EDG CONTRADICTS edges & NBEE rankings via API
    graph_resp = client.get(f"/api/v1/cases/{case_id}/graph", headers=inv_headers)
    assert graph_resp.status_code == 200
    graph_body = graph_resp.json()
    assert graph_body["metrics"]["open_contradiction_count"] == 3
    contradict_edges = [
        edge for edge in graph_body["edges"] if edge["relation"] == "CONTRADICTS"
    ]
    assert len(contradict_edges) == 3

    recs_resp = client.get(
        f"/api/v1/cases/{case_id}/recommendations",
        headers=inv_headers,
    )
    assert recs_resp.status_code == 200
    recs = recs_resp.json()["items"]
    assert recs[0]["category"] == "open_contradiction"
    assert recs[0]["priority_score"] >= 92
    assert any(
        item["category"] == "missing_requirement" for item in recs
    )

    contradictions_resp = client.get(
        f"/api/v1/cases/{case_id}/contradictions",
        headers=inv_headers,
    )
    assert contradictions_resp.status_code == 200
    contradictions = contradictions_resp.json()["items"]
    assert {c["contradiction_type"] for c in contradictions} == {
        ContradictionType.NUMERIC_MISMATCH.value,
        ContradictionType.STATUS_CONFLICT.value,
        ContradictionType.TIMESTAMP_MISMATCH.value,
    }

    # 4. Separation of duties & 409 closure safety gate
    assert (
        client.post(
            f"/api/v1/cases/{case_id}/reviews",
            headers=inv_headers,
            json={"decision": "approve_case", "rationale": "Investigator self-approval."},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/cases/{case_id}/reviews",
            headers=rev_headers,
            json={"decision": "approve_case", "rationale": "Early closure attempt."},
        ).status_code
        == 409
    )

    # 5. Live upload of standalone corroboration file for REQ-CALIB-CERT
    reqs_resp = client.get(f"/api/v1/cases/{case_id}/requirements", headers=inv_headers)
    calib_req = next(
        r for r in reqs_resp.json()["items"] if r["requirement_code"] == "REQ-CALIB-CERT"
    )
    corroboration_bytes = (
        DEFAULT_DATASET_DIR / "live_upload_corroboration_report.txt"
    ).read_bytes()
    upload_resp = client.post(
        f"/api/v1/cases/{case_id}/evidence",
        headers=inv_headers,
        data={"requirement_id": calib_req["id"]},
        files={
            "file": (
                "live_upload_corroboration_report.txt",
                corroboration_bytes,
                "text/plain",
            )
        },
    )
    assert upload_resp.status_code == 201
    assert (
        client.post(
            f"/api/v1/evidence/{upload_resp.json()['id']}/extract",
            headers=inv_headers,
        ).status_code
        == 200
    )

    # 6. Reviewer resolves all 3 contradictions and closes the case
    for item in contradictions:
        res_resp = client.post(
            f"/api/v1/cases/{case_id}/reviews",
            headers=rev_headers,
            json={
                "decision": "resolve_contradiction",
                "contradiction_id": item["id"],
                "rationale": "Corroborated via calibrated infrared probe report.",
            },
        )
        assert res_resp.status_code == 201

    approve_resp = client.post(
        f"/api/v1/cases/{case_id}/reviews",
        headers=rev_headers,
        json={
            "decision": "approve_case",
            "rationale": "All contradictions resolved and critical calibration requirement satisfied.",
        },
    )
    assert approve_resp.status_code == 201
    assert approve_resp.json()["case_status"] == "closed"

    with session_factory() as db:
        review_count = db.scalar(
            select(func.count(HumanReview.id)).where(
                HumanReview.case_id == uuid.UUID(case_id)
            )
        )
        audit_count = db.scalar(
            select(func.count(AuditLog.id)).where(
                AuditLog.case_id == uuid.UUID(case_id)
            )
        )
        assert review_count == 4
        assert audit_count is not None and audit_count >= 12
