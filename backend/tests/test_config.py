import pytest

from app.core.config import Settings


def test_render_postgres_urls_use_the_pinned_psycopg_driver() -> None:
    assert Settings(database_url="postgres://user:pass@host/db").database_url == "postgresql+psycopg://user:pass@host/db"
    assert Settings(database_url="postgresql://user:pass@host/db").database_url == "postgresql+psycopg://user:pass@host/db"


def test_explicit_sqlalchemy_driver_is_preserved() -> None:
    url = "postgresql+psycopg://user:pass@host/db"
    assert Settings(database_url=url).database_url == url


def test_production_rejects_short_or_default_jwt_secret() -> None:
    with pytest.raises(ValueError, match="JWT_SECRET_KEY"):
        Settings(app_env="production", jwt_secret_key="too-short", frontend_origins="https://careerconnect.example")

    with pytest.raises(ValueError, match="JWT_SECRET_KEY"):
        Settings(
            app_env="production",
            jwt_secret_key="development-only-secret",
            frontend_origins="https://careerconnect.example",
        )


def test_production_rejects_wildcard_frontend_origin() -> None:
    with pytest.raises(ValueError, match="FRONTEND_ORIGINS"):
        Settings(
            app_env="production",
            jwt_secret_key="a" * 48,
            frontend_origins="*",
        )
