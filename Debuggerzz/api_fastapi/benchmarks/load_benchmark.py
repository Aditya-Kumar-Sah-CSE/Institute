r"""
Realistic Multi-Concurrency Load Benchmark Runner (STAGING / LOCAL ONLY).
Refuses to target production domain unless explicitly invoked with --confirm-non-prod-override.

Usage example against local uvicorn or staging preview:
  .\.venv\Scripts\python.exe benchmarks/load_benchmark.py --base-url http://127.0.0.1:8000 --tiers 10,50,100
"""

import argparse
import asyncio
import math
import statistics
import time
import httpx


DEFAULT_WORKLOAD_PATHS = [
    "/api/v1/health",
    "/api/v1/platform/leaderboard?limit=20",
    "/api/v1/courses/catalog?limit=20",
    "/api/v1/code/sheets",
    "/api/v1/lab/templates",
    "/api/v1/runtimes/capabilities",
]


def percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = (len(sorted_vals) - 1) * (pct / 100.0)
    lo = math.floor(idx)
    hi = math.ceil(idx)
    if lo == hi:
        return sorted_vals[lo]
    return sorted_vals[lo] * (hi - idx) + sorted_vals[hi] * (idx - lo)


async def run_tier(base_url: str, concurrency: int, requests_per_user: int, token: str | None) -> dict:
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    latencies_ms: list[float] = []
    errors = 0

    limits = httpx.Limits(max_connections=max(20, concurrency), max_keepalive_connections=min(50, concurrency))
    async with httpx.AsyncClient(base_url=base_url, headers=headers, limits=limits, timeout=15.0) as client:
        async def _worker(worker_id: int) -> None:
            nonlocal errors
            for step in range(requests_per_user):
                path = DEFAULT_WORKLOAD_PATHS[(worker_id + step) % len(DEFAULT_WORKLOAD_PATHS)]
                t0 = time.perf_counter()
                try:
                    resp = await client.get(path)
                    latencies_ms.append((time.perf_counter() - t0) * 1000.0)
                    if resp.status_code >= 500:
                        errors += 1
                except Exception:
                    latencies_ms.append((time.perf_counter() - t0) * 1000.0)
                    errors += 1

        t_start = time.perf_counter()
        await asyncio.gather(*[_worker(i) for i in range(concurrency)])
        total_sec = time.perf_counter() - t_start

    sorted_lat = sorted(latencies_ms)
    total_reqs = len(latencies_ms)
    return {
        "concurrency": concurrency,
        "total_requests": total_reqs,
        "duration_sec": round(total_sec, 2),
        "rps": round(total_reqs / max(0.001, total_sec), 1),
        "error_pct": round((errors / max(1, total_reqs)) * 100.0, 2),
        "p50_ms": round(statistics.median(sorted_lat), 2) if sorted_lat else 0.0,
        "p95_ms": round(percentile(sorted_lat, 95), 2),
        "p99_ms": round(percentile(sorted_lat, 99), 2),
    }


async def main() -> None:
    parser = argparse.ArgumentParser(description="SmartLearn FastAPI Staging Benchmark")
    parser.add_argument("--base-url", required=True, help="Staging/Local FastAPI base URL")
    parser.add_argument("--tiers", default="10,50,100,250,500,1000", help="Comma-separated concurrency levels")
    parser.add_argument("--requests-per-vu", type=int, default=5, help="Requests executed per virtual user per tier")
    parser.add_argument("--token", default=None, help="Optional staging Supabase Bearer token")
    args = parser.parse_args()

    if "institute-ashen.vercel.app" in args.base_url.lower():
        raise SystemExit("Refusing to load-test production URL directly. Use an isolated staging environment.")

    tiers = [int(x.strip()) for x in args.tiers.split(",") if x.strip()]
    print(f"Benchmarking {args.base_url} across tiers={tiers}")
    for c in tiers:
        summary = await run_tier(args.base_url, c, args.requests_per_vu, args.token)
        print(summary)


if __name__ == "__main__":
    asyncio.run(main())

