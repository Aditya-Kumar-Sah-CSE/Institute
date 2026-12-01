from dataclasses import dataclass
from typing import Any
from urllib.parse import unquote
from uuid import UUID
import json
import jwt
from fastapi import status
from jwt import PyJWKClient

from app.core.config import Settings
from app.core.exceptions import ApiError

ASYMMETRIC_ALGS: tuple[str, ...] = ("ES256", "RS256")
LEGACY_HS_ALGS: tuple[str, ...] = ("HS256",)


@dataclass(frozen=True)
class VerifiedSupabaseUser:
    """Verified caller identity extracted purely from cryptographic JWT claims."""

    user_id: UUID
    email: str | None
    role_claim: str
    aal: str | None
    raw_claims: dict[str, Any]


class SupabaseJwtVerifier:
    """
    Verifies Supabase Auth access tokens locally with zero auth network hops per request
    (once JWKS is cached in memory).

    Supports:
    - Asymmetric ES256 / RS256 via ${NEXT_PUBLIC_SUPABASE_URL}/auth/v1/.well-known/jwks.json
    - Optional legacy HS256 ONLY if SUPABASE_JWT_SECRET is explicitly configured
    """

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._jwk_client: PyJWKClient | None = (
            PyJWKClient(settings.supabase_jwks_url, cache_jwk_set=True, lifespan=3600)
            if settings.supabase_jwks_url
            else None
        )

    def set_jwk_client_for_tests(self, client: Any) -> None:
        self._jwk_client = client

    def verify_token(self, token: str) -> VerifiedSupabaseUser:
        if not token or len(token) > 16_384:
            raise ApiError(status.HTTP_401_UNAUTHORIZED, "INVALID_TOKEN", "Malformed bearer token.")

        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError:
            raise ApiError(status.HTTP_401_UNAUTHORIZED, "INVALID_TOKEN", "Invalid JWT header.")

        alg = header.get("alg")
        if not isinstance(alg, str):
            raise ApiError(status.HTTP_401_UNAUTHORIZED, "INVALID_TOKEN", "Missing JWT algorithm.")

        decode_kwargs: dict[str, Any] = {
            "audience": "authenticated",
            "options": {"require": ["exp", "sub", "aud"]},
        }
        if self._settings.supabase_issuer:
            decode_kwargs["issuer"] = self._settings.supabase_issuer

        try:
            if alg in ASYMMETRIC_ALGS:
                if not self._jwk_client:
                    raise ApiError(
                        status.HTTP_503_SERVICE_UNAVAILABLE,
                        "AUTH_CONFIG_ERROR",
                        "Supabase JWKS URL is not configured.",
                    )
                signing_key = self._jwk_client.get_signing_key_from_jwt(token)
                claims = jwt.decode(
                    token,
                    signing_key.key,
                    algorithms=list(ASYMMETRIC_ALGS),
                    **decode_kwargs,
                )
            elif alg in LEGACY_HS_ALGS:
                if not self._settings.supabase_jwt_secret:
                    raise ApiError(
                        status.HTTP_401_UNAUTHORIZED,
                        "UNSUPPORTED_JWT_ALG",
                        "HS256 verification disabled when SUPABASE_JWT_SECRET is unset.",
                    )
                claims = jwt.decode(
                    token,
                    self._settings.supabase_jwt_secret,
                    algorithms=list(LEGACY_HS_ALGS),
                    **decode_kwargs,
                )
            else:
                raise ApiError(
                    status.HTTP_401_UNAUTHORIZED,
                    "UNSUPPORTED_JWT_ALG",
                    "JWT algorithm is not in the security allowlist.",
                )
        except ApiError:
            raise
        except jwt.ExpiredSignatureError:
            raise ApiError(status.HTTP_401_UNAUTHORIZED, "TOKEN_EXPIRED", "Authentication token expired.")
        except jwt.PyJWTError:
            raise ApiError(status.HTTP_401_UNAUTHORIZED, "INVALID_TOKEN", "Invalid authentication token.")

        try:
            user_uuid = UUID(str(claims["sub"]))
        except (KeyError, ValueError):
            raise ApiError(status.HTTP_401_UNAUTHORIZED, "INVALID_SUBJECT", "Token missing valid subject UUID.")

        return VerifiedSupabaseUser(
            user_id=user_uuid,
            email=claims.get("email"),
            role_claim=str(claims.get("role") or "authenticated"),
            aal=claims.get("aal"),
            raw_claims=claims,
        )


def extract_bearer_or_supabase_cookie(auth_header: str | None, cookies: dict[str, str]) -> str | None:
    """Extracts bearer token or reconstructs chunked Supabase SSR cookie session cleanly."""
    if auth_header:
        parts = auth_header.split(" ", 1)
        if len(parts) == 2 and parts[0].lower() == "bearer" and parts[1].strip():
            return parts[1].strip()

    # Check single or chunked sb-*-auth-token cookies set by @supabase/ssr
    chunk_groups: dict[str, dict[int, str]] = {}
    for name, value in cookies.items():
        if "auth-token" not in name:
            continue
        if "." in name and name.rsplit(".", 1)[1].isdigit():
            base, idx_str = name.rsplit(".", 1)
            chunk_groups.setdefault(base, {})[int(idx_str)] = value
        else:
            chunk_groups.setdefault(name, {})[0] = value

    for _, indexed_chunks in chunk_groups.items():
        combined = "".join(indexed_chunks[i] for i in sorted(indexed_chunks))
        raw = unquote(combined)
        if raw.startswith("base64-"):
            import base64

            b64 = raw[7:]
            b64 += "=" * ((4 - len(b64) % 4) % 4)
            try:
                raw = base64.urlsafe_b64decode(b64.encode("ascii")).decode("utf-8")
            except Exception:
                continue
        if raw.startswith("{") or raw.startswith("["):
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, dict) and isinstance(parsed.get("access_token"), str):
                    return parsed["access_token"]
                if isinstance(parsed, list) and parsed and isinstance(parsed[0], str):
                    return parsed[0]
            except json.JSONDecodeError:
                continue
        if raw.count(".") == 2:
            return raw

    return None

