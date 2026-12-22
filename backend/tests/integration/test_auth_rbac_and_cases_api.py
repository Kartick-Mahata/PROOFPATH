from __future__ import annotations

import uuid
from collections.abc import Generator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.core.security import hash_password
from app.db.base import Base
from app.db.enums import UserRole
from app.db.models import AuditLog, User
from app.db.session import build_engine, get_db
from app.main import create_app

TEST_JWT_SECRET = "unit-test-only-hmac-secret-key-min-32-bytes-long!"


@pytest.fixture()
def api_context(
    tmp_path: Path,
) -> Generator[tuple[TestClient, sessionmaker[Session], Settings], None, None]:
    db_file = tmp_path / "integration_test.db"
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
        access_token_expire_minutes=60,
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


def _create_user_with_role(
    session_factory: sessionmaker[Session],
    *,
    email: str,
    role: UserRole,
    password: str = "Strong-Password-2026!",
    is_active: bool = True,
) -> User:
    with session_factory() as db:
        user = User(
            email=email,
            full_name=f"User {role.value}",
            role=role,
            hashed_password=hash_password(password),
            is_active=is_active,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        return user


def _login_token(client: TestClient, email: str, password: str) -> str:
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["token_type"] == "bearer"
    assert "hashed_password" not in data["user"]
    return str(data["access_token"])


def test_register_login_me_and_role_escalation_protection(
    api_context: tuple[TestClient, sessionmaker[Session], Settings],
) -> None:
    client, session_factory, _ = api_context

    # Client cannot supply a role field during self-registration.
    escalated = client.post(
        "/api/v1/auth/register",
        json={
            "email": "attacker@example.com",
            "full_name": "Attacker",
            "password": "Strong-Password-2026!",
            "role": "admin",
        },
    )
    assert escalated.status_code == 422

    # Valid registration assigns viewer and omits hashed_password.
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": " Viewer.One@Example.COM ",
            "full_name": "Viewer One",
            "password": "Strong-Password-2026!",
        },
    )
    assert reg.status_code == 201
    user_payload = reg.json()
    assert user_payload["email"] == "viewer.one@example.com"
    assert user_payload["role"] == "viewer"
    assert "hashed_password" not in user_payload

    # Duplicate email returns 409.
    dup = client.post(
        "/api/v1/auth/register",
        json={
            "email": "viewer.one@example.com",
            "full_name": "Duplicate",
            "password": "Strong-Password-2026!",
        },
    )
    assert dup.status_code == 409

    # Wrong password and unknown user return uniform 401.
    bad_pw = client.post(
        "/api/v1/auth/login",
        json={"email": "viewer.one@example.com", "password": "Wrong-Password-999!"},
    )
    assert bad_pw.status_code == 401
    unknown = client.post(
        "/api/v1/auth/login",
        json={"email": "nobody@example.com", "password": "Wrong-Password-999!"},
    )
    assert unknown.status_code == 401

    # Valid login + /auth/me check.
    token = _login_token(client, "viewer.one@example.com", "Strong-Password-2026!")
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "viewer.one@example.com"

    # Unauthenticated and tampered token return 401.
    assert client.get("/api/v1/auth/me").status_code == 401
    assert (
        client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {token}tampered"},
        ).status_code
        == 401
    )

    # Audit logs recorded register + login attempts without password leakage.
    with session_factory() as db:
        actions = list(db.scalars(select(AuditLog.action)).all())
        assert "user.registered" in actions
        assert "user.login_succeeded" in actions
        assert "user.login_failed" in actions
        all_details: list[dict[str, Any]] = list(
            db.scalars(select(AuditLog.details)).all()
        )
        assert "Strong-Password-2026!" not in str(all_details)
        assert "Wrong-Password-999!" not in str(all_details)


def test_inactive_user_blocked_at_login_and_token_use(
    api_context: tuple[TestClient, sessionmaker[Session], Settings],
) -> None:
    client, session_factory, _ = api_context
    inactive = _create_user_with_role(
        session_factory,
        email="inactive@example.com",
        role=UserRole.INVESTIGATOR,
        is_active=False,
    )
    login_resp = client.post(
        "/api/v1/auth/login",
        json={"email": inactive.email, "password": "Strong-Password-2026!"},
    )
    assert login_resp.status_code == 403

    # Active user logs in, gets deactivated, and existing token is blocked.
    active = _create_user_with_role(
        session_factory,
        email="deactivated-later@example.com",
        role=UserRole.INVESTIGATOR,
    )
    token = _login_token(client, active.email, "Strong-Password-2026!")
    with session_factory() as db:
        row = db.scalar(select(User).where(User.id == active.id))
        assert row is not None
        row.is_active = False
        db.commit()

    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 403


