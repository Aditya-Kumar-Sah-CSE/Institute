# SmartLearn production readiness audit

Audit date: 2026-12-04  
Repository: `Aditya-Kumar-Sah-CSE/Institute`, working tree root `D:\smart learn`; app source is under `BCE/`.  
Branch: `sec/migration-160-hardening`. This is a source and checked-in-document audit. No Supabase connection, SQL execution, hosting change, or deployment was performed.

## Executive assessment

**Verdict: BLOCKED — DATABASE VERIFICATION REQUIRED.** Core application code and deployment scaffolding exist. Staging reports in this checkout describe previous staging runs, but they are not proof of the current staging project's state. Migration 160 has not been applied according to the current execution report. Production Supabase access and a verified production backup are documented as unavailable. Do not deploy against a database until the project identity, schema compatibility, RLS, Storage policies, and Migration 160 behavior are checked against the intended live staging database.

## Git and worktree

- Current branch: `sec/migration-160-hardening`.
- Existing worktree is substantially modified (74 tracked files at audit start) and contains many untracked audit/release documents. These changes predate this audit and were preserved. Do not stage all files or overwrite pre-existing reports without reviewing their ownership.
- The requested audit path already existed as an untracked file; this version refreshes it while retaining its useful historical context in the companion migration reports.
- No clean-branch comparison, commit, or push was performed.

## Architecture

```mermaid
flowchart LR
  Browser[Browser / Next.js UI] -->|Supabase SSR session| Next[Next.js on Vercel]
  Browser -->|anon key + user JWT| Supabase[Supabase Auth, Postgres, RLS, Storage, Realtime]
  Next -->|server actions / SSR with user session| Supabase
  Next -->|BFF proxy + Supabase JWT| API[FastAPI service]
  API -->|asyncpg; transaction pooler recommended| DB[(Supabase PostgreSQL)]
  API -->|JWKS or configured legacy HS256| Auth[Supabase Auth signing keys]
  API -->|optional| Redis[Redis rate limiter]
  Next --> Ext[Gemini / Groq / Google OAuth / Drive / coding judges]
  API --> Ext
```

Supabase is the only intended identity and database system. Next.js uses `@supabase/ssr`; its server helper calls `auth.getUser()`. FastAPI verifies Supabase JWT signature, issuer when configured, `aud=authenticated`, expiry and UUID subject; asymmetric ES256/RS256 use Supabase JWKS and HS256 is conditional on an explicit secret. FastAPI database calls currently use a privileged database connection in many service paths. The `scoped_user_transaction()` helper exists, but the audit reports no general adoption. Therefore FastAPI routes must enforce explicit row ownership and staff authorization; do not assume Supabase RLS applies to direct SQL connections.

## Feature inventory and release scope

| Area | Basic-release decision | Evidence / condition |
|---|---|---|
| Landing, login/signup, Supabase Auth | Keep | Next app routes, SSR client and Auth callback exist. Confirm callback URLs and email/OAuth flows in staging. |
| Profile, public student discovery | Keep with curated projection | Migration 160 defines `public_profiles` and `public_leaderboard_profiles`; public/private consumer audit is static only. Validate grants, joins, and anonymous access live. |
| Dashboard, course catalog, lesson access, enrollment | Keep | Next actions/pages and FastAPI course module exist. Validate live schema/RLS and user-scoped behavior. |
| Notices, doubts, leaderboard, notifications | Keep conditionally | Existing flows exist. Migration 160 changes policy and projections; live two-user/staff checks are mandatory. |
| Admin/instructor tools | Keep essential paths | Existing server pages/actions and FastAPI role dependencies. Confirm active-role, assigned-course, and IDOR scenarios against staging. |
| Profile images and approved certificates | Keep with strict storage rules | Existing buckets, URL paths, and certificate proxy. Verify exact bucket privacy, object policies, and approved-file allow-list. |
| AI Agent | Active in code | Existing tools, per-user providers and permissions. Apply rate limits, provider budget controls, and authorization checks before enabling broadly. |
| Voice AI | Coming soon | Central status map; `/api/ai/transcribe` and `/api/ai/gemini-live-token` return 503 after authentication. |
| AI document processing | Disabled in status map | No distinct production workflow was found. Do not advertise or expose document processing until an owned route and resource limits are verified. |
| Code execution / Code Arena | Active in code | Judge0/Wandbox integration and bounded HTTP client exist. Keep rate-limited; external provider availability, cost ceilings, abuse protection and load need staging verification. |
| Multiplayer games / competitive battles | Active in code | Functional routes and database workflows exist; retain for now. Verify Realtime/polling authorization and concurrency before launch. |
| Advanced analytics | Keep in code | Analytics/agent surfaces exist. Apply user authorization, pagination and load checks to each route; no blanket disable is justified from static inspection. |
| PDF/certificate generation | Keep approved certificate path | Browser-side and server-side renderers exist. Confirm storage access and bounded input; do not broadly disable course certificate access. |
| Video stories / course video | Keep ordinary playback; no video processing service found | Playback and uploads exist. Upload caps/MIME policy and Storage access need live checks. |
| Google Drive and external coding integrations | Existing, conditional | OAuth callbacks and credential storage exist. Verify each callback, scopes, token encryption/rotation, and user disconnect before production promotion. |
| Cron jobs | Existing Vercel schedules | NPTEL sync and pending-user cleanup are configured. Verify auth/secret guards, idempotency, duration and provider/database rate limits. |

