from functools import lru_cache
import json
from typing import Annotated, Literal
from pydantic import AliasChoices, Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    """Fail-closed environment configuration for Debuggerzz FastAPI backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
        populate_by_name=True,
    )

    app_name: str = "Debuggerzz Modular Monolith API"
    app_env: Literal["development", "staging", "production", "test"] = Field(
        default="development",
        validation_alias=AliasChoices("APP_ENV", "ENVIRONMENT"),
    )
    api_version: str = "v1"
    log_level: str = "INFO"

    # Existing Supabase source of truth
    supabase_url: str = Field(
        default="",
        validation_alias=AliasChoices("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL"),
    )
    supabase_jwt_secret: str = Field(default="", alias="SUPABASE_JWT_SECRET")
    database_url: str = Field(default="", alias="DATABASE_URL")

    # Connection budget tuned for current Postgres max_connections=60
    db_pool_min_size: int = Field(default=1, ge=0, le=10)
    db_pool_max_size: int = Field(default=6, ge=1, le=20)
    db_command_timeout_sec: float = Field(default=10.0, ge=1.0, le=60.0)
    db_statement_cache_size: int = Field(default=0, ge=0, le=1024)

    # Mandatory production security keys (no hardcoded fallback emails/secrets in prod)
    encryption_secret: str = Field(default="", alias="ENCRYPTION_SECRET")
    internal_proxy_secret: str = Field(default="", alias="INTERNAL_PROXY_SECRET")
    super_admin_email: str = Field(default="", alias="SUPER_ADMIN_EMAIL")
    allowed_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: [
            "http://localhost:3000",
            "http://localhost:3005",
            "https://institute-ashen.vercel.app",
        ]
    )

    # Distributed rate limiting & caching
    redis_url: str = Field(default="", alias="REDIS_URL")
    rate_limit_default_per_min: int = Field(
        default=60,
        ge=5,
        le=1000,
        validation_alias=AliasChoices("RATE_LIMIT_DEFAULT_PER_MIN", "RUN_RATE_LIMIT_DEFAULT"),
    )
    api_enable_docs: bool = True

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def _split_origins(cls, v: object) -> list[str]:
        if isinstance(v, str):
            trimmed = v.strip()
            if trimmed.startswith("["):
                try:
                    parsed = json.loads(trimmed)
                    if isinstance(parsed, list):
                        return [str(o).strip() for o in parsed if str(o).strip()]
                except json.JSONDecodeError:
                    pass
            return [o.strip() for o in trimmed.split(",") if o.strip()]
        if isinstance(v, list):
            return [str(o).strip() for o in v if str(o).strip()]
        return ["http://localhost:3000"]

    @model_validator(mode="after")
    def _enforce_production_fail_closed(self) -> "Settings":
        if self.db_pool_min_size > self.db_pool_max_size:
            raise ValueError("db_pool_min_size cannot exceed db_pool_max_size")

        if self.app_env in {"production", "staging"} and "*" in self.allowed_origins:
            raise ValueError(f"Wildcard '*' CORS origin is forbidden in {self.app_env}")

        if self.app_env == "production":
            missing: list[str] = []
            if not self.supabase_url:
                missing.append("NEXT_PUBLIC_SUPABASE_URL")
            if not self.database_url:
                missing.append("DATABASE_URL")
            if not self.encryption_secret:
                missing.append("ENCRYPTION_SECRET")
            if not self.super_admin_email:
                missing.append("SUPER_ADMIN_EMAIL")
            if missing:
                raise ValueError(
                    f"Missing mandatory production security configuration: {', '.join(missing)}"
                )
        return self

    @property
    def supabase_issuer(self) -> str:
        base = self.supabase_url.rstrip("/")
        return f"{base}/auth/v1" if base else ""

    @property
    def supabase_jwks_url(self) -> str:
        issuer = self.supabase_issuer
        return f"{issuer}/.well-known/jwks.json" if issuer else ""


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()

