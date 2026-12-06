# SmartLearn (BCE) — Performance & Scalability Report (Phase 6)

> **Scope & Safety Compliance**
> - Staging FastAPI target tested: `https://smartlearn-fastapi-staging.onrender.com`
> - Production frontend (`https://institute-ashen.vercel.app`) and production Supabase database were **never** targeted (`phase6_bench.py` and `BCE/api_fastapi/benchmarks/load_benchmark.py` both enforce production-URL blocks).
> - End-to-end Vercel Preview BFF testing (`https://institute-git-deploy-028f1c-aditya-kumar-sahs-projects-9a4c92bd.vercel.app`) was blocked by Vercel Authentication SSO (`302 Found -> vercel.com/sso-api`) and was not bypassed.
> - **10,000-Concurrent-User Verdict:** **NOT SUPPORTED** on current staging/single-instance configuration. Direct measurements hit a Render staging throughput plateau of **41–47 RPS** with **2,865.4 ms p95** latency at just **100 concurrent virtual users** on non-table/ping routes, while mixed DB-table routes halted at **10 VUs** due to **60.0% HTTP 500** errors caused by uninitialized Staging Postgres table schemas/grants.

---

## 1. Test Methodology & Environment Matrix

| Target | Transport | Pool / Worker Topology | Purpose |
| :--- | :--- | :--- | :--- |
| **Render Staging FastAPI** (`https://smartlearn-fastapi-staging.onrender.com`) | HTTPS over public internet (`httpx.AsyncClient`) | Single Render staging instance; observed `pool_size` up to `6` via `/api/v1/health/ready`; cross-region RTT to Supabase (~`198 ms` DB `SELECT 1` baseline) | Cold start measurement, mixed workload stability check, and healthy-endpoint progressive scaling (`10 -> 25 -> 50 -> 100` concurrent VUs) |
| **Local Ephemeral Uvicorn Worker** (`http://127.0.0.1:18099`) | Loopback HTTP (`uvicorn` single worker subprocess) | `_SimPool(max_conns=6)` with `timeout=5.0s`, simulated `4 ms` `SELECT 1` and `8 ms` table fetches | Isolate FastAPI + asyncpg-pool queuing behavior without internet WAN latency or Render CPU/cold-start throttling |

Progression thresholds in `phase6_bench.py` halt automatically if `http_5xx_pct > 5.0` or `error_pct > 10.0`.

---

## 2. Cold Start & Warm Baseline Measurements (Render Staging)

- **Deep Sleep Cold-Start Timeout:** An initial `curl -m 20` probe timed out at **`20,014 ms`** (following an earlier `15,015 ms` timeout) while the sleeping Render staging container booted.
- **Awake Initial vs. Warm `phase6_bench.py` Probe (`/api/v1/health`):**
  - `initial_status`: `200`, `initial_ms`: **`1,101.66 ms`**
  - `warm_status`: `200`, `warm_ms`: **`186.19 ms`**
- **Full 28-Route Warm Probe (`https://smartlearn-fastapi-staging.onrender.com/api/v1`):**
  - Warm single-request latencies ranged from **`477 ms` to `1,043 ms`**.
  - `5/5` health/static routes (`/health`, `/health/ready`, `/lab/templates`, `/runtimes/capabilities`, `/runtimes/templates`) returned **`200`**. `/health/ready` reported `database: "connected"`, `latency_ms: 193.03`, `pool_size: 1`.
  - `18/18` protected routes cleanly returned **`401 UNAUTHENTICATED`** without credentials.
  - `5/5` public DB-table routes (`/platform/leaderboard`, `/courses/catalog`, `/courses/{id}`, `/code/sheets`, `/games/leaderboard`) returned **`500 INTERNAL_ERROR`** (pre-fix `requestId: "-"`). Cross-checking SQL queries against migrations `001–156` confirmed all referenced columns exist in the migration definitions while `SELECT 1` succeeded, isolating the failure to missing table schemas (`42P01`) or missing role `SELECT` privileges (`42501`) in Staging Postgres.

---

## 3. Staging Progressive Concurrency Results

### 3.1 Mixed Default Workload (Halted at Tier 10)

Paths sampled (`2` requests per VU): `/api/v1/health`, `/api/v1/platform/leaderboard?limit=20`, `/api/v1/courses/catalog?limit=20`, `/api/v1/code/sheets`, `/api/v1/lab/templates`, `/api/v1/runtimes/capabilities`.