Status source: [`src/lib/production-feature-status.ts`](src/lib/production-feature-status.ts). This is a small static release map, separate from existing admin-controlled product flags. It does not yet hide every route or navigation link; direct routes for marked-coming-soon areas must be gated before advertising them as unavailable. Voice API paths are gated server-side.

## Security risks and controls

- **Migration 160 is unverified against live catalogs.** It removes broad policies and replaces profile reads with views. Static SQL and tests cannot prove object grants, owner/bypass behavior, PostgREST embeds, or existing policy dependencies.
- **Migration 160 contains broad policy cleanup loops.** Review the exact affected table/policy catalog on staging and compare expected policy names/counts. Do not execute in production on the strength of idempotence alone.
- **Direct FastAPI DB access may bypass RLS.** Every such query needs explicit caller/resource filtering; privileged staff functions need active role and ownership checks. Avoid accepting a body-supplied user ID as authorization.
- **Legacy HS256 support is conditional.** For new Supabase asymmetric signing keys use JWKS and do not set legacy `SUPABASE_JWT_SECRET` unnecessarily. Ensure issuer/JWKS URL resolve to the intended project.
- **CORS defaults include localhost and a production domain.** Set `ALLOWED_ORIGINS` to exact deployed origins; no wildcard. CORS is not authorization.
- **Local `.env` and deployment values are outside this audit.** Their contents were not read. Variable names only are listed in `PRODUCTION_ENV_TEMPLATE.md`.
- **Storage policies vary by migration and bucket.** A bucket's local SQL definition is not evidence of current live privacy. Public certificate files are an explicit approved requirement; allow only exact approved URLs/files, not bucket-wide public listing.
- **Feature flags are not a security boundary.** Existing DB flags can be overridden by super-admin identity. Server actions and APIs still require authorization.
- **Vercel cron endpoints and external OAuth callbacks need per-route secret/state/PKCE/CSRF review and live verification.**

## Performance and resource consumption

- Frontend dependencies include Monaco, WebContainer, PDF/canvas rendering, syntax highlighting, AI SDKs and animation packages. These can materially increase client bundles; ensure heavy editors/tools load only on their routes and inspect actual build bundle reports before broad promotion.
- The checked-in performance report records staging cross-region database RTT around 198 ms and FastAPI throughput flattening around 41–47 RPS at 25–100 VUs, with readiness p95 up to about 2.9 s. It also records 60% HTTP 500 for one staging database-table benchmark. These are historical report claims, not rerun here; treat as evidence to repeat targeted tests, not a current SLO.
- FastAPI uses asyncpg pools (`min=1`, `max=6`), 5-second acquire waits and 10-second commands by default; Docker starts two workers. Pool budget must be computed as worker count × max pool size per instance and checked against Supabase limits. With transaction pooler, keep statement cache at zero.
- Several FastAPI summaries use `asyncio.gather()` with separate connection acquisitions, which can double pool use per request. Consolidate where observed load confirms contention.
- Redis is optional and local in-memory limiter fallback is per worker. Multi-worker production requires a shared limiter to enforce a global limit.
- Public leaderboard and catalog queries are bounded, but audit unbounded Supabase `.select('*')`, large roster reads, and server-action pagination in the areas being enabled.
- Do not add indexes without live `EXPLAIN (ANALYZE, BUFFERS)` evidence and a reviewed migration. Historical performance report lists candidate indexes only.
- User-specific data must never enter shared public caches. Keep authenticated SSR responses private/no-store unless cache keys include the verified identity.

## FastAPI readiness

FastAPI has lifespan-managed DB/Redis/HTTPX resources, structured error handling, request context, route-level rate limiting, restricted configured CORS, optional docs, JWT verification and pool acquire/command timeouts. Docker uses Python 3.12 slim, a non-root user, and Uvicorn with two workers. Existing probes are `/api/v1/health` and `/api/v1/health/ready`; this change adds host-friendly `/health` and `/ready`, where readiness returns 503 unless the DB probe is ready. Configure a port-aware start command for the host. Health returns a generic status; readiness does not expose DB host or exception details.

Remaining checks: production config currently does not require JWT secret/JWKS availability, `DATABASE_URL` can be omitted into degraded mode outside production, Redis can fail back to per-worker memory, and docs default to enabled. Set explicit production values and disable public docs unless deliberately needed. Validate graceful shutdown and actual host proxy behavior in staging.

## Supabase, migrations and staging claims

The checked-in reports describe staging project `ggisjcegbcvxwgczwdbd` and production project `myubfyfnovlvlzvglryv`; these identities are copied from repository reports and were not independently verified. Reports state migrations through 159 and staging RLS checks were previously applied, but report dates are 2026-12-02 and the current staging state is unknown. Migration 160 reports explicitly say **staging apply NOT RUN**. No database operation was performed in this audit.

