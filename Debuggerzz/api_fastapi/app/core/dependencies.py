from dataclasses import dataclass
from typing import Callable, Iterable
from uuid import UUID
import time
from fastapi import Depends, Request, status

from app.core.config import Settings, get_settings
from app.core.database import DatabaseManager
from app.core.exceptions import ApiError
from app.core.rate_limit import DistributedRateLimiter
from app.core.security import (
    SupabaseJwtVerifier,
    VerifiedSupabaseUser,
    extract_bearer_or_supabase_cookie,
)

ROLE_ALIASES = {
    "super_admin": "super_admin",
    "superadmin": "super_admin",
    "platform_owner": "super_admin",
    "root_admin": "super_admin",
    "admin": "admin",
    "developer": "developer",
    "instructor": "instructor",
    "faculty": "instructor",
    "student": "student",
}

ALLOWED_PROFILE_STATUS = "active"
_PROFILE_CACHE_TTL_SEC = 20.0


def normalize_role(role: str | None) -> str:
    if not role:
        return "student"
    return ROLE_ALIASES.get(role.strip().lower(), "student")


def _require_active_status(status_value: str | None) -> str:
    normalized = (status_value or "").strip().lower()
    if normalized != ALLOWED_PROFILE_STATUS:
        raise ApiError(
            status.HTTP_403_FORBIDDEN,
            "ACCOUNT_INACTIVE",
            "User account is not active.",
        )
    return normalized


@dataclass(frozen=True)
class AuthenticatedProfile:
    id: UUID
    email: str | None
    name: str | None
    role: str
    status: str | None
    institution_id: UUID | None
    xp: int
    is_super_admin: bool


_profile_cache: dict[str, tuple[float, AuthenticatedProfile]] = {}


def clear_profile_cache() -> None:
    _profile_cache.clear()


def get_db_manager(request: Request) -> DatabaseManager:
    return request.app.state.db


def get_jwt_verifier(request: Request) -> SupabaseJwtVerifier:
    return request.app.state.jwt_verifier


def get_rate_limiter(request: Request) -> DistributedRateLimiter:
    return request.app.state.rate_limiter


async def _verify_request_token(
    request: Request,
    verifier: SupabaseJwtVerifier,
) -> VerifiedSupabaseUser | None:
    if hasattr(request.state, "_verified_user"):
        return request.state._verified_user
    token = extract_bearer_or_supabase_cookie(
        request.headers.get("authorization"),
        dict(request.cookies),
    )
    if not token:
        request.state._verified_user = None
        return None
    import asyncio
    try:
        verified = await asyncio.to_thread(verifier.verify_token, token)
    except RuntimeError:
        # Thread-restricted runtimes (e.g. WebAssembly/Pyodide) cannot spawn worker threads.
        verified = verifier.verify_token(token)
    request.state._verified_user = verified
    return verified


async def get_optional_user(
    request: Request,
    verifier: SupabaseJwtVerifier = Depends(get_jwt_verifier),
) -> VerifiedSupabaseUser | None:
    try:
        return await _verify_request_token(request, verifier)
    except ApiError as exc:
        # Stale or expired cookies must not block public/optional routes or rate-limit keys.
        request.state._verified_user = None
        request.state._verified_user_error = exc
        return None


async def get_current_user(
    request: Request,
    verifier: SupabaseJwtVerifier = Depends(get_jwt_verifier),
) -> VerifiedSupabaseUser:
    verified = await _verify_request_token(request, verifier)
    if not verified:
        cached_err = getattr(request.state, "_verified_user_error", None)
        if cached_err is not None:
            raise cached_err
        raise ApiError(status.HTTP_401_UNAUTHORIZED, "UNAUTHENTICATED", "Authentication required.")
    return verified


async def get_current_profile(
    user: VerifiedSupabaseUser = Depends(get_current_user),
    db: DatabaseManager = Depends(get_db_manager),
    settings: Settings = Depends(get_settings),
) -> AuthenticatedProfile:
    cache_key = str(user.user_id)
    now = time.monotonic()
    cached = _profile_cache.get(cache_key)
    if cached and cached[0] > now:
        try:
            _require_active_status(cached[1].status)
        except ApiError:
            _profile_cache.pop(cache_key, None)
            raise
        return cached[1]

    if db.pool is None:
        raise ApiError(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "DATABASE_UNAVAILABLE",
            "Database connection pool is not configured.",
        )

    async with db.connection() as conn:
        row = await conn.fetchrow(
            """
            SELECT id, email, name, role, status, institution_id, COALESCE(xp, 0) AS xp
            FROM public.profiles
            WHERE id = $1
            """,
            user.user_id,
        )

    if not row:
        _profile_cache.pop(cache_key, None)
        raise ApiError(status.HTTP_403_FORBIDDEN, "PROFILE_NOT_FOUND", "User profile not found.")

    normalized_status = _require_active_status(row["status"])
    norm_role = normalize_role(row["role"])
    email_val = (row["email"] or user.email or "").strip().lower()
    super_email = settings.super_admin_email.strip().lower()
    is_super = norm_role == "super_admin" or (bool(super_email) and email_val == super_email)

    profile = AuthenticatedProfile(
        id=row["id"],
        email=row["email"] or user.email,
        name=row["name"],
        role=norm_role,
        status=normalized_status,
        institution_id=row["institution_id"],
        xp=int(row["xp"] or 0),
        is_super_admin=is_super,
    )
    if len(_profile_cache) > 2000:
        _profile_cache.clear()
    _profile_cache[cache_key] = (now + _PROFILE_CACHE_TTL_SEC, profile)
    return profile


def require_roles(*allowed_roles: str) -> Callable[..., AuthenticatedProfile]:
    normalized_allowed = {normalize_role(r) for r in allowed_roles}

    async def _guard(profile: AuthenticatedProfile = Depends(get_current_profile)) -> AuthenticatedProfile:
        if profile.is_super_admin:
            return profile
        if profile.role not in normalized_allowed:
            raise ApiError(status.HTTP_403_FORBIDDEN, "FORBIDDEN", "Insufficient role privileges.")
        return profile

    return _guard


require_admin = require_roles("admin", "developer", "super_admin")
require_instructor = require_roles("instructor", "admin", "developer", "super_admin")
require_super_admin = require_roles("super_admin")


def assert_owner_or_staff(profile: AuthenticatedProfile, resource_owner_id: UUID | None) -> None:
    """Prevents IDOR: resource must belong to caller unless caller is authorized staff."""
    if profile.is_super_admin or profile.role in {"admin", "developer", "instructor"}:
        return
    if resource_owner_id is None or resource_owner_id != profile.id:
        raise ApiError(status.HTTP_404_NOT_FOUND, "NOT_FOUND", "Resource not found.")


def rate_limit(scope: str, limit: int = 60, window_seconds: int = 60):
    async def _limiter(
        request: Request,
        limiter: DistributedRateLimiter = Depends(get_rate_limiter),
        user: VerifiedSupabaseUser | None = Depends(get_optional_user),
    ) -> None:
        identity = str(user.user_id) if user else (request.client.host if request.client else "anonymous")
        outcome = await limiter.check(f"{scope}:{identity}", limit=limit, window_seconds=window_seconds)
        if not outcome.allowed:
            raise ApiError(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "RATE_LIMIT_EXCEEDED",
                f"Rate limit exceeded. Retry after {outcome.retry_after_seconds}s.",
            )

    return Depends(_limiter)

