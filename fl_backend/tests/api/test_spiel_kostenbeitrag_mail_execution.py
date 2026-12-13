"""The share both clubs are told once a referee is booked and both agreed to the Ansetzung, by whichever write makes that so.

The save booking the referee after both clubs agreed, or the second club's agreement after the booking, by its own press,
entered by the league or a discarded proposal; and again by a save moving the share, never by one keeping it.
"""

from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.spielbestaetigungen.admin_router import discard_spielbestaetigung, enter_spielbestaetigung
from app.api.spielbestaetigungen.person_router import post_team_answer
from app.api.spielbestaetigungen.schemas import FLSpielbestaetigungEnterPayload, FLSpielbestaetigungTeamAnswerPayload
from app.core import clock
from app.core.collections import Collection
from app.shared.schemas.literals import KONTAKT_SEATS
from tests import documents
from tests.database import a_clean_database
from tests.handles import wired
from tests.records import record_collections
from tests.spiel_saves import SCHEIN_VALID_UNTIL, call_patch, payload_for
from tests.stored import the_row
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_kostenbeitrag_mail_test")

SAISON_ID = "2027"
TODAY = "2126-05-01"
DEADLINE = "2126-05-07"
DATE = "2126-05-14"
TIME = "18:30:00"
NOW = datetime(2126, 5, 1, 12, tzinfo=clock.GERMANY)

TEAM1 = ObjectId("6890a1b2c3d4e5f607e60001")
TEAM2 = ObjectId("6890a1b2c3d4e5f607e60002")
SPIEL = ObjectId("6890a1b2c3d4e5f607e60011")
SPIELTAG = ObjectId("6890a1b2c3d4e5f607e60021")
SPIELORT = ObjectId("6890a1b2c3d4e5f607e60031")
OTTO = ObjectId("6890a1b2c3d4e5f607e60041")
UTE = ObjectId("6890a1b2c3d4e5f607e60042")
ROW1 = ObjectId("6890a1b2c3d4e5f607e60051")
ROW2 = ObjectId("6890a1b2c3d4e5f607e60052")
ROW_OF = {TEAM1: ROW1, TEAM2: ROW2}

PEOPLE = {
    TEAM1: {"trainer": ("Ida", "Albers"), "ansprechperson": ("Jonas", "Brandt"), "stellvertretung": ("Klara", "Cordes")},
    TEAM2: {"trainer": ("Lea", "Dietz"), "ansprechperson": ("Mats", "Ernst"), "stellvertretung": ("Nora", "Funke")},
}
NAMES = {TEAM1: ("Adler", "ADX"), TEAM2: ("Biber", "BIX")}

MIETPREIS = 40
PAYMENT = 20
BOOKED = {"schiedsrichter_id": OTTO, "payment": PAYMENT}


def address(team_id: ObjectId, seat: str) -> str:
    return f"{PEOPLE[team_id][seat][0].lower()}@example.com"


def spiel(**fields: Any) -> dict[str, Any]:
    """Dated, both sides seated, at the ground, with no referee unless `fields` books one."""

    stored = {
        "team1": {"team_id": TEAM1, "tore": None},
        "team2": {"team_id": TEAM2, "tore": None},
        "date": DATE,
        "time": TIME,
        "spielort": {"spielort_id": SPIELORT, "mietpreis": MIETPREIS},
    }

    return documents.spiel_document(spiel_id=SPIEL, saison_id=SAISON_ID, spiel_nr=1, spieltag_id=SPIELTAG, **{**stored, **fields})


def junction(team_id: ObjectId) -> dict[str, Any]:
    name, shorthand = NAMES[team_id]
    kontakte = documents.kontakte_document(
        **{
            seat: documents.kontaktperson_document(first_name, last_name=last_name, email=address(team_id, seat), confirmed_at="2126-04-01")
            for seat, (first_name, last_name) in PEOPLE[team_id].items()
        }
    )

    return documents.saison_team_document(SAISON_ID, team_id, name, shorthand, kontakte=kontakte)


