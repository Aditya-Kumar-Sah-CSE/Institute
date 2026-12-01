from fastapi import HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import ORJSONResponse

from app.core.logging import request_id_ctx


class ApiError(HTTPException):
    """Typed application error emitting SmartLearn's standard response envelope."""

    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(status_code=status_code, detail=message)
        self.code = code
        self.message = message


def _error_payload(code: str, message: str, details: object | None = None) -> dict:
    body: dict[str, object] = {
        "success": False,
        "data": None,
        "meta": {},
        "error": {"code": code, "message": message},
        "requestId": request_id_ctx.get("-"),
    }
    if details is not None:
        body["meta"] = {"details": details}
    return body


async def api_error_handler(_: Request, exc: ApiError) -> ORJSONResponse:
    return ORJSONResponse(
        status_code=exc.status_code,
        content=_error_payload(exc.code, exc.message),
        headers={"X-Request-Id": request_id_ctx.get("-")},
    )


async def validation_error_handler(_: Request, exc: RequestValidationError) -> ORJSONResponse:
    safe_errors = [
        {"loc": err.get("loc"), "msg": err.get("msg"), "type": err.get("type")}
        for err in exc.errors()
    ]
    return ORJSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content=_error_payload("VALIDATION_ERROR", "Invalid request payload", safe_errors),
        headers={"X-Request-Id": request_id_ctx.get("-")},
    )


async def unhandled_exception_handler(_: Request, __: Exception) -> ORJSONResponse:
    # Never expose internal stack traces, SQL errors, or credentials to clients
    return ORJSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content=_error_payload("INTERNAL_ERROR", "An unexpected internal error occurred."),
        headers={"X-Request-Id": request_id_ctx.get("-")},
    )

