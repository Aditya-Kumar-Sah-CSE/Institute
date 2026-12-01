# SmartLearn Production Migration Status Tracker

> **Target Production Domain:** `https://institute-ashen.vercel.app`  
> **Architecture Strategy:** Modular Monolith (`Next.js 16.2.9` + `FastAPI` Strangler Fig Backend + Supabase Auth & PostgreSQL)  
> **Last Updated:** 2026-12-01

---

## 1. Phase Status Overview

| Phase | Objective | Status | Gate / Notes |
|---|---|---|---|
| **Phase 0** | Read-only codebase, security, DB, runtime & Vercel gap verification | **DONE** | Verified live schema (`106` tables, `31` users, `ES256` JWKS, `max_connections=60`) |
| **Phase 1A** | Core `api_fastapi/` scaffold, `ES256` JWKS security, `asyncpg` tx-isolated pool & Phase A endpoints | **DONE** | `11/11` Pytest checks passed + live read-only DB smoke check passed |
| **Phase 1B** | Code-level security hardening in Next.js (`super-admin`, `encryption.ts` key rotation, XSS `stripHtmlSafely`, upload magic-byte + MIME checks, cloud companion guard, `vercel.json` alignment) | **DONE** | Production DB SQL `157` kept un-applied in `supabase/proposed/` pending manual DB backup & sign-off |
| **Phase 2** | Full FastAPI domain modules (`platform`, `courses`, `code_arena`, `lab`, `runtimes`, `games`, `admin`, `notifications`) + Next.js `/api/v1/[...path]` BFF proxy & `fastapi-bff.ts` | **DONE** | Strict `ConfigDict(extra="forbid")`, `404` IDOR guards, `HTTPX` Judge0/Wandbox pool, persistent audit hook |
| **Phase 3** | Target Modular Monolith frontend routes (`/code`, `/code/compiler`, `/lab`, `/node`, `/games`) + `src/modules/` domain boundaries + `@webcontainer/api` & Python FastAPI `.venv` Hub | **DONE** | All legacy routes (`/code-arena/*`, `/dashboard/sql-editor`, `/latex-editor`) preserved; `tsc` & `next build` passed (`138/138`) |
| **Phase 4** | Staging benchmark runner (`benchmarks/load_benchmark.py`) + local baseline run (`10` & `50` VUs) | **CODE DONE / STAGING & PROD CUTOVER MANUAL** | Needs manual Supabase backup, SQL `157`, Vercel/FastAPI secrets, staging `250-1000` VU run & UI sign-off |

---

## 2. Completed Tasks Across Codebase Phases

1. **FastAPI Backend Modules (`BCE/api_fastapi/`):**
   - `platform`: `/api/v1/health`, `/api/v1/health/ready`, `/api/v1/platform/leaderboard`, `/api/v1/platform/me`, parallel `/api/v1/platform/dashboard`.
   - `courses`: `/api/v1/courses/catalog`, `/api/v1/courses/{course_id}`, transactional idempotent `/api/v1/courses/{course_id}/lessons/{lesson_id}/complete`.
   - `code_arena`: `/api/v1/code/problems`, `/api/v1/code/problems/{id}` (IDOR `404` on drafts), `/api/v1/code/sheets` (passcode excluded), `/api/v1/code/submissions`, pooled async `POST /api/v1/code/execute`.
   - `lab`: `/api/v1/lab/templates`, `/api/v1/lab/sql-questions` (`solution_sql` & `correct_answer` excluded).
   - `runtimes`: `/api/v1/runtimes/capabilities`, `/api/v1/runtimes/templates`, `/api/v1/runtimes/workspace/files` (GET/PUT/DELETE with strict path-traversal rejection).
   - `games`: parallel `/api/v1/games/stats`, `/api/v1/games/leaderboard`, `/api/v1/games/sessions` (strict `host_id` bound from verified JWT).
   - `admin`: `/api/v1/admin/overview-stats`, `/api/v1/admin/users`, `/api/v1/admin/users/{user_id}/role` (`super_admin` immutability + `security_audit_logs` write).
   - `notifications`: `/api/v1/notifications`, `/api/v1/notifications/{id}/read` (ownership-scoped).
2. **Next.js Strangler Fig BFF & Feature Modules:**
   - Authenticated `/api/v1/[...path]/route.ts` proxy + `src/lib/fastapi-bff.ts` (`fetchWithStranglerFallback`).
   - Modular domain barrels under `src/modules/{platform,code-arena,lab,node-python-runtime,games}/index.ts`.
   - New routes: `/code`, `/code/compiler`, `/lab` (`UnifiedLabWorkspace.tsx` lazy-loading SQL + LaTeX), `/node` (`NodeAndPythonPlayground.tsx` wiring `@webcontainer/api` + FastAPI Pyodide `.venv` studio), wrapped in `ModuleErrorBoundary.tsx`.
   - Middleware `reservedPaths` updated (`code`, `lab`, `node`) in `src/lib/supabase/middleware.ts`.
