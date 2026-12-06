# SmartLearn — Production Readiness Architecture Audit (Phase 0)

> **Repository:** `Aditya-Kumar-Sah-CSE/Institute` (`deploy/fastapi-staging`)  
> **Local Workspace:** `D:\smart learn\BCE`  
> **Staging FastAPI:** `https://smartlearn-fastapi-staging.onrender.com`  
> **Staging Vercel Preview (`institute`):** `https://institute-git-deploy-028f1c-aditya-kumar-sahs-projects-9a4c92bd.vercel.app` (`Protected by Vercel Authentication`)  
> **Production Domain (Untouched):** `https://institute-ashen.vercel.app` (`main` untouched)  
> **Verification Basis:** Direct inspection of source files (`BCE/src/**`, `BCE/api_fastapi/**`, `BCE/supabase/migrations/**`, `vercel.json`, `BCE/vercel.json`) and live read-only probes against Staging FastAPI (`/openapi.json` & all 28 routes).

---

## 1. Executive Architecture Summary

SmartLearn runs a **Strangler Fig Hybrid Modular Monolith**:
1. **Frontend + Edge + Legacy API + BFF (`Next.js 16.2.9 App Router`, `React 19.2.4`, `TypeScript 5`):**
   - **89 page routes** (`BCE/src/app/**/page.tsx`) across Public (`10`), Auth (`5`), Student/Dashboard (`22`), Code/Lab/Node/Games (`23` — `/code`, `/code/compiler`, `/lab`, `/node`, `/games/*`, plus legacy `/code-arena/*`), Instructor (`11`), Admin (`12`), Super Admin (`2`), Tenant `[slug]` (`2`), Admission & PWA (`2`).
   - **105 API route handlers** (`BCE/src/app/api/**/route.ts`) backed by Supabase Auth/SSR, Supabase PostgreSQL, Supabase Storage, Google Drive API, Judge0 CE/Wandbox, Gemini/Groq/OpenAI, and Codeforces/LeetCode/CodeChef/GFG/NPTEL integrations.
   - **Next.js BFF Gateway:** `BCE/src/app/api/v1/[...path]/route.ts` + `BCE/src/lib/fastapi-proxy.ts` (`maxDuration = 45`, `dynamic = 'force-dynamic'`, configurable timeout bounded <= `40,000 ms`, mapped fallback to 7 legacy endpoints when `ENABLE_LEGACY_BFF_FALLBACK !== 'false'`).
   - **Global Strangler Toggle:** `NEXT_PUBLIC_USE_FASTAPI_BACKEND` (`BCE/src/lib/fastapi-bff.ts`) remains unset/`false`; legacy Next.js handlers continue serving production traffic safely.
2. **Modular FastAPI Backend (`BCE/api_fastapi/`, Python `3.12.15`, FastAPI `0.116.1`, `asyncpg 0.30.0`, Pydantic v2 `2.11.7`, `PyJWT[crypto] 2.10.1`, `ORJSONResponse`):**
   - **8 routers**, **26 OpenAPI path items**, **28 HTTP operations** under `/api/v1/*` (`http://.../openapi.json` verified live on staging).
   - Pure raw parameterized SQL via `asyncpg` + Pydantic v2 schemas (zero SQLAlchemy ORM models).

---

## 2. FastAPI Router & Dependency Inventory (All 8 Routers / 28 Operations)

