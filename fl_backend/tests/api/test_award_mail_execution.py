"""The mails a fixture's save owes in its own transaction: a declared loss to both clubs, and a deleted result to both of its."""

from collections import Counter
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.core.collections import Collection
from tests.database import a_clean_database
from tests.documents import kontaktperson_document
from tests.outbox import drained
from tests.spiel_saves import (
    ADOPTED_AT,
    ALPHA,
    BETA,
    GAMMA,
    HALBFINALE_NR,
    VIERTELFINALE,
    VIERTELFINALE_NR,
    bracket_saison,
    call_patch,
    payload_for,
    side,
    the_saison,
)
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_award_mail_test")

# One person per seat of each club, at an address of their own.
SEATS = {
    ALPHA: {"trainer": "Arvid", "ansprechperson": "Asta", "stellvertretung": "Aurel"},
    BETA: {"trainer": "Benno", "ansprechperson": "Berit", "stellvertretung": "Bjarne"},
    GAMMA: {"trainer": "Gero", "ansprechperson": "Greta", "stellvertretung": "Gunda"},
}


def mailboxes(team_id: ObjectId) -> list[str]:
    return [f"{first_name.lower()}@example.com" for first_name in SEATS[team_id].values()]


@asynccontextmanager
async def on_the_bracket(url: str) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """A quarter-final Beta won 3:1 and the semi-final Beta then drew with Gamma and won on penalties, each club's seats confirmed."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (client, database):
        await the_saison(database, bracket_saison())
        for team_id, seats in SEATS.items():
            kontakte = {seat: kontaktperson_document(first_name, confirmed_at="2026-03-01") for seat, first_name in seats.items()}
            await database[Collection.SAISON_TEAMS].update_one(
                {"team_id": team_id}, {"$set": {"kontakte": {**kontakte, "trainer_is_also": None}}}
            )

        yield database, client


async def save(database: AsyncDatabase, client: AsyncMongoClient, **overrides: Any) -> None:
    """The quarter-final saved through the editor's own save, confirming what its dry run says it deletes."""

    await call_patch(database, client, VIERTELFINALE, await payload_for(database, VIERTELFINALE, **overrides), now=ADOPTED_AT)


def owed(mails: list[Any], kind: str) -> dict[str, Any]:
    """Each mailbox told of `kind`, and the one set of facts every copy carries."""

    told = [mail for mail in mails if mail.data.kind == kind]
    facts = {mail.data.model_dump_json() for mail in told}
    assert len(facts) <= 1, facts

    return {"to": sorted(mail.to for mail in told), "data": next(iter(told)).data.model_dump(mode="json") if told else None}


QUARTER_FINAL = {"team1": "Alpha", "team2": "Beta", "date": "2026-05-01", "time": "18:00:00"}
SEMI_FINAL = {"team1": "Beta", "team2": "Gamma", "date": "2026-05-08", "time": "18:00:00"}
SEMI_FINAL_RESULT = {"tore": {"team1": 2, "team2": 2}, "elfmeterschiessen": {"team1": 4, "team2": 3}}


class TestAnAwardTellsBothClubsAndEveryClubWhoseResultGoes:
    async def test_the_award_and_the_semi_final_it_deletes_are_each_told_to_both_clubs(self, mongo_replica_set_url: str):
        """Beta declared to have lost the quarter-final: Alpha goes through, so the semi-final Beta played loses its result."""

        async with on_the_bracket(mongo_replica_set_url) as (database, client):
            await save(database, client, sonderereignis="spielverlust_team2")

            mails = await drained(database, client, now=ADOPTED_AT)

        assert owed(mails, "spiel_awarded") == {
            "to": sorted([*mailboxes(ALPHA), *mailboxes(BETA)]),
            "data": {
                "kind": "spiel_awarded",
                "spiel_nr": VIERTELFINALE_NR,
                "spiel": QUARTER_FINAL,
                "lost_by": "team2",
                "before": {"tore": {"team1": 1, "team2": 3}, "elfmeterschiessen": None},
                "after": {"tore": {"team1": 3, "team2": 0}, "elfmeterschiessen": None},
            },
        }
        # The clubs that played the result deleted, Beta among them, not the club the save fields in its place.
        assert owed(mails, "spiel_ergebnis_voided") == {
            "to": sorted([*mailboxes(BETA), *mailboxes(GAMMA)]),
            "data": {
                "kind": "spiel_ergebnis_voided",
                "spiel_nr": HALBFINALE_NR,
                "spiel": SEMI_FINAL,
                "voided": SEMI_FINAL_RESULT,
                "caused_by": VIERTELFINALE_NR,
            },
        }
        assert Counter(mail.data.kind for mail in mails) == {"spiel_awarded": 6, "spiel_ergebnis_voided": 6}


class TestACorrectedScoreTellsOnlyTheClubsWhoseResultGoes:
    async def test_a_corrected_quarter_final_tells_the_semi_finals_clubs_alone(self, mongo_replica_set_url: str):
        """No award, so nobody hears of one; the result it deletes is told all the same."""

        async with on_the_bracket(mongo_replica_set_url) as (database, client):
            await save(database, client, team1=side(ALPHA, 3), team2=side(BETA, 1))

            mails = await drained(database, client, now=ADOPTED_AT)

        assert Counter(mail.data.kind for mail in mails) == {"spiel_ergebnis_voided": 6}
        assert owed(mails, "spiel_ergebnis_voided")["to"] == sorted([*mailboxes(BETA), *mailboxes(GAMMA)])

    async def test_a_save_deleting_nothing_tells_nobody(self, mongo_replica_set_url: str):
        """A note leaves every result standing, so no club hears of the save."""

        async with on_the_bracket(mongo_replica_set_url) as (database, client):
            await save(database, client, note="Anpfiff auf dem Nebenplatz")

            mails = await drained(database, client, now=ADOPTED_AT)

        assert mails == []
