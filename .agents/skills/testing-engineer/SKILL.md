---
name: testing-engineer
description: >-
  Designs and runs modular unit, integration, contract, and frontend checks for
  PROOFPATH using pytest, httpx, deterministic ML/API fakes, and TypeScript/Vitest.
  Use when writing tests, reviewing coverage, or verifying fixes before reporting
  completion.
---

# Testing Engineer

## When to Use
- Writing unit tests for Pydantic schemas, NetworkX graph operations, contradiction rules, or next-best-evidence ranking.
- Writing FastAPI API and DB integration tests using deterministic fake Gemini/OCR/ASR adapters.
- Verifying TypeScript compilation and React UI behavior on `frontend/`.

## Do Not Use When
- Designing high-level system boundaries from scratch (use `proofpath-architect`).

## Core Invariants
1. **Honest Reporting Only**: Never claim tests pass unless actually executed after the final edit with all asserted cases passing; report skipped/mocked boundaries explicitly.
2. **Never Weaken Checks**: Do not delete failing assertions, skip flaky tests silently, or relax Pydantic validators to force a green run.
3. **Fast Deterministic Defaults**: Default unit/API test suites must inject fake `GeminiService`, `OCRService`, and `TranscriptionService` adapters so `pytest` runs offline without hitting external APIs or downloading large weights.
4. **Live Smoke Tests Isolated**: Any optional tests hitting live Gemini API, Neon DB, PaddleOCR, or faster-whisper models must be explicitly marked (e.g., `@pytest.mark.live`) and never silently faked.

## Procedure
1. Organize `backend/tests/` into `unit/` (schemas, graph, contradiction, ranking), `integration/` (FastAPI routes, DB transactions), and `fixtures/` (synthetic sample documents/transcripts).
2. Assert failure paths explicitly: invalid AI JSON payloads rejected by Pydantic, oversized/disallowed uploads returning `4xx`, and immutable audit events preserved on re-processing.
3. Run exact project commands from the environment:
   - Backend: `.\backend\.venv\Scripts\pytest.exe -v`
   - Frontend: `npm.cmd run build` / `npm.cmd test` (via `cmd /c` or `.cmd` in PowerShell).
4. Report exact pass/fail/skip counts and exit codes observed.

## Verification
- Confirm test execution output shows `0` failures and clearly states scope (unit/mocked vs live integration).
