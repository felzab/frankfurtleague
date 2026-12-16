from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.identity.admin_router import get_erasure_view
from app.api.identity.person_router import get_account_erasure_view
from app.api.identity.schemas import FLAccountErasureViewResponse, FLErasureAddressPayload, FLErasureViewResponse
from app.api.teams.schemas import FLSaisonTeamKontakte
from app.core.collections import Collection
from app.shared.schemas.literals import KONTAKT_SEATS
from app.shared.tokens import hash_token
from tests import documents
from tests.database import a_clean_database
from tests.documents import confirmed_kenntnisnahme, minted_confirmations
from tests.erasure import erased, seats_cleared
from tests.handles import wired
from tests.records import record_collections
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_kontakt_erasure_test")

OPERATOR = "admin@frankfurtleague.de"


TEAM_A_OID = ObjectId("6890a1b2c3d4e5f607810001")
TEAM_B_OID = ObjectId("6890a1b2c3d4e5f607810002")
ROW_A_EARLIER_OID = ObjectId("6890a1b2c3d4e5f607810011")
ROW_A_LATER_OID = ObjectId("6890a1b2c3d4e5f607810012")
ROW_B_OID = ObjectId("6890a1b2c3d4e5f607810013")
BEWERBUNG_OID = ObjectId("6890a1b2c3d4e5f607810021")
OTHER_BEWERBUNG_OID = ObjectId("6890a1b2c3d4e5f607810022")

EARLIER_SAISON = "2425"
LATER_SAISON = "2526"

# Deliberately unusual, so a hit in the whole-database sweep below cannot be a coincidence: no
# fixture, no other suite and no seeded default anywhere spells any of these.
ERASED_EMAIL = "wiltrudis.quastenflosser@example.com"
ERASED_PHONE = "+49 69 90009101"
ERASED_LAST_NAME = "Quastenflosser"

# The person beside them in the same block, whose record must survive untouched.
BYSTANDER_EMAIL = "ortwinia.pfeffernuss@example.com"
BYSTANDER_PHONE = "+49 69 90009202"
BYSTANDER_LAST_NAME = "Pfeffernuss"

# The third seat, and the whole of the row that must not be reached at all.
UNREACHED_EMAIL = "baldur.krautzberger@example.com"
UNREACHED_PHONE = "+49 69 90009303"
UNREACHED_LAST_NAME = "Krautzberger"

# An address stored nowhere, for the no-op case.
UNKNOWN_EMAIL = "niemand.hierverzeichnet@example.com"

# The request the two tables below are erased with: the same mailbox as `ERASED_EMAIL`, in a spelling
# no seeded row holds, which nothing but the match's own fold normalises.
VARIANT_REQUEST_EMAIL = "Wiltrudis.Quastenflosser@EXAMPLE.COM"

# Addresses the same request must leave standing: another domain, and another local part.
OTHER_DOMAINS: tuple[str, ...] = ("wiltrudis.quastenflosser@example.org", "wiltrudis.quastenflosser@example.com.example")
OTHER_LOCAL_PARTS: tuple[str, ...] = ("nichtwiltrudis.quastenflosser@example.com", "wiltrudisXquastenflosser@example.com")
NEAR_MISSES: tuple[str, ...] = (*OTHER_DOMAINS, *OTHER_LOCAL_PARTS)

# One row holding the mailbox as a payload stores it, and one per near miss, ids fixed so a failure names the spelling.
MATCHED_ROW_OID = ObjectId("6890a1b2c3d4e5f607813000")
NEAR_ROW_OIDS = {email: ObjectId(f"6890a1b2c3d4e5f60781{4000 + index:04d}") for index, email in enumerate(NEAR_MISSES)}

NOW = datetime(2026, 4, 1, 12, 30, tzinfo=ZoneInfo("Europe/Berlin"))


