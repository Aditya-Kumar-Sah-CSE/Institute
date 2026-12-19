# Debuggerzz (`Debuggerzz/`)

Canonical developer guide for the **Smart Learn / Debuggerzz** application — covering the **Next.js 16** frontend & BFF, **FastAPI** backend service, **Supabase** database/auth/realtime/storage layers, local development, testing, and deployment.

---

## 1. Application Overview

Debuggerzz provides:
- **Courses & Guided Workspaces:** Structured video/markdown lessons, interactive steps, MCQs, and doubt forums.
- **Code Arena:** Curated practice sheets (DSA, SQL, Aptitude, TCS Prep), competitive live coding battles with Realtime updates, leaderboard/podium finalization, and downloadable certificates.
- **Compilers & Labs:** Multi-language compiler (Monaco Editor + Wandbox/Judge0/FastAPI execution + Local PC Folder via File System Access API), Browser Node/Python Lab (`@webcontainer/api`), and client-side SQL sandbox (`sql.js`).
- **Student Productivity & Community:** Study goals/routines, polls, notices, chat, mini-games, and AI tutoring.

---

## 2. Detailed Architecture

```mermaid
flowchart LR
  U["Browser / PWA"] -->|"SSR & App Routes"| NX["Next.js 16 App Router (Vercel)"]
  U -->|"WebSockets (postgres_changes / presence)"| RT["Supabase Realtime"]
  NX -->|"Domain APIs (/api/*) & Server Actions"| PG[("Supabase PostgreSQL 17")]
  NX -->|"/api/v1/[...path] BFF Proxy"| FA["FastAPI Backend (Render)"]
  FA -->|"asyncpg + Transaction Pooler"| PG
  NX -->|"Buckets & OAuth Proxy"| ST["Supabase Storage / Google Drive"]
  GHA["GitHub Actions (*/5 cron)"] -->|"CRON_SECRET Bearer"| NX
```

---

## 3. Frontend Architecture & Route Organization

All frontend source lives under `src/`:

- **`src/app/` (Next.js App Router):**
  - `(auth)/`: Login, signup, password reset, email verification.
  - `(dashboard)/`: Student workspace (`/dashboard`, `/courses`, `/code-arena`, `/code-arena/compiler`, `/node`, `/lab`, `/profile`, `/notices`, `/polls`, `/doubts`, `/settings`, `/certificates/[id]`).
  - `(admin)/` & `super-admin/`: Administrative portals (`/admin/*`, `/super-admin/*`).
  - `(instructor)/`: Instructor course builder, submissions, and battle management (`/instructor/*`).
  - `(game)/`: Multiplayer Tic-Tac-Toe, Rock-Paper-Scissors, and Code Arena Breaker game.
  - `(public)/`, `admission/`, `[slug]/`, `pwa-start/`: Public legal/share/certificate verification pages and tenant/PWA entry points.
  - `api/`: **105** Next.js Route Handlers (see [docs/api/api-inventory.md](docs/api/api-inventory.md)).
- **`src/features/`:** 23 domain modules (`activity`, `admin`, `ai-settings`, `analytics`, `auth`, `chat`, `code-arena`, `coding`, `courses`, `doubts`, `feedback`, `games`, `gamification`, `goals`, `instructor`, `leaderboard`, `notices`, `notifications`, `polls`, `profile`, `runtimes`, `storage`, `stories`).
- **`src/components/`:** Shared UI primitives (`ui/`), layout (`Navbar`, `Sidebar`, `Footer`, `NotificationBell`), and shared widgets.
- **`src/lib/`:** Supabase SSR/admin clients, `fastapi-proxy.ts` BFF client, AI providers, feature flags, and security/API helpers.
- **`src/styles/`, `src/hooks/`, `src/modules/`, `src/types/`:** Global CSS design tokens, shared hooks, strangler-fig module exports, and TypeScript types.

---

## 4. Backend Architecture & FastAPI Routers

The independent FastAPI service lives under `api_fastapi/`:

