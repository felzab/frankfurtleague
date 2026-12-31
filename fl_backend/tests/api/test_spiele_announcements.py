from collections.abc import AsyncIterator
from datetime import UTC, datetime

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.spiele.system_router import get_announcements
from app.core.collections import Collection
from tests import documents
from tests.database import held_corpus, shared_client
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_spiele_announcements_test")

SAISON, PLANNED = "2126", "2127"
TODAY = "2126-05-20"
HOME, AWAY = ObjectId("6890a1b2c3d4e5f607440001"), ObjectId("6890a1b2c3d4e5f607440002")
SPIELORT = ObjectId("6890a1b2c3d4e5f607440011")
SPIELTAG = ObjectId("6890a1b2c3d4e5f607440021")


@pytest.fixture(scope="module")
async def seeded_url(mongo_replica_set_url: str) -> AsyncIterator[str]:
    def spiel(number: int, **fields: object) -> dict[str, object]:
        sides = {"team1": {"team_id": HOME, "tore": None}, "team2": {"team_id": AWAY, "tore": None}}
        return documents.spiel_document(
            **{
                "spiel_id": ObjectId(f"6890a1b2c3d4e5f6074401{number:02d}"),
                "saison_id": SAISON,
                "spiel_nr": number,
                "spieltag_id": SPIELTAG,
                **sides,
                **fields,
            }
        )

    async def seed(database: AsyncDatabase) -> None:
        await database[Collection.SAISONS].insert_many(
            [documents.saison_document(SAISON, "active"), documents.saison_document(PLANNED, "future")]
        )
        await database[Collection.SPIELTAGE].insert_one(documents.spieltag_document(SPIELTAG, SAISON, 1))
        await database[Collection.SAISON_TEAMS].insert_many(
            [documents.saison_team_document(SAISON, HOME, "Ahorn", "AHO"), documents.saison_team_document(SAISON, AWAY, "Linde", "LIN")]
        )
        await database[Collection.SPIELORTE].insert_one(documents.spielort_document(SPIELORT, "Sportanlage Lindenhof"))
        await database[Collection.SPIELE].insert_many(
            [
                spiel(1, date="2126-05-06", time="18:00:00"),
                spiel(2, date="2126-05-07", time="18:00:00", sonderereignis="ausgefallen"),
                spiel(3, date="2126-06-19", time="19:30:00", spielort={"spielort_id": SPIELORT, "mietpreis": 40}),
                spiel(4, date="2126-06-20"),
                spiel(5),
                spiel(6, saison_id=PLANNED),
            ]
        )

    async with held_corpus(mongo_replica_set_url, DATABASE_NAME, seed):
        yield mongo_replica_set_url


async def test_the_running_season_s_matches_are_announced_from_two_weeks_behind_on(seeded_url: str):
    """A match left out is never sold, one of a planned season sold before its Spielplan stands, and a wrong hour sends the buyers at it."""

    served = await get_announcements(db=shared_client(seeded_url)[DATABASE_NAME], today=TODAY)

    assert [(spiel.spiel_nr, spiel.start) for spiel in served.spiele] == [
        (2, datetime(2126, 5, 7, 16, tzinfo=UTC)),
        (3, datetime(2126, 6, 19, 17, 30, tzinfo=UTC)),
        (4, None),
        (5, None),
    ]
    first, booked, *_ = served.spiele
    assert first.sonderereignis == "ausgefallen"
    assert (booked.team1, booked.team2) == ("Ahorn", "Linde")
    assert booked.spielort is not None
    assert (booked.spielort.name, booked.spielort.address.model_dump()) == ("Sportanlage Lindenhof", dict(documents.ADDRESS))
