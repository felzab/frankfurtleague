"""The administration's read of one venue: the venue, and the fixtures still to be played there."""

import pytest
from bson import ObjectId

from app.api.spielorte.admin_router import get_spielort
from app.core.collections import Collection
from tests.database import a_clean_database
from tests.documents import saison_document, spiel_document, spielort_document
from tests.handles import wired
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_spielort_admin_read_test")

SPIELORT = ObjectId("6890a1b2c3d4e5f608520001")
RUNNING, PAST = "2026", "2025"


async def test_the_venue_serves_its_fixtures_still_to_come_in_the_seasons_not_yet_past(mongo_replica_set_url: str):
    """Match 2 of the running season is to come; its match 1 was struck out, and a past season's match 3 lies outside the bound."""

    def at_the_venue(saison_id: str, spiel_nr: int, **fields: object) -> dict[str, object]:
        booking = {"spielort": {"spielort_id": SPIELORT, "mietpreis": 40}, **fields}
        return spiel_document(spiel_id=ObjectId(), saison_id=saison_id, spiel_nr=spiel_nr, spieltag_id=ObjectId(), **booking)

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await database[Collection.SAISONS].insert_many([saison_document(PAST, "past"), saison_document(RUNNING, "active")])
        await database[Collection.SPIELORTE].insert_one(spielort_document(SPIELORT, "Halle Ost"))
        await database[Collection.SPIELE].insert_many(
            [
                at_the_venue(RUNNING, 1, sonderereignis="annulliert"),
                at_the_venue(RUNNING, 2),
                # Unplayed in a season the rollover closed, which no write leaves: here only to show the bound reads past it.
                at_the_venue(PAST, 3),
            ]
        )
        answer = await get_spielort(spielort_id=SPIELORT, **wired(get_spielort, database))

    assert [(spiel.saison_id, spiel.spiel_nr) for spiel in answer.spiele] == [(RUNNING, 2)]
