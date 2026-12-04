"""An administrator's erasure on a mailed request, held against the person's own erasure's whole-database seed."""

from collections.abc import AsyncGenerator, Awaitable, Callable, Iterator, Mapping
from contextlib import asynccontextmanager
from datetime import UTC
from typing import Any, cast

import pytest
from bson import ObjectId
from httpx2 import AsyncClient, Response
from pymongo import AsyncMongoClient
from pymongo.asynchronous.collection import AsyncCollection
from pymongo.asynchronous.database import AsyncDatabase

from app.core.codes import Code
from app.core.collections import Collection
from app.core.crud import ANCHOR_FIELD
from app.core.db import collection_dependency
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_KEY, ADMINISTRATORS, grants_for_the_suite
from tests.database import a_clean_database
from tests.documents import address_change_document, spiel_document, spieler_document
from tests.erasure import what_the_erasure_took
from tests.erasure_corpus import (
    FIRST_NAME,
    IDENTIFIER,
    LAST_NAME,
    NOW,
    OTHER_SCHIEDSRICHTER_CHANGE_OID,
    PAYMENT,
    PUPIL_OID,
    SAISON_ID,
    SCHIEDSRICHTER_OID,
    SPIELTAG_OID,
    THEIR_GRANT_OID,
    THEIR_VALUES,
    TYPED,
    a_grant,
    a_person_holding_everything,
    as_person,
)
from tests.erasure_corpus import PATH as OWN_ERASURE_PATH
from tests.isolation import InterleavedCollection
from tests.session_headers import StampedHeaders
from tests.whole_database import everything_in, where_held
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_erasure_on_request_test")

PATH = "/api/identity/erasure"
VIEW_PATH = f"{PATH}/view"

# The suite's owner, and an administrator holding no owner's power, who presses unless a case says otherwise.
OWNER, OPERATOR = ADMINISTRATORS[0], ADMINISTRATORS[1]

REASON = "Mail vom 30.03.2026, Betreff: Bitte löscht alle meine Daten"


@asynccontextmanager
async def on_a_league(url: str) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The person holding everything, beside the suite's grants, on the shipped indexes."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (client, database):
        await database[Collection.GRANTS].insert_many(grants_for_the_suite())
        await a_person_holding_everything(database)

        yield database, client


@asynccontextmanager
async def on_a_league_of_its_own(url: str) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The suite's grants alone, the case seeding what else it needs."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (client, database):
        await database[Collection.GRANTS].insert_many(grants_for_the_suite())

        yield database, client


async def posted(url: str, path: str, body: Mapping[str, Any], *, by: str = OPERATOR) -> Response:
    async with app_client(url, app=app_under_test(DATABASE_NAME), now=NOW) as http:
        return await http.post(path, json=dict(body), headers=StampedHeaders(by, ADMIN_KEY))


def erasure_of(email: str = TYPED, reason: str = REASON) -> dict[str, str]:
    return {"email": email, "reason": reason}


def view_of(email: str = TYPED) -> dict[str, str]:
    return {"email": email}


def _object_ids(value: Any) -> Iterator[ObjectId]:
    if isinstance(value, ObjectId):
        yield value
    elif isinstance(value, Mapping):
        for item in value.values():
            yield from _object_ids(item)
    elif isinstance(value, list):
        for item in value:
            yield from _object_ids(item)


def _ranked(value: Any, rank: Mapping[ObjectId, int]) -> Any:
    if isinstance(value, ObjectId):
        return rank[value]
    if isinstance(value, Mapping):
        return {key: _ranked(item, rank) for key, item in value.items()}
    if isinstance(value, list):
        return [_ranked(item, rank) for item in value]
    return value


def what_is_left(collections: Mapping[str, list[Any]]) -> Any:
    """The database by rank, since two seeds mint ids in one order and ranks compare where ids cannot."""

    # The log differs by its one row, who wrote it, and a grant by its anchor's count.
    left = {name: [dict(document) for document in documents] for name, documents in collections.items() if name != Collection.ACTION_LOG}
    for row in left.get(Collection.GRANTS, []):
        row.pop(ANCHOR_FIELD, None)

    return _ranked(left, {object_id: index for index, object_id in enumerate(sorted(set(_object_ids(left))))})


