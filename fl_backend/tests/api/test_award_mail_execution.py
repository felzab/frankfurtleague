"""The mails a fixture's save owes in its own transaction: a declared loss to both clubs, and a deleted result to both of its."""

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
    DELTA,
    GAMMA,
    HALBFINALE,
    HALBFINALE_NR,
    NAMES,
    SPIELTAG_VIERTELFINALE,
    VIERTELFINALE,
    VIERTELFINALE_NR,
    bracket_saison,
    call_patch,
    payload_for,
    side,
    spiel_document,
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
async def on_the_bracket(url: str, spiele: list[dict[str, Any]] | None = None) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """A quarter-final Beta won 3:1 and the semi-final Beta then drew with Gamma and won on penalties, each club's seats confirmed."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (client, database):
        await the_saison(database, bracket_saison() if spiele is None else spiele)
        for team_id in SEATS:
            await database[Collection.SAISON_TEAMS].update_one({"team_id": team_id}, {"$set": {"kontakte": kontakte(team_id)}})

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


@pytest.mark.db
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


class TestTheAwardIsToldOnce:
    def test_a_later_save_of_the_declared_loss_tells_nobody_again(self):
        """A new hour saved on the match the league declared lost keeps the event as it stood, so no club hears of the award twice."""

        quarter_final = bracket_saison()[0]
        declared = FLSpiel.model_validate(
            {**quarter_final, "team1": side(ALPHA, 3), "team2": side(BETA, 0), "ergebnis": "3:0", "sonderereignis": "spielverlust_team2"}
        )
        later = declared.model_copy(update={"time": "19:00:00"})
        clubs = {team_id: {"name": NAMES[team_id][0], "kontakte": kontakte(team_id)} for team_id in (ALPHA, BETA)}

        assert award_notices_of(stored=declared, patched=later, junctions=clubs, version=declared.version) == []


@pytest.mark.db
class TestACorrectedScoreTellsOnlyTheClubsWhoseResultGoes:
    async def test_a_corrected_quarter_final_tells_the_semi_finals_clubs_alone(self, mongo_replica_set_url: str):
        """No award, so nobody hears of one; the result it deletes is told all the same."""

        async with on_the_bracket(mongo_replica_set_url) as (database, client):
            await save(database, client, team1=side(ALPHA, 3), team2=side(BETA, 1))

            mails = await drained(database, client, now=ADOPTED_AT)

        assert Counter(mail.data.kind for mail in mails) == {"spiel_ergebnis_voided": 6}
        assert owed(mails, "spiel_ergebnis_voided")["to"] == sorted([*mailboxes(BETA), *mailboxes(GAMMA)])


SECOND_VIERTELFINALE = ObjectId("6890a1b2c3d4e5f607220013")
SECOND_VIERTELFINALE_NR = 2


def two_quarter_finals() -> list[dict[str, Any]]:
    """The bracket with a second quarter-final, Gamma's 3:1 over Delta, feeding the semi-final's other side, both at one version."""

    quarter, semi = bracket_saison()
    second = spiel_document(
        spiel_id=SECOND_VIERTELFINALE,
        spiel_nr=SECOND_VIERTELFINALE_NR,
        spieltag_id=SPIELTAG_VIERTELFINALE,
        team1=side(GAMMA, 3),
        team2=side(DELTA, 1),
        ergebnis="3:1",
    )

    return [quarter, second, {**semi, "team2_quelle": {"type": "spiel", "spiel_nr": SECOND_VIERTELFINALE_NR, "ausgang": "sieger"}}]


@pytest.mark.db
class TestEachDeletionOfOneResultIsTold:
    async def test_a_second_quarter_final_deleting_the_replayed_semi_final_tells_its_clubs_again(self, mongo_replica_set_url: str):
        """Gamma played both deleted results, each deleted by a different quarter-final saved at the same version."""

        async with on_the_bracket(mongo_replica_set_url, two_quarter_finals()) as (database, client):
            await save(database, client, team1=side(ALPHA, 3), team2=side(BETA, 1))
            first = await drained(database, client, now=ADOPTED_AT)

            replayed = await payload_for(database, HALBFINALE, team1=side(ALPHA, 1), team2=side(GAMMA, 0))
            await call_patch(database, client, HALBFINALE, replayed, now=ADOPTED_AT)
            corrected = await payload_for(database, SECOND_VIERTELFINALE, team1=side(GAMMA, 1), team2=side(DELTA, 3))
            await call_patch(database, client, SECOND_VIERTELFINALE, corrected, now=ADOPTED_AT)
            second = await drained(database, client, now=ADOPTED_AT)

        assert owed(first, "spiel_ergebnis_voided")["to"] == sorted([*mailboxes(BETA), *mailboxes(GAMMA)])
        assert owed(second, "spiel_ergebnis_voided")["to"] == sorted([*mailboxes(ALPHA), *mailboxes(GAMMA)])
