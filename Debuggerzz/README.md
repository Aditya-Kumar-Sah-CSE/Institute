# Debuggerzz (`Debuggerzz/`)

Production web platform for structured courses, coding practice sheets, live coding battles, compilers/labs, NPTEL tracking, study routines, and AI tutoring.

## Architecture Overview

| Layer | Stack | Location |
| --- | --- | --- |
| **Frontend & BFF** | Next.js 16.2.9 (App Router, Turbopack), React 19, TypeScript 5 | `src/app/`, `src/components/`, `src/features/` |
| **Backend API** | FastAPI 0.116, Python 3.12, `asyncpg` (Supabase Transaction Pooler), Redis | `api_fastapi/` |
| **Database & Realtime** | Supabase PostgreSQL 17, Auth, RLS, Storage, Realtime WebSockets | `supabase/migrations/` |
| **Client Sandbox Tools** | Monaco Editor, `@webcontainer/api`, `sql.js`, `xterm`, `dexie` | `src/features/code-arena/`, `src/features/runtimes/` |
| **Scheduled Jobs** | Vercel daily crons + GitHub Actions 5-min battle finalizer | `vercel.json`, `../.github/workflows/` |

## Directory Structure

```text
Debuggerzz/
├── src/
│   ├── app/                    # App Router pages & 112 API route handlers
│   ├── components/             # Shared UI primitives, layout, latex, modals
│   ├── features/               # Domain modules (code-arena, courses, goals, etc.)
│   ├── hooks/                  # Shared React hooks
│   ├── lib/                    # Supabase clients, AI providers, proxies, utils
│   ├── modules/                # Strangler-fig module exports
│   ├── styles/                 # Global CSS tokens & themes
│   └── types/                  # Shared TypeScript types
├── api_fastapi/
│   ├── app/                    # Core config/DB/security + 8 modular routers (/api/v1/*)
│   ├── tests/                  # Pytest security, RBAC & DB isolation tests
│   ├── benchmarks/             # Load benchmark scripts
│   ├── requirements.txt        # Runtime dependencies only
│   ├── requirements-dev.txt    # Runtime + pytest test dependencies
│   └── Dockerfile              # Production container image (Python 3.12 slim)
├── supabase/
│   ├── config.toml             # Local Supabase config
│   └── migrations/             # Sequential SQL migrations (001–159 on main)
├── scripts/                    # See scripts/README.md
├── tests/                      # Node unit & integration tests
├── docs/                       # See docs/README.md
└── public/                     # Static assets, manifest.json, sw.js
```

## Local Development

### 1. Next.js App

```bash
cd Debuggerzz
cp .env.example .env.local      # Fill in required values locally (never commit)
npm ci
npm run dev
```

### 2. FastAPI Backend

```bash
cd Debuggerzz/api_fastapi
python -m venv .venv
source .venv/bin/activate       # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
cp .env.example .env            # Fill in Supabase Transaction Pooler URL & keys
uvicorn app.main:app --reload --port 8000
```

## Database & Migrations

- Migrations live in `supabase/migrations/`. Never modify or delete already-applied migrations.
- FastAPI connects through **Supabase Transaction Pooler** (`DATABASE_URL`); Supabase Realtime WebSockets run independently from the browser.
- Pending cross-branch migration collisions (`157–159` vs `160–162` vs `160_battle_host_certificates.sql`) are documented in [docs/database/migration-reconciliation-report.md](docs/database/migration-reconciliation-report.md).

## API Documentation

Full endpoint inventory (112 Next.js routes + 30 FastAPI endpoints, auth guards, consumers, duplicates, and recommendations): [docs/api/api-inventory.md](docs/api/api-inventory.md).

## Testing & Validation

```bash
# TypeScript
npx tsc --noEmit

# ESLint
npm run lint

# Next.js Production Build
npm run build

# Node Unit Tests (excluding legacy extensionless attachments.test.ts if tsx is absent)
node --test --experimental-strip-types tests/*.test.ts

# FastAPI Tests
cd api_fastapi && pytest
```

## Deployment

- **Frontend (Vercel):** Note both root `vercel.json` and `Debuggerzz/vercel.json` exist; keep them synchronized with the configured Vercel Root Directory. Daily crons run via `vercel.json`; every-5-minute battle finalization runs via `../.github/workflows/finalize-battles.yml`.
- **Backend (Render):** Build context `Debuggerzz/api_fastapi` using `Dockerfile`. Configure environment variables via the host dashboard.

## Environment Variables (Names Only)

See [.env.example](.env.example) and [api_fastapi/.env.example](api_fastapi/.env.example) for the complete list of variable names. Never commit secret values.

Key groups:
- **Supabase:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`
- **Proxy & Origins:** `FASTAPI_BACKEND_URL`, `FASTAPI_INTERNAL_URL`, `FASTAPI_PROXY_TIMEOUT_MS`, `ENABLE_LEGACY_BFF_FALLBACK`, `ALLOWED_ORIGINS`
- **Security & Crons:** `CRON_SECRET`, `ENCRYPTION_SECRET`, `SUPER_ADMIN_EMAIL`
- **AI / Search / Integrations:** `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`
- **Web Push:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`

## Security Notice

Historical scripts moved to `scripts/archive/` and legacy docs on `origin/main` matched hardcoded credential patterns during audit; rotate any legacy credentials immediately and never re-use them. See `docs/README.md` for full status.