| Router Module | Endpoints (`Method + Path`) | Authentication | RBAC / Ownership | DB Dependencies (`asyncpg`) | Staging Probe Status (`smartlearn-fastapi-staging.onrender.com`) |
|---|---|---|---|---|---|
| `platform` (`app/modules/platform/router.py`) | `GET /api/v1/health`<br>`GET /api/v1/health/ready`<br>`GET /api/v1/platform/leaderboard`<br>`GET /api/v1/platform/me`<br>`GET /api/v1/platform/dashboard` | Public (`/health`, `/health/ready`, `/leaderboard`);<br>`get_current_profile` (`/me`, `/dashboard`) | Verified JWT + profile lookup; `dashboard` scoped by `WHERE user_id = $1` / `student_id = $1` | `SELECT 1` (`/ready`); `profiles`, `enrollments`, `lesson_progress`, `notifications`, `coding_submissions`, `xp_log` | `/health`: `200`<br>`/health/ready`: `200` (`database: connected`)<br>`/leaderboard`: `500 INTERNAL_ERROR` (schema/DB table missing or denied on staging)<br>`/me`, `/dashboard`: `401 UNAUTHENTICATED` |
| `courses` (`app/modules/courses/router.py`) | `GET /api/v1/courses/catalog`<br>`GET /api/v1/courses/{course_id}`<br>`POST /api/v1/courses/{course_id}/lessons/{lesson_id}/complete` | Public (`/catalog`);<br>`get_optional_user` (`/{course_id}`);<br>`get_current_profile` (`/complete`) | Draft courses (`!is_published`) return `404` unless `instructor`/`admin`/`developer`/`super_admin` or `created_by == profile.id` | `courses`, `course_mcqs`, `lessons`, `lesson_progress`, `xp_log`, `increment_profile_xp()` | `/catalog`, `/{course_id}`: `500 INTERNAL_ERROR`<br>`/complete`: `401 UNAUTHENTICATED` |
| `code_arena` (`app/modules/code_arena/router.py`) | `GET /api/v1/code/problems`<br>`GET /api/v1/code/problems/{problem_id}`<br>`GET /api/v1/code/sheets`<br>`GET /api/v1/code/submissions`<br>`POST /api/v1/code/execute` | Public (`/sheets`);<br>`get_current_profile` (other 4) | Instructors see own problems; drafts return `404` unless owner or admin/developer/super_admin; `submissions` scoped to `student_id = $1` | `coding_problems`, `coding_problem_test_cases`, `coding_submissions`, `coding_sheets` (+ Judge0/Wandbox HTTPX on `/execute`) | `/sheets`: `500 INTERNAL_ERROR`<br>Protected 4 routes: `401 UNAUTHENTICATED` |
| `admin` (`app/modules/admin/router.py`) | `GET /api/v1/admin/overview-stats`<br>`GET /api/v1/admin/users`<br>`PATCH /api/v1/admin/users/{user_id}/role` | `require_admin` (`get_current_profile`) | `admin`, `developer`, `super_admin` (`403 FORBIDDEN` for student/instructor); `PATCH` blocks `super_admin` mutation (`403 FORBIDDEN_SUPER_ADMIN_IMMUTABLE`) & disallows promoting to `super_admin` (`422`) | `profiles`, `courses`, `coding_problems`, `coding_submissions`, `security_audit_logs` | All 3: `401 UNAUTHENTICATED` without token |
| `lab` (`app/modules/lab/router.py`) | `GET /api/v1/lab/templates`<br>`GET /api/v1/lab/sql-questions` | Public (`/templates`);<br>`get_current_profile` (`/sql-questions`) | Excludes `correct_option`, `correct_answer`, `solution_sql` from SQL projection | Static (`LAB_TEMPLATES`); `coding_sheet_sql_questions` | `/templates`: `200 OK`<br>`/sql-questions`: `401 UNAUTHENTICATED` |
| `runtimes` (`app/modules/runtimes/router.py`) | `GET /api/v1/runtimes/capabilities`<br>`GET /api/v1/runtimes/templates`<br>`GET /api/v1/runtimes/workspace/files`<br>`PUT /api/v1/runtimes/workspace/files`<br>`DELETE /api/v1/runtimes/workspace/files` | Public (`/capabilities`, `/templates`);<br>`get_current_profile` (`GET/PUT/DELETE /workspace/files`) | Strict path traversal rejection (`sanitize_workspace_path`); workspace rows strictly scoped by `student_id = $1` | Static metadata/templates; `student_workspace_files` | `/capabilities`, `/templates`: `200 OK`<br>`workspace/files` (GET/PUT/DELETE): `401 UNAUTHENTICATED` |
| `games` (`app/modules/games/router.py`) | `GET /api/v1/games/stats`<br>`GET /api/v1/games/leaderboard`<br>`POST /api/v1/games/sessions` | Public (`/leaderboard`);<br>`get_current_profile` (`/stats`, `/sessions`) | `stats` & `sessions` scoped to `user_id`/`host_id = profile.id`; `CreateGameSessionRequest` forbids `host_id` spoofing (`extra="forbid"`) | `player_game_stats`, `game_sessions`, `breaker_leaderboard`, `profiles` | `/leaderboard`: `500 INTERNAL_ERROR`<br>`/stats`, `/sessions`: `401 UNAUTHENTICATED` |
| `notifications` (`app/modules/notifications/router.py`) | `GET /api/v1/notifications`<br>`PATCH /api/v1/notifications/{notification_id}/read` | `get_current_profile` (both) | `WHERE user_id = $1` & `WHERE id = $1 AND user_id = $2` (`404` on IDOR attempt) | `notifications` | Both: `401 UNAUTHENTICATED` without token |

