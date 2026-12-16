from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import OperationFailure

from app.core.codes import Code
from app.core.collections import Collection
from tests import documents
from tests.database import DOCUMENT_VALIDATION_FAILED, a_clean_database, refuse_writes_breaking
from tests.documents import saison_document, spiel_document
from tests.isolation import refused_code
from tests.saison_routes import call_activate
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_activation_test")


ARCHIVED = "2023"
INCUMBENT = "2024"
TARGET = "2026"

SPIELTAG_ID = ObjectId("6890a1b2c3d4e5f6072300a1")
TEAM_ID = ObjectId("6890a1b2c3d4e5f607230001")
OTHER_TEAM_ID = ObjectId("6890a1b2c3d4e5f607230002")
# At most one fixture per season, so deriving its id from the season's names the same document in every failure.
SPIEL_IDS = {
    ARCHIVED: ObjectId("6890a1b2c3d4e5f607230011"),
    INCUMBENT: ObjectId("6890a1b2c3d4e5f607230012"),
    TARGET: ObjectId("6890a1b2c3d4e5f607230014"),
}


def spiel(saison_id: str, *, ergebnis: str | None) -> dict[str, Any]:
    return spiel_document(
        spiel_id=SPIEL_IDS[saison_id],
        saison_id=saison_id,
        spiel_nr=1,
        spieltag_id=SPIELTAG_ID,
        team1={"team_id": TEAM_ID, "tore": None},
        date=f"{saison_id}-03-15",
        time="18:00:00",
        ergebnis=ergebnis,
    )


def knockout_spiel(saison_id: str, *, elfmeterschiessen: dict[str, int] | None) -> dict[str, Any]:
    """A semi-final played 1:1."""

    return {
        **spiel(saison_id, ergebnis="1:1"),
        "saison_phase": "halbfinale",
        "team1": {"team_id": TEAM_ID, "tore": 1},
        "team2": {"team_id": OTHER_TEAM_ID, "tore": 1},
        "elfmeterschiessen": elfmeterschiessen,
    }


def spieltag(saison_id: str, position: int, *, start: str | None) -> dict[str, Any]:
    """`end` moving with `start`: no write here produces a half-dated matchday."""

    return documents.spieltag_document(
        ObjectId(f"6890a1b2c3d4e5f60724{position:04d}"),
        saison_id,
        position,
        start=start,
        end=None if start is None else f"{saison_id}-03-02",
    )


@asynccontextmanager
async def on_a_league(
    url: str,
    *,
    saisons: list[dict[str, Any]],
    spiele: list[dict[str, Any]] | None = None,
    spieltage: list[dict[str, Any]] | None = None,
    mutates_schema: bool = False,
) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """`mutates_schema=True` where the case attaches a validator, so the next case rebuilds the schema."""

    async with a_clean_database(url, DATABASE_NAME, mutates_schema=mutates_schema) as (client, database):
        await database[Collection.SAISONS].insert_many(saisons)
        if spiele:
            await database[Collection.SPIELE].insert_many(spiele)
        # Only the undated-matchday case seeds matchdays, since a season holding none owes no date.
        if spieltage:
            await database[Collection.SPIELTAGE].insert_many(spieltage)

        yield database, client


async def statuses_now(database: AsyncDatabase) -> dict[str, str]:
    """Read outside any transaction -- what a later request would see."""

    rows = await database[Collection.SAISONS].find({}).to_list(length=None)

    return {row["_id"]: row["status"] for row in rows}


class TestTheRolloverLeavesExactlyOneActiveSaison:
    async def test_the_incumbent_is_demoted_and_the_target_promoted(self, mongo_replica_set_url: str):
        """A `past` season beside them, which the demotion's filter must leave where it is."""

        async with on_a_league(
            mongo_replica_set_url,
            saisons=[
                saison_document(ARCHIVED, "past"),
                saison_document(INCUMBENT, "active"),
                saison_document(TARGET, "future"),
            ],
            spiele=[spiel(TARGET, ergebnis=None)],
        ) as (database, client):
            await call_activate(database, client, TARGET)
            statuses = await statuses_now(database)

        active = [saison_id for saison_id, status in statuses.items() if status == "active"]
        assert active == [TARGET], "the rollover left the league with something other than one active season"
        assert statuses == {ARCHIVED: "past", INCUMBENT: "past", TARGET: "active"}


