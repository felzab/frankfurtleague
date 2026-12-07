from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.ban_list.admin_router import delete_ban_list_entry, get_ban_list_entries
from app.api.ban_list.crud import address_is_barred
from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import DocumentNotFoundError
from tests.acts import acting_as
from tests.bans import ban_through_the_route
from tests.config import grants_for_the_suite
from tests.database import a_clean_database
from tests.documents import (
    address_change_document,
    kontakte_document,
    kontaktperson_document,
    rules_document,
    saison_document,
    saison_team_document,
    spieler_document,
)
from tests.erasure import erased
from tests.handles import wired
from tests.isolation import refused_code
from tests.stored import the_row
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_ban_list_test")

TODAY = "2126-04-01"
NOW = datetime(2126, 4, 1, 12, 30, tzinfo=ZoneInfo("Europe/Berlin"))

ADMIN = "admin@frankfurtleague.de"

BANNED = "Zorbanax@Beispielschule.example.org"
# The same person typing the same address differently: the case the write and the check must agree on.
BANNED_RETYPED = "zorbanax@beispielschule.example.org"
OTHER = "quillhilde@beispielschule.example.org"
# A row whose wait has not run out, which counts as held.
WAITING = "wartet@beispielschule.example.org"
# Where a holder's live change moves them.
INCOMING = "neue.adresse@beispielschule.example.org"

BAN_REASON = "Falsches Geburtsdatum bei der Anmeldung"

# The running season a ban needs to exist at all, and the one every case here counts from.
ACTIVE_SAISON_ID = "2026"
# The fifth season after it, the last a ban entered then covers.
BARRED_UNTIL = "2031"

SAISON_DOCUMENT: dict[str, Any] = saison_document(ACTIVE_SAISON_ID, "active", rules=rules_document(number_of_gruppen=2, allowed_stufen=["E1"]))


@asynccontextmanager
async def on_a_clean_list(url: str) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The shipped unique index, so a duplicate production would refuse fails here too."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (client, database):
        # The ban re-judges its actor's grant inside its transaction.
        await database[Collection.GRANTS].insert_many(grants_for_the_suite())
        await database[Collection.SAISONS].insert_one(dict(SAISON_DOCUMENT))

        yield database, client


async def ban(
    database: AsyncDatabase,
    client: AsyncMongoClient,
    *,
    email: str = BANNED,
    ban_reason: str = BAN_REASON,
    by: str = ADMIN,
    notify: bool = False,
) -> None:
    await ban_through_the_route(database, client, email=email, ban_reason=ban_reason, by=by, today=TODAY, notify=notify)


async def id_of(database: AsyncDatabase, address: str) -> ObjectId:
    """The id of the ban stored for `address` as folded, which the list holds once."""

    return (await the_row(database, Collection.BAN_LIST, {"address": address}))["_id"]


async def lift(database: AsyncDatabase, client: AsyncMongoClient, ban_list_entry_id: ObjectId) -> None:
    with acting_as(ADMIN):
        await delete_ban_list_entry(ban_list_entry_id=ban_list_entry_id, **wired(delete_ban_list_entry, database), db=client)


async def rows_of(database: AsyncDatabase) -> list[Mapping[str, Any]]:
    return [row async for row in database[Collection.BAN_LIST].find().sort("_id", 1)]


