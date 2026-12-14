from typing import Self

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # The database is configured either by one DATABASE_URL (hosting, e.g. Render)
    # or by the three POSTGRES_* values (local Docker). See require_database_settings.
    database_url: str | None = None
    postgres_db: str | None = None
    postgres_user: str | None = None
    postgres_password: str | None = None

    cookie_secure: bool = True

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_origin: str = "http://127.0.0.1:8000"
    csrf_secret: str

    @model_validator(mode="after")
    def require_database_settings(self) -> Self:
        has_parts = None not in (
            self.postgres_db,
            self.postgres_user,
            self.postgres_password,
        )
        if not self.database_url and not has_parts:
            raise ValueError(
                "Set DATABASE_URL, or all of POSTGRES_DB, POSTGRES_USER "
                "and POSTGRES_PASSWORD"
            )
        return self


settings = Settings()
