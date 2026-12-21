"""A squad's release by the league, whole and pupil by pupil, against a real database."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.spieler.admin_router import post_spieler_release
from app.api.teams.admin_router import get_team_saison_admin, post_kader_release
from app.core.collections import Collection
from tests.acts import acting_as
from tests.database import a_clean_database
from tests.documents import (
    kontaktperson_document,
    saison_document,
    saison_spieler_document,
    saison_team_document,
    spieler_document,
    team_document,
)
from tests.handles import wired
from tests.outbox import MAIL_NOW
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_kader_release_test")

SAISON_ID = "2026"
TODAY = "2026-04-01"
ADMIN = "admin@example.org"

TEAM, OTHER = ObjectId("6890a1b2c3d4e5f607280001"), ObjectId("6890a1b2c3d4e5f607280002")
# The team's two pupils waiting, one released before, one ausgetragen while waiting; the other club's one waiting.
WAITING = [ObjectId("6890a1b2c3d4e5f607280011"), ObjectId("6890a1b2c3d4e5f607280012")]
RELEASED, RETIRED, OTHERS = (ObjectId(f"6890a1b2c3d4e5f6072800{n}") for n in (13, 14, 15))
# Admitted once the squad stands released.
LATE = ObjectId("6890a1b2c3d4e5f607280016")

SEATS = ("ansprech@schule.example.org", "stell@schule.example.org")


def _kontakte() -> dict[str, Any]:
    ansprech, stell = (
        kontaktperson_document(name, confirmed_at="2026-03-01", email=email) for name, email in zip(("Anna", "Bert"), SEATS, strict=True)
    )
    return {"trainer": None, "ansprechperson": ansprech, "stellvertretung": stell, "trainer_is_also": None}


@asynccontextmanager
async def on_a_league(url: str) -> AsyncGenerator[AsyncDatabase]:
    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (_, database):
        await database[Collection.SAISONS].insert_one(saison_document(SAISON_ID, "active"))
        await database[Collection.TEAMS].insert_many([team_document(TEAM, "Adler", "ADL"), team_document(OTHER, "Bieber", "BIE")])
        await database[Collection.SAISON_TEAMS].insert_many(
            [
                saison_team_document(SAISON_ID, TEAM, "Adler", "ADL", _id=ObjectId(), kontakte=_kontakte()),
                saison_team_document(SAISON_ID, OTHER, "Bieber", "BIE", _id=ObjectId(), kontakte=None),
            ]
        )
        await database[Collection.SPIELER].insert_many(
            [spieler_document(pupil, f"Kind {n}", "Muster") for n, pupil in enumerate((*WAITING, RELEASED, RETIRED, OTHERS))]
        )
        await database[Collection.SAISON_SPIELER].insert_many(
            [
                *(saison_spieler_document(pupil, SAISON_ID, TEAM, released_on=None) for pupil in WAITING),
                saison_spieler_document(RELEASED, SAISON_ID, TEAM, released_on="2026-03-15"),
                saison_spieler_document(RETIRED, SAISON_ID, TEAM, released_on=None, inactive_since="2026-03-20"),
                saison_spieler_document(OTHERS, SAISON_ID, OTHER, released_on=None),
            ]
        )

        yield database


async def release(database: AsyncDatabase) -> None:
    with acting_as(ADMIN):
        await post_kader_release(
            team_id=TEAM, saison_id=SAISON_ID, **wired(post_kader_release, database), db=database.client, today=TODAY, germany_now=MAIL_NOW
        )


async def release_one(database: AsyncDatabase, spieler_id: ObjectId) -> None:
    with acting_as(ADMIN):
        await post_spieler_release(
            spieler_id=spieler_id,
            saison_id=SAISON_ID,
            **wired(post_spieler_release, database),
            db=database.client,
            today=TODAY,
            germany_now=MAIL_NOW,
        )


async def waiting_in_the_editor(database: AsyncDatabase) -> list[ObjectId]:
    read = await get_team_saison_admin(team_id=TEAM, saison_id=SAISON_ID, **wired(get_team_saison_admin, database), today=TODAY)
    return [row.spieler_id for row in read.kader_waiting]


async def written(database: AsyncDatabase) -> tuple[dict[ObjectId, Any], list[Any], list[Any]]:
    """Each squad row's release day and count, the mails with the number each names, and the acts recorded."""

    rows = {
        row["spieler_id"]: (row["released_on"], row["version"])
        async for row in database[Collection.SAISON_SPIELER].find({}, {"spieler_id": 1, "released_on": 1, "version": 1})
    }
    mails = sorted([(row["to"], row["data"]["count"]) async for row in database[Collection.OUTBOX].find({"kind": "kader_released"})])
    acts = [(row["action"], row["by"], row["record_id"], row["count"]) async for row in database[Collection.ACTION_LOG].find()]
    return rows, mails, acts


async def test_a_release_takes_the_teams_waiting_live_rows_alone_and_tells_its_seats_of_each(mongo_replica_set_url: str):
    """A press over nobody new mails nothing, and one over a pupil admitted since mails again rather than as the first one's replay."""

    async with on_a_league(mongo_replica_set_url) as database:
        before = await waiting_in_the_editor(database)
        await release(database)
        await release(database)
        after = await waiting_in_the_editor(database)
        await database[Collection.SAISON_SPIELER].insert_one(saison_spieler_document(LATE, SAISON_ID, TEAM, released_on=None))
        await release(database)
        rows, mails, acts = await written(database)

    assert (before, after) == (WAITING, [])
    assert rows == {
        WAITING[0]: (TODAY, 1),
        WAITING[1]: (TODAY, 1),
        RELEASED: ("2026-03-15", 0),
        RETIRED: (None, 0),
        OTHERS: (None, 0),
        LATE: (TODAY, 1),
    }
    assert mails == [(SEATS[0], 1), (SEATS[0], 2), (SEATS[1], 1), (SEATS[1], 2)]
    assert acts == [("team.kader_released", ADMIN, TEAM, 2), ("team.kader_released", ADMIN, TEAM, 1)]


async def test_a_single_release_takes_the_named_pupils_row_alone_and_writes_nothing_pressed_again(mongo_replica_set_url: str):
    """Both presses share one write, so one that forgot the pupil would release the whole squad, late entries nobody consented to included."""

    async with on_a_league(mongo_replica_set_url) as database:
        await release_one(database, WAITING[0])
        await release_one(database, WAITING[0])
        rows, mails, acts = await written(database)

    assert rows == {
        WAITING[0]: (TODAY, 1),
        WAITING[1]: (None, 0),
        RELEASED: ("2026-03-15", 0),
        RETIRED: (None, 0),
        OTHERS: (None, 0),
    }
    assert mails == [(SEATS[0], 1), (SEATS[1], 1)]
    assert acts == [("spieler.released", ADMIN, WAITING[0], None)]