# Every seeded person, by surname: the address that identifies them and the number they hold.
PEOPLE: dict[str, tuple[str, str]] = {
    ERASED_LAST_NAME: (ERASED_EMAIL, ERASED_PHONE),
    BYSTANDER_LAST_NAME: (BYSTANDER_EMAIL, BYSTANDER_PHONE),
    UNREACHED_LAST_NAME: (UNREACHED_EMAIL, UNREACHED_PHONE),
}

# Who stands in each seat of each seeded row, in `KONTAKT_SEATS` order, plus which seat the form said
# the Trainer also holds. Every case the erasure has to answer is one row here.
SEEDED_ROLES: dict[ObjectId, tuple[tuple[str, str, str], str | None]] = {
    # One seat naming the erased person, and two people beside them who asked for nothing.
    ROW_A_EARLIER_OID: ((ERASED_LAST_NAME, BYSTANDER_LAST_NAME, UNREACHED_LAST_NAME), None),
    # The same person a season later, and in two seats: `trainer_is_also` stores one
    # person twice, so clearing the first alone would leave this block naming them.
    ROW_A_LATER_OID: ((ERASED_LAST_NAME, ERASED_LAST_NAME, BYSTANDER_LAST_NAME), "ansprechperson"),
    # Nobody the erasure may reach.
    ROW_B_OID: ((UNREACHED_LAST_NAME, BYSTANDER_LAST_NAME, UNREACHED_LAST_NAME), None),
    # The application, the second store, with the person in a different seat than on the junction.
    BEWERBUNG_OID: ((BYSTANDER_LAST_NAME, ERASED_LAST_NAME, UNREACHED_LAST_NAME), None),
    OTHER_BEWERBUNG_OID: ((UNREACHED_LAST_NAME, BYSTANDER_LAST_NAME, UNREACHED_LAST_NAME), None),
}


def person(last_name: str, phone: str) -> dict[str, Any]:
    """Every field a contact person's model requires, all six of them present."""

    email, _ = PEOPLE[last_name]

    return {
        "first_name": "Vor" + last_name[:4],
        "last_name": last_name,
        "email": email,
        "phone": phone,
        "birth_date": "1979-03-14",
        "einwilligung": confirmed_kenntnisnahme(date="2026-01-05"),
    }


# The five seeded blocks, keyed by the row that holds them.
SEEDED_BLOCKS: dict[ObjectId, dict[str, Any]] = {
    row_id: {
        **{seat: person(last_name, PEOPLE[last_name][1]) for seat, last_name in zip(KONTAKT_SEATS, roles, strict=True)},
        "trainer_is_also": also,
    }
    for row_id, (roles, also) in SEEDED_ROLES.items()
}

SAISON_TEAM_OIDS = (ROW_A_EARLIER_OID, ROW_A_LATER_OID, ROW_B_OID)
BEWERBUNG_OIDS = (BEWERBUNG_OID, OTHER_BEWERBUNG_OID)

# Which rows the erasure must reach, and which of their seats hold the person. Stated here so a failure
# names the expectation rather than a set computed beside the code under test.
ERASED_SEATS: dict[ObjectId, tuple[str, ...]] = {
    ROW_A_EARLIER_OID: ("trainer",),
    ROW_A_LATER_OID: ("trainer", "ansprechperson"),
    BEWERBUNG_OID: ("ansprechperson",),
}
ERASED_SEAT_COUNT = sum(len(seats) for seats in ERASED_SEATS.values())


def saison_team_document(row_id: ObjectId, saison_id: str, team_id: ObjectId) -> dict[str, Any]:
    return documents.saison_team_document(
        saison_id, team_id, "Testschule", "TSX", _id=row_id, trikot_farbe="blau", kontakte=SEEDED_BLOCKS[row_id]
    )


# The three live links every seeded application carries, so an erasure has bookkeeping to reach.
# Minted as the shared application builder mints them, from this prefix on the submission's day.
LINK_PREFIX = "link"
CONFIRMATIONS = minted_confirmations(hashes={seat: hash_token(f"{LINK_PREFIX}-{seat}") for seat in KONTAKT_SEATS}, today="2026-01-05")


