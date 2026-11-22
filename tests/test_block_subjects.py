from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import event

from studyflow.dependencies.auth import get_current_user
from studyflow.main import app
from studyflow.models import Subject, Task, TimeBlock, User
from studyflow.services.time_blocks import get_block_subjects

BLOCKS_URL = "/api/v1/blocks/"
SERIES_URL = "/api/v1/blocks/series"
SUBJECTS_URL = "/api/v1/subjects/"

START = datetime(2026, 11, 10, 9, 0, tzinfo=UTC)
PERIOD = {"from": "2026-11-01T00:00:00+00:00", "to": "2026-12-01T00:00:00+00:00"}


@pytest.fixture
def user(db_session):
    current_user = User(email=f"{uuid4()}@example.com")
    db_session.add(current_user)
    db_session.flush()
    app.dependency_overrides[get_current_user] = lambda: current_user
    yield current_user
    app.dependency_overrides.pop(get_current_user, None)


def add_subject(db_session, user, name="Physics", color="#112233") -> Subject:
    subject = Subject(name=name, color=color, user_id=user.id)
    db_session.add(subject)
    db_session.flush()
    return subject


def add_task(db_session, user, **fields) -> Task:
    task = Task(user_id=user.id, title="Lab report", **fields)
    db_session.add(task)
    db_session.flush()
    return task


def add_block(db_session, user, hours=0, **fields) -> TimeBlock:
    start = START + timedelta(hours=hours)
    block = TimeBlock(
        user_id=user.id,
        title=fields.pop("title", "Block"),
        starts_at=start,
        ends_at=start + timedelta(hours=1),
        **fields,
    )
    db_session.add(block)
    db_session.flush()
    return block


def subject_json(subject: Subject) -> dict:
    return {"id": str(subject.id), "name": subject.name, "color": subject.color}


def block_body(**fields) -> dict:
    body = {
        "title": "Study",
        "starts_at": START.isoformat(),
        "ends_at": (START + timedelta(hours=1)).isoformat(),
    }
    body.update(fields)
    return body


def series_body(**fields) -> dict:
    body = {
        "title": "English",
        "first_date": "2026-11-10",
        "last_date": "2026-11-12",
        "start_time": "10:00",
        "duration_minutes": 60,
        "repeat": "daily",
    }
    body.update(fields)
    return body


def count_selects(db_session, action) -> int:
    """How many SELECT statements `action` sends to the database."""
    connection = db_session.get_bind()
    statements: list[str] = []

    def record(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)

    event.listen(connection, "before_cursor_execute", record)
    try:
        action()
    finally:
        event.remove(connection, "before_cursor_execute", record)

    return len([sql for sql in statements if sql.lstrip().upper().startswith("SELECT")])


# ---------- which subject a block shows ----------


def test_block_with_its_own_subject_shows_that_subject(client, db_session, user):
    subject = add_subject(db_session, user)
    block = add_block(db_session, user, subject_id=subject.id)

    response = client.get(f"{BLOCKS_URL}{block.id}")

    assert response.status_code == 200
    assert response.json()["subject"] == subject_json(subject)


def test_block_of_a_task_shows_the_subject_of_the_task(client, db_session, user):
    subject = add_subject(db_session, user)
    task = add_task(db_session, user, subject_id=subject.id)
    block = add_block(db_session, user, task_id=task.id)

    response = client.get(f"{BLOCKS_URL}{block.id}")

    assert response.json()["subject"] == subject_json(subject)


@pytest.mark.parametrize("with_task", [True, False])
def test_block_without_any_subject_shows_null(client, db_session, user, with_task):
    fields = {}
    if with_task:
        fields["task_id"] = add_task(db_session, user).id
    block = add_block(db_session, user, **fields)

    response = client.get(f"{BLOCKS_URL}{block.id}")

    assert response.status_code == 200
    assert response.json()["subject"] is None


def test_list_gives_every_block_its_own_subject(client, db_session, user):
    physics = add_subject(db_session, user, "Physics", "#111111")
    math = add_subject(db_session, user, "Math", "#222222")
    task = add_task(db_session, user, subject_id=math.id)
    add_block(db_session, user, 0, title="direct", subject_id=physics.id)
    add_block(db_session, user, 2, title="via task", task_id=task.id)
    add_block(db_session, user, 4, title="plain")

    response = client.get(BLOCKS_URL, params=PERIOD)

    assert response.status_code == 200
    subjects = {block["title"]: block["subject"] for block in response.json()}
    assert subjects == {
        "direct": subject_json(physics),
        "via task": subject_json(math),
        "plain": None,
    }