3. **Security Hardening Applied:**
   - Removed hardcoded `iambestadi@gmail.com` authorization/badge fallbacks across `super-admin.ts`, `constants.ts`, `feature-flags.ts`, `code-arena/server.ts`, `middleware.ts`, `audit-logger.ts`, `polls/actions.ts`, `polls/page.tsx`, `GlobalPollCard.tsx`, `Sidebar.tsx`, `NoticeBoard.tsx`, `SuperAdminBadge.tsx`, `DashboardProfileCard.tsx`, `users/[id]/page.tsx`.
   - Updated `encryption.ts` with key rotation across `ENCRYPTION_SECRET`, `NEXTAUTH_SECRET`, and `SUPABASE_SERVICE_ROLE_KEY`, failing closed in production when no key is configured.
   - Fixed detached DOM `innerHTML` HTML-stripping in `ProblemStatementRenderer.tsx` (`stripHtmlSafely` with `DOMPurify`).
   - Added magic-byte image signature checks (`PNG/JPG/GIF/WEBP`) + rate limit in `club/upload/route.ts` and size (`50 MB`) / MIME / rate-limit validation + `getUser()` in `drive/upload/resumable/route.ts`.
   - Added cloud serverless guard (`VERCEL === '1'`) and `/*turbopackIgnore: true*/` path hints in `local-computer-controller.ts`.
   - Aligned `vercel.json` crons & added `credentialless` COEP/COOP headers for `/node` in `next.config.ts` and `BCE/vercel.json`.

---

## 3. Manual Operations Required Before Production Cutover

*(Not run autonomously to protect production data, credentials, and live traffic.)*

1. **Supabase Database Backup + Approved SQL `157` Execution:**
   - Open Supabase Dashboard -> Database -> Backups and take/verify a recoverable snapshot.
   - Review `BCE/supabase/proposed/157_phase1_security_and_audit_logs.sql` and run it in Supabase SQL Editor (enables RLS on `institutions`, adds `message_deliveries_select_own`, creates `security_audit_logs`).
2. **Environment Secrets Configuration (Vercel + FastAPI Host):**
   - Set `ENCRYPTION_SECRET`, `CRON_SECRET`, `SUPER_ADMIN_EMAIL` (verify existing), and (when FastAPI service is deployed) `FASTAPI_BACKEND_URL` + `NEXT_PUBLIC_USE_FASTAPI_BACKEND=true`.
   - For FastAPI host (`Dockerfile` on Fly.io/Render/Cloud Run in the **same region** as Supabase DB): configure `APP_ENV=production`, `DATABASE_URL` (use Supabase Supavisor **port `6543`** transaction pooler with `DB_STATEMENT_CACHE_SIZE=0`), `REDIS_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `ENCRYPTION_SECRET`, `SUPER_ADMIN_EMAIL`.
3. **Staging Benchmarks & E2E Smoke Verification:**
   - Run `api_fastapi/benchmarks/load_benchmark.py --base-url <STAGING_FASTAPI_URL> --tiers 10,50,100,250,500,1000` against staging.
   - Sign in on a staging/preview URL and verify `/code`, `/lab`, `/node` (`WebContainer` + Pyodide FastAPI `/docs`), `/games`, `/courses`, and rollback toggle (`NEXT_PUBLIC_USE_FASTAPI_BACKEND=false`).

---

## 4. Test, Lint, Build & Benchmark Results (Verified)

- **`api_fastapi/.venv\Scripts\python.exe -m pytest api_fastapi\tests -v`:** **11 passed, 0 failed** (`1` Starlette `BlockingPortal` deprecation warning) covering JWT `ES256` JWKS & `HS256`, `alg=none`/aud/exp rejection, fail-closed prod config, transaction-local `set_config(..., true)`, RBAC `403`/`200`, IDOR `404` on drafts & notifications, lesson XP idempotency, path traversal `400`, game `host_id` `extra="forbid"` `422`, and `429` rate limits.
- **Local Live Uvicorn + Remote Supabase Benchmark (`127.0.0.1:8011`, `db_pool_max_size=4`):**
  - `10` concurrent VUs (`30` requests): **`0.0%` errors**, `14.8 req/s`, `p50: 307.97 ms`, `p95: 1236.71 ms`, `p99: 1260.25 ms`.
  - `50` concurrent VUs (`150` requests): **`0.0%` errors**, `31.1 req/s`, `p50: 653.26 ms`, `p95: 2134.63 ms`, `p99: 2403.4 ms`.
  - Confirms zero connection-pool errors under 50 concurrent callers and demonstrates cross-continent DB RTT, validating same-region FastAPI + port `6543` Supavisor deployment in production.
- **TypeScript (`tsc --noEmit --pretty false`):** **0 errors**.
- **Targeted ESLint (all 31 modified/added Next.js files):** **0 errors** (`21` pre-existing unused-var/hook warnings in legacy files such as `ProblemStatementRenderer.tsx` and `Sidebar.tsx`).
- **Next.js Production Build (`npm run build` — Next.js 16.2.9 Turbopack):** **Compiled cleanly in 64s**, TypeScript verified in 104s, **`138/138` static pages generated in 5.3s**, exit code `0`.

---

## 5. Rollback Instructions

- Toggle `NEXT_PUBLIC_USE_FASTAPI_BACKEND=false` (and unset `FASTAPI_BACKEND_URL`) or execute **Vercel Instant Rollback** to return 100% of API traffic to legacy Next.js handlers within 30 seconds without touching database tables or existing user data.