| Concurrency (VUs) | Total Reqs | Duration (s) | Throughput (RPS) | p50 (ms) | p95 (ms) | p99 (ms) | Error % | 5xx % | Status Counts | Outcome |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- | :--- |
| **10** | 20 | 2.515 | 7.95 | 836.90 | 1,657.60 | 1,720.05 | 60.0% | 60.0% | `{"200": 8, "500": 12}` | **HALTED** (`5xx > 5%`) |

Tiers `25`, `50`, and `100` were safely aborted because `12/20` requests (`60.0%`) hit `HTTP 500` on Staging DB table endpoints.

### 3.2 Healthy Staging Baseline (`10 -> 25 -> 50 -> 100` Concurrent VUs)

Paths sampled (`2` requests per VU): `/api/v1/health`, `/api/v1/health/ready`, `/api/v1/runtimes/capabilities`, `/api/v1/runtimes/templates`.

| Concurrency (VUs) | Total Reqs | Duration (s) | Throughput (RPS) | p50 (ms) | p95 (ms) | p99 (ms) | Error % | DB Ping p50 (ms) | DB Ping p95 (ms) | Observed `pool_size` |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| **10** | 20 | 0.907 | 22.05 | 359.64 | 597.77 | 699.40 | 0.0% | 197.91 | 199.28 | `[6]` |
| **25** | 50 | 1.062 | **47.07** | 416.87 | 735.70 | 820.34 | 0.0% | 197.92 | 208.42 | `[6]` |
| **50** | 100 | 2.423 | 41.27 | 920.98 | 1,315.17 | 1,419.82 | 0.0% | 208.51 | 312.95 | `[6]` |
| **100** | 200 | 4.835 | 41.36 | 2,070.07 | **2,865.40** | **3,112.92** | 0.0% | 220.81 | **432.48** | `[6]` |

**Key Observation:**
- Throughput peaks around **`47.07 RPS`** at `25` VUs and flattens at **`41.27–41.36 RPS`** at `50` and `100` VUs while end-to-end `p95` degrades nearly `4.8x` (`597.77 ms` -> `2,865.40 ms`).
- Inside `/api/v1/health/ready`, the asyncpg pool filled to its configured max (`observed_pool_sizes: [6]`), and internal DB `SELECT 1` `p95` latency more than doubled (`199.28 ms` -> `432.48 ms`) as concurrent readiness probes queued behind the 6 connections over ~`198 ms` cross-region RTT.

---

## 4. Controlled Local Worker & Connection Pool Benchmarks

Executed against a single ephemeral local Uvicorn process (`127.0.0.1:18099`) configured with `_SimPool(max_conns=6)` and `timeout=5.0s`.

### 4.1 High-Concurrency Async Loop + Simulated `4 ms` DB Ping (`10` Requests/VU)

Paths sampled: `/api/v1/health`, `/api/v1/health/ready`, `/api/v1/runtimes/capabilities`, `/api/v1/runtimes/templates`.

| Concurrency (VUs) | Total Reqs | Duration (s) | Throughput (RPS) | p50 (ms) | p95 (ms) | p99 (ms) | Error % |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **10** | 100 | 0.739 | 135.29 | 34.08 | 169.30 | 289.43 | 0.0% |
| **25** | 250 | 2.475 | 101.02 | 155.39 | 651.76 | 973.83 | 0.0% |
| **50** | 500 | 6.597 | 75.80 | 393.07 | 1,830.34 | 2,832.28 | 0.0% |
| **100** | 1,000 | 7.070 | 141.44 | 693.84 | 804.02 | 835.12 | 0.0% |

### 4.2 Simulated DB Table Queries (`10` VUs x `3` Requests = `30` Reqs)

Paths sampled (simulated `8 ms` DB query under `max_conns=6`): `/api/v1/platform/leaderboard?limit=20`, `/api/v1/courses/catalog?limit=20`, `/api/v1/code/sheets`.

- **Result:** `30` requests in `0.260s` (**`115.50 RPS`**), `p50 = 67.18 ms`, `p95 = 113.67 ms`, `p99 = 132.18 ms`, **`0.0%` errors**.
- Request volume on table routes was bounded below the per-IP rate limits (`60–90 req/min`) to avoid conflating intentional HTTP `429` throttling with backend latency.

---

## 5. Observability & Telemetry Caveats (Honest Disclosure)

