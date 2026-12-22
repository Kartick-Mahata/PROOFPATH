# PROOFPATH Dependencies, Licenses & Cost Ledger

This document satisfies PROOFPATH Cost & Security Policy rules 10 and 11. All packages below are **not yet installed**—installation awaits explicit approval.

---

## 1. Cost & External Service Policy

| Service / Component | Development Mode | Cost Now | Potential Future Costs | Privacy & Security Notes |
|---|---|---|---|---|
| **Local Mock AI/OCR/ASR (`AI_MODE=mock`)** | Default offline mode | **$0** | **$0** | Zero external network calls; safe for sensitive test data. |
| **FastAPI / Pydantic / NetworkX / SQLAlchemy / Alembic / React / Vite** | Local open-source stack | **$0** | **$0** (hosting if deployed later) | Runs locally on this machine; no billing required. |
| **PaddleOCR + PaddlePaddle (CPU)** | Local OCR inference | **$0** | **$0** | Runs locally on CPU; model downloads from public model registries on first use—inspect model licenses. |
| **faster-whisper (CPU `int8`)** | Local speech transcription | **$0** | **$0** | Runs locally on CPU; Whisper weights downloaded from Hugging Face carry upstream model licenses. |
| **SQLite (Local Dev DB)** | Optional offline DB (`storage/proofpath_dev.db`) | **$0** | **$0** | Built into Python 3.13; `.db` files are git-ignored. |
| **Neon PostgreSQL** | Free Tier (`0$/mo`, no card required) | **$0** | Pay-as-you-go if upgraded to Launch/Scale (`$0.106+/CU-hr`, `$0.35/GB-mo`) | Free tier caps at 1 GB/project, 100 CU-hrs/mo, 5 GB egress (suspends/blocks writes when exceeded). Requires `?sslmode=require` and backend-only `DATABASE_URL`. |
| **Gemini API (`google-genai`)** | Free Tier (rate-limited) or Paid Tier | **$0** (Free Tier) | Pay-per-token if billing is linked | **PRIVACY WARNING:** On Google AI Studio Free Tier, prompts, uploaded files, and responses may be reviewed by humans and used to improve Google products. **Never upload confidential or real PII on Free Tier**; keep `ALLOW_EXTERNAL_AI_UPLOAD=false` unless data is synthetic/sanitized or on a privacy-governed paid tier. |

---

## 2. Planned Backend Dependencies (Python `3.13.9`)

