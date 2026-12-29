# My Life OS — AI Personal Executive Assistant

**My Life OS** is a full-stack, privacy-first AI Personal Executive Assistant built with **React + TypeScript + Vite** and **Python FastAPI + SQLAlchemy + Alembic + APScheduler + SQLite** (PostgreSQL-ready).

It combines natural-language task & schedule management, a persistent smart reminder engine with configurable follow-ups and quiet hours, browser/desktop/Web Push notifications, voice input & text-to-speech, habit tracking, daily/weekly/monthly calendars, learning & career/job pipelines, project milestones, and morning/evening productivity reports.

---

## Key Capabilities

- **5 Core Life Categories**: Personal Life, Learning & Education, Office & Work, Career & Jobs, Projects (plus custom categories).
- **AI Executive Assistant**:
  - Natural-language task creation (`"Remind me to eat lunch at 1 PM"`, `"Schedule exercise every morning at 7 AM"`).
  - Clarification when date/time is ambiguous (never invents dates or times).
  - Multi-step goal breakdown (`"I need to finish three Python topics this week"`).
  - Conversational queries (`"What are my pending tasks?"`, `"What should I do next?"`, `"Give me today's productivity report"`).
  - Schedule rebalancing (`"Move my unfinished tasks to tomorrow"` with confirmation for protected deadlines).
  - Modular AI providers: Free offline **Rule-Based Engine** (default), optional local **Ollama**, or **OpenAI-compatible API** (requires explicit user consent before sending task text externally).
- **Voice Assistant**: Browser Speech-to-Text microphone input and Text-to-Speech responses via Web Speech API (modular `src/lib/voice.ts`).
- **Smart Reminder Engine (Background Persistent)**:
  - Runs in the backend via **APScheduler** — continues triggering reminders even when the dashboard tab is closed.
  - Supports before-due reminders, due reminders, snoozing (`+15m`, `+30m`, `+1h`), rescheduling (cancels old reminders cleanly), recurring tasks (`daily`, `weekdays`, `weekly`, `monthly`), and repeated follow-ups (`15`, `30`, `60`, `120` minutes).
  - Completing a task immediately stops all future pending/snoozed reminders for that task.
  - Configurable **Quiet Hours** (default `23:00`–`07:00` `Asia/Kolkata`) suppress repeated follow-up notifications and defer them until quiet hours end.
  - Deduplication keys prevent duplicate alerts.
- **Notifications & PWA**:
  - Real-time in-app alerts + Server-Sent Events (`/api/notifications/stream`).
  - Desktop Notifications API + Service Worker (`/sw.js`) + VAPID Web Push (`/api/notifications/subscribe`).
- **Daily & Weekly Reports**: Automated morning brief (`08:00`), evening productivity report (`21:00`), and 7-day analytics charts.
- **Security & Privacy**:
  - Per-user data model (`users`, `user_preferences`, `activity_logs`) ready for multi-user JWT mode (`ENABLE_AUTH=true`).
  - CORS allowlisting, Pydantic input validation, no hardcoded secrets, no third-party password storage, JSON data export, complete data deletion, integration disconnect, and audit logging.

---

## Project Structure

```text
d:\tracker\
├── .env.example
├── README.md
├── docs\
│   └── ARCHITECTURE_AND_API.md
├── backend\
│   ├── alembic.ini
│   ├── alembic\
│   ├── requirements.txt
│   ├── app\
│   │   ├── main.py
│   │   ├── core\          # config, database, security, timezone utilities
│   │   ├── models\        # 15 SQLAlchemy models (UTC storage, multi-user ready)
│   │   ├── schemas\       # Pydantic v2 request/response schemas
│   │   ├── services\      # reminder engine, planner, NLP parser, AI, reports, push, audit
│   │   └── api\           # FastAPI REST & SSE routers
│   └── tests\             # Pytest suite
└── frontend\
    ├── package.json
    ├── vite.config.ts
    ├── public\            # PWA manifest, icon, sw.js service worker
    └── src\               # React + TypeScript UI (12 navigation views)
```

---

## Windows Installation & Run Guide (PowerShell, No Admin Required)

### Prerequisites
- **Python 3.10+** (`python --version`)
- **Node.js 18+** & **npm** (`node --version`, `npm --version`)

### 1. Configure Environment
From `d:\tracker`:
```powershell
Copy-Item .env.example .env
```
Edit `.env` if you want to change `TIMEZONE` (defaults to `Asia/Kolkata`), `AI_PROVIDER`, or `ENABLE_AUTH`.

### 2. Backend Setup (FastAPI + SQLite + Alembic)
```powershell
cd d:\tracker\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
alembic upgrade head
```
> **Note on PowerShell Execution Policy:** If `Activate.ps1` is blocked on your laptop without admin rights, either run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` or invoke the venv Python directly: `.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload`.

Start the backend server on `http://127.0.0.1:8000`:
```powershell
cd d:\tracker\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
Interactive Swagger API docs are available at `http://127.0.0.1:8000/docs`.

### 3. Frontend Setup (React + Vite)
Open a second PowerShell window:
```powershell
cd d:\tracker\frontend
npm install
npm run dev
```
Open **http://localhost:5173** in Chrome or Edge.

---

## Optional: Local Ollama AI Setup (Free & Private)
1. Install Ollama from https://ollama.com and pull a model:
   ```powershell
   ollama pull llama3.2
   ```
