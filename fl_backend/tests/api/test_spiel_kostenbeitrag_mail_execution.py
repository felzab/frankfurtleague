"""The share both clubs are told once a referee is booked and both agreed to the Ansetzung, by whichever write makes that so.

The save booking the referee after both clubs agreed, or the second club's agreement after the booking, by its own press,
entered by the league or a discarded proposal; and again by a save moving the share, never by one keeping it.
"""

from collections.abc import AsyncGenerator, Awaitable, Callable, Mapping
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.spielbestaetigungen.admin_router import discard_spielbestaetigung, enter_spielbestaetigung
from app.api.spielbestaetigungen.person_router import post_team_answer
from app.api.spielbestaetigungen.schemas import FLSpielbestaetigungEnterPayload, FLSpielbestaetigungTeamAnswerPayload
from app.core.collections import Collection
from app.shared.schemas.literals import KONTAKT_SEATS
from tests import documents
from tests.database import a_clean_database
from tests.handles import wired
from tests.records import record_collections
from tests.spiel_saves import call_patch, payload_for
from tests.spielbestaetigung_corpus import (
    ALPHA,
    BETA,
    NAMES,
    NOW,
    OTHER_SCHIEDSRICHTER,
    SCHIEDSRICHTER,
    SPIEL,
    TODAY,
    a_spiel,
    address,
    booked,
    spielort,
    the_league,
)
from tests.stored import the_row
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_kostenbeitrag_mail_test")

DATE = "2126-04-14"
# A week before the match, as the contract sets the share due.
DUE_ON = "2126-04-07"
DEADLINE = "2126-04-07"

ROW_OF = {ALPHA: ObjectId("6890a1b2c3d4e5f607e60051"), BETA: ObjectId("6890a1b2c3d4e5f607e60052")}

MIETPREIS = spielort()["mietpreis"]
PAYMENT = booked()["payment"]

AGREED = {"kind": "agreed", "at": TODAY, "by": {"kind": "kontakt", "seat": "trainer"}, "vorschlag": None, "reason": None}
PROPOSED = {
    "kind": "declined",
    "at": TODAY,
    "by": {"kind": "kontakt", "seat": "trainer"},
    "vorschlag": {"date": "2126-04-15", "time": "18:00:00"},
    "reason": "An dem Tag haben wir Prüfungen",
}


