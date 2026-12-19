import datetime as dt
from contextlib import asynccontextmanager
from uuid import UUID, uuid4

import httpx
import jwt
import pytest

from app.core.config import Settings
from app.core.dependencies import clear_profile_cache
from app.main import create_app


class FakeConnection:
    def __init__(self, profiles: dict[UUID, dict], problems: list[dict], courses: list[dict]) -> None:
        self._profiles = profiles
        self._problems = problems
        self._courses = courses

    async def fetchval(self, query: str, *args):
        if "SELECT 1" in query:
            return 1
        return None

    async def fetchrow(self, query: str, *args):
        if "FROM public.profiles" in query and "WHERE id = $1" in query:
            return self._profiles.get(args[0])
        if "FROM public.coding_problems" in query and "WHERE p.id = $1" in query:
            pid = args[0]
            return next((p for p in self._problems if p["id"] == pid), None)
        if "total_users" in query:
            return {
                "total_users": len(self._profiles),
                "total_courses": len(self._courses),
                "published_courses": sum(1 for c in self._courses if c["is_published"]),
                "total_problems": len(self._problems),
                "total_submissions": 10,
            }
        return None

    async def fetch(self, query: str, *args):
        if "FROM public.profiles" in query and "role = 'student'" in query:
            return [p for p in self._profiles.values() if p.get("role") == "student"]
        if "FROM public.courses" in query:
            return [c for c in self._courses if c["is_published"]]
        if "FROM public.coding_problems" in query:
            only_owner, _diff, _q, _lim, actor_id, is_priv, _off = args
            return [
                {
                    **p,
                    "testcase_count": 3,
                    "submission_count": 2,
                }
                for p in self._problems
                if (p["is_published"] or p["created_by"] == actor_id or is_priv)
                and (only_owner is None or p["created_by"] == only_owner)
            ]
        return []


class FakePool:
    def __init__(self, conn: FakeConnection) -> None:
        self._conn = conn

    def get_size(self) -> int:
        return 1


class FakeDbManager:
    def __init__(self, conn: FakeConnection) -> None:
        self.pool = FakePool(conn)
        self._conn = conn

    @asynccontextmanager
    async def connection(self):
        yield self._conn


def _issue_hs256(uid: UUID, email: str, settings: Settings) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    return jwt.encode(
        {
            "sub": str(uid),
            "email": email,
            "aud": "authenticated",
            "iss": settings.supabase_issuer,
            "exp": now + dt.timedelta(minutes=20),
        },
        settings.supabase_jwt_secret,
        algorithm="HS256",
    )


def _setup_test_app():
    clear_profile_cache()
    settings = Settings(
        app_env="test",
        NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co",
        SUPABASE_JWT_SECRET="unit-test-hs256-secret-32-chars-min!!",
        SUPER_ADMIN_EMAIL="owner@example.com",
        ENCRYPTION_SECRET="test-enc",
    )
    app = create_app(settings)

    student_a = uuid4()
    student_b = uuid4()
    admin_u = uuid4()
    pub_prob = uuid4()
    priv_prob = uuid4()

    profiles = {
        student_a: {
            "id": student_a,
            "email": "a@example.com",
            "name": "Student A",
            "role": "student",
            "status": "active",
            "institution_id": None,
            "xp": 420,
            "avatar_url": None,
            "level": "Builder",
            "streak_days": 5,
            "total_active_days": 12,
        },
        student_b: {
            "id": student_b,
            "email": "b@example.com",
            "name": "Student B",
            "role": "student",
            "status": "active",
            "institution_id": None,
            "xp": 150,
            "avatar_url": None,
            "level": "Starter",
            "streak_days": 1,
            "total_active_days": 3,
        },
        admin_u: {
            "id": admin_u,
            "email": "admin@example.com",
            "name": "Admin User",
            "role": "admin",
            "status": "active",
            "institution_id": None,
            "xp": 900,
        },
    }
    courses = [
        {
            "id": uuid4(),
            "title": "FastAPI & Python Backend Mastery",
            "description": "Practical API course",
            "difficulty": "skill",
            "thumbnail_url": None,
            "tags": ["fastapi", "python"],
            "total_xp": 1140,
            "lesson_count": 18,
            "enrollment_restriction": "any",
            "created_at": dt.datetime.now(dt.timezone.utc),
            "is_published": True,
        }
    ]
    problems = [
        {
            "id": pub_prob,
            "title": "Two Sum",
            "slug": "two-sum",
            "difficulty": "EASY",
            "tags": ["array"],
            "source_type": "internal",
            "external_url": None,
            "time_limit_ms": 2000,
            "memory_limit_mb": 256,
            "created_at": dt.datetime.now(dt.timezone.utc),
            "created_by": admin_u,
            "description": "Find pair",
            "constraints": "N <= 1e5",
            "input_format": "array",
            "output_format": "indices",
            "supported_languages": ["cpp", "python"],
            "is_published": True,
        },
        {
            "id": priv_prob,
            "title": "Hidden Contest Problem",
            "slug": "hidden-contest",
            "difficulty": "HARD",
            "tags": ["dp"],
            "source_type": "internal",
            "external_url": None,
            "time_limit_ms": 2000,
            "memory_limit_mb": 256,
            "created_at": dt.datetime.now(dt.timezone.utc),
            "created_by": student_a,
            "description": "Draft private",
            "constraints": "N <= 100",
            "input_format": "int",
            "output_format": "int",
            "supported_languages": ["python"],
            "is_published": False,
        },
    ]

    conn = FakeConnection(profiles, problems, courses)
    app.state.db = FakeDbManager(conn)
    return app, settings, {
        "student_a": student_a,
        "student_b": student_b,
        "admin": admin_u,
        "pub_prob": pub_prob,
        "priv_prob": priv_prob,
    }


