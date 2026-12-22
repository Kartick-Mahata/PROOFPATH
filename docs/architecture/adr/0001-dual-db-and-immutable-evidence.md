# ADR 0001: Dual-Dialect Persistence and Immutable Evidence Guardrails

- **Status:** Accepted (2026-12-21)
- **Context:** PROOFPATH requires a zero-cost offline local development database (`SQLite`) while remaining compatible with **Neon PostgreSQL** Free Tier without diverging application queries or bypassing provenance integrity.

## Decisions

1. **Portable SQLAlchemy 2.x Types:** Use `Uuid(as_uuid=True)`, `DateTime(timezone=True)`, `JSON`, `Enum(..., native_enum=False, values_callable=...)`, and deterministic `MetaData(naming_convention=...)` so migrations run cleanly on both SQLite (`render_as_batch=True`) and PostgreSQL.
2. **Per-Connection SQLite Enforcement:** SQLite disables foreign-key checks by default; `build_engine()` enforces `PRAGMA foreign_keys=ON` and `PRAGMA journal_mode=WAL` on every SQLite connection.
3. **Case-Scoped Deduplication:** Enforce `UniqueConstraint("case_id", "sha256_hash")` on `evidence_items` so identical byte uploads cannot silently overwrite an item in a case while allowing the same artifact to be independently logged in separate cases.
4. **Application-Level Immutability Listener:** Enforce append-only `AuditLog` and immutable `EvidenceItem` source metadata in SQLAlchemy's `before_flush` hook (`ImmutableRecordError`) across both SQLite and PostgreSQL.

## Consequences

- Future schema changes must use `alembic` batch-safe operations for SQLite compatibility.
- Downstream extraction claims, graph edges, and contradictions (Milestones 3+) will live in separate versioned tables referencing `evidence_items.id` rather than mutating original evidence rows.
