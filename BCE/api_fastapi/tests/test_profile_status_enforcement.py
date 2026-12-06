from contextlib import asynccontextmanager
import time
from uuid import UUID, uuid4

import pytest

from app.core.config import Settings
from app.core.dependencies import (
    AuthenticatedProfile,
    _profile_cache,
    clear_profile_cache,
    get_current_profile,
)
from app.core.exceptions import ApiError
from app.core.security import VerifiedSupabaseUser


class _FakeConn:
    def __init__(self, rows: dict[UUID, dict]) -> None:
        self.rows = rows
        self.queries = 0

    async def fetchrow(self, _query: str, uid: UUID):
        self.queries += 1
        return self.rows.get(uid)


class _FakeDb:
    def __init__(self, conn: _FakeConn) -> None:
        self.pool = object()
        self.conn = conn

    @asynccontextmanager
    async def connection(self):
        yield self.conn


def _verified_user(uid: UUID, email: str) -> VerifiedSupabaseUser:
    return VerifiedSupabaseUser(
        user_id=uid,
        email=email,
        role_claim="authenticated",
        aal="aal1",
        raw_claims={},
    )


def _settings(super_email: str = "owner@example.com") -> Settings:
    return Settings(
        app_env="test",
        NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co",
        SUPABASE_JWT_SECRET="unit-test-hs256-secret-32-chars-min!!",
        SUPER_ADMIN_EMAIL=super_email,
        ENCRYPTION_SECRET="test-enc",
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("role", ["student", "instructor", "admin", "developer", "super_admin"])
@pytest.mark.parametrize("status_val", ["pending", "rejected", "suspended", "approved", "", None])
async def test_inactive_profile_blocked_for_all_roles(role: str, status_val: str | None) -> None:
    clear_profile_cache()
    uid = uuid4()
    conn = _FakeConn(
        {
            uid: {
                "id": uid,
                "email": "user@example.com",
                "name": "Test User",
                "role": role,
                "status": status_val,
                "institution_id": None,
                "xp": 10,
            }
        }
    )
    user = _verified_user(uid, "user@example.com")

    with pytest.raises(ApiError) as exc_info:
        await get_current_profile(user=user, db=_FakeDb(conn), settings=_settings())

    assert exc_info.value.status_code == 403
    assert exc_info.value.code == "ACCOUNT_INACTIVE"
    assert str(uid) not in _profile_cache


@pytest.mark.asyncio
@pytest.mark.parametrize("status_val", ["pending", "rejected", "suspended", None])
async def test_inactive_super_admin_email_cannot_bypass_status_check(status_val: str | None) -> None:
    clear_profile_cache()
    uid = uuid4()
    owner_email = "owner@example.com"
    conn = _FakeConn(
        {
            uid: {
                "id": uid,
                "email": owner_email,
                "name": "Owner",
                "role": "student",
                "status": status_val,
                "institution_id": None,
                "xp": 999,
            }
        }
    )
    user = _verified_user(uid, owner_email)

    with pytest.raises(ApiError) as exc_info:
        await get_current_profile(user=user, db=_FakeDb(conn), settings=_settings(owner_email))

    assert exc_info.value.status_code == 403
    assert exc_info.value.code == "ACCOUNT_INACTIVE"


@pytest.mark.asyncio
async def test_active_profile_allowed_and_revoked_after_cache_clear_or_expiry() -> None:
    clear_profile_cache()
    uid = uuid4()
    owner_email = "owner@example.com"
    rows = {
        uid: {
            "id": uid,
            "email": owner_email,
            "name": "Owner",
            "role": "admin",
            "status": "active",
            "institution_id": None,
            "xp": 500,
        }
    }
    conn = _FakeConn(rows)
    db = _FakeDb(conn)
    settings = _settings(owner_email)
    user = _verified_user(uid, owner_email)

    profile = await get_current_profile(user=user, db=db, settings=settings)
    assert profile.status == "active"
    assert profile.is_super_admin is True
    assert conn.queries == 1

    # Immediate second request serves cached active profile
    cached_profile = await get_current_profile(user=user, db=db, settings=settings)
    assert cached_profile.id == uid
    assert conn.queries == 1

    # Suspend profile in DB and simulate TTL expiration
    rows[uid]["status"] = "suspended"
    _profile_cache[str(uid)] = (time.monotonic() - 1.0, cached_profile)

    with pytest.raises(ApiError) as exc_info:
        await get_current_profile(user=user, db=db, settings=settings)

    assert exc_info.value.status_code == 403
    assert exc_info.value.code == "ACCOUNT_INACTIVE"
    assert conn.queries == 2


@pytest.mark.asyncio
async def test_poisoned_inactive_cache_entry_is_evicted_and_rejected() -> None:
    clear_profile_cache()
    uid = uuid4()
    _profile_cache[str(uid)] = (
        time.monotonic() + 60.0,
        AuthenticatedProfile(
            id=uid,
            email="user@example.com",
            name="Poisoned",
            role="admin",
            status="suspended",
            institution_id=None,
            xp=0,
            is_super_admin=False,
        ),
    )
    user = _verified_user(uid, "user@example.com")

    with pytest.raises(ApiError) as exc_info:
        await get_current_profile(user=user, db=_FakeDb(_FakeConn({})), settings=_settings())

    assert exc_info.value.status_code == 403
    assert exc_info.value.code == "ACCOUNT_INACTIVE"
    assert str(uid) not in _profile_cache


def test_settings_accepts_non_json_allowed_origins_and_env_aliases(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("SUPABASE_URL", "https://prod.supabase.co")
    monkeypatch.setenv(
        "DATABASE_URL", "postgresql://postgres:secret@db.pooler:6543/postgres"
    )
    monkeypatch.setenv("ENCRYPTION_SECRET", "enc-secret")
    monkeypatch.setenv("SUPER_ADMIN_EMAIL", "owner@example.com")
    monkeypatch.setenv("ALLOWED_ORIGINS", "https://institute-ashen.vercel.app")

    s = Settings(_env_file=None)
    assert s.app_env == "production"
    assert s.supabase_url == "https://prod.supabase.co"
    assert s.allowed_origins == ["https://institute-ashen.vercel.app"]

    monkeypatch.setenv(
        "ALLOWED_ORIGINS",
        "https://institute-ashen.vercel.app, https://debuggerzz.in",
    )
    s_csv = Settings(_env_file=None)
    assert s_csv.allowed_origins == [
        "https://institute-ashen.vercel.app",
        "https://debuggerzz.in",
    ]

    monkeypatch.setenv(
        "ALLOWED_ORIGINS",
        '["https://institute-ashen.vercel.app", "http://localhost:3000"]',
    )
    s_json = Settings(_env_file=None)
    assert s_json.allowed_origins == [
        "https://institute-ashen.vercel.app",
        "http://localhost:3000",
    ]


@pytest.mark.asyncio
async def test_optional_user_degrades_on_invalid_token_while_current_user_raises() -> None:
    from starlette.requests import Request
    from app.core.dependencies import get_current_user, get_optional_user
    from app.core.security import SupabaseJwtVerifier

    verifier = SupabaseJwtVerifier(_settings())
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/api/v1/courses/catalog",
        "headers": [(b"authorization", b"Bearer malformed.token.value")],
        "query_string": b"",
    }
    req = Request(scope)

    assert await get_optional_user(request=req, verifier=verifier) is None
    with pytest.raises(ApiError) as exc_info:
        await get_current_user(request=req, verifier=verifier)
    assert exc_info.value.status_code == 401
    assert exc_info.value.code == "INVALID_TOKEN"
