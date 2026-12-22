---
name: proofpath-architect
description: >-
  Designs PROOFPATH system architecture, module boundaries, API contracts, and
  cross-layer integration across FastAPI, Pydantic, NetworkX, Neon PostgreSQL,
  and React/TypeScript. Use when planning features, defining service interfaces,
  or resolving cross-component design trade-offs.
---

# PROOFPATH Architect

## When to Use
- Designing or changing module boundaries across `backend/app/` and `frontend/src/`.
- Defining FastAPI router contracts, Pydantic request/response DTOs, or service protocols.
- Reviewing architectural decisions affecting multimodal pipelines, graph storage, or UI API integration.

## Do Not Use When
- Writing Alembic migrations or tuning SQLAlchemy queries (use `database-engineer`).
- Implementing OCR, Gemini, or ASR model wrappers directly (use `multimodal-ai`).

## Architectural Invariants
1. **Strict Separation of Layers**: Keep HTTP routers (`api/`), domain services (`services/`), graph logic (`services/graph/`), and ORM persistence (`db/`) decoupled via Pydantic contracts and Python `Protocol` interfaces.
2. **Modular AI Abstractions**: Gemini (`google-genai`), PaddleOCR, and `faster-whisper` must sit behind swappable service interfaces so unit tests run without live API keys or model downloads.
3. **Immutable Evidence & Audit Trail**: Never overwrite original evidence payloads or audit records; append new extraction versions or graph revisions instead.
4. **Server-Only Secrets**: Keep `GEMINI_API_KEY`, `DATABASE_URL`, and auth secrets strictly in backend config; expose only typed API endpoints to `frontend/`.

## Procedure
1. Identify the affected pipeline stage (`ingestion` -> `extraction` -> `graph` -> `reasoning` -> `persistence` -> `API/UI`).
2. Define or update Pydantic v2 boundary schemas before implementing handlers or UI clients.
3. Verify external repository/package licenses and Python `3.13.9` compatibility before introducing any dependency.
4. Document non-obvious design rationale in concise ADRs or docstrings without inflating scope.

## Verification
- Confirm every new endpoint has typed Pydantic request/response models and explicit HTTP error semantics.
- Confirm routers contain no raw SQL, direct model SDK calls, or unvalidated `dict` payloads.
