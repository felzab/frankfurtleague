"""How long the referees' hourly pass keeps the address of whoever looked at a licence: until that licence has run out."""

from datetime import UTC, datetime
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId

from app.api.schiedsrichter.system_router import sweep_schiedsrichter
from app.core.collections import Collection
from tests import documents
from tests.database import a_clean_database
from tests.handles import wired
from tests.worker import worker_database

# Module level: the pass writes in a transaction against a real mongod.
pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_schiedsrichter_schein_stamp_test")

# Berlin's 1 April, while UTC still reads 31 March: the day is the server's Berlin one.
NOW = datetime(2026, 4, 1, 0, 30, tzinfo=ZoneInfo("Europe/Berlin"))
TODAY, YESTERDAY = "2026-04-01", "2026-03-31"

LAPSED_OID = ObjectId("6890a1b2c3d4e5f607830001")
VALID_OID = ObjectId("6890a1b2c3d4e5f607830002")

LOOKER = "verwaltung@example.org"
LOOKED_AT = datetime(2025, 9, 1, 10, 0, tzinfo=UTC)


async def test_the_pass_forgets_who_looked_once_the_licence_has_run_out(mongo_replica_set_url: str):
    """A licence that ran out yesterday loses who saw it, keeping the day of the look; one valid through today keeps both."""

    def looked(oid: ObjectId, email: str, expires_on: str) -> dict:
        return documents.confirmed_schiedsrichter_document(
            oid,
            email,
            "Erika Mustermann",
            confirmed_at="2025-08-30",
            schein_expires_on=expires_on,
            schein_seen_by=LOOKER,
            schein_seen_at=LOOKED_AT,
        )

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME, constraints=True) as (client, database):
        await database[Collection.SCHIEDSRICHTER].insert_many(
            [looked(LAPSED_OID, "abgelaufen@example.org", YESTERDAY), looked(VALID_OID, "gueltig@example.org", TODAY)]
        )
        await sweep_schiedsrichter(**wired(sweep_schiedsrichter, database), db=client, germany_now=NOW)
        rows = {
            row["_id"]: (row["schein_seen_by"], row["schein_seen_at"], row["version"])
            async for row in database[Collection.SCHIEDSRICHTER].find({})
        }

    # Past the count, so an editor open on either referee still saves.
    assert rows == {LAPSED_OID: (None, LOOKED_AT, 0), VALID_OID: (LOOKER, LOOKED_AT, 0)}
