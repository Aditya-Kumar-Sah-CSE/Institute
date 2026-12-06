from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, Field

from app.shared.schemas.base import StrictRequestSchema


class RuntimeTemplateOut(BaseModel):
    id: str
    runtime: Literal["node", "python_fastapi", "python_venv"]
    title: str
    description: str
    files: dict[str, str]


class WorkspaceFileOut(BaseModel):
    id: UUID
    path: str
    kind: str
    content: str
    updated_at: datetime | None = None


class UpsertWorkspaceFileRequest(StrictRequestSchema):
    path: str = Field(min_length=1, max_length=180)
    kind: Literal["file", "dir", "directory"] = "file"
    content: str = Field(default="", max_length=200_000)

