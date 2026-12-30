from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from pymongo.asynchronous.database import AsyncDatabase

from app.api.saisons.admin_router import get_saisons_admin, post_saison
from app.api.saisons.schemas import FIRST_SAISON_RULES, FLPostSaisonPayload
from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import APIError
from tests import documents
from tests.database import a_clean_database
from tests.handles import wired
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_saison_create_test")

TODAY = "2026-03-15"


async def _create(database: AsyncDatabase, *, start: str = "2028-01-01", end: str = "2028-06-30") -> None:
    payload = FLPostSaisonPayload(start_date=start, end_date=end)
    await post_saison(saison_data=payload, **wired(post_saison, database), db=database.client)


async def _listed(database: AsyncDatabase) -> Any:
    return await get_saisons_admin(**wired(get_saisons_admin, database), today=TODAY)


async def _saisons(database: AsyncDatabase) -> list[tuple[str, str]]:
    return [(row["_id"], row["status"]) async for row in database[Collection.SAISONS].find({}, {"status": 1}).sort("_id", 1)]


@asynccontextmanager
async def _on(url: str, stored: list[tuple[str, str]]) -> AsyncGenerator[AsyncDatabase]:
    async with a_clean_database(url, DATABASE_NAME) as (_, database):
        for saison_id, status in stored:
            await database[Collection.SAISONS].insert_one(documents.saison_document(saison_id, status))

        yield database


class TestTheCreateMakesTheNextSaison:
    async def test_a_year_skipped_is_no_year_in_the_new_saisons_id(self, mongo_replica_set_url: str):
        """What belongs to a season is deleted by its id's year: counted on from the newest instead, a skipped year deletes it too early."""

        stored = [("2026", "past"), ("2027", "active")]
        async with _on(mongo_replica_set_url, stored) as database:
            await _create(database, start="2029-03-01", end="2029-06-30")
            saisons = await _saisons(database)

        assert saisons == [*stored, ("2029", "future")]

    @pytest.mark.parametrize(
        ("start", "end", "box"),
        [
            pytest.param("2027-08-01", "2027-12-31", "start_date", id="in-the-newests-year"),
            pytest.param("2028-08-01", "2029-01-01", "end_date", id="past-its-year"),
        ],
    )
    async def test_days_outside_the_saisons_own_year_refuse_the_create(self, mongo_replica_set_url: str, start: str, end: str, box: str):
        async with _on(mongo_replica_set_url, [("2027", "active")]) as database:
            with pytest.raises(APIError) as refused:
                await _create(database, start=start, end=end)

        assert [(fault.path, fault.code) for fault in refused.value.faults] == [((box,), Code.SAISON_OUTSIDE_YEAR)]

    @pytest.mark.parametrize(
        ("stored", "carried"),
        [
            pytest.param([], FIRST_SAISON_RULES.model_dump(mode="json"), id="the-league's-first-starting-rules"),
            pytest.param(
                [("2026", "past"), ("2027", "active")],
                documents.rules_document(points=documents.unentschieden_points(win=4)),
                id="the-newest's-rules",
            ),
        ],
    )
    async def test_the_new_saison_carries_on_the_newest_saisons_rules(
        self, mongo_replica_set_url: str, stored: list[tuple[str, str]], carried: dict[str, Any]
    ):
        """An older season's rules handed on, or a first season's starting rules lost, would stand on the new season unremarked."""

        async with _on(mongo_replica_set_url, stored) as database:
            # The older season's rules apart from the newest's, so a create reading the wrong one is caught.
            await database[Collection.SAISONS].update_one({"_id": "2027"}, {"$set": {"rules.points.win_points": 4}})
            await _create(database)

            # The one planned season a league holds, which the create stores.
            new = await database[Collection.SAISONS].find_one({"status": "future"})

        assert new is not None
        assert (new["rules"], new["bewerbung"], new["registrierung"]) == (carried, None, None)

    async def test_a_planned_saison_standing_refuses_the_create_and_the_list_says_so(self, mongo_replica_set_url: str):
        """A second planned season would be one created out of turn; the list naming no refusal offers a press the write refuses."""

        async with _on(mongo_replica_set_url, [("2026", "active"), ("2027", "future")]) as database:
            listed = await _listed(database)
            with pytest.raises(APIError) as refused:
                await _create(database)
            saisons = await _saisons(database)

        refusal = refused.value
        assert listed.refusals.create == Code.CREATE_SAISON_FUTURE_STANDS
        assert (refusal.status_code, refusal.error_code, refusal.faults) == (409, Code.CREATE_SAISON_FUTURE_STANDS, ())
        assert saisons == [("2026", "active"), ("2027", "future")]


class TestTheListOrder:
    async def test_every_saison_is_listed_newest_first_by_id(self, mongo_replica_set_url: str):
        """Its readers take the newest season off the list's head: served in another order, the next season takes an older one's days."""

        # Stored out of order, so a list served in the order it was written fails here too.
        async with _on(mongo_replica_set_url, [("2027", "future"), ("2025", "past"), ("2026", "active")]) as database:
            listed = await _listed(database)

        assert [saison.id for saison in listed.saisons] == ["2027", "2026", "2025"]