def row(team_id: ObjectId, answer: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """The club's asked row about the fixture's Ansetzung, open unless `answer` answers it."""

    return documents.spielbestaetigung_document(
        a_spiel(SPIEL, 1, DATE),
        party={"kind": "team", "team_id": team_id},
        _id=ROW_OF[team_id],
        deadline=DEADLINE,
        asked_at=TODAY,
        answer=answer,
    )


@asynccontextmanager
async def a_league(url: str, *, booked_now: bool, second: Mapping[str, Any] | None) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The running season's fixture, the first club agreed, the second club's row answered by `second`, a referee booked where `booked_now`."""

    async with a_clean_database(url, DATABASE_NAME) as (client, database):
        await the_league(database, spiele=[a_spiel(SPIEL, 1, DATE, schiedsrichter=booked() if booked_now else None)])
        await database[Collection.SPIELBESTAETIGUNGEN].insert_many([row(ALPHA, AGREED), row(BETA, second)])

        yield database, client


async def book(database: AsyncDatabase, client: AsyncMongoClient, schiedsrichter_id: ObjectId = SCHIEDSRICHTER, payment: int = PAYMENT) -> None:
    """The match editor's save booking the referee at the fee."""

    payload = await payload_for(database, SPIEL, schiedsrichter={"schiedsrichter_id": schiedsrichter_id, "payment": payment})
    await call_patch(database, client, SPIEL, payload, confirming=[], now=NOW)


async def agree(database: AsyncDatabase, client: AsyncMongoClient) -> None:
    """The second club's trainer agrees, signed in."""

    await post_team_answer(
        spielbestaetigung_id=ROW_OF[BETA],
        answer_data=FLSpielbestaetigungTeamAnswerPayload.model_validate({"answer": "agreed", "vorschlag": None, "reason": None}),
        identifier=address(BETA, "trainer"),
        **wired(post_team_answer, database),
        records=record_collections(database),
        db=client,
        germany_now=NOW,
        today=TODAY,
    )


async def enter(database: AsyncDatabase, client: AsyncMongoClient) -> None:
    """The league enters the second club's Zusage."""

    await enter_spielbestaetigung(
        spielbestaetigung_id=ROW_OF[BETA],
        enter_data=FLSpielbestaetigungEnterPayload(reason="Telefonisch mit der Trainerin abgestimmt"),
        **wired(enter_spielbestaetigung, database),
        db=client,
        today=TODAY,
        germany_now=NOW,
    )


async def discard(database: AsyncDatabase, client: AsyncMongoClient) -> None:
    """The league discards the second club's proposal, which stands as its agreement to the date kept."""

    await discard_spielbestaetigung(spielbestaetigung_id=ROW_OF[BETA], **wired(discard_spielbestaetigung, database), db=client, germany_now=NOW)


async def told(database: AsyncDatabase) -> list[Mapping[str, Any]]:
    return await database[Collection.OUTBOX].find({"kind": "spiel_kostenbeitrag"}, {"key": 1, "to": 1, "data": 1, "_id": 0}).to_list()


async def version_now(database: AsyncDatabase) -> int:
    return (await the_row(database, Collection.SPIELE, {"_id": SPIEL}))["version"]


def each_seat_told(*, version: int, payment: int = PAYMENT) -> list[Mapping[str, Any]]:
    """One mail to every confirmed seat of both clubs, keyed by the fixture's `version` after the write, stating the share."""

    data = {
        "kind": "spiel_kostenbeitrag",
        "ansetzung": {"team1": NAMES[ALPHA][0], "team2": NAMES[BETA][0], "date": DATE, "time": "18:00:00", "spielort": "Sportpark"},
        "kostenbeitrag_mietpreis": MIETPREIS / 2,
        "kostenbeitrag_payment": payment / 2,
        "kostenbeitrag_due_on": DUE_ON,
    }

    return by_key(
        [
            {"key": f"spiel/{SPIEL}/kostenbeitrag/{version}/{team_id}/{seat}", "to": address(team_id, seat), "data": data}
            for team_id in (ALPHA, BETA)
            for seat in KONTAKT_SEATS
        ]
    )


def by_key(mails: list[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    return sorted(mails, key=lambda mail: mail["key"])


class TestTheSaveBookingTheReferee:
    async def test_it_tells_each_seat_once_where_both_clubs_agreed(self, mongo_replica_set_url: str):
        async with a_league(mongo_replica_set_url, booked_now=False, second=AGREED) as (database, client):
            await book(database, client)
            mails = await told(database)
            version = await version_now(database)

        assert by_key(mails) == each_seat_told(version=version)

    async def test_it_tells_nobody_while_a_club_has_not_agreed(self, mongo_replica_set_url: str):
        async with a_league(mongo_replica_set_url, booked_now=False, second=None) as (database, client):
            await book(database, client)
            mails = await told(database)

        assert mails == []

    async def test_a_later_booking_at_the_same_share_tells_nobody_again(self, mongo_replica_set_url: str):
        """Another referee at the same fee: the save raises the fixture's `version`, and the share it leaves is the one told."""

        async with a_league(mongo_replica_set_url, booked_now=False, second=AGREED) as (database, client):
            await book(database, client)
            first = await told(database)
            await book(database, client, schiedsrichter_id=OTHER_SCHIEDSRICHTER)
            mails = await told(database)

        assert by_key(mails) == by_key(first)

    async def test_a_later_save_moving_the_share_tells_each_seat_again(self, mongo_replica_set_url: str):
        async with a_league(mongo_replica_set_url, booked_now=False, second=AGREED) as (database, client):
            await book(database, client)
            first = await version_now(database)
            await book(database, client, payment=30)
            mails = await told(database)
            second = await version_now(database)

        assert by_key(mails) == by_key([*each_seat_told(version=first), *each_seat_told(version=second, payment=30)])


@pytest.mark.parametrize(
    ("second", "act"),
    [
        pytest.param(None, agree, id="its own press"),
        pytest.param(None, enter, id="the league's entry of it"),
        pytest.param(PROPOSED, discard, id="a discarded proposal"),
    ],
)
async def test_the_second_clubs_agreement_after_the_booking_tells_each_seat_once(
    mongo_replica_set_url: str,
    second: Mapping[str, Any] | None,
    act: Callable[[AsyncDatabase, AsyncMongoClient], Awaitable[None]],
):
    """An answer raises no `version`, so the mails are keyed by the one the booking left."""

    async with a_league(mongo_replica_set_url, booked_now=True, second=second) as (database, client):
        await act(database, client)
        mails = await told(database)
        version = await version_now(database)

    assert by_key(mails) == each_seat_told(version=version)
