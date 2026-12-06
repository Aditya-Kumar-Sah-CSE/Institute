from uuid import UUID
from fastapi import APIRouter, Depends, Query, status

from app.core.database import DatabaseManager
from app.core.dependencies import (
    AuthenticatedProfile,
    get_current_profile,
    get_db_manager,
    rate_limit,
)
from app.core.exceptions import ApiError
from app.core.logging import request_id_ctx
from app.modules.notifications.schemas import NotificationOut
from app.shared.schemas.base import Envelope

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get(
    "",
    response_model=Envelope[list[NotificationOut]],
    dependencies=[rate_limit("notifications_list", limit=60, window_seconds=60)],
)
async def list_my_notifications(
    unread_only: bool = Query(default=False),
    limit: int = Query(default=25, ge=1, le=100),
    profile: AuthenticatedProfile = Depends(get_current_profile),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[list[NotificationOut]]:
    if db.pool is None:
        return Envelope(data=[], meta={"unread_only": unread_only, "count": 0}, requestId=request_id_ctx.get("-"))

    async with db.connection() as conn:
        rows = await conn.fetch(
            """
            SELECT id, type, message, link, COALESCE(is_read, false) AS is_read, created_at
            FROM public.notifications
            WHERE user_id = $1
              AND ($2::boolean = false OR COALESCE(is_read, false) = false)
            ORDER BY created_at DESC
            LIMIT $3
            """,
            profile.id,
            unread_only,
            limit,
        )

    items = [
        NotificationOut(
            id=r["id"],
            type=r["type"],
            message=r["message"],
            link=r["link"],
            is_read=bool(r["is_read"]),
            created_at=r["created_at"],
        )
        for r in rows
    ]
    return Envelope(data=items, meta={"count": len(items)}, requestId=request_id_ctx.get("-"))


@router.patch(
    "/{notification_id}/read",
    response_model=Envelope[dict[str, object]],
    dependencies=[rate_limit("notifications_mark_read", limit=60, window_seconds=60)],
)
async def mark_notification_read(
    notification_id: UUID,
    profile: AuthenticatedProfile = Depends(get_current_profile),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[dict[str, object]]:
    if db.pool is None:
        raise ApiError(status.HTTP_503_SERVICE_UNAVAILABLE, "DATABASE_UNAVAILABLE", "Database unavailable.")

    # Ownership-enforced UPDATE prevents IDOR across user notification IDs
    async with db.connection() as conn:
        updated = await conn.fetchrow(
            """
            UPDATE public.notifications
            SET is_read = true
            WHERE id = $1 AND user_id = $2
            RETURNING id, is_read
            """,
            notification_id,
            profile.id,
        )

    if not updated:
        raise ApiError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "Notification not found.")

    return Envelope(
        data={"id": str(updated["id"]), "is_read": bool(updated["is_read"])},
        requestId=request_id_ctx.get("-"),
    )
