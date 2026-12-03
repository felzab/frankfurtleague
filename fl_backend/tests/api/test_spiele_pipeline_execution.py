from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.spiele.schemas import FLSpielJoined, FLSpielJoinedAdmin
from app.api.spiele.services import (
    ANSETZUNG_CONFIRMED,
    EINSATZ_CONFIRMED,
    SPIELBESTAETIGUNGEN_AS_NAME,
    build_spiele_pipeline,
)
from app.core.collections import Collection
from tests.database import a_clean_database
from tests.documents import (
    AUSTRITT,
    SCHIEDSRICHTER_TEXT_VERSIONS,
    own_einwilligung_document,
    saison_team_document,
    schiedsrichter_document,
    spiel_document,
    spielbestaetigung_document,
    spielort_document,
)
from tests.worker import worker_database

pytestmark = pytest.mark.db

VERDICT_DATABASE = worker_database("fl_spiele_verdict_test")

SAISON = "2026"
PRIOR_SAISON = "2025"


VERDICT_SPIEL_ID = ObjectId("6890a1b2c3d4e5f607250001")
VERDICT_HOME = ObjectId("6890a1b2c3d4e5f607250011")
VERDICT_AWAY = ObjectId("6890a1b2c3d4e5f607250012")
VERDICT_SPIELORT_ID = ObjectId("6890a1b2c3d4e5f607250021")

# As `spiele` stores them, no name among them: every read joins the names, which these cases leave unread.
HOME_SIDE = {"team_id": VERDICT_HOME, "tore": None}
AWAY_SIDE = {"team_id": VERDICT_AWAY, "tore": None}
GROUND = {"spielort_id": VERDICT_SPIELORT_ID, "mietpreis": 80}
OTHER_GROUND = {**GROUND, "spielort_id": ObjectId("6890a1b2c3d4e5f607250022")}

# One per Ansetzung value, the sides moving together since a fixture never holds one club twice.
MOVES: Mapping[str, Mapping[str, Any]] = {
    "the date": {"date": "2026-05-09"},
    "the time": {"time": "19:30:00"},
    "the ground": {"spielort": OTHER_GROUND},
    "the ground removed": {"spielort": None},
    "the sides swapped": {"team1": AWAY_SIDE, "team2": HOME_SIDE},
}

REFEREE = {"kind": "schiedsrichter", "schiedsrichter_id": ObjectId("6890a1b2c3d4e5f607250031")}


def a_spiel() -> dict[str, Any]:
    return spiel_document(
        spiel_id=VERDICT_SPIEL_ID,
        saison_id=SAISON,
        spiel_nr=1,
        spieltag_id=ObjectId("6890a1b2c3d4e5f6072500a1"),
        team1=HOME_SIDE,
        team2=AWAY_SIDE,
        date="2026-05-02",
        time="18:00:00",
        spielort=GROUND,
    )


def agreed() -> dict[str, Any]:
    return {"kind": "agreed", "at": "2026-04-20", "by": {"kind": "kontakt", "seat": "trainer"}, "vorschlag": None, "reason": None}


def a_row(spiel: Mapping[str, Any], team_id: ObjectId, **fields: Any) -> dict[str, Any]:
    return spielbestaetigung_document(spiel, party={"kind": "team", "team_id": team_id}, **fields)


def venue_document(name: str = "Sportplatz Ost") -> dict[str, Any]:
    return spielort_document(VERDICT_SPIELORT_ID, name)


@asynccontextmanager
async def on_a_spiel(url: str, spiel: dict[str, Any], rows: list[dict[str, Any]]) -> AsyncGenerator[AsyncDatabase]:
    """The fixture beside the rows every read joins its names from: its clubs' season rows and its ground."""

    async with a_clean_database(url, VERDICT_DATABASE, constraints=True) as (_, database):
        await database[Collection.SAISON_TEAMS].insert_many(
            [saison_team_document(SAISON, VERDICT_HOME, "Alpha", "ALX"), saison_team_document(SAISON, VERDICT_AWAY, "Beta", "BEX")]
        )
        await database[Collection.SPIELORTE].insert_one(venue_document())
        await database[Collection.SPIELE].insert_one(spiel)
        if rows:
            await database[Collection.SPIELBESTAETIGUNGEN].insert_many(rows)

        yield database


