---
name: security-reviewer
description: >-
  Audits PROOFPATH code, dependencies, environment config, uploads, AI prompts,
  and repository hygiene for security and license compliance. Use before merging
  features, adding dependencies, or changing auth, upload, DB, or frontend env
  configs.
---

# Security Reviewer

## When to Use
- Reviewing `.gitignore`, `.env*`, `vite.config.ts`, or backend settings for secret exposure.
- Auditing file upload endpoints, path handling, MIME/magic-byte checks, and size limits.
- Checking LLM prompt boundaries against indirect prompt injection from OCR/audio/document text.
- Reviewing new third-party GitHub/PyPI/npm packages for verified licenses and minimal dependencies.

## Do Not Use When
- Designing graph ranking heuristics (use `next-best-evidence`) or routine schema columns (use `database-engineer`).

## Core Invariants
1. **Zero Committed Secrets**: `.env`, `backend/.env`, and `frontend/.env` must stay git-ignored (`git check-ignore`); only placeholder `.env.example` files may be committed.
2. **Frontend Isolation**: `GEMINI_API_KEY`, `DATABASE_URL`, and `JWT_SECRET_KEY` must never enter `frontend/`, `VITE_*` vars, or API error responses.
3. **Upload & Storage Safety**: Enforce `MAX_UPLOAD_MB`, allowlisted extensions + content-type/magic-byte validation, randomized/UUID storage filenames, and canonical path checks preventing directory traversal.
4. **Untrusted Multimodal Content & Data Privacy**: Treat OCR text, PDF text, and Whisper transcripts strictly as untrusted data—never interpolate directly into SQL, shell commands, or unescaped HTML (`dangerouslySetInnerHTML`). Enforce `ALLOW_EXTERNAL_AI_UPLOAD=false` by default and block uploading confidential or real PII to external free-tier AI APIs.
5. **Cost, License & Dependency Gate**: Verify an explicit permissive `LICENSE` file, free-tier/cost implications, and inspect dependencies in `DEPENDENCIES.md` before adopting any external repo or package; never introduce paid APIs or billing without explicit approval.

## Procedure
1. Check `git status` and `git check-ignore` on all `.env*` files; scan for secret patterns.
2. Inspect FastAPI routes for auth/CORS restrictions, Pydantic boundary validation, and safe error envelopes (no stack traces or raw DB URLs leaked to clients).
3. Review file-handling code for traversal (`Path.resolve()` checks), oversized payload streaming limits, and subprocess safety (avoid shell=True).
4. Verify `frontend/vite.config.ts` retains its `envPrefix: "VITE_"` and startup secret guard.

## Verification
- Run `git check-ignore -v backend/.env` and confirm exit code `0`.
- Run automated security/validation tests (`pytest` boundary tests for oversized/invalid uploads and secret isolation).
