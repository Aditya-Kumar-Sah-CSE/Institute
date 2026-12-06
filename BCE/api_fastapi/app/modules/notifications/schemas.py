from datetime import datetime
from uuid import UUID
from pydantic import BaseModel


class NotificationOut(BaseModel):
    id: UUID
    type: str | None
    message: str
    link: str | None
    is_read: bool
    created_at: datetime | None

