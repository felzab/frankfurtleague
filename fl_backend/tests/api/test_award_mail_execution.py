"""The mails a declared loss owes both clubs, in the save's own transaction."""

from collections import Counter
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.spiele.schemas import FLSpiel
from app.api.spiele.services import award_notices_of
from app.core.collections import Collection
from tests.database import a_clean_database
from tests.documents import kontaktperson_document
from tests.outbox import drained
from tests.spiel_saves import (
    ADOPTED_AT,
    ALPHA,
    BETA,
    GAMMA,
    NAMES,
    VIERTELFINALE,
    VIERTELFINALE_NR,
    bracket_saison,
    call_patch,
    payload_for,
    side,
    the_saison,
)
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_award_mail_test")

# One person per seat of each club, at an address of their own.
SEATS = {
    ALPHA: {"trainer": "Arvid", "ansprechperson": "Asta", "stellvertretung": "Aurel"},
    BETA: {"trainer": "Benno", "ansprechperson": "Berit", "stellvertretung": "Bjarne"},
    GAMMA: {"trainer": "Gero", "ansprechperson": "Greta", "stellvertretung": "Gunda"},
}


def mailboxes(team_id: ObjectId) -> list[str]:
    return [f"{first_name.lower()}@example.com" for first_name in SEATS[team_id].values()]


def kontakte(team_id: ObjectId) -> dict[str, Any]:
    """The club's seats as its season row stores them, each address confirmed."""

    seats = {seat: kontaktperson_document(first_name, confirmed_at="2026-03-01") for seat, first_name in SEATS[team_id].items()}

    return {**seats, "trainer_is_also": None}


@asynccontextmanager
async def on_the_bracket(url: str, spiele: list[dict[str, Any]]) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The season `spiele` make, each club's seats confirmed."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (client, database):
        await the_saison(database, spiele)
        for team_id in SEATS:
            await database[Collection.SAISON_TEAMS].update_one({"team_id": team_id}, {"$set": {"kontakte": kontakte(team_id)}})

        yield database, client


async def save(database: AsyncDatabase, client: AsyncMongoClient, **overrides: Any) -> None:
    """The quarter-final saved through the editor's own save."""

    await call_patch(database, client, VIERTELFINALE, await payload_for(database, VIERTELFINALE, **overrides), now=ADOPTED_AT)


def owed(mails: list[Any], kind: str) -> dict[str, Any]:
    """Each mailbox told of `kind`, and the one set of facts every copy carries."""

    told = [mail for mail in mails if mail.data.kind == kind]
    facts = {mail.data.model_dump_json() for mail in told}
    assert len(facts) <= 1, facts

    return {"to": sorted(mail.to for mail in told), "data": next(iter(told)).data.model_dump(mode="json") if told else None}


QUARTER_FINAL = {"team1": "Alpha", "team2": "Beta", "date": "2026-05-01", "time": "18:00:00"}


@pytest.mark.db
class TestAnAwardTellsBothClubs:
    async def test_the_award_is_told_to_both_and_to_nobody_else(self, mongo_replica_set_url: str):
        """Beta declared to have lost the quarter-final, so Alpha goes through to a semi-final nobody has played."""

        quarter, semi = bracket_saison()
        unplayed = {**semi, "team1": side(BETA), "team2": side(GAMMA), "ergebnis": None, "elfmeterschiessen": None}
        async with on_the_bracket(mongo_replica_set_url, [quarter, unplayed]) as (database, client):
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
        assert Counter(mail.data.kind for mail in mails) == {"spiel_awarded": 6}


class TestTheAwardIsToldOnce:
    def test_a_later_save_of_the_declared_loss_tells_nobody_again(self):
        """A new hour saved on the match the league declared lost keeps the event as it stood, so no club hears of the award twice."""

        quarter_final = bracket_saison()[0]
        declared = FLSpiel.model_validate(
            {**quarter_final, "team1": side(ALPHA, 3), "team2": side(BETA, 0), "ergebnis": "3:0", "sonderereignis": "spielverlust_team2"}
        )
        later = declared.model_copy(update={"time": "19:00:00"})
        clubs = {team_id: {"name": NAMES[team_id][0], "kontakte": kontakte(team_id)} for team_id in (ALPHA, BETA)}

        assert award_notices_of(stored=declared, patched=later, junctions=clubs) == []
