"""A club's exit committing under a fixture's save, which reads the season row and never writes it, so only the exit's anchor meets it."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.core.codes import Code
from app.core.collections import Collection
from tests import documents
from tests.database import a_clean_database
from tests.isolation import InterleavedCollection, outcome_of
from tests.spiel_saves import call_patch, payload_for
from tests.team_writes import record_the_austritt
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_austritt_isolation_test")

SAISON_ID = "2026"
# After the season's seeded start, so the exit is taken, and before the exit's own day.
TODAY = "2026-05-01"
NOW = datetime(2026, 5, 1, 12, tzinfo=ZoneInfo("Europe/Berlin"))
AUSTRITT_DAY = "2026-05-10"
BEFORE_THE_AUSTRITT = "2026-05-05"
AFTER_THE_AUSTRITT = "2026-05-20"
BEFORE_TODAY = "2026-04-20"

DEPARTED = ObjectId("6890a1b2c3d4e5f607780001")
OPPONENT = ObjectId("6890a1b2c3d4e5f607780002")
OTHER = ObjectId("6890a1b2c3d4e5f607780003")
# The departed club's fixture before its exit, a knockout fixture of two others after it, since a group fixture keeps
# the clubs the draw gave it, and one of its own left unplayed before today, each on a matchday of its own.
ITS_OWN = ObjectId("6890a1b2c3d4e5f607780011")
OTHERS = ObjectId("6890a1b2c3d4e5f607780012")
ITS_PAST = ObjectId("6890a1b2c3d4e5f607780013")

NAMES = {DEPARTED: "Goethe", OPPONENT: "Schiller", OTHER: "Lessing"}

AUSTRITT = {"type": "rueckzug", "reason": "Schulwechsel", "date": AUSTRITT_DAY}


def side(team_id: ObjectId) -> dict[str, Any]:
    return {"team_id": team_id, "tore": None}


def spiel(spiel_id: ObjectId, spiel_nr: int, team1: ObjectId, team2: ObjectId, date: str, **fields: Any) -> dict[str, Any]:
    return documents.spiel_document(
        spiel_id=spiel_id,
        saison_id=SAISON_ID,
        spiel_nr=spiel_nr,
        spieltag_id=ObjectId(),
        team1=side(team1),
        team2=side(team2),
        date=date,
        time="18:00:00",
        **fields,
    )


@asynccontextmanager
async def on_a_league(url: str) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (client, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        await database[Collection.SAISON_TEAMS].insert_many(
            [documents.saison_team_document(SAISON_ID, team_id, name, name[:3].upper()) for team_id, name in NAMES.items()]
        )
        await database[Collection.SPIELE].insert_many(
            [
                spiel(ITS_OWN, 1, DEPARTED, OPPONENT, BEFORE_THE_AUSTRITT),
                spiel(OTHERS, 2, OTHER, OPPONENT, AFTER_THE_AUSTRITT, saison_phase="viertelfinale"),
                spiel(ITS_PAST, 3, DEPARTED, OPPONENT, BEFORE_TODAY),
            ]
        )

        yield database, client


class TestAnAustrittLandingMidSaveIsJudgedAgain:
    """The save judges no exit, and writes a fixture fielding the club from its exit's day on."""

    @pytest.mark.parametrize(
        ("spiel_id", "overrides"),
        [
            pytest.param(ITS_OWN, {"date": AFTER_THE_AUSTRITT}, id="its-own-fixture-moved-past-the-exit"),
            # A fixture fielding the club only once the save lands, which an anchor on the club's own fixtures misses.
            pytest.param(OTHERS, {"team1": side(DEPARTED)}, id="the-club-newly-fielded-past-the-exit"),
            # Dated before today, which an anchor on the fixtures still to come misses.
            pytest.param(ITS_PAST, {"date": AFTER_THE_AUSTRITT}, id="its-fixture-gone-by-moved-past-the-exit"),
        ],
    )
    async def test_the_save_is_refused_on_the_austritt_that_landed_under_it(
        self, mongo_replica_set_url: str, spiel_id: ObjectId, overrides: Any
    ):
        """Drop the season's fixtures' anchor from `put_austritt` and this fails: both commit."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            stored = await database[Collection.SPIELE].find_one({"_id": spiel_id})
            assert stored is not None
            spiel_data = await payload_for(database, spiel_id, **overrides)

            async def the_austritt() -> None:
                await record_the_austritt(database, AUSTRITT, team_id=DEPARTED, saison_id=SAISON_ID, today=TODAY, germany_now=NOW)

            # Just before the fixture's write, after every read the judgement makes.
            spiele = InterleavedCollection(database[Collection.SPIELE], the_austritt, before="find_one_and_update")
            outcome = await outcome_of(call_patch(database, client, spiel_id, spiel_data, confirming=[], now=NOW, spiele=spiele))
            row = await database[Collection.SAISON_TEAMS].find_one({"saison_id": SAISON_ID, "team_id": DEPARTED})
            assert row is not None

            now_stored = await database[Collection.SPIELE].find_one({"_id": spiel_id})
            assert now_stored is not None
            slot = ("date", "team1")

            austritt_day, slot_before, slot_after = row["austritt"]["date"], [stored[key] for key in slot], [now_stored[key] for key in slot]

        assert (outcome, austritt_day) == (Code.ELIGIBILITY_DISQUALIFIED, AUSTRITT_DAY)
        assert slot_after == slot_before, "the save landed beside the exit, fielding a club that left"
