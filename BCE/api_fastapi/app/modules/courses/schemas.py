from datetime import datetime
from uuid import UUID
from pydantic import BaseModel


class CourseCardOut(BaseModel):
    id: UUID
    title: str
    description: str | None
    difficulty: str | None
    thumbnail_url: str | None
    tags: list[str]
    total_xp: int
    lesson_count: int
    enrollment_restriction: str | None
    created_at: datetime | None


class LessonOutlineOut(BaseModel):
    id: UUID
    title: str
    xp_reward: int
    sort_order: int
    week_number: int | None


class CourseDetailOut(CourseCardOut):
    mcq_count: int = 0
    lessons: list[LessonOutlineOut] = []


class LessonCompleteOut(BaseModel):
    lesson_id: UUID
    completed: bool
    awarded_xp: int
    already_completed: bool
