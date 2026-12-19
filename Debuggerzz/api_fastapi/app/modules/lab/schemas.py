from uuid import UUID
from pydantic import BaseModel


class SqlQuestionOut(BaseModel):
    id: UUID
    sheet_id: UUID
    question_number: int
    type: str | None
    section: str | None
    difficulty: str | None
    question: str
    options: object | None = None
    basic_concepts: object | None = None


class LabTemplateOut(BaseModel):
    id: str
    kind: str
    title: str
    description: str
    starter: str