async def joined(database: AsyncDatabase) -> dict[str, Any]:
    cursor = await database[Collection.SPIELE].aggregate(build_spiele_pipeline(db_filter={"_id": VERDICT_SPIEL_ID}))
    (document,) = await cursor.to_list()

    return document


async def verdict(database: AsyncDatabase) -> bool | None:
    return (await joined(database))[ANSETZUNG_CONFIRMED]


class TestTheJoinedDisqualification:
    async def test_the_season_is_the_spiele_own_and_not_a_resolved_one(self, mongo_replica_set_url: str) -> None:
        """Every match read runs this pipeline, so keying on `team_id` alone badges a match played before the decision.

        And names it as the club is called now, where a past season keeps the name it was played under.
        """

        async with on_a_spiel(mongo_replica_set_url, {**a_spiel(), "saison_id": PRIOR_SAISON}, []) as database:
            # The away club leaves this season, and was called otherwise the season before.
            await database[Collection.SAISON_TEAMS].update_one(
                {"saison_id": SAISON, "team_id": VERDICT_AWAY}, {"$set": {"austritt": dict(AUSTRITT)}}
            )
            await database[Collection.SAISON_TEAMS].insert_many(
                [
                    saison_team_document(PRIOR_SAISON, VERDICT_HOME, "Alpha", "ALX"),
                    saison_team_document(PRIOR_SAISON, VERDICT_AWAY, "Beta 2025", "BEX"),
                ]
            )

            team2 = (await joined(database))["team2"]

        assert (team2["name"], team2["austritt"]) == ("Beta 2025", None)


class TestWhatTheMergeMustNotBreak:
    async def test_the_stored_keys_survive_the_merge(self, mongo_replica_set_url: str) -> None:
        """`$mergeObjects` adds one key; listing the stored ones instead would drop whatever it missed.

        Beside an unfilled bracket slot, so the join meets a null side too.
        """

        spiel = {**a_spiel(), "saison_phase": "viertelfinale", "team1": None}
        async with on_a_spiel(mongo_replica_set_url, spiel, []) as database:
            team2 = (await joined(database))["team2"]

        assert (team2["team_id"], team2["name"], team2["tore"]) == (VERDICT_AWAY, "Beta", None)


class TestASpielNamesItsVenueAsItIsCalledNow:
    async def test_a_venue_renamed_after_a_past_spiel_shows_its_new_name_there(self, mongo_replica_set_url: str):
        """A copy stored on the fixture would go on naming the ground as it was called before the rename."""

        spiel = {**a_spiel(), "date": "2025-09-20", "spielort": {"spielort_id": VERDICT_SPIELORT_ID, "mietpreis": 80}}

        async with on_a_spiel(mongo_replica_set_url, spiel, []) as database:
            await database[Collection.SPIELORTE].update_one(
                {"_id": VERDICT_SPIELORT_ID}, {"$set": {"name": "Sporthalle Ost", "maps_query": "Sporthalle Ost, Frankfurt"}}
            )
            spielort = (await joined(database))["spielort"]

        assert spielort == {
            "spielort_id": VERDICT_SPIELORT_ID,
            "mietpreis": 80,
            "name": "Sporthalle Ost",
            "maps_query": "Sporthalle Ost, Frankfurt",
        }


