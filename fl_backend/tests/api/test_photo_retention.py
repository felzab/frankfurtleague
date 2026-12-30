"""The hourly pass's deletion of match pictures and registration links, which takes one season's and no other."""

import pytest
from bson import ObjectId

from app.api.saisons.system_router import sweep_saison_retention
from app.core.collections import Collection
from tests import documents
from tests.acts import deletions_of
from tests.database import a_clean_database
from tests.handles import wired
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_photo_retention_test")


async def test_a_saisons_match_pictures_and_registration_links_go_once_the_year_after_has_ended(mongo_replica_set_url: str):
    """The season before this year's keeps its own, and a photo and a logo belong to no season."""

    due = [documents.picture_document("spiel", ObjectId(), saison_id="2025") for _ in range(2)]
    kept = [
        documents.picture_document("spiel", ObjectId(), saison_id="2026"),
        documents.picture_document("spiel", ObjectId(), saison_id="2027"),
        documents.picture_document("spieler", ObjectId()),
        documents.picture_document("team", ObjectId()),
    ]

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (client, database):
        await database[Collection.SAISONS].insert_many(
            [documents.saison_document("2025", "past"), documents.saison_document("2026", "past"), documents.saison_document("2027", "active")]
        )
        await database[Collection.PICTURES].insert_many([*due, *kept])
        await database[Collection.INVITATIONS].insert_many(
            [
                documents.invitation_document(ObjectId(), saison_id=saison_id, team_id=ObjectId(), token=f"seeded-{saison_id}")
                for saison_id in ("2025", "2026", "2027")
            ]
        )
        response = await sweep_saison_retention(**wired(sweep_saison_retention, database, db=client, today="2027-03-15"))
        stored = await database[Collection.PICTURES].distinct("_id")
        links = await database[Collection.INVITATIONS].distinct("saison_id")
        deletions = await deletions_of(database, "retention.spiel_photos")

    assert (response.failed, set(stored)) == (0, {picture["_id"] for picture in kept})
    assert links == ["2026", "2027"]
    assert deletions == [("system", "2025", 2, None)]