def test_rbac_cases_and_requirements_workflow_and_audit_logs(
    api_context: tuple[TestClient, sessionmaker[Session], Settings],
) -> None:
    client, session_factory, _ = api_context

    _create_user_with_role(
        session_factory, email="viewer@example.com", role=UserRole.VIEWER
    )
    _create_user_with_role(
        session_factory, email="reviewer@example.com", role=UserRole.REVIEWER
    )
    investigator = _create_user_with_role(
        session_factory, email="investigator@example.com", role=UserRole.INVESTIGATOR
    )
    _create_user_with_role(
        session_factory, email="admin@example.com", role=UserRole.ADMIN
    )

    viewer_token = _login_token(client, "viewer@example.com", "Strong-Password-2026!")
    reviewer_token = _login_token(
        client, "reviewer@example.com", "Strong-Password-2026!"
    )
    inv_token = _login_token(
        client, "investigator@example.com", "Strong-Password-2026!"
    )
    admin_token = _login_token(client, "admin@example.com", "Strong-Password-2026!")

    # Viewer and Reviewer cannot create cases.
    for denied_token in (viewer_token, reviewer_token):
        denied = client.post(
            "/api/v1/cases",
            headers={"Authorization": f"Bearer {denied_token}"},
            json={"case_code": "CASE-001", "title": "Unauthorized Case"},
        )
        assert denied.status_code == 403

    # Investigator creates a case.
    created_case = client.post(
        "/api/v1/cases",
        headers={"Authorization": f"Bearer {inv_token}"},
        json={
            "case_code": "case-2026-01",
            "title": "Bridge Inspection Incident",
            "description": "Multimodal audit demo case",
        },
    )
    assert created_case.status_code == 201
    case_data = created_case.json()
    assert case_data["case_code"] == "CASE-2026-01"
    assert case_data["created_by_id"] == str(investigator.id)
    case_id = case_data["id"]

    # Duplicate case_code rejected with 409.
    dup_case = client.post(
        "/api/v1/cases",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"case_code": "CASE-2026-01", "title": "Duplicate"},
    )
    assert dup_case.status_code == 409

    # Viewer and Reviewer cannot create requirements.
    for denied_token in (viewer_token, reviewer_token):
        denied_req = client.post(
            f"/api/v1/cases/{case_id}/requirements",
            headers={"Authorization": f"Bearer {denied_token}"},
            json={"requirement_code": "REQ-01", "title": "Blocked Req"},
        )
        assert denied_req.status_code == 403

    # Admin adds requirement to case.
    created_req = client.post(
        f"/api/v1/cases/{case_id}/requirements",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={
            "requirement_code": "req-01",
            "title": "Signed inspection PDF",
            "expected_modality": "document",
            "priority": "high",
        },
    )
    assert created_req.status_code == 201
    req_data = created_req.json()
    assert req_data["requirement_code"] == "REQ-01"
    assert req_data["status"] == "missing"

    # Duplicate requirement code in same case returns 409.
    dup_req = client.post(
        f"/api/v1/cases/{case_id}/requirements",
        headers={"Authorization": f"Bearer {inv_token}"},
        json={"requirement_code": "REQ-01", "title": "Duplicate Req"},
    )
    assert dup_req.status_code == 409

    # Nonexistent case returns 404.
    missing_id = str(uuid.uuid4())
    assert (
        client.get(
            f"/api/v1/cases/{missing_id}",
            headers={"Authorization": f"Bearer {viewer_token}"},
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/v1/cases/{missing_id}/requirements",
            headers={"Authorization": f"Bearer {inv_token}"},
            json={"requirement_code": "REQ-99", "title": "Orphan Req"},
        ).status_code
        == 404
    )

    # Viewer and Reviewer can read cases, case detail counts, and requirements.
    listed_cases = client.get(
        "/api/v1/cases",
        headers={"Authorization": f"Bearer {viewer_token}"},
    )
    assert listed_cases.status_code == 200
    assert listed_cases.json()["total"] == 1

    detail = client.get(
        f"/api/v1/cases/{case_id}",
        headers={"Authorization": f"Bearer {reviewer_token}"},
    )
    assert detail.status_code == 200
    assert detail.json()["requirement_count"] == 1
    assert detail.json()["evidence_count"] == 0

    listed_reqs = client.get(
        f"/api/v1/cases/{case_id}/requirements",
        headers={"Authorization": f"Bearer {viewer_token}"},
    )
    assert listed_reqs.status_code == 200
    assert listed_reqs.json()["total"] == 1

    # Verify audit logs recorded case.created and requirement.created.
    with session_factory() as db:
        case_actions = list(
            db.scalars(
                select(AuditLog.action).where(AuditLog.case_id == uuid.UUID(case_id))
            ).all()
        )
        assert "case.created" in case_actions
        assert "requirement.created" in case_actions


def test_placeholder_jwt_secret_fails_closed_without_leaking_secret(
    tmp_path: Path,
) -> None:
    db_file = tmp_path / "fail_closed.db"
    db_url = f"sqlite+pysqlite:///{db_file.as_posix()}"
    engine = build_engine(db_url)
    Base.metadata.create_all(engine)
    session_factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    _create_user_with_role(
        session_factory, email="failclosed@example.com", role=UserRole.VIEWER
    )

    bad_settings = Settings(
        database_url=SecretStr(db_url),
        jwt_secret_key=SecretStr("REPLACE_ME_BEFORE_RUNNING"),
    )
    app = create_app()

    def _override_db() -> Generator[Session, None, None]:
        db = session_factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_settings] = lambda: bad_settings

    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/auth/login",
            json={
                "email": "failclosed@example.com",
                "password": "Strong-Password-2026!",
            },
        )
        assert resp.status_code == 500
        body = resp.json()
        assert body["error_code"] == "configuration_error"
        assert "REPLACE_ME" not in str(body)

    app.dependency_overrides.clear()
    engine.dispose()
