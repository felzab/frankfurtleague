"""A club's contact person entering the club's own referee by address, as the wire carries the press to a real mongod."""

from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from httpx2 import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.core.collections import Collection
from app.shared.links import confirmation_deadline_from
from app.shared.mailbox import OPEN_LINKS_PER_MAILBOX, mailbox_anchor_ids
from tests import documents
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_KEY
from tests.database import a_clean_database
from tests.session_headers import StampedHeaders
from tests.worker import worker_database

# Module level: each press is one transaction against a real mongod.
pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_schiedsrichter_club_entry_test")

SAISON_ID = "2026"
TODAY = "2026-04-01"
NOW = datetime(2026, 4, 1, 12, 30, tzinfo=ZoneInfo("Europe/Berlin"))

TEAM = ObjectId("6890a1b2c3d4e5f607820001")
OTHER = ObjectId("6890a1b2c3d4e5f607820002")
HELD_OID = ObjectId("6890a1b2c3d4e5f607820011")

# Theo holds the team's Trainer seat, Otto the other club's.
THEO = "theo@example.com"
OTTO = "otto@example.com"

EMAIL = "mustermann@example.com"
# A link the row held before the press, which a fresh one replaces.
EARLIER = {"confirmation": {"token_hashes": ["an-earlier-link"], "sent_at": "2026-03-20", "deadline": "2026-04-04"}}


@asynccontextmanager
async def on_a_league(url: str, *, schiedsrichter: list[dict[str, Any]]) -> AsyncGenerator[tuple[AsyncDatabase, AsyncClient]]:
    """Two clubs of the running season, each with one confirmed seat, and the referees the case stores."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (_, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        await database[Collection.TEAMS].insert_many(
            [documents.team_document(TEAM, "Zorbanax", "ZOX"), documents.team_document(OTHER, "Quillhilde", "QUX")]
        )
        await database[Collection.SAISON_TEAMS].insert_many(
            [
                documents.saison_team_document(
                    SAISON_ID,
                    team_id,
                    name,
                    shorthand,
                    kontakte=documents.kontakte_document(trainer=documents.kontaktperson_document(first_name, confirmed_at="2026-03-21")),
                )
                for team_id, name, shorthand, first_name in ((TEAM, "Zorbanax", "ZOX", "Theo"), (OTHER, "Quillhilde", "QUX", "Otto"))
            ]
        )
        if schiedsrichter:
            await database[Collection.SCHIEDSRICHTER].insert_many(schiedsrichter)

        async with app_client(url, app=app_under_test(DATABASE_NAME), now=NOW) as http:
            yield database, http


async def enter(http: AsyncClient, email: str = EMAIL, *, identifier: str = THEO) -> tuple[int, Any]:
    response = await http.post(
        f"/api/schiedsrichter/teams/{TEAM}/saisons/{SAISON_ID}",
        json={"email": email},
        headers=StampedHeaders(identifier, ADMIN_KEY, lane="person"),
    )

    return response.status_code, response.json()


def held(*, team_id: ObjectId | None, entered_by_team_id: ObjectId | None, confirmed: bool = False) -> dict[str, Any]:
    """A live referee at `EMAIL`, who has answered their link or not."""

    if confirmed:
        return documents.confirmed_schiedsrichter_document(
            HELD_OID, EMAIL, "Erika Mustermann", confirmed_at="2026-03-22", team_id=team_id, entered_by_team_id=entered_by_team_id
        )

    return documents.schiedsrichter_document(
        HELD_OID,
        email=EMAIL,
        name=None,
        default_payment=None,
        einwilligung=None,
        team_id=team_id,
        entered_by_team_id=entered_by_team_id,
        **EARLIER,
    )


async def rows_at(database: AsyncDatabase, email: str = EMAIL) -> list[Mapping[str, Any]]:
    return await database[Collection.SCHIEDSRICHTER].find({"kontakt.email": email}).to_list()


async def mails(database: AsyncDatabase) -> list[tuple[str, Any]]:
    """Each owed referee link as its address and the club its mail opens on."""

    owed = await database[Collection.OUTBOX].find({"kind": "schiedsrichter_confirmation"}).to_list()
    return [(row["to"], row["data"]["team"]) for row in owed]


async def anchored(database: AsyncDatabase, email: str = EMAIL) -> bool:
    [anchor_id] = mailbox_anchor_ids(addresses=[email])
    return await database[Collection.MAILBOX_ANCHORS].count_documents({"_id": anchor_id}) == 1


class TestTheEntryIsTheTeamsSeatsAlone:
    async def test_another_teams_seat_is_refused_and_writes_nothing(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, schiedsrichter=[]) as (database, http):
            status, served = await enter(http, identifier=OTTO)
            written = (await rows_at(database), await mails(database), await anchored(database))

        assert (status, served["error_code"]) == (403, "role_not_held")
        assert written == ([], [], False)


class TestANewEntry:
    async def test_it_ties_the_referee_to_the_team_owes_the_link_and_anchors_the_mailbox(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, schiedsrichter=[]) as (database, http):
            status, served = await enter(http)
            [row] = await rows_at(database)
            owed = await mails(database)
            acts = await database[Collection.ACTION_LOG].find({"action": "schiedsrichter.created"}).to_list()
            was_anchored = await anchored(database)

        assert (status, served) == (200, {"sent_again": False})
        assert (row["team_id"], row["entered_by_team_id"], row["default_payment"]) == (TEAM, TEAM, None)
        assert (row["first_name"], row["last_name"], row["einwilligung"]) == (None, None, None)
        assert (row["confirmation"]["sent_at"], row["confirmation"]["deadline"]) == (TODAY, confirmation_deadline_from(today=TODAY))
        # The mail opens on the club that typed the address.
        assert owed == [(EMAIL, "Zorbanax")]
        assert was_anchored
        assert [(act["by"], act["team"], act["record_id"]) for act in acts] == [("kontakt", "Zorbanax", row["_id"])]


class TestAnUnansweredRefereeOfTheTeam:
    """„Eintragen“ again is the team's re-send, whoever entered the referee: one person, one row."""

    @pytest.mark.parametrize(
        ("entered_by_team_id", "opening"),
        [(TEAM, "Zorbanax"), (None, None)],
        ids=["the team's own entry", "the league's entry tied to the team"],
    )
    async def test_it_sends_a_fresh_link_on_the_standing_row(self, mongo_replica_set_url: str, entered_by_team_id: Any, opening: Any):
        async with on_a_league(mongo_replica_set_url, schiedsrichter=[held(team_id=TEAM, entered_by_team_id=entered_by_team_id)]) as (
            database,
            http,
        ):
            status, served = await enter(http)
            rows = await rows_at(database)
            owed = await mails(database)
            deadlines = await database[Collection.OUTBOX].distinct("data.deadline", {"kind": "schiedsrichter_confirmation"})
            was_anchored = await anchored(database)

        assert (status, served) == (200, {"sent_again": True})
        # The earlier link stops working, and the deadline stands, so the club's press never keeps the address longer.
        standing = EARLIER["confirmation"]["deadline"]
        assert [(row["_id"], row["confirmation"]) for row in rows] == [(HELD_OID, {"token_hashes": [], "sent_at": TODAY, "deadline": standing})]
        assert deadlines == [standing]
        # The mail opens on whoever entered the referee, the league's entry on the league's sentence.
        assert owed == [(EMAIL, opening)]
        assert was_anchored


