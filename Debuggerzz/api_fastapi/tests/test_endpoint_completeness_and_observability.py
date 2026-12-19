import datetime as dt
import json
import logging
from contextlib import asynccontextmanager
from uuid import UUID, uuid4

import httpx
import jwt
import pytest

from app.core.config import Settings
from app.core.dependencies import clear_profile_cache
from app.main import create_app


class _FakeTx:
    def __init__(self, conn) -> None:
        self._conn = conn

    async def __aenter__(self):
        return self._conn

    async def __aexit__(self, *_):
        return False


class _CompletenessFakeConn:
    def __init__(self, ids: dict[str, UUID], profiles: dict[UUID, dict]) -> None:
        self._ids = ids
        self._profiles = profiles
        self.completed: set[tuple[UUID, UUID]] = set()
        self.workspace: dict[tuple[UUID, str], dict] = {}
        self.audit_rows: list[tuple] = []
        self.raise_on_leaderboard = False

    def transaction(self):
        return _FakeTx(self)

    async def fetchval(self, query: str, *args):
        if query.strip() == "SELECT 1":
            return 1
        return None

    async def execute(self, query: str, *args):
        if "INSERT INTO public.lesson_progress" in query:
            self.completed.add((args[0], args[1]))
        elif "INSERT INTO public.security_audit_logs" in query:
            self.audit_rows.append(args)
        return "OK"

    async def fetchrow(self, query: str, *args):
        if "FROM public.profiles" in query and "WHERE id = $1" in query:
            return self._profiles.get(args[0])
        if "UPDATE public.profiles" in query:
            uid, role, st = args
            row = self._profiles.get(uid)
            if not row:
                return None
            row["role"] = role
            if st is not None:
                row["status"] = st
            return row
        if "COUNT(*)::int FROM public.profiles" in query:
            return {
                "total_users": len(self._profiles),
                "total_courses": 2,
                "published_courses": 1,
                "total_problems": 2,
                "total_submissions": 1,
            }
        if "FROM public.courses" in query and "WHERE id = $1" in query:
            cid = args[0]
            if cid == self._ids["pub_course"]:
                return {
                    "id": cid,
                    "title": "Published FastAPI Course",
                    "description": "Hands-on FastAPI",
                    "difficulty": "BEGINNER",
                    "thumbnail_url": None,
                    "tags": ["fastapi"],
                    "total_xp": 100,
                    "lesson_count": 1,
                    "enrollment_restriction": "any",
                    "created_at": dt.datetime.now(dt.timezone.utc),
                    "is_published": True,
                    "is_deleted": False,
                    "created_by": self._ids["instructor"],
                    "mcq_count": 2,
                }
            if cid == self._ids["draft_course"]:
                return {
                    "id": cid,
                    "title": "Draft Secret Course",
                    "description": "Unpublished",
                    "difficulty": "HARD",
                    "thumbnail_url": None,
                    "tags": [],
                    "total_xp": 50,
                    "lesson_count": 1,
                    "enrollment_restriction": "any",
                    "created_at": dt.datetime.now(dt.timezone.utc),
                    "is_published": False,
                    "is_deleted": False,
                    "created_by": self._ids["instructor"],
                    "mcq_count": 0,
                }
            return None
        if "enrolled_courses" in query:
            return {
                "enrolled_courses": 1,
                "completed_lessons": len(self.completed),
                "unread_notifs": 1,
                "accepted_problems": 1,
            }
        if "FROM public.lessons l" in query:
            lid, cid = args
            if lid == self._ids["lesson"] and cid == self._ids["pub_course"]:
                return {"id": lid, "xp_reward": 25, "is_published": True, "is_deleted": False}
            return None
        if "INSERT INTO public.lesson_progress" in query:
            key = (args[0], args[1])
            if key in self.completed:
                return None
            self.completed.add(key)
            return {"id": uuid4()}
        if "UPDATE public.lesson_progress" in query:
            return None
        if "FROM public.coding_problems p" in query and "WHERE p.id = $1" in query:
            pid = args[0]
            if pid == self._ids["pub_problem"]:
                return {
                    "id": pid,
                    "title": "Two Sum",
                    "slug": "two-sum",
                    "difficulty": "EASY",
                    "tags": ["arrays"],
                    "source_type": "custom",
                    "external_url": None,
                    "time_limit_ms": 2000,
                    "memory_limit_mb": 256,
                    "created_at": dt.datetime.now(dt.timezone.utc),
                    "created_by": self._ids["instructor"],
                    "description": "Find pair",
                    "constraints": "N <= 10^5",
                    "input_format": "nums target",
                    "output_format": "indices",
                    "supported_languages": ["python", "cpp"],
                    "is_published": True,
                    "testcase_count": 2,
                    "submission_count": 1,
                }
            return None
        if "FROM public.player_game_stats" in query:
            return {
                "rps_played": 4,
                "rps_wins": 3,
                "rps_losses": 1,
                "rps_draws": 0,
                "rps_current_streak": 2,
                "rps_best_streak": 2,
                "ttt_played": 2,
                "ttt_wins": 1,
                "ttt_losses": 0,
                "ttt_draws": 1,
                "ttt_current_streak": 1,
                "ttt_best_streak": 1,
            }
        if "INSERT INTO public.game_sessions" in query:
            return {
                "id": uuid4(),
                "game_type": args[0],
                "mode": args[1],
                "difficulty": args[2],
                "target_wins": args[3],
                "host_id": args[4],
                "guest_id": None,
                "status": args[5],
                "winner_id": None,
                "created_at": dt.datetime.now(dt.timezone.utc),
            }
        if "INSERT INTO public.student_workspace_files" in query:
            uid, path, kind, content = args
            rec = {
                "id": uuid4(),
                "path": path,
                "kind": kind,
                "content": content,
                "updated_at": dt.datetime.now(dt.timezone.utc),
            }
            self.workspace[(uid, path)] = rec
            return rec
        if "DELETE FROM public.student_workspace_files" in query:
            rec = self.workspace.pop((args[0], args[1]), None)
            return {"path": rec["path"]} if rec else None
        if "UPDATE public.notifications" in query:
            nid, uid = args
            if nid == self._ids["notif"] and uid == self._ids["student"]:
                return {"id": nid, "is_read": True}
            return None
        return None

    async def fetch(self, query: str, *args):
        if "FROM public.profiles" in query and "role = 'student'" in query:
            if self.raise_on_leaderboard:
                raise RuntimeError("sensitive connection string postgresql://secret:pass@db:5432")
            limit = args[0]
            cursor_xp = args[1]
            items = [
                {
                    "id": self._ids["student"],
                    "name": "Alice Student",
                    "avatar_url": None,
                    "xp": 300,
                    "level": "Intermediate",
                    "streak_days": 5,
                    "total_active_days": 12,
                },
                {
                    "id": self._ids["other"],
                    "name": "Bob Student",
                    "avatar_url": None,
                    "xp": 150,
                    "level": "Beginner",
                    "streak_days": 2,
                    "total_active_days": 7,
                },
            ]
            if cursor_xp is not None:
                items = [x for x in items if x["xp"] < cursor_xp]
            return items[:limit]
        if "FROM public.profiles" in query and "ORDER BY created_at DESC" in query:
            return list(self._profiles.values())
        if "FROM public.courses" in query:
            return [
                {
                    "id": self._ids["pub_course"],
                    "title": "Published FastAPI Course",
                    "description": "Hands-on FastAPI",
                    "difficulty": "BEGINNER",
                    "thumbnail_url": None,
                    "tags": ["fastapi"],
                    "total_xp": 100,
                    "lesson_count": 1,
                    "enrollment_restriction": "any",
                    "created_at": dt.datetime.now(dt.timezone.utc),
                }
            ]
        if "FROM public.lessons" in query:
            return [
                {
                    "id": self._ids["lesson"],
                    "title": "Lesson 1",
                    "xp_reward": 25,
                    "sort_order": 1,
                    "week_number": 1,
                }
            ]
        if "FROM public.coding_problems p" in query:
            return [
                {
                    "id": self._ids["pub_problem"],
                    "title": "Two Sum",
                    "slug": "two-sum",
                    "difficulty": "EASY",
                    "tags": ["arrays"],
                    "source_type": "custom",
                    "external_url": None,
                    "time_limit_ms": 2000,
                    "memory_limit_mb": 256,
                    "created_at": dt.datetime.now(dt.timezone.utc),
                    "created_by": self._ids["instructor"],
                    "testcase_count": 2,
                    "submission_count": 1,
                }
            ]
        if "FROM public.coding_submissions" in query:
            return [
                {
                    "id": uuid4(),
                    "problem_id": self._ids["pub_problem"],
                    "language": "python",
                    "status": "ACCEPTED",
                    "score": 100,
                    "execution_time_ms": 42,
                    "passed_tests": 2,
                    "total_tests": 2,
                    "created_at": dt.datetime.now(dt.timezone.utc),
                }
            ]
        if "FROM public.coding_sheets" in query:
            return [
                {
                    "id": uuid4(),
                    "title": "Public Sheet",
                    "description": "DSA",
                    "slug": "dsa",
                    "sheet_type": "DSA",
                    "enrollment_access": "open",
                    "is_public": True,
                    "created_at": dt.datetime.now(dt.timezone.utc),
                }
            ]
        if "FROM public.coding_sheet_sql_questions" in query:
            return [
                {
                    "id": uuid4(),
                    "sheet_id": uuid4(),
                    "question_number": 1,
                    "type": "query",
                    "section": "SELECT",
                    "difficulty": "easy",
                    "question": "Select all users",
                    "options": '["SELECT *", "SELECT name"]',
                    "basic_concepts": '["SELECT", "FROM"]',
                }
            ]
        if "FROM public.student_workspace_files" in query:
            return [v for (owner, _), v in self.workspace.items() if owner == args[0]]
        if "FROM public.game_sessions" in query:
            return []
        if "FROM public.breaker_leaderboard" in query:
            return [
                {
                    "user_id": self._ids["student"],
                    "name": "Alice Student",
                    "avatar_url": None,
                    "mode": "arcade",
                    "score": 1200,
                    "level": 3,
                    "wave": 5,
                }
            ]
        if "FROM public.notifications" in query:
            if args[0] == self._ids["student"]:
                return [
                    {
                        "id": self._ids["notif"],
                        "type": "course_update",
                        "message": "Due tomorrow",
                        "link": "/courses",
                        "is_read": False,
                        "created_at": dt.datetime.now(dt.timezone.utc),
                    }
                ]
            return []
        if "FROM public.xp_log" in query:
            return []
        return []


