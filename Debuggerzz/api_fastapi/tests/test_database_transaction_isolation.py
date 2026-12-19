from contextlib import asynccontextmanager
import json
import pytest

from app.core.config import Settings
from app.core.database import DatabaseManager


class _TxConn:
    def __init__(self) -> None:
        self.executed: list[tuple[str, tuple]] = []
        self.tx_entered = False
        self.tx_exited = False

    @asynccontextmanager
    async def transaction(self):
        self.tx_entered = True
        try:
            yield
        finally:
            self.tx_exited = True

    async def execute(self, query: str, *args):
        self.executed.append((query, args))
        return "SET"


class _FakeAsyncpgPool:
    def __init__(self, conn: _TxConn) -> None:
        self._conn = conn
        self.acquire_timeouts: list[float | None] = []

    @asynccontextmanager
    async def acquire(self, timeout: float | None = None):
        self.acquire_timeouts.append(timeout)
        yield self._conn


@pytest.mark.asyncio
async def test_scoped_user_transaction_uses_is_local_guc_inside_tx():
    settings = Settings(app_env="test", NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co")
    db = DatabaseManager(settings)
    fake_conn = _TxConn()
    fake_pool = _FakeAsyncpgPool(fake_conn)
    db._pool = fake_pool  # type: ignore[assignment]

    claims = {"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}
    async with db.scoped_user_transaction(claims["sub"], claims) as conn:
        assert conn is fake_conn
        assert fake_conn.tx_entered is True

    assert fake_pool.acquire_timeouts == [5.0]
    assert fake_conn.tx_exited is True
    assert len(fake_conn.executed) == 1
    sql_text, args = fake_conn.executed[0]
    assert "set_config('request.jwt.claim.sub', $1, true)" in sql_text
    assert "set_config('request.jwt.claims', $2, true)" in sql_text
    assert args[0] == claims["sub"]
    assert json.loads(args[1])["role"] == "authenticated"


def test_pool_budget_rejects_inverted_min_max():
    with pytest.raises(ValueError, match="db_pool_min_size"):
        Settings(app_env="test", db_pool_min_size=8, db_pool_max_size=4)

