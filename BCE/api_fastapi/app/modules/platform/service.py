import asyncio
import time
from app.core.config import Settings
from app.core.database import DatabaseManager
from app.core.dependencies import AuthenticatedProfile
from app.modules.platform.schemas import (
    DashboardSummaryOut,
    LeaderboardEntryOut,
    ProfileMeOut,
    ReadinessPayload,
    RecentXpOut,
)


async def check_readiness(db: DatabaseManager) -> ReadinessPayload:
    if db.pool is None:
        return ReadinessPayload(status="degraded", database="unconfigured", latency_ms=None, pool_size=0)

    t0 = time.perf_counter()
    try:
        async with db.connection() as conn:
            await conn.fetchval("SELECT 1")
        ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return ReadinessPayload(
            status="ready",
            database="connected",
            latency_ms=ms,
            pool_size=db.pool.get_size(),
        )
    except Exception:
        return ReadinessPayload(status="unready", database="error", latency_ms=None, pool_size=0)


async def fetch_public_leaderboard(
    db: DatabaseManager,
    limit: int = 30,
    cursor_xp: int | None = None,
) -> list[LeaderboardEntryOut]:
    if db.pool is None:
        return []

    sql = """
        SELECT id, name, avatar_url, COALESCE(xp, 0) AS xp, level,
               COALESCE(streak_days, 0) AS streak_days,
               COALESCE(total_active_days, 0) AS total_active_days
        FROM public.profiles
        WHERE role = 'student'
          AND COALESCE(is_verified, true) = true
          AND ($2::int IS NULL OR COALESCE(xp, 0) < $2)
        ORDER BY COALESCE(xp, 0) DESC, created_at ASC
        LIMIT $1
    """
    async with db.connection() as conn:
        rows = await conn.fetch(sql, limit, cursor_xp)
    return [
        LeaderboardEntryOut(
            id=r["id"],
            name=r["name"],
            avatar_url=r["avatar_url"],
            xp=int(r["xp"] or 0),
            level=r["level"],
            streak_days=int(r["streak_days"] or 0),
            total_active_days=int(r["total_active_days"] or 0),
        )
        for r in rows
    ]


async def fetch_dashboard_summary(
    db: DatabaseManager,
    profile: AuthenticatedProfile,
) -> DashboardSummaryOut:
    profile_out = ProfileMeOut(
        id=profile.id,
        name=profile.name,
        email=profile.email,
        role=profile.role,
        institution_id=profile.institution_id,
        xp=profile.xp,
        is_super_admin=profile.is_super_admin,
    )
    if db.pool is None:
        return DashboardSummaryOut(
            profile=profile_out,
            enrolled_courses_count=0,
            completed_lessons_count=0,
            unread_notifications_count=0,
            accepted_coding_problems_count=0,
            recent_xp=[],
        )

    async def _counts():
        async with db.connection() as conn:
            return await conn.fetchrow(
                """
                SELECT
                  (SELECT COUNT(*)::int FROM public.enrollments WHERE user_id = $1) AS enrolled_courses,
                  (SELECT COUNT(*)::int FROM public.lesson_progress WHERE user_id = $1 AND completed = true) AS completed_lessons,
                  (SELECT COUNT(*)::int FROM public.notifications WHERE user_id = $1 AND COALESCE(is_read, false) = false) AS unread_notifs,
                  (SELECT COUNT(DISTINCT problem_id)::int FROM public.coding_submissions WHERE student_id = $1 AND status = 'ACCEPTED') AS accepted_problems
                """,
                profile.id,
            )

    async def _recent_xp():
        async with db.connection() as conn:
            return await conn.fetch(
                """
                SELECT id, action, xp_amount, source_type, created_at
                FROM public.xp_log
                WHERE user_id = $1
                ORDER BY created_at DESC
                LIMIT 10
                """,
                profile.id,
            )

    counts_row, xp_rows = await asyncio.gather(_counts(), _recent_xp())
    return DashboardSummaryOut(
        profile=profile_out,
        enrolled_courses_count=int(counts_row["enrolled_courses"] or 0),
        completed_lessons_count=int(counts_row["completed_lessons"] or 0),
        unread_notifications_count=int(counts_row["unread_notifs"] or 0),
        accepted_coding_problems_count=int(counts_row["accepted_problems"] or 0),
        recent_xp=[
            RecentXpOut(
                id=r["id"],
                action=r["action"],
                xp_amount=int(r["xp_amount"] or 0),
                source_type=r["source_type"],
                created_at=r["created_at"],
            )
            for r in xp_rows
        ],
    )


def build_health(settings: Settings) -> dict[str, str]:
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.api_version,
        "environment": settings.app_env,
    }
