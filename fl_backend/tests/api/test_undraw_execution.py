from contextlib import AbstractAsyncContextManager
from typing import Any, NamedTuple

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import OperationFailure

from app.api.spiele.schemas import FLPatchSpielDataPayload
from app.core.codes import Code
from app.core.collections import Collection
from tests.database import DOCUMENT_VALIDATION_FAILED, a_clean_database, refuse_writes_breaking
from tests.isolation import COMMITTED, outcome_of, refused_code
from tests.outbox import drained
from tests.saison_routes import (
    BESIDE_A_NEIGHBOUR,
    NEIGHBOUR_SAISON_ID,
    NOW,
    SAISON_ID,
    TODAY,
    Seed,
    a_record_of_each_kind_on_both_saisons,
    call_draw,
    call_undraw,
    counts_now,
    the_saison_now,
    watermark_now,
)
from tests.saison_routes import on_a_seeded_saison as on_a_named_database
from tests.spiel_saves import call_patch
from tests.spielbestaetigung_corpus import NEXT_WEEK, SCHIEDSRICHTER_EMAIL, SPIEL, a_spiel, clock_of, sweep, the_league
from tests.spielbestaetigung_corpus import NOW as PASS_NOW
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_undraw_write_test")


# `spielplan` moved into `required`, so the `$unset` that clears the watermark is the write the
# server refuses -- by which point both removals have already run.
WATERMARK_REQUIRED: dict[str, Any] = {"required": ["spielplan"]}


def on_a_seeded_saison(
    url: str, *, seed: Seed | None = None, mutates_schema: bool = False
) -> AbstractAsyncContextManager[tuple[AsyncDatabase, AsyncMongoClient]]:
    return on_a_named_database(url, DATABASE_NAME, seed=seed, mutates_schema=mutates_schema)


class Drawn(NamedTuple):
    """One season's matchdays and fixtures as its draw stored them."""

    spieltage: int
    spiele: int


async def draw(database: AsyncDatabase, *, saison_id: str = SAISON_ID) -> Drawn:
    await call_draw(database, saison_id=saison_id)

    return Drawn(*await counts_now(database, saison_id=saison_id))


def server_code(failure: OperationFailure) -> Any:
    """The code the server answered with; `failure.code` alone names the driver's own wrapper on a bulk write."""

    refused = ((failure.details or {}).get("writeErrors") or [failure.details or {}])[0]

    return refused.get("code", failure.code)


class TestAnUndrawRemovesTheSaisonsSpielplanAndNothingElse:
    """The fixtures, the matchdays, the watermark and every record naming a fixture, against a season standing beside it."""

    async def test_the_saison_keeps_nothing_of_its_spielplan_and_the_neighbour_everything(self, mongo_replica_set_url: str):
        """Drop any removal, or empty its `db_filter`, and this fails; with one season seeded, the filters' half never does."""

        async with on_a_seeded_saison(mongo_replica_set_url, seed=BESIDE_A_NEIGHBOUR) as (database, _):
            neighbour_drawn = await draw(database, saison_id=NEIGHBOUR_SAISON_ID)
            # Demoted to `past` after its draw: what an unscoped removal takes from a finished season is
            # the fixture set its league table is scored from on every read.
            await database[Collection.SAISONS].update_one({"_id": NEIGHBOUR_SAISON_ID}, {"$set": {"status": "past"}})
            await call_draw(
                database,
            )
            await a_record_of_each_kind_on_both_saisons(database)

            await call_undraw(
                database,
            )

            subject = await the_saison_now(database)
            neighbour = await the_saison_now(database, saison_id=NEIGHBOUR_SAISON_ID)

        assert neighbour_drawn.spiele > 0, "the neighbour was drawn nothing, so its survival proves nothing"
        assert subject == {
            "spieltage": 0,
            "spiele": 0,
            "spielbestaetigungen": 0,
            "spielberichte": 0,
            "aufstellungen": 0,
            "pictures": 0,
            "watermark": None,
        }, (
            "the season keeps part of its draw: an undraw is these rows GONE, a record naming a removed fixture would name "
            "nothing, and a watermark left standing reads the season as drawn while it holds nothing"
        )
        assert neighbour == {
            "spieltage": neighbour_drawn.spieltage,
            "spiele": neighbour_drawn.spiele,
            "spielbestaetigungen": 1,
            "spielberichte": 1,
            "aufstellungen": 1,
            "pictures": 1,
            "watermark": {"generated_at": TODAY},
        }, "the undraw reached the season beside it, whose finished table is scored off these rows"


class TestAnAbortedUndrawLeavesAllThreeStanding:
    """The two removals and the watermark clear are one transaction, so a clear that falls takes both removals back."""

    async def test_the_saison_keeps_its_spiele_its_spieltage_and_its_watermark(self, mongo_replica_set_url: str):
        """Move the watermark clear outside the callback and this fails: the season is left holding no schedule while claiming one."""

        async with on_a_seeded_saison(mongo_replica_set_url, mutates_schema=True) as (database, _):
            drawn = await draw(
                database,
            )

            # Narrowed after the draw, so what falls is the `$unset` itself -- by which point both
            # removals have run.
            await refuse_writes_breaking(database, Collection.SAISONS, WATERMARK_REQUIRED)

            with pytest.raises(OperationFailure) as failure:
                await call_undraw(
                    database,
                )

            counts = await counts_now(database)
            watermark = await watermark_now(database)

        write_error = server_code(failure.value)

        # On the code, so this cannot pass because the undraw fell before it removed anything.
        assert write_error == DOCUMENT_VALIDATION_FAILED, f"expected the validator to refuse the write, got {write_error}"
        assert counts == drawn, "a rolled-back undraw removed rows"
        assert watermark == {"generated_at": TODAY}