The canonical and proposed Migration 160 files are byte-identical at audit time (SHA-256 `0ECC55111B2A61276D758C8FEC0E9BAEC9BAA3F77E877B8E52BCC3EE227FDBA4`). `MIGRATION_EXECUTION_REPORT.md` records an earlier SHA-256 (`53AA0BF...`), so that report does not describe the current candidate bytes. Refresh its hash and test/source references before any manual execution. The static suite passes; it cannot establish compatibility with the live database.

Migration ordering has duplicate numeric prefixes and historical destructive/non-idempotent files. For a blank database, follow the ordered migration inventory with duplicate-prefix dependencies resolved as documented in `DATABASE_PRODUCTION_MIGRATION_AUDIT.md`; for an existing database, never replay all old migrations. First take a verified backup, inspect live schema/policy/storage state, and apply only reviewed deltas. See `SUPABASE_MANUAL_SETUP.md` for read-only preflight and Migration 160 checks.

## Deployment dependencies

- Vercel project root should be `BCE/` (confirm dashboard value); `vercel.json` defines Next.js and two daily cron schedules.
- FastAPI root: `BCE/api_fastapi`; Dockerfile and pinned requirements are checked in. Use Render or equivalent separate service, port-aware ASGI command, exact CORS origins, and Supavisor transaction pooling if applicable.
- Supabase Auth URL/redirect configuration, OAuth callback registration, PostgreSQL schema/RLS, Storage buckets/policies, and any required Realtime publication are manual prerequisites.
- External integrations include Gemini, Groq/OpenAI-compatible transcription, Google OAuth/Drive, Judge0/Wandbox, Redis, Vercel Analytics, and NPTEL sync. Keep optional providers unset until their feature is approved and guarded.

## Environment variable names

See [`PRODUCTION_ENV_TEMPLATE.md`](PRODUCTION_ENV_TEMPLATE.md) and [`api_fastapi/.env.example`](api_fastapi/.env.example). Names include `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only), `DATABASE_URL`, `SUPABASE_JWT_SECRET` (legacy HS256 only), `ENCRYPTION_SECRET`, `INTERNAL_PROXY_SECRET`, `SUPER_ADMIN_EMAIL`, `ALLOWED_ORIGINS`, `DB_POOL_MIN_SIZE`, `DB_POOL_MAX_SIZE`, `DB_COMMAND_TIMEOUT_SEC`, `DB_STATEMENT_CACHE_SIZE`, `REDIS_URL`, `API_ENABLE_DOCS`, `FASTAPI_BACKEND_URL`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, Google OAuth client/callback names present in code, and cron secrets. No values are included.

## Critical blockers and next actions

1. Verify the staging Supabase project reference in its dashboard and confirm that staging credentials are isolated from production.
2. Obtain read-only catalog access and a verified backup/restore point; capture current tables, columns, constraints, grants, RLS policies, triggers, functions, bucket metadata/policies, and object counts.
3. Review Migration 160 against that exact catalog. Execute only in staging after backup and approved change window; then run postflight SQL and two-student/staff/anonymous authorization tests.
4. Confirm the environment variable names and origins against code, set values only in hosting dashboards, and verify production project URL isolation. Do not paste secrets into chat.
5. Re-run tests/build and staging end-to-end checks from this exact commit; existing reports describe earlier source states.
6. Gate the remaining Coming Soon page routes and navigation links before the product communicates broad unavailability. Keep data/tables intact.
7. Do not promote to production until database compatibility, restore, role/IDOR, Storage and OAuth checks pass.

## Related operator guides

- [`DATABASE_DEPENDENCY_AUDIT.md`](DATABASE_DEPENDENCY_AUDIT.md)
- [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md)
- [`API_STABILITY_AUDIT.md`](API_STABILITY_AUDIT.md)
- [`IMPLEMENTATION_COMPLETENESS_AUDIT.md`](IMPLEMENTATION_COMPLETENESS_AUDIT.md)

- [`PRODUCTION_DEPLOYMENT_GUIDE.md`](PRODUCTION_DEPLOYMENT_GUIDE.md)
- [`SUPABASE_MANUAL_SETUP.md`](SUPABASE_MANUAL_SETUP.md)
- [`FASTAPI_DEPLOYMENT_GUIDE.md`](FASTAPI_DEPLOYMENT_GUIDE.md)
- [`VERCEL_DEPLOYMENT_GUIDE.md`](VERCEL_DEPLOYMENT_GUIDE.md)
- [`PRODUCTION_ENV_TEMPLATE.md`](PRODUCTION_ENV_TEMPLATE.md)
- [`POST_DEPLOYMENT_SMOKE_TEST.md`](POST_DEPLOYMENT_SMOKE_TEST.md)
- [`PRODUCTION_ROLLBACK_PLAN.md`](PRODUCTION_ROLLBACK_PLAN.md)
