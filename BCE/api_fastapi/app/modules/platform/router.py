from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import ORJSONResponse

from app.core.config import Settings, get_settings
from app.core.database import DatabaseManager
from app.core.dependencies import (
    AuthenticatedProfile,
    get_current_profile,
    get_db_manager,
    rate_limit,
)
from app.core.logging import request_id_ctx
from app.modules.platform.schemas import (
    DashboardSummaryOut,
    HealthPayload,
    LeaderboardEntryOut,
    ProfileMeOut,
    ReadinessPayload,
)
from app.modules.platform.service import (
    build_health,
    check_readiness,
    fetch_dashboard_summary,
    fetch_public_leaderboard,
)
from app.shared.schemas.base import Envelope

router = APIRouter(tags=["platform"])


@router.get("/health", response_model=Envelope[HealthPayload])
async def health(settings: Settings = Depends(get_settings)) -> Envelope[HealthPayload]:
    return Envelope(data=HealthPayload(**build_health(settings)), requestId=request_id_ctx.get("-"))


@router.get("/health/ready", response_model=Envelope[ReadinessPayload])
async def readiness(db: DatabaseManager = Depends(get_db_manager)) -> ORJSONResponse:
    result = await check_readiness(db)
    code = status.HTTP_200_OK if result.status in {"ready", "degraded"} else status.HTTP_503_SERVICE_UNAVAILABLE
    return ORJSONResponse(
        status_code=code,
        content=Envelope(data=result, requestId=request_id_ctx.get("-")).model_dump(),
    )


@router.get(
    "/platform/leaderboard",
    response_model=Envelope[list[LeaderboardEntryOut]],
    dependencies=[rate_limit("leaderboard", limit=60, window_seconds=60)],
)
async def get_leaderboard(
    limit: int = Query(default=30, ge=1, le=100),
    cursor_xp: int | None = Query(default=None, ge=0),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[list[LeaderboardEntryOut]]:
    entries = await fetch_public_leaderboard(db, limit=limit, cursor_xp=cursor_xp)
    return Envelope(
        data=entries,
        meta={"limit": limit, "count": len(entries)},
        requestId=request_id_ctx.get("-"),
    )


@router.get(
    "/platform/me",
    response_model=Envelope[ProfileMeOut],
    dependencies=[rate_limit("profile_me", limit=60, window_seconds=60)],
)
async def get_my_profile(
    profile: AuthenticatedProfile = Depends(get_current_profile),
) -> Envelope[ProfileMeOut]:
    return Envelope(
        data=ProfileMeOut(
            id=profile.id,
            name=profile.name,
            email=profile.email,
            role=profile.role,
            institution_id=profile.institution_id,
            xp=profile.xp,
            is_super_admin=profile.is_super_admin,
        ),
        requestId=request_id_ctx.get("-"),
    )


@router.get(
    "/platform/dashboard",
    response_model=Envelope[DashboardSummaryOut],
    dependencies=[rate_limit("platform_dashboard", limit=60, window_seconds=60)],
)
async def get_dashboard_summary(
    profile: AuthenticatedProfile = Depends(get_current_profile),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[DashboardSummaryOut]:
    summary = await fetch_dashboard_summary(db, profile)
    return Envelope(data=summary, requestId=request_id_ctx.get("-"))