class TestABanOfAnAdministratorsAddress:
    """`ban_list_admin`: an address holding a grant takes no ban, whatever its spelling and whichever tier it holds."""

    async def test_it_is_refused_and_nothing_is_stored_while_another_address_is_banned(self, mongo_replica_set_url: str):
        async with on_a_clean_list(mongo_replica_set_url) as (database, client):
            # `ADMIN` holds `administration` rather than `owner`, so the refusal reads every grant.
            code = await refused_code(ban(database, client, email=ADMIN.upper()))
            refused = await database[Collection.BAN_LIST].count_documents({})
            # The control: a check refusing every address would pass the refusal above.
            await ban(database, client)

            found = code, refused

        assert found == (Code.BAN_LIST_ADMIN, 0)

    async def test_a_row_whose_wait_has_not_run_out_is_refused_too(self, mongo_replica_set_url: str):
        """Until the owner stops it: judging only the grants in effect would ban an address about to hold the administration."""

        async with on_a_clean_list(mongo_replica_set_url) as (database, client):
            await database[Collection.GRANTS].insert_one(
                {**grants_for_the_suite()[-1], "_id": ObjectId(), "address": WAITING, "effective_from": datetime(2999, 1, 1, tzinfo=UTC)}
            )

            found = await refused_code(ban(database, client, email=WAITING))

        assert found == Code.BAN_LIST_ADMIN

    async def test_the_address_a_holder_s_live_change_moves_to_is_refused_and_a_non_holder_s_is_not(self, mongo_replica_set_url: str):
        """Nothing judges a ban at the switch, so the hourly pass would move the grant onto an address that cannot sign in."""

        async with on_a_clean_list(mongo_replica_set_url) as (database, client):
            await database[Collection.ADDRESS_CHANGES].insert_many(
                [
                    address_change_document(address=ADMIN, email=INCOMING, token_hash=None, day=TODAY),
                    address_change_document(address=OTHER, email=BANNED_RETYPED, token_hash=None, day=TODAY),
                ]
            )

            code = await refused_code(ban(database, client, email=INCOMING))
            # The control: the same read answering every change would refuse this one too.
            await ban(database, client)

            found = code, await database[Collection.BAN_LIST].count_documents({})

        assert found == (Code.BAN_LIST_ADMIN, 1)


class TestTheClubsABanEndsTheRequestsOf:
    async def test_the_dry_run_names_each_club_of_a_confirmed_seat_in_an_open_saison_once(self, mongo_replica_set_url: str):
        """Left out, a ban silently ends a club's requests; named beyond these, it warns of a club the address is not mailed for."""

        seat = kontaktperson_document("Zora", confirmed_at="2026-03-21", email=BANNED_RETYPED)
        unconfirmed = kontaktperson_document("Zora", email=BANNED_RETYPED)
        another = kontaktperson_document("Quilla", confirmed_at="2026-03-21", email=OTHER)
        adler, biber, past, foreign = (ObjectId() for _ in range(4))

        async with on_a_clean_list(mongo_replica_set_url) as (database, client):
            await database[Collection.SAISONS].insert_many([saison_document("2025", "past"), saison_document("2027", "future")])
            await database[Collection.SAISON_TEAMS].insert_many(
                [
                    saison_team_document(
                        ACTIVE_SAISON_ID, adler, "Adler", "ADX", kontakte=kontakte_document(trainer=seat, ansprechperson=seat)
                    ),
                    saison_team_document("2027", adler, "Adler", "ADX", kontakte=kontakte_document(ansprechperson=seat)),
                    saison_team_document(ACTIVE_SAISON_ID, biber, "Biber", "BIX", kontakte=kontakte_document(ansprechperson=unconfirmed)),
                    saison_team_document("2025", past, "Dachs", "DAX", kontakte=kontakte_document(ansprechperson=seat)),
                    saison_team_document(ACTIVE_SAISON_ID, foreign, "Falke", "FAX", kontakte=kontakte_document(ansprechperson=another)),
                ]
            )

            report = await ban_through_the_route(database, client, email=BANNED, ban_reason=BAN_REASON, by=ADMIN, today=TODAY, dry_run=True)

        assert [(team.team_id, team.name) for team in report.teams] == [(adler, "Adler")]


class TestTheList:
    async def test_two_bans_of_one_day_read_each_with_what_the_page_shows(self, mongo_replica_set_url: str):
        """A ban the page cannot name is one nobody can lift."""

        async with on_a_clean_list(mongo_replica_set_url) as (database, client):
            await ban(database, client)
            await ban(database, client, email=OTHER, ban_reason="Bleibt stehen")
            listed = (await get_ban_list_entries(**wired(get_ban_list_entries, database))).ban_list
            first, second, rows = await id_of(database, BANNED_RETYPED), await id_of(database, OTHER), listed

        assert sorted((row.id, row.address, row.ban_reason, row.created_at, row.barred_until_saison_id) for row in rows) == sorted(
            [(second, OTHER, "Bleibt stehen", TODAY, BARRED_UNTIL), (first, BANNED_RETYPED, BAN_REASON, TODAY, BARRED_UNTIL)]
        )


