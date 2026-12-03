from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.core.collections import Collection
from tests.database import a_clean_database
from tests.documents import (
    aufstellung_document,
    saison_document,
    saison_spieler_document,
    saison_team_document,
    spiel_document,
    spielbericht_document,
    spieler_document,
)
from tests.erasure import erased
from tests.whole_database import where_held
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_spieler_erasure_test")


SAISON_ID = "2026"
# A second season, so one person holds a LIVE squad row and a RETIRED one at once.
FORMER_SAISON_ID = "2025"

# Distinctive rather than "Mustermann": sweeping a whole database for a name is evidence of absence
# only where a hit could not be coincidence, and the seed data is full of German words and dates.
ERASED_FIRST_NAME = "Zorbanax"
OTHER_FIRST_NAME = "Quillhilde"
LONE_FIRST_NAME = "Wraxlington"

# Fixed rather than generated, so a failure names the same club every run.
HOME_TEAM_OID = ObjectId("6890a1b2c3d4e5f607420001")
AWAY_TEAM_OID = ObjectId("6890a1b2c3d4e5f607420002")

# Injected through `get_germany_now`.
NOW = datetime(2026, 4, 1, 12, 30, tzinfo=ZoneInfo("Europe/Berlin"))

Body = Callable[[AsyncDatabase, AsyncMongoClient], Awaitable[Any]]


async def on_a_league(url: str, body: Body) -> Any:
    """The SHIPPED indexes, so a document production would refuse fails here too."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (client, database):
        # Each season spans its own calendar year, so the two seeded spans do not overlap.
        await database[Collection.SAISONS].insert_many([saison_document(SAISON_ID, "active"), saison_document(FORMER_SAISON_ID, "past")])
        # Both clubs in both seasons, so either pupil can be put in a squad in either one. The
        # season's own copy of each identity is required and never read: this suite is about people.
        await database[Collection.SAISON_TEAMS].insert_many(
            [
                saison_team_document(saison_id, team_id, name, short, gruppe=gruppe)
                for saison_id in (SAISON_ID, FORMER_SAISON_ID)
                for team_id, gruppe, name, short in ((HOME_TEAM_OID, "A", "Heim-Schule", "HSX"), (AWAY_TEAM_OID, "B", "Gast-Schule", "GSX"))
            ]
        )

        return await body(database, client)


def person_row(first_name: str) -> dict[str, Any]:
    """A pupil as their admission writes them, with an address the erasure is keyed on.

    Seeded rather than written through a route: the one route writing a person is the admission, which needs a registration.
    """

    return spieler_document(
        ObjectId(),
        first_name,
        # Surname carrying the given name, so a sweep for the given name finds the surname too.
        f"{first_name}-Mustermann",
        email=f"{first_name.lower()}@example.com",
        birth_date="2009-05-09",
    )


async def a_pupil_with_two_kader_rows(database: AsyncDatabase, *, first_name: str, team_id: ObjectId) -> ObjectId:
    """A person with a live squad row and one they LEFT, which records what they wore and so stays about them."""

    document = person_row(first_name)
    await database[Collection.SPIELER].insert_one(document)
    spieler_id = document["_id"]
    await database[Collection.SAISON_SPIELER].insert_many(
        [
            saison_spieler_document(spieler_id, FORMER_SAISON_ID, team_id, nummer="42", inactive_since="2025-03-01"),
            saison_spieler_document(spieler_id, SAISON_ID, team_id, nummer="7"),
        ]
    )

    return spieler_id


async def a_pupil_who_never_joined_a_kader(database: AsyncDatabase) -> ObjectId:
    """A person seeded who holds no squad row."""

    document = person_row(LONE_FIRST_NAME)
    await database[Collection.SPIELER].insert_one(document)

    return document["_id"]


async def erase_the_pupil(database: AsyncDatabase, client: AsyncMongoClient, spieler_id: ObjectId) -> None:
    """The erasure of the address this pupil's row holds: the erasure is keyed on a mailbox, never on an id."""

    person = await database[Collection.SPIELER].find_one({"_id": spieler_id}, {"email": 1})
    assert person is not None, f"no pupil {spieler_id} to erase"

    await erased(database, client, person["email"], germany_now=NOW)


class TestARetiredPupilIsErasedWhole:
    """Through the endpoint: the person and their squad rows."""

    async def test_every_kader_row_of_theirs_goes_and_another_pupil_s_stand(self, mongo_replica_set_url: str):
        """Catches rows left behind the person, which the read's `$lookup` from `spieler` hides, or a removal not keyed on them."""

        async def body(database: AsyncDatabase, client: AsyncMongoClient) -> Any:
            spieler_id = await a_pupil_with_two_kader_rows(database, first_name="Max", team_id=HOME_TEAM_OID)
            other_id = await a_pupil_with_two_kader_rows(database, first_name="Erika", team_id=AWAY_TEAM_OID)
            held = await database[Collection.SAISON_SPIELER].count_documents({"spieler_id": spieler_id})
            await erase_the_pupil(database, client, spieler_id)

            return (
                (held, await database[Collection.SAISON_SPIELER].count_documents({"spieler_id": spieler_id})),
                (
                    await database[Collection.SPIELER].count_documents({"_id": other_id}),
                    await database[Collection.SAISON_SPIELER].count_documents({"spieler_id": other_id}),
                ),
            )

        theirs, others = await on_a_league(mongo_replica_set_url, body)

        assert theirs == (2, 0), "a squad row they held is left"
        assert others == (1, 2), "the other pupil lost their person or a squad row"


