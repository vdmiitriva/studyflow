from collections.abc import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from studyflow.settings import Settings, settings


def normalize_database_url(url: str) -> str:
    """Make a hosting-style URL work with the psycopg 3 driver.

    Hosting providers hand out postgres:// or postgresql:// addresses, but
    SQLAlchemy needs to be told which driver to use.
    """
    url = url.strip()
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix) :]
    return url


def build_database_url(config: Settings) -> str:
    if config.database_url:
        return normalize_database_url(config.database_url)

    return (
        f"postgresql+psycopg://{config.postgres_user}:"
        f"{config.postgres_password}@127.0.0.1:5432/"
        f"{config.postgres_db}"
    )


DATABASE_URL = build_database_url(settings)

engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
)

SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
)


def get_db() -> Generator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
