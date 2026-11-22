from datetime import UTC, datetime, timedelta
from functools import lru_cache
from zoneinfo import available_timezones


@lru_cache(maxsize=1)
def known_timezones() -> frozenset[str]:
    """All IANA time zone names, for example "Europe/Moscow" or "UTC"."""
    return frozenset(available_timezones())


def is_valid_timezone(name: str) -> bool:
    return name in known_timezones()


def elapsed(start: datetime, end: datetime) -> timedelta:
    """The real time between two moments.

    Two moments with the same time zone object are subtracted by the wall
    clock, which ignores a clock change (the night between 01:30 and 03:30 can
    last one hour or three). Taking both in UTC gives the real length.
    """
    return end.astimezone(UTC) - start.astimezone(UTC)