def bewerbung_document(row_id: ObjectId, team_id: ObjectId) -> dict[str, Any]:
    """The same, for `Collection.BEWERBUNGEN`, whose `kontakte` is a required, non-nullable block."""

    return documents.bewerbung_document(
        row_id,
        LATER_SAISON,
        "submitted",
        kontakte=SEEDED_BLOCKS[row_id],
        submitted_at="2026-01-05",
        confirmation_deadline="2026-01-19",
        team_id=team_id,
        link_prefix=LINK_PREFIX,
    )


# Why a case stores seats the read-back refuses: a near miss the erasure must not reach is a spelling no fold holds.
UNFOLDED_ON_PURPOSE = "seats naming spellings no fold holds, which an erasure must miss"

# Both collections keyed by `_id`, before the erasure and after: what most cases below read.
Snapshot = tuple[dict[Any, Mapping[str, Any]], dict[Any, Mapping[str, Any]]]


@asynccontextmanager
async def on_a_league(url: str, *, stores_a_refused_shape: str | None = None) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The shipped support indexes, so a namespace a transaction cannot create is there."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True, stores_a_refused_shape=stores_a_refused_shape) as (client, database):
        await database[Collection.SAISON_TEAMS].insert_many(
            [
                saison_team_document(ROW_A_EARLIER_OID, EARLIER_SAISON, TEAM_A_OID),
                saison_team_document(ROW_A_LATER_OID, LATER_SAISON, TEAM_A_OID),
                saison_team_document(ROW_B_OID, EARLIER_SAISON, TEAM_B_OID),
            ]
        )
        await database[Collection.BEWERBUNGEN].insert_many(
            [bewerbung_document(BEWERBUNG_OID, TEAM_A_OID), bewerbung_document(OTHER_BEWERBUNG_OID, TEAM_B_OID)]
        )

        yield database, client


async def call_erasure(database: AsyncDatabase, client: AsyncMongoClient, email: str = ERASED_EMAIL) -> None:
    await erased(database, client, email, germany_now=NOW)


async def call_view(database: AsyncDatabase, client: AsyncMongoClient, email: str = ERASED_EMAIL) -> FLErasureViewResponse:
    """The administrator's reveal of the address, whose seats are the erasure's own selection."""

    async with client.start_session(snapshot=True) as session:
        return await get_erasure_view(
            view_data=FLErasureAddressPayload(email=email),
            records=record_collections(database),
            **wired(get_erasure_view, database),
            session=session,
            operator=OPERATOR,
            germany_now=NOW,
        )


async def stored_rows(database: AsyncDatabase) -> dict[Any, Mapping[str, Any]]:
    """Both collections keyed by `_id`, so a failing assertion names the row rather than a list position."""

    found: dict[Any, Mapping[str, Any]] = {}
    for collection in (Collection.SAISON_TEAMS, Collection.BEWERBUNGEN):
        for row in await database[collection].find().to_list(length=None):
            found[row["_id"]] = row

    return found


def a_block_holding(trainer: Mapping[str, Any]) -> dict[str, Any]:
    """One person in the Trainer seat, the other two empty, all four keys present."""

    return {**{seat: None for seat in KONTAKT_SEATS}, "trainer": dict(trainer), "trainer_is_also": None}


def a_junction_row(row_id: ObjectId, saison_id: str, block: Mapping[str, Any]) -> dict[str, Any]:
    """A valid `saison_teams` row holding this block, its own id as `team_id` so `uniq_saison_id_team_id` admits any number."""

    return documents.saison_team_document(saison_id, row_id, "Testschule", "TSX", _id=row_id, trikot_farbe="blau", kontakte=dict(block))


