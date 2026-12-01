import time
import uuid
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from app.core.logging import correlation_id_ctx, request_id_ctx


class RequestContextMiddleware(BaseHTTPMiddleware):
    """Attaches Request ID, Correlation ID, security headers, and server timing headers."""

    async def dispatch(self, request: Request, call_next) -> Response:
        req_id = request.headers.get("x-request-id") or str(uuid.uuid4())
        corr_id = request.headers.get("x-correlation-id") or req_id

        t_req = request_id_ctx.set(req_id)
        t_corr = correlation_id_ctx.set(corr_id)
        start = time.perf_counter()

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