- **Entry Point (`app/main.py`):** `create_app()` initializes `DatabaseManager`, `SupabaseJwtVerifier`, `DistributedRateLimiter`, `HttpClientManager`, CORS, GZip, `RequestContextMiddleware`, and `ORJSONResponse`.
- **Core (`app/core/`):**
  - `config.py`: Fail-closed Pydantic `Settings` (requires `NEXT_PUBLIC_SUPABASE_URL`, `DATABASE_URL`, `ENCRYPTION_SECRET`, `SUPER_ADMIN_EMAIL` when `APP_ENV=production`).
  - `database.py`: `asyncpg` pool with `scoped_user_transaction()` setting transaction-local JWT claims.
  - `security.py`: Local JWKS + optional HS256 JWT verifier.
  - `rate_limit.py`, `dependencies.py`, `exceptions.py`, `logging.py`.
- **8 Versioned Routers (`/api/v1/*`, `30` total endpoints including `/health` and `/ready`):**
  - `platform` (`/health`, `/health/ready`, `/platform/{leaderboard,me,dashboard}`)
  - `courses` (`/courses/catalog`, `/courses/{course_id}`, lesson completion)
  - `code_arena` (`/code/problems`, `/code/sheets`, `/code/submissions`, `/code/execute`)
  - `admin` (`/admin/overview-stats`, `/admin/users`, `/admin/users/{user_id}/role`)
  - `lab` (`/lab/templates`, `/lab/sql-questions`)
  - `runtimes` (`/runtimes/capabilities`, `/runtimes/templates`, `/runtimes/workspace/files`)
  - `games` (`/games/stats`, `/games/leaderboard`, `/games/sessions`)
  - `notifications` (`/notifications`, `/notifications/{notification_id}/read`)

---

## 5. API Communication & BFF Responsibilities

- **Next.js BFF Gateway (`src/app/api/v1/[...path]/route.ts` → `src/lib/fastapi-proxy.ts`):**
  - Restricts proxied paths to `ALLOWED_V1_PREFIXES` (`health`, `platform`, `courses`, `code`, `lab`, `runtimes`, `games`, `admin`, `notifications`).
  - Forwards caller `Authorization: Bearer` header or resolves the Supabase SSR session token from cookies.
  - Enforces endpoint body limits (64 KB–512 KB), CSRF origin checks on mutating requests, and a bounded 25s upstream timeout (within `maxDuration = 45s` to accommodate Render cold starts).
  - Supports optional legacy Next.js route fallback on selected endpoints when `ENABLE_LEGACY_BFF_FALLBACK` is enabled.
- **Direct Next.js Routes:** Features such as Live Battles, Google Drive OAuth/files, PWA share target, crons, and Cloud IDE file routes remain served directly by Next.js `/api/*` handlers.

---

## 6. Authentication & Authorization Flow

1. **Browser → Next.js (`middleware.ts` → `src/lib/supabase/middleware.ts`):**
   - Validates Supabase SSR auth cookies (`authVerifyCache` 12s TTL + single-flight deduplication; `roleCache` 20s TTL).
   - Public API allowlist (`isPublicApi`): `/api/health`, `/api/v1*`, `/api/public/*`, `/api/cron/*`, `/api/auth/callback`, `/api/coding/contests`. All other `/api/*` routes return `401` when unauthenticated.
2. **Next.js Route Handlers & Server Actions:**
   - Guarded by `getUser()`, `getCodeArenaActor()`, `requireAdmin()`, or `requireSuperAdmin()` (fail-closed on `profiles.status !== 'active'`).
3. **FastAPI (`app/core/security.py` & `dependencies.py`):**
   - Verifies Supabase JWT signatures locally against `${NEXT_PUBLIC_SUPABASE_URL}/auth/v1/.well-known/jwks.json` (`ES256`/`RS256`, or `HS256` only if `SUPABASE_JWT_SECRET` is configured).
   - Queries `profiles` inside `scoped_user_transaction()` and enforces `require_admin` for `/api/v1/admin/*`.