def a_row_naming(row_id: ObjectId, email: str) -> dict[str, Any]:
    """A junction row whose Trainer holds this address, laid over the builder's row since the builder refuses an unfolded one."""

    row = a_junction_row(row_id, LATER_SAISON, a_block_holding(person(UNREACHED_LAST_NAME, UNREACHED_PHONE)))

    return {**row, "kontakte": {**row["kontakte"], "trainer": {**row["kontakte"]["trainer"], "email": email}}}


async def after_erase_the_near_misses(url: str) -> Snapshot:
    """The seeded league plus the stored mailbox and its near misses, erased with an unfolded spelling of the mailbox."""

    async with on_a_league(url, stores_a_refused_shape=UNFOLDED_ON_PURPOSE) as (database, client):
        await database[Collection.SAISON_TEAMS].insert_many(
            [a_row_naming(row_id, email) for email, row_id in ((ERASED_EMAIL, MATCHED_ROW_OID), *NEAR_ROW_OIDS.items())]
        )
        before = await stored_rows(database)
        await call_erasure(database, client, VARIANT_REQUEST_EMAIL)
        after = await stored_rows(database)

    return before, after


async def after_erasure(url: str, email: str = ERASED_EMAIL) -> Snapshot:
    """Both collections before and after: one seeded database serves both."""

    async with on_a_league(url) as (database, client):
        before = await stored_rows(database)
        await call_erasure(database, client, email)
        after = await stored_rows(database)

    return before, after


class TestTheSeatsAreReadOffTheModel:
    """The spelling the write turns on, apart from a database."""

    def test_every_seat_the_model_declares_is_covered(self):
        """A role added to the block alone is cleared by nothing, and one added out of order is listed out of it."""

        declared = tuple(name for name in FLSaisonTeamKontakte.model_fields if name != "trainer_is_also")

        assert declared == KONTAKT_SEATS


def emptied(block: Any, seats: tuple[str, ...]) -> Any:
    """A block with these seats emptied; a null one, a season row's before its first link, stays null."""

    return block if block is None else {**block, **{seat: None for seat in seats}}


@pytest.mark.db
async def test_the_erasure_empties_their_seats_and_links_and_nothing_else(mongo_replica_set_url: str):
    """Every seeded row after the erasure, against itself before with the person's own seats emptied."""

    before, after = await after_erasure(mongo_replica_set_url)

    assert before[BEWERBUNG_OID]["confirmations"] == CONFIRMATIONS, "the seed carries no links, so the links' assertion proves nothing"
    assert {row_id: row["kontakte"] for row_id, row in after.items()} == {
        row_id: emptied(row["kontakte"], ERASED_SEATS.get(row_id, ())) for row_id, row in before.items()
    }, (
        "the blocks: each seat the person held is emptied, and the people beside them, the rows that never named them "
        "and the form's own `trainer_is_also` stand"
    )
    assert {row_id: row["confirmations"] for row_id, row in after.items()} == {
        row_id: emptied(row["confirmations"], ERASED_SEATS.get(row_id, ())) for row_id, row in before.items()
    }, (
        "the links: each of the person's goes with them so it cannot confirm a seat naming nobody, every other seat's stands, "
        "and a season row's null block stays null"
    )

    # As text, past the seats any filter names; a bystander's number is the floor under a database emptied wholesale.
    rendered = str(sorted(after.items(), key=lambda pair: str(pair[0])))
    assert [value for value in (ERASED_EMAIL, ERASED_PHONE, ERASED_LAST_NAME) if value in rendered] == [], "a value of theirs survives"
    assert BYSTANDER_PHONE in rendered, "the sweep would pass over a database emptied wholesale"


@pytest.mark.db
async def test_an_address_naming_nobody_is_a_clean_no_op(mongo_replica_set_url: str):
    """Kills an erasure overwriting what the fold never judged."""

    async with on_a_league(mongo_replica_set_url) as (database, client):
        await call_erasure(database, client, UNKNOWN_EMAIL)
        rows = await stored_rows(database)

    assert all(rows[row_id]["kontakte"] == SEEDED_BLOCKS[row_id] for row_id in (*SAISON_TEAM_OIDS, *BEWERBUNG_OIDS))


