import base64
import datetime as dt
import json
from types import SimpleNamespace
from uuid import uuid4

from cryptography.hazmat.primitives.asymmetric import ec
import jwt
import pytest

from app.core.config import Settings
from app.core.exceptions import ApiError
from app.core.security import SupabaseJwtVerifier, extract_bearer_or_supabase_cookie


def _make_settings(**overrides) -> Settings:
    defaults = dict(
        app_env="test",
        NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co",
        SUPABASE_JWT_SECRET="test-hs256-secret-at-least-32-chars!!",
        DATABASE_URL="",
        ENCRYPTION_SECRET="test-enc",
        SUPER_ADMIN_EMAIL="owner@example.com",
    )
    defaults.update(overrides)
    return Settings(**defaults)


def test_settings_production_fail_closed():
    with pytest.raises(ValueError, match="ENCRYPTION_SECRET"):
        Settings(
            app_env="production",
            NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co",
            DATABASE_URL="postgresql://u:p@localhost:5432/postgres",
            ENCRYPTION_SECRET="",
            SUPER_ADMIN_EMAIL="owner@example.com",
        )

    with pytest.raises(ValueError, match="Wildcard"):
        Settings(
            app_env="production",
            NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co",
            DATABASE_URL="postgresql://u:p@localhost:5432/postgres",
            ENCRYPTION_SECRET="strong-secret",
            SUPER_ADMIN_EMAIL="owner@example.com",
            allowed_origins=["*"],
        )

    with pytest.raises(ValueError, match="Wildcard"):
        Settings(
            app_env="staging",
            allowed_origins=["*"],
        )


def test_settings_env_file_does_not_load_parent_dotenv():
    assert Settings.model_config.get("env_file") == ".env"


def test_es256_jwks_verification_passes():
    private_key = ec.generate_private_key(ec.SECP256R1())
    public_key = private_key.public_key()

    settings = _make_settings(SUPABASE_JWT_SECRET="")
    verifier = SupabaseJwtVerifier(settings)
    verifier.set_jwk_client_for_tests(
        SimpleNamespace(get_signing_key_from_jwt=lambda _tok: SimpleNamespace(key=public_key))
    )

    uid = str(uuid4())
    now = dt.datetime.now(dt.timezone.utc)
    token = jwt.encode(
        {
            "sub": uid,
            "email": "student@example.com",
            "role": "authenticated",
            "aud": "authenticated",
            "iss": settings.supabase_issuer,
            "iat": now,
            "exp": now + dt.timedelta(minutes=15),
        },
        private_key,
        algorithm="ES256",
        headers={"kid": "kid-1"},
    )

    verified = verifier.verify_token(token)
    assert str(verified.user_id) == uid
    assert verified.email == "student@example.com"


def test_hs256_legacy_and_rejection_cases():
    settings = _make_settings()
    verifier = SupabaseJwtVerifier(settings)
    now = dt.datetime.now(dt.timezone.utc)
    uid = str(uuid4())

    valid = jwt.encode(
        {
            "sub": uid,
            "aud": "authenticated",
            "iss": settings.supabase_issuer,
            "exp": now + dt.timedelta(minutes=10),
        },
        settings.supabase_jwt_secret,
        algorithm="HS256",
    )
    assert str(verifier.verify_token(valid).user_id) == uid

    # Reject expired token
    expired = jwt.encode(
        {
            "sub": uid,
            "aud": "authenticated",
            "iss": settings.supabase_issuer,
            "exp": now - dt.timedelta(seconds=5),
        },
        settings.supabase_jwt_secret,
        algorithm="HS256",
    )
    with pytest.raises(ApiError) as exc_exp:
        verifier.verify_token(expired)
    assert exc_exp.value.code == "TOKEN_EXPIRED"

    # Reject wrong audience
    wrong_aud = jwt.encode(
        {
            "sub": uid,
            "aud": "anon",
            "iss": settings.supabase_issuer,
            "exp": now + dt.timedelta(minutes=10),
        },
        settings.supabase_jwt_secret,
        algorithm="HS256",
    )
    with pytest.raises(ApiError):
        verifier.verify_token(wrong_aud)

    # Reject alg=none
    header_b64 = base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode()).decode().rstrip("=")
    body_b64 = base64.urlsafe_b64encode(json.dumps({"sub": uid, "aud": "authenticated"}).encode()).decode().rstrip("=")
    with pytest.raises(ApiError) as exc_alg:
        verifier.verify_token(f"{header_b64}.{body_b64}.")
    assert exc_alg.value.code == "UNSUPPORTED_JWT_ALG"


def test_extract_chunked_supabase_cookie():
    payload = json.dumps({"access_token": "header.payload.sig"})
    encoded = "base64-" + base64.urlsafe_b64encode(payload.encode()).decode()
    mid = len(encoded) // 2
    cookies = {
        "sb-myproj-auth-token.0": encoded[:mid],
        "sb-myproj-auth-token.1": encoded[mid:],
    }
    assert extract_bearer_or_supabase_cookie(None, cookies) == "header.payload.sig"