class TestTheWindowIsReachedThroughTheRoute:
    """The undraw's window as the endpoint wires it, reading its fixtures' recorded facts inside the transaction."""

    async def test_a_single_recorded_spiel_keeps_the_whole_spielplan(self, mongo_replica_set_url: str):
        """Count these off anything but the stored rows and this fails."""

        # The season drawn, one fixture called off, which `has_taken_place` reads as untouched, then the undraw asked for.
        async with on_a_seeded_saison(mongo_replica_set_url) as (database, _):
            drawn = await draw(
                database,
            )
            await database[Collection.SPIELE].update_one({"spiel_nr": 1}, {"$set": {"sonderereignis": "ausgefallen"}})

            refused = await refused_code(
                call_undraw(
                    database,
                )
            )
            counts = await counts_now(database)

        assert refused == Code.SPIELPLAN_SPIELE_RECORDED
        assert counts == drawn

    @pytest.mark.parametrize(
        ("today", "refused"),
        [
            pytest.param("2026-07-31", COMMITTED, id="the day before its first"),
            pytest.param("2026-08-01", Code.SPIELPLAN_UNDRAW_OUTSIDE_ITS_WINDOW, id="its first day"),
        ],
    )
    async def test_an_active_saison_keeps_its_spielplan_from_its_first_day_on(self, mongo_replica_set_url: str, today: str, refused: str):
        """Judged on another day than Berlin's now, or on the status alone, a running season loses its matches at one press."""

        async with on_a_seeded_saison(mongo_replica_set_url) as (database, _):
            await call_draw(
                database,
            )
            await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"status": "active", "start_date": "2026-08-01"}})

            answered = await outcome_of(call_undraw(database, now=clock_of(today)))

        assert answered == refused


class TestAnUndrawTellsWhoWasToldOfAMatch:
    """The parties the pass asked about a match, which the undraw takes from them without a pass ever coming by again."""

    async def test_both_clubs_and_the_schiedsrichter_hear_that_it_no_longer_holds(self, mongo_replica_set_url: str):
        """Left out, two teams and a referee stand on a ground for a match nobody holds any more."""

        async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
            # The second match lies past the window the pass asks in, so nobody was told of it.
            await the_league(
                database,
                spiele=[a_spiel(SPIEL, 1, NEXT_WEEK), a_spiel(ObjectId("6890a1b2c3d4e5f6077500d2"), 2, "2126-06-01")],
            )
            await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"start_date": NEXT_WEEK}})
            asked = await sweep(
                database,
            )

            await call_undraw(database, now=PASS_NOW)

            owed = [(mail.data.model_dump(), mail.to) for mail in await drained(database, now=PASS_NOW)]
            left = await database[Collection.SPIELE].count_documents({"saison_id": SAISON_ID})

        assert left == 0
        assert {data["appointment"]["date"] for data, _ in owed} == {NEXT_WEEK}
        assert sorted(to for data, to in owed if data["kind"] == "spiel_moved" and not data["stays"]) == asked.told("spiel_request")
        assert (
            [to for data, to in owed if data["kind"] == "spiel_einteilung_lifted"] == asked.told("spiel_einteilung") == [SCHIEDSRICHTER_EMAIL]
        )
        assert len(owed) == len(asked.told("spiel_request")) + 1, "somebody was told twice, or told something else"


def seeding_payload(stored: dict[str, Any], team_id: ObjectId) -> FLPatchSpielDataPayload:
    """The editor's save taking a bracket slot over, every field stated as the save writes wholesale."""

    return FLPatchSpielDataPayload.model_validate(
        {
            "sonderereignis": None,
            "team1": {"team_id": team_id, "tore": None},
            "team2": None,
            "elfmeterschiessen": None,
            "date": None,
            "time": None,
            "spielort": None,
            "schiedsrichter": None,
            "version": stored["version"],
        }
    )


class TestABracketSlotSeededByHandKeepsTheWholeSpielplan:
    """Pre-season work a `future` season holds, the one status either destructive window opens on, so open while such work is likeliest."""

    async def test_the_undraw_is_refused(self, mongo_replica_set_url: str):
        """Drop the four side fields from `RECORDED_FACT_FIELDS` and this fails: the undraw answers 200 and the seeding is gone."""

        # The season drawn, its first knockout slot seeded through the fixture patch rather than by hand, then the undraw asked for.
        async with on_a_seeded_saison(mongo_replica_set_url) as (database, _):
            await call_draw(
                database,
            )

            slot = await database[Collection.SPIELE].find_one(
                {"saison_id": SAISON_ID, "saison_phase": {"$ne": "gruppenphase"}}, sort=[("spiel_nr", 1)]
            )
            assert slot is not None, "the draw wrote no knockout fixture, so there is no slot to seed"
            assert slot["team1"] is None and slot["team1_quelle"] is not None, "the draw left this slot occupied, so seeding it proves nothing"

            entered = await database[Collection.SAISON_TEAMS].find_one({"saison_id": SAISON_ID}, sort=[("_id", 1)])
            assert entered is not None, "the season holds no club to seed the slot with"

            await call_patch(database, slot["_id"], seeding_payload(slot, entered["team_id"]), now=NOW)

            refused = await refused_code(
                call_undraw(
                    database,
                )
            )
            stored = await database[Collection.SPIELE].find_one({"_id": slot["_id"]}) or {}

        assert stored.get("team1") is not None
        assert stored["team1"]["team_id"] == entered["team_id"]
        assert stored.get("team1_quelle") is None
        assert refused == Code.SPIELPLAN_SPIELE_RECORDED