class TestTheVerdictReadsTheAnsetzungAsItStandsNow:
    async def test_a_team_yet_to_answer_leaves_it_provisional(self, mongo_replica_set_url: str):
        spiel = a_spiel()
        rows = [a_row(spiel, VERDICT_HOME, answer=agreed()), a_row(spiel, VERDICT_AWAY)]

        async with on_a_spiel(mongo_replica_set_url, spiel, rows) as database:
            confirmed = await verdict(database)

        assert confirmed is False

    async def test_an_answer_whose_row_closed_stops_counting(self, mongo_replica_set_url: str):
        """A call-off closes the agreement and a reinstated fixture is asked afresh; read as open, it would go on confirming it."""

        spiel = a_spiel()
        rows = [
            a_row(spiel, VERDICT_HOME, answer=agreed()),
            a_row(spiel, VERDICT_AWAY, answer=agreed(), closed={"reason": "cancelled"}),
        ]

        async with on_a_spiel(mongo_replica_set_url, spiel, rows) as database:
            confirmed = await verdict(database)

        assert confirmed is False

    @pytest.mark.parametrize("move", list(MOVES.values()), ids=list(MOVES))
    async def test_a_moved_spiel_reads_as_provisional_in_the_very_next_read(self, mongo_replica_set_url: str, move: Mapping[str, Any]):
        """No sweep runs, so both agreements stay open: a comparison missing a key reads its move as settled.

        And a join reading only the current Ansetzung's rows reads every move as never asked.
        """

        spiel = a_spiel()
        rows = [a_row(spiel, VERDICT_HOME, answer=agreed()), a_row(spiel, VERDICT_AWAY, answer=agreed())]

        async with on_a_spiel(mongo_replica_set_url, spiel, rows) as database:
            before = await verdict(database)
            await database[Collection.SPIELE].update_one({"_id": VERDICT_SPIEL_ID}, {"$set": move})
            after = await joined(database)

        assert (before, after[ANSETZUNG_CONFIRMED]) == (True, False)
        # The rows the verdict was read from are scratch: kept, every read would carry each fixture's rows and their party ids.
        assert SPIELBESTAETIGUNGEN_AS_NAME not in after

    async def test_two_agreements_of_one_team_leave_it_provisional(self, mongo_replica_set_url: str):
        """Nothing in the database stops a second open row once a club has answered: counting rows would confirm without the other club."""

        spiel = a_spiel()
        rows = [a_row(spiel, VERDICT_HOME, answer=agreed()), a_row(spiel, VERDICT_HOME, answer=agreed())]

        async with on_a_spiel(mongo_replica_set_url, spiel, rows) as database:
            confirmed = await verdict(database)

        assert confirmed is False


# --- The REFEREE BLOCK: whether the booked referee agreed, then whether their name is published.

REFEREE_ID = REFEREE["schiedsrichter_id"]
# A referee booked before, whose row the next pass has not yet closed.
REPLACED_REFEREE = {"kind": "schiedsrichter", "schiedsrichter_id": ObjectId("6890a1b2c3d4e5f607250032")}
REFEREE_NAME = "Ada Kern"

# Two rows of the booked referee in the order the pass minted them, which their ids carry.
EARLIER_ROW = ObjectId("6890a1b2c3d4e5f607250041")
LATER_ROW = ObjectId("6890a1b2c3d4e5f607250042")
DECLINED = {"kind": "declined", "at": "2026-04-20", "by": {"kind": "schiedsrichter"}, "vorschlag": None, "reason": "Verhindert"}
CLOSED_BY_THE_DECLINE = {"reason": "schiedsrichter_declined"}
CLOSED_BY_A_MOVE = {"reason": "ansetzung_changed"}
CLOSED_BY_THE_DAY = {"reason": "spiel_past"}


def published() -> dict[str, Any]:
    return own_einwilligung_document(text_versions=SCHIEDSRICHTER_TEXT_VERSIONS, confirmed_at="2026-04-01")


def a_refereed_spiel(schiedsrichter_id: ObjectId = REFEREE_ID) -> dict[str, Any]:
    # The booking as stored: the name served beside it is the referee row's, joined at read.
    return {**a_spiel(), "schiedsrichter": {"schiedsrichter_id": schiedsrichter_id, "payment": 20}}


def a_referee_row(spiel: Mapping[str, Any], party: Mapping[str, Any] = REFEREE, **fields: Any) -> dict[str, Any]:
    return spielbestaetigung_document(spiel, party=party, **fields)