---

## 3. Next.js 105-Route API Surface Summary & External Integrations

| Domain | Count | Handlers & Notable Responsibilities |
|---|---:|---|
| `coding` | 39 | Execution (`coding/execute`), judging/submissions (`coding/submissions`), AI problem analysis (`coding/analyze`), testcases, problems (`/problems`, `/hub`, `/import`, `/[id]`), sheets (`DSA`, `SQL`, `APTITUDE`, `TCS_PREP`, `ROADMAP`, enrollment, certs, progress), battles & anti-cheat (`report-activity`, teams, cert), external accounts (`Codeforces`, `LeetCode GraphQL`, `CodeChef`, `GeeksforGeeks`), live contests (`+ Code 360`), snippets, CF problemset search |
| `games` | 14 | 8 multiplayer/bot session endpoints (`/api/games/{create,join,ready,move,forfeit,rematch,session/[gameId],stats}`) + 6 Mascot Breaker endpoints (`/api/code-arena/game/*`) |
| `platform / dashboard / profile` | 10 | `/api/v1/[...path]` BFF proxy, `/api/goals*` (5 routes), `/api/gamification/*` (3 routes), `/api/pwa-share-target` (`formData` multi-file upload <= 15 MB) |
| `code-arena` (IDE/files) | 8 | `/api/code-arena/files/{tree,read,write,create,delete,rename,reset}` + `/api/code-arena/terminal/execute` (961-line virtual shell + compiler runner) |
| `super-admin` | 8 | `/overview`, `/users`, `/features`, `/audit-logs`, `/landing`, `/club`, `/club/upload` (5 MB magic-byte checked branding upload), `/test-schema` (`404` when `NODE_ENV === 'production'`) |
| `ai` | 6 | `/agent-tool`, `/autonomous-coding`, `/gemini-live-token`, `/gemini-live-tool`, `/summarize`, `/transcribe` (<= 10 MB Whisper upload via Groq/OpenAI) |
| `courses / nptel` | 5 | Only `/api/nptel/courses` & `/api/student/nptel/*` exist in Next.js API; main course catalog/detail/lesson completion are Server Components/Actions |
| `auth` | 3 | `/api/auth/callback` (OTP + PKCE exchange), `/api/auth/google-drive/{connect,callback}` |
| `cron` | 3 | `cron/nptel/sync` (`0 0 * * *`), `cron/cleanup-pending-users` (`0 3 * * *`), `cron/cleanup-stories` (unscheduled; fail-closed `CRON_SECRET`) |
| `share / public` | 3 | `public/sheets/[slug]` (gzipped cached public sheet), `share` (`POST`), `share/[token]` (`GET/DELETE`) |
| `admin` | 2 | `admin/nptel/sync`, `admin/users/[id]` (`PATCH/DELETE`) |
| `drive / upload` | 2 | `drive/upload/resumable` (<= 50 MB SSRF-checked Google Drive upload), `drive/files/[fileId]` (proxy download/stream/delete) |
| `lab` | 1 | `sql/execute` (custom in-memory TS SQL engine `@/lib/sql`) |
| `health` | 1 | `/api/health` (public, optional `?db=true`) |
| **Total** | **105** | Strictly verified across `BCE/src/app/api/**/route.ts` |