def referee(schiedsrichter_id: ObjectId, name: str) -> dict[str, Any]:
    """A referee the league may book: confirmed, their licence seen."""

    return documents.schiedsrichter_document(
        schiedsrichter_id,
        email=f"{name.split()[0].lower()}@example.com",
        name=name,
        default_payment=PAYMENT,
        einwilligung=documents.own_einwilligung_document(text_versions=documents.SCHIEDSRICHTER_TEXT_VERSIONS, confirmed_at="2126-04-01"),
        schein_expires_on=SCHEIN_VALID_UNTIL,
    )


def row(team_id: ObjectId, answer: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """The club's asked row about `spiel()`'s Ansetzung, open unless `answer` answers it."""

    return documents.spielbestaetigung_document(
        spiel(), party={"kind": "team", "team_id": team_id}, _id=ROW_OF[team_id], deadline=DEADLINE, asked_at=TODAY, answer=answer
    )


AGREED = {"kind": "agreed", "at": TODAY, "by": {"kind": "kontakt", "seat": "trainer"}, "vorschlag": None, "reason": None}
PROPOSED = {
    "kind": "declined",
    "at": TODAY,
    "by": {"kind": "kontakt", "seat": "trainer"},
    "vorschlag": {"date": "2126-05-15", "time": "18:00:00"},
    "reason": "An dem Tag haben wir Prüfungen",
}


@asynccontextmanager
async def a_league(url: str, *, booked: bool, second: Mapping[str, Any] | None) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The running season's fixture, the first club agreed, the second club's row answered by `second`, a referee booked where `booked`."""

    async with a_clean_database(url, DATABASE_NAME) as (client, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        for team_id, (name, shorthand) in NAMES.items():
            await database[Collection.TEAMS].insert_one(documents.team_document(team_id, name, shorthand))
            await database[Collection.SAISON_TEAMS].insert_one(junction(team_id))
        await database[Collection.SPIELTAGE].insert_one(
            documents.spieltag_document(SPIELTAG, SAISON_ID, 1, start="2126-05-10", end="2126-05-16")
        )
        await database[Collection.SPIELORTE].insert_one(documents.spielort_document(SPIELORT, "Halle Ost", default_mietpreis=MIETPREIS))
        await database[Collection.SCHIEDSRICHTER].insert_many([referee(OTTO, "Otto Gruber"), referee(UTE, "Ute Kranz")])
        await database[Collection.SPIELE].insert_one(spiel(schiedsrichter=BOOKED if booked else None))
        await database[Collection.SPIELBESTAETIGUNGEN].insert_many([row(TEAM1, AGREED), row(TEAM2, second)])

        yield database, client


async def book(database: AsyncDatabase, client: AsyncMongoClient, schiedsrichter_id: ObjectId = OTTO, payment: int = PAYMENT) -> None:
    """The match editor's save booking the referee at the fee."""

    payload = await payload_for(database, SPIEL, schiedsrichter={"schiedsrichter_id": schiedsrichter_id, "payment": payment})
    await call_patch(database, client, SPIEL, payload, confirming=[], now=NOW)


async def agree(database: AsyncDatabase, client: AsyncMongoClient) -> None:
    """The second club's trainer agrees, signed in."""

    await post_team_answer(
        spielbestaetigung_id=ROW2,
        answer_data=FLSpielbestaetigungTeamAnswerPayload.model_validate({"answer": "agreed", "vorschlag": None, "reason": None}),
        identifier=address(TEAM2, "trainer"),
        **wired(post_team_answer, database),
        records=record_collections(database),
        db=client,
        germany_now=NOW,
        today=TODAY,
    )


async def told(database: AsyncDatabase) -> list[Mapping[str, Any]]:
    return await database[Collection.OUTBOX].find({"kind": "spiel_kostenbeitrag"}, {"key": 1, "to": 1, "data": 1, "_id": 0}).to_list()


async def version_now(database: AsyncDatabase) -> int:
    return (await the_row(database, Collection.SPIELE, {"_id": SPIEL}))["version"]


def each_seat_told(*, version: int, payment: int = PAYMENT) -> list[Mapping[str, Any]]:
    """One mail to every confirmed seat of both clubs, keyed by the fixture's `version` after the write, stating the share."""

    data = {
        "kind": "spiel_kostenbeitrag",
        "ansetzung": {"team1": "Adler", "team2": "Biber", "date": DATE, "time": TIME, "spielort": "Halle Ost"},
        "kostenbeitrag_mietpreis": MIETPREIS / 2,
        "kostenbeitrag_payment": payment / 2,
        "kostenbeitrag_due_on": DEADLINE,
    }

    return by_key(
        [
            {"key": f"spiel/{SPIEL}/kostenbeitrag/{version}/{team_id}/{seat}", "to": address(team_id, seat), "data": data}
            for team_id in (TEAM1, TEAM2)
            for seat in KONTAKT_SEATS
        ]
    )


def by_key(mails: list[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    return sorted(mails, key=lambda mail: mail["key"])


class TestTheSaveBookingTheReferee:
    async def test_it_tells_each_seat_once_where_both_clubs_agreed(self, mongo_replica_set_url: str):
        async with a_league(mongo_replica_set_url, booked=False, second=AGREED) as (database, client):
            await book(database, client)
            mails = await told(database)
            version = await version_now(database)

        assert by_key(mails) == each_seat_told(version=version)

    async def test_it_tells_nobody_while_a_club_has_not_agreed(self, mongo_replica_set_url: str):
        async with a_league(mongo_replica_set_url, booked=False, second=None) as (database, client):
            await book(database, client)
            mails = await told(database)

        assert mails == []

    async def test_a_later_booking_at_the_same_share_tells_nobody_again(self, mongo_replica_set_url: str):
        """Another referee at the same fee: the save raises the fixture's `version`, and the share it leaves is the one told."""

        async with a_league(mongo_replica_set_url, booked=False, second=AGREED) as (database, client):
            await book(database, client)
            first = await told(database)
            await book(database, client, schiedsrichter_id=UTE)
            mails = await told(database)

        assert by_key(mails) == by_key(first)

    async def test_a_later_save_moving_the_share_tells_each_seat_again(self, mongo_replica_set_url: str):
        async with a_league(mongo_replica_set_url, booked=False, second=AGREED) as (database, client):
            await book(database, client)
            first = await version_now(database)
            await book(database, client, payment=30)
            mails = await told(database)
            second = await version_now(database)

        assert by_key(mails) == by_key([*each_seat_told(version=first), *each_seat_told(version=second, payment=30)])


class TestTheSecondClubsAgreementAfterTheBooking:
    async def test_its_own_press_tells_each_seat_once(self, mongo_replica_set_url: str):
        """An answer raises no `version`, so the mails are keyed by the one the booking left."""

        async with a_league(mongo_replica_set_url, booked=True, second=None) as (database, client):
            await agree(database, client)
            mails = await told(database)
            version = await version_now(database)

        assert by_key(mails) == each_seat_told(version=version)

    async def test_the_leagues_entry_of_it_tells_each_seat_once(self, mongo_replica_set_url: str):
        async with a_league(mongo_replica_set_url, booked=True, second=None) as (database, client):
            await enter_spielbestaetigung(
                spielbestaetigung_id=ROW2,
                enter_data=FLSpielbestaetigungEnterPayload(reason="Telefonisch mit der Trainerin abgestimmt"),
                **wired(enter_spielbestaetigung, database),
                db=client,
                today=TODAY,
                germany_now=NOW,
            )
            mails = await told(database)
            version = await version_now(database)

        assert by_key(mails) == each_seat_told(version=version)

    async def test_a_discarded_proposal_tells_each_seat_once(self, mongo_replica_set_url: str):
        """A discard stands as the club's agreement to the date the league kept."""

        async with a_league(mongo_replica_set_url, booked=True, second=PROPOSED) as (database, client):
            await discard_spielbestaetigung(spielbestaetigung_id=ROW2, **wired(discard_spielbestaetigung, database), db=client, germany_now=NOW)
            mails = await told(database)
            version = await version_now(database)

        assert by_key(mails) == each_seat_told(version=version)