@pytest.mark.db
async def test_an_address_asked_unfolded_clears_its_stored_fold_and_no_near_miss(mongo_replica_set_url: str):
    """Another mailbox keeps its seat and adds nothing to the count; the asked spelling's fold is what meets the stored one."""

    before, rows = await after_erase_the_near_misses(mongo_replica_set_url)
    cleared = [email for email, row_id in NEAR_ROW_OIDS.items() if rows[row_id]["kontakte"]["trainer"] is None]

    assert cleared == [], "the match reached an address that is not this person"
    assert rows[MATCHED_ROW_OID]["kontakte"]["trainer"] is None, "the unfolded request missed the stored fold"
    assert seats_cleared(before.values(), rows.values()) == ERASED_SEAT_COUNT + 1, "a seat that is somebody else's was cleared"


# Two domains to the sign-in fold, so two people an application may seat side by side.
SHARP_S_EMAIL = "wiltrudis.quastenflosser@straße.example.org"
DOUBLE_S_EMAIL = "wiltrudis.quastenflosser@strasse.example.org"
SHARP_S_ROW_OID = ObjectId("6890a1b2c3d4e5f607816001")

HAND_EDITED_ROW_OID = ObjectId("6890a1b2c3d4e5f607816002")


@pytest.mark.db
async def test_erase_one_of_two_people_parted_by_sharp_s_leaves_the_other_seated(mongo_replica_set_url: str):
    """A fold wider than sign-in's clears the second person's seat on the first person's request."""

    block = {
        **a_block_holding({**person(UNREACHED_LAST_NAME, UNREACHED_PHONE), "email": SHARP_S_EMAIL}),
        "ansprechperson": {**person(BYSTANDER_LAST_NAME, BYSTANDER_PHONE), "email": DOUBLE_S_EMAIL},
    }

    async with on_a_league(mongo_replica_set_url) as (database, client):
        await database[Collection.SAISON_TEAMS].insert_one(a_junction_row(SHARP_S_ROW_OID, LATER_SAISON, block))
        await call_erasure(database, client, DOUBLE_S_EMAIL)
        kontakte = (await stored_rows(database))[SHARP_S_ROW_OID]["kontakte"]

    assert (kontakte["trainer"] is not None, kontakte["ansprechperson"]) == (True, None)


@pytest.mark.db
@pytest.mark.parametrize(
    "stored",
    [
        pytest.param("jürgen@schule.example.org", id="an umlaut in the local part"),
        # Built from its code point: it renders like the ASCII stop.
        pytest.param(f"anna{chr(0xFF0E)}@schule.example.org", id="a full-width stop in the local part"),
        pytest.param("anna..mueller@schule.example.org", id="an address the installed EmailStr refuses"),
    ],
)
async def test_a_seat_stored_under_an_address_no_payload_takes_now_is_erased(mongo_replica_set_url: str, stored: str):
    """GDPR Art. 17: a row edited by hand past the address rule still names a person, so the lookup holds the request to no rule."""

    async with on_a_league(mongo_replica_set_url) as (database, client):
        await database[Collection.SAISON_TEAMS].insert_one(a_row_naming(HAND_EDITED_ROW_OID, stored))
        await call_erasure(database, client, stored)
        trainer = (await stored_rows(database))[HAND_EDITED_ROW_OID]["kontakte"]["trainer"]

    assert trainer is None


