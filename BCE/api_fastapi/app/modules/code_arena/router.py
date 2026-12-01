from uuid import UUID
from fastapi import APIRouter, Depends, Query, Request

from app.core.database import DatabaseManager
from app.core.dependencies import (
    AuthenticatedProfile,
    get_current_profile,
    get_db_manager,
    rate_limit,
)
from app.core.logging import request_id_ctx
from app.modules.code_arena.schemas import (
    CodingProblemDetailOut,
    CodingProblemSummaryOut,
    CodingSheetSummaryOut,
    CodingSubmissionOut,
    ExecuteCodeRequest,
)
from app.modules.code_arena.service import (
    get_problem_detail_for_actor,
    list_my_submissions,
    list_problems_for_actor,
    list_public_sheets,
)
from app.shared.schemas.base import Envelope
from app.shared.services.code_runner import execute_remote_sandboxed

router = APIRouter(prefix="/code", tags=["code_arena"])


@router.get(
    "/problems",
    response_model=Envelope[list[CodingProblemSummaryOut]],
    dependencies=[rate_limit("code_problems", limit=90, window_seconds=60)],
)
async def get_coding_problems(
    q: str | None = Query(default=None, max_length=120),
    difficulty: str | None = Query(default=None, max_length=16),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    profile: AuthenticatedProfile = Depends(get_current_profile),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[list[CodingProblemSummaryOut]]:
    problems = await list_problems_for_actor(
        db=db,
        profile=profile,
        query=q,
        difficulty=difficulty,
        limit=limit,
        offset=offset,
    )
    return Envelope(
        data=problems,
        meta={"limit": limit, "offset": offset, "count": len(problems)},
        requestId=request_id_ctx.get("-"),
    )


@router.get(
    "/problems/{problem_id}",
    response_model=Envelope[CodingProblemDetailOut],
    dependencies=[rate_limit("code_problem_detail", limit=90, window_seconds=60)],
)
async def get_coding_problem_detail(
    problem_id: UUID,
    profile: AuthenticatedProfile = Depends(get_current_profile),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[CodingProblemDetailOut]:
    detail = await get_problem_detail_for_actor(db=db, profile=profile, problem_id=problem_id)
    return Envelope(data=detail, requestId=request_id_ctx.get("-"))


@router.get(
    "/sheets",
    response_model=Envelope[list[CodingSheetSummaryOut]],
    dependencies=[rate_limit("code_sheets", limit=90, window_seconds=60)],
)
async def get_public_coding_sheets(
    limit: int = Query(default=30, ge=1, le=100),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[list[CodingSheetSummaryOut]]:
    sheets = await list_public_sheets(db, limit=limit)
    return Envelope(data=sheets, meta={"count": len(sheets)}, requestId=request_id_ctx.get("-"))


@router.get(
    "/submissions",
    response_model=Envelope[list[CodingSubmissionOut]],
    dependencies=[rate_limit("code_submissions", limit=60, window_seconds=60)],
)
async def get_my_coding_submissions(
    problem_id: UUID | None = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
    profile: AuthenticatedProfile = Depends(get_current_profile),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[list[CodingSubmissionOut]]:
    subs = await list_my_submissions(db, profile=profile, problem_id=problem_id, limit=limit)
    return Envelope(data=subs, meta={"count": len(subs)}, requestId=request_id_ctx.get("-"))


@router.post(
    "/execute",
    response_model=Envelope[dict[str, object]],
    dependencies=[rate_limit("code_execute", limit=30, window_seconds=60)],
)
async def execute_code(
    payload: ExecuteCodeRequest,
    request: Request,
    _: AuthenticatedProfile = Depends(get_current_profile),
) -> Envelope[dict[str, object]]:
    result = await execute_remote_sandboxed(
        request.app.state.http_client.client,
        language=payload.language,
        code=payload.code,
        stdin=payload.stdin,
    )
    return Envelope(data=result, requestId=request_id_ctx.get("-"))
