from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import OperationFailure

from app.api.saisons.schemas import FLSaisonRules
from app.api.spiele.crud import bracket_faults_of
from app.api.spiele.schemas import (
    FLBracketFault,
    FLBracketFaultClash,
    FLSpielJoinedInternalListAdapter,
)
from app.api.spiele.services import (
    build_spiele_pipeline,
)
from app.core import clock
from app.core.codes import Code
from app.core.collections import Collection
from app.core.crud import aggregate_many_from_db
from app.core.exceptions import APIError
from tests import documents
from tests.database import DOCUMENT_VALIDATION_FAILED, a_clean_database, refuse_writes_breaking
from tests.erasure import erased
from tests.handles import wired
from tests.isolation import InterleavedCollection, outcome_of, refused_code
from tests.spiel_saves import (
    ADOPTED_AT,
    ALPHA,
    BETA,
    DELTA,
    GAMMA,
    HALBFINALE,
    HALBFINALE_NR,
    SAISON_ID,
    SCHIEDSRICHTER,
    SCHIEDSRICHTER_RETIRED,
    SCHIEDSRICHTER_UNCONFIRMED,
    SEEDED_VERSION,
    SPIELORT,
    SPIELORT_RETIRED,
    SPIELTAG_GRUPPE,
    SPIELTAG_HALBFINALE,
    SPIELTAG_VIERTELFINALE,
    SPIELTAGE,
    VIERTELFINALE,
    VIERTELFINALE_NR,
    a_bracket_with_spielberichte,
    an_open_bracket,
    bracket_saison,
    call_patch,
    payload_for,
    side,
    spiel_document,
    spielberichte_now,
    spiele_now,
    the_saison,
    with_spielberichte,
)
from tests.team_writes import record_the_austritt
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_spiele_write_test")


HELD = ObjectId("6890a1b2c3d4e5f607220013")
FILLING = ObjectId("6890a1b2c3d4e5f607220014")
GRUPPE_DECIDER = ObjectId("6890a1b2c3d4e5f607220015")
GRUPPE_BESIDE = ObjectId("6890a1b2c3d4e5f607220016")
HALBFINALE_FROM_GRUPPE = ObjectId("6890a1b2c3d4e5f607220017")
HELD_OTHER = ObjectId("6890a1b2c3d4e5f607220018")
HALBFINALE_OPEN = ObjectId("6890a1b2c3d4e5f607220019")

HELD_NR = 11
FILLING_NR = 12
GRUPPE_DECIDER_NR = 21
GRUPPE_BESIDE_NR = 22
HALBFINALE_FROM_GRUPPE_NR = 25
HELD_OTHER_NR = 13
HALBFINALE_OPEN_NR = 6

# A knockout round's matchday, whose fixtures seeded without a `quelle` hold sides set by hand: a save may field
# another club there, where a group fixture keeps the clubs the draw gave it.
BY_HAND = SPIELTAG_VIERTELFINALE


def a_gruppe_fed_semi_final(*, tore: tuple[int | None, int | None]) -> list[dict[str, Any]]:
    """Group A played out and a semi-final wired to its first place, Beta."""

    return [
        spiel_document(
            spiel_id=GRUPPE_DECIDER,
            spiel_nr=GRUPPE_DECIDER_NR,
            spieltag_id=SPIELTAG_GRUPPE,
            team1=side(ALPHA, 0),
            team2=side(BETA, 3),
            ergebnis="0:3",
        ),
        # Gamma wins too, so it is the club below Beta.
        spiel_document(
            spiel_id=GRUPPE_BESIDE,
            spiel_nr=GRUPPE_BESIDE_NR,
            spieltag_id=SPIELTAG_GRUPPE,
            team1=side(GAMMA, 1),
            team2=side(DELTA, 0),
            ergebnis="1:0",
        ),
        spiel_document(
            spiel_id=HALBFINALE_FROM_GRUPPE,
            spiel_nr=HALBFINALE_FROM_GRUPPE_NR,
            spieltag_id=SPIELTAG_HALBFINALE,
            team1=side(BETA, tore[0]),
            team2=side(DELTA, tore[1]),
            ergebnis=None if tore[0] is None else f"{tore[0]}:{tore[1]}",
            team1_quelle={"type": "gruppe", "gruppe": "A", "platz": 1},
        ),
    ]


def one_spieltag(
    *,
    opponent: ObjectId | None,
    ergebnis: str | None,
    tore: tuple[int | None, int | None],
    sonderereignis: str | None = None,
    spieltag_id: ObjectId = SPIELTAG_GRUPPE,
) -> list[dict[str, Any]]:
    """Two fixtures on one matchday, the group's unless named: Alpha stands in the first, and the second is about to field it."""

    held = spiel_document(
        spiel_id=HELD,
        spiel_nr=HELD_NR,
        spieltag_id=spieltag_id,
        team1=side(ALPHA, tore[0]),
        team2=None if opponent is None else side(opponent, tore[1]),
        ergebnis=ergebnis,
    )

    return [
        {**held, "sonderereignis": sonderereignis},
        spiel_document(
            spiel_id=FILLING,
            spiel_nr=FILLING_NR,
            spieltag_id=spieltag_id,
            team1=side(GAMMA),
            team2=side(DELTA),
        ),
    ]


def two_held_spiele(*, spieltag_id: ObjectId = SPIELTAG_GRUPPE) -> list[dict[str, Any]]:
    """Three fixtures on one matchday, Alpha in the first and Beta in the second, distinct scorelines showing a `$set` gone astray."""

    return [
        spiel_document(
            spiel_id=HELD,
            spiel_nr=HELD_NR,
            spieltag_id=spieltag_id,
            team1=side(ALPHA, 2),
            team2=side(GAMMA, 1),
            ergebnis="2:1",
        ),
        spiel_document(
            spiel_id=HELD_OTHER,
            spiel_nr=HELD_OTHER_NR,
            spieltag_id=spieltag_id,
            team1=side(BETA, 4),
            team2=side(DELTA, 0),
            ergebnis="4:0",
        ),
        # Both slots unresolved: every club already stands on a fixture above, so a side seeded here
        # would be a double entry before the test made one.
        spiel_document(
            spiel_id=FILLING,
            spiel_nr=FILLING_NR,
            spieltag_id=spieltag_id,
            team1=None,
            team2=None,
        ),
    ]


# Deliberately in no collection, so "the id names nothing" is a case no seeded row can mask.
SPIELORT_UNKNOWN = ObjectId("6890a1b2c3d4e5f6072200b9")


