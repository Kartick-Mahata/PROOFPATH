from __future__ import annotations

import ast
import importlib.util
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import alembic.context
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


def test_alembic_env_widens_postgres_version_num_column(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    env_path = Path(__file__).resolve().parents[2] / "alembic" / "env.py"
    source = env_path.read_text(encoding="utf-8")
    ast.parse(source)

    @contextmanager
    def _noop_txn() -> Any:
        yield

    monkeypatch.setattr(
        alembic.context,
        "config",
        SimpleNamespace(config_file_name=None, get_main_option=lambda _k: ""),
        raising=False,
    )
    monkeypatch.setattr(alembic.context, "is_offline_mode", lambda: True, raising=False)
    monkeypatch.setattr(alembic.context, "configure", lambda **_kw: None, raising=False)
    monkeypatch.setattr(alembic.context, "begin_transaction", _noop_txn, raising=False)
    monkeypatch.setattr(alembic.context, "run_migrations", lambda: None, raising=False)
    monkeypatch.setattr(
        "app.core.config.get_settings",
        lambda: SimpleNamespace(get_database_url=lambda: "sqlite+pysqlite:///:memory:"),
    )

    spec = importlib.util.spec_from_file_location("test_alembic_env", env_path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    executed_sql: list[str] = []
    commit_calls: list[bool] = []

    pg_conn = SimpleNamespace(
        dialect=SimpleNamespace(name="postgresql"),
        execute=lambda stmt: executed_sql.append(str(stmt)),
        commit=lambda: commit_calls.append(True),
    )
    module.ensure_postgres_alembic_version_width(pg_conn)

    assert len(executed_sql) == 2
    assert "CREATE TABLE IF NOT EXISTS alembic_version" in executed_sql[0]
    assert "VARCHAR(128)" in executed_sql[0]
    assert "ALTER TABLE alembic_version ALTER COLUMN version_num TYPE VARCHAR(128)" in executed_sql[1]
    assert commit_calls == [True]

    executed_sql.clear()
    commit_calls.clear()

    sqlite_conn = SimpleNamespace(
        dialect=SimpleNamespace(name="sqlite"),
        execute=lambda stmt: executed_sql.append(str(stmt)),
        commit=lambda: commit_calls.append(True),
    )
    module.ensure_postgres_alembic_version_width(sqlite_conn)
    assert executed_sql == []
    assert commit_calls == []
