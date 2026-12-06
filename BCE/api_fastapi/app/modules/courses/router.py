from uuid import UUID
from fastapi import APIRouter, Depends, Query

from app.core.config import Settings, get_settings
from app.core.database import DatabaseManager
from app.core.dependencies import (
    AuthenticatedProfile,
    get_current_profile,
    get_db_manager,
    get_optional_user,
    rate_limit,
)
from app.core.exceptions import ApiError
from app.core.logging import request_id_ctx
from app.modules.courses.schemas import CourseCardOut, CourseDetailOut, LessonCompleteOut
from app.modules.courses.service import (
    complete_lesson_transactional,
    get_course_detail,
    list_published_courses,
)
from app.shared.schemas.base import Envelope

router = APIRouter(prefix="/courses", tags=["courses"])


@router.get(
    "/catalog",
    response_model=Envelope[list[CourseCardOut]],
    dependencies=[rate_limit("courses_catalog", limit=90, window_seconds=60)],
)
async def get_course_catalog(
    difficulty: str | None = Query(default=None, max_length=30),
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[list[CourseCardOut]]:
    courses = await list_published_courses(db, difficulty=difficulty, limit=limit, offset=offset)
    return Envelope(
        data=courses,
        meta={"limit": limit, "offset": offset, "count": len(courses)},
        requestId=request_id_ctx.get("-"),
    )


@router.get(
    "/{course_id}",
    response_model=Envelope[CourseDetailOut],
    dependencies=[rate_limit("courses_detail", limit=90, window_seconds=60)],
)
async def get_course_by_id(
    course_id: UUID,
    user=Depends(get_optional_user),
    db: DatabaseManager = Depends(get_db_manager),
    settings: Settings = Depends(get_settings),
) -> Envelope[CourseDetailOut]:
    profile: AuthenticatedProfile | None = None
    if user is not None:
        try:
            profile = await get_current_profile(user=user, db=db, settings=settings)
        except ApiError:
            profile = None
    detail = await get_course_detail(db, course_id=course_id, profile=profile)
    return Envelope(data=detail, requestId=request_id_ctx.get("-"))


@router.post(
    "/{course_id}/lessons/{lesson_id}/complete",
    response_model=Envelope[LessonCompleteOut],
    dependencies=[rate_limit("lesson_complete", limit=30, window_seconds=60)],
)
async def mark_lesson_complete(
    course_id: UUID,
    lesson_id: UUID,
    profile: AuthenticatedProfile = Depends(get_current_profile),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[LessonCompleteOut]:
    result = await complete_lesson_transactional(db, course_id, lesson_id, profile)
    return Envelope(data=result, requestId=request_id_ctx.get("-"))
