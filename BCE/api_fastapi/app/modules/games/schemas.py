from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, Field

from app.shared.schemas.base import StrictRequestSchema


class GameStatsOut(BaseModel):
    user_id: UUID
    rps_played: int = 0
    rps_wins: int = 0
    rps_losses: int = 0
    rps_draws: int = 0
    rps_current_streak: int = 0
    rps_best_streak: int = 0
    ttt_played: int = 0
    ttt_wins: int = 0
    ttt_losses: int = 0
    ttt_draws: int = 0
    ttt_current_streak: int = 0
    ttt_best_streak: int = 0


class GameSessionOut(BaseModel):
    id: UUID
    game_type: str
    mode: str
    difficulty: str | None
    target_wins: int
    host_id: UUID
    guest_id: UUID | None
    status: str
    winner_id: UUID | None = None
    created_at: datetime | None = None


class CreateGameSessionRequest(StrictRequestSchema):
    game_type: Literal["rock_paper_scissors", "tic_tac_toe"]
    mode: Literal["bot", "friend"] = "bot"
    difficulty: Literal["easy", "medium", "hard"] = "medium"
    target_wins: int = Field(default=3, ge=1, le=7)


class BreakerLeaderEntryOut(BaseModel):
    user_id: UUID
    name: str | None
    avatar_url: str | None
    mode: str
    score: int
    level: int
    wave: int

