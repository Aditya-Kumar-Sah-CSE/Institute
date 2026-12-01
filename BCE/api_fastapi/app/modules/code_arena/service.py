from uuid import UUID
from fastapi import status

from app.core.database import DatabaseManager
from app.core.dependencies import AuthenticatedProfile
from app.core.exceptions import ApiError
from app.modules.code_arena.schemas import (
    CodingProblemDetailOut,
    CodingProblemSummaryOut,
    CodingSheetSummaryOut,
    CodingSubmissionOut,
)


async def list_problems_for_actor(
    db: DatabaseManager,
    profile: AuthenticatedProfile,
    query: str | None = None,
    difficulty: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[CodingProblemSummaryOut]:
    if db.pool is None:
        return []

    only_owner_id = profile.id if profile.role == "instructor" else None
    diff_norm = difficulty.upper() if difficulty and difficulty.upper() in {"EASY", "MEDIUM", "HARD"} else None
    q_pattern = f"%{query.strip()}%" if query and query.strip() else None

    sql = """
        SELECT p.id, p.title, p.slug, p.difficulty,
               COALESCE(p.tags, ARRAY[]::text[]) AS tags,
               p.source_type, p.external_url, p.time_limit_ms, p.memory_limit_mb,
               p.created_at, p.created_by,
               (SELECT COUNT(*)::int FROM public.coding_problem_test_cases tc WHERE tc.problem_id = p.id) AS testcase_count,
               (SELECT COUNT(*)::int FROM public.coding_submissions cs WHERE cs.problem_id = p.id) AS submission_count
        FROM public.coding_problems p
        WHERE (p.is_published = true OR p.created_by = $5 OR $6 = true)
          AND ($1::uuid IS NULL OR p.created_by = $1)
          AND ($2::text IS NULL OR UPPER(p.difficulty) = $2)
          AND ($3::text IS NULL OR p.title ILIKE $3)
        ORDER BY p.created_at DESC
        LIMIT $4 OFFSET $7
    """
    is_privileged = profile.is_super_admin or profile.role in {"admin", "developer"}
    async with db.connection() as conn:
        rows = await conn.fetch(sql, only_owner_id, diff_norm, q_pattern, limit, profile.id, is_privileged, offset)

    return [
        CodingProblemSummaryOut(
            id=r["id"],
            title=r["title"],
            slug=r["slug"],
            difficulty=r["difficulty"],
            tags=list(r["tags"] or []),
            source_type=r["source_type"],
            external_url=r["external_url"],
            time_limit_ms=r["time_limit_ms"],
            memory_limit_mb=r["memory_limit_mb"],
            created_at=r["created_at"],
            created_by=r["created_by"],
            testcase_count=int(r["testcase_count"] or 0),
            submission_count=int(r["submission_count"] or 0),
        )
        for r in rows
    ]


async def get_problem_detail_for_actor(
    db: DatabaseManager,
    profile: AuthenticatedProfile,
    problem_id: UUID,
) -> CodingProblemDetailOut:
    if db.pool is None:
        raise ApiError(status.HTTP_503_SERVICE_UNAVAILABLE, "DATABASE_UNAVAILABLE", "Database unavailable.")

    async with db.connection() as conn:
        row = await conn.fetchrow(
            """
            SELECT p.id, p.title, p.slug, p.difficulty,
                   COALESCE(p.tags, ARRAY[]::text[]) AS tags,
                   p.source_type, p.external_url, p.time_limit_ms, p.memory_limit_mb,
                   p.created_at, p.created_by, p.description, p.constraints,
                   p.input_format, p.output_format,
                   COALESCE(p.supported_languages, ARRAY[]::text[]) AS supported_languages,
                   COALESCE(p.is_published, false) AS is_published
            FROM public.coding_problems p
            WHERE p.id = $1
            """,
            problem_id,
        )

    if not row:
        raise ApiError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "Problem not found.")

    is_privileged = profile.is_super_admin or profile.role in {"admin", "developer"}
    if not row["is_published"] and row["created_by"] != profile.id and not is_privileged:
        raise ApiError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "Problem not found.")

    return CodingProblemDetailOut(
        id=row["id"],
        title=row["title"],
        slug=row["slug"],
        difficulty=row["difficulty"],
        tags=list(row["tags"] or []),
        source_type=row["source_type"],
        external_url=row["external_url"],
        time_limit_ms=row["time_limit_ms"],
        memory_limit_mb=row["memory_limit_mb"],
        created_at=row["created_at"],
        created_by=row["created_by"],
        description=row["description"],
        constraints=row["constraints"],
        input_format=row["input_format"],
        output_format=row["output_format"],
        supported_languages=list(row["supported_languages"] or []),
        is_published=bool(row["is_published"]),
    )


async def list_public_sheets(db: DatabaseManager, limit: int = 30) -> list[CodingSheetSummaryOut]:
    if db.pool is None:
        return []
    # Excludes enrollment_passcode explicitly!
    async with db.connection() as conn:
        rows = await conn.fetch(
            """
            SELECT id, title, description, slug, sheet_type, enrollment_access, COALESCE(is_public, false) AS is_public, created_at
            FROM public.coding_sheets
            WHERE COALESCE(is_public, false) = true
            ORDER BY created_at DESC
            LIMIT $1
            """,
            limit,
        )
    return [
        CodingSheetSummaryOut(
            id=r["id"],
            title=r["title"],
            description=r["description"],
            slug=r["slug"],
            sheet_type=r["sheet_type"],
            enrollment_access=r["enrollment_access"],
            is_public=bool(r["is_public"]),
            created_at=r["created_at"],
        )
        for r in rows
    ]


async def list_my_submissions(
    db: DatabaseManager,
    profile: AuthenticatedProfile,
    problem_id: UUID | None = None,
    limit: int = 30,
) -> list[CodingSubmissionOut]:
    if db.pool is None:
        return []
    async with db.connection() as conn:
        rows = await conn.fetch(
            """
            SELECT id, problem_id, language, status, score, execution_time_ms,
                   passed_tests, total_tests, created_at
            FROM public.coding_submissions
            WHERE student_id = $1
              AND ($2::uuid IS NULL OR problem_id = $2)
            ORDER BY created_at DESC
            LIMIT $3
            """,
            profile.id,
            problem_id,
            limit,
        )
    return [
        CodingSubmissionOut(
            id=r["id"],
            problem_id=r["problem_id"],
            language=r["language"],
            status=r["status"],
            score=r["score"],
            execution_time_ms=r["execution_time_ms"],
            passed_tests=r["passed_tests"],
            total_tests=r["total_tests"],
            created_at=r["created_at"],
        )
        for r in rows
    ]