def booking(spielort_id: ObjectId, mietpreis: int = 80) -> dict[str, Any]:
    """A venue as a fixture stores it: the ground and this fixture's rent, its name joined at read."""

    return {"spielort_id": spielort_id, "mietpreis": mietpreis}


def assignment(schiedsrichter_id: ObjectId | None, payment: int = 20) -> dict[str, Any]:
    """A referee as a fixture stores them, the venue's `booking` counterpart: the fee is this fixture's, the name joined at read."""

    return {"schiedsrichter_id": schiedsrichter_id, "payment": payment}


def one_spielort_twice() -> list[dict[str, Any]]:
    """Two group fixtures at one ground on one matchday, the first abandoned."""

    spielort = booking(SPIELORT)

    held = spiel_document(spiel_id=HELD, spiel_nr=HELD_NR, spieltag_id=SPIELTAG_GRUPPE, team1=side(ALPHA), team2=side(BETA))
    filling = spiel_document(spiel_id=FILLING, spiel_nr=FILLING_NR, spieltag_id=SPIELTAG_GRUPPE, team1=side(GAMMA), team2=side(DELTA))

    return [{**held, "spielort": spielort, "sonderereignis": "abgebrochen"}, {**filling, "spielort": spielort}]


@asynccontextmanager
async def on_a_seeded_saison(
    url: str, *, spiele: list[dict[str, Any]], mutates_schema: bool = False
) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The season seeded on a clean database, `mutates_schema=True` where the case attaches a validator."""

    async with a_clean_database(url, DATABASE_NAME, mutates_schema=mutates_schema) as (client, database):
        await the_saison(database, spiele)

        yield database, client


class TestTheBookingReadAsksWhoUsedTheGround:
    """The booking query's mapping, against a real read: set membership elsewhere cannot show which half a member falls in."""

    async def test_an_abandoned_spiel_still_holds_its_slot(self, mongo_replica_set_url: str):
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=one_spielort_twice()) as (database, client):
            # At 18:30, off the hour both are seeded at: a claim the fixture already made is judged by nobody.
            spiel_data = await payload_for(database, FILLING, time="18:30:00")

            answered = await refused_code(call_patch(database, client, FILLING, spiel_data))

        assert answered == Code.SPIEL_DOUBLE_BOOKED


def an_unbooked_spieltag(*, spieltag_id: ObjectId = SPIELTAG_GRUPPE) -> list[dict[str, Any]]:
    """`one_spieltag`'s two fixtures with nothing booked, so a booking a test makes is the only one in the season."""

    return one_spieltag(opponent=BETA, ergebnis=None, tore=(None, None), spieltag_id=spieltag_id)


class TestTheBookingRefusalIsReachedThroughTheRoute:
    """That `find_booking_refusal` is wired, not merely written: an unwired refusal is a green suite and a dead rule."""

    async def test_booking_a_ground_no_row_answers_to_is_refused(self, mongo_replica_set_url: str):
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=an_unbooked_spieltag()) as (database, client):
            spiel_data = await payload_for(database, FILLING, spielort={"spielort_id": SPIELORT_UNKNOWN, "mietpreis": 80})

            code = await refused_code(call_patch(database, client, FILLING, spiel_data))
            spiele = await spiele_now(database)

        assert code == Code.BOOKING_UNKNOWN_RESOURCE
        # The whole save is taken back, so the booking does not land without the rule that judges it.
        assert spiele[FILLING_NR]["spielort"] is None

    async def test_booking_a_schiedsrichter_whose_person_has_not_confirmed_is_refused(self, mongo_replica_set_url: str):
        """The confirmation is read off the referee's own record in the save's transaction, never off the payload."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=an_unbooked_spieltag()) as (database, client):
            assigned = {"schiedsrichter_id": SCHIEDSRICHTER_UNCONFIRMED, "payment": 20}
            spiel_data = await payload_for(database, FILLING, schiedsrichter=assigned)

            code = await refused_code(call_patch(database, client, FILLING, spiel_data))
            spiele = await spiele_now(database)

        assert (code, spiele[FILLING_NR]["schiedsrichter"]) == (Code.BOOKING_UNCONFIRMED_SCHIEDSRICHTER, None)

    @pytest.mark.parametrize(
        "kept",
        [
            pytest.param({"spielort": booking(SPIELORT_RETIRED)}, id="retired-venue"),
            pytest.param({"schiedsrichter": assignment(SCHIEDSRICHTER_RETIRED)}, id="retired-referee"),
        ],
    )
    async def test_lifting_a_call_off_books_the_row_it_kept_again(self, mongo_replica_set_url: str, kept: dict[str, Any]):
        """The lift books the venue or referee the call-off kept, so one retired since is refused as a fresh booking of it would be."""

        held, filling = an_unbooked_spieltag()
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=[held, {**filling, **kept, "sonderereignis": "ausgefallen"}]) as (
            database,
            client,
        ):
            spiel_data = await payload_for(database, FILLING, sonderereignis=None)

            code = await refused_code(call_patch(database, client, FILLING, spiel_data))
            spiele = await spiele_now(database)

        assert (code, spiele[FILLING_NR]["sonderereignis"]) == (Code.BOOKING_UNKNOWN_RESOURCE, "ausgefallen")

    async def test_a_live_spielort_and_schiedsrichter_are_stored_as_the_payload_books_them(self, mongo_replica_set_url: str):
        """End to end: the ground, the rent, the referee and their fee are the payload's, and the document holds nothing the read joins."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=an_unbooked_spieltag()) as (database, client):
            spiel_data = await payload_for(
                database,
                FILLING,
                spielort={"spielort_id": SPIELORT, "mietpreis": 95},
                schiedsrichter={"schiedsrichter_id": SCHIEDSRICHTER, "payment": 35},
            )
            await call_patch(database, client, FILLING, spiel_data)

            spiele = await spiele_now(database)

        assert (spiele[FILLING_NR]["spielort"], spiele[FILLING_NR]["schiedsrichter"]) == (
            booking(SPIELORT, mietpreis=95),
            assignment(SCHIEDSRICHTER, payment=35),
        )


# An hour after the group fixtures' kick-off, at 18:00 in Berlin on their day.
AFTER_THE_GRUPPE_ANPFIFF = datetime(2026, 3, 15, 19, tzinfo=clock.GERMANY)