@pytest.mark.db
async def test_the_reveal_lists_exactly_the_seats_the_erasure_then_clears(mongo_replica_set_url: str):
    """What one matcher buys: a confirmation naming a different set from the one the write reaches is worse than none."""

    async with on_a_league(mongo_replica_set_url) as (database, client):
        view, before = await call_view(database, client), await stored_rows(database)
        await call_erasure(database, client)
        cleared = seats_cleared(before.values(), (await stored_rows(database)).values())

    named = view.kontakt_seats + view.bewerbung_seats

    # Against the table above as well as the count: two figures agreeing on zero agree on nothing.
    assert named == ERASED_SEAT_COUNT
    assert named == cleared


LAST_SEASONS_PUPIL_OID = ObjectId("6890a1b2c3d4e5f607817001")
LIVE_PUPIL_OID = ObjectId("6890a1b2c3d4e5f607817002")
TAKEN_OUT_PUPIL_OID = ObjectId("6890a1b2c3d4e5f607817003")


async def call_own_view(database: AsyncDatabase, client: AsyncMongoClient, email: str) -> FLAccountErasureViewResponse:
    """The person's own preview, read in a snapshot as the page reads it."""

    async with client.start_session(snapshot=True) as session:
        return await get_account_erasure_view(
            identifier=email,
            records=record_collections(database),
            **wired(get_account_erasure_view, database),
            session=session,
            germany_now=NOW,
        )


@pytest.mark.db
async def test_the_own_preview_counts_the_booked_spiele_to_come_and_no_played_one(mongo_replica_set_url: str):
    """Uncounted, a referee deletes the account without learning that matches lose their referee by it."""

    schiedsrichter_id = ObjectId()
    async with on_a_league(mongo_replica_set_url) as (database, client):
        await database[Collection.SCHIEDSRICHTER].insert_one(
            documents.schiedsrichter_document(schiedsrichter_id, email=UNKNOWN_EMAIL, name=None, default_payment=None, einwilligung=None)
        )
        await database[Collection.SPIELE].insert_many(
            [
                documents.spiel_document(
                    spiel_id=ObjectId(),
                    saison_id=LATER_SAISON,
                    spiel_nr=spiel_nr,
                    spieltag_id=ObjectId(),
                    date=date,
                    time="18:00:00",
                    schiedsrichter={"schiedsrichter_id": schiedsrichter_id, "payment": 25},
                )
                for spiel_nr, date in enumerate(("2026-03-31", "2026-04-02", "2026-04-03"), start=1)
            ]
        )
        view = await call_own_view(database, client, UNKNOWN_EMAIL)

    assert view.spiele == 2


@pytest.mark.db
async def test_the_own_preview_names_a_squad_place_only_where_one_stands(mongo_replica_set_url: str):
    """A pupil record outlives its last season, so judged alone it tells last season's pupil, or one taken out, a place ends."""

    pupils = (LAST_SEASONS_PUPIL_OID, LIVE_PUPIL_OID, TAKEN_OUT_PUPIL_OID)
    async with on_a_league(mongo_replica_set_url) as (database, client):
        await database[Collection.SAISONS].insert_many(
            [documents.school_year_saison_document(EARLIER_SAISON, "past"), documents.school_year_saison_document(LATER_SAISON, "active")]
        )
        await database[Collection.SPIELER].insert_many([documents.spieler_document(pupil, "Vorname", "Kaderprobe") for pupil in pupils])
        await database[Collection.SAISON_SPIELER].insert_many(
            [
                documents.saison_spieler_document(LAST_SEASONS_PUPIL_OID, EARLIER_SAISON, TEAM_A_OID),
                documents.saison_spieler_document(LIVE_PUPIL_OID, LATER_SAISON, TEAM_A_OID),
                documents.saison_spieler_document(TAKEN_OUT_PUPIL_OID, LATER_SAISON, TEAM_A_OID, inactive_since="2026-03-01"),
            ]
        )
        views = [await call_own_view(database, client, f"{pupil}@schule.example") for pupil in pupils]

    # The record is listed for all three, so the flag is the one thing telling them apart.
    assert [(view.spieler is not None, view.in_kader) for view in views] == [(True, False), (True, True), (True, False)]