# ---------- the number of queries ----------


def test_listing_blocks_does_not_query_once_per_block(client, db_session, user):
    def list_blocks():
        assert client.get(BLOCKS_URL, params=PERIOD).status_code == 200

    def add_blocks(hours_list):
        for hours in hours_list:
            subject = add_subject(db_session, user, f"Subject {hours}")
            add_block(db_session, user, hours, subject_id=subject.id)

    add_blocks([0, 2])
    few_blocks = count_selects(db_session, list_blocks)

    add_blocks([4, 6, 8, 10])
    many_blocks = count_selects(db_session, list_blocks)

    assert many_blocks == few_blocks


def test_no_blocks_need_no_query(db_session, user):
    result = {}

    def look_up():
        result.update(get_block_subjects(db_session, user.id, []))

    assert count_selects(db_session, look_up) == 0
    assert result == {}


# ---------- every endpoint that returns a block ----------


def test_created_block_comes_back_with_its_subject(client, db_session, user):
    subject = add_subject(db_session, user)

    response = client.post(BLOCKS_URL, json=block_body(subject_id=str(subject.id)))

    assert response.status_code == 201
    assert response.json()["subject"] == subject_json(subject)


def test_created_block_of_a_task_comes_back_with_the_task_subject(
    client, db_session, user
):
    subject = add_subject(db_session, user)
    task = add_task(db_session, user, subject_id=subject.id)

    response = client.post(BLOCKS_URL, json=block_body(task_id=str(task.id)))

    assert response.status_code == 201
    assert response.json()["subject"] == subject_json(subject)


def test_edited_block_keeps_showing_its_subject(client, db_session, user):
    subject = add_subject(db_session, user)
    block = add_block(db_session, user, subject_id=subject.id)

    response = client.patch(f"{BLOCKS_URL}{block.id}", json={"title": "Renamed"})

    assert response.status_code == 200
    assert response.json()["title"] == "Renamed"
    assert response.json()["subject"] == subject_json(subject)


def test_attaching_a_subject_to_a_block_shows_it_at_once(client, db_session, user):
    subject = add_subject(db_session, user)
    block = add_block(db_session, user)

    response = client.patch(
        f"{BLOCKS_URL}{block.id}", json={"subject_id": str(subject.id)}
    )

    assert response.status_code == 200
    assert response.json()["subject"] == subject_json(subject)


def test_detaching_the_subject_from_a_block_shows_null(client, db_session, user):
    subject = add_subject(db_session, user)
    block = add_block(db_session, user, subject_id=subject.id)

    response = client.patch(f"{BLOCKS_URL}{block.id}", json={"subject_id": None})

    assert response.status_code == 200
    assert response.json()["subject"] is None


def test_series_blocks_come_back_with_their_subject(client, db_session, user):
    subject = add_subject(db_session, user)

    response = client.post(SERIES_URL, json=series_body(subject_id=str(subject.id)))

    assert response.status_code == 201
    blocks = response.json()
    assert len(blocks) == 3
    assert all(block["subject"] == subject_json(subject) for block in blocks)


def test_changing_following_blocks_returns_their_subject(client, db_session, user):
    subject = add_subject(db_session, user)
    created = client.post(
        SERIES_URL, json=series_body(subject_id=str(subject.id))
    ).json()

    response = client.patch(
        f"{BLOCKS_URL}{created[0]['id']}/following", json={"start_time": "12:00"}
    )

    assert response.status_code == 200
    blocks = response.json()
    assert len(blocks) == 3
    assert all(block["subject"] == subject_json(subject) for block in blocks)


# ---------- a color change shows at once ----------


def test_new_subject_color_shows_in_blocks_at_once(client, db_session, user):
    subject = add_subject(db_session, user, color="#111111")
    block = add_block(db_session, user, subject_id=subject.id)

    changed = client.patch(f"{SUBJECTS_URL}{subject.id}", json={"color": "#123456"})
    assert changed.status_code == 200

    response = client.get(f"{BLOCKS_URL}{block.id}")

    assert response.json()["subject"]["color"] == "#123456"
