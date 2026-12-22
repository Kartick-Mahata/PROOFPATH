from __future__ import annotations

from collections.abc import Generator
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, create_engine, event, inspect
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings
from app.db.models.audit_log import AuditLog
from app.db.models.contradiction import Contradiction
from app.db.models.evidence_claim import EvidenceClaim
from app.db.models.evidence_item import EvidenceItem
from app.db.models.human_review import HumanReview

IMMUTABLE_EVIDENCE_FIELDS: tuple[str, ...] = (
    "case_id",
    "uploaded_by_id",
    "original_filename",
    "storage_key",
    "mime_type",
    "file_size_bytes",
    "sha256_hash",
    "modality",
    "source_uri",
    "captured_at",
    "provenance_metadata",
    "is_immutable",
)


class ImmutableRecordError(ValueError):
    """Raised when code attempts to mutate or delete append-only/immutable records."""


def _ensure_sqlite_parent_dir(database_url: str) -> None:
    """Create parent directory for local file-based SQLite databases."""
    url = make_url(database_url)
    if url.database and url.database != ":memory:":
        Path(url.database).parent.mkdir(parents=True, exist_ok=True)


def _configure_sqlite_pragmas(engine: Engine) -> None:
    """Enforce foreign keys and WAL mode on every SQLite connection."""

    @event.listens_for(engine, "connect")
    def _on_connect(dbapi_connection: Any, _connection_record: Any) -> None:
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
        finally:
            cursor.close()


def build_engine(database_url: str | None = None) -> Engine:
    """Create a SQLAlchemy 2.x Engine configured for SQLite or Neon PostgreSQL."""
    resolved_url = database_url or get_settings().get_database_url()
    if resolved_url.startswith("sqlite"):
        _ensure_sqlite_parent_dir(resolved_url)
        db_engine = create_engine(
            resolved_url,
            connect_args={"check_same_thread": False},
            future=True,
        )
        _configure_sqlite_pragmas(db_engine)
        return db_engine

    return create_engine(
        resolved_url,
        pool_pre_ping=True,
        pool_recycle=300,
        future=True,
    )


@event.listens_for(Session, "before_flush")
def _enforce_immutability_guards(
    session: Session,
    _flush_context: Any,
    _instances: Any,
) -> None:
    """Block updates/deletes on AuditLog and immutable field edits on EvidenceItem."""
    for obj in session.deleted:
        if isinstance(obj, AuditLog):
            raise ImmutableRecordError(
                "AuditLog records are append-only and cannot be deleted."
            )
        if isinstance(obj, EvidenceItem):
            raise ImmutableRecordError(
                "EvidenceItem records preserve original provenance and cannot be deleted."
            )
        if isinstance(obj, EvidenceClaim):
            raise ImmutableRecordError(
                "EvidenceClaim records are append-only and cannot be deleted."
            )
        if isinstance(obj, Contradiction):
            raise ImmutableRecordError(
                "Contradiction records preserve conflict history and cannot be deleted."
            )
        if isinstance(obj, HumanReview):
            raise ImmutableRecordError(
                "HumanReview records are append-only and cannot be deleted."
            )

    for obj in session.dirty:
        if isinstance(obj, AuditLog) and session.is_modified(
            obj, include_collections=False
        ):
            raise ImmutableRecordError(
                "AuditLog records are append-only and cannot be modified."
            )
        if isinstance(obj, EvidenceClaim) and session.is_modified(
            obj, include_collections=False
        ):
            raise ImmutableRecordError(
                "EvidenceClaim records are append-only and cannot be modified."
            )
        if isinstance(obj, HumanReview) and session.is_modified(
            obj, include_collections=False
        ):
            raise ImmutableRecordError(
                "HumanReview records are append-only and cannot be modified."
            )
        if isinstance(obj, EvidenceItem) and obj.is_immutable:
            state = inspect(obj)
            for field in IMMUTABLE_EVIDENCE_FIELDS:
                if state.attrs[field].history.has_changes():
                    raise ImmutableRecordError(
                        f"EvidenceItem field '{field}' is immutable and cannot be changed."
                    )


engine: Engine = build_engine()
SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
    expire_on_commit=False,
)


def get_db() -> Generator[Session, None, None]:
    """Yield a transactional database session per request."""
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