2. Ensure Ollama is running on `http://127.0.0.1:11434`.
3. In **My Life OS -> Settings**, switch **AI Provider** to **Local Ollama Model** and save.
4. If Ollama is offline, My Life OS automatically falls back to its built-in deterministic Rule-Based Engine.

---

## Running Tests & Build Verification

### Backend Tests (`pytest`)
```powershell
cd d:\tracker\backend
.\.venv\Scripts\python.exe -m pytest -v
```

### Frontend TypeScript Check & Production Build
```powershell
cd d:\tracker\frontend
npm run build
```

---

## Production Deployment (Phone-Ready HTTPS via Render, Railway, or Docker)

Deployment templates are included in the repository root:
- [Dockerfile](file:///d:/tracker/Dockerfile) (unified container serving both the built React PWA and FastAPI backend on one HTTPS origin)
- [render.yaml](file:///d:/tracker/render.yaml) (Render Blueprint with managed PostgreSQL + `ENABLE_AUTH=true` + auto-generated `SECRET_KEY`)
- [Procfile](file:///d:/tracker/Procfile)
- [docker-compose.yml](file:///d:/tracker/docker-compose.yml) & [Caddyfile](file:///d:/tracker/Caddyfile)

### Fastest Cloud Deploy (for Phone Access + PWA Install)
1. Push `d:\tracker` to a **private GitHub repository** (`.gitignore` excludes `.env`, `*.db`, `.venv`, and `vapid_keys.json`).
2. On **Render** (https://render.com): click **New -> Blueprint**, connect your GitHub repo (`render.yaml` provisions PostgreSQL + the web service automatically with `ENABLE_AUTH=true`).
   - *Note:* Render's free web service sleeps after 15 minutes of inactivity, which pauses background reminders while asleep; upgrade to an always-on instance (or Railway/VPS) for 24/7 background reminder alerts.
3. Open your live `https://<app>.onrender.com` URL on your phone:
   - Create your account on the **Sign In / Create Account** screen.
   - Tap **Add to Home Screen** in Chrome (Android) or **Share -> Add to Home Screen** in Safari (iOS) to install **My Life OS** as a mobile PWA.
   - Go to **Notifications** and tap **Enable Desktop / Web Push** (works over HTTPS).

---

## CI/CD Pipeline (GitHub Actions)

Workflow files are configured in [.github/workflows/ci-cd.yml](file:///d:/tracker/.github/workflows/ci-cd.yml) and [.github/dependabot.yml](file:///d:/tracker/.github/dependabot.yml).

On every push or pull request to `main`, GitHub Actions runs:
1. **Backend CI (`backend-ci`):** Installs `backend/requirements.txt`, verifies `alembic upgrade head` on a clean SQLite database, and runs `pytest -v`.
2. **Frontend CI (`frontend-ci`):** Installs `frontend/package-lock.json` via `npm ci` and runs `npm run build` (`tsc -b && vite build`).
3. **Container Verification (`docker-build`):** Builds the unified [Dockerfile](file:///d:/tracker/Dockerfile) image to catch packaging regressions before deployment.
4. **CI-Gated Production Deploy (`deploy`):** Runs on `push` to `main` after all checks pass. To trigger Render automatically only after CI passes:
   - In Render service **Settings**, set **Auto-Deploy** to `No` and copy the **Deploy Hook** URL.
   - In your GitHub repo **Settings → Secrets and variables → Actions**, add secret `RENDER_DEPLOY_HOOK_URL` with that URL.

---

## Browser Limitations & Local Development Notes

1. **Voice Recognition (Web Speech API)**:
   - Supported best in **Google Chrome** and **Microsoft Edge**.
   - Browser `SpeechRecognition` sends microphone audio to the browser vendor's cloud speech service, so an **active internet connection** is required for voice-to-text.
   - Text-to-Speech (`speechSynthesis`) works offline in most modern browsers.
2. **Desktop & Web Push Notifications**:
   - On `http://localhost:5173`, browser **Desktop Notifications** work once you click **Enable Desktop / Web Push** in the **Notifications** page and grant permission.
   - **Mobile Web Push** requires **HTTPS** (a secure origin with a valid certificate, e.g. behind Caddy/Nginx/Cloudflare Tunnel when deployed).
   - For local-only development, `backend/vapid_keys.json` is auto-generated the first time VAPID keys are requested if none are set in `.env`.

---

## Troubleshooting

| Issue | Fix |
| --- | --- |
| `Activate.ps1 cannot be loaded because running scripts is disabled` | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` or call `.\.venv\Scripts\python.exe` directly. |
| Frontend cannot reach backend API | Verify uvicorn is running on `http://127.0.0.1:8000` (`http://127.0.0.1:8000/api/health`). Vite proxies `/api` to port `8000`. |
| Notifications do not appear on Windows | Check Windows Focus Assist / Do Not Disturb settings and ensure browser site permission for `localhost:5173` is set to **Allow**. |
| `alembic upgrade head` fails after editing models | Ensure you are inside `d:\tracker\backend` and using `.\.venv\Scripts\python.exe -m alembic upgrade head`. |
| Switching from SQLite to PostgreSQL | Update `DATABASE_URL` in `.env` to `postgresql+psycopg://user:pass@host:5432/lifeos`, install `psycopg[binary]`, and run `alembic upgrade head`. |
