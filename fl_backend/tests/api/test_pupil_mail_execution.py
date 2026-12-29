"""The mail a pupil is owed of their own squad row: its admission, its retirement by a seat or the league, and its return."""

from collections.abc import AsyncGenerator, Awaitable, Callable, Mapping
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.registrierungen import person_router as registrierungen
from app.api.registrierungen.schemas import FLRegistrierungAdmitPayload
from app.api.spieler import admin_router, person_router
from app.core.collections import Collection
from tests import documents
from tests.acts import acting_as
from tests.database import a_clean_database
from tests.documents import SPIELER_TEXT_VERSIONS
from tests.handles import wired
from tests.isolation import InterleavedCollection
from tests.records import record_collections
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_pupil_mail_test")

SAISON_ID = "2026"
TODAY = "2026-04-01"
NOW = datetime(2026, 4, 1, 12, 30, tzinfo=ZoneInfo("Europe/Berlin"))

TEAM_OID = ObjectId("6890a1b2c3d4e5f607a80001")
TEAM_NAME = "Zorbanax"
# The seat holder whose press takes a pupil out, as `kontaktperson_document` folds "Anna".
ANNA = "anna@example.com"
ADMINISTRATOR = "verwaltung@example.org"

# Two pupils of the squad, the one written to seeded first, so a mail reading the first person it finds names the other.
OTHER_PUPIL = ObjectId("6890a1b2c3d4e5f607a90001")
PUPIL = ObjectId("6890a1b2c3d4e5f607a90002")
PUPIL_ADDRESS = "thessaly.okonkwo@beispielschule.example.org"
OTHER_ADDRESS = "bea.biber@beispielschule.example.org"