class TestASchiedsrichterAndAufstellungEntriesNamingNobody:
    """Only an erasure makes them, on a played fixture: a save putting it back among those to come drops them."""

    @pytest.mark.parametrize(
        ("time", "kept"), [pytest.param("18:30:00", True, id="still-played"), pytest.param("20:00:00", False, id="to-come")]
    )
    async def test_a_re_timing_keeps_them_on_a_played_spiel_and_drops_them_on_one_to_come(
        self, mongo_replica_set_url: str, time: str, kept: bool
    ):
        """A match to come holds nobody it cannot name: kept, the slot reads as booked and the Startelf holds a place no club can fill."""

        named = ObjectId()

        held, filling = an_unbooked_spieltag()
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=[held, {**filling, "schiedsrichter": assignment(None)}]) as (
            database,
            client,
        ):
            stored = await database[Collection.SPIELE].find_one({"_id": FILLING})
            assert stored is not None
            await database[Collection.AUFSTELLUNGEN].insert_one(
                documents.aufstellung_document(stored, GAMMA, starters=[None, named], bench=[None])
            )
            spiel_data = await payload_for(database, FILLING, time=time)
            await call_patch(database, client, FILLING, spiel_data, now=AFTER_THE_GRUPPE_ANPFIFF)
            aufstellung = await database[Collection.AUFSTELLUNGEN].find_one({"spiel_id": FILLING})
            spiele = await spiele_now(database)

        assert aufstellung is not None
        assert (spiele[FILLING_NR]["schiedsrichter"], [entry["spieler_id"] for entry in aufstellung["spieler"]]) == (
            (assignment(None), [None, named, None]) if kept else (None, [named])
        )

    @pytest.mark.parametrize("first", [pytest.param("erasure", id="the-erasure-first"), pytest.param("save", id="the-save-first")])
    async def test_an_erasure_beside_a_re_timing_leaves_the_spiel_to_come_naming_nobody_neither_way(
        self, mongo_replica_set_url: str, first: str
    ):
        """The erasure writes the line-up alone and the save the fixture, so without a write in common a starter nobody can name stays."""

        pupil, named = ObjectId(), ObjectId()

        held, filling = an_unbooked_spieltag()
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=[held, filling]) as (database, client):
            await database[Collection.SPIELER].insert_one(documents.spieler_document(pupil, "Ida", "Ilg"))
            stored = await database[Collection.SPIELE].find_one({"_id": FILLING})
            assert stored is not None
            await database[Collection.AUFSTELLUNGEN].insert_one(documents.aufstellung_document(stored, GAMMA, starters=[pupil, named]))
            spiel_data = await payload_for(database, FILLING, time="20:00:00")

            async def erase() -> None:
                await erased(database, client, f"{pupil}@schule.example", germany_now=AFTER_THE_GRUPPE_ANPFIFF)

            async def save(aufstellungen: Any = None) -> None:
                await call_patch(database, client, FILLING, spiel_data, now=AFTER_THE_GRUPPE_ANPFIFF, aufstellungen=aufstellungen)

            # Each lands inside the other at the other's first write to a line-up, after its snapshot read the fixture.
            if first == "erasure":
                interleaved = InterleavedCollection(database[Collection.AUFSTELLUNGEN], erase, before="update_many")
                await save(interleaved)
            else:
                interleaved = InterleavedCollection(database[Collection.AUFSTELLUNGEN], save, before="update_many")
                await erased(
                    database, client, f"{pupil}@schule.example", germany_now=AFTER_THE_GRUPPE_ANPFIFF, aufstellungen_collection=interleaved
                )

            aufstellung = await database[Collection.AUFSTELLUNGEN].find_one({"spiel_id": FILLING})
            spiele = await spiele_now(database)

        assert aufstellung is not None
        assert (spiele[FILLING_NR]["time"], [entry["spieler_id"] for entry in aufstellung["spieler"]]) == ("20:00:00", [named])

    async def test_the_schiedsrichters_erasure_inside_a_save_newly_booking_them_refuses_the_booking(self, mongo_replica_set_url: str):
        """The erasure reads no booking the save has yet to commit, so only the save's write to the referee's row makes the two conflict."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=an_unbooked_spieltag()) as (database, client):
            spiel_data = await payload_for(database, FILLING, schiedsrichter=assignment(SCHIEDSRICHTER))

            async def erase() -> None:
                await erased(database, client, f"schiedsrichter.{SCHIEDSRICHTER}@example.com", germany_now=BEFORE_THE_GRUPPE_DAY)

            # After the save's judgement read the referee's row, before its first write.
            interleaved = InterleavedCollection(database[Collection.SPIELE], erase, before="find_one_and_update")
            outcome = await outcome_of(call_patch(database, client, FILLING, spiel_data, now=BEFORE_THE_GRUPPE_DAY, spiele=interleaved))
            spiele = await spiele_now(database)

        assert (outcome, spiele[FILLING_NR]["schiedsrichter"]) == (Code.BOOKING_UNKNOWN_RESOURCE, None)


class TestTheStateRefusalIsReachedThroughTheRoute:
    """Each state refusal, asked by the write itself."""

    async def test_tore_on_a_spiel_that_awards_nothing_are_refused(self, mongo_replica_set_url: str):
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=bracket_saison()) as (database, client):
            spiel_data = await payload_for(database, VIERTELFINALE, sonderereignis="ausgefallen", team1=side(ALPHA, 3), team2=side(BETA, 1))

            with pytest.raises(APIError) as refused:
                await call_patch(database, client, VIERTELFINALE, spiel_data)

            spiele = await spiele_now(database)

        assert refused.value.error_code == Code.STATE_ERGEBNIS_ON_A_NON_EVENT
        # The whole save is taken back, so the event does not land without the refusal that judges it.
        assert spiele[VIERTELFINALE_NR]["sonderereignis"] is None

    async def test_a_level_gruppe_ergebnis_without_its_elfmeterschiessen_is_refused(self, mongo_replica_set_url: str):
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=two_held_spiele()) as (database, client):
            await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"rules.points": documents.elfmeterschiessen_points()}})
            before = await spiele_now(database)
            spiel_data = await payload_for(database, HELD, team1=side(ALPHA, 1), team2=side(GAMMA, 1))

            outcome = await outcome_of(call_patch(database, client, HELD, spiel_data))
            after = await spiele_now(database)

        assert outcome == Code.PAYLOAD_REFUSED
        assert after[HELD_NR] == before[HELD_NR]


class TestASonderereignisOverAStoredErgebnisIsSaved:
    """A forfeit, an annulment or an abandonment replaces the score that stood, which the dry run names, so none is refused for it."""

    @pytest.mark.parametrize(
        ("sonderereignis", "tore", "ergebnis"),
        [
            # The season's forfeit award, whatever the scoreline the editor still shows.
            pytest.param("nichtantreten_team1", (2, 1), "0:3", id="nichtantreten_team1"),
            pytest.param("nichtantreten_team2", (2, 1), "3:0", id="nichtantreten_team2"),
            pytest.param("abgebrochen", (2, 1), "2:1", id="abgebrochen"),
            # No result at all: the editor clears the goals, which these events refuse.
            pytest.param("ausgefallen", (None, None), None, id="ausgefallen"),
            pytest.param("annulliert", (None, None), None, id="annulliert"),
        ],
    )
    async def test_the_sonderereignis_lands_over_a_played_gruppe_spiel(
        self, mongo_replica_set_url: str, sonderereignis: str, tore: tuple[int | None, int | None], ergebnis: str | None
    ):
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=two_held_spiele()) as (database, client):
            spiel_data = await payload_for(
                database, HELD, sonderereignis=sonderereignis, team1=side(ALPHA, tore[0]), team2=side(GAMMA, tore[1])
            )
            await call_patch(database, client, HELD, spiel_data)

            spiele = await spiele_now(database)

        assert (spiele[HELD_NR]["sonderereignis"], spiele[HELD_NR]["ergebnis"]) == (sonderereignis, ergebnis)


class TestTheSpielRulesAreReachedThroughTheRoute:
    """That the wiring, the result-removal and the occupancy rules are wired: each is otherwise tested as a pure function alone."""

    @pytest.mark.parametrize(
        ("spiele", "spiel_id", "overrides", "error_code"),
        [
            # Its club kept and a group's place as the source, which every other wiring rule passes: a match feeding it, or
            # a side emptied beside the source, is refused by a rule of its own as well.
            pytest.param(
                an_unbooked_spieltag(),
                FILLING,
                {"team1_quelle": {"type": "gruppe", "gruppe": "A", "platz": 1}},
                Code.WIRING_UNSUPPORTED,
                id="a group fixture wired to a feeder",
            ),
            pytest.param(
                one_spieltag(opponent=BETA, ergebnis="2:1", tore=(2, 1), spieltag_id=BY_HAND),
                HELD,
                {"team2": None},
                Code.ERGEBNIS_SIDE_EMPTIED,
                id="a side holding goals emptied",
            ),
            pytest.param(
                an_unbooked_spieltag(spieltag_id=BY_HAND),
                FILLING,
                {"team1": side(GAMMA), "team2": side(GAMMA)},
                Code.SPIELTAG_OCCUPIED,
                id="one club fielded twice on the Spieltag",
            ),
        ],
    )
    async def test_the_save_is_refused_and_writes_nothing(
        self, mongo_replica_set_url: str, spiele: list[dict[str, Any]], spiel_id: ObjectId, overrides: dict[str, Any], error_code: Code
    ):
        """A rule computed and discarded at the call site reads green beside its pure tests, and the save stores what it forbids."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=spiele) as (database, client):
            before = await spiele_now(database)
            spiel_data = await payload_for(database, spiel_id, **overrides)

            with pytest.raises(APIError) as refused:
                await call_patch(database, client, spiel_id, spiel_data)

            after = await spiele_now(database)

        assert refused.value.error_code == error_code
        assert after == before, "a refused save wrote something"