*(Plus `src/app/admission/actions.ts` posting admissions to `NEXT_PUBLIC_GOOGLE_SHEET_URL`.)*

---

## 4. Endpoint Parity & Incompatibility Gaps (FastAPI vs. Legacy Next.js)

### A. Mapped Fallback Targets (`src/lib/fastapi-proxy.ts`)
Only **7 routes** have legacy fallback targets when `FASTAPI_BACKEND_URL` is unset, returns `502`–`504`, or errors/times out:
1. `GET /api/v1/health` -> `/api/health`
2. `GET /api/v1/code/problems` -> `/api/coding/problems`
3. `GET /api/v1/code/problems/{id}` -> `/api/coding/problems/{id}`
4. `GET /api/v1/code/sheets` -> `/api/coding/sheets` *(Note: FastAPI allows anon read of public sheets; Next.js `/api/coding/sheets` requires auth -> fallback returns `401` if unauthenticated)*
5. `GET /api/v1/code/submissions` -> `/api/coding/submissions` *(Notice param case difference: FastAPI `?problem_id`, Next.js `?problemId`)*
6. `POST /api/v1/code/execute` -> `/api/coding/execute` *(Legacy does not wrap response in `{success,data,meta,error,requestId}` envelope)*
7. `GET /api/v1/games/stats` -> `/api/games/stats` *(Legacy uses top-level `{success,stats,recentMatches}` rather than `data` wrapper)*

### B. Contract Differences & Missing FastAPI Capabilities Requiring Frontend Adapters Before Strangler Switch
1. **Payload/Envelope Shape:** FastAPI wraps all success responses in `{success, data, meta, error: null, requestId}`; many Next.js API routes (`/api/coding/execute`, `/api/games/*`) return custom flat shapes. `fetchWithStranglerFallback()` handles `data` unwrapping for FastAPI, so consumers must normalize legacy shapes when adopting it.
2. **Courses Detail & Completion Parity:** FastAPI `GET /api/v1/courses/{id}` omits lesson bodies/videos/notes, enrollment status, progress, reviews, and `course_instructors` co-faculty checks (allowing any `instructor` role to read unpublished courses, whereas `courses/[courseId]/page.tsx` checks `course_instructors`). `POST .../complete` does not update `enrollments.progress` or enforce enrollment checks yet.
3. **Code Arena Parity:** `GET /api/v1/code/problems/{id}` omits `coding_problem_test_cases` (`examples`/`testCases`), `signature`, and `hints`. FastAPI lacks `POST /code/submissions` (judging/XP/battles), `coding/problems/import`, external profile sync, sheets CRUD/progress, and battles.
4. **Games Session Schema & Flow:** Next.js `POST /api/games/create` expects `camelCase` (`gameType`, `targetWins`) and sets `host_symbol`, `guest_symbol`, `current_turn`, `status: 'playing'`. FastAPI previously wrote `status: 'active'` (violating SQL CHECK `('waiting','ready','playing',...)` — **fixed in this execution to `'playing'`**), uses `snake_case`, and does not implement `join`/`ready`/`move`/`forfeit`/`rematch` yet.
5. **Workspace `kind` Mismatch:** Next.js & Postgres CHECK `124` require `'directory'` while FastAPI schemas accepted `'dir'` — **fixed in this execution** (`schemas.py` now accepts `'dir'` or `'directory'`, normalized to `'directory'` in `service.py`).
6. **Admin User Management Parity:** `GET /api/v1/admin/users` is intentionally accessible to `admin`/`developer`/`super_admin` with minimal columns and pagination, whereas `/api/super-admin/users` restricts user listing/management to `super_admin` only and exposes `DELETE`.
7. **Middleware Cookie Refresh vs. Direct FastAPI JWT:** `/api/v1/*` now passes Next.js Edge middleware (`isPublicApi`), preserving cookie refresh via `updateSession()` while letting BFF + FastAPI enforce JWT (`ES256`/`HS256`) and RBAC without an extra Edge `profiles` DB query.

