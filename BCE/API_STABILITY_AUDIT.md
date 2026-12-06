# SmartLearn API stability audit

Date: 2026-12-04  
Scope: static inspection of the Next.js API route tree, `/api/v1` BFF, FastAPI routers/services, schemas, middleware, rate limiter, HTTP/DB timeouts, and checked-in backend tests. No deployed endpoint, database, Redis, or external provider was called during this pass.

## Verdict

**Core FastAPI transport protections are present, but the overall API surface is not yet a single stable contract.** FastAPI has a versioned route prefix, Pydantic response/request models, shared error envelopes, request IDs, bounded inputs, rate limits and timeouts. The larger Next.js route surface remains independently versioned and has mixed response/error formats. Database-unavailable behavior is inconsistent, some 5xx failures can be relabeled as client errors or hidden as empty success, and the BFF may silently change to a legacy implementation after an upstream failure.

## Findings

### High priority

1. **An unconfigured database can look like successful empty data on public reads.** The public course catalog (`api_fastapi/app/modules/courses/service.py`), public leaderboard (`platform/service.py`), and public coding-sheet list (`code_arena/service.py`) have no-pool branches that return HTTP 200 with an empty list. Clients cannot distinguish “no records” from “database unavailable”; this breaks retries, monitoring, and user-facing correctness. Other router/service branches also return empty/zero fallbacks, though authenticated dependencies may fail before reaching them. By contrast, configured database connection/query failures generally surface as 5xx. The root `/ready` returns 503 without a ready DB, but public list routes can still return success-shaped data.

2. **Readiness contracts conflict.** Root `GET /ready` returns 503 unless the database is ready, while `GET /api/v1/health/ready` returns 200 for both `ready` and `degraded` (`api_fastapi/app/modules/platform/router.py`). An orchestrator using the versioned route can keep an instance in service without its required DB. Choose one readiness definition and apply it to both endpoints.

3. **BFF fallback can change implementations on failure.** `src/lib/fastapi-proxy.ts` falls back by default for mapped routes when FastAPI is absent, times out, throws, or returns 502–504; fallback is disabled only when `ENABLE_LEGACY_BFF_FALLBACK=false`. The legacy Next route can return a different schema/status/data behavior than FastAPI, and mutating `POST /api/v1/code/execute` is included in the mapping. This can mask FastAPI outages and make identical requests behave differently. Set an explicit production policy and test each mapped route's failover contract; avoid fallback for mutations unless duplicate/partial execution is proven safe.

4. **Rate limiting is not resilient to a live Redis failure.** `DistributedRateLimiter.connect()` falls back to process-local memory when Redis cannot connect at startup, but `check()` directly awaits Redis pipeline execution without a failure fallback. A Redis disconnect after startup can turn every protected request into an unhandled 500. The local fallback is also per worker, so multi-worker limits multiply and are not global. Decide on fail-open vs fail-closed per route, catch runtime Redis errors, expose limiter health without secrets, and require shared Redis for production sensitive APIs.

### Medium priority

5. **The Next.js API surface has inconsistent error contracts and exposes provider/database error text.** The FastAPI envelope is `{success,data,meta,error,requestId}`, but direct Next routes variously return `{error}`, `{success:false,error:{...}}`, domain-specific objects, and plain `204`. Examples include `src/app/api/code-arena/files/*`, `src/app/api/coding/*`, `src/app/api/games/*`, and admin routes. Static search also found raw `error.message` in HTTP 4xx/5xx responses. Database/provider errors can change without a versioned contract and may expose internal details. Keep existing payloads where compatibility requires them, but inventory/document each contract, sanitize unexpected errors, and standardize new APIs.

6. **HTTP status semantics vary and include a non-standard response.** Some handlers return database errors as 400 (for example coding actions), while others use 500; one battle teams handler returns status 444. Database outage should not be a client-input error, and clients/intermediaries may not handle 444 consistently. Define an error-code/status mapping and replace non-standard status codes with an HTTP-standard status.

7. **Pagination is incomplete/inconsistent.** Courses, problems and admin users support limit/offset. Notifications, submissions, sheets and games use a limit only, with no continuation cursor. The platform leaderboard filters only `xp < cursor_xp` while sorting `xp DESC, id ASC`; equal-XP rows on the next page can be skipped, and the response does not return a next cursor. `ApiMeta.cursor` exists but is not consistently used. Use a stable composite cursor (XP plus ID) and document limits/cursor metadata before these lists grow.