| Package | Role in PROOFPATH | Verified License | Free / Open-Source | Security & License Notes |
|---|---|---|---|---|
| `fastapi` | HTTP API framework | `MIT` | Yes (`$0`) | Permissive; keep debug tracebacks disabled in production responses. |
| `uvicorn[standard]` | ASGI server | `BSD-3-Clause` | Yes (`$0`) | Bind to `127.0.0.1` in local dev. |
| `python-multipart` | File upload parsing | `Apache-2.0` | Yes (`$0`) | Enforce `MAX_UPLOAD_MB` + extension/MIME checks before reading. |
| `pydantic` | AI output & API schema validation | `MIT` | Yes (`$0`) | Primary boundary guard rejecting malformed AI JSON. |
| `pydantic-settings` | Typed settings from `backend/.env` | `MIT` | Yes (`$0`) | Never log `Settings` objects containing secrets. |
| `python-dotenv` | `.env` file loading | `BSD-3-Clause` | Yes (`$0`) | Loads git-ignored `backend/.env` only. |
| `sqlalchemy` | SQLAlchemy 2.x typed ORM | `MIT` | Yes (`$0`) | Parameterized queries prevent SQL injection. |
| `alembic` | Database schema migrations | `MIT` | Yes (`$0`) | Review auto-generated migrations before applying. |
| `psycopg[binary]` | PostgreSQL v3 driver for Neon | `LGPL-3.0-only` | Yes (`$0`) | Library copyleft (`LGPL-3.0`): compatible with application usage; retain notices if redistributing binaries. |
| `networkx` | Evidence Dependency Graph | `BSD-3-Clause` | Yes (`$0`) | Runs locally in memory; deterministic graph serialization. |
| `google-genai` | Official Gemini API SDK | `Apache-2.0` | SDK is `$0` (API subject to Gemini terms) | Replaces deprecated `google-generativeai`. Gate behind `AI_MODE` + `ALLOW_EXTERNAL_AI_UPLOAD`. |
| `paddleocr` | OCR pipeline wrapper | `Apache-2.0` | Yes (`$0`) | Verified in repo audit; install via PyPI, not repo-root training `requirements.txt`. |
| `paddlepaddle` (CPU `3.2.0`) | PaddleOCR CPU inference engine | `Apache-2.0` | Yes (`$0`) | Fetched from PaddlePaddle CPU index (`paddlepaddle.org.cn`); verify Python `3.13.9` wheel on install. |
| `faster-whisper` | CTranslate2 Whisper ASR | `MIT` | Yes (`$0`) | Verified in repo audit; CPU `int8` mode; verify Python `3.13.9` wheels (`ctranslate2`, `onnxruntime`). |
| `pypdf` | PDF text & page extraction | `BSD-3-Clause` | Yes (`$0`) | Chosen instead of `pymupdf` (`AGPL-3.0-only`) to avoid AGPL copyleft obligations. |
| `pillow` | Image validation / preprocessing | `MIT-CMU` | Yes (`$0`) | Validate image dimensions/headers to mitigate decompression bombs. |

### Backend Dev / Test Dependencies (`backend/requirements-dev.txt`)
| Package | Role | Verified License | Free / Open-Source | Notes |
|---|---|---|---|---|
| `pytest` | Unit & integration test runner | `MIT` | Yes (`$0`) | Runs offline with mock AI/OCR/ASR adapters. |
| `httpx` | FastAPI `TestClient` transport | `BSD-3-Clause` | Yes (`$0`) | Required by Starlette/FastAPI `TestClient`. |
| `ruff` | Python linter & formatter | `MIT` | Yes (`$0`) | Static check only. |
| `mypy` | Static type checker | `MIT` | Yes (`$0`) | Static check only. |

---

## 3. Planned Frontend Dependencies (Node.js `22` / `npm`)

| Package | Role | Verified License | Free / Open-Source | Notes |
|---|---|---|---|---|
| `react`, `react-dom` | UI rendering library | `MIT` | Yes (`$0`) | Browser runtime only. |
| `vite` | Frontend dev server & bundler | `MIT` | Yes (`$0`) | Configured in `frontend/vite.config.ts` with secret-leak guard. |
| `@vitejs/plugin-react` | React Fast Refresh + JSX transform | `MIT` | Yes (`$0`) | Build/dev plugin. |
| `typescript` | Static type checking | `Apache-2.0` | Yes (`$0`) | Compile-time only. |
| `@types/react`, `@types/react-dom` | TypeScript React typings | `MIT` | Yes (`$0`) | Dev-only typings. |
| `vitest` | Frontend unit test runner | `MIT` | Yes (`$0`) | Runs offline without backend/paid APIs. |

---

## 4. Explicitly Excluded Packages & Repositories

- **`AnishPreetham/Multi-Modal-RAG`**: Excluded (`404 Not Found`).
- **`AnishPreetham/EvidenceAI`**: Excluded (no `LICENSE` file in repository).
- **`khasky/awesome-agents-md`**: Archived; replaced by `khasky/silverback` (`MIT`) as reference.
- **`pymupdf` (`fitz`)**: Excluded (`AGPL-3.0-only` copyleft license).
- **Docker, `uv`, `bun`, CUDA/GPU wheels**: Excluded per zero-cost / CPU-local policy unless explicitly approved later.
