from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Literal

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.saisons.admin_router import get_saison_admin
from app.api.saisons.schemas import FLSaisonAdminResponse
from app.core.clock import GERMANY
from app.core.codes import Code
from app.core.collections import Collection
from tests.database import a_clean_database
from tests.documents import (
    bewerbung_document,
    kontaktperson_document,
    new_schule_document,
    saison_document,
    saison_team_document,
    spiel_document,
    spielbericht_document,
    team_document,
)
from tests.handles import wired
from tests.isolation import COMMITTED, outcome_of
from tests.saison_routes import call_activate, call_draw, call_undraw
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_saison_admin_read_test")

SAISON_ID = "2026"
# The day both writes and the read judge on, before the season's start, so the start lock answers none of them.
TODAY, START = "2026-03-01", "2026-03-02"
NOON = datetime(2026, 3, 1, 12, 0, tzinfo=GERMANY)


async def read(database: AsyncDatabase) -> FLSaisonAdminResponse:
    return await get_saison_admin(saison_id=SAISON_ID, **wired(get_saison_admin, database), today=TODAY)


# A season of sixteen clubs, four groups of four as the default rules ask, drawn by the draw itself, then put in one state.
TEAMS = {ObjectId(f"6890a1b2c3d4e5f6073400{index:02d}"): "ABCD"[index // 4] for index in range(16)}
OUTGOING_SAISON_ID = "2025"
A_DAY = "2026-04-01"

Act = Literal["activate", "create", "undraw"]
State = Callable[[AsyncDatabase], Awaitable[None]]


async def as_drawn(database: AsyncDatabase) -> None:
    """The draw's own output: every matchday undated, nothing recorded."""


async def an_ergebnis_entered(database: AsyncDatabase) -> None:
    await database[Collection.SPIELE].update_one({"saison_id": SAISON_ID, "spiel_nr": 1}, {"$set": {"ergebnis": "1:0"}})


async def a_spielbericht_submitted(database: AsyncDatabase) -> None:
    spiel = await database[Collection.SPIELE].find_one({"saison_id": SAISON_ID, "spiel_nr": 1})
    assert spiel is not None
    await database[Collection.SPIELBERICHTE].insert_one(spielbericht_document(spiel))


async def a_team_short(database: AsyncDatabase) -> None:
    """One group a club short of the stored rules' size, which the draw refuses until it is filled."""

    await database[Collection.SAISON_TEAMS].delete_one({"saison_id": SAISON_ID, "team_id": next(iter(TEAMS))})


async def the_saison_running(database: AsyncDatabase) -> None:
    await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"status": "active", "start_date": TODAY}})


async def the_saison_past(database: AsyncDatabase) -> None:
    await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"status": "past"}})


async def spieltage_dated(database: AsyncDatabase) -> None:
    await database[Collection.SPIELTAGE].update_many({"saison_id": SAISON_ID}, {"$set": {"start": A_DAY, "end": A_DAY}})


async def dated_beside_an_unfinished_saison(database: AsyncDatabase) -> None:
    await spieltage_dated(database)
    await database[Collection.SAISONS].insert_one(saison_document(OUTGOING_SAISON_ID, "active"))
    await database[Collection.SPIELE].insert_one(
        spiel_document(spiel_id=ObjectId(), saison_id=OUTGOING_SAISON_ID, spiel_nr=1, spieltag_id=ObjectId())
    )


async def pressed(act: Act, database: AsyncDatabase, client: AsyncMongoClient) -> str:
    """The act's own write, as its button presses it."""

    if act == "activate":
        return await outcome_of(call_activate(database, client, SAISON_ID))
    if act == "undraw":
        return await outcome_of(call_undraw(database, client, saison_id=SAISON_ID, now=NOON))

    return await outcome_of(call_draw(database, client, saison_id=SAISON_ID, today=TODAY))


class TestTheEditorSaysASpielHasTakenPlace:
    @pytest.mark.parametrize(
        ("sides", "taken_place"),
        [
            pytest.param((None, None), False, id="nothing entered"),
            # A save keeps one side's goals while the other's are blank, and stores no result until both are in.
            pytest.param((1, None), True, id="one side's goals"),
        ],
    )
    async def test_the_flag_reads_the_saisons_spiele(self, mongo_replica_set_url: str, sides: tuple[int | None, int | None], taken_place: bool):
        """Read wrong, the start date's box stands open to a save `saison_start_taken_place` refuses, or locked for nothing."""

        async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
            await database[Collection.SAISONS].insert_one(
                saison_document(SAISON_ID, "future", start_date=START, spielplan={"generated_at": TODAY})
            )
            await database[Collection.SPIELE].insert_one(
                spiel_document(
                    spiel_id=ObjectId(),
                    saison_id=SAISON_ID,
                    spiel_nr=1,
                    spieltag_id=ObjectId(),
                    team1={"team_id": ObjectId(), "tore": sides[0]},
                    team2={"team_id": ObjectId(), "tore": sides[1]},
                )
            )

            served = (await read(database)).saison.taken_place

        assert served is taken_place


