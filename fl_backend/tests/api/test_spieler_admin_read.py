from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.spieler.admin_router import get_spieler_admin, get_spieler_saison
from app.core.collections import Collection
from tests.database import a_clean_database
from tests.documents import rules_document, saison_document, saison_spieler_document, spieler_document
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_spieler_admin_read_test")

SAISON_ID = "2026"
OTHER_SAISON_ID = "2025"

TEAM_OID = ObjectId("6890a1b2c3d4e5f608410001")

ANNA_OID = ObjectId("6890a1b2c3d4e5f608410011")


@asynccontextmanager
async def on_a_league(url: str) -> AsyncGenerator[AsyncDatabase]:
    """Anna in one club's squad of two seasons, each row its own number, the running season's its captain."""

    async with a_clean_database(url, DATABASE_NAME) as (_, database):
        await database[Collection.SAISONS].insert_one(saison_document(SAISON_ID, "active", rules=rules_document()))
        await database[Collection.SAISONS].insert_one(saison_document(OTHER_SAISON_ID, "past", rules=rules_document()))
        await database[Collection.SPIELER].insert_one(spieler_document(ANNA_OID, "Anna", "Arndt", email="anna@beispielschule.example.org"))
        await database[Collection.SAISON_SPIELER].insert_many(
            [
                saison_spieler_document(ANNA_OID, SAISON_ID, TEAM_OID, nummer="7", rolle="kapitaen"),
                saison_spieler_document(ANNA_OID, OTHER_SAISON_ID, TEAM_OID, nummer="9"),
            ]
        )

        yield database


async def the_editor(database: AsyncDatabase, spieler_id: ObjectId, saison_id: str = SAISON_ID) -> Any:
    return await get_spieler_saison(spieler_id=spieler_id, saison_id=saison_id, db=database)


@pytest.mark.db
class TestTheEditor:
    async def test_it_stands_on_the_saison_s_row(self, mongo_replica_set_url: str):
        """Anna holds a row in two seasons, each its own number."""

        async with on_a_league(mongo_replica_set_url) as database:
            current = await the_editor(database, ANNA_OID)
            former = await the_editor(database, ANNA_OID, OTHER_SAISON_ID)

        assert (current.kader.nummer, former.kader.nummer) == ("7", "9")

    async def test_it_marks_a_nummer_and_names_each_rolle_another_live_row_of_the_squad_holds(self, mongo_replica_set_url: str):
        """Unmarked, the page calls a row regular that the season's list marks; her own role named, her box offers it as taken."""

        async with on_a_league(mongo_replica_set_url) as database:
            await database[Collection.SAISON_SPIELER].insert_many(
                [
                    saison_spieler_document(ObjectId(), SAISON_ID, TEAM_OID, nummer="7", rolle="co_kapitaen"),
                    saison_spieler_document(ObjectId(), OTHER_SAISON_ID, TEAM_OID, nummer="9", rolle="kapitaen", inactive_since="2025-10-01"),
                ]
            )
            shared = await the_editor(database, ANNA_OID)
            alone = await the_editor(database, ANNA_OID, OTHER_SAISON_ID)

        assert (shared.kader.nummer_double, alone.kader.nummer_double) == (True, False)
        assert (shared.taken_rollen, alone.taken_rollen) == (["co_kapitaen"], [])


@pytest.mark.db
async def test_the_list_reads_each_instagram_answer_off_its_own_einwilligung(mongo_replica_set_url: str):
    """Crossed, an administrator posts the photo of a pupil who allowed their name alone."""

    async with on_a_league(mongo_replica_set_url) as database:
        await database[Collection.SPIELER].update_one(
            {"_id": ANNA_OID}, {"$set": {"einwilligung.instagram_name": True, "einwilligung.instagram_media": False}}
        )
        [anna] = (await get_spieler_admin(saison_id=SAISON_ID, db=database)).spieler

    assert (anna.instagram_name, anna.instagram_media) == (True, False)