class TestTheBansOwnMail:
    @pytest.mark.parametrize(("notify", "owed"), [(True, [(BANNED_RETYPED, BAN_REASON, BARRED_UNTIL)]), (False, [])])
    async def test_the_address_is_owed_it_exactly_where_the_press_said(self, mongo_replica_set_url: str, notify: bool, owed: list[Any]):
        """Owed unasked, it tells a mailbox holding no account of a list it never met; unowed, a person learns only by failing to sign in."""

        async with on_a_clean_list(mongo_replica_set_url) as (database, client):
            await ban(database, client, notify=notify)
            rows = database[Collection.OUTBOX].find({"kind": "ban"})
            found = [(row["to"], row["data"]["ban_reason"], row["data"]["barred_until_saison_id"]) async for row in rows]

        assert found == owed


class TestTheCheckASignInAsks:
    async def test_a_banned_address_answers_the_check_in_every_spelling(self, mongo_replica_set_url: str):
        """A spelling the check does not fold is an address the list holds and does not bar."""

        async with on_a_clean_list(mongo_replica_set_url) as (database, client):
            await ban(database, client)

            found = [
                await address_is_barred(ban_list_collection=database[Collection.BAN_LIST], address=typed)
                for typed in (BANNED, BANNED_RETYPED, "Zorbanax@BEISPIELSCHULE.EXAMPLE.ORG  ", OTHER)
            ]

        assert found == [True, True, True, False]


class TestLiftingABan:
    async def test_the_row_is_gone_and_its_neighbour_stands(self, mongo_replica_set_url: str):
        """A removal reaching past its own id would empty the list, which nothing else here would catch."""

        async with on_a_clean_list(mongo_replica_set_url) as (database, client):
            await ban(database, client)
            await ban(database, client, email=OTHER, ban_reason="Bleibt stehen")

            await lift(database, client, await id_of(database, BANNED_RETYPED))

            found = [str(row["ban_reason"]) for row in await rows_of(database)]

        assert found == ["Bleibt stehen"]

    async def test_an_id_no_row_holds_is_a_404_that_removes_nothing(self, mongo_replica_set_url: str):
        """A removal answering 200 over an empty result tells an administrator a ban is lifted that still stands."""

        async with on_a_clean_list(mongo_replica_set_url) as (database, client):
            await ban(database, client)

            with pytest.raises(DocumentNotFoundError):
                await lift(database, client, ObjectId("6890a1b2c3d4e5f60794ffff"))

            found = await database[Collection.BAN_LIST].count_documents({})

        assert found == 1


class TestTheLogOfABan:
    async def test_a_ban_and_its_lift_each_write_one_row_with_no_label_and_the_address_nowhere(self, mongo_replica_set_url: str):
        """The log keeps a row twelve months and holds an address only on a grant act: a banned person's is no administrator's."""

        async with on_a_clean_list(mongo_replica_set_url) as (database, client):
            await ban(database, client)
            banned = await id_of(database, BANNED_RETYPED)
            await lift(database, client, banned)

            rows = await database[Collection.ACTION_LOG].find().sort("_id", 1).to_list(None)

        assert [(row["action"], row["by"], row["record_id"], row["label"]) for row in rows] == [
            ("ban.added", ADMIN, banned, None),
            ("ban.removed", ADMIN, banned, None),
        ]
        assert BANNED_RETYPED not in str(rows)


class TestAnErasureLeavesTheListStanding:
    async def test_erase_a_pupil_moves_no_row_of_the_ban_list(self, mongo_replica_set_url: str):
        """The one record a person's own erasure leaves, driven through the real erasure so a collection added to its walk fails here."""

        async with on_a_clean_list(mongo_replica_set_url) as (database, client):
            await ban(database, client)
            before = await rows_of(database)

            # Seeded rather than admitted: this case needs a stored pupil at the barred address, not a
            # route that made one.
            pupil = spieler_document(ObjectId(), "Zorbanax", "Mustermann", email=BANNED_RETYPED, birth_date="2009-05-09")
            await database[Collection.SPIELER].insert_one(pupil)
            await erased(database, client, BANNED, germany_now=NOW)

            pupils_left, after = await database[Collection.SPIELER].count_documents({"_id": pupil["_id"]}), await rows_of(database)

        # The premise: an erasure reaching nobody leaves the list standing too.
        assert pupils_left == 0
        # Non-empty first: two empty lists compare equal, and an erasure that emptied the collection
        # would then read as one that left it alone.
        assert before
        assert after == before
