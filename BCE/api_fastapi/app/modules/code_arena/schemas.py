from datetime import datetime
from uuid import UUID
from pydantic import BaseModel, Field

from app.shared.schemas.base import StrictRequestSchema


class CodingProblemSummaryOut(BaseModel):
    id: UUID
    title: str
    slug: str | None
    difficulty: str | None
    tags: list[str]
    source_type: str | None
    external_url: str | None
    time_limit_ms: int | None
    memory_limit_mb: int | None
    created_at: datetime | None
    created_by: UUID | None
    testcase_count: int = 0
    submission_count: int = 0


class CodingProblemDetailOut(CodingProblemSummaryOut):
    description: str | None = None
    constraints: str | None = None
    input_format: str | None = None
    output_format: str | None = None
    supported_languages: list[str] = []
    is_published: bool = True


class CodingSheetSummaryOut(BaseModel):
    id: UUID
    title: str
    description: str | None
    slug: str | None
    sheet_type: str | None
    enrollment_access: str | None
    is_public: bool
    created_at: datetime | None


class CodingSubmissionOut(BaseModel):
    id: UUID
    problem_id: UUID
    language: str | None
    status: str | None
    score: int | None
    execution_time_ms: int | None
    passed_tests: int | None
    total_tests: int | None
    created_at: datetime | None


class ExecuteCodeRequest(StrictRequestSchema):
    language: str = Field(min_length=1, max_length=24)
    code: str = Field(min_length=1, max_length=65_536)
    stdin: str = Field(default="", max_length=16_384)
