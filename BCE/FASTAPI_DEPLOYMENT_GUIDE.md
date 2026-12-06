# FastAPI deployment guide

Deploy from `BCE/api_fastapi` as a separate service. Recommended runtime: Python 3.12, Linux container using the checked-in non-root `Dockerfile`.

## Build and start

```sh
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 2 --proxy-headers
```

Container build context should be `BCE/api_fastapi`; the Dockerfile installs pinned requirements and runs two Uvicorn workers on port 8000. On a platform that injects a port, use its documented variable in the command. Keep worker count and pool size coordinated: current defaults allocate up to 6 DB connections per worker. Start with two workers and confirm the total connection budget; use Supavisor transaction pooling with `DB_STATEMENT_CACHE_SIZE=0` when applicable.

## Required settings

Set `APP_ENV=production`, `NEXT_PUBLIC_SUPABASE_URL`, `DATABASE_URL`, `ENCRYPTION_SECRET`, `SUPER_ADMIN_EMAIL`, exact `ALLOWED_ORIGINS`, `DB_POOL_MIN_SIZE`, `DB_POOL_MAX_SIZE`, `DB_COMMAND_TIMEOUT_SEC`, and `DB_STATEMENT_CACHE_SIZE`. `SUPABASE_JWT_SECRET` is only for legacy HS256 signing; asymmetric signing uses the Supabase JWKS URL derived from the project URL. Do not set legacy secret unless that project still uses HS256. Set `REDIS_URL` for globally consistent production rate limiting. Set `API_ENABLE_DOCS=false` unless public API docs are intentionally exposed. Keep internal proxy and provider credentials server-only.

See `PRODUCTION_ENV_TEMPLATE.md` for the complete variable inventory. Do not copy staging values to production.

## Host configuration and checks

- Health check: `GET /health` (generic response, no infrastructure data).
- Readiness check: `GET /ready` (200 only when DB query succeeds; 503 otherwise).
- Existing versioned probes: `/api/v1/health` and `/api/v1/health/ready`.
- Configure graceful termination with enough timeout for FastAPI lifespan shutdown.
- Use TLS, trusted forwarded headers from the platform, and exact CORS origins. CORS is not an access-control substitute.
- Review sanitized startup logs for DB pool, Redis and HTTP client status. Never log bearer tokens, SQL parameters, provider keys or private profile data.

## Smoke tests and rollback

Run the FastAPI section of `POST_DEPLOYMENT_SMOKE_TEST.md`: root health/readiness, invalid/expired JWT, valid Supabase JWT, student/admin RBAC, cross-user/resource denial, rate limit, DB-dependent course read and lesson completion. Confirm JWT issuer/audience and DB URL refer to the intended project. If readiness fails or authorization regresses, route traffic to the prior service revision and restore the prior Vercel backend URL. Database rollback is handled separately; do not reverse security DDL without an approved recovery plan.
