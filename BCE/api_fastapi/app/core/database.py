from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
import json
import logging
from typing import Any
import asyncpg

from app.core.config import Settings

logger = logging.getLogger(__name__)


class DatabaseManager:
    """
    Manages the asyncpg PostgreSQL connection pool safely within Supabase connection limits.

    Note on connection math:
    Current Supabase PostgreSQL reports max_connections=60 on port 5432.
    When scaling workers: (workers * db_pool_max_size) + Supabase system services must stay <= 45,
    or connect through Supavisor transaction pooler (port 6543) with db_statement_cache_size=0.
    """

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._pool: asyncpg.Pool | None = None

    @property
    def pool(self) -> asyncpg.Pool | None:
        return self._pool

    async def connect(self) -> None:
        if self._pool is not None or not self._settings.database_url:
            if not self._settings.database_url:
                logger.warning("DATABASE_URL is not configured; FastAPI DB pool initialized in degraded mode.")
            return

        self._pool = await asyncpg.create_pool(
            dsn=self._settings.database_url,
            min_size=self._settings.db_pool_min_size,
            max_size=self._settings.db_pool_max_size,
            command_timeout=self._settings.db_command_timeout_sec,
            statement_cache_size=self._settings.db_statement_cache_size,
        )
        logger.info(
            "PostgreSQL asyncpg pool ready (min=%s, max=%s, statement_cache=%s)",
            self._settings.db_pool_min_size,
            self._settings.db_pool_max_size,
            self._settings.db_statement_cache_size,
        )

    async def disconnect(self) -> None:
        if self._pool is not None:
            await self._pool.close()
            self._pool = None
            logger.info("PostgreSQL asyncpg pool closed cleanly.")

    @asynccontextmanager
    async def connection(self, timeout: float = 5.0) -> AsyncIterator[asyncpg.Connection]:
        if self._pool is None:
            raise RuntimeError("Database pool is not initialized.")
        async with self._pool.acquire(timeout=timeout) as conn:
            yield conn

    @asynccontextmanager
    async def scoped_user_transaction(
        self,
        user_id: str,
        claims: dict[str, Any],
        timeout: float = 5.0,
    ) -> AsyncIterator[asyncpg.Connection]:
        """
        Acquires a pooled connection inside an explicit transaction and applies transaction-local
        (`is_local=true`) JWT claims so RLS helpers see caller identity without leaking across requests.
        """
        if self._pool is None:
            raise RuntimeError("Database pool is not initialized.")
        async with self._pool.acquire(timeout=timeout) as conn:
            async with conn.transaction():
                await conn.execute(
                    "SELECT set_config('request.jwt.claim.sub', $1, true), "
                    "set_config('request.jwt.claims', $2, true)",
                    user_id,
                    json.dumps(claims, default=str),
                )
                yield conn

