from datetime import UTC, datetime, time, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest

from studyflow.dependencies.auth import get_current_user
from studyflow.main import app
from studyflow.models import TimeBlock, User
from studyflow.schemas.calendar import FreeWindow
from studyflow.services.series import moved_times
from studyflow.timezones import elapsed

BERLIN = ZoneInfo("Europe/Berlin")
FREE_URL = "/api/v1/calendar/free"


# ---------- elapsed ----------


@pytest.mark.parametrize(
    ("start", "end", "hours"),
    [
        # 29 March: at 02:00 the clocks go forward, 02:00-03:00 does not exist.
        (
            datetime(2026, 3, 29, 1, 30, tzinfo=BERLIN),
            datetime(2026, 3, 29, 3, 30, tzinfo=BERLIN),
            1,
        ),
        # 25 October: at 03:00 the clocks go back, 02:00-03:00 happens twice.
        (
            datetime(2026, 10, 25, 1, 30, tzinfo=BERLIN),
            datetime(2026, 10, 25, 3, 30, tzinfo=BERLIN),
            3,
        ),
        # An ordinary day.
        (
            datetime(2026, 11, 10, 9, 0, tzinfo=BERLIN),
            datetime(2026, 11, 10, 11, 0, tzinfo=BERLIN),
            2,
        ),
    ],
)
def test_elapsed_is_the_real_time_between_two_moments(start, end, hours):
    assert elapsed(start, end) == timedelta(hours=hours)


# ---------- FreeWindow.between ----------


def test_free_window_has_real_minutes_and_keeps_its_ends():
    start = datetime(2026, 3, 29, 1, 30, tzinfo=BERLIN)
    end = datetime(2026, 3, 29, 3, 30, tzinfo=BERLIN)

    window = FreeWindow.between(start, end)

    assert window.minutes == 60  # not 120 by the wall clock
    assert window.starts_at == start
    assert window.ends_at == end


def test_free_window_rounds_the_minutes_down():
    start = datetime(2026, 11, 10, 9, 0, 0, tzinfo=UTC)
    end = datetime(2026, 11, 10, 9, 1, 59, tzinfo=UTC)

    assert FreeWindow.between(start, end).minutes == 1


# ---------- GET /calendar/free on the days the clocks change ----------


@pytest.fixture
def login(db_session):
    user = User(email=f"{uuid4()}@example.com", timezone="Europe/Berlin")
    db_session.add(user)
    db_session.flush()
    app.dependency_overrides[get_current_user] = lambda: user
    yield user
    app.dependency_overrides.pop(get_current_user, None)


# The work day is 01:00-05:00 so that it covers the night of the change:
# 4 hours by the wall clock, 3 in spring and 5 in autumn in reality.
CLOCK_CHANGES = [
    pytest.param(
        "2026-03-29T00:00:00+01:00",
        "2026-03-30T00:00:00+02:00",
        180,
        id="clocks-go-forward",
    ),
    pytest.param(
        "2026-10-25T00:00:00+02:00",
        "2026-10-26T00:00:00+01:00",
        300,
        id="clocks-go-back",
    ),
]


def ask(client, period_from: str, period_to: str, **params):
    query = {
        "from": period_from,
        "to": period_to,
        "day_start": "01:00",
        "day_end": "05:00",
        **params,
    }
    return client.get(FREE_URL, params=query)


@pytest.mark.parametrize(("period_from", "period_to", "minutes"), CLOCK_CHANGES)
def test_free_window_minutes_are_real_on_a_clock_change_day(
    client, login, period_from, period_to, minutes
):
    response = ask(client, period_from, period_to)

    assert response.status_code == 200
    assert [window["minutes"] for window in response.json()] == [minutes]


@pytest.mark.parametrize(("period_from", "period_to", "minutes"), CLOCK_CHANGES)
@pytest.mark.parametrize(("extra", "shown"), [(0, True), (1, False)])
def test_shortest_window_is_checked_in_real_minutes(
    client, login, period_from, period_to, minutes, extra, shown
):
    response = ask(client, period_from, period_to, min_minutes=minutes + extra)

    assert response.status_code == 200
    assert len(response.json()) == (1 if shown else 0)


# ---------- moving a block across a clock change ----------


def in_utc(moment: datetime) -> datetime:
    # Always compare in UTC: `==` between two datetimes is False when one of
    # them falls into a skipped or repeated hour, even for the same instant.
    return moment.astimezone(UTC)


def make_block(starts_at: datetime, ends_at: datetime) -> TimeBlock:
    return TimeBlock(
        user_id=uuid4(),
        title="Study",
        starts_at=starts_at,
        ends_at=ends_at,
    )


def test_moved_block_keeps_its_real_length_across_a_clock_change():
    # 01:00 to 03:30 on 29 March in Berlin is 90 real minutes.
    block = make_block(
        datetime(2026, 3, 29, 1, 0, tzinfo=BERLIN),
        datetime(2026, 3, 29, 3, 30, tzinfo=BERLIN),
    )

    starts_at, ends_at = moved_times(block, BERLIN, time(10, 0), None)

    # 10:00 is 08:00 UTC that day; 90 minutes later, not 150.
    assert in_utc(starts_at) == datetime(2026, 3, 29, 8, 0, tzinfo=UTC)
    assert in_utc(ends_at) == datetime(2026, 3, 29, 9, 30, tzinfo=UTC)


def test_unmoved_block_keeps_its_real_length_when_the_clocks_go_back():
    # 01:30 to 03:30 on 25 October in Berlin is 3 real hours.
    block = make_block(
        datetime(2026, 10, 25, 1, 30, tzinfo=BERLIN),
        datetime(2026, 10, 25, 3, 30, tzinfo=BERLIN),
    )

    starts_at, ends_at = moved_times(block, BERLIN, None, None)

    assert in_utc(starts_at) == datetime(2026, 10, 24, 23, 30, tzinfo=UTC)
    assert in_utc(ends_at) == datetime(2026, 10, 25, 2, 30, tzinfo=UTC)


@pytest.mark.parametrize(
    ("start", "expected_end"),
    [
        pytest.param(
            datetime(2026, 3, 29, 1, 30, tzinfo=BERLIN),
            datetime(2026, 3, 29, 2, 30, tzinfo=UTC),
            id="clocks-go-forward",
        ),
        pytest.param(
            datetime(2026, 10, 25, 1, 30, tzinfo=BERLIN),
            datetime(2026, 10, 25, 1, 30, tzinfo=UTC),
            id="clocks-go-back",
        ),
    ],
)
def test_a_given_duration_is_added_in_real_time_across_a_clock_change(
    start, expected_end
):
    # The block starts at 01:30, before the clocks change, and lasts two hours.
    block = make_block(start, start + timedelta(minutes=15))

    starts_at, ends_at = moved_times(block, BERLIN, None, 120)

    assert in_utc(starts_at) == in_utc(start)
    assert in_utc(ends_at) == expected_end
