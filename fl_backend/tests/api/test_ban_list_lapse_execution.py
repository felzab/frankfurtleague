"""A ban's end on 31 December five years on, from the day the write stores to the pass that removes the row."""

import pytest

from app.api.ban_list.services import last_day_of
from app.api.saisons.system_router import sweep_saison_retention
from app.core.collections import Collection
from tests.database import a_clean_database
from tests.documents import ban_document
from tests.handles import wired
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_ban_list_lapse_test")

LAST_DAY = "2031-12-31"


def test_a_ban_runs_to_the_last_day_of_the_fifth_year_on():
    assert [last_day_of(day) for day in ("2026-01-01", "2026-12-31")] == [LAST_DAY, LAST_DAY]


@pytest.mark.db
async def test_the_pass_after_its_last_day_removes_a_ban_and_names_nobody(mongo_replica_set_url: str):
    """The same day on both sides of the page's promise: barred through it, and gone with the next."""

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (client, database):
        await database[Collection.BAN_LIST].insert_many(
            [
                ban_document("zorbanax@example.org", created_at="2026-12-31"),
                ban_document("quillhilde@example.org", created_at="2027-01-01"),
            ]
        )
        standing = []
        for today in (LAST_DAY, "2032-01-01"):
            await sweep_saison_retention(**wired(sweep_saison_retention, database, db=client, today=today))
            standing.append(sorted(await database[Collection.BAN_LIST].distinct("address")))
        rows = await database[Collection.ACTION_LOG].find({"action": "retention.bans"}).to_list(None)

    assert standing == [["quillhilde@example.org", "zorbanax@example.org"], ["quillhilde@example.org"]]
    assert [(row["by"], row["count"], row["record_id"]) for row in rows] == [("system", 1, None)]