class _FakePoolDb:
    def __init__(self, conn) -> None:
        self.pool = self
        self._conn = conn

    def get_size(self) -> int:
        return 2

    @asynccontextmanager
    async def connection(self):
        yield self._conn


def _make_jwt(uid: UUID, email: str, settings: Settings) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    return jwt.encode(
        {
            "sub": str(uid),
            "email": email,
            "aud": "authenticated",
            "iss": settings.supabase_issuer,
            "exp": now + dt.timedelta(minutes=30),
        },
        settings.supabase_jwt_secret,
        algorithm="HS256",
    )


def _build_test_app():
    clear_profile_cache()
    settings = Settings(
        app_env="test",
        NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co",
        SUPABASE_JWT_SECRET="endpoint-completeness-hs256-secret-32chars!",
        SUPER_ADMIN_EMAIL="owner@example.com",
        ENCRYPTION_SECRET="test-enc",
    )
    app = create_app(settings)
    ids = {
        "student": uuid4(),
        "other": uuid4(),
        "instructor": uuid4(),
        "admin": uuid4(),
        "owner": uuid4(),
        "pub_course": uuid4(),
        "draft_course": uuid4(),
        "lesson": uuid4(),
        "pub_problem": uuid4(),
        "notif": uuid4(),
    }
    now = dt.datetime.now(dt.timezone.utc)
    profiles = {
        ids["student"]: {
            "id": ids["student"],
            "email": "student@example.com",
            "name": "Alice",
            "role": "student",
            "status": "active",
            "institution_id": None,
            "xp": 300,
            "created_at": now,
        },
        ids["other"]: {
            "id": ids["other"],
            "email": "bob@example.com",
            "name": "Bob",
            "role": "student",
            "status": "active",
            "institution_id": None,
            "xp": 150,
            "created_at": now,
        },
        ids["instructor"]: {
            "id": ids["instructor"],
            "email": "inst@example.com",
            "name": "Prof",
            "role": "instructor",
            "status": "active",
            "institution_id": None,
            "xp": 400,
            "created_at": now,
        },
        ids["admin"]: {
            "id": ids["admin"],
            "email": "admin@example.com",
            "name": "Admin",
            "role": "admin",
            "status": "active",
            "institution_id": None,
            "xp": 600,
            "created_at": now,
        },
        ids["owner"]: {
            "id": ids["owner"],
            "email": "owner@example.com",
            "name": "Owner",
            "role": "super_admin",
            "status": "active",
            "institution_id": None,
            "xp": 9999,
            "created_at": now,
        },
    }
    conn = _CompletenessFakeConn(ids, profiles)
    app.state.db = _FakePoolDb(conn)

    def _mock_runner(request: httpx.Request) -> httpx.Response:
        if "ce.judge0.com" in str(request.url):
            import base64

            return httpx.Response(
                200,
                json={
                    "status": {"id": 3},
                    "stdout": base64.b64encode(b"ok\n").decode("ascii"),
                    "stderr": None,
                    "compile_output": None,
                },
            )
        return httpx.Response(200, json={"status": "0", "program_output": "ok\n"})

    app.state.http_client._client = httpx.AsyncClient(transport=httpx.MockTransport(_mock_runner))
    return app, settings, conn, ids


