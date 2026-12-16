"""The share a save mails to each club asked about the match as it stands, where that save changed it."""

from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.core.collections import Collection
from app.shared.schemas.literals import KONTAKT_SEATS
from tests import documents
from tests.database import a_clean_database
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


def row(team_id: ObjectId, **fields: Any) -> dict[str, Any]:
    """The club's row about the fixture's Ansetzung, asked and open unless `fields` says otherwise."""

    return documents.spielbestaetigung_document(
        a_spiel(SPIEL, 1, DATE),
        party={"kind": "team", "team_id": team_id},
        **{"deadline": DEADLINE, "asked_at": TODAY, **fields},
    )


BOTH_AGREED = [row(ALPHA, answer=AGREED), row(BETA, answer=AGREED)]


@asynccontextmanager
async def a_league(url: str, *, rows: list[dict[str, Any]]) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The running season's fixture, no referee booked, and the clubs' `rows` about it."""

    async with a_clean_database(url, DATABASE_NAME) as (client, database):
        await the_league(database, spiele=[a_spiel(SPIEL, 1, DATE, schiedsrichter=None)])
        if rows:
            await database[Collection.SPIELBESTAETIGUNGEN].insert_many(rows)

        yield database, client


async def book(database: AsyncDatabase, client: AsyncMongoClient, schiedsrichter_id: ObjectId = SCHIEDSRICHTER, payment: int = PAYMENT) -> None:
    """The match editor's save booking the referee at the fee."""

    payload = await payload_for(database, SPIEL, schiedsrichter={"schiedsrichter_id": schiedsrichter_id, "payment": payment})
    await call_patch(database, client, SPIEL, payload, confirming=[], now=NOW)


async def told(database: AsyncDatabase) -> list[Mapping[str, Any]]:
    return await database[Collection.OUTBOX].find({"kind": "spiel_kostenbeitrag"}, {"key": 1, "to": 1, "data": 1, "_id": 0}).to_list()


async def version_now(database: AsyncDatabase) -> int:
    return (await the_row(database, Collection.SPIELE, {"_id": SPIEL}))["version"]


def each_seat_told(*, version: int, payment: int = PAYMENT) -> list[Mapping[str, Any]]:
    """One mail to every confirmed seat of both clubs, keyed by the fixture's `version` after the write, stating the share."""

    data = {
        "kind": "spiel_kostenbeitrag",
        "spiel_nr": 1,
        "ansetzung": {"team1": NAMES[ALPHA][0], "team2": NAMES[BETA][0], "date": DATE, "time": "18:00:00", "spielort": "Sportpark"},
        "kostenbeitrag_mietpreis": MIETPREIS / 2,
        "kostenbeitrag_payment": payment / 2,
        "kostenbeitrag_due_on": DUE_ON,
    }

    return by_key(
        [
            {
                "key": f"spiel/{SPIEL}/kostenbeitrag/{version}/{team_id}/{seat}",
                "to": address(team_id, seat),
                "data": {**data, "team": NAMES[team_id][0]},
            }
            for team_id in (ALPHA, BETA)
            for seat in KONTAKT_SEATS
        ]
    )


def by_key(mails: list[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    return sorted(mails, key=lambda mail: mail["key"])


class TestTheSaveBookingTheReferee:
    @pytest.mark.parametrize(
        "second",
        [
            pytest.param({"answer": AGREED}, id="agreed"),
            pytest.param({}, id="silent"),
            pytest.param({"answer": PROPOSED}, id="proposing another day"),
            # No request goes to it any more, so this mail is the first to name it the costs.
            pytest.param({"asked_at": None, "deadline": "2126-03-31"}, id="confirmed only after the day to answer"),
        ],
    )
    async def test_a_booking_tells_each_club_once(self, mongo_replica_set_url: str, second: dict[str, Any]):
        """Whatever the second club answered, the request it was sent named the fee's half as open."""

        async with a_league(mongo_replica_set_url, rows=[row(ALPHA, answer=AGREED), row(BETA, **second)]) as (database, client):
            await book(database, client)
            mails = await told(database)
            version = await version_now(database)

        assert by_key(mails) == each_seat_told(version=version)

    async def test_a_booking_before_the_match_is_asked_about_tells_nobody(self, mongo_replica_set_url: str):
        """Its request names the costs as they then stand, so this mail would state the share before the match itself."""

        async with a_league(mongo_replica_set_url, rows=[]) as (database, client):
            await book(database, client)
            mails = await told(database)

        assert mails == []

    async def test_a_later_booking_at_the_same_share_tells_nobody_again(self, mongo_replica_set_url: str):
        """Another referee at the same fee: the save raises the fixture's `version`, and the share it leaves is the one told."""

        async with a_league(mongo_replica_set_url, rows=BOTH_AGREED) as (database, client):
            await book(database, client)
            first = await told(database)
            await book(database, client, schiedsrichter_id=OTHER_SCHIEDSRICHTER)
            mails = await told(database)

        assert by_key(mails) == by_key(first)

    async def test_a_later_save_moving_the_share_tells_each_seat_again(self, mongo_replica_set_url: str):
        async with a_league(mongo_replica_set_url, rows=BOTH_AGREED) as (database, client):
            await book(database, client)
            first = await version_now(database)
            await book(database, client, payment=30)
            mails = await told(database)
            second = await version_now(database)

        assert by_key(mails) == by_key([*each_seat_told(version=first), *each_seat_told(version=second, payment=30)])
