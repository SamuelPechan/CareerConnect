from functools import lru_cache

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "CareerConnect API"
    app_env: str = "development"
    api_prefix: str = "/api/v1"
    database_url: str = "postgresql+psycopg://careerconnect:careerconnect@localhost:5432/careerconnect"
    jwt_secret_key: str = "development-only-secret"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60
    frontend_origins: str = "http://localhost:5173,http://localhost:5174"
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-3.6-flash"
    linkedin_client_id: str | None = None
    linkedin_client_secret: str | None = None
    linkedin_redirect_uri: str | None = None
    linkedin_extra_scopes: str = ""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @model_validator(mode="after")
    def validate_production_secrets(self) -> "Settings":
        if self.is_production:
            if self.jwt_secret_key == "development-only-secret" or len(self.jwt_secret_key) < 32:
                raise ValueError("JWT_SECRET_KEY must be a long random value in production")
            if not self.allowed_frontend_origins or "*" in self.allowed_frontend_origins:
                raise ValueError("FRONTEND_ORIGINS must list explicit frontend URLs in production")
        if self.database_url.startswith("postgres://"):
            self.database_url = "postgresql+psycopg://" + self.database_url.removeprefix("postgres://")
        elif self.database_url.startswith("postgresql://"):
            self.database_url = "postgresql+psycopg://" + self.database_url.removeprefix("postgresql://")
        return self

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().casefold() == "production"

    @property
    def allowed_frontend_origins(self) -> list[str]:
        return [origin.strip() for origin in self.frontend_origins.split(",") if origin.strip()]

    @property
    def linkedin_is_configured(self) -> bool:
        return bool(self.linkedin_client_id and self.linkedin_client_secret and self.linkedin_redirect_uri)

    @property
    def linkedin_callback_uri(self) -> str:
        return self.linkedin_redirect_uri or "http://localhost:8000/api/v1/integrations/linkedin/callback"

    @property
    def linkedin_scopes(self) -> list[str]:
        base_scopes = ["openid", "profile", "email"]
        extra_scopes = [scope.strip() for scope in self.linkedin_extra_scopes.split() if scope.strip()]
        return list(dict.fromkeys(base_scopes + extra_scopes))


@lru_cache
def get_settings() -> Settings:
    return Settings()