@pytest.mark.asyncio
async def test_all_28_endpoints_contracts_auth_and_validation():
    app, settings, conn, ids = _build_test_app()
    tok_student = _make_jwt(ids["student"], "student@example.com", settings)
    tok_inst = _make_jwt(ids["instructor"], "inst@example.com", settings)
    tok_admin = _make_jwt(ids["admin"], "admin@example.com", settings)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        # 1-10: Public & Read endpoints
        assert (await client.get("/api/v1/health")).status_code == 200
        assert (await client.get("/api/v1/health/ready")).json()["data"]["status"] == "ready"
        lb = await client.get("/api/v1/platform/leaderboard?limit=10&cursor_xp=200")
        assert lb.status_code == 200 and len(lb.json()["data"]) == 1
        assert (await client.get("/api/v1/courses/catalog?difficulty=beginner")).status_code == 200
        assert (await client.get(f"/api/v1/courses/{ids['pub_course']}")).status_code == 200
        # Unpublished draft course hidden from anonymous & student (404), visible to instructor/admin (200)
        assert (await client.get(f"/api/v1/courses/{ids['draft_course']}")).status_code == 404
        assert (
            await client.get(
                f"/api/v1/courses/{ids['draft_course']}",
                headers={"Authorization": f"Bearer {tok_student}"},
            )
        ).status_code == 404
        assert (
            await client.get(
                f"/api/v1/courses/{ids['draft_course']}",
                headers={"Authorization": f"Bearer {tok_inst}"},
            )
        ).status_code == 200
        assert (await client.get("/api/v1/code/sheets")).status_code == 200
        assert (await client.get("/api/v1/lab/templates")).status_code == 200
        assert (await client.get("/api/v1/runtimes/capabilities")).status_code == 200
        assert (await client.get("/api/v1/runtimes/templates")).status_code == 200
        glb = await client.get("/api/v1/games/leaderboard?limit=5")
        assert glb.status_code == 200 and glb.json()["data"][0]["score"] == 1200

        # 11-28: Protected endpoints (student / instructor / admin + workspace CRUD + games + notifications)
        assert (await client.get("/api/v1/platform/me", headers={"Authorization": f"Bearer {tok_student}"})).status_code == 200
        assert (
            await client.get("/api/v1/platform/dashboard", headers={"Authorization": f"Bearer {tok_student}"})
        ).status_code == 200
        assert (
            await client.post(
                f"/api/v1/courses/{ids['pub_course']}/lessons/{ids['lesson']}/complete",
                headers={"Authorization": f"Bearer {tok_student}"},
            )
        ).status_code == 200
        assert (
            await client.get("/api/v1/code/problems?q=sum&difficulty=EASY", headers={"Authorization": f"Bearer {tok_student}"})
        ).status_code == 200
        assert (
            await client.get(
                f"/api/v1/code/problems/{ids['pub_problem']}",
                headers={"Authorization": f"Bearer {tok_student}"},
            )
        ).status_code == 200
        assert (
            await client.get("/api/v1/code/submissions", headers={"Authorization": f"Bearer {tok_student}"})
        ).status_code == 200

        # /code/execute blocks server JS and executes Python through pooled HTTPX sandbox
        exec_js = await client.post(
            "/api/v1/code/execute",
            json={"language": "javascript", "code": "console.log(1)"},
            headers={"Authorization": f"Bearer {tok_student}"},
        )
        assert exec_js.status_code == 200
        assert exec_js.json()["data"]["status"] == "UNSUPPORTED_SERVER_RUNTIME"

        exec_py = await client.post(
            "/api/v1/code/execute",
            json={"language": "python", "code": "print('ok')"},
            headers={"Authorization": f"Bearer {tok_student}"},
        )
        assert exec_py.status_code == 200
        assert exec_py.json()["data"]["status"] == "SUCCESS"
        assert exec_py.json()["data"]["stdout"] == "ok\n"

        # Admin routes: instructor denied (403), admin allowed (200)
        assert (
            await client.get("/api/v1/admin/overview-stats", headers={"Authorization": f"Bearer {tok_inst}"})
        ).status_code == 403
        assert (
            await client.get("/api/v1/admin/overview-stats", headers={"Authorization": f"Bearer {tok_admin}"})
        ).status_code == 200
        users_res = await client.get("/api/v1/admin/users?limit=10&offset=0", headers={"Authorization": f"Bearer {tok_admin}"})
        assert users_res.status_code == 200 and len(users_res.json()["data"]) == 5
        role_res = await client.patch(
            f"/api/v1/admin/users/{ids['other']}/role",
            json={"role": "instructor", "status": "active"},
            headers={"Authorization": f"Bearer {tok_admin}"},
        )
        assert role_res.status_code == 200 and len(conn.audit_rows) == 1

        # Lab SQL questions decode JSONB strings into native Python arrays cleanly
        sql_res = await client.get("/api/v1/lab/sql-questions", headers={"Authorization": f"Bearer {tok_student}"})
        assert sql_res.status_code == 200
        assert sql_res.json()["data"][0]["options"] == ["SELECT *", "SELECT name"]
        assert sql_res.json()["data"][0]["basic_concepts"] == ["SELECT", "FROM"]

        # Runtimes workspace CRUD (PUT file + dir -> directory normalization -> GET -> DELETE -> missing 404)
        put_res = await client.put(
            "/api/v1/runtimes/workspace/files",
            json={"path": "src/app.py", "kind": "file", "content": "print(1)"},
            headers={"Authorization": f"Bearer {tok_student}"},
        )
        assert put_res.status_code == 200
        put_dir = await client.put(
            "/api/v1/runtimes/workspace/files",
            json={"path": "src/pkg", "kind": "dir", "content": ""},
            headers={"Authorization": f"Bearer {tok_student}"},
        )
        assert put_dir.status_code == 200 and put_dir.json()["data"]["kind"] == "directory"
        get_ws = await client.get("/api/v1/runtimes/workspace/files", headers={"Authorization": f"Bearer {tok_student}"})
        assert get_ws.status_code == 200 and any(x["path"] == "src/app.py" for x in get_ws.json()["data"])
        del_ws = await client.delete(
            "/api/v1/runtimes/workspace/files?path=src/app.py",
            headers={"Authorization": f"Bearer {tok_student}"},
        )
        assert del_ws.status_code == 200
        del_missing = await client.delete(
            "/api/v1/runtimes/workspace/files?path=src/app.py",
            headers={"Authorization": f"Bearer {tok_student}"},
        )
        assert del_missing.status_code == 404

        # Games stats + bot session uses DB-valid 'playing' status
        gs = await client.get("/api/v1/games/stats", headers={"Authorization": f"Bearer {tok_student}"})
        assert gs.status_code == 200 and gs.json()["data"]["stats"]["rps_wins"] == 3
        gpost = await client.post(
            "/api/v1/games/sessions",
            json={"game_type": "rock_paper_scissors", "mode": "bot", "difficulty": "easy", "target_wins": 3},
            headers={"Authorization": f"Bearer {tok_student}"},
        )
        assert gpost.status_code == 201 and gpost.json()["data"]["status"] == "playing"

        # Notifications list + mark read
        nlist = await client.get(
            "/api/v1/notifications?unread_only=true", headers={"Authorization": f"Bearer {tok_student}"}
        )
        assert nlist.status_code == 200 and len(nlist.json()["data"]) == 1
        npatch = await client.patch(
            f"/api/v1/notifications/{ids['notif']}/read",
            headers={"Authorization": f"Bearer {tok_student}"},
        )
        assert npatch.status_code == 200 and npatch.json()["data"]["is_read"] is True

        # Invalid UUID / query bounds -> 422
        assert (await client.get("/api/v1/courses/not-a-uuid")).status_code == 422
        assert (await client.get("/api/v1/platform/leaderboard?limit=999")).status_code == 422


