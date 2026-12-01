# SmartLearn Modular Monolith & FastAPI Backend — Verified Phase 0 Gap Report

> **Verification Basis:** Direct inspection of source files (`src/`), config files, SQL migrations (`supabase/migrations/001..156`), and live read-only Supabase PostgreSQL + Auth JWKS metadata (zero production writes, zero secret values printed).  
> **Production Domain (Immutable):** `https://institute-ashen.vercel.app`  
> **Target Architecture:** Modular Monolith Frontend (`Next.js 16.2.9`) + High-Speed Secure **FastAPI (`asyncpg` + Pydantic v2 + `ES256` JWKS + `ORJSONResponse`)** + Isolated Multi-Runtime Execution Hub.

---

## 1. Executive Summary & Verified Baseline Numbers

| Metric | Prior Estimate | **Verified Baseline** | Evidence / Notes |
|---|---|---|---|
| **Next.js App Pages** | Unknown | **`85` `page.tsx` routes** | Across `(public)`, `(auth)`, `(dashboard)`, `(game)`, `(instructor)`, `(admin)`, `super-admin`, `[slug]`, `admission` |
| **Next.js API Handlers** | `104` | **`104` `route.ts` handlers** | Exact count under `src/app/api/**` |
| **Service-Role (`SUPABASE_SERVICE_ROLE_KEY`) Usage** | ~`27` | **`38` API routes** | Routes calling `createAdminClient()` / `SUPABASE_SERVICE_ROLE_KEY` bypassing PostgreSQL RLS |
| **Route Auth Pattern Split** | ~`19` cached / `10` raw | **`19` cached `getUser()`, `10` raw `.auth.getUser()`** | Remaining routes use `requireSuperAdmin`/`getCodeArenaActor` or public/cron adapters |
| **Routes Lacking Rate Limiting** | Unknown | **`94` of `104` lack rate limits** | Only `10` routes call `checkRateLimit` / `withApiHandler` |
| **Feature Domain Folders** | `30+` | **`23` folders (`src/features/`)** | Largest: `code-arena` (106 files), `courses` (65), `analytics` (17), `chat` (15), `admin` (14) |
| **Supabase Auth Users & Profiles** | ~`30` | **`31` `auth.users` & `31` `profiles`** | `24` student, `3` admin, `2` instructor, `1` developer, `1` super_admin |
| **Public PostgreSQL Tables** | `106` | **`106` tables (`50` non-empty)** | `31` active triggers; **`295` RLS policies** across `104` tables (`2` tables lack policies) |
| **PostgreSQL `max_connections`** | Unverified | **`60` (`port 5432` direct in `.env`)** | CRITICAL: Pool sizing MUST NOT assume `max_size=20` across multiple workers |
| **Supabase Auth Token Signing** | Assumed HS256 | **`ES256` (EC P-256) JWKS live** | Verified `GET ${SUPABASE_URL}/auth/v1/.well-known/jwks.json` returns active `ES256` JWK (`use: sig`) |
| **Prisma** | Possibly present | **Absent (`0` files / `0` deps)** | Pure SQL migrations (`001`–`156`) + `@supabase/ssr`/`@supabase/supabase-js` + `pg`/`postgres` |
| **Node.js WebContainer (`@webcontainer/api`)** | Declared | **Declared (`^1.6.4`), unwired (`0` imports in `src/`)** | COEP/COOP headers exist only for `/code-arena/compiler` |

---

## 2. Existing Architecture & Folder Structure