class TestAFinishedSaisonsSpielIsRefused:
    """Through the route: a finished season's record, its bracket included, is closed to the save."""

    @pytest.mark.parametrize(
        "sonderereignis",
        [
            pytest.param(None, id="a result"),
            # A gate stops the write before any box means anything, so a box's fault never stands in its place.
            pytest.param("ausgefallen", id="goals on a called-off match"),
        ],
    )
    async def test_an_ergebnis_on_a_past_saison_is_refused_and_writes_nothing(self, mongo_replica_set_url: str, sonderereignis: str | None):
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=bracket_saison()) as (database, client):
            await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"status": "past"}})
            before = await spiele_now(database)
            spiel_data = await payload_for(database, VIERTELFINALE, sonderereignis=sonderereignis, team1=side(ALPHA, 4), team2=side(BETA, 0))

            with pytest.raises(APIError) as refused:
                await call_patch(database, client, VIERTELFINALE, spiel_data)

            after = await spiele_now(database)

        assert refused.value.error_code == Code.SAISON_PAST
        assert after == before, "a refused save wrote something"


# A month past the request's clock, `ADOPTED_AT`: the season has not started when the save judges.
A_START_TO_COME = "2026-06-01"


class TestASaisonNotYetStartedTakesNoErgebnis:
    """Through the route, read off the season's stored start; a call-off still saves."""

    @pytest.mark.parametrize(
        ("overrides", "refused"),
        [
            pytest.param({"team1": side(ALPHA, 2), "team2": side(BETA, 1)}, True, id="goals"),
            pytest.param({"sonderereignis": "ausgefallen"}, False, id="a call-off"),
        ],
    )
    async def test_a_record_of_play_is_refused_and_writes_nothing(self, mongo_replica_set_url: str, overrides: dict[str, Any], refused: bool):
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=one_spieltag(opponent=BETA, ergebnis=None, tore=(None, None))) as (
            database,
            client,
        ):
            await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"start_date": A_START_TO_COME}})
            before = await spiele_now(database)
            spiel_data = await payload_for(database, HELD, **overrides)

            code: Code | None = None
            try:
                await call_patch(database, client, HELD, spiel_data)
            except APIError as refusal:
                code = refusal.error_code

            after = await spiele_now(database)

        assert code == (Code.ERGEBNIS_BEFORE_SAISON_START if refused else None)
        if refused:
            assert after == before, "a refused save wrote something"
        else:
            assert after[HELD_NR]["sonderereignis"] == "ausgefallen", "a call-off before the start was not saved"


# The day Gamma is out of the season, which is also the day a fixture is moved onto below: the rule
# reads `date < departed_from`, so the boundary is the value an off-by-one comparison gets wrong.
GAMMA_DEPARTED_FROM = "2026-03-20"

GAMMA_AUSTRITT = {"type": "disqualifikation", "reason": "Nicht angetreten zum Spieltag", "date": GAMMA_DEPARTED_FROM}