8. **Mutating calls lack a general idempotency contract.** Lesson completion has a transactional/idempotent implementation and marking a notification read is naturally repeatable. Game creation, battle participation/submission and other write operations do not share an `Idempotency-Key` policy. Network retries after a timeout can duplicate sessions, joins, submissions, provider charges, or side effects. Document operation-specific idempotence; add keys/unique operation records only where retry semantics require it.

9. **The route inventory is much broader than the BFF contract.** FastAPI exposes `/api/v1` modules with 28 endpoint operations in tests, and the BFF allowlists only selected first path segments. Next.js also has about 105 direct API route handlers, outside that versioned prefix. New and legacy consumers therefore have different auth/error/versioning behavior. Publish a route inventory and designate which routes are public product API, internal BFF, or implementation-only.

10. **Request IDs are not guaranteed on every Next.js direct API route.** The BFF forwards/generates request IDs and FastAPI middleware attaches request/correlation/process-time headers. Direct Next handlers have no common wrapper, and static examples do not return these headers consistently. This makes end-to-end support difficult when a UI request bypasses `/api/v1`.

### Lower priority / contract caveats

11. **Query/body validation is stronger in FastAPI than in legacy Next routes.** FastAPI uses typed UUIDs, bounded `Query` values, Pydantic schemas and `StrictRequestSchema(extra='forbid')`; direct Next handlers implement validation individually. Keep FastAPI's `422` shape stable and add contract tests for malformed IDs, oversized bodies, unknown fields and bad enum values in each high-impact Next handler.

12. **Timeout budgets are bounded but layered.** Vercel BFF is configured for 45 seconds, FastAPI proxy upstream defaults to 25 seconds and is capped at 40 seconds, HTTPX uses connect/read/write/pool timeouts of 3/10/5/5 seconds, asyncpg defaults to 10-second commands and 5-second pool acquire. This is a useful base, but provider/database operations can have different budgets and route latency may exceed the HTTPX read timeout. Keep total downstream budgets below the caller's remaining budget and return a retryable 504/503 without automatic unsafe retry.

13. **FastAPI docs are enabled by default.** `API_ENABLE_DOCS` defaults true and exposes `/docs`, `/redoc`, and `/openapi.json`; production guide recommends setting false unless intentionally public. The docs setting should be explicit per deployment.

## Existing stabilizers

- FastAPI paths are versioned under `/api/{API_VERSION}` (default `v1`).
- FastAPI success models use Pydantic `response_model` and common `Envelope`; request validation errors return a stable 422 envelope.
- Unexpected FastAPI exceptions are logged with sanitized type/SQLSTATE/request IDs and return generic 500 text. Auth failures are typed 401/403; missing resources generally return 404.
- BFF validates path segments, allowlists API modules, enforces cookie-auth mutation Origin checks, bounds request bodies, forwards only a safe response-header set, uses `cache: 'no-store'`, preserves request ID, and applies an upstream timeout below Vercel's configured duration.
- FastAPI route-level limits exist for most DB/code/game/admin actions; caller identity is part of the key. Database pool has bounded acquire and command timeouts.
- FastAPI contract/security tests cover the 28 endpoint contracts, JWT rejection, RBAC/IDOR, 429 behavior, validation/error sanitization, health/readiness and representative failure behavior. Latest recorded full suite: 57 passed. This is in-process test evidence, not a deployed service guarantee.

## Recommended stabilization order

1. Make every DB-dependent route return a consistent retryable 503 when DB is unavailable; reserve empty success for a real empty result.
2. Align root/versioned readiness and test their HTTP status, not only JSON body.
3. Define production BFF fallback policy and explicitly prevent unsafe fallback for mutations.
4. Handle Redis runtime failures according to route criticality; require a shared limiter for production multi-worker deployments and verify forwarded client IP handling.
5. Sanitize 5xx responses and normalize non-standard status codes; distinguish client validation (400/422), auth (401/403), conflict (409), not-found (404), throttling (429), and unavailable/upstream failures (503/504).
6. Define pagination/cursor and idempotency contracts for each growing list/write API.
7. Add a route contract matrix for the Next.js endpoints still used by production, with representative unauthorized, invalid-input, dependency-failure and timeout tests.

No API code was changed during this audit. Apply these changes as separate compatibility-reviewed work because clients may currently depend on the legacy payloads and BFF fallback behavior.