---

## 7. Database Architecture

- **Source of Truth:** Supabase PostgreSQL `17` with Row-Level Security (RLS).
- **FastAPI Pooler Budget:** `app/core/database.py` targets **Supabase Transaction Pooler (Supavisor, port `6543`)** with `db_statement_cache_size=0` and `db_pool_min_size=1`, `db_pool_max_size=6` (keeping `workers * max_size` comfortably below the tier's `max_connections=60` limit).
- **Transaction-Scoped RLS:** `DatabaseManager.scoped_user_transaction()` runs `SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)` inside an explicit transaction so pooled connections never leak caller identity across requests.

---

## 8. Supabase Migration Workflow

- Migrations live in `supabase/migrations/` (`001` through `159` on `main`).
- **Rule:** Never edit, rename, or delete migrations that have already been applied to staging or production.
- **Pending Reconciliation:** Cross-branch migrations (`160–163`: security delta, public profiles, contest reminders/Web Push, and Option 1 `coding_battle_host_certificates`) are prepared on a separate branch (`feat/reconcile-migrations-160-to-163`) and documented in [docs/database/migration-reconciliation-report.md](docs/database/migration-reconciliation-report.md).
- **Known Config Note:** `supabase/config.toml` still has `project_id = "institute1"` (unmodified legacy identifier).

---

## 9. Realtime Implementation

Browser clients connect directly to **Supabase Realtime WebSockets** independently from FastAPI's database pooler:
- **Live Battles (`src/features/code-arena/hooks/useBattleRealtime.ts`):** Subscribes to `postgres_changes` on battle state; clients refetch authoritative standings via Next.js endpoints (preserving host-only live leaderboard authorization).
- **Notifications & XP (`NotificationBell.tsx`, `XpCelebrator.tsx`):** User-scoped `postgres_changes` listeners.
- **Chat & Games (`ChatInterface.tsx`, `games/tic-tac-toe`, `games/rock-paper-scissors`):** Message subscriptions, `global_presence`, WebRTC call signaling, and game room channels.

---

## 10. Storage Implementation

- **Supabase Storage:** Buckets such as `branding` (logos & lesson uploads) and `story_media` accessed via `@supabase/supabase-js` `.storage.from(...)`.
- **Google Drive User Storage:** OAuth flow (`/api/auth/google-drive/{connect,callback}`) with CSRF state cookie, resumable uploads (`/api/drive/upload/resumable`), and file proxy (`/api/drive/files/[fileId]`).

---

## 11. Background Jobs & Scheduled Automation

| Job | Schedule | Trigger | Auth |
| --- | --- | --- | --- |
| `/api/cron/cleanup-pending-users` | `0 3 * * *` (daily) | `vercel.json` | `CRON_SECRET` Bearer |
| `/api/cron/finalize-battles` | `*/5 * * * *` (every 5 min) | `../.github/workflows/finalize-battles.yml` | `CRON_SECRET` Bearer |
| `/api/cron/cleanup-stories` | *Unscheduled* | Route exists in `src/app/api/cron/cleanup-stories/route.ts` | `CRON_SECRET` Bearer |

---

## 12. Testing Strategy

- **Node.js Unit & Integration Tests (`tests/`):** 21 test files covering auth, battle concurrency/realtime/UX, certificates, cron finalization, FastAPI proxy, schema fallback, super-admin guards, and theme tokens.
  - Run individually or as a suite from `Debuggerzz/`:
    ```bash
    # PowerShell (excludes attachments.test.ts which uses extensionless TS imports without tsx)
    $tests = Get-ChildItem tests\*.test.ts | Where-Object { $_.Name -ne 'attachments.test.ts' } | ForEach-Object { $_.FullName }
    node --test --experimental-strip-types $tests
    ```
- **FastAPI Pytest (`api_fastapi/tests/`):** 78 tests covering JWT verification, RBAC/IDOR, transaction isolation, migration/RLS security contracts, and endpoint observability:
  ```bash
  cd api_fastapi
  pytest
  ```

---

## 13. Local Development Setup

```bash
# 1. Next.js (from Debuggerzz/)
npm ci
cp .env.example .env.local    # Populate required values locally
npm run dev                   # http://localhost:3000

# 2. FastAPI (from Debuggerzz/api_fastapi/)
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS/Linux:        source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env          # Populate Supabase & pooler values
uvicorn app.main:app --reload --port 8000
```

Optional local companion: see [../tools/smart-learn-companion/README.md](../tools/smart-learn-companion/README.md).

---

## 14. Environment Variable Reference (Names Only)

Never commit actual values. Required/optional status is based on production runtime checks in code.

### Next.js (`Debuggerzz/.env.example`)

| Variable | Scope | Purpose | Status |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project URL | **Required** |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Supabase anonymous key for SSR/browser | **Required** |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only | Privileged server/cron/admin Supabase client | **Required** |
| `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_URL` | Public | Canonical site URLs for links/OAuth/metadata | Optional (recommended) |
| `ALLOWED_ORIGINS` | Server-only | Additional CORS/CSRF origins for BFF proxy | Optional |
| `FASTAPI_BACKEND_URL`, `FASTAPI_INTERNAL_URL` | Server-only | Upstream Render FastAPI base URL | Required for BFF |
| `FASTAPI_PROXY_TIMEOUT_MS`, `FASTAPI_TIMEOUT_MS` | Server-only | Upstream proxy timeout budget (ms) | Optional (default `25000`) |
| `ENABLE_LEGACY_BFF_FALLBACK` | Server-only | Enable fallback to Next.js routes on proxy failure | Optional |
| `NEXT_PUBLIC_USE_FASTAPI_BACKEND` | Public | Feature toggle for FastAPI routing | Optional |
| `CRON_SECRET` | Server-only | Bearer secret authenticating `/api/cron/*` | **Required** for crons |
| `ENCRYPTION_SECRET`, `NEXTAUTH_SECRET` | Server-only | Token encryption key (`NEXTAUTH_SECRET` fallback) | Required for OAuth tokens |
| `SUPER_ADMIN_EMAIL` | Server-only | Super-admin account email check | Required for super-admin |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, `GOOGLE_REDIRECT_URI` | Server-only | Google Drive OAuth credentials & callback | Optional (Drive feature) |
| `NEXT_PUBLIC_GOOGLE_SHEET_URL` | Public | Public admission sheet integration URL | Optional |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `GROQ_MODEL`, `OPENAI_API_KEY`, `XAI_MODEL`, `GOOGLE_API_KEY`, `GOOGLE_SEARCH_API_KEY`, `GOOGLE_SEARCH_CX`, `SERP_API_KEY`, `SERPAPI_KEY` | Server-only | AI tutors, voice, code analysis & web search | Optional (per AI feature) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Server-only / Public | Web Push VAPID keys (when push is enabled) | Optional |
| `SMART_LEARN_COMPANION_URL`, `SMART_LEARN_COMPANION_TOKEN`, `ENABLE_LOCAL_COMPANION_IN_CLOUD` | Server-only | Local desktop companion bridge settings | Optional |
| `DATABASE_URL`, `DIRECT_URL`, `POSTGRES_URL`, `SUPABASE_DB_URL`, `ENV_FILE` | CLI scripts only | Used solely by `scripts/` DB utilities | Scripts only |

### FastAPI (`Debuggerzz/api_fastapi/.env.example`)

| Variable | Scope | Purpose | Status |
| --- | --- | --- | --- |
| `APP_ENV` (or `ENVIRONMENT`), `APP_NAME`, `API_VERSION`, `LOG_LEVEL`, `API_ENABLE_DOCS` | Server-only | Runtime environment, metadata & OpenAPI toggle | Optional (defaults in `config.py`) |
| `NEXT_PUBLIC_SUPABASE_URL` (or `SUPABASE_URL`) | Server-only | Issuer & JWKS endpoint derivation | **Required in prod** |
| `SUPABASE_JWT_SECRET` | Server-only | Enables optional legacy `HS256` JWT verification | Optional |
| `DATABASE_URL` | Server-only | Supabase **Transaction Pooler** DSN (`asyncpg`) | **Required in prod** |
| `DB_POOL_MIN_SIZE`, `DB_POOL_MAX_SIZE`, `DB_COMMAND_TIMEOUT_SEC`, `DB_STATEMENT_CACHE_SIZE` | Server-only | Pool sizing (`statement_cache_size=0` for pooler) | Optional (tuned defaults) |
| `ENCRYPTION_SECRET`, `INTERNAL_PROXY_SECRET`, `SUPER_ADMIN_EMAIL` | Server-only | Security configuration (`ENCRYPTION_SECRET` & `SUPER_ADMIN_EMAIL` required in prod; `INTERNAL_PROXY_SECRET` currently defined in `config.py` only) | **Required in prod** |
| `ALLOWED_ORIGINS` | Server-only | CORS allowlist (wildcard `*` forbidden in staging/prod) | Optional |
| `REDIS_URL`, `RATE_LIMIT_DEFAULT_PER_MIN` (or `RUN_RATE_LIMIT_DEFAULT`) | Server-only | Redis rate-limiter connection & default limit | Optional |

---

## 15. Build & Lint Commands

Run from `Debuggerzz/` (or use `npm --prefix Debuggerzz` / root scripts):

```bash
npx tsc --noEmit   # TypeScript type-check
npm run lint       # ESLint (eslint-config-next; scripts/ & *.js ignored)
npm run build      # Next.js 16 Turbopack production build (--max-old-space-size=4096)
npm run start      # Serve production build
```

---

## 16. Deployment Procedures

- **Vercel:** Set Project Root Directory to `Debuggerzz` (or keep repo root with root `vercel.json`). Ensure `Debuggerzz/vercel.json` keeps `/node` COEP (`credentialless`) and COOP (`same-origin`) for `@webcontainer/api` while `/code-arena/compiler` stays free of `COEP: require-corp`.
- **Render:** Set Service Root Directory to `Debuggerzz/api_fastapi` and deploy via `Dockerfile` (`requirements.txt` installs runtime dependencies only, keeping images lean). Keep `DATABASE_URL` on Supabase Transaction Pooler.

---

## 17. Troubleshooting

- **`tests/attachments.test.ts` fails under `node --test`:** Unlike the other 20 test files, it uses extensionless TS imports without a Node loader hook (`tsx` is not installed in `package.json`). Exclude it when running the native `node --test --experimental-strip-types` runner.
- **`asyncpg` prepared-statement errors on Supavisor:** Verify `DB_STATEMENT_CACHE_SIZE=0` and `DATABASE_URL` points to Transaction Pooler (port `6543`).
- **FastAPI cold-start timeouts through BFF:** `DEFAULT_UPSTREAM_TIMEOUT_MS` is `25000` (25s); Render free-tier spin-up can take longer on the first request after inactivity.
- **`pg` / `xterm` notes:** `pg@^8.22.0` in `package.json` is used only by archived `scripts/archive/legacy-oneoff/apply_fix.js`; `xterm@^5.3.0` is deprecated upstream in favor of `@xterm/xterm` (kept until a dedicated terminal upgrade).

---

## 18. Contribution Guidelines

1. Branch from up-to-date `main`; never commit `.env*` secrets or build/log artifacts.
2. Keep server-only modules and `SUPABASE_SERVICE_ROLE_KEY` strictly on the server.
3. Never modify already-applied SQL migrations (`supabase/migrations/001–159`); add new sequential migrations only after reviewing RLS & testing on staging.
4. Before opening a PR, run `npx tsc --noEmit`, `npm run lint`, `npm run build`, the Node unit tests, and `cd api_fastapi && pytest`.
