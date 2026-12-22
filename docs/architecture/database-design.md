# PROOFPATH Database Design (Milestone 2)

## Overview

PROOFPATH uses **SQLAlchemy 2.x** typed ORM models (`DeclarativeBase`, `Mapped`, `mapped_column`) and **Alembic** migrations supporting both:

- **Offline Local Development:** SQLite (`sqlite+pysqlite:///./storage/proofpath_dev.db`, git-ignored) with `PRAGMA foreign_keys=ON` and `PRAGMA journal_mode=WAL` enforced per connection.
- **Cloud Free Tier (Neon PostgreSQL):** `postgresql+psycopg://...?sslmode=require` with `pool_pre_ping=True` and `pool_recycle=300`.

## Core Tables (`0001_initial_core_schema`)

1. **`users`**: RBAC-ready operators (`admin`, `investigator`, `reviewer`, `viewer`), unique lowercase `email`, `is_active`, and nullable `hashed_password` (pending Auth milestone).
2. **`cases`**: Incident/verification workspaces with unique `case_code`, lifecycle `status` (`open`, `in_review`, `needs_evidence`, `closed`, `archived`), and `created_by_id` (`ON DELETE RESTRICT`).
3. **`evidence_items`**: Immutable source artifact metadata (`original_filename`, UUID-based `storage_key`, `mime_type`, `file_size_bytes > 0`, `length(sha256_hash) = 64`, `modality`, `upload_status`, `source_uri`, `captured_at`, `provenance_metadata` JSON, `is_immutable`). Duplicate bytes inside the same case are blocked by `UniqueConstraint("case_id", "sha256_hash")`.
4. **`requirements`**: Case-scoped verification checklist items (`requirement_code` unique per case, `expected_modality`, `priority`, `status`, optional `satisfied_by_evidence_id`, explainable `rationale`).
5. **`audit_logs`**: Append-only chain-of-custody log (`case_id`, `evidence_id`, `actor_id`, `actor_type`, `action`, `resource_type`, `resource_id`, `details` JSON, `ip_address`, `created_at`).
6. **`evidence_claims` (`0002_add_evidence_claims`)**: Append-only structured claims extracted from `evidence_items` (`case_id`, `evidence_id` with `ON DELETE RESTRICT`, `claim_type`, `subject`, `predicate`, `value`, `unit`, `confidence` `0.0..1.0`, `source_excerpt`, `source_location` JSON, `extractor_name`, `extractor_mode`, `created_by_id`, `created_at`).
7. **`contradictions` (`0003_add_contradictions_and_reviews`)**: Cross-evidence conflict records linking canonicalized claim pairs (`claim_a_id < claim_b_id`, `UniqueConstraint("case_id", "claim_a_id", "claim_b_id")`, `ON DELETE RESTRICT` FKs, `contradiction_type`, `severity`, `status`, `explanation`, `details` JSON, `detector_name`).
8. **`human_reviews` (`0003_add_contradictions_and_reviews`)**: Append-only governance review decisions (`case_id`, nullable `contradiction_id`/`requirement_id`, `reviewer_id`, `decision`, non-empty `rationale`, `created_at`).

## Integrity & Immutability Controls

- **Foreign-Key Protection:** Historical references use `ON DELETE RESTRICT` to prevent cascading history erasure (`Requirement.satisfied_by_evidence_id` uses `SET NULL` as a safeguard).
- **Session Guards:** A SQLAlchemy `before_flush` listener (`backend/app/db/session.py`) raises `ImmutableRecordError` on `AuditLog`, `EvidenceClaim`, and `HumanReview` updates/deletes, `EvidenceItem` and `Contradiction` deletes, or edits to immutable `EvidenceItem` provenance fields (while permitting `upload_status` lifecycle transitions).
- **Credential Safety:** `DATABASE_URL` is stored as `SecretStr` in `Settings` and resolved dynamically by `alembic/env.py`; `alembic.ini` stores no credentials.
