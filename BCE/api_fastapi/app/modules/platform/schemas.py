from datetime import datetime
from uuid import UUID
from pydantic import BaseModel


class HealthPayload(BaseModel):
    status: str
    service: str
    version: str
    environment: str


class ReadinessPayload(BaseModel):
    status: str
    database: str
    latency_ms: float | None = None
    pool_size: int | None = None


class LeaderboardEntryOut(BaseModel):
    id: UUID
    name: str | None
    avatar_url: str | None
    xp: int
    level: str | None
    streak_days: int | None = None
    total_active_days: int | None = None


class ProfileMeOut(BaseModel):
    id: UUID
    name: str | None
    email: str | None
    role: str
    institution_id: UUID | None
    xp: int
    is_super_admin: bool


class RecentXpOut(BaseModel):
    id: UUID
    action: str | None
    xp_amount: int
    source_type: str | None
    created_at: datetime | None


class DashboardSummaryOut(BaseModel):
    profile: ProfileMeOut
    enrolled_courses_count: int
    completed_lessons_count: int
    unread_notifications_count: int
    accepted_coding_problems_count: int
    recent_xp: list[RecentXpOut]
