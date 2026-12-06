import re
import time
import uuid
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from app.core.logging import correlation_id_ctx, request_id_ctx

_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$")


def _safe_trace_id(raw: str | None, fallback: str | None = None) -> str:
    candidate = (raw or "").strip()
    if candidate and _REQUEST_ID_RE.match(candidate):
        return candidate
    return fallback or str(uuid.uuid4())


class RequestContextMiddleware(BaseHTTPMiddleware):
    """Attaches Request ID, Correlation ID, security headers, and server timing headers."""

    async def dispatch(self, request: Request, call_next) -> Response:
        req_id = _safe_trace_id(request.headers.get("x-request-id"))
        corr_id = _safe_trace_id(request.headers.get("x-correlation-id"), fallback=req_id)

        t_req = request_id_ctx.set(req_id)
        t_corr = correlation_id_ctx.set(corr_id)
        start = time.perf_counter()

        # Persist trace metadata on request.state so outer ServerErrorMiddleware handlers
        # retain real Request IDs even after finally() resets ContextVars.
        request.state.request_id = req_id
        request.state.correlation_id = corr_id
        request.state.start_perf = start

        try:
            response = await call_next(request)
        finally:
            elapsed_ms = (time.perf_counter() - start) * 1000.0
            request_id_ctx.reset(t_req)
            correlation_id_ctx.reset(t_corr)

        response.headers["X-Request-Id"] = req_id
        response.headers["X-Correlation-Id"] = corr_id
        response.headers["X-Process-Time-Ms"] = f"{elapsed_ms:.2f}"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response

