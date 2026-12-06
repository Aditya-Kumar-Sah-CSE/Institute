import asyncio
from datetime import date
import json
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
from app.modules.games.schemas import (
    BreakerLeaderEntryOut,
    CreateGameSessionRequest,
    GameSessionOut,
    GameStatsOut,
)
from app.shared.schemas.base import Envelope

router = APIRouter(prefix="/games", tags=["games"])


@router.get(
    "/stats",
    response_model=Envelope[dict[str, object]],
    dependencies=[rate_limit("games_stats", limit=60, window_seconds=60)],
)
async def get_my_game_stats(
    profile: AuthenticatedProfile = Depends(get_current_profile),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[dict[str, object]]:
    if db.pool is None:
        return Envelope(
            data={"stats": GameStatsOut(user_id=profile.id), "recentMatches": []},
            requestId=request_id_ctx.get("-"),
        )

    async def _stats_q():
        async with db.connection() as conn:
            return await conn.fetchrow(
                "SELECT * FROM public.player_game_stats WHERE user_id = $1",
                profile.id,
            )

    async def _matches_q():
        async with db.connection() as conn:
            return await conn.fetch(
                """
                SELECT id, game_type, mode, difficulty, target_wins, host_id, guest_id, status, winner_id, created_at
                FROM public.game_sessions
                WHERE host_id = $1 OR guest_id = $1
                ORDER BY updated_at DESC
                LIMIT 10
                """,
                profile.id,
            )

    stats_row, matches = await asyncio.gather(_stats_q(), _matches_q())
    stats_out = (
        GameStatsOut(
            user_id=profile.id,
            rps_played=int(stats_row["rps_played"] or 0),
            rps_wins=int(stats_row["rps_wins"] or 0),
            rps_losses=int(stats_row["rps_losses"] or 0),
            rps_draws=int(stats_row["rps_draws"] or 0),
            rps_current_streak=int(stats_row["rps_current_streak"] or 0),
            rps_best_streak=int(stats_row["rps_best_streak"] or 0),
            ttt_played=int(stats_row["ttt_played"] or 0),
            ttt_wins=int(stats_row["ttt_wins"] or 0),
            ttt_losses=int(stats_row["ttt_losses"] or 0),
            ttt_draws=int(stats_row["ttt_draws"] or 0),
            ttt_current_streak=int(stats_row["ttt_current_streak"] or 0),
            ttt_best_streak=int(stats_row["ttt_best_streak"] or 0),
        )
        if stats_row
        else GameStatsOut(user_id=profile.id)
    )
    matches_out = [
        GameSessionOut(
            id=m["id"],
            game_type=m["game_type"],
            mode=m["mode"],
            difficulty=m["difficulty"],
            target_wins=int(m["target_wins"] or 3),
            host_id=m["host_id"],
            guest_id=m["guest_id"],
            status=m["status"],
            winner_id=m["winner_id"],
            created_at=m["created_at"],
        )
        for m in matches
    ]
    return Envelope(
        data={"stats": stats_out, "recentMatches": matches_out},
        requestId=request_id_ctx.get("-"),
    )


@router.get(
    "/leaderboard",
    response_model=Envelope[list[BreakerLeaderEntryOut]],
    dependencies=[rate_limit("games_leaderboard", limit=60, window_seconds=60)],
)
async def get_breaker_leaderboard(
    limit: int = Query(default=20, ge=1, le=50),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[list[BreakerLeaderEntryOut]]:
    if db.pool is None:
        return Envelope(data=[], meta={"count": 0}, requestId=request_id_ctx.get("-"))

    today = date.today()
    async with db.connection() as conn:
        rows = await conn.fetch(
            """
            SELECT b.user_id, p.name, p.avatar_url, b.mode, b.score, b.level, b.wave
            FROM public.breaker_leaderboard b
            JOIN public.public_profiles p ON p.id = b.user_id
            WHERE b.period_date = $1 OR b.period_date IS NULL
            ORDER BY b.score DESC
            LIMIT $2
            """,
            today,
            limit,
        )
    entries = [
        BreakerLeaderEntryOut(
            user_id=r["user_id"],
            name=r["name"],
            avatar_url=r["avatar_url"],
            mode=r["mode"],
            score=int(r["score"] or 0),
            level=int(r["level"] or 1),
            wave=int(r["wave"] or 1),
        )
        for r in rows
    ]
    return Envelope(data=entries, meta={"count": len(entries)}, requestId=request_id_ctx.get("-"))


@router.post(
    "/sessions",
    status_code=status.HTTP_201_CREATED,
    response_model=Envelope[GameSessionOut],
    dependencies=[rate_limit("games_create", limit=20, window_seconds=60)],
)
async def create_game_session(
    payload: CreateGameSessionRequest,
    profile: AuthenticatedProfile = Depends(get_current_profile),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[GameSessionOut]:
    if db.pool is None:
        raise ApiError(status.HTTP_503_SERVICE_UNAVAILABLE, "DATABASE_UNAVAILABLE", "Database unavailable.")

    initial_state = (
        {"board": [None] * 9, "hostWins": 0, "guestWins": 0, "round": 1}
        if payload.game_type == "tic_tac_toe"
        else {"hostWins": 0, "guestWins": 0, "round": 1}
    )
    initial_status = "playing" if payload.mode == "bot" else "waiting"

    async with db.connection() as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO public.game_sessions (
              game_type, mode, difficulty, target_wins, host_id, status, host_ready, state
            )
            VALUES ($1, $2, $3, $4, $5, $6, true, $7::jsonb)
            RETURNING id, game_type, mode, difficulty, target_wins, host_id, guest_id, status, winner_id, created_at
            """,
            payload.game_type,
            payload.mode,
            payload.difficulty,
            payload.target_wins,
            profile.id,
            initial_status,
            json.dumps(initial_state),
        )

    return Envelope(
        data=GameSessionOut(
            id=row["id"],
            game_type=row["game_type"],
            mode=row["mode"],
            difficulty=row["difficulty"],
            target_wins=int(row["target_wins"] or 3),
            host_id=row["host_id"],
            guest_id=row["guest_id"],
            status=row["status"],
            winner_id=row["winner_id"],
            created_at=row["created_at"],
        ),
        requestId=request_id_ctx.get("-"),
    )