---

## 5. Middleware, Background Jobs & Deployment Configs

- **Middleware (`BCE/middleware.ts` -> `BCE/src/lib/supabase/middleware.ts`):** Tenant resolution (subdomain, custom domain, reserved path segments incl. `code`, `lab`, `node`, `games`), cookie digest `12s` verification cache, `20s` role cache, fail-closed `student` default if profile missing, Edge security headers (`X-Request-Id`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`), and `COOP`/`COEP` on `/code-arena/compiler` + `/node` (`next.config.ts`).
- **Crons (`vercel.json` & `BCE/vercel.json`):** Both specify Hobby-compliant daily schedules: `/api/cron/nptel/sync` (`0 0 * * *`) and `/api/cron/cleanup-pending-users` (`0 3 * * *`). `/api/cron/cleanup-stories` exists unscheduled (`CRON_SECRET` gated).
- **Environment Variable Names (Zero Secrets):**
  - **Vercel Next.js (`BCE/src`):** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPER_ADMIN_EMAIL`, `ENCRYPTION_SECRET`, `NEXTAUTH_SECRET` *(rotation fallback)*, `CRON_SECRET`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_URL`, `VERCEL`, `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `ALLOWED_ORIGINS`, `FASTAPI_BACKEND_URL`, `FASTAPI_INTERNAL_URL`, `FASTAPI_PROXY_TIMEOUT_MS`, `FASTAPI_TIMEOUT_MS`, `NEXT_PUBLIC_USE_FASTAPI_BACKEND`, `ENABLE_LEGACY_BFF_FALLBACK`, `DATABASE_URL` *(scripts)*, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_OAUTH_REDIRECT_URI`, `NEXT_PUBLIC_GOOGLE_SHEET_URL`, `NPTEL_PUBLIC_PROVIDER_URL`, `GEMINI_API_KEY`, `NEXT_PUBLIC_GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GROQ_API_KEY`, `GROQ_MODEL`, `OPENAI_API_KEY`, `XAI_MODEL`, `GOOGLE_SEARCH_API_KEY`, `GOOGLE_SEARCH_CX`, `SERP_API_KEY`, `SERPAPI_KEY`, `ENABLE_LOCAL_COMPANION_IN_CLOUD`, `SMART_LEARN_COMPANION_TOKEN`, `SMART_LEARN_COMPANION_URL`.
  - **Render FastAPI (`BCE/api_fastapi/app/core/config.py`):** `APP_ENV`, `APP_NAME`, `API_VERSION`, `LOG_LEVEL`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_JWT_SECRET`, `DATABASE_URL`, `DB_POOL_MIN_SIZE`, `DB_POOL_MAX_SIZE`, `DB_COMMAND_TIMEOUT_SEC`, `DB_STATEMENT_CACHE_SIZE`, `ENCRYPTION_SECRET`, `INTERNAL_PROXY_SECRET`, `SUPER_ADMIN_EMAIL`, `ALLOWED_ORIGINS`, `REDIS_URL`, `RATE_LIMIT_DEFAULT_PER_MIN`, `API_ENABLE_DOCS`.