@asynccontextmanager
async def on_a_refereed_spiel(
    url: str, rows: list[dict[str, Any]], *, einwilligung: Mapping[str, Any] | None = None, spiel: dict[str, Any] | None = None
) -> AsyncGenerator[AsyncDatabase]:
    """The booked referee's own record beside the fixture, consenting to publication unless `einwilligung` says otherwise."""

    async with on_a_spiel(url, spiel or a_refereed_spiel(), rows) as database:
        await database[Collection.SCHIEDSRICHTER].insert_one(
            schiedsrichter_document(
                REFEREE_ID, email="ada@example.com", name=REFEREE_NAME, default_payment=20, einwilligung=einwilligung or published()
            )
        )
        yield database


async def einsatz(database: AsyncDatabase) -> bool | None:
    return (await joined(database))["schiedsrichter"][EINSATZ_CONFIRMED]


def withheld(document: Mapping[str, Any]) -> bool:
    """The verdict and the base model both: a case reading one alone passes with the other gate reverted."""

    return document["schiedsrichter"][EINSATZ_CONFIRMED] is False and FLSpielJoined.model_validate(document).schiedsrichter is None


class TestTheRefereeIsServedOnceAgreed:
    """Two-valued, so a booking the pass has not reached, or asked and not agreed, names nobody."""

    async def test_a_spiel_too_far_out_to_have_been_asked_withholds_them(self, mongo_replica_set_url: str):
        """No row at all: read as never asked and served, every booking the pass has not reached would publish its referee."""

        spiel = {**a_refereed_spiel(), "date": "2026-12-12"}

        async with on_a_refereed_spiel(mongo_replica_set_url, [], spiel=spiel) as database:
            document = await joined(database)

        assert withheld(document)

    async def test_a_referee_asked_and_silent_is_withheld_whole_from_the_base_tier_alone(self, mongo_replica_set_url: str):
        """The admin editor shows the assignment from the moment it is made, the validator being the base model's own."""

        spiel = a_refereed_spiel()
        async with on_a_refereed_spiel(mongo_replica_set_url, [a_referee_row(spiel)], spiel=spiel) as database:
            document = await joined(database)

        assert document["schiedsrichter"][EINSATZ_CONFIRMED] is False
        assert FLSpielJoined.model_validate(document).schiedsrichter is None
        admin = FLSpielJoinedAdmin.model_validate(document).schiedsrichter
        assert admin is not None and admin.name == REFEREE_NAME

    async def test_an_agreement_to_an_ansetzung_the_spiel_left_withholds_them(self, mongo_replica_set_url: str):
        """No pass between: the agreement stays open about the old slot, which counts as asked and not agreed, as a club's does."""

        spiel = a_refereed_spiel()
        rows = [a_referee_row(spiel, answer=agreed())]

        async with on_a_refereed_spiel(mongo_replica_set_url, rows, spiel=spiel) as database:
            before = await einsatz(database)
            await database[Collection.SPIELE].update_one({"_id": VERDICT_SPIEL_ID}, {"$set": {"time": "19:30:00"}})
            after = await einsatz(database)

        assert (before, after) == (True, False)

    async def test_a_replaced_referees_open_row_is_not_the_booked_ones(self, mongo_replica_set_url: str):
        """Their agreement, read as the booked referee's, would publish one who was never asked."""

        spiel = a_refereed_spiel()
        rows = [a_referee_row(spiel, party=REPLACED_REFEREE, answer={**agreed(), "by": {"kind": "schiedsrichter"}})]

        async with on_a_refereed_spiel(mongo_replica_set_url, rows, spiel=spiel) as database:
            confirmed = await einsatz(database)

        assert confirmed is False

    async def test_their_own_decline_as_their_latest_answer_withholds_them(self, mongo_replica_set_url: str):
        """Re-booked after declining, they hold no open row until the next pass asks: read as never asked, they would show."""

        spiel = a_refereed_spiel()
        rows = [
            a_referee_row(spiel, _id=EARLIER_ROW, answer={**agreed(), "by": {"kind": "schiedsrichter"}}, closed=CLOSED_BY_A_MOVE),
            a_referee_row(spiel, _id=LATER_ROW, answer=DECLINED, closed=CLOSED_BY_THE_DECLINE),
        ]

        async with on_a_refereed_spiel(mongo_replica_set_url, rows, spiel=spiel) as database:
            confirmed = await einsatz(database)

        assert confirmed is False

    async def test_their_latest_answer_about_a_slot_the_spiel_left_withholds_them(self, mongo_replica_set_url: str):
        """The pass closed the agreement for the move: read without its state, it publishes a referee who never agreed to this slot."""

        spiel = a_refereed_spiel()
        rows = [
            a_referee_row(spiel, _id=EARLIER_ROW, answer=DECLINED, closed=CLOSED_BY_THE_DECLINE),
            a_referee_row(spiel, _id=LATER_ROW, answer={**agreed(), "by": {"kind": "schiedsrichter"}}, closed=CLOSED_BY_A_MOVE),
        ]
        # The move the closing names, so the agreement is about a slot the fixture left.
        moved = {**spiel, "time": "19:30:00"}

        async with on_a_refereed_spiel(mongo_replica_set_url, rows, spiel=moved) as database:
            confirmed = await einsatz(database)

        assert confirmed is False

    async def test_their_agreement_closed_once_its_day_went_by_still_publishes_them(self, mongo_replica_set_url: str):
        """The pass closes an agreement once its fixture's day has passed, and the fixture still stands as agreed.

        They declined first and agreed when asked again, the newer row stored ahead of the older, so a latest answer read
        in the order the rows come rather than by id is the decline.
        """

        spiel = a_refereed_spiel()
        rows = [
            a_referee_row(spiel, _id=LATER_ROW, answer={**agreed(), "by": {"kind": "schiedsrichter"}}, closed=CLOSED_BY_THE_DAY),
            a_referee_row(spiel, _id=EARLIER_ROW, answer=DECLINED, closed=CLOSED_BY_THE_DECLINE),
        ]

        async with on_a_refereed_spiel(mongo_replica_set_url, rows, spiel=spiel) as database:
            confirmed = await einsatz(database)

        assert confirmed is True

    async def test_a_request_open_after_the_spiel_moved_back_withholds_them_whatever_they_agreed_before(self, mongo_replica_set_url: str):
        """Moved away and back, the slot is asked afresh: their agreement to it, closed for the move, matches again and decides nothing."""

        spiel = a_refereed_spiel()
        rows = [
            a_referee_row(spiel, _id=EARLIER_ROW, answer={**agreed(), "by": {"kind": "schiedsrichter"}}, closed=CLOSED_BY_A_MOVE),
            a_referee_row(spiel, _id=LATER_ROW),
        ]

        async with on_a_refereed_spiel(mongo_replica_set_url, rows, spiel=spiel) as database:
            confirmed = await einsatz(database)

        assert confirmed is False


