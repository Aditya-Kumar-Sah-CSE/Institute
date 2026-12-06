from datetime import datetime
from typing import Literal
from uuid import UUID
from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import BaseModel

from app.core.config import Settings, get_settings
from app.core.database import DatabaseManager
from app.core.dependencies import (
    AuthenticatedProfile,
    clear_profile_cache,
    get_db_manager,
    normalize_role,
    rate_limit,
    require_admin,
)
from app.core.exceptions import ApiError
from app.core.logging import request_id_ctx
from app.shared.schemas.base import Envelope, StrictRequestSchema
from app.shared.services.audit import record_audit_event


class AdminOverviewStatsOut(BaseModel):
    total_users: int
    total_courses: int
    published_courses: int
    total_problems: int
    total_submissions: int


class AdminUserOut(BaseModel):
    id: UUID
    name: str | None
    email: str | None
    role: str | None
    status: str | None
    xp: int
    created_at: datetime | None


class UpdateUserRoleRequest(StrictRequestSchema):
    role: Literal["student", "instructor", "admin", "developer"]
    status: Literal["active", "pending", "suspended"] | None = None


router = APIRouter(prefix="/admin", tags=["admin"])


@router.get(
    "/overview-stats",
    response_model=Envelope[AdminOverviewStatsOut],
    dependencies=[rate_limit("admin_overview", limit=30, window_seconds=60)],
)
async def get_admin_overview_stats(
    _: AuthenticatedProfile = Depends(require_admin),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[AdminOverviewStatsOut]:
    if db.pool is None:
        return Envelope(
            data=AdminOverviewStatsOut(
                total_users=0,
                total_courses=0,
                published_courses=0,
                total_problems=0,
                total_submissions=0,
            ),
            requestId=request_id_ctx.get("-"),
        )

    async with db.connection() as conn:
        row = await conn.fetchrow(
            """
            SELECT
              (SELECT COUNT(*)::int FROM public.profiles) AS total_users,
              (SELECT COUNT(*)::int FROM public.courses WHERE COALESCE(is_deleted, false) = false) AS total_courses,
              (SELECT COUNT(*)::int FROM public.courses WHERE is_published = true AND COALESCE(is_deleted, false) = false) AS published_courses,
              (SELECT COUNT(*)::int FROM public.coding_problems) AS total_problems,
              (SELECT COUNT(*)::int FROM public.coding_submissions) AS total_submissions
            """
        )

    return Envelope(
        data=AdminOverviewStatsOut(
            total_users=int(row["total_users"]),
            total_courses=int(row["total_courses"]),
            published_courses=int(row["published_courses"]),
            total_problems=int(row["total_problems"]),
            total_submissions=int(row["total_submissions"]),
        ),
        requestId=request_id_ctx.get("-"),
    )


@router.get(
    "/users",
    response_model=Envelope[list[AdminUserOut]],
    dependencies=[rate_limit("admin_users_list", limit=30, window_seconds=60)],
)
async def list_users_for_admin(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _: AuthenticatedProfile = Depends(require_admin),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[list[AdminUserOut]]:
    if db.pool is None:
        return Envelope(data=[], meta={"count": 0}, requestId=request_id_ctx.get("-"))

    async with db.connection() as conn:
        rows = await conn.fetch(
            """
            SELECT id, name, email, role, status, COALESCE(xp, 0) AS xp, created_at
            FROM public.profiles
            ORDER BY created_at DESC
            LIMIT $1 OFFSET $2
            """,
            limit,
            offset,
        )

    users = [
        AdminUserOut(
            id=r["id"],
            name=r["name"],
            email=r["email"],
            role=r["role"],
            status=r["status"],
            xp=int(r["xp"] or 0),
            created_at=r["created_at"],
        )
        for r in rows
    ]
    return Envelope(data=users, meta={"count": len(users), "limit": limit, "offset": offset}, requestId=request_id_ctx.get("-"))


@router.patch(
    "/users/{user_id}/role",
    response_model=Envelope[AdminUserOut],
    dependencies=[rate_limit("admin_users_mutate", limit=15, window_seconds=60)],
)
async def update_user_role(
    user_id: UUID,
    payload: UpdateUserRoleRequest,
    request: Request,
    actor: AuthenticatedProfile = Depends(require_admin),
    db: DatabaseManager = Depends(get_db_manager),
    settings: Settings = Depends(get_settings),
) -> Envelope[AdminUserOut]:
    if db.pool is None:
        raise ApiError(status.HTTP_503_SERVICE_UNAVAILABLE, "DATABASE_UNAVAILABLE", "Database unavailable.")

    async with db.connection() as conn:
        target = await conn.fetchrow(
            "SELECT id, name, email, role, status, COALESCE(xp, 0) AS xp, created_at FROM public.profiles WHERE id = $1",
            user_id,
        )
        if not target:
            raise ApiError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "User not found.")

        target_email = (target["email"] or "").strip().lower()
        owner_email = settings.super_admin_email.strip().lower()
        target_role = normalize_role(target["role"])
        if target_role == "super_admin" or (owner_email and target_email == owner_email):
            raise ApiError(
                status.HTTP_403_FORBIDDEN,
                "FORBIDDEN_SUPER_ADMIN_IMMUTABLE",
                "Only the Platform Owner account cannot be modified.",
            )

        if user_id == actor.id:
            raise ApiError(
                status.HTTP_403_FORBIDDEN,
                "FORBIDDEN_SELF_MUTATION",
                "You cannot modify your own role or account status.",
            )

        if not actor.is_super_admin and (
            target_role in {"admin", "developer"} or payload.role in {"admin", "developer"}
        ):
            raise ApiError(
                status.HTTP_403_FORBIDDEN,
                "FORBIDDEN",
                "Only the Platform Owner can assign or modify admin and developer roles.",
            )

        updated = await conn.fetchrow(
            """
            UPDATE public.profiles
            SET role = $2,
                status = COALESCE($3, status)
            WHERE id = $1
            RETURNING id, name, email, role, status, COALESCE(xp, 0) AS xp, created_at
            """,
            user_id,
            payload.role,
            payload.status,
        )

    clear_profile_cache()
    await record_audit_event(
        db,
        actor_id=actor.id,
        actor_email=actor.email,
        action="USER_ROLE_UPDATED",
        target=str(user_id),
        old_value={"role": target["role"], "status": target["status"]},
        new_value={"role": updated["role"], "status": updated["status"]},
        ip_address=request.client.host if request.client else None,
    )

    return Envelope(
        data=AdminUserOut(
            id=updated["id"],
            name=updated["name"],
            email=updated["email"],
            role=updated["role"],
            status=updated["status"],
            xp=int(updated["xp"] or 0),
            created_at=updated["created_at"],
        ),
        requestId=request_id_ctx.get("-"),
    )
