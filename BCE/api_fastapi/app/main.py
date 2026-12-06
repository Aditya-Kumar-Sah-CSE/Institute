from contextlib import asynccontextmanager
from fastapi import FastAPI, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, ORJSONResponse

from app.core.config import Settings, get_settings
from app.core.database import DatabaseManager
from app.core.exceptions import (
    ApiError,
    api_error_handler,
    unhandled_exception_handler,
    validation_error_handler,
)
from app.core.logging import configure_logging
from app.core.rate_limit import DistributedRateLimiter
from app.core.security import SupabaseJwtVerifier
from app.modules.admin.router import router as admin_router
from app.modules.code_arena.router import router as code_arena_router
from app.modules.courses.router import router as courses_router
from app.modules.games.router import router as games_router
from app.modules.lab.router import router as lab_router
from app.modules.notifications.router import router as notifications_router
from app.modules.platform.router import router as platform_router
from app.modules.runtimes.router import router as runtimes_router
from app.modules.platform.service import check_readiness
from app.shared.middleware.request_context import RequestContextMiddleware
from app.shared.services.http_client import HttpClientManager


def create_app(custom_settings: Settings | None = None) -> FastAPI:
    settings = custom_settings or get_settings()
    configure_logging(settings.log_level)

    db_manager = DatabaseManager(settings)
    jwt_verifier = SupabaseJwtVerifier(settings)
    rate_limiter = DistributedRateLimiter(settings)
    http_client = HttpClientManager()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.settings = settings
        app.state.db = db_manager
        app.state.jwt_verifier = jwt_verifier
        app.state.rate_limiter = rate_limiter
        app.state.http_client = http_client

        await db_manager.connect()
        await rate_limiter.connect()
        await http_client.startup()
        try:
            yield
        finally:
            await http_client.shutdown()
            await rate_limiter.close()
            await db_manager.disconnect()

    docs_url = "/docs" if settings.api_enable_docs else None
    redoc_url = "/redoc" if settings.api_enable_docs else None
    openapi_url = "/openapi.json" if settings.api_enable_docs else None

    app = FastAPI(
        title=settings.app_name,
        version=settings.api_version,
        default_response_class=ORJSONResponse,
        lifespan=lifespan,
        docs_url=docs_url,
        redoc_url=redoc_url,
        openapi_url=openapi_url,
    )

    # State attached eagerly too so unit tests overriding state work cleanly
    app.state.settings = settings
    app.state.db = db_manager
    app.state.jwt_verifier = jwt_verifier
    app.state.rate_limiter = rate_limiter
    app.state.http_client = http_client

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-Id", "X-Correlation-Id"],
    )
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(RequestContextMiddleware)

    app.add_exception_handler(ApiError, api_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
    app.add_exception_handler(Exception, unhandled_exception_handler)

    # Simple platform probes for hosts that expect /health and /ready.
    # The versioned API probes remain available for existing clients.
    @app.get("/health", include_in_schema=False)
    async def root_health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/ready", include_in_schema=False)
    async def root_readiness() -> JSONResponse:
        result = await check_readiness(db_manager)
        ready = result.status == "ready"
        return JSONResponse(
            status_code=status.HTTP_200_OK if ready else status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "ready" if ready else "unready"},
        )

    prefix = f"/api/{settings.api_version}"
    app.include_router(platform_router, prefix=prefix)
    app.include_router(courses_router, prefix=prefix)
    app.include_router(code_arena_router, prefix=prefix)
    app.include_router(admin_router, prefix=prefix)
    app.include_router(lab_router, prefix=prefix)
    app.include_router(runtimes_router, prefix=prefix)
    app.include_router(games_router, prefix=prefix)
    app.include_router(notifications_router, prefix=prefix)

    return app


app = create_app()

