import pytest
from pydantic import ValidationError

from studyflow.database import build_database_url, normalize_database_url
from studyflow.settings import Settings

LOCAL_PARTS = {
    "postgres_db": "studyflow",
    "postgres_user": "app",
    "postgres_password": "secret",
}


@pytest.fixture(autouse=True)
def clean_database_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    """Make sure the machine's own settings do not leak into these tests."""
    for name in ("DATABASE_URL", "POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD"):
        monkeypatch.delenv(name, raising=False)


def make_settings(**values: str) -> Settings:
    return Settings(_env_file=None, csrf_secret="test-secret", **values)


@pytest.mark.parametrize(
    ("given", "expected"),
    [
        (
            "postgres://u:p@dpg-abc:5432/db",
            "postgresql+psycopg://u:p@dpg-abc:5432/db",
        ),
        (
            "postgresql://u:p@dpg-abc:5432/db",
            "postgresql+psycopg://u:p@dpg-abc:5432/db",
        ),
        (
            "postgresql+psycopg://u:p@dpg-abc:5432/db",
            "postgresql+psycopg://u:p@dpg-abc:5432/db",
        ),
        (
            "postgresql://u:p@host/db?sslmode=require",
            "postgresql+psycopg://u:p@host/db?sslmode=require",
        ),
        (
            "  postgres://u:p@host/db\n",
            "postgresql+psycopg://u:p@host/db",
        ),
    ],
)
def test_normalize_database_url(given: str, expected: str) -> None:
    assert normalize_database_url(given) == expected


def test_local_address_is_built_from_postgres_parts() -> None:
    config = make_settings(**LOCAL_PARTS)

    assert build_database_url(config) == (
        "postgresql+psycopg://app:secret@127.0.0.1:5432/studyflow"
    )


def test_database_url_is_used_when_set() -> None:
    config = make_settings(database_url="postgres://u:p@dpg-abc:5432/db")

    assert build_database_url(config) == "postgresql+psycopg://u:p@dpg-abc:5432/db"


def test_database_url_wins_over_postgres_parts() -> None:
    config = make_settings(
        database_url="postgres://u:p@dpg-abc:5432/db",
        **LOCAL_PARTS,
    )

    assert build_database_url(config) == "postgresql+psycopg://u:p@dpg-abc:5432/db"


def test_database_url_alone_is_enough() -> None:
    config = make_settings(database_url="postgres://u:p@dpg-abc:5432/db")

    assert config.postgres_user is None


def test_settings_without_any_database_values_are_rejected() -> None:
    with pytest.raises(ValidationError, match="DATABASE_URL"):
        make_settings()


def test_settings_with_only_some_postgres_parts_are_rejected() -> None:
    with pytest.raises(ValidationError, match="POSTGRES_PASSWORD"):
        make_settings(postgres_db="studyflow", postgres_user="app")


def test_empty_database_url_counts_as_not_set() -> None:
    with pytest.raises(ValidationError, match="DATABASE_URL"):
        make_settings(database_url="")