class TestAMidFlightFailureTakesTheDemotionBack:
    async def test_a_refused_promotion_leaves_the_incumbent_active(self, mongo_replica_set_url: str):
        """A validator refusing `active` lets the demotion land and stops the promotion -- the half-rollover the transaction exists for."""

        async with on_a_league(
            mongo_replica_set_url,
            saisons=[saison_document(INCUMBENT, "active"), saison_document(TARGET, "future")],
            spiele=[spiel(TARGET, ergebnis=None)],
            mutates_schema=True,
        ) as (database, client):
            await refuse_writes_breaking(database, Collection.SAISONS, {"properties": {"status": {"enum": ["past", "future"]}}})

            with pytest.raises(OperationFailure) as failure:
                await call_activate(database, client, TARGET)

            statuses = await statuses_now(database)

        code = failure.value.code

        # Asserted on the code, so this cannot pass because something failed before the demotion.
        assert code == DOCUMENT_VALIDATION_FAILED, f"expected the validator to refuse the promotion, got code {code}"
        # The validator admits `past`, so the incumbent reading `active` can only mean the demotion was taken back.
        assert statuses == {INCUMBENT: "active", TARGET: "future"}, "the league was left with no active season"


class TestTheRolloverRefusesAnUndatedSpieltag:
    """`activate_spieltage_undated` through the route, the only thing proving the matchdays are counted."""

    async def test_the_last_undated_spieltag_refuses_the_rollover(self, mongo_replica_set_url: str):
        """One dated matchday beside it, so the count is what refuses rather than the collection being empty."""

        async with on_a_league(
            mongo_replica_set_url,
            saisons=[saison_document(INCUMBENT, "active"), saison_document(TARGET, "future")],
            spiele=[spiel(TARGET, ergebnis=None), spiel(INCUMBENT, ergebnis="2:1")],
            spieltage=[
                spieltag(TARGET, 1, start=f"{TARGET}-03-01"),
                spieltag(TARGET, 2, start=None),
            ],
        ) as (database, client):
            code = await refused_code(call_activate(database, client, TARGET))
            statuses = await statuses_now(database)

        assert code == Code.ACTIVATE_SPIELTAGE_UNDATED
        assert statuses == {INCUMBENT: "active", TARGET: "future"}, "the incumbent was demoted by a refused rollover"


@pytest.mark.parametrize(
    ("elfmeterschiessen", "code", "incumbent"),
    [
        pytest.param(None, Code.ACTIVATE_SAISON_UNFINISHED, "active", id="level"),
        pytest.param({"team1": 4, "team2": 3}, None, "past", id="decided-by-a-shoot-out"),
    ],
)
async def test_a_level_knockout_match_refuses_the_rollover_until_its_shoot_out_stands(
    mongo_replica_set_url: str, elfmeterschiessen: dict[str, int] | None, code: Code | None, incumbent: str
):
    """A season closes for good, so one closed on a level match keeps no winner of it, and nothing fails."""

    async with on_a_league(
        mongo_replica_set_url,
        saisons=[saison_document(INCUMBENT, "active"), saison_document(TARGET, "future")],
        spiele=[spiel(TARGET, ergebnis=None), knockout_spiel(INCUMBENT, elfmeterschiessen=elfmeterschiessen)],
    ) as (database, client):
        if code is None:
            await call_activate(database, client, TARGET)
        else:
            assert await refused_code(call_activate(database, client, TARGET)) == code
        statuses = await statuses_now(database)

    assert statuses[INCUMBENT] == incumbent
