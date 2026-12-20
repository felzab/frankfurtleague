"""A squad's release by the league, pressed in the team editor, against a real database."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.teams.admin_router import get_team_saison_admin, post_kader_release
from app.core.collections import Collection
from tests.acts import acting_as
from tests.database import a_clean_database
from tests.documents import kontaktperson_document, saison_document, saison_spieler_document, saison_team_document, team_document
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
        await database[Collection.SAISON_SPIELER].insert_many(
            [
                *(saison_spieler_document(pupil, SAISON_ID, TEAM, freigegeben_at=None) for pupil in WAITING),
                saison_spieler_document(RELEASED, SAISON_ID, TEAM, freigegeben_at="2026-03-15"),
                saison_spieler_document(RETIRED, SAISON_ID, TEAM, freigegeben_at=None, inactive_since="2026-03-20"),
                saison_spieler_document(OTHERS, SAISON_ID, OTHER, freigegeben_at=None),
            ]
        )

        yield database


async def release(database: AsyncDatabase) -> int:
    with acting_as(ADMIN):
        answer = await post_kader_release(
            team_id=TEAM, saison_id=SAISON_ID, **wired(post_kader_release, database), db=database.client, today=TODAY, germany_now=MAIL_NOW
        )
    return answer.released


async def waiting_in_the_editor(database: AsyncDatabase) -> int:
    return (await get_team_saison_admin(team_id=TEAM, saison_id=SAISON_ID, **wired(get_team_saison_admin, database), today=TODAY)).kader_waiting


async def test_a_release_takes_the_teams_waiting_live_rows_alone_and_tells_its_seats_once(mongo_replica_set_url: str):
    """Pressed again it takes only rows admitted since, so a second press over nothing new releases and mails nothing."""

    async with on_a_league(mongo_replica_set_url) as database:
        before = await waiting_in_the_editor(database)
        first, again = await release(database), await release(database)
        after = await waiting_in_the_editor(database)
        rows = {
            row["spieler_id"]: (row["freigegeben_at"], row["version"])
            async for row in database[Collection.SAISON_SPIELER].find({}, {"spieler_id": 1, "freigegeben_at": 1, "version": 1})
        }
        mails = [(row["to"], row["data"]["count"]) async for row in database[Collection.OUTBOX].find({"kind": "kader_released"}).sort("to", 1)]
        acts = [(row["action"], row["by"], row["record_id"], row["count"]) async for row in database[Collection.ACTION_LOG].find()]

    assert (before, first, again, after) == (2, 2, 0, 0)
    assert rows == {
        WAITING[0]: (TODAY, 1),
        WAITING[1]: (TODAY, 1),
        RELEASED: ("2026-03-15", 0),
        RETIRED: (None, 0),
        OTHERS: (None, 0),
    }
    assert mails == [(SEATS[0], 2), (SEATS[1], 2)]
    assert acts == [("team.kader_released", ADMIN, TEAM, 2)]