class TestAPupilWhoNeverJoinedAKader:
    async def test_their_own_record_is_erased_all_the_same(self, mongo_replica_set_url: str):
        """Catches an erasure that only reaches a person who held a squad row."""

        async def body(database: AsyncDatabase, client: AsyncMongoClient) -> Any:
            spieler_id = await a_pupil_who_never_joined_a_kader(database)
            await erase_the_pupil(database, client, spieler_id)

            return await database[Collection.SPIELER].count_documents({"_id": spieler_id}), await where_held(database, LONE_FIRST_NAME)

        remaining, held = await on_a_league(mongo_replica_set_url, body)

        assert remaining == 0
        assert held == {LONE_FIRST_NAME: []}


def a_report_naming(*, scorers: list[ObjectId | None], carded: list[ObjectId]) -> dict[str, Any]:
    """A report on a fixture of its own, adopted, so a repoint that touched the adoption shows as one."""

    report = spielbericht_document({"_id": ObjectId(), "saison_id": SAISON_ID})
    bericht = report["bericht"]
    bericht["scorers"] = [
        {"side": "team1", "spieler_id": scorer, "minute": str(10 + index), "eigentor": False} for index, scorer in enumerate(scorers)
    ]
    bericht["cards"] = [
        {"side": "team2", "spieler_id": pupil, "minute": str(60 + index), "colour": "gelb"} for index, pupil in enumerate(carded)
    ]
    bericht["ergebnis_vorschlag"] = {"team1_tore": len(scorers), "team2_tore": 0, "elfmeterschiessen": None, "sonderereignis": None}
    bericht["adopted"] = True

    return report


class TestTheirEntriesNameNobody:
    """A report is the league's record of the match, so it stays; the entries naming them name nobody instead."""

    async def test_no_entry_names_them_and_every_other_entry_and_report_stands(self, mongo_replica_set_url: str):
        """Catches an erasure reaching one array alone, every element of one, or a report naming somebody else."""

        async def body(database: AsyncDatabase, client: AsyncMongoClient) -> Any:
            document = person_row(ERASED_FIRST_NAME)
            other = person_row(OTHER_FIRST_NAME)
            await database[Collection.SPIELER].insert_many([document, other])
            spieler_id, other_id = document["_id"], other["_id"]

            theirs = a_report_naming(scorers=[spieler_id, other_id, None, spieler_id], carded=[other_id, spieler_id])
            elsewhere = a_report_naming(scorers=[other_id], carded=[other_id])
            nobody = a_report_naming(scorers=[], carded=[])
            await database[Collection.SPIELBERICHTE].insert_many([theirs, elsewhere, nobody])

            async def reports() -> dict[ObjectId, dict[str, Any]]:
                return {row["_id"]: row for row in await database[Collection.SPIELBERICHTE].find().to_list(length=None)}

            # Read back rather than taken from the seed, which the driver stores and answers in its own datetime form.
            seeded = await reports()
            await erase_the_pupil(database, client, spieler_id)

            return spieler_id, other_id, [theirs["_id"], elsewhere["_id"], nobody["_id"]], seeded, await reports()

        spieler_id, other_id, (theirs, elsewhere, nobody), seeded, stored = await on_a_league(mongo_replica_set_url, body)
        emptied, before = stored[theirs]["bericht"], seeded[theirs]["bericht"]

        assert [entry["spieler_id"] for entry in emptied["scorers"]] == [None, other_id, None, None]
        assert [entry["spieler_id"] for entry in emptied["cards"]] == [other_id, None]
        # Each entry's other fields, and the adoption, are the report's own.
        assert [{**entry, "spieler_id": None} for entry in [*emptied["scorers"], *emptied["cards"]]] == [
            {**entry, "spieler_id": None} for entry in [*before["scorers"], *before["cards"]]
        ]
        assert {**emptied, "scorers": None, "cards": None} == {**before, "scorers": None, "cards": None}
        assert (stored[elsewhere], stored[nobody]) == (seeded[elsewhere], seeded[nobody])
        assert spieler_id not in {
            entry["spieler_id"] for row in stored.values() for entry in [*row["bericht"]["scorers"], *row["bericht"]["cards"]]
        }

    async def test_no_line_up_names_them_and_every_other_entry_and_line_up_stands(self, mongo_replica_set_url: str):
        """A kicked-off match's line-up records whom the club fielded, so its entry stays and names nobody: emptying every entry fails."""

        async def body(database: AsyncDatabase, client: AsyncMongoClient) -> Any:
            document = person_row(ERASED_FIRST_NAME)
            other = person_row(OTHER_FIRST_NAME)
            await database[Collection.SPIELER].insert_many([document, other])
            spieler_id, other_id = document["_id"], other["_id"]

            # Kicked off before `NOW`.
            spiel = spiel_document(
                spiel_id=ObjectId(), saison_id=SAISON_ID, spiel_nr=1, spieltag_id=ObjectId(), date="2026-03-28", time="10:00:00"
            )
            await database[Collection.SPIELE].insert_one(spiel)
            theirs = aufstellung_document(spiel, ObjectId(), starters=[other_id, spieler_id], bench=[])
            elsewhere = aufstellung_document(spiel, ObjectId(), starters=[other_id], bench=[])
            await database[Collection.AUFSTELLUNGEN].insert_many([theirs, elsewhere])
            await erase_the_pupil(database, client, spieler_id)

            stored = {row["_id"]: row for row in await database[Collection.AUFSTELLUNGEN].find().to_list(length=None)}

            return other_id, stored[theirs["_id"]]["spieler"], (stored[elsewhere["_id"]], elsewhere)

        other_id, entries, (untouched, seeded) = await on_a_league(mongo_replica_set_url, body)

        assert entries == [{"spieler_id": other_id, "starts": True}, {"spieler_id": None, "starts": True}]
        assert untouched == seeded
