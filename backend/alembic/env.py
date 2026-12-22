from __future__ import annotations

from logging.config import fileConfig
from typing import Any

from sqlalchemy import pool, text

from alembic import context
from app.core.config import get_settings
from app.db import models  # noqa: F401
from app.db.base import Base
from app.db.session import build_engine

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def _resolve_url() -> str:
    configured = config.get_main_option("sqlalchemy.url")
    if configured:
        return configured
    return get_settings().get_database_url()


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode."""
    url = _resolve_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        render_as_batch=url.startswith("sqlite"),
    )

    with context.begin_transaction():
        context.run_migrations()


def ensure_postgres_alembic_version_width(connection: Any) -> None:
    """Widen alembic_version.version_num before Alembic opens its migration txn.

    PostgreSQL enforces Alembic's default VARCHAR(32) limit, which truncates
    35-char revision IDs such as '0003_add_contradictions_and_reviews'.
    """
    if connection.dialect.name != "postgresql":
        return

    connection.execute(
        text(
            "CREATE TABLE IF NOT EXISTS alembic_version ("
            "version_num VARCHAR(128) NOT NULL, "
            "CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)"
            ")"
        )
    )
    connection.execute(
        text(
            "ALTER TABLE alembic_version "
            "ALTER COLUMN version_num TYPE VARCHAR(128)"
        )
    )
    connection.commit()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""
    url = _resolve_url()
    connectable = build_engine(url) if config.get_main_option("sqlalchemy.url") else None
    if connectable is None:
        connectable = build_engine(url)

    with connectable.connect() as connection:
        ensure_postgres_alembic_version_width(connection)
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
            render_as_batch=url.startswith("sqlite"),
        )

        with context.begin_transaction():
            context.run_migrations()

    connectable.dispose()
    _ = pool.NullPool


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
