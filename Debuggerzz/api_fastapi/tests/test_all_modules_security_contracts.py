import datetime as dt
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


class _MultiModuleFakeConn:
    def __init__(self, profiles: dict[UUID, dict], notif_owner: UUID, notif_id: UUID, lesson_id: UUID, course_id: UUID):
        self._profiles = profiles
        self._notif_owner = notif_owner
        self._notif_id = notif_id
        self._lesson_id = lesson_id
        self._course_id = course_id
        self.completed_lessons: set[tuple[UUID, UUID]] = set()
        self.workspace_files: dict[tuple[UUID, str], dict] = {}
        self.audit_inserts: list[tuple] = []

    def transaction(self):
        return _FakeTx(self)

    async def execute(self, query: str, *args):
        if "INSERT INTO public.lesson_progress" in query:
            self.completed_lessons.add((args[0], args[1]))
        elif "INSERT INTO public.security_audit_logs" in query:
            self.audit_inserts.append(args)
        return "OK"

    async def fetchrow(self, query: str, *args):
        if "FROM public.profiles" in query and "WHERE id = $1" in query:
            return self._profiles.get(args[0])
        if "UPDATE public.profiles" in query:
            uid, role, st = args
            prof = self._profiles.get(uid)
            if not prof:
                return None
            prof["role"] = role
            if st is not None:
                prof["status"] = st
            return prof
        if "SELECT" in query and "enrolled_courses" in query:
            return {
                "enrolled_courses": 2,
                "completed_lessons": len(self.completed_lessons),
                "unread_notifs": 1,
                "accepted_problems": 4,
            }
        if "FROM public.lessons l" in query:
            if args[0] == self._lesson_id and args[1] == self._course_id:
                return {"id": self._lesson_id, "xp_reward": 30, "is_published": True, "is_deleted": False}
            return None
        if "INSERT INTO public.lesson_progress" in query:
            key = (args[0], args[1])
            if key in self.completed_lessons:
                return None
            self.completed_lessons.add(key)
            return {"id": uuid4()}
        if "UPDATE public.lesson_progress" in query:
            return None
        if "UPDATE public.notifications" in query:
            nid, uid = args
            if nid == self._notif_id and uid == self._notif_owner:
                return {"id": nid, "is_read": True}
            return None
        if "INSERT INTO public.student_workspace_files" in query:
            uid, path, kind, content = args
            rec = {
                "id": uuid4(),
                "path": path,
                "kind": kind,
                "content": content,
                "updated_at": dt.datetime.now(dt.timezone.utc),
            }
            self.workspace_files[(uid, path)] = rec
            return rec
        if "DELETE FROM public.student_workspace_files" in query:
            uid, path = args
            rec = self.workspace_files.pop((uid, path), None)
            return {"path": rec["path"]} if rec else None
        if "FROM public.player_game_stats" in query:
            return None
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
        return None

    async def fetch(self, query: str, *args):
        if "FROM public.xp_log" in query:
            return []
        if "FROM public.notifications" in query:
            uid = args[0]
            if uid == self._notif_owner:
                return [
                    {
                        "id": self._notif_id,
                        "type": "course",
                        "message": "Welcome to FastAPI!",
                        "link": "/courses",
                        "is_read": False,
                        "created_at": dt.datetime.now(dt.timezone.utc),
                    }
                ]
            return []
        if "FROM public.coding_sheets" in query:
            return [
                {
                    "id": uuid4(),
                    "title": "Public SQL Sheet",
                    "description": "Practice",
                    "slug": "public-sql",
                    "sheet_type": "SQL",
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
                    "section": "JOIN",
                    "difficulty": "easy",
                    "question": "List department names",
                    "options": None,
                    "basic_concepts": ["SELECT"],
                }
            ]
        if "FROM public.student_workspace_files" in query:
            uid = args[0]
            return [v for (owner, _), v in self.workspace_files.items() if owner == uid]
        return []


class _MultiFakeDb:
    def __init__(self, conn) -> None:
        self.pool = object()
        self._conn = conn

    @asynccontextmanager
    async def connection(self):
        yield self._conn


def _issue_jwt(uid: UUID, email: str, settings: Settings) -> str:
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