@pytest.mark.asyncio
async def test_500_preserves_request_id_headers_and_sanitizes_internal_errors(capsys):
    app, _settings, conn, _ids = _build_test_app()
    conn.raise_on_leaderboard = True

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://testserver",
    ) as client:
        res = await client.get(
            "/api/v1/platform/leaderboard",
            headers={
                "X-Request-Id": "req-trace-preserve-500",
                "X-Correlation-Id": "corr-trace-preserve-500",
            },
        )

        assert res.status_code == 500
        body = res.json()
        assert body["error"]["code"] == "INTERNAL_ERROR"
        assert body["requestId"] == "req-trace-preserve-500"
        assert "postgresql://" not in json.dumps(body)
        assert res.headers.get("x-request-id") == "req-trace-preserve-500"
        assert res.headers.get("x-correlation-id") == "corr-trace-preserve-500"
        assert res.headers.get("x-process-time-ms") is not None
        assert res.headers.get("x-content-type-options") == "nosniff"
        assert res.headers.get("x-frame-options") == "DENY"

        # Malformed CRLF/short trace IDs must be replaced with valid UUIDs
        bad_res = await client.get("/api/v1/health", headers={"X-Request-Id": "bad\r\nid"})
        assert bad_res.status_code == 200
        assert UUID(bad_res.headers["x-request-id"])
        assert bad_res.json()["requestId"] == bad_res.headers["x-request-id"]

    # Structured exception log preserves top-level request_id without leaking connection string text
    captured = capsys.readouterr().out
    err_lines = [json.loads(line) for line in captured.splitlines() if "UNHANDLED_EXCEPTION" in line]
    assert err_lines, f"Expected UNHANDLED_EXCEPTION log entry, got: {captured!r}"
    assert err_lines[-1]["request_id"] == "req-trace-preserve-500"
    assert err_lines[-1]["correlation_id"] == "corr-trace-preserve-500"
    assert "postgresql://" not in captured


@pytest.mark.asyncio
async def test_unconfigured_database_degraded_and_fail_closed_behavior():
    clear_profile_cache()
    settings = Settings(app_env="test", DATABASE_URL="")
    app = create_app(settings)
    # Attach a mock httpx client so AsyncClient works cleanly without lifespan network calls
    app.state.http_client._client = httpx.AsyncClient()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        ready = await client.get("/api/v1/health/ready")
        assert ready.status_code == 200
        assert ready.json()["data"]["status"] == "degraded"
        assert ready.json()["data"]["database"] == "unconfigured"
        root_health = await client.get("/health")
        assert root_health.status_code == 200
        assert root_health.json() == {"status": "ok"}
        root_ready = await client.get("/ready")
        assert root_ready.status_code == 503
        assert root_ready.json() == {"status": "unready"}
        assert "database" not in root_ready.json()
        assert (await client.get("/api/v1/platform/leaderboard")).json()["data"] == []
