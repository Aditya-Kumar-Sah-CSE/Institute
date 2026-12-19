from collections import defaultdict, deque
from dataclasses import dataclass
import logging
import time
from typing import Any

from app.core.config import Settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class RateLimitOutcome:
    allowed: bool
    limit: int
    remaining: int
    retry_after_seconds: int


class DistributedRateLimiter:
    """
    Sliding/fixed-window rate limiter supporting Redis in multi-worker production
    with bounded local memory fallback for single-process tests & local development.
    """

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._redis: Any = None
        self._local_windows: dict[str, deque[float]] = defaultdict(deque)

    async def connect(self) -> None:
        if not self._settings.redis_url:
            if self._settings.app_env == "production":
                logger.warning("REDIS_URL unset in production; rate limiting falls back to per-worker memory.")
            return
        try:
            import redis.asyncio as aioredis

            self._redis = aioredis.from_url(self._settings.redis_url, encoding="utf-8", decode_responses=True)
            await self._redis.ping()
            logger.info("Connected distributed Redis rate limiter.")
        except Exception as exc:
            logger.warning("Redis connection unavailable (%s); using local fallback limiter.", type(exc).__name__)
            self._redis = None

    async def close(self) -> None:
        if self._redis is not None:
            await self._redis.aclose()
            self._redis = None

    async def check(self, key: str, limit: int, window_seconds: int = 60) -> RateLimitOutcome:
        if self._redis is not None:
            bucket = int(time.time() // window_seconds)
            redis_key = f"rl:{key}:{bucket}"
            pipe = self._redis.pipeline()
            pipe.incr(redis_key, 1)
            pipe.expire(redis_key, window_seconds + 2)
            count, _ = await pipe.execute()
            remaining = max(0, limit - int(count))
            retry_after = max(1, window_seconds - int(time.time() % window_seconds))
            return RateLimitOutcome(
                allowed=int(count) <= limit,
                limit=limit,
                remaining=remaining,
                retry_after_seconds=retry_after,
            )

        now = time.monotonic()
        cutoff = now - window_seconds
        q = self._local_windows[key]
        while q and q[0] < cutoff:
            q.popleft()

        if len(q) >= limit:
            retry_after = max(1, int(window_seconds - (now - q[0])))
            return RateLimitOutcome(allowed=False, limit=limit, remaining=0, retry_after_seconds=retry_after)

        q.append(now)
        if len(self._local_windows) > 5000:
            stale = [k for k, vals in self._local_windows.items() if not vals or vals[-1] < cutoff]
            for k in stale:
                del self._local_windows[k]

        return RateLimitOutcome(
            allowed=True,
            limit=limit,
            remaining=max(0, limit - len(q)),
            retry_after_seconds=0,
        )