class TestTheEditorsActsAreRefusedAsTheirWritesRefuse:
    """An act offered that its write then refuses, or closed that its write would take, sends the administrator the wrong way."""

    @pytest.mark.parametrize(
        ("act", "draw", "state", "refused"),
        [
            pytest.param("create", False, as_drawn, None, id="a first draw of full groups"),
            pytest.param("create", False, a_team_short, Code.SPIELPLAN_GRUPPEN_OFF_RULES, id="a first draw a club short"),
            pytest.param("create", True, as_drawn, Code.SPIELPLAN_ALREADY_DRAWN, id="a first draw of a drawn season"),
            pytest.param("undraw", True, as_drawn, None, id="an undraw of a season nothing is recorded on"),
            pytest.param("undraw", True, an_ergebnis_entered, Code.SPIELPLAN_SPIELE_RECORDED, id="an undraw past a result"),
            pytest.param("undraw", True, a_spielbericht_submitted, Code.SPIELPLAN_BERICHTE_SUBMITTED, id="an undraw over a report"),
            pytest.param("undraw", True, the_saison_running, Code.SPIELPLAN_UNDRAW_OUTSIDE_ITS_WINDOW, id="an undraw of a running season"),
            pytest.param("activate", False, as_drawn, Code.ACTIVATE_TARGET_UNDRAWN, id="activating an undrawn season"),
            pytest.param("activate", True, as_drawn, Code.ACTIVATE_SPIELTAGE_UNDATED, id="activating a season with undated matchdays"),
            pytest.param("activate", True, spieltage_dated, None, id="activating a dated season in a fresh league"),
            pytest.param(
                "activate", True, dated_beside_an_unfinished_saison, Code.ACTIVATE_SAISON_UNFINISHED, id="activating over an unfinished one"
            ),
            pytest.param("activate", True, the_saison_past, Code.SAISON_PAST, id="activating a finished season"),
        ],
    )
    async def test_each_act_is_served_the_refusal_its_write_answers(
        self, mongo_replica_set_url: str, act: Act, draw: bool, state: State, refused: Code | None
    ):
        async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (client, database):
            await database[Collection.SAISONS].insert_one(saison_document(SAISON_ID, "future", start_date=START))
            await database[Collection.SAISON_TEAMS].insert_many(
                [
                    saison_team_document(SAISON_ID, team_id, f"Schule {index}", f"S{chr(65 + index)}X", gruppe=gruppe)
                    for index, (team_id, gruppe) in enumerate(TEAMS.items())
                ]
            )
            if draw:
                await call_draw(database, client, saison_id=SAISON_ID, today=TODAY)
            await state(database)

            served = getattr((await read(database)).refusals, act) or COMMITTED
            answered = await pressed(act, database, client)

        assert (served, answered) == (refused or COMMITTED,) * 2


# Every seat confirmed by its own person, which the acceptance's rule asks of an application the replacement takes.
COMPLETE_KONTAKTE = {
    **{
        seat: kontaktperson_document(name, confirmed_at="2026-01-16", einwilligung={"date": "2026-01-15"})
        for seat, name in (("trainer", "Wren"), ("ansprechperson", "Odile"), ("stellvertretung", "Pim"))
    },
    "trainer_is_also": None,
}
ENTERED, RETIRED, OUTSIDE, SPARE, FREE = (ObjectId(f"6890a1b2c3d4e5f6073500{index:02d}") for index in range(5))


async def with_applications(database: AsyncDatabase, applications: list[tuple[str | None, ObjectId | None]]) -> FLSaisonAdminResponse:
    """The editor's read of a season holding one club, beside a retired club and three outside it, and these open applications.

    Each application is a new school's name or a picked club, submitted a day after the one before.
    """

    await database[Collection.SAISONS].insert_one(saison_document(SAISON_ID, "future", start_date=START))
    await database[Collection.TEAMS].insert_many(
        [
            team_document(ENTERED, "Entered", "ENX"),
            team_document(RETIRED, "Retired", "REX", inactive_since="2025-07-01"),
            team_document(OUTSIDE, "Outside", "OUX"),
            team_document(SPARE, "Spare", "SPX"),
            team_document(FREE, "Free", "FRX"),
        ]
    )
    await database[Collection.SAISON_TEAMS].insert_one(saison_team_document(SAISON_ID, ENTERED, "Entered", "ENX"))
    await database[Collection.BEWERBUNGEN].insert_many(
        [
            bewerbung_document(
                ObjectId(),
                SAISON_ID,
                "submitted",
                kontakte=COMPLETE_KONTAKTE,
                submitted_at=f"2026-02-0{index + 1}",
                team_id=team_id,
                schule=None if school is None else new_schule_document(school),
            )
            for index, (school, team_id) in enumerate(applications)
        ]
    )

    return await read(database)


class TestTheReplacementOffersOnlyWhatItsWriteTakes:
    async def test_an_application_naming_an_entered_or_a_retired_club_is_left_out(self, mongo_replica_set_url: str):
        """Offered, either would be refused only after the press: `replace_incoming_already_entered` and `team_retired`."""

        applications = [
            ("Newcomer", None),
            # A new school's name finds its club whatever its capitals, so this one names the entered club.
            ("entered", None),
            (None, RETIRED),
            (None, OUTSIDE),
            # The write revives a retired club a new school's name names, so this one is taken.
            ("Retired", None),
        ]
        async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
            served = await with_applications(database, applications)

        assert [(bewerbung.name, bewerbung.shorthand) for bewerbung in served.incoming_bewerbungen] == [
            ("Newcomer", None),
            ("Outside", "OUX"),
            ("Retired", "REX"),
        ]

    async def test_a_club_an_open_application_names_is_offered_only_by_that_application(self, mongo_replica_set_url: str):
        """Offered on its own too, the club would read twice in the picker, once without the people its application seats."""

        async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
            served = await with_applications(database, [(None, OUTSIDE), ("spare", None)])

        assert [team.name for team in served.incoming_teams] == ["Free"]
        assert [bewerbung.name for bewerbung in served.incoming_bewerbungen] == ["Outside", "spare"]
