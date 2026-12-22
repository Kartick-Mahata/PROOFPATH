# PROOFPATH Deployment Checklist (GitHub + Neon + Render + Vercel)

> **Zero-Cost Free Tier Stack:** GitHub (Repo) -> Neon (PostgreSQL Free Tier) -> Render (Free Web Service) -> Vercel (Hobby Frontend SPA). Local offline development on `127.0.0.1:5173` + SQLite continues working out of the box when production environment variables are unset.

---

## 0. Pre-Push GitHub Security Verification

Run before pushing to GitHub:

```powershell
git check-ignore -v backend/.env frontend/.env backend/storage/proofpath_dev.db backend/.venv frontend/node_modules frontend/dist
git status
```

Confirm **no `.env` files, database passwords, `.db` files, or API keys** appear in `git status`. Commit only `.env.example` templates.

---

## 1. Neon (PostgreSQL Free Tier Database)

1. Create a free Neon project and database (e.g., `proofpath`).
2. Copy the PostgreSQL connection string from the Neon Dashboard (`postgresql://...` or `postgres://...`).
3. PROOFPATH automatically normalizes `postgres://` / `postgresql://` to `postgresql+psycopg://` and enforces `?sslmode=require` for remote hosts via `backend/app/core/config.py`.

---

## 2. Render (FastAPI Backend Web Service)

You can either deploy using Blueprint ([render.yaml](render.yaml)) or configure manually:

- **Root Directory:** `backend`
- **Runtime:** Python 3 (`PYTHON_VERSION = 3.13.9`)
- **Build Command:**
  ```bash
  pip install -r requirements.txt
  ```
- **Start Command:**
  ```bash
  alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT
  ```
- **Health Check Path:** `/health`
- **Environment Variables:**
  - `APP_ENV` = `production`
  - `AI_MODE` = `mock`
  - `OCR_MODE` = `mock`
  - `ASR_MODE` = `mock`
  - `ALLOW_EXTERNAL_AI_UPLOAD` = `false`
  - `DATABASE_URL` = *(paste your Neon connection string)*
  - `JWT_SECRET_KEY` = *(generate locally with `python -c "import secrets; print(secrets.token_urlsafe(48))"`; 32+ chars)*
  - `CORS_ORIGINS` = `https://<your-vercel-domain>.vercel.app,http://localhost:5173,http://127.0.0.1:5173`

*(Note: After initial deploy on Render Free Tier, you can optionally run `python scripts/seed_demo_data.py` in Render Shell if you want synthetic demo data `CASE-2026-IND-001` pre-populated in Neon.)*

---

## 3. Vercel (React + Vite Frontend SPA)

1. Import your GitHub repository into Vercel.
2. Configure Project Settings:
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add Environment Variable (Preview & Production):
   - `VITE_API_URL` = `https://<your-render-service>.onrender.com`
   - `VITE_APP_NAME` = `PROOFPATH`
4. [frontend/vercel.json](frontend/vercel.json) handles SPA client-side route rewrites (`/(.*) -> /index.html`) so refreshing nested URLs never returns 404.
5. After Vercel assigns your production URL, update `CORS_ORIGINS` on Render to include that exact `https://<your-app>.vercel.app` origin (without trailing slash) and redeploy/restart Render if needed.

---

## 4. Post-Deploy Verification

1. `GET https://<your-render-service>.onrender.com/health` -> HTTP `200` with `{"status": "ok", ...}`
2. `GET https://<your-render-service>.onrender.com/docs` -> HTTP `200` Swagger UI
3. Open `https://<your-vercel-app>.vercel.app` -> Verify Sign In page loads cleanly, register/login works, and `View API Docs` points to your Render URL.