class TestTheRefereesNameFollowsTheirConsent:
    """Served, the name is reduced where the referee published it and null otherwise."""

    async def test_an_agreed_referee_publishing_their_name_is_served_by_it_reduced(self, mongo_replica_set_url: str):
        spiel = a_refereed_spiel()
        rows = [a_referee_row(spiel, answer=agreed())]

        async with on_a_refereed_spiel(mongo_replica_set_url, rows, spiel=spiel) as database:
            document = await joined(database)

        served = FLSpielJoined.model_validate(document).schiedsrichter

        assert served is not None and (served.name, served.name_is_public) == ("Ada K.", True)

    async def test_an_agreed_referee_publishing_internally_is_served_nameless_and_named_on_the_admin_tier(self, mongo_replica_set_url: str):
        spiel = a_refereed_spiel()
        rows = [a_referee_row(spiel, answer=agreed())]
        internal = {**published(), "scope": "internal"}

        async with on_a_refereed_spiel(mongo_replica_set_url, rows, einwilligung=internal, spiel=spiel) as database:
            document = await joined(database)

        served = FLSpielJoined.model_validate(document).schiedsrichter
        assert served is not None and (served.name, served.name_is_public) == (None, False)
        admin = FLSpielJoinedAdmin.model_validate(document).schiedsrichter
        assert admin is not None and (admin.schiedsrichter_id, admin.name) == (REFEREE_ID, REFEREE_NAME)