@pytest.mark.asyncio
async def test_health_headers_and_phase_a_public_routes():
    app, _, _ = _setup_test_app()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        r_health = await client.get("/api/v1/health")
        assert r_health.status_code == 200
        assert r_health.headers.get("x-request-id")
        assert r_health.headers.get("x-process-time-ms")
        assert r_health.headers.get("x-content-type-options") == "nosniff"
        assert r_health.json()["data"]["status"] == "ok"

        r_ready = await client.get("/api/v1/health/ready")
        assert r_ready.status_code == 200
        assert r_ready.json()["data"]["database"] == "connected"

        r_lb = await client.get("/api/v1/platform/leaderboard?limit=10")
        assert r_lb.status_code == 200
        assert len(r_lb.json()["data"]) == 2
        assert r_lb.json()["data"][1]["name"] == "Student B"
        # Must never expose student email addresses publicly
        assert "email" not in r_lb.json()["data"][0]

        r_courses = await client.get("/api/v1/courses/catalog")
        assert r_courses.status_code == 200
        assert r_courses.json()["data"][0]["title"] == "FastAPI & Python Backend Mastery"


@pytest.mark.asyncio
async def test_rbac_and_idor_enforcement():
    app, settings, ids = _setup_test_app()
    tok_a = _issue_hs256(ids["student_a"], "a@example.com", settings)
    tok_b = _issue_hs256(ids["student_b"], "b@example.com", settings)
    tok_admin = _issue_hs256(ids["admin"], "admin@example.com", settings)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        # Unauthenticated protected calls blocked
        assert (await client.get("/api/v1/platform/me")).status_code == 401
        assert (await client.get("/api/v1/admin/overview-stats")).status_code == 401
        assert (await client.get("/api/v1/code/problems")).status_code == 401

        # Student authenticated /me succeeds; student /admin blocked with 403
        me_res = await client.get("/api/v1/platform/me", headers={"Authorization": f"Bearer {tok_a}"})
        assert me_res.status_code == 200
        assert me_res.json()["data"]["xp"] == 420
        assert me_res.json()["data"]["role"] == "student"

        admin_denied = await client.get("/api/v1/admin/overview-stats", headers={"Authorization": f"Bearer {tok_a}"})
        assert admin_denied.status_code == 403
        assert admin_denied.json()["error"]["code"] == "FORBIDDEN"

        # Admin role allowed
        admin_ok = await client.get("/api/v1/admin/overview-stats", headers={"Authorization": f"Bearer {tok_admin}"})
        assert admin_ok.status_code == 200
        assert admin_ok.json()["data"]["total_users"] == 3

        # IDOR defense: Student B cannot fetch Student A's unpublished draft problem (404), Author A and Admin can (200)
        idor_blocked = await client.get(
            f"/api/v1/code/problems/{ids['priv_prob']}",
            headers={"Authorization": f"Bearer {tok_b}"},
        )
        assert idor_blocked.status_code == 404

        author_ok = await client.get(
            f"/api/v1/code/problems/{ids['priv_prob']}",
            headers={"Authorization": f"Bearer {tok_a}"},
        )
        assert author_ok.status_code == 200

        admin_prob_ok = await client.get(
            f"/api/v1/code/problems/{ids['priv_prob']}",
            headers={"Authorization": f"Bearer {tok_admin}"},
        )
        assert admin_prob_ok.status_code == 200


@pytest.mark.asyncio
async def test_rate_limit_triggers_429():
    app, _, _ = _setup_test_app()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        # Leaderboard endpoint rate limit is 60/min -> 61st call returns 429
        codes = [(await client.get("/api/v1/platform/leaderboard")).status_code for _ in range(61)]
        assert codes[:60] == [200] * 60
        assert codes[60] == 429