@pytest.mark.db
class TestTheErasureRunsWhole:
    """The person's whole data on one pass, with no precondition about their state."""

    async def test_the_persons_own_route_leaves_the_same_database(self, mongo_replica_set_url: str):
        """Fails where the two routes ever run different scopes or steps; the log's one row, who acted, is all that differs."""

        async def after(request: Callable[[AsyncClient], Awaitable[Response]]) -> Any:
            async with on_a_league(mongo_replica_set_url) as (database, client):
                async with app_client(mongo_replica_set_url, app=app_under_test(DATABASE_NAME), now=NOW) as http:
                    status = (await request(http)).status_code

                return status, what_is_left(await everything_in(database))

        by_the_administrator = await after(lambda http: http.post(PATH, json=erasure_of(), headers=StampedHeaders(OPERATOR, ADMIN_KEY)))
        by_the_person = await after(lambda http: http.post(OWN_ERASURE_PATH, headers=as_person(TYPED)))

        assert (by_the_administrator[0], by_the_person[0]) == (204, 204)
        assert by_the_administrator[1] == by_the_person[1]


@pytest.mark.db
class TestAGrantHoldersAddress:
    """`admin_address` judged inside the erasure's transaction, so its retry meets a grant landing within it."""

    async def test_a_grant_landing_inside_the_erasure_is_refused_by_its_retry(self, mongo_replica_set_url: str):
        """Judged once ahead of the transaction, the retry would end a grant this administrator could not revoke."""

        granted: list[int] = []
        racing: list[InterleavedCollection] = []

        async with on_a_league_of_its_own(mongo_replica_set_url) as (database, client):
            # One pupil row alone, so only the grants' anchor meets the addition: on a fuller seed another row conflicts, and
            # the case passes with the anchor gone.
            await database[Collection.SPIELER].insert_one(spieler_document(PUPIL_OID, FIRST_NAME, LAST_NAME, email=IDENTIFIER))
            held = await where_held(database, *THEIR_VALUES)
            served = app_under_test(DATABASE_NAME)
            async with app_client(mongo_replica_set_url, app=served, now=NOW) as http:

                async def grant() -> None:
                    added = await http.post("/api/grants", json={"email": IDENTIFIER}, headers=StampedHeaders(OWNER, ADMIN_KEY))
                    granted.append(added.status_code)

                async def pupils() -> AsyncCollection:
                    # The app's own client: the request's session belongs to it. The rival commits at the pupils' read
                    # ahead of the erasure's first write, inside the attempt.
                    spieler = served.state.db_client[DATABASE_NAME][Collection.SPIELER]
                    racing.append(InterleavedCollection(spieler, grant, before="aggregate"))
                    return cast(AsyncCollection, racing[-1])

                served.dependency_overrides[collection_dependency(Collection.SPIELER)] = pupils
                response = await http.post(PATH, json=erasure_of(), headers=StampedHeaders(OPERATOR, ADMIN_KEY))

            left, row = await where_held(database, *THEIR_VALUES), await database[Collection.GRANTS].find_one({"address": IDENTIFIER})

        assert (response.status_code, response.json().get("error_code"), granted) == (403, Code.ADMIN_ADDRESS, [204])
        assert row is not None and row["admin_tier"] == "administration"
        # The rows the grant wrote aside, every value stands where it stood.
        assert aside_the_grants_own_rows(left) == aside_the_grants_own_rows(held)
        # The premise last: the first attempt passed its judgement and read the pupils, which a grant landing first refuses.
        racing[0].assert_landed_inside(serially=0)