1. **Render Staging Host CPU, Host RAM, and Postgres `pg_stat_activity`:** Not directly accessible from external HTTP probes without Render Dashboard metrics and Staging Postgres credentials. Pool saturation on staging was verified indirectly via `/api/v1/health/ready` reporting `pool_size = 6` (`DB_POOL_MAX_SIZE=6` in `.env.example`) alongside `db_ping_p95_ms` growth from `199.28 ms` to `432.48 ms`.
2. **Local Subprocess `WorkingSet64` / CPU Measurement Artifact:** `phase6_bench.py` sampled `Get-Process -Id proc.pid`, recording `rss_mb_after = 4.09 MB` and `cpu_sec_delta = 0.0s`. On Windows, `.venv\Scripts\python.exe` spawns a thin launcher stub PID that delegates execution to a child Python interpreter running Uvicorn; `proc.pid` measured the idle launcher wrapper rather than the actual Uvicorn worker process memory/CPU. True single-worker FastAPI RSS/CPU must be measured on Linux/container PIDs directly (e.g., via container `cgroup` metrics on Render).
3. **End-to-End Next.js BFF (`Vercel -> Render`) Latency:** Not benchmarked under load because Vercel Preview (`institute-git-deploy-...vercel.app`) enforces Vercel Authentication SSO (`302 Found`).

---

## 6. Root Bottlenecks Identified

1. **Cross-Region Database Latency (`~198 ms` per round trip):** Every sequential DB call over Render <-> Supabase public/cross-region connectivity adds ~`200 ms`. Endpoints acquiring connections repeatedly or running concurrent queries inside `asyncio.gather()` suffer amplified RTT + pool queueing.
2. **Double-Connection Pool Saturation Under `asyncio.gather()`:** In `platform`, `courses`, and `games` services, parallel `asyncio.gather()` sub-queries each acquire separate connections from `db.connection()`. Under `DB_POOL_MAX_SIZE=6` (`2` Uvicorn workers * `6` = `12` max connections per container in `Dockerfile`, keeping total usage bounded under Supabase `max_connections=60`), even `3–6` concurrent users can saturate a worker's pool and risk starvation without strict acquire timeouts (mitigated in Phase 7 via `timeout: float = 5.0` on `self._pool.acquire(timeout=timeout)` in `BCE/api_fastapi/app/core/database.py`).
3. **Missing Shared Redis Response Caching & Rate Limiting (`REDIS_URL` Unconfigured):** Hot public read endpoints (`/platform/leaderboard`, `/courses/catalog`, `/code/sheets`, `/games/leaderboard`) execute database reads per request when Redis caching is absent, and in-memory rate limits do not synchronize across horizontal replicas.
4. **Render Single-Instance Compute & Cold-Start Spindown:** Free/starter Render instances sleep after inactivity (`15–20 s+` cold-start timeouts observed), violating the Vercel BFF proxy budget (capped safely under Vercel `maxDuration=45s`), and plateau around `41–47 RPS` on a single instance.
5. **Query & Index Friction:** Queries using `COALESCE(...)` or unindexed filter/sort predicates identified in `DATABASE_PRODUCTION_MIGRATION_AUDIT.md` prevent optimal index usage at scale.

---

## 7. Concrete Scaling Plan & Requirements for Higher Concurrency

| Concurrency Tier | Realistic Current Readiness | Required Changes Before Target |
| :--- | :--- | :--- |
| **10–25 VUs (Warm, Fixed DB)** | Achievable after Staging DB schema/grants are applied | Initialize Staging DB migrations `001–156`, eliminate `20 s` sleep cold starts (always-warm plan) |
| **50–100 VUs** | Latency degrades (`p95 = 2.87 s` at 100 VU ping-only) | Co-locate Render & Supabase in the same region; connect via **Supavisor port `6543`** with `DB_STATEMENT_CACHE_SIZE=0`; add **Redis (`REDIS_URL`)** for public leaderboard/catalog caching + shared rate limiting |
| **500–1,000+ VUs** | **Not Ready** on single instance / 6-conn pool | Multi-instance FastAPI autoscaling behind load balancer; CDN/ISR caching in Next.js (`institute` on Vercel) for public catalog/leaderboard reads; single-connection query batching instead of parallel multi-connection `asyncio.gather()` fan-outs; apply index recommendations from Phase 1–2 audit |
| **10,000 VUs** | **Not Supported** on current Postgres (`max_connections=60`) & Render single-service architecture | Upgraded dedicated Supabase tier + Supavisor transaction pooling, read replicas for analytics/leaderboards, multi-region/CDN edge caching of static/public APIs, async queue offloading for heavy submissions/notifications, and verified multi-region load tests against staging parity infrastructure |