def _make_fixture():
    clear_profile_cache()
    settings = Settings(
        app_env="test",
        NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co",
        SUPABASE_JWT_SECRET="unit-test-hs256-secret-32-chars-min!!",
        SUPER_ADMIN_EMAIL="owner@example.com",
        ENCRYPTION_SECRET="test-enc",
    )
    app = create_app(settings)

    u_student = uuid4()
    u_other = uuid4()
    u_admin = uuid4()
    u_owner = uuid4()
    u_root = uuid4()
    notif_id = uuid4()
    lesson_id = uuid4()
    course_id = uuid4()

    profiles = {
        u_student: {
            "id": u_student,
            "email": "student1@example.com",
            "name": "Student 1",
            "role": "student",
            "status": "active",
            "institution_id": None,
            "xp": 100,
            "created_at": dt.datetime.now(dt.timezone.utc),
        },
        u_other: {
            "id": u_other,
            "email": "student2@example.com",
            "name": "Student 2",
            "role": "student",
            "status": "active",
            "institution_id": None,
            "xp": 50,
            "created_at": dt.datetime.now(dt.timezone.utc),
        },
        u_admin: {
            "id": u_admin,
            "email": "admin@example.com",
            "name": "Admin",
            "role": "admin",
            "status": "active",
            "institution_id": None,
            "xp": 500,
            "created_at": dt.datetime.now(dt.timezone.utc),
        },
        u_owner: {
            "id": u_owner,
            "email": "owner@example.com",
            "name": "Owner",
            "role": "super_admin",
            "status": "active",
            "institution_id": None,
            "xp": 9999,
            "created_at": dt.datetime.now(dt.timezone.utc),
        },
        u_root: {
            "id": u_root,
            "email": "root-alias@example.com",
            "name": "Root Admin",
            "role": "Root_Admin",
            "status": "active",
            "institution_id": None,
            "xp": 9000,
            "created_at": dt.datetime.now(dt.timezone.utc),
        },
    }
    conn = _MultiModuleFakeConn(profiles, u_student, notif_id, lesson_id, course_id)
    app.state.db = _MultiFakeDb(conn)
    return app, settings, conn, {
        "student": u_student,
        "other": u_other,
        "admin": u_admin,
        "owner": u_owner,
        "root": u_root,
        "notif_id": notif_id,
        "lesson_id": lesson_id,
        "course_id": course_id,
    }


@pytest.mark.asyncio
async def test_dashboard_courses_notifications_and_lab_contracts():
    app, settings, _conn, ids = _make_fixture()
    tok_s1 = _issue_jwt(ids["student"], "student1@example.com", settings)
    tok_s2 = _issue_jwt(ids["other"], "student2@example.com", settings)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        # Parallel dashboard summary
        dash = await client.get("/api/v1/platform/dashboard", headers={"Authorization": f"Bearer {tok_s1}"})
        assert dash.status_code == 200
        assert dash.json()["data"]["enrolled_courses_count"] == 2

        # Notification IDOR: student2 cannot mark student1's notification read
        idor_notif = await client.patch(
            f"/api/v1/notifications/{ids['notif_id']}/read",
            headers={"Authorization": f"Bearer {tok_s2}"},
        )
        assert idor_notif.status_code == 404

        ok_notif = await client.patch(
            f"/api/v1/notifications/{ids['notif_id']}/read",
            headers={"Authorization": f"Bearer {tok_s1}"},
        )
        assert ok_notif.status_code == 200

        # Transactional lesson completion idempotency
        first_done = await client.post(
            f"/api/v1/courses/{ids['course_id']}/lessons/{ids['lesson_id']}/complete",
            headers={"Authorization": f"Bearer {tok_s1}"},
        )
        assert first_done.status_code == 200
        assert first_done.json()["data"]["awarded_xp"] == 30
        assert first_done.json()["data"]["already_completed"] is False

        repeat_done = await client.post(
            f"/api/v1/courses/{ids['course_id']}/lessons/{ids['lesson_id']}/complete",
            headers={"Authorization": f"Bearer {tok_s1}"},
        )
        assert repeat_done.status_code == 200
        assert repeat_done.json()["data"]["awarded_xp"] == 0
        assert repeat_done.json()["data"]["already_completed"] is True

        # SQL questions never expose solution_sql or correct_answer
        sql_res = await client.get("/api/v1/lab/sql-questions", headers={"Authorization": f"Bearer {tok_s1}"})
        assert sql_res.status_code == 200
        assert "solution_sql" not in sql_res.json()["data"][0]
        assert "correct_answer" not in sql_res.json()["data"][0]

        # Public sheets never expose enrollment_passcode
        sheets_res = await client.get("/api/v1/code/sheets")
        assert sheets_res.status_code == 200
        assert "enrollment_passcode" not in sheets_res.json()["data"][0]