class TestTheEligibilityRefusalIsReachedThroughTheRoute:
    """That `find_eligibility_refusal` is wired, and judges the membership `pull_saison_membership` returns, which other tests build by hand."""

    async def test_a_spiel_moved_onto_its_own_occupants_austritt_is_judged_as_a_newly_fielded_team_is(self, mongo_replica_set_url: str):
        """Both sides stay exactly as stored and only `date` moves, which is the save `stays` would otherwise skip."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=an_unbooked_spieltag()) as (database, client):
            await database[Collection.SAISON_TEAMS].update_one({"team_id": GAMMA}, {"$set": {"austritt": GAMMA_AUSTRITT}})
            spiel_data = await payload_for(database, FILLING, date=GAMMA_DEPARTED_FROM)

            code = await refused_code(call_patch(database, client, FILLING, spiel_data))
            spiele = await spiele_now(database)

        assert code == Code.ELIGIBILITY_DISQUALIFIED
        # Nothing written: the judgement runs inside the transaction's callback.
        assert spiele[FILLING_NR]["date"] == SPIELTAGE[SPIELTAG_GRUPPE][1]


# Ahead of the group fixtures' day, so a notice about their slot is still owed.
BEFORE_THE_GRUPPE_DAY = datetime(2026, 3, 5, 12, tzinfo=clock.GERMANY)


class TestTheLogTellsAnErgebnisFromARedating:
    @pytest.mark.parametrize(
        ("moved", "action"),
        [
            pytest.param({"team1": side(ALPHA, 2), "team2": side(BETA, 3)}, "spiel.ergebnis_changed", id="a result"),
            pytest.param({"time": "16:30:00"}, "spiel.changed", id="a re-dating"),
        ],
    )
    async def test_a_save_writes_one_row_naming_the_spiel_and_which_it_was(
        self, mongo_replica_set_url: str, moved: dict[str, Any], action: str
    ):
        """A row holds neither value, so its action alone says a result moved, and only its season and number say on which fixture."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=bracket_saison()) as (database, client):
            await call_patch(database, client, VIERTELFINALE, await payload_for(database, VIERTELFINALE, **moved))
            rows = database[Collection.ACTION_LOG].find({"action": {"$in": ["spiel.changed", "spiel.ergebnis_changed"]}})
            logged = [(row["action"], row["record_id"], row["saison_id"], row["spiel_nr"], row["label"]) async for row in rows]

        assert logged == [(action, VIERTELFINALE, SAISON_ID, VIERTELFINALE_NR, None)]


class TestAPostponedSpiel:
    async def test_a_day_past_its_spieltag_moves_that_spieltags_end_and_raises_its_version(self, mongo_replica_set_url: str):
        """An end left behind dates the matchday wrongly on every page, and an unraised version lets an open editor put it back."""

        later = clock.days_after(day=SPIELTAGE[SPIELTAG_VIERTELFINALE][1], days=9)

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=bracket_saison()) as (database, client):
            before = await database[Collection.SPIELTAGE].find_one({"_id": SPIELTAG_VIERTELFINALE})
            await call_patch(database, client, VIERTELFINALE, await payload_for(database, VIERTELFINALE, date=later))
            after = await database[Collection.SPIELTAGE].find_one({"_id": SPIELTAG_VIERTELFINALE})

        assert before is not None and after is not None
        assert after == {**before, "end": later, "version": before["version"] + 1}


class TestAnElfmeterschiessenIsStoredAsItsCounts:
    async def test_a_level_knockout_spiel_saved_with_an_elfmeterschiessen_stores_the_two_counts_alone(self, mongo_replica_set_url: str):
        """The winner is read off the counts on every read: one stored beside them could contradict them."""

        quarter, semi = bracket_saison()
        unplayed = {**semi, "team1": side(BETA), "team2": side(GAMMA), "ergebnis": None, "elfmeterschiessen": None}

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=[quarter, unplayed]) as (database, client):
            spiel_data = await payload_for(
                database, HALBFINALE, team1=side(BETA, 2), team2=side(GAMMA, 2), elfmeterschiessen={"team1": 4, "team2": 3}
            )
            await call_patch(database, client, HALBFINALE, spiel_data)

            stored = (await spiele_now(database))[HALBFINALE_NR]

        assert (stored["ergebnis"], stored["elfmeterschiessen"]) == ("2:2", {"team1": 4, "team2": 3})


# The quarter-final corrected so Alpha won it, which hands Alpha the semi-final's first slot.
OVERTURNED = {"team1": side(ALPHA, 3), "team2": side(BETA, 1)}


class TestASavedErgebnisCarriesThroughTheBracket:
    async def test_a_corrected_ergebnis_refills_the_slot_and_keeps_the_call_off_beside_it(self, mongo_replica_set_url: str):
        """Alpha replaces Beta in the semi-final, which stays called off: the event names neither club."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=an_open_bracket(sonderereignis="ausgefallen")) as (database, client):
            spiel_data = await payload_for(database, VIERTELFINALE, **OVERTURNED)
            response = await call_patch(database, client, VIERTELFINALE, spiel_data)
            spiele = await spiele_now(database)

        assert spiele[VIERTELFINALE_NR]["ergebnis"] == "3:1"
        # The goals Alpha scored in the quarter-final stay there.
        assert (spiele[HALBFINALE_NR]["team1"], spiele[HALBFINALE_NR]["team2"]) == (side(ALPHA), side(GAMMA))
        assert spiele[HALBFINALE_NR]["sonderereignis"] == "ausgefallen"
        assert response.advanced_to == [HALBFINALE_NR]

    async def test_a_stale_slot_is_filled_by_a_save_changing_no_field_which_leaves_its_own_spiel_alone(self, mongo_replica_set_url: str):
        """The saved fixture's own write would raise its version, refusing every other open editor, and log a change nobody made."""

        # Beta won the quarter-final, but the semi-final still fields the club it beat.
        stale = an_open_bracket(team1=side(ALPHA))

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=stale) as (database, client):
            saved = await call_patch(database, client, VIERTELFINALE, await payload_for(database, VIERTELFINALE))
            spiele = await spiele_now(database)
            logged = [row["action"] async for row in database[Collection.ACTION_LOG].find({"record_id": VIERTELFINALE})]

        assert saved.advanced_to == [HALBFINALE_NR]
        assert spiele[HALBFINALE_NR]["team1"]["team_id"] == BETA
        assert (spiele[VIERTELFINALE_NR]["version"], saved.version, logged) == (stale[0]["version"], stale[0]["version"], [])