- **Monorepo Layout (`D:\smart learn`):** Root `package.json` & `vercel.json` wrap `D:\smart learn\BCE\`, alongside reference folder `institute1/` and desktop tools `tools/smart-learn-companion/` + `tools/apache-maven-3.9.4/`.
- **Web Application (`D:\smart learn\BCE\`):**
  - `middleware.ts` bypasses `/sw.js` and `/workers/*`, delegating all other requests to `updateSession()` (`src/lib/supabase/middleware.ts`) for Supabase session cookie refresh + multi-tenant slug rewriting.
  - `src/app/` houses 85 pages & 104 API handlers.
  - `src/features/` holds 23 domain modules (`code-arena`, `courses`, `admin`, `chat`, `games`, `goals`, `nptel`, `analytics`, `stories`, etc.).
  - `src/lib/` houses Supabase clients (`client.ts`, `server.ts`, `middleware.ts`), custom pure-TS SQL parser/executor (`src/lib/sql/`), KaTeX LaTeX utilities (`src/lib/latex-parser.ts`, `src/lib/latex/`), AES-256-GCM encryption (`src/lib/security/encryption.ts`), Dexie offline cache (`src/lib/cache/offlineDb.ts`), rate limiter (`src/lib/rate-limit.ts`), and audit logger (`src/lib/audit-logger.ts`).
  - `fastapi-lab/` holds a local Python `3.12.15` `.venv` + 7 FastAPI apps (`chapter04_routes`, `project1_notes_api`, `project2_todo_sqlite`, `project3_bookmark_jwt`, `project4_miniblog_rbac`, `project5_url_shortener`, `unified_mastery_api`) + `pytest` suite powering the practical FastAPI course alongside browser Pyodide worker `public/workers/fastapi-pyodide.worker.js`.
  - **`api_fastapi/` (Phase 1 Foundation Added):** Modular FastAPI backend (`app/core/`, `app/modules/`, `app/shared/`, `tests/`, `Dockerfile`, `requirements.txt`, `.env.example`) ready for Strangler Fig incremental adoption.

---

## 3. Target Feature Modules & Legacy URL Compatibility

All legacy URLs remain active during and after migration using Next.js redirects/rewrites (never breaking bookmarks, shared tokens, or certificates):

1. **Main Platform (`/`, `/dashboard`, `/admin`, `/profile`, `/courses` -> `api_fastapi` `platform`, `courses`, `admin`, `notifications`)**
   - Preserves `/login`, `/signup`, `/[slug]`, `/courses/[courseId]/[lessonId]`, `/admin/*`, `/instructor/*`, `/super-admin/*`.
2. **Code Arena (`/code` with redirects from `/code-arena/*` -> `api_fastapi` `code_arena`)**
   - Monaco Editor (`monaco-editor@^0.56.0`, `@monaco-editor/react@^4.7.0`, `monacoIntelliSense.ts`), C++, Python, Java (`ce.judge0.com` -> `wandbox.org`), Sheets, Battles.
3. **SQL + LaTeX Lab (`/lab` uniting `/dashboard/sql-editor`, `/latex-editor`, `/[slug]/tools/latex-editor` -> `api_fastapi` `lab`)**
   - Custom in-memory SQL engine (`src/lib/sql/`) + `sql.js@^1.17.0` + Pyodide `sqlite3` + Voice/KaTeX LaTeX editor.
4. **Node.js Playground (`/node` -> `api_fastapi` `runtimes`)**
   - Upgrades unmounted `@webcontainer/api@^1.6.4` on `/node` under strict COEP/COOP headers + snippet/workspace persistence.
5. **Python Runtime Hub (Integrated across `/code`, `/courses`, `/node` -> `api_fastapi` `runtimes`)**
   - Browser Pyodide `v0.29.5` FastAPI Swagger `/docs` studio + virtual `.venv` terminal simulation + local `BCE/fastapi-lab/.venv`. *(Important: browser Pyodide & WebContainer do not replace server-side container isolation for adversarial server workloads.)*
6. **Retro Games (`/games/*`, `/code-arena/game` -> `api_fastapi` `games`)**
   - Tic-Tac-Toe, Rock-Paper-Scissors (`/api/games/*`), and Mascot Breaker (`/api/code-arena/game/*`, `mascotBreakerEngine.ts`).

---

## 4. Verified Authentication & Database Performance Findings

### Authentication (`Supabase Auth` Source of Truth)
- `src/lib/supabase/server.ts` verifies users via a cookie-digest SHA-256 `Map` cache (`12s` TTL) + React `cache()`, while `src/lib/supabase/middleware.ts` caches `(role, institution_id)` for `20s`.
- **Gap:** `10` API routes still invoke uncached `supabase.auth.getUser()`, paying an HTTPS network call per API request, while `api_fastapi` verifies **`ES256` JWKS** (`PyJWKClient` cached 3600s) and optional legacy `HS256` locally in `< 1ms` with strict `aud="authenticated"` and `iss` validation.

### PostgreSQL Connection Budget & Query Analysis (`max_connections = 60`)
- Verified live: `SHOW max_connections` = **`60`**, and current `BCE/.env` `DATABASE_URL` connects directly on **`port 5432`** (`IS_POOLER_HOST: false`).
- **Connection Budget Calculation:**
  - Reserved for Supabase Auth, PostgREST, Realtime, Dashboard, Next.js `pg`/`postgres`: ~`20–25` connections.
  - Safe FastAPI backend allocation: max **`12–16` total connections** across all uvicorn workers (`workers * max_size <= 16`, e.g. `2 workers * max_size=6 = 12`).
  - **Mandatory Prod Upgrade (Env Only):** Switch `DATABASE_URL` to Supabase Supavisor Transaction Pooler (**port `6543`**) with `statement_cache_size=0` in `asyncpg` when scaling horizontally.
- **Query & Index Telemetry (`pg_stat_user_tables` + `pg_indexes` + `supabase/migrations/152_scalability_indexes_and_leaderboard_rpcs.sql`):**
  - Composite covering indexes already exist from Migration `152` on `profiles`, `courses`, `enrollments`, `lesson_progress`, `coding_submissions`, and coding sheet progress tables.
  - High `seq_scan` counts on `coding_sheets` (`6,899` seq_scans on `4` live rows), `enrollments` (`3,440` on `1` row), and `course_polls` (`1,024` on `2` rows) reflect PostgreSQL intentionally choosing 1-page sequential scans on tiny tables rather than missing indexes.
  - Real speedup targets: eliminating duplicate serial REST calls in `/api/games/stats`, `/api/super-admin/club`, and `/api/coding/problems` (replacing N+1/serial queries with single CTE / `asyncio.gather()` + persistent `asyncpg` pool).

---

## 5. Security Hardening Gap Matrix (All 15 Section-7 Vectors Audited)

| # | Vector | Verified Status & Exact Evidence | Remediation Phase |
|---|---|---|---|
| 1 | **Missing RLS policies** | `public.institutions` has **`rls_enabled = false`** (`0` policies); `public.message_deliveries` has `rls_enabled = true` with **`0` policies**. | Phase 1 (Draft SQL `157` prepared; **awaiting approval**) |
| 2 | **Hardcoded admin email fallbacks** | Verified `30` matches of personal fallback email across `src/` (`super-admin.ts:3`, `code-arena/server.ts:5`, `constants.ts:17`, `audit-logger.ts:17`, `NoticeBoard.tsx`, etc.). | Phase 1 / Phase 2 |
| 3 | **Hardcoded encryption fallback secret** | `src/lib/security/encryption.ts:10` falls back to `'smart-learn-byok-master-key-default-salt-2026'` when `ENCRYPTION_SECRET` & `SUPABASE_SERVICE_ROLE_KEY` unset; `ENCRYPTION_SECRET` missing in `.env`. | Phase 1 (`api_fastapi` fails closed; Next.js fix next) |
| 4 | **In-memory rate limiting** | `src/lib/rate-limit.ts` uses per-lambda `Map`; `94` of `104` API routes have **no** rate limiting at all; `api/coding/submissions` dedupe is also in-memory. | Phase 1 (`api_fastapi` Redis limiter) -> Phase 2–4 |
| 5 | **In-memory audit logging** | `src/lib/audit-logger.ts:13` keeps logs in a process-local 500-item array lost on serverless restarts. | Phase 1 (Proposed `security_audit_logs` table in SQL `157`) |
| 6 | **Service-role authorization consistency** | `38` API routes use `createAdminClient()` bypassing RLS (`super-admin/club` properly calls `requireAdmin()`, but inconsistent helpers risk drift). | Phase 2–4 (`Depends(require_*)` + `assert_owner_or_staff` + `scoped_user_transaction`) |
| 7 | **Upload validation** | `club/upload` checks `file.type` header (`5 MB`) without magic-byte sniff; `drive/upload/resumable/route.ts` lacks MIME/size ceiling validation on `initiate`. | Phase 1 / Phase 3 |
| 8 | **SQL injection** | Verified custom `src/lib/sql/` runs in-memory on JS objects (safe against PG); only `src/scripts/test_code_arena_rls.ts` uses template strings (dev test script). FastAPI enforces `$1, $2` parameterized `asyncpg` only. | Verified Safe / Enforce in FastAPI |
| 9 | **XSS risks** | Most `dangerouslySetInnerHTML` calls use sanitized content (`LessonView.tsx`) or static CSS (`game/page.tsx`); however `ProblemStatementRenderer.tsx:731,766` passes unvalidated HTML into detached `temp.innerHTML = html` (`stripHtml`), risking element-load payloads (`<img onerror>`). `LatexPreview.tsx` uses KaTeX default `trust: false`. | Phase 1 fix (`DOMParser` / `DOMPurify` before DOM strip) |
| 10 | **CSRF risks** | Relying solely on `SameSite=Lax` Supabase cookies; FastAPI mutating cookie-based endpoints should validate `Origin`/`Referer` allowlist + custom header when cookie-authenticated. | Phase 1 (`CORSMiddleware` strict origins) + Phase 3 CSRF guard |
| 11 | **Open redirects** | `/api/auth/callback/route.ts:31` checks `startsWith('/') && !startsWith('//')` (good); verify `/api/pwa-share-target` & OAuth state validation. | Verified / Regression-tested |
| 12 | **CORS misconfiguration** | Zero `Access-Control-Allow-Origin: *` found in `src/`; FastAPI explicitly prohibits `*` in production config (`_enforce_production_fail_closed`). | Enforced in `api_fastapi/app/core/config.py` |
| 13 | **Sensitive info in API responses** | Public endpoints must strip internal emails/hashes; `api_fastapi` Pydantic `response_model` excludes `email` from public leaderboard & returns opaque `404` on IDOR probes. | Enforced in `api_fastapi` Phase A |
| 14 | **Insecure code execution** | `node:vm` in `execution-engine.ts` (`timeout: 800ms`) shares host V8 runtime and is NOT a security boundary; `local-computer-controller.ts` / `agent-tools-server.ts` / `compiler-bridge.ts` import `node:child_process` (triggering Next NFT trace bloat and dangerous host-tool surface if misconfigured outside local dev). | Phase 3 (Disable local host tools on serverless prod; isolate server compilers in containers) |
| 15 | **Internal/Debug endpoints & Env gaps** | `/api/test-schema` gates `NODE_ENV === 'production'` -> 404 + `requireSuperAdmin()`; `.env` lacks `CRON_SECRET`, `ENCRYPTION_SECRET`, `SUPABASE_JWT_SECRET`; duplicate root vs `BCE/` `vercel.json` (2 crons vs 1 cron). | Phase 1 Config Alignment |

---

## 6. Code Execution Security Audit (`node:vm`, Judge0, Wandbox, WebContainer, Pyodide, `.venv`)

1. **`node:vm` (`src/features/code-arena/execution-engine.ts`):** Uses `createContext({ process: undefined, require: undefined })` and `timeout: 800`, preventing trivial access, but shares the host Node.js heap/process and is susceptible to event-loop contention and V8 VM escapes. **Rule:** Never treat `node:vm` as a hostile tenant sandbox; offload interactive Node.js to browser `@webcontainer/api` (`/node`) or isolated OS containers (`nsjail`/Docker with `--network=none`, `--pids-limit`, `--memory`, `--cpus`).
2. **External Judge (`ce.judge0.com` -> `wandbox.org`):** Suffers third-party network latency (`4.5s` timeout) and rate limits; Phase C moves dispatch to FastAPI pooled `HTTPX` client + circuit breaker + self-hosted worker option.
3. **Browser Runtimes (`Pyodide v0.29.5` & `@webcontainer/api`):** Run client-side inside the user's own browser Origin/worker. Excellent UX for learning FastAPI `/docs`, Node/npm, SQL, and LaTeX, **never** trusted as server-side grading authority.
4. **Local `.venv` (`fastapi-lab/.venv`) & `child_process` AI tools:** Great for local classroom/instructor execution; **must remain strictly disabled (`ENABLE_LOCAL_COMPUTER_TOOLS=false`) in multi-user serverless deployments.**

---

## 7. Env Variable Names Inventory (Zero Secret Values)

- **Present in `BCE/.env` (11 keys):** `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `NEXT_PUBLIC_GOOGLE_SHEET_URL`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPER_ADMIN_EMAIL`, `VERCEL_OIDC_TOKEN`.
- **Missing / Required for Production Hardening & FastAPI:** `CRON_SECRET`, `ENCRYPTION_SECRET`, `SUPABASE_JWT_SECRET` *(optional when `ES256` JWKS active; required if verifying legacy `HS256`)*, `REDIS_URL`, `INTERNAL_PROXY_SECRET`.

---

## 8. Strangler Fig Migration Roadmap & Proposed Database Migration Plan

### Proposed Phase 1 Database Migration (NOT APPLIED — Pending Backup & Approval)
Draft saved in `BCE/supabase/proposed/157_phase1_security_and_audit_logs.sql`:
- `ALTER TABLE public.institutions ENABLE ROW LEVEL SECURITY;` + `institutions_public_read_active` + `institutions_super_admin_write`.
- `message_deliveries_select_own` (`user_id = auth.uid()`).
- `CREATE TABLE IF NOT EXISTS public.security_audit_logs (...)` + `security_audit_logs_admin_read`.
- **Pre-execution checklist:** Verify backup timestamp, confirm zero FK breakage on `profiles.institution_id` (`ON DELETE SET NULL`), run on staging branch first, obtain explicit approval before applying to production Supabase.

### Phased Cutover Order
- **Phase 1 (Prepared Here):** `api_fastapi` core (`config`, `database`, `ES256` JWKS + `HS256` security, `rate_limit`, `logging`, `exceptions`), Phase A read-only endpoints (`/health`, `/health/ready`, `/platform/leaderboard`, `/platform/me`, `/courses/catalog`, `/code/problems`, `/admin/overview-stats`), and unit/RBAC/IDOR pytest suite + draft SQL `157`.
- **Phase 2 (Security Hardening + Next.js BFF Parity — Next Approval):** Apply approved SQL `157`, remove hardcoded admin/encryption fallbacks, fix `ProblemStatementRenderer.tsx` `stripHtml`, align `vercel.json`, add `/api/v1/*` proxy & Phase B endpoints (`dashboard stats`, `notifications`, `sheets`).
- **Phase 3 (Modular Frontend & Runtimes `/code`, `/lab`, `/node`, `/games`):** Mount `@webcontainer/api` on `/node` with strict `COEP/COOP`, add legacy Next.js redirects, migrate write paths (`submissions`, `XP`, `games`) to transactional FastAPI endpoints.
- **Phase 4 (Staging Load Benchmark + Admin Cutover + Decommission):** Execute `k6`/Locust staging benchmarks (`10` -> `1000` VU) and decommission duplicated Next.js handlers once preview parity passes 100%.

---

## 9. Rollback Strategy & Production Acceptance Criteria

- **Rollback (< 30s):** Feature-flagged Next.js BFF proxy (`USE_FASTAPI_BACKEND=false`) and Vercel Instant Rollback immediately route traffic back to unmodified legacy Next.js routes with zero user/DB state loss.
- **Pre-Cutover Acceptance Gates:** All `31` users & UUIDs intact; `pytest` Auth/`ES256`/RBAC/IDOR tests pass; `tsc --noEmit` + `eslint` + `next build` pass; `institutions` RLS reviewed & enabled; staging load test & rollback drill signed off before production promotion on `https://institute-ashen.vercel.app`.
