from typing import Generic, TypeVar
from pydantic import BaseModel, ConfigDict

T = TypeVar("T")


class StrictRequestSchema(BaseModel):
    """Reject unknown fields on input payloads to prevent mass-assignment bugs."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ApiMeta(BaseModel):
    total: int | None = None
    limit: int | None = None
    cursor: str | None = None


class Envelope(BaseModel, Generic[T]):
    success: bool = True
    data: T
    meta: dict[str, object] = {}
    error: None = None
    requestId: str