class TestALaterErgebnisStandsInTheWay:
    """No save deletes another match's result: the person removes it first, on that match, seeing it."""

    @pytest.mark.parametrize(
        "overrides",
        [
            pytest.param(OVERTURNED, id="the other club wins"),
            pytest.param({"sonderereignis": "spielverlust_team2"}, id="the winner is declared to have lost"),
            pytest.param({"team1": side(ALPHA), "team2": side(BETA)}, id="the result is taken back"),
        ],
    )
    async def test_the_save_is_refused_naming_it_and_writes_nothing(self, mongo_replica_set_url: str, overrides: dict[str, Any]):
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=bracket_saison()) as (database, client):
            before = await spiele_now(database)
            with pytest.raises(APIError) as refused:
                await call_patch(database, client, VIERTELFINALE, await payload_for(database, VIERTELFINALE, **overrides))
            after = await spiele_now(database)

        refusal = refused.value
        assert (refusal.status_code, refusal.error_code) == (409, Code.LATER_RESULT_STANDS)
        assert refusal.subject is not None and refusal.subject.bounds == {"spiel_nrs": [HALBFINALE_NR]}
        assert after == before, "a refused save wrote something"

    async def test_the_same_winner_by_another_score_saves(self, mongo_replica_set_url: str):
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=bracket_saison()) as (database, client):
            spiel_data = await payload_for(database, VIERTELFINALE, team1=side(ALPHA, 2), team2=side(BETA, 3))
            saved = await call_patch(database, client, VIERTELFINALE, spiel_data)
            spiele = await spiele_now(database)

        assert (spiele[VIERTELFINALE_NR]["ergebnis"], spiele[HALBFINALE_NR]["ergebnis"]) == ("2:3", "2:2")
        assert saved.advanced_to == []

    async def test_with_the_later_ergebnis_removed_first_the_correction_lands(self, mongo_replica_set_url: str):
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=bracket_saison()) as (database, client):
            removed = await payload_for(database, HALBFINALE, team1=side(BETA), team2=side(GAMMA), elfmeterschiessen=None)
            await call_patch(database, client, HALBFINALE, removed)
            await call_patch(database, client, VIERTELFINALE, await payload_for(database, VIERTELFINALE, **OVERTURNED))
            spiele = await spiele_now(database)

        assert (spiele[HALBFINALE_NR]["team1"]["team_id"], spiele[HALBFINALE_NR]["ergebnis"]) == (ALPHA, None)

    async def test_one_at_odds_with_the_bracket_already_holds_up_no_other_save(self, mongo_replica_set_url: str):
        """As an exit entered after a played semi-final leaves it: refused here, no result of the season could be saved until it is settled."""

        quarter, semi = bracket_saison()
        at_odds = [quarter, {**semi, "team1": side(ALPHA, 2)}]

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=at_odds) as (database, client):
            await call_patch(database, client, VIERTELFINALE, await payload_for(database, VIERTELFINALE, time="19:00:00"))
            spiele = await spiele_now(database)
            faults = await faults_now(database)

        assert (spiele[VIERTELFINALE_NR]["time"], spiele[HALBFINALE_NR]["ergebnis"]) == ("19:00:00", "2:2")
        assert [(fault.spiel_nr, fault.reason) for fault in faults if fault.reason == "result_stands"] == [(HALBFINALE_NR, "result_stands")]

    async def test_an_ergebnis_landing_under_the_correction_is_not_taken(self, mongo_replica_set_url: str):
        """The harm: a semi-final's result entered by another administrator in the same second, emptied by the quarter-final's correction."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=an_open_bracket()) as (database, client):

            async def rival() -> None:
                played = await payload_for(database, HALBFINALE, team1=side(BETA, 2), team2=side(GAMMA, 1))
                await call_patch(database, client, HALBFINALE, played)

            corrected = await payload_for(database, VIERTELFINALE, **OVERTURNED)
            # After the save's first read of the fixture, which its transaction's snapshot holds from then on.
            interleaved = InterleavedCollection(database[Collection.SPIELE], rival, after="find_one")
            outcome = await outcome_of(call_patch(database, client, VIERTELFINALE, corrected, spiele=interleaved))
            spiele = await spiele_now(database)

        assert outcome == Code.LATER_RESULT_STANDS
        assert (spiele[VIERTELFINALE_NR]["ergebnis"], spiele[HALBFINALE_NR]["ergebnis"]) == ("1:3", "2:1")


class TestAnAustrittMovesTheBracketAtOnce:
    """A disqualification dated back into the group phase takes the club's placing, and no other save need come first."""

    @pytest.mark.parametrize(
        ("tore", "fielded", "faulty"),
        [
            pytest.param((None, None), GAMMA, [], id="still to be played"),
            pytest.param((2, 1), BETA, [HALBFINALE_FROM_GRUPPE_NR], id="played, which the league decides on"),
        ],
    )
    async def test_the_club_below_takes_the_slot_unless_it_was_played(
        self, mongo_replica_set_url: str, tore: tuple[int | None, int | None], fielded: ObjectId, faulty: list[int]
    ):
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=a_gruppe_fed_semi_final(tore=tore)) as (database, _):
            await record_the_austritt(
                database,
                {**GAMMA_AUSTRITT, "date": SPIELTAGE[SPIELTAG_GRUPPE][1]},
                team_id=BETA,
                saison_id=SAISON_ID,
                today="2026-05-02",
                germany_now=ADOPTED_AT,
            )
            slot = (await spiele_now(database))[HALBFINALE_FROM_GRUPPE_NR]
            standing = [fault.spiel_nr for fault in await faults_now(database) if fault.reason == "result_stands"]

        assert (slot["team1"], standing) == (side(fielded, tore[0]), faulty)


