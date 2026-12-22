# PROOFPATH Hackathon Demo Runbook

> **Zero-Cost Offline Mode:** This demo runs 100% locally with `AI_MODE=mock`, `OCR_MODE=mock`, `ASR_MODE=mock`, `ALLOW_EXTERNAL_AI_UPLOAD=false`, and local SQLite (`backend/storage/proofpath_dev.db`). Zero paid APIs or cloud accounts are needed, and all seeded records in [demo_data/CASE-2026-IND-001/](../../demo_data/CASE-2026-IND-001) are synthetic.

---

## Architecture Overview

```mermaid
flowchart LR
    UI["React 19 + Vite UI"] -->|"Bearer JWT + JSON/Multipart"| API["FastAPI REST API"]
    API -->|"Hash + Immutable File Store"| Store["Local SHA-256 Storage + SQLite"]
    API -->|"Modular Extractors (Mock-Safe)"| Extract["Document / Mock OCR / Mock ASR"]
    Extract -->|"Pydantic v2 Claims"| EDG["NetworkX Evidence Dependency Graph"]
    EDG -->|"Deterministic Rules"| CD["Contradiction Detector"]
    EDG -->|"0-100 Gap Rubric"| NBEE["Next-Best-Evidence Engine"]
    CD -->|"CONTRADICTS Edges"| UI
    NBEE -->|"Ranked Actions"| UI
    API -->|"Reviewer/Admin Only"| Gov["Human Review + Append-Only Audit"]
```

---

## 1. Local Prerequisites & Setup (PowerShell)

1. Ensure `backend/.env` exists (never commit it) and contains a locally generated 32+ character `JWT_SECRET_KEY` alongside zero-cost defaults:

```powershell
# Generate a local random JWT secret (print to paste into git-ignored backend/.env)
.\backend\.venv\Scripts\python.exe -c "import secrets; print('JWT_SECRET_KEY=' + secrets.token_urlsafe(36))"
```

2. Ensure Alembic migrations are at head (`0003_add_contradictions_and_reviews`) and seed the synthetic dataset:

```powershell
Push-Location backend
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe scripts\seed_demo_data.py
Pop-Location
```

3. Start the Backend API and Frontend UI in two terminals:

```powershell
# Terminal 1 — FastAPI Backend (from backend/)
.\backend\.venv\Scripts\uvicorn.exe app.main:app --app-dir backend --host 127.0.0.1 --port 8000

# Terminal 2 — React + Vite Frontend (from frontend/)
Push-Location frontend
npm.cmd run dev
```

Open **http://127.0.0.1:5173** in your browser.

---

## 2. Local Demo Accounts (`*.local` Synthetic Users Only)

| Role | Email | Password (Local Demo Only) | Permissions Demonstrated |
|---|---|---|---|
| **Investigator** | `investigator@proofpath.local` | `DemoOnly!ProofPath2026` | Create cases/requirements, upload/extract evidence, verify SHA-256, run analysis (`403` on Reviews) |
| **Reviewer** | `reviewer@proofpath.local` | `DemoOnly!ProofPath2026` | Verify SHA-256, run analysis, resolve/dismiss contradictions, approve case closure |
| **Admin** | `admin@proofpath.local` | `DemoOnly!ProofPath2026` | Full governance + case operations |
| **Viewer** | `viewer@proofpath.local` | `DemoOnly!ProofPath2026` | Read-only inspection across all case tabs (`403` on mutations) |

---

## 3. Five-Minute Hackathon Judge Walkthrough (`CASE-2026-IND-001`)

### Minute 1 — Zero-Cost Safety & Provenance Ledger
1. Point out the top bar green pill: `AI: mock | OCR: mock | ASR: mock` (from `GET /health`).
2. Sign in as **`investigator@proofpath.local`**.
3. Open case **`CASE-2026-IND-001`** (*Substation Transformer B-04 Thermal & Oil Leak Safety Inspection*).
4. In **Tab 1 (`Overview & Requirements`)**, highlight 4 requirements (`3 satisfied`, `REQ-CALIB-CERT` intentionally `missing`).
5. In **Tab 2 (`Evidence & Provenance`)**, show the SHA-256 digests and click **Verify Integrity** on `field_sensor_log_shift_a.txt` to demonstrate real on-disk byte verification.

### Minute 2 — Interactive NetworkX Evidence Dependency Graph
1. Switch to **Tab 3 (`Graph (EDG) & Claims`)**.
2. Show the 4 layered columns rendered in native SVG (`CASE -> REQUIREMENTS -> EVIDENCE -> CLAIMS`).
3. Click the red dashed **`CONTRADICTS`** edges or claim nodes (`temperature=42` vs `temperature=89`, `valve_status=SAFE` vs `valve_status=UNSAFE`) to inspect exact `source_excerpt` provenance.

### Minute 3 — Contradiction Detection & Next-Best-Evidence Engine (NBEE)
1. Switch to **Tab 4 (`Contradictions & NBEE`)** and click **Run Analysis** (idempotent: zero duplicate pairs created).
2. Show the 3 deterministic contradictions:
   - `numeric_mismatch` (**critical**): `42 C` vs `89 C`
   - `status_conflict` (**critical**): `SAFE` vs `UNSAFE`
   - `timestamp_mismatch` (**medium**): `09:15:00Z` vs `14:40:00Z`
3. Scroll to **Next-Best-Evidence Recommendations**: ranked `0–100` actions prioritizing critical open conflicts (`96`), missing `REQ-CALIB-CERT` (`82`), and mock OCR observation corroboration (`46`).

### Minute 4 — Separation of Duties & Live Corroboration Upload
1. Switch to **Tab 5 (`Human Review`)** while signed in as `investigator@proofpath.local`.
2. Show the **Separation-of-Duties Active** warning (`investigator` cannot approve or dismiss contradictions; enforced server-side with HTTP `403`).
3. Return to **Tab 2 (`Evidence & Provenance`)**, upload [`live_upload_corroboration_report.txt`](../../demo_data/CASE-2026-IND-001/live_upload_corroboration_report.txt) linked to **`REQ-CALIB-CERT`**, and click **Extract Claims** so `REQ-CALIB-CERT` transitions to `satisfied`.

### Minute 5 — Independent Reviewer Closure Safety Gate (`409` -> `201`)
1. Click **Logout** and sign in as **`reviewer@proofpath.local`**.
2. In **Tab 5 (`Human Review`)**, attempt **`approve_case`** before resolving contradictions -> backend blocks closure with **HTTP `409 Conflict`**!
3. Submit **`resolve_contradiction`** for each open contradiction with a human rationale.
4. Submit **`approve_case`** -> succeeds (`HTTP 201`), updates case status to `closed`, and appends immutable `HumanReview` + `AuditLog` entries.

---

## 4. Optional Live Tamper-Quarantine Demo

To demonstrate zero-trust evidence integrity during Q&A:
1. Upload a throwaway `.txt` file to a test case via Tab 2.
2. Modify 1 byte of that UUID file inside `backend/storage/evidence/<case_id>/` (git-ignored).
3. Click **Verify Integrity** in Tab 2 -> SHA-256 mismatch marks the item `quarantined`, appends `evidence.integrity_mismatch` to `audit_logs`, and promotes `quarantined_or_failed_evidence` (`Score 90–95`) to rank #1 in NBEE.