@asynccontextmanager
async def on_a_league(url: str) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """One active season, one club with a confirmed seat, and both pupils in its squad, live."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (client, database):
        await database[Collection.SAISONS].insert_one(
            documents.saison_document(SAISON_ID, "active", start_date="2026-04-20", rules=documents.rules_document(allowed_stufen=["Q1", "Q2"]))
        )
        seat = documents.kontaktperson_document("Anna", confirmed_at="2026-03-21")
        await database[Collection.SAISON_TEAMS].insert_one(
            documents.saison_team_document(
                SAISON_ID,
                TEAM_OID,
                TEAM_NAME,
                "ZOX",
                kontakte={"trainer": None, "ansprechperson": seat, "stellvertretung": None, "trainer_is_also": None},
            )
        )
        await database[Collection.SPIELER].insert_many(
            [
                documents.spieler_document(OTHER_PUPIL, "Bea", "Biber", email=OTHER_ADDRESS),
                documents.spieler_document(PUPIL, "Thessaly", "Okonkwo-Brandt", email=PUPIL_ADDRESS),
            ]
        )
        await database[Collection.SAISON_SPIELER].insert_many(
            [documents.saison_spieler_document(OTHER_PUPIL, SAISON_ID, TEAM_OID), documents.saison_spieler_document(PUPIL, SAISON_ID, TEAM_OID)]
        )

        yield database, client


class Watched:
    """The Postausgang a write reaches, and how many of its rows a reader outside the write saw once the write owed its mail."""

    def __init__(self, database: AsyncDatabase) -> None:
        self.seen_outside: int | None = None

        async def look_from_outside() -> None:
            self.seen_outside = await database[Collection.OUTBOX].count_documents({})

        self.collection = InterleavedCollection(database[Collection.OUTBOX], look_from_outside, after="insert_many")


Write = Callable[[AsyncDatabase, AsyncMongoClient, Any], Awaitable[Any]]


async def admit_a_registrierung(database: AsyncDatabase, client: AsyncMongoClient, outbox: Any) -> None:
    """The pupil's own registration admitted by the seat: a confirmed one whose address is already the pupil's, their row retired."""

    await database[Collection.SAISON_SPIELER].update_one({"spieler_id": PUPIL}, {"$set": {"inactive_since": "2026-03-01"}})
    registrierung = documents.registrierung_document(
        ObjectId(),
        PUPIL_ADDRESS,
        saison_id=SAISON_ID,
        team_id=TEAM_OID,
        first_name="Thessaly",
        last_name="Okonkwo-Brandt",
        token="hwGqQ4kP6yJr3VnZbT8sXeM2dLuF9aCwR1oY5iN7pKg",
        submitted_at="2026-03-30",
        deadline="2026-04-06",
        stufe="Q1",
        confirmed={
            "birth_date": "2009-05-04",
            "scope": "internal",
            "media": False,
            "text_versions": SPIELER_TEXT_VERSIONS,
            "today": "2026-03-31",
            "at": "2026-03-31T08:00:00+00:00",
        },
    )
    await database[Collection.REGISTRIERUNGEN].insert_one(registrierung)
    handles = wired(registrierungen.admit, database, outbox_collection=outbox)
    await registrierungen.admit(
        registrierung_id=registrierung["_id"],
        # The person the address resolves to, whose stored name and birthdate the registration repeats.
        admit_data=FLRegistrierungAdmitPayload(spieler_id=None),
        identifier=ANNA,
        **handles,
        records=record_collections(database),
        db=client,
        germany_now=NOW,
    )


async def take_out_as_the_seat(database: AsyncDatabase, client: AsyncMongoClient, outbox: Any) -> None:
    await person_router.delete_kader_row(
        team_id=TEAM_OID,
        saison_id=SAISON_ID,
        spieler_id=PUPIL,
        identifier=ANNA,
        **wired(person_router.delete_kader_row, database, outbox_collection=outbox),
        records=record_collections(database),
        db=client,
        today=TODAY,
        germany_now=NOW,
    )


async def take_out_as_the_league(database: AsyncDatabase, client: AsyncMongoClient, outbox: Any) -> None:
    with acting_as(ADMINISTRATOR):
        await admin_router.delete_saison_spieler(
            spieler_id=PUPIL,
            saison_id=SAISON_ID,
            **wired(admin_router.delete_saison_spieler, database, outbox_collection=outbox),
            db=client,
            today=TODAY,
            germany_now=NOW,
        )


async def bring_back_as_the_league(database: AsyncDatabase, client: AsyncMongoClient, outbox: Any) -> None:
    await database[Collection.SAISON_SPIELER].update_one({"spieler_id": PUPIL}, {"$set": {"inactive_since": "2026-03-01"}})
    with acting_as(ADMINISTRATOR):
        await admin_router.reactivate_saison_spieler(
            spieler_id=PUPIL,
            saison_id=SAISON_ID,
            **wired(admin_router.reactivate_saison_spieler, database, outbox_collection=outbox),
            db=client,
            germany_now=NOW,
        )


# The seeded row is released, which a return keeps, so its mail names no release to wait for.
WRITES: Mapping[str, tuple[Write, str, bool]] = {
    "the admission": (admit_a_registrierung, "kader_admitted", False),
    "a seat's removal": (take_out_as_the_seat, "kader_retired", False),
    "the league's removal": (take_out_as_the_league, "kader_retired", True),
    "the league's return": (bring_back_as_the_league, "kader_admitted", True),
}


@pytest.mark.parametrize("write", WRITES)
async def test_each_write_owes_its_pupil_one_mail_inside_its_transaction(mongo_replica_set_url: str, write: str):
    """Owed outside the write, the mail would stand for a write that rolled back; read off another record, it tells a stranger."""

    run, kind, released = WRITES[write]
    async with on_a_league(mongo_replica_set_url) as (database, client):
        watched = Watched(database)
        await run(database, client, watched.collection)
        owed = await database[Collection.OUTBOX].find({}, {"_id": 0, "kind": 1, "to": 1, "data": 1}).to_list(length=None)

    assert watched.seen_outside == 0, "the mail was visible outside the write before it committed"
    assert owed == [
        {"kind": kind, "to": PUPIL_ADDRESS, "data": {"kind": kind, "team": TEAM_NAME, "saison_id": SAISON_ID, "released": released}}
    ]


async def test_a_pupil_taken_out_brought_back_and_taken_out_again_is_told_each_time(mongo_replica_set_url: str):
    """Keyed by one key per row and kind, the second removal would read as a replay of the first and be dropped."""

    async with on_a_league(mongo_replica_set_url) as (database, client):
        outbox = database[Collection.OUTBOX]
        await take_out_as_the_league(database, client, outbox)
        with acting_as(ADMINISTRATOR):
            await admin_router.reactivate_saison_spieler(
                spieler_id=PUPIL,
                saison_id=SAISON_ID,
                **wired(admin_router.reactivate_saison_spieler, database),
                db=client,
                germany_now=NOW,
            )
        await take_out_as_the_league(database, client, outbox)
        # A second press on a row already out moves nothing and owes nothing.
        await take_out_as_the_league(database, client, outbox)
        kinds = [row["kind"] async for row in outbox.find({"to": PUPIL_ADDRESS}).sort("_id", 1)]

    assert kinds == ["kader_retired", "kader_admitted", "kader_retired"]