class TestASaveOpenedOnAnOlderVersionIsRefused:
    """The editor's save carries the `version` it was served, and the save answers the one its next save sends."""

    async def test_a_save_on_the_version_the_first_save_raised_is_refused(self, mongo_replica_set_url: str):
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=bracket_saison()) as (database, client):
            opened = await payload_for(database, VIERTELFINALE, version=0)
            # A change of its own: a save storing what stands raises no version.
            first = await call_patch(database, client, VIERTELFINALE, opened.model_copy(update={"time": "19:00:00"}))
            with pytest.raises(APIError) as refused:
                await call_patch(database, client, VIERTELFINALE, opened.model_copy(update={"time": "20:00:00"}))

            spiele = await spiele_now(database)

        refusal = refused.value
        assert first.version == 1
        assert (refusal.status_code, refusal.error_code) == (409, Code.VERSION_STALE)
        assert (spiele[VIERTELFINALE_NR]["time"], spiele[VIERTELFINALE_NR]["version"]) == ("19:00:00", 1)

    async def test_a_save_storing_what_stands_conflicts_with_a_rival_save_landing_under_it(self, mongo_replica_set_url: str):
        """It writes no field of the fixture, so its anchor alone keeps it from answering saved on a version a rival has left."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=bracket_saison()) as (database, client):
            opened = await payload_for(database, VIERTELFINALE)

            async def rival() -> None:
                await call_patch(database, client, VIERTELFINALE, opened.model_copy(update={"time": "19:00:00"}))

            # After the save's first read of the fixture, which its transaction's snapshot holds from then on.
            interleaved = InterleavedCollection(database[Collection.SPIELE], rival, after="find_one")
            outcome = await outcome_of(call_patch(database, client, VIERTELFINALE, opened, spiele=interleaved))
            spiele = await spiele_now(database)

        assert outcome == Code.VERSION_STALE
        assert (spiele[VIERTELFINALE_NR]["time"], spiele[VIERTELFINALE_NR]["version"]) == ("19:00:00", 1)


class TestAMidFlightFailureTakesTheWholeSaveBack:
    async def test_neither_the_edit_nor_the_advancement_survives(self, mongo_replica_set_url: str):
        """A validator admitting Beta alone in the semi-final refuses the advancement, after the admin's own edit has landed."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=an_open_bracket(), mutates_schema=True) as (database, client):
            await refuse_writes_breaking(
                database,
                Collection.SPIELE,
                {"anyOf": [{"properties": {"spiel_nr": {"enum": [VIERTELFINALE_NR]}}}, {"properties": {"team1": {"enum": [side(BETA)]}}}]},
            )

            with pytest.raises(OperationFailure) as failure:
                await call_patch(database, client, VIERTELFINALE, await payload_for(database, VIERTELFINALE, **OVERTURNED))

            spiele = await spiele_now(database)

        code = failure.value.code

        # Asserted on the code, so this cannot pass because something failed before the first write.
        assert code == DOCUMENT_VALIDATION_FAILED, f"expected the validator to refuse the advancement, got code {code}"
        assert spiele[VIERTELFINALE_NR]["ergebnis"] == "1:3", "the admin's own edit outlived a rolled-back save"
        assert spiele[HALBFINALE_NR]["team1"]["team_id"] == BETA


def unplayed(spiel: dict[str, Any]) -> dict[str, Any]:
    """The fields a fixture holds before it is played, its sides without goals."""

    return {
        **{name: {**spiel[name], "tore": None} for name in ("team1", "team2") if spiel[name] is not None},
        "ergebnis": None,
        "elfmeterschiessen": None,
    }


class TestAReleaseEmptiesTheSideFieldedElsewhere:
    async def test_two_held_spiele_each_give_up_the_side_its_own_release_names(self, mongo_replica_set_url: str):
        """Written under one id, both releases would land on the first, leaving the second holding a club the payload also fields."""

        held = [{**spiel, **unplayed(spiel)} for spiel in two_held_spiele(spieltag_id=BY_HAND)]
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=held) as (database, client):
            before = await spiele_now(database)
            spiel_data = await payload_for(database, FILLING, team1=side(ALPHA), team2=side(BETA))
            saved = await call_patch(database, client, FILLING, spiel_data)
            after = await spiele_now(database)

        assert saved.released_sides == [HELD_NR, HELD_OTHER_NR]
        for spiel_nr in (HELD_NR, HELD_OTHER_NR):
            assert (after[spiel_nr]["team1"], after[spiel_nr]["team2"]) == (None, before[spiel_nr]["team2"])

    async def test_a_spiel_can_give_up_both_its_sides(self, mongo_replica_set_url: str):
        spiele = one_spieltag(opponent=BETA, ergebnis=None, tore=(None, None), spieltag_id=BY_HAND)
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=spiele) as (database, client):
            saved = await call_patch(database, client, FILLING, await payload_for(database, FILLING, team1=side(ALPHA), team2=side(BETA)))
            held = (await spiele_now(database))[HELD_NR]

        assert saved.released_sides == [HELD_NR, HELD_NR]
        assert (held["team1"], held["team2"]) == (None, None)


async def faults_now(database: AsyncDatabase) -> list[FLBracketFault]:
    """Every fault of the season as the Übersicht's walk finds it, since its cards would hide these behind „Termin fehlt“."""

    spiele = FLSpielJoinedInternalListAdapter.validate_python(
        await aggregate_many_from_db(collection=database[Collection.SPIELE], pipeline=build_spiele_pipeline(db_filter={"saison_id": SAISON_ID}))
    )
    saison = await database[Collection.SAISONS].find_one({"_id": SAISON_ID})
    assert saison is not None

    return await bracket_faults_of(
        spiele=spiele,
        rules=FLSaisonRules.model_validate(saison["rules"]),
        saison_id=SAISON_ID,
        **wired(bracket_faults_of, database),
    )


# The queue's holder read, one fixture of this season per arm of its filter, each on its own day so no two clash.
CLAIMED_ACROSS_SAISONS = ObjectId("6890a1b2c3d4e5f607220041")
CLAIMED_AFTER_MIDNIGHT = ObjectId("6890a1b2c3d4e5f607220042")
CLAIMED_BESIDE_A_NO_SHOW = ObjectId("6890a1b2c3d4e5f607220043")
HOLDER_IN_ANOTHER_SAISON = ObjectId("6890a1b2c3d4e5f607220051")
HOLDER_THE_EVENING_BEFORE = ObjectId("6890a1b2c3d4e5f607220052")
HOLDER_THAT_NEVER_TURNED_UP = ObjectId("6890a1b2c3d4e5f607220053")
ANOTHER_SAISON_ID = "2025"


def claimed(spiel_id: ObjectId, spiel_nr: int, date: str, time: str, *, saison_id: str = SAISON_ID, **overrides: Any) -> dict[str, Any]:
    spiel = spiel_document(spiel_id=spiel_id, spiel_nr=spiel_nr, spieltag_id=SPIELTAG_GRUPPE, team1=None, team2=None)

    return {**spiel, "saison_id": saison_id, "date": date, "time": time, "spielort": booking(SPIELORT), **overrides}