@pytest.mark.db
class TestTheCounts:
    """What the person's erasure removes or empties, by its own selections, counted, named nowhere and stored nowhere."""

    async def test_they_count_what_the_erasure_then_takes_and_name_nobody(self, mongo_replica_set_url: str):
        """Read against the stored data the erasure takes, so a kind counted short is caught whatever the seed holds."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await a_grant(database, THEIR_GRANT_OID, IDENTIFIER, "administration")
            # A change still asking its address on file, which the person's own preview leaves uncounted and this one counts.
            await database[Collection.ADDRESS_CHANGES].insert_one(
                address_change_document(address="noch.gefragt@example.com", email=IDENTIFIER, token_hash=None, day="2126-03-30", way="account")
            )
            # One still to come beside the seed's own, which was played and keeps its booking naming nobody: a count of
            # every booking would read two. Later on `NOW`'s own day, so a count judging by the day alone reads none.
            await database[Collection.SPIELE].insert_one(
                spiel_document(
                    spiel_id=ObjectId(),
                    saison_id=SAISON_ID,
                    spiel_nr=5,
                    spieltag_id=SPIELTAG_OID,
                    date="2126-04-01",
                    time="18:00:00",
                    schiedsrichter={"schiedsrichter_id": SCHIEDSRICHTER_OID, "payment": PAYMENT},
                )
            )
            before = await everything_in(database)
            view = await posted(mongo_replica_set_url, VIEW_PATH, view_of(), by=OWNER)
            untouched = before == await everything_in(database)
            erasure = await posted(mongo_replica_set_url, PATH, erasure_of(), by=OWNER)

            status, taken = erasure.status_code, what_the_erasure_took(before, await everything_in(database))

        # Whether the erasure mails the administrators is no count of what it takes.
        counts = {kind: count for kind, count in view.json().items() if kind != "tells_the_holders"}

        assert view.status_code == 200, counts
        assert (untouched, status) == (True, 204)
        # The fixture still to come is the one booking taken off, and the one the preview counts.
        assert counts == taken
        # The premise: an address holding nothing would agree on zeros.
        assert all(counts.values())


# The address the seed's referee change moves away from, given a grant by the cases below.
CHANGING_HOLDER = "kraus.bernd@example.com"
CHANGING_HOLDER_GRANT_OID = ObjectId("6890a1b2c3d4e5f607e00003")


@pytest.mark.db
class TestAGrantHoldersPendingChange:
    """A grant holder's change naming the address is counted and ended only by the owner, the counts refused as the erasure is."""

    async def test_the_counts_refuse_it_for_an_administrator_without_an_owners_power(self, mongo_replica_set_url: str):
        """Answered with counts, the question would offer an erasure its press refuses only after the passkey touch."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await a_grant(database, CHANGING_HOLDER_GRANT_OID, CHANGING_HOLDER, "administration")
            by_operator, by_owner = [await posted(mongo_replica_set_url, VIEW_PATH, view_of(), by=by) for by in (OPERATOR, OWNER)]

        assert (by_operator.status_code, by_operator.json()["error_code"]) == (403, Code.FOREIGN_ADDRESS_CHANGE)
        assert (by_owner.status_code, by_owner.json()["address_change"]) == (200, 2)

    async def test_the_erasure_ending_it_is_the_owners(self, mongo_replica_set_url: str):
        """Ending it is a discard, which only the owner makes of an administrator's change."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await a_grant(database, CHANGING_HOLDER_GRANT_OID, CHANGING_HOLDER, "administration")
            before = await everything_in(database)
            by_operator = await posted(mongo_replica_set_url, PATH, erasure_of())
            untouched = before == await everything_in(database)
            by_owner = by_operator if by_operator.status_code == 204 else await posted(mongo_replica_set_url, PATH, erasure_of(), by=OWNER)
            ended = await database[Collection.ADDRESS_CHANGES].find_one({"_id": OTHER_SCHIEDSRICHTER_CHANGE_OID})
            owners_status = by_owner.status_code

        assert (by_operator.status_code, by_operator.json()["error_code"], untouched) == (403, Code.FOREIGN_ADDRESS_CHANGE, True)
        assert owners_status == 204
        assert ended is not None and ended["ended"]["kind"] == "discarded"

    async def test_the_counts_refuse_the_administrators_own_change_as_the_erasure_does(self, mongo_replica_set_url: str):
        """The tool answers `own_address` first for this change, which the erasure's refusal does not, so the two could part."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            # The administrator's own address moving to the one erased, confirmed by the new mailbox, which tells the holders.
            change = address_change_document(address=OPERATOR, email=IDENTIFIER, token_hash="their-own-new-address", day="2126-03-29")
            await database[Collection.ADDRESS_CHANGES].insert_one({**change, "confirmed_at": NOW.astimezone(UTC)})
            by_operator, by_owner = [await posted(mongo_replica_set_url, VIEW_PATH, view_of(), by=by) for by in (OPERATOR, OWNER)]
            erasure = await posted(mongo_replica_set_url, PATH, erasure_of())

        assert [(response.status_code, response.json()["error_code"]) for response in (by_operator, erasure)] == [
            (403, Code.FOREIGN_ADDRESS_CHANGE)
        ] * 2
        assert (by_owner.status_code, by_owner.json()["address_change"], by_owner.json()["tells_the_holders"]) == (200, 3, True)


@pytest.mark.db
class TestTheReference:
    async def test_the_erasures_one_row_holds_it_stripped_and_names_the_administrator(self, mongo_replica_set_url: str):
        """Catches the row left out, or written under the erased person: it is the one record of an erasure past the mail thread."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            response = await posted(mongo_replica_set_url, PATH, erasure_of(reason=f"  {REASON}  "))

            status, rows = (
                response.status_code,
                await database[Collection.ACTION_LOG].find({"action": "erasure.on_request"}).to_list(length=None),
            )

        assert status == 204
        assert [(row["by"], row["label"], row["record_id"]) for row in rows] == [(OPERATOR, REASON, None)]


# Where a grant's creation names its address: the grant, its notice and its act's label.
THE_GRANTS_OWN_ROWS = frozenset({Collection.GRANTS, Collection.OUTBOX, Collection.ACTION_LOG})


def aside_the_grants_own_rows(held: Mapping[str, list[str]]) -> dict[str, list[str]]:
    return {value: [name for name in found if name not in THE_GRANTS_OWN_ROWS] for value, found in held.items()}