@pytest.mark.asyncio
async def test_runtimes_path_traversal_and_strict_games_and_admin_immutability():
    app, settings, conn, ids = _make_fixture()
    tok_s1 = _issue_jwt(ids["student"], "student1@example.com", settings)
    tok_admin = _issue_jwt(ids["admin"], "admin@example.com", settings)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        # Path traversal defense on workspace file writes
        bad_path = await client.put(
            "/api/v1/runtimes/workspace/files",
            json={"path": "../../etc/passwd", "kind": "file", "content": "x"},
            headers={"Authorization": f"Bearer {tok_s1}"},
        )
        assert bad_path.status_code == 400

        ok_file = await client.put(
            "/api/v1/runtimes/workspace/files",
            json={"path": "api/main.py", "kind": "file", "content": "print('ok')"},
            headers={"Authorization": f"Bearer {tok_s1}"},
        )
        assert ok_file.status_code == 200
        assert ok_file.json()["data"]["path"] == "api/main.py"

        # Strict schema rejects host_id spoofing attempt via ConfigDict(extra='forbid')
        spoof_game = await client.post(
            "/api/v1/games/sessions",
            json={"game_type": "tic_tac_toe", "mode": "bot", "host_id": str(ids["other"])},
            headers={"Authorization": f"Bearer {tok_s1}"},
        )
        assert spoof_game.status_code == 422

        ok_game = await client.post(
            "/api/v1/games/sessions",
            json={"game_type": "tic_tac_toe", "mode": "bot", "difficulty": "hard", "target_wins": 3},
            headers={"Authorization": f"Bearer {tok_s1}"},
        )
        assert ok_game.status_code == 201
        assert ok_game.json()["data"]["host_id"] == str(ids["student"])

        # Admin cannot escalate user to super_admin (422 strict enum) & cannot mutate platform owner / root_admin alias (403)
        owner_demote = await client.patch(
            f"/api/v1/admin/users/{ids['owner']}/role",
            json={"role": "student"},
            headers={"Authorization": f"Bearer {tok_admin}"},
        )
        assert owner_demote.status_code == 403
        assert owner_demote.json()["error"]["code"] == "FORBIDDEN_SUPER_ADMIN_IMMUTABLE"

        root_demote = await client.patch(
            f"/api/v1/admin/users/{ids['root']}/role",
            json={"role": "student"},
            headers={"Authorization": f"Bearer {tok_admin}"},
        )
        assert root_demote.status_code == 403
        assert root_demote.json()["error"]["code"] == "FORBIDDEN_SUPER_ADMIN_IMMUTABLE"

        # Admin updates normal student role and audit log records it
        promote = await client.patch(
            f"/api/v1/admin/users/{ids['other']}/role",
            json={"role": "instructor", "status": "active"},
            headers={"Authorization": f"Bearer {tok_admin}"},
        )
        assert promote.status_code == 200
        assert promote.json()["data"]["role"] == "instructor"
        assert len(conn.audit_inserts) == 1

        # Regular admin cannot escalate to developer/admin or mutate self
        dev_escalate = await client.patch(
            f"/api/v1/admin/users/{ids['other']}/role",
            json={"role": "developer"},
            headers={"Authorization": f"Bearer {tok_admin}"},
        )
        assert dev_escalate.status_code == 403
        assert dev_escalate.json()["error"]["code"] == "FORBIDDEN"

        self_mutate = await client.patch(
            f"/api/v1/admin/users/{ids['admin']}/role",
            json={"role": "student"},
            headers={"Authorization": f"Bearer {tok_admin}"},
        )
        assert self_mutate.status_code == 403
        assert self_mutate.json()["error"]["code"] == "FORBIDDEN_SELF_MUTATION"

        # Public routes tolerate stale/invalid bearer tokens instead of failing with 401
        stale_catalog = await client.get(
            "/api/v1/courses/catalog",
            headers={"Authorization": "Bearer invalid.jwt.token"},
        )
        assert stale_catalog.status_code == 200

        # Protected routes still strictly reject stale/invalid tokens
        stale_me = await client.get(
            "/api/v1/platform/me",
            headers={"Authorization": "Bearer invalid.jwt.token"},
        )
        assert stale_me.status_code == 401
        assert stale_me.json()["error"]["code"] == "INVALID_TOKEN"

