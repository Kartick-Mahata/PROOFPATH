# PROOFPATH

Multimodal evidence verification, NetworkX Evidence Dependency Graph (EDG), deterministic contradiction detection, Next-Best-Evidence ranking, and audit-ready human governance platform.

> **Current Status:** Milestones 1–8 implemented & verified in **zero-cost offline mode** (`AI_MODE=mock`, `OCR_MODE=mock`, `ASR_MODE=mock`, `ALLOW_EXTERNAL_AI_UPLOAD=false`) with local SQLite (`backend/storage/proofpath_dev.db`) and a React 19 + TypeScript workspace dashboard.

---

## Architecture Overview

- **Backend (`backend/`)**: Python `3.13.9`, FastAPI, Pydantic v2, SQLAlchemy 2.x, Alembic (`0001` -> `0003`), SQLite (local offline) / Neon PostgreSQL compatible, stdlib `hashlib.scrypt` + HMAC-SHA256 bearer auth, and RBAC (`admin`, `investigator`, `reviewer`, `viewer`).
- **Evidence Provenance & Immutability**: Streaming upload size/magic-byte validation (`pypdf`, `Pillow`, text/JSON, audio headers), UUID storage isolation, SHA-256 verification & quarantine on tamper, plus SQLAlchemy `before_flush` immutability guards on `AuditLog`, `EvidenceClaim`, `HumanReview`, and original `EvidenceItem` provenance.
- **Modular Extraction & EDG (`backend/app/services/`)**:
  - `extraction/`: Deterministic local `.txt`/`.json`/`.pdf` extractors plus mock-guarded OCR/ASR/claim adapters (`google-genai` strictly blocked when `ALLOW_EXTERNAL_AI_UPLOAD=false`).
  - `graph_service.py`: Deterministic `networkx.DiGraph` emitting `Case`, `Requirement`, `Evidence`, and `Claim` nodes with `SATISFIES`, `EXTRACTED_CLAIM`, and `CONTRADICTS` edges.
  - `contradiction_service.py` & `recommendation_service.py`: Deterministic cross-evidence conflict rules (unit-aware numeric, UTC timestamp, opposing status, categorical) and transparent `0–100` Next-Best-Evidence scoring.
  - `review_service.py`: Separation-of-duties review governance (`reviewer`/`admin` only) and `409 Conflict` closure safety gate.
- **Frontend (`frontend/`)**: React 19, TypeScript (`strict: true`), Vite 7 (`envDir: "."`, `envPrefix: "VITE_"` secret guard), native SVG EDG visualization, and modular tab workspace.
- **Demo Dataset (`demo_data/CASE-2026-IND-001/`)**: 100% synthetic industrial safety inspection records + idempotent seeder ([seed_demo_data.py](backend/scripts/seed_demo_data.py)) + walkthrough ([hackathon-demo-runbook.md](docs/demo/hackathon-demo-runbook.md)).
- **Antigravity Skills (`.agents/skills/`)**: 8 focused project skills (`proofpath-architect`, `evidence-engineer`, `multimodal-ai`, `contradiction-detection`, `next-best-evidence`, `database-engineer`, `security-reviewer`, `testing-engineer`).

---

## Cost, Privacy & Security Policy

1. **Zero-cost offline default**: `AI_MODE=mock`, `OCR_MODE=mock`, `ASR_MODE=mock`, `ALLOW_EXTERNAL_AI_UPLOAD=false`, and local SQLite (`storage/proofpath_dev.db`). Never activate paid billing or Stage 1B heavy weights unless explicitly approved.
2. **No committed secrets**: `.env`, `backend/.env`, `frontend/.env`, `storage/`, `uploads/`, and `*.db` remain excluded in `.gitignore`. Keep placeholders only in `.env.example` and `frontend/.env.example`.
3. **Frontend secret isolation**: `GEMINI_API_KEY`, `DATABASE_URL`, and `JWT_SECRET_KEY` never enter `frontend/`; `frontend/vite.config.ts` and `envGuard.test.ts` fail closed if exposed.
4. **Immutable provenance & audit lineage**: Original evidence files, SHA-256 hashes, extracted claims, human reviews, and audit logs are preserved append-only.

---

## Verified Quick-Start Commands (Windows PowerShell)

### 1. Apply Database Migrations & Seed Synthetic Demo Case

Ensure `backend/.env` exists locally (with a locally generated 32+ character `JWT_SECRET_KEY` for API login) and `frontend/.env` exists from `frontend/.env.example`:

```powershell
Push-Location backend
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe scripts\seed_demo_data.py
Pop-Location
```

### 2. Run Backend & Frontend Development Servers

```powershell
# Backend API (http://127.0.0.1:8000)
.\backend\.venv\Scripts\uvicorn.exe app.main:app --app-dir backend --host 127.0.0.1 --port 8000

# Frontend Dev UI (http://127.0.0.1:5173)
Push-Location frontend
npm.cmd run dev
```

Follow [docs/demo/hackathon-demo-runbook.md](docs/demo/hackathon-demo-runbook.md) for demo login credentials (`*.local`) and the 5-minute judge walkthrough.

### 3. Verification Commands

```powershell
# Backend tests, lint, and strict type checks (from backend/)
Push-Location backend
.\.venv\Scripts\pytest.exe -v
.\.venv\Scripts\ruff.exe check .
.\.venv\Scripts\mypy.exe app tests scripts
Pop-Location

# Frontend tests, TypeScript check, and Vite build (from frontend/)
Push-Location frontend
npm.cmd run test
npx.cmd tsc --noEmit
npm.cmd run build
Pop-Location
```
