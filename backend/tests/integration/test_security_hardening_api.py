from __future__ import annotations

import json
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
from app.db.enums import UserRole
from app.db.models import AuditLog, User
from app.db.session import build_engine, get_db
from app.main import create_app

TEST_JWT_SECRET = "hardening-integration-jwt-secret-min-32-bytes!"


@pytest.fixture()
def hardening_api_context(
    tmp_path: Path,
) -> Generator[tuple[TestClient, sessionmaker[Session]], None, None]:
    db_file = tmp_path / "hardening.db"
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
        evidence_storage_dir=tmp_path / "evidence_storage",
        ai_mode="mock",
        ocr_mode="mock",
        asr_mode="mock",
        allow_external_ai_upload=False,
        auth_rate_limit_window_seconds=60,
        auth_login_max_attempts=3,
        auth_register_max_attempts=2,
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
        yield client, session_factory

    app.dependency_overrides.clear()
    engine.dispose()


def test_login_rate_limit_429_audit_log_and_key_isolation(
    hardening_api_context: tuple[TestClient, sessionmaker[Session]],
) -> None:
    client, session_factory = hardening_api_context
    attempted_secret_pw = "SuperWrongSecretAttempt!999"
    valid_pw = "ValidOperatorPassword!2026"

    with session_factory() as db:
        db.add_all(
            [
                User(
                    email="target@example.com",
                    full_name="Target User",
                    role=UserRole.VIEWER,
                    hashed_password=hash_password(valid_pw),
                    is_active=True,
                ),
                User(
                    email="other@example.com",
                    full_name="Other User",
                    role=UserRole.VIEWER,
                    hashed_password=hash_password(valid_pw),
                    is_active=True,
                ),
            ]
        )
        db.commit()

    # 3 failed login attempts allowed (401), 4th blocked with 429
    for _ in range(3):
        resp = client.post(
            "/api/v1/auth/login",
            json={"email": "target@example.com", "password": attempted_secret_pw},
        )
        assert resp.status_code == 401

    limited = client.post(
        "/api/v1/auth/login",
        json={"email": "target@example.com", "password": attempted_secret_pw},
    )
    assert limited.status_code == 429
    assert limited.json()["error_code"] == "rate_limit_exceeded"
    retry_after = int(limited.headers["Retry-After"])
    assert retry_after >= 1
    assert limited.headers["X-Content-Type-Options"] == "nosniff"
    assert limited.headers["X-Frame-Options"] == "DENY"

    # Unrelated account still logs in cleanly (per-IP+email primary bucket isolation)
    other_login = client.post(
        "/api/v1/auth/login",
        json={"email": "other@example.com", "password": valid_pw},
    )
    assert other_login.status_code == 200

    with session_factory() as db:
        rate_logs = list(
            db.scalars(
                select(AuditLog).where(AuditLog.action == "user.login_rate_limited")
            ).all()
        )
        assert len(rate_logs) == 1
        serialized = json.dumps(rate_logs[0].details)
        assert attempted_secret_pw not in serialized
        assert "retry_after_seconds" in rate_logs[0].details


def test_register_rate_limit_429_and_audit_log(
    hardening_api_context: tuple[TestClient, sessionmaker[Session]],
) -> None:
    client, session_factory = hardening_api_context

    for idx in range(2):
        resp = client.post(
            "/api/v1/auth/register",
            json={
                "email": f"newuser{idx}@example.com",
                "full_name": f"New User {idx}",
                "password": "LongValidPassword!123",
            },
        )
        assert resp.status_code == 201

    limited = client.post(
        "/api/v1/auth/register",
        json={
            "email": "newuser2@example.com",
            "full_name": "New User 2",
            "password": "LongValidPassword!123",
        },
    )
    assert limited.status_code == 429
    assert limited.json()["error_code"] == "rate_limit_exceeded"
    assert int(limited.headers["Retry-After"]) >= 1

    with session_factory() as db:
        actions = list(
            db.scalars(
                select(AuditLog.action).where(
                    AuditLog.action == "user.register_rate_limited"
                )
            ).all()
        )
        assert actions == ["user.register_rate_limited"]


def test_http_security_headers_and_swagger_docs_csp(
    hardening_api_context: tuple[TestClient, sessionmaker[Session]],
) -> None:
    client, _ = hardening_api_context

    health = client.get("/health")
    assert health.status_code == 200
    assert health.headers["X-Content-Type-Options"] == "nosniff"
    assert health.headers["X-Frame-Options"] == "DENY"
    assert health.headers["Referrer-Policy"] == "no-referrer"
    assert health.headers["Permissions-Policy"] == "camera=(), microphone=(), geolocation=()"
    api_csp = health.headers["Content-Security-Policy"]
    assert "default-src 'none'" in api_csp
    assert "'unsafe-inline'" not in api_csp

    me_unauth = client.get("/api/v1/auth/me")
    assert me_unauth.status_code == 401
    assert me_unauth.headers["X-Content-Type-Options"] == "nosniff"
    assert "default-src 'none'" in me_unauth.headers["Content-Security-Policy"]

    docs = client.get("/docs")
    assert docs.status_code == 200
    assert docs.headers["X-Content-Type-Options"] == "nosniff"
    assert docs.headers["X-Frame-Options"] == "DENY"
    assert "https://cdn.jsdelivr.net" in docs.headers["Content-Security-Policy"]