class TestAHeldRowsStandingLink:
    """A held row's link sent today already, or a mailbox at its bound, is mailed nothing, and the press answers as a re-send."""

    @pytest.mark.parametrize(
        ("sent_at", "waiting"),
        [(TODAY, 0), (EARLIER["confirmation"]["sent_at"], OPEN_LINKS_PER_MAILBOX)],
        ids=["sent today already", "at the bound"],
    )
    async def test_it_keeps_the_link_and_mails_nothing(self, mongo_replica_set_url: str, sent_at: str, waiting: int):
        stored = {**held(team_id=TEAM, entered_by_team_id=TEAM), "confirmation": {**EARLIER["confirmation"], "sent_at": sent_at}}
        tagged = [
            documents.schiedsrichter_document(
                ObjectId(), email=f"mustermann+{tag}@example.com", name=None, default_payment=None, einwilligung=None, team_id=OTHER
            )
            for tag in range(waiting)
        ]
        async with on_a_league(mongo_replica_set_url, schiedsrichter=[stored, *tagged]) as (database, http):
            status, served = await enter(http)
            rows = await rows_at(database)
            owed = await mails(database)

        assert (status, served) == (200, {"sent_again": True})
        assert ([(row["_id"], row["confirmation"], row["version"]) for row in rows], owed) == (
            [(HELD_OID, stored["confirmation"], stored["version"])],
            [],
        )


class TestAnAddressAnotherRefereeHolds:
    """One person stored twice, or a team reaching a referee it does not hold: refused on the box, naming no holder."""

    @pytest.mark.parametrize(
        "stored",
        [
            held(team_id=OTHER, entered_by_team_id=OTHER),
            held(team_id=None, entered_by_team_id=None),
            # An answered entry takes no new link, and the card shows it by name already.
            held(team_id=TEAM, entered_by_team_id=TEAM, confirmed=True),
        ],
        ids=["tied to another team", "tied to none", "the team's own, confirmed"],
    )
    async def test_it_is_refused_schon_vergeben_and_writes_nothing(self, mongo_replica_set_url: str, stored: dict[str, Any]):
        async with on_a_league(mongo_replica_set_url, schiedsrichter=[stored]) as (database, http):
            status, served = await enter(http)
            rows = await rows_at(database)
            owed = await mails(database)

        assert (status, served["error_code"], [field["path"] for field in served["fields"]]) == (409, "kontakt_email_taken", [["email"]])
        assert ([(row["_id"], row["confirmation"], row["version"]) for row in rows], owed) == (
            [(HELD_OID, stored["confirmation"], stored["version"])],
            [],
        )


class TestTheMailboxBound:
    """A mailbox holding its most open referee links is mailed nothing, and nothing refuses the press."""

    @pytest.mark.parametrize(
        ("waiting", "owed"),
        [(OPEN_LINKS_PER_MAILBOX - 1, [(EMAIL, "Zorbanax")]), (OPEN_LINKS_PER_MAILBOX, [])],
        ids=["one link short of the bound", "at the bound"],
    )
    async def test_past_the_bound_the_row_and_the_anchor_are_written_and_no_mail(
        self, mongo_replica_set_url: str, waiting: int, owed: list[tuple[str, Any]]
    ):
        """The plus-tagged forms of the address count, each one mailbox."""

        tagged = [
            documents.schiedsrichter_document(
                ObjectId(), email=f"mustermann+{tag}@example.com", name=None, default_payment=None, einwilligung=None, team_id=OTHER
            )
            for tag in range(waiting)
        ]
        async with on_a_league(mongo_replica_set_url, schiedsrichter=tagged) as (database, http):
            status, served = await enter(http)
            rows = await rows_at(database)
            mailed = await mails(database)
            was_anchored = await anchored(database)

        assert (status, served) == (200, {"sent_again": False})
        assert [row["entered_by_team_id"] for row in rows] == [TEAM]
        assert mailed == owed
        assert was_anchored
