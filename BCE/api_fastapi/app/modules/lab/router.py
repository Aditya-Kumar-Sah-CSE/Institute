import json
from uuid import UUID
from fastapi import APIRouter, Depends, Query

from app.core.database import DatabaseManager
from app.core.dependencies import (
    AuthenticatedProfile,
    get_current_profile,
    get_db_manager,
    rate_limit,
)
from app.core.logging import request_id_ctx
from app.modules.lab.schemas import LabTemplateOut, SqlQuestionOut
from app.shared.schemas.base import Envelope


def _decode_json_field(value: object) -> object:
    if isinstance(value, str):
        stripped = value.strip()
        if stripped.startswith(("{", "[")):
            try:
                return json.loads(stripped)
            except json.JSONDecodeError:
                return value
    return value

router = APIRouter(prefix="/lab", tags=["lab"])

LAB_TEMPLATES: list[LabTemplateOut] = [
    LabTemplateOut(
        id="sql-employees-join",
        kind="sql",
        title="SQL JOIN & Aggregation Starter",
        description="Explore departments and salary aggregations inside the SQL sandbox.",
        starter="SELECT d.name AS department, COUNT(e.id) AS headcount, AVG(e.salary) AS avg_salary\nFROM departments d\nLEFT JOIN employees e ON e.department_id = d.id\nGROUP BY d.name\nORDER BY avg_salary DESC;",
    ),
    LabTemplateOut(
        id="latex-ieee-article",
        kind="latex",
        title="IEEE Research Formula & Equation Sheet",
        description="Render multi-line align equations and matrices via KaTeX preview + PDF export.",
        starter="\\begin{align}\n  \\mathcal{L}(\\theta) &= -\\sum_{i=1}^{N} y_i \\log(\\hat{y}_i) \\\\\n  \\nabla_\\theta J(\\theta) &= \\frac{1}{m} X^T (X\\theta - y)\n\\end{align}",
    ),
]


@router.get(
    "/templates",
    response_model=Envelope[list[LabTemplateOut]],
    dependencies=[rate_limit("lab_templates", limit=60, window_seconds=60)],
)
async def get_lab_templates() -> Envelope[list[LabTemplateOut]]:
    return Envelope(data=LAB_TEMPLATES, requestId=request_id_ctx.get("-"))


@router.get(
    "/sql-questions",
    response_model=Envelope[list[SqlQuestionOut]],
    dependencies=[rate_limit("lab_sql_questions", limit=60, window_seconds=60)],
)
async def get_sql_questions(
    sheet_id: UUID | None = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _: AuthenticatedProfile = Depends(get_current_profile),
    db: DatabaseManager = Depends(get_db_manager),
) -> Envelope[list[SqlQuestionOut]]:
    if db.pool is None:
        return Envelope(data=[], meta={"count": 0}, requestId=request_id_ctx.get("-"))

    # Intentionally excludes correct_option / correct_answer / solution_sql from API payload
    async with db.connection() as conn:
        rows = await conn.fetch(
            """
            SELECT id, sheet_id, question_number, type, section, difficulty, question, options, basic_concepts
            FROM public.coding_sheet_sql_questions
            WHERE ($1::uuid IS NULL OR sheet_id = $1)
            ORDER BY question_number ASC
            LIMIT $2 OFFSET $3
            """,
            sheet_id,
            limit,
            offset,
        )

    items = [
        SqlQuestionOut(
            id=r["id"],
            sheet_id=r["sheet_id"],
            question_number=int(r["question_number"]),
            type=r["type"],
            section=r["section"],
            difficulty=r["difficulty"],
            question=r["question"],
            options=_decode_json_field(r["options"]),
            basic_concepts=_decode_json_field(r["basic_concepts"]),
        )
        for r in rows
    ]
    return Envelope(data=items, meta={"count": len(items)}, requestId=request_id_ctx.get("-"))