def holders_at_every_arm() -> list[dict[str, Any]]:
    return [
        claimed(CLAIMED_ACROSS_SAISONS, 41, "2026-03-15", "18:00:00"),
        claimed(HOLDER_IN_ANOTHER_SAISON, 41, "2026-03-15", "19:00:00", saison_id=ANOTHER_SAISON_ID),
        claimed(CLAIMED_AFTER_MIDNIGHT, 42, "2026-04-10", "00:30:00"),
        # Another season's too, so its own claim is not among the queue's and cannot hand the read its day.
        claimed(HOLDER_THE_EVENING_BEFORE, 52, "2026-04-09", "23:30:00", saison_id=ANOTHER_SAISON_ID),
        claimed(CLAIMED_BESIDE_A_NO_SHOW, 43, "2026-05-20", "18:00:00"),
        claimed(
            HOLDER_THAT_NEVER_TURNED_UP,
            53,
            "2026-05-20",
            "19:00:00",
            team1=side(ALPHA, 0),
            team2=side(BETA, 3),
            ergebnis="0:3",
            sonderereignis="nichtantreten_team1",
        ),
    ]


class TestTheQueueReadsTheHoldersTheRefusalReads:
    """The Übersicht reads the other fixtures through `spiel_double_booked`'s own filter, so each arm of it is driven here."""

    async def test_every_saison_and_the_neighbouring_day_are_read_and_a_freed_slot_is_not(self, mongo_replica_set_url: str):
        async with on_a_seeded_saison(mongo_replica_set_url, spiele=holders_at_every_arm()) as (database, _):
            faults = await faults_now(database)

        clashes = [fault for fault in faults if isinstance(fault, FLBracketFaultClash)]

        assert [(fault.spiel_id, fault.saison_id, fault.other_spiel_id, fault.other_saison_id) for fault in clashes] == [
            (CLAIMED_ACROSS_SAISONS, SAISON_ID, HOLDER_IN_ANOTHER_SAISON, ANOTHER_SAISON_ID),
            (CLAIMED_AFTER_MIDNIGHT, SAISON_ID, HOLDER_THE_EVENING_BEFORE, ANOTHER_SAISON_ID),
        ]


class TestOnlyALandedSaveStamps:
    async def test_an_accepted_save_stamps_its_own_spiele_spielbericht_at_the_seeded_version(self, mongo_replica_set_url: str):
        """The semi-final's report stands at the same version, so a stamp not keyed on the fixture shows on it."""

        spiele, spielberichte = a_bracket_with_spielberichte(quarter_final_at=SEEDED_VERSION)

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=spiele) as (database, client):
            before = await with_spielberichte(database, spielberichte)
            spiel_data = await payload_for(database, VIERTELFINALE, team1=side(ALPHA, 3), team2=side(BETA, 1))
            await call_patch(database, client, VIERTELFINALE, spiel_data, adopts_bericht=SEEDED_VERSION)

            spiele_after = await spiele_now(database)
            after = await spielberichte_now(database)

        assert spiele_after[VIERTELFINALE_NR]["ergebnis"] == "3:1"
        stamped = after[VIERTELFINALE]
        # The stamp is a write of the document, so it raises the count it matched on.
        assert (stamped["bericht"]["adopted"], stamped["version"]) == (True, SEEDED_VERSION + 1)
        assert after[HALBFINALE] == before[HALBFINALE], "a save stamped a report of a fixture it did not write"

    async def test_a_refused_save_stamps_nothing(self, mongo_replica_set_url: str):
        """The same seed and version as the accepted save, refused by its judgement before any write."""

        spiele, spielberichte = a_bracket_with_spielberichte(quarter_final_at=SEEDED_VERSION)

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=spiele) as (database, client):
            before = await with_spielberichte(database, spielberichte)
            # A day before its matchday begins, so the refusal is `spiel_outside_spieltag`.
            spiel_data = await payload_for(database, VIERTELFINALE, team1=side(ALPHA, 3), team2=side(BETA, 1), date="2026-04-30")

            refusal = await refused_code(call_patch(database, client, VIERTELFINALE, spiel_data, adopts_bericht=SEEDED_VERSION))
            spiele_after = await spiele_now(database)
            after = await spielberichte_now(database)

        # The premise first: the save was refused, and wrote no fixture.
        assert (refusal, spiele_after[VIERTELFINALE_NR]["ergebnis"]) == (Code.SPIEL_OUTSIDE_SPIELTAG, "1:3")
        assert after[VIERTELFINALE] == before[VIERTELFINALE]


class TestAStaleSeedIsNotAdopted:
    async def test_a_spielbericht_corrected_since_the_seed_stays_unstamped_and_the_save_lands(self, mongo_replica_set_url: str):
        """The referee corrected the report after the editor read it, so the save carries a version the report has left for both stamps."""

        spiele, spielberichte = a_bracket_with_spielberichte(quarter_final_at=SEEDED_VERSION + 1)

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=spiele) as (database, client):
            before = await with_spielberichte(database, spielberichte)
            spiel_data = await payload_for(database, VIERTELFINALE, team1=side(ALPHA, 3), team2=side(BETA, 1))
            await call_patch(database, client, VIERTELFINALE, spiel_data, adopts_bericht=SEEDED_VERSION, shows_bericht=SEEDED_VERSION)

            spiele_after = await spiele_now(database)
            after = await spielberichte_now(database)

        assert spiele_after[VIERTELFINALE_NR]["ergebnis"] == "3:1", "a stale seed cost the administrator the result they saved"
        assert after[VIERTELFINALE] == before[VIERTELFINALE], "a report corrected since the seed was decided on unread"


class TestASpielberichtAboutOtherTeamsIsNotAdopted:
    @pytest.mark.parametrize("changed_side", ["team1", "team2"])
    async def test_it_stays_unstamped_at_the_seeded_version_and_the_save_lands(self, mongo_replica_set_url: str, changed_side: str):
        """Written while another club held one side: stamped, its 3:1 would read as the clubs the save leaves."""

        spiele, (quarter_spielbericht, semi_spielbericht) = a_bracket_with_spielberichte(quarter_final_at=SEEDED_VERSION)
        quarter_spielbericht["bericht"]["sides"][changed_side] = ObjectId()

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=spiele) as (database, client):
            before = await with_spielberichte(database, [quarter_spielbericht, semi_spielbericht])
            spiel_data = await payload_for(database, VIERTELFINALE, team1=side(ALPHA, 3), team2=side(BETA, 1))
            await call_patch(database, client, VIERTELFINALE, spiel_data, adopts_bericht=SEEDED_VERSION, shows_bericht=SEEDED_VERSION)

            spiele_after = await spiele_now(database)
            after = await spielberichte_now(database)

        assert spiele_after[VIERTELFINALE_NR]["ergebnis"] == "3:1", "a report about other clubs cost the administrator the result"
        assert after[VIERTELFINALE] == before[VIERTELFINALE], "a report about other clubs was adopted for the clubs playing"
