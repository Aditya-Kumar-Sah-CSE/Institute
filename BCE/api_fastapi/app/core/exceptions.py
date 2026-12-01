import json
import logging
import time
from fastapi import HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import ORJSONResponse

from app.core.logging import correlation_id_ctx, request_id_ctx

logger = logging.getLogger("smartlearn.api.exceptions")


class ApiError(HTTPException):
    """Typed application error emitting SmartLearn's standard response envelope."""

    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(status_code=status_code, detail=message)
        self.code = code
        self.message = message


def _resolve_request_id(request: Request | None) -> str:
    if request is not None:
        state_req = getattr(request.state, "request_id", None)
        if isinstance(state_req, str) and state_req:
            return state_req
    return request_id_ctx.get("-")


def _resolve_correlation_id(request: Request | None, req_id: str) -> str:
    if request is not None:
        state_corr = getattr(request.state, "correlation_id", None)
        if isinstance(state_corr, str) and state_corr:
            return state_corr
    ctx_corr = correlation_id_ctx.get("-")
    return ctx_corr if ctx_corr != "-" else req_id


def _error_payload(code: str, message: str, req_id: str, details: object | None = None) -> dict:
    body: dict[str, object] = {
        "success": False,
        "data": None,
        "meta": {},
        "error": {"code": code, "message": message},
        "requestId": req_id,
    }
    if details is not None:
        body["meta"] = {"details": details}
    return body


async def api_error_handler(request: Request, exc: ApiError) -> ORJSONResponse:
    req_id = _resolve_request_id(request)
    return ORJSONResponse(
        status_code=exc.status_code,
        content=_error_payload(exc.code, exc.message, req_id),
        headers={"X-Request-Id": req_id},
    )


async def validation_error_handler(request: Request, exc: RequestValidationError) -> ORJSONResponse:
    req_id = _resolve_request_id(request)
    safe_errors = [
        {"loc": err.get("loc"), "msg": err.get("msg"), "type": err.get("type")}
        for err in exc.errors()
    ]
    return ORJSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content=_error_payload("VALIDATION_ERROR", "Invalid request payload", req_id, safe_errors),
        headers={"X-Request-Id": req_id},
    )


async def unhandled_exception_handler(request: Request, exc: Exception) -> ORJSONResponse:
    req_id = _resolve_request_id(request)
    corr_id = _resolve_correlation_id(request, req_id)
    start_perf = getattr(request.state, "start_perf", None)
    elapsed_ms = (time.perf_counter() - start_perf) * 1000.0 if isinstance(start_perf, float) else 0.0

    # Emit sanitized structured diagnostics (never log SQL text, params, JWTs, or secrets)
    logger.error(
        json.dumps(
            {
                "event": "UNHANDLED_EXCEPTION",
                "method": request.method,
                "path": request.url.path,
                "exc_type": type(exc).__name__,
                "sqlstate": getattr(exc, "sqlstate", None),
                "request_id": req_id,
                "correlation_id": corr_id,
                "elapsed_ms": round(elapsed_ms, 2),
            },
            ensure_ascii=True,
        ),
        extra={"request_id": req_id, "correlation_id": corr_id},
    )

    # Never expose internal stack traces, SQL errors, or credentials to clients
    return ORJSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content=_error_payload("INTERNAL_ERROR", "An unexpected internal error occurred.", req_id),
        headers={
            "X-Request-Id": req_id,
            "X-Correlation-Id": corr_id,
            "X-Process-Time-Ms": f"{elapsed_ms:.2f}",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "strict-origin-when-cross-origin",
        },
    )

