---
name: database-engineer
description: >-
  Designs and maintains PROOFPATH persistence using Neon PostgreSQL, SQLAlchemy
  2.x typed ORM models, and Alembic migrations. Use when modeling evidence,
  claims, graph snapshots, audit events, or configuring database sessions and
  migrations.
---

# Database Engineer

## When to Use
- Creating or updating SQLAlchemy 2.x models (`backend/app/db/models/`).
- Writing or reviewing Alembic migrations (`backend/alembic/`).
- Configuring Neon PostgreSQL connections, session lifecycle, indexes, or transactional guarantees.

## Do Not Use When
- Designing in-memory NetworkX algorithms (use `evidence-engineer` or `next-best-evidence`).
- Auditing API secret leakage or upload security (use `security-reviewer`).

## Core Invariants
1. **Zero-Cost Local & Neon Free Tier Support**: Support both offline local SQLite (`sqlite+pysqlite:///./storage/proofpath_dev.db`) for zero-cost development and Neon PostgreSQL Free Tier (`postgresql+psycopg://...?sslmode=require`, `pool_pre_ping=True`) without changing application logic. Never activate paid Neon plans without explicit user approval.
2. **SQLAlchemy 2.x Typed Style**: Use `DeclarativeBase`, `Mapped[...]`, and `mapped_column(...)` exclusively; avoid legacy 1.x `Column()` / `declarative_base()` patterns.
3. **Audit & Evidence Preservation**: Evidence records and audit logs must be append-only (use foreign keys, timestamps, `sha256` constraints, and status columns rather than destructive `DELETE`/`UPDATE` of historical evidence).
4. **Safe Migrations**: Never use destructive `DROP TABLE` or column drops in Alembic migrations without explicit user approval and rollback path verification.
5. **No Hardcoded Credentials**: Read `DATABASE_URL` only via backend `pydantic-settings` from `backend/.env` / environment variables; never log connection strings with passwords.

## Procedure
1. Model entities cleanly (`cases`, `evidence_items`, `extraction_runs`, `claims`, `graph_edges`, `contradictions`, `audit_events`).
2. Add indexes on high-frequency lookup columns (`case_id`, `sha256`, `created_at`, `status`).
3. Generate and inspect Alembic migrations carefully before running `alembic upgrade head`.
4. Ensure FastAPI dependencies yield and close/rollback sessions cleanly per request.

## Verification
- Run `alembic check` / migration dry-run or test suite against isolated test DB/session rollback fixtures.
- Confirm `DATABASE_URL` never appears in frontend files or git-tracked config.
