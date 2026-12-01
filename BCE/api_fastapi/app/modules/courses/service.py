import asyncio
from uuid import UUID
from fastapi import status

from app.core.database import DatabaseManager
from app.core.dependencies import AuthenticatedProfile
from app.core.exceptions import ApiError
from app.modules.courses.schemas import (
    CourseCardOut,
    CourseDetailOut,
    LessonCompleteOut,
    LessonOutlineOut,
)


async def list_published_courses(
    db: DatabaseManager,
    difficulty: str | None = None,
    limit: int = 30,
    offset: int = 0,
) -> list[CourseCardOut]:
    if db.pool is None:
        return []

    sql = """
        SELECT id, title, description, difficulty, thumbnail_url,
               COALESCE(tags, ARRAY[]::text[]) AS tags,
               COALESCE(total_xp, 0) AS total_xp,
               COALESCE(lesson_count, 0) AS lesson_count,
               enrollment_restriction,
               created_at
        FROM public.courses
        WHERE is_published = true
          AND COALESCE(is_deleted, false) = false
          AND ($1::text IS NULL OR LOWER(difficulty) = LOWER($1))
        ORDER BY created_at DESC
        LIMIT $2 OFFSET $3
    """
    async with db.connection() as conn:
        rows = await conn.fetch(sql, difficulty, limit, offset)

    return [
        CourseCardOut(
            id=r["id"],
            title=r["title"],
            description=r["description"],
            difficulty=r["difficulty"],
            thumbnail_url=r["thumbnail_url"],
            tags=list(r["tags"] or []),
            total_xp=int(r["total_xp"] or 0),
            lesson_count=int(r["lesson_count"] or 0),
            enrollment_restriction=r["enrollment_restriction"],
            created_at=r["created_at"],
        )
        for r in rows
    ]


async def get_course_detail(
    db: DatabaseManager,
    course_id: UUID,
    profile: AuthenticatedProfile | None,
) -> CourseDetailOut:
    if db.pool is None:
        raise ApiError(status.HTTP_503_SERVICE_UNAVAILABLE, "DATABASE_UNAVAILABLE", "Database unavailable.")

    async def _course_q():
        async with db.connection() as conn:
            return await conn.fetchrow(
                """
                SELECT id, title, description, difficulty, thumbnail_url,
                       COALESCE(tags, ARRAY[]::text[]) AS tags,
                       COALESCE(total_xp, 0) AS total_xp,
                       COALESCE(lesson_count, 0) AS lesson_count,
                       enrollment_restriction,
                       created_at,
                       is_published,
                       COALESCE(is_deleted, false) AS is_deleted,
                       created_by,
                       (SELECT COUNT(*)::int FROM public.course_mcqs m WHERE m.course_id = courses.id AND m.is_active = true) AS mcq_count
                FROM public.courses
                WHERE id = $1
                """,
                course_id,
            )

    async def _lessons_q():
        async with db.connection() as conn:
            return await conn.fetch(
                """
                SELECT id, title, COALESCE(xp_reward, 0) AS xp_reward,
                       COALESCE(sort_order, 0) AS sort_order, week_number
                FROM public.lessons
                WHERE course_id = $1
                ORDER BY COALESCE(week_number, 1) ASC, COALESCE(sort_order, 0) ASC
                """,
                course_id,
            )

    course, lessons = await asyncio.gather(_course_q(), _lessons_q())
    if not course or course["is_deleted"]:
        raise ApiError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "Course not found.")

    is_privileged = bool(
        profile
        and (
            profile.is_super_admin
            or profile.role in {"admin", "developer", "instructor"}
            or course["created_by"] == profile.id
        )
    )
    if not course["is_published"] and not is_privileged:
        raise ApiError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "Course not found.")

    return CourseDetailOut(
        id=course["id"],
        title=course["title"],
        description=course["description"],
        difficulty=course["difficulty"],
        thumbnail_url=course["thumbnail_url"],
        tags=list(course["tags"] or []),
        total_xp=int(course["total_xp"] or 0),
        lesson_count=int(course["lesson_count"] or 0),
        enrollment_restriction=course["enrollment_restriction"],
        created_at=course["created_at"],
        mcq_count=int(course["mcq_count"] or 0),
        lessons=[
            LessonOutlineOut(
                id=l["id"],
                title=l["title"],
                xp_reward=int(l["xp_reward"] or 0),
                sort_order=int(l["sort_order"] or 0),
                week_number=l["week_number"],
            )
            for l in lessons
        ],
    )


async def complete_lesson_transactional(
    db: DatabaseManager,
    course_id: UUID,
    lesson_id: UUID,
    profile: AuthenticatedProfile,
) -> LessonCompleteOut:
    if db.pool is None:
        raise ApiError(status.HTTP_503_SERVICE_UNAVAILABLE, "DATABASE_UNAVAILABLE", "Database unavailable.")

    async with db.connection() as conn:
        async with conn.transaction():
            lesson = await conn.fetchrow(
                """
                SELECT l.id, COALESCE(l.xp_reward, 10) AS xp_reward, c.is_published, COALESCE(c.is_deleted, false) AS is_deleted
                FROM public.lessons l
                JOIN public.courses c ON c.id = l.course_id
                WHERE l.id = $1 AND l.course_id = $2
                """,
                lesson_id,
                course_id,
            )
            if not lesson or lesson["is_deleted"] or not lesson["is_published"]:
                raise ApiError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "Lesson not found.")

            inserted_or_updated = await conn.fetchrow(
                """
                INSERT INTO public.lesson_progress (user_id, lesson_id, completed, completed_at)
                VALUES ($1, $2, true, NOW())
                ON CONFLICT (user_id, lesson_id) DO NOTHING
                RETURNING id
                """,
                profile.id,
                lesson_id,
            )
            xp_reward = max(0, int(lesson["xp_reward"] or 0))
            if not inserted_or_updated:
                promoted = await conn.fetchrow(
                    """
                    UPDATE public.lesson_progress
                    SET completed = true, completed_at = NOW()
                    WHERE user_id = $1 AND lesson_id = $2 AND COALESCE(completed, false) = false
                    RETURNING id
                    """,
                    profile.id,
                    lesson_id,
                )
                if not promoted:
                    return LessonCompleteOut(
                        lesson_id=lesson_id,
                        completed=True,
                        awarded_xp=0,
                        already_completed=True,
                    )

            if xp_reward > 0:
                await conn.execute("SELECT public.increment_profile_xp($1, $2)", profile.id, xp_reward)
                await conn.execute(
                    """
                    INSERT INTO public.xp_log (user_id, action, xp_amount, source_type, source_id)
                    VALUES ($1, 'LESSON_COMPLETED', $2, 'lesson', $3)
                    """,
                    profile.id,
                    xp_reward,
                    lesson_id,
                )

            return LessonCompleteOut(
                lesson_id=lesson_id,
                completed=True,
                awarded_xp=xp_reward,
                already_completed=False,
            )
