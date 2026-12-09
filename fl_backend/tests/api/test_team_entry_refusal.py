from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.saisons.schemas import FLSaisonRules
from app.api.teams.services import (
    find_entry_refusal,
    find_entry_saison_refusal,
    find_replacement_pair_refusal,
)
from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import DocumentNotFoundError
from app.shared.schemas.literals import KONTAKT_SEATS
from tests.database import a_clean_database
from tests.documents import (
    bewerbung_document,
    kontaktperson_document,
    new_schule_document,
    rules_document,
    saison_document,
    team_document,
)
from tests.isolation import refused_code
from tests.team_writes import enter_the_team
from tests.worker import worker_database

RULES = FLSaisonRules.model_validate(rules_document(number_of_gruppen=2, max_kader_size=50))


class TestEnteringASaison:
    def test_a_past_saison_is_refused(self):
        refusal = find_entry_saison_refusal(saison_status="past")
        assert refusal is not None
        assert refusal.error_code == Code.ENTRY_SAISON_NOT_FUTURE

    def test_a_gruppe_the_saison_does_not_run_is_refused(self):
        refusal = find_entry_refusal(gruppe="C", rules=RULES, occupied=0)
        assert refusal is not None
        assert refusal.error_code == Code.ENTRY_GRUPPE_NOT_OFFERED

    def test_one_team_named_on_both_ends_of_a_replacement_is_refused_as_the_payload(self):
        """Judged before any read, on no box, as the incoming picker offers no club the season holds; another club is not this refusal."""

        team = ObjectId("6890a1b2c3d4e5f607230009")

        refusal = find_replacement_pair_refusal(team_id=team, incoming_team_id=team, bewerbung=None)

        assert refusal is not None
        assert (refusal.error_code, refusal.faults, refusal.subject) == (Code.REPLACE_ONE_TEAM_ON_BOTH_ENDS, (), None)
        assert find_replacement_pair_refusal(team_id=team, incoming_team_id=ObjectId("6890a1b2c3d4e5f60723000a"), bewerbung=None) is None


DATABASE_NAME = worker_database("fl_team_entry_test")
SAISON_ID = "2026"

LIVE_OID = ObjectId("6890a1b2c3d4e5f607230001")
RETIRED_OID = ObjectId("6890a1b2c3d4e5f607230002")
ABSENT_OID = ObjectId("6890a1b2c3d4e5f607230003")

TEAM_NAMES = {LIVE_OID: ("Adler", "ADX"), RETIRED_OID: ("Bieber", "BIX")}

OPEN_BEWERBUNG_OID = ObjectId("6890a1b2c3d4e5f607230004")
KONTAKTE = {seat: kontaktperson_document(seat.capitalize()) for seat in KONTAKT_SEATS} | {"trainer_is_also": None}


def seeded_team(team_id: ObjectId, inactive_since: str | None) -> dict[str, Any]:
    name, shorthand = TEAM_NAMES[team_id]

    return team_document(team_id, name, shorthand, website_url="https://example.com", inactive_since=inactive_since)


@asynccontextmanager
async def on_a_league(url: str, *, saison_status: str = "future") -> AsyncGenerator[AsyncDatabase]:
    async with a_clean_database(url, DATABASE_NAME) as (_, database):
        await database[Collection.SAISONS].insert_one(saison_document(SAISON_ID, saison_status, rules=RULES.model_dump(mode="json")))
        await database[Collection.TEAMS].insert_many([seeded_team(LIVE_OID, None), seeded_team(RETIRED_OID, "2026-03-01")])

        yield database


async def enter(database: AsyncDatabase, team_id: ObjectId) -> None:
    await enter_the_team(database, saison_id=SAISON_ID, team_id=team_id, gruppe="A", trikot_farbe=None)


async def junction_rows(database: AsyncDatabase) -> list[dict[str, Any]]:
    return await database[Collection.SAISON_TEAMS].find().to_list(length=None)


@pytest.mark.db
class TestEnteringATeamThroughTheEndpoint:
    """`team_retired` and the 404 beside it, against a real mongod: a refusal that exists is not a refusal that is reached."""

    async def test_a_retired_team_is_refused_with_the_rule_that_stopped_it(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as database:
            code, rows = await refused_code(enter(database, RETIRED_OID)), await junction_rows(database)

        assert code == Code.TEAM_RETIRED
        # The refusal has to stop the write, not merely accompany it.
        assert rows == []

    async def test_a_team_no_document_names_is_a_404_and_writes_nothing(self, mongo_replica_set_url: str):
        """The referential hole the club read closes: without it, the row would name a club `teams` does not hold."""

        async with on_a_league(mongo_replica_set_url) as database:
            with pytest.raises(DocumentNotFoundError):
                await enter(database, ABSENT_OID)

            rows = await junction_rows(database)

        assert rows == []

    async def test_a_running_saison_is_refused_and_writes_nothing(self, mongo_replica_set_url: str):
        """The status gate is the entry's own call, so a route that skipped it would enter a club into a season under way."""

        async with on_a_league(mongo_replica_set_url, saison_status="active") as database:
            code, rows = await refused_code(enter(database, LIVE_OID)), await junction_rows(database)

        assert (code, rows) == (Code.ENTRY_SAISON_NOT_FUTURE, [])

    @pytest.mark.parametrize(
        "subject",
        [{"team_id": LIVE_OID}, {"schule": new_schule_document(TEAM_NAMES[LIVE_OID][0].upper())}],
        ids=["naming the club", "naming a new school as the club is named, capitals aside"],
    )
    async def test_a_club_an_open_bewerbung_names_is_refused_on_the_picker(self, mongo_replica_set_url: str, subject: dict[str, Any]):
        """Entered by hand, the club's contacts confirm twice and its application lapses with a deletion mail to a school that plays."""

        async with on_a_league(mongo_replica_set_url) as database:
            await database[Collection.BEWERBUNGEN].insert_one(
                bewerbung_document(OPEN_BEWERBUNG_OID, SAISON_ID, "submitted", kontakte=KONTAKTE, submitted_at="2026-02-01", **subject)
            )
            code, rows = await refused_code(enter(database, LIVE_OID)), await junction_rows(database)

        assert (code, rows) == (Code.TEAM_ENTRY_BEWERBUNG_OPEN, [])
