from __future__ import annotations

import pytest

from app.core.config import get_settings, normalize_database_url


def test_normalize_database_url_for_neon_and_local_fallback() -> None:
    # Empty/unset falls back to local resolved SQLite path
    local_default = normalize_database_url("")
    assert local_default.startswith("sqlite+pysqlite:///")
    assert local_default.endswith("/storage/proofpath_dev.db")

    # postgres:// normalized to postgresql+psycopg:// and enforces sslmode=require
    neon_short = normalize_database_url("postgres://u:p@ep-cool.us-east-2.aws.neon.tech/neondb")
    assert neon_short == (
        "postgresql+psycopg://u:p@ep-cool.us-east-2.aws.neon.tech/neondb?sslmode=require"
    )

    # postgresql:// normalized without duplicating existing sslmode
    neon_existing_ssl = normalize_database_url(
        "postgresql://u:p@ep-cool.us-east-2.aws.neon.tech/neondb?sslmode=require"
    )
    assert neon_existing_ssl == (
        "postgresql+psycopg://u:p@ep-cool.us-east-2.aws.neon.tech/neondb?sslmode=require"
    )
    assert neon_existing_ssl.count("sslmode") == 1


def test_settings_reads_port_and_strips_cors_trailing_slashes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    get_settings.cache_clear()
    monkeypatch.setenv("PORT", "10000")
    monkeypatch.setenv(
        "CORS_ORIGINS",
        "https://proofpath.vercel.app/, http://127.0.0.1:5173/ ",
    )
    monkeypatch.setenv(
        "DATABASE_URL",
        "postgres://demo:pass@db.neon.tech/proofpath",
    )

    try:
        settings = get_settings()
        assert settings.api_port == 10000
        assert settings.cors_origins == [
            "https://proofpath.vercel.app",
            "http://127.0.0.1:5173",
        ]
        assert settings.get_database_url() == (
            "postgresql+psycopg://demo:pass@db.neon.tech/proofpath?sslmode=require"
        )
    finally:
        get_settings.cache_clear()
