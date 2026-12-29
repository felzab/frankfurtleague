from collections import Counter
from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.spielbestaetigungen.person_router import post_team_answer
from app.api.spielbestaetigungen.schemas import (
    FLSpielbestaetigungSweepResponse,
    FLSpielbestaetigungTeamAnswerPayload,
)
from app.api.spiele.schemas import FLPatchSpielDataResponse
from app.core.clock import days_after
from app.core.codes import Code
from app.core.collections import Collection
from app.shared.schemas.literals import KONTAKT_SEATS
from tests import documents
from tests.database import a_clean_database
from tests.erasure import erased
from tests.handles import wired
from tests.isolation import COMMITTED, InterleavedCollection, RowsThenTheRival, outcome_of
from tests.records import record_collections
from tests.spiel_saves import call_patch, payload_for
from tests.spielbestaetigung_corpus import (
    ALPHA,
    BETA,
    GAMMA,
    NAMES,
    NEXT_WEEK,
    NOW,
    OTHER_SCHIEDSRICHTER,
    PAST_SAISON_ID,
    SAISON_ID,
    SCHIEDSRICHTER,
    SCHIEDSRICHTER_EMAIL,
    SPIEL,
    TODAY,
    a_pass,
    a_spiel,
    address,
    booked,
    clock_of,
    handed_out,
    junction,
    rows,
    seated,
    side,
    sweep,
    the_league,
)
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_spielbestaetigung_sweep_test")


YESTERDAY = "2126-03-31"

OTHER_SPIEL = ObjectId("6890a1b2c3d4e5f6077500d2")
EVERY_SEAT = sorted(address(team_id, seat) for team_id in (ALPHA, BETA) for seat in KONTAKT_SEATS)
BETAS_SEATS = sorted(address(BETA, seat) for seat in KONTAKT_SEATS)

PAST_SPIEL = ObjectId("6890a1b2c3d4e5f6077500d3")
TODAYS_SPIEL = ObjectId("6890a1b2c3d4e5f6077500d4")
FRESH_SPIEL = ObjectId("6890a1b2c3d4e5f6077500d5")


@asynccontextmanager
async def on_a_league(
    url: str, *, spiele: list[dict[str, Any]], junctions: list[dict[str, Any]] | None = None
) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The shipped indexes, and the league `the_league` seeds."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (client, database):
        await the_league(database, spiele=spiele, junctions=junctions)

        yield database, client


async def move(
    database: AsyncDatabase, client: AsyncMongoClient, spiel_id: ObjectId, *, spiele: Any = None, now: datetime = NOW, **overrides: Any
) -> FLPatchSpielDataResponse:
    """Through the administrator's own save and its dry run, so the state the pass compares is the one a real edit leaves."""

    payload = await payload_for(database, spiel_id, **overrides)
    asked = await call_patch(database, client, spiel_id, payload, dry_run=True, now=now)
    await call_patch(database, client, spiel_id, payload, confirming=asked.voided_ergebnisse, now=now, spiele=spiele)

    return asked


async def press_answer(database: AsyncDatabase, client: AsyncMongoClient, row_id: Any, team_id: ObjectId) -> Any:
    """A club's Zusage to one of its rows, its Ansprechperson signed in."""

    return await post_team_answer(
        spielbestaetigung_id=row_id,
        answer_data=FLSpielbestaetigungTeamAnswerPayload(answer="agreed", vorschlag=None, reason=None),
        identifier=address(team_id, "ansprechperson"),
        **wired(post_team_answer, database),
        records=record_collections(database),
        db=client,
        germany_now=NOW,
        today=TODAY,
    )


async def refusal_of(database: AsyncDatabase, client: AsyncMongoClient, row_id: Any, team_id: ObjectId) -> str:
    """The code a press on this row meets now, or `COMMITTED` where it is taken."""

    return await outcome_of(press_answer(database, client, row_id, team_id))


def row_of(stored: list[Mapping[str, Any]], *, team_id: Any = None, schiedsrichter_id: Any = None) -> Mapping[str, Any]:
    """The one row of a party; two would be the double mint a case is about."""

    found = [
        row
        for row in stored
        if (team_id is not None and row["party"].get("team_id") == team_id)
        or (schiedsrichter_id is not None and row["party"].get("schiedsrichter_id") == schiedsrichter_id)
    ]
    assert len(found) == 1, found
    return found[0]


def costs_of(data: Mapping[str, Any]) -> tuple[float, float, str]:
    """A mail's halves of the rent and the fee, and the day both are due."""

    return data["kostenbeitrag_mietpreis"], data["kostenbeitrag_payment"], data["kostenbeitrag_due_on"]


class TestTheSweepAsksAboutNothingItCannotHelp:
    """Both halves driven: `has_taken_place` reads a record and never a date, and the pass walks the seasons itself."""

    async def test_a_pass_asks_about_the_coming_spiel_alone(self, mongo_replica_set_url: str):
        """Today's fixture is asked of its referee alone; the past season's is dated inside the window, so only the season keeps it out."""

        spiele = [
            a_spiel(SPIEL, 1, NEXT_WEEK),
            a_spiel(OTHER_SPIEL, 2, YESTERDAY),
            a_spiel(TODAYS_SPIEL, 3, TODAY),
            a_spiel(PAST_SPIEL, 1, NEXT_WEEK, saison_id=PAST_SAISON_ID),
        ]
        # The past season's clubs seated too, so nothing but its status can keep its fixture unasked.
        junctions = [junction(team_id, saison_id=saison_id) for saison_id in (SAISON_ID, PAST_SAISON_ID) for team_id in (ALPHA, BETA)]

        async with on_a_league(mongo_replica_set_url, spiele=spiele, junctions=junctions) as (database, client):
            passed = await sweep(database, client)

            asked = sorted((row["saison_id"], str(row["spiel_id"]), row["party"]["kind"]) for row in await rows(database))

        assert asked == [
            (SAISON_ID, str(SPIEL), "schiedsrichter"),
            (SAISON_ID, str(SPIEL), "team"),
            (SAISON_ID, str(SPIEL), "team"),
            (SAISON_ID, str(TODAYS_SPIEL), "schiedsrichter"),
        ]
        # The costs through the join's own projection, due in two days at this short notice.
        assert [costs_of(request.data) for request in passed.requests] == [(40.0, 10.0, days_after(day=TODAY, days=2))] * 2


class TestAMovedSpielAsksAgain:
    """The close reaches an answered row, so a kept agreement records why it stopped applying."""

    async def test_the_answered_row_closes_with_its_answer_and_the_new_ansetzung_is_asked(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            first = await sweep(database, client)
            asked = {request.side: request.spielbestaetigung_id for request in first.requests}
            await press_answer(database, client, asked["team1"], ALPHA)
            answered = row_of(await rows(database), team_id=ALPHA)
            await move(database, client, SPIEL, time="19:00:00")
            second = await sweep(database, client)
            refusals = [await refusal_of(database, client, asked[side], team_id) for side, team_id in (("team1", ALPHA), ("team2", BETA))]

            stored = await rows(database)

        answered_id = answered["_id"]
        closed = [row for row in stored if row["closed"] is not None]
        standing = [row for row in stored if row["closed"] is None]
        assert answered_id in {row["_id"] for row in closed}
        assert [row["closed"]["reason"] for row in closed] == ["ansetzung_changed"] * 3
        assert (answered["answer"]["kind"], answered["answer"]["by"]["seat"]) == ("agreed", "ansprechperson")
        assert next(row for row in closed if row["_id"] == answered_id)["answer"] == answered["answer"]
        assert [row["answer"] for row in closed if row["_id"] != answered_id] == [None, None]
        assert refusals == [Code.ANSETZUNG_UNANSWERABLE, Code.ANSETZUNG_UNANSWERABLE]
        assert {row["ansetzung"]["time"] for row in standing} == {"19:00:00"}
        assert len(standing) == 3
        assert second.answer.closed == 3
        # The question about the new slot is the one mail telling each party of the move.
        left = {"team1": "Alpha", "team2": "Beta", "date": NEXT_WEEK, "time": "18:00:00"}
        assert set(second.mails) == {"spiel_request", "spiel_einteilung"}
        assert {(data["moved_from"] == left, data["ansetzung"]["time"]) for owed in second.mails.values() for _, data in owed} == {
            (True, "19:00:00")
        }
        assert second.told("spiel_request") == EVERY_SEAT


class TestAPassComparesWithWhatEachRowSaysWasTold:
    """What a pass stores beside its mails is what the next one reads, through the administrator's own saves."""

    async def test_a_dearer_referee_a_call_off_and_its_lifting_are_each_told_once(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await sweep(database, client)
            await move(database, client, SPIEL, schiedsrichter={**booked(), "payment": 30})
            dearer = await sweep(database, client)
            await move(database, client, SPIEL, sonderereignis="ausgefallen")
            called_off, again = await sweep(database, client), await sweep(database, client)
            await move(database, client, SPIEL, sonderereignis=None)
            lifted, stored = await sweep(database, client), await rows(database)

        assert (dearer.answer.mails, called_off.answer.mails, again.answer.mails, lifted.answer.mails) == (6, 7, 0, 7)
        assert dearer.told("spiel_kostenbeitrag") == EVERY_SEAT
        assert {costs_of(data)[:2] for _, data in dearer.mails["spiel_kostenbeitrag"]} == {(40.0, 15.0)}
        assert called_off.told("spiel_cancelled") == sorted([*EVERY_SEAT, SCHIEDSRICHTER_EMAIL])
        assert (lifted.told("spiel_request"), lifted.told("spiel_einteilung")) == (EVERY_SEAT, [SCHIEDSRICHTER_EMAIL])
        assert {data["reinstated"] for owed in lifted.mails.values() for _, data in owed} == {True}
        assert Counter((row["closed"] or {}).get("reason") for row in stored) == {"cancelled": 3, None: 3}


class ThenTheRivalAfterTheFirstSessionRead(InterleavedCollection):
    """A collection running the rival once the pass's first in-transaction read of it has answered."""

    def find(self, *args: Any, **kwargs: Any) -> Any:
        cursor = self._collection.find(*args, **kwargs)
        if kwargs.get("session") is None:
            return cursor

        return RowsThenTheRival(cursor, self.run_the_rival)


class TestOneRowHoldsBackNoOther:
    """A fixture the pass cannot answer is passed over alone, every pass, and its neighbour is asked."""

    async def test_a_spiel_fielding_a_team_without_a_saison_row(self, mongo_replica_set_url: str):
        async with on_a_league(
            mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK, team2=side(GAMMA)), a_spiel(OTHER_SPIEL, 2, NEXT_WEEK)]
        ) as (database, client):
            await sweep(database, client, passed_over=1)
            await sweep(database, client, passed_over=1)
            stored = await rows(database)

        assert {row["spiel_id"] for row in stored} == {OTHER_SPIEL}


class TestASchiedsrichterErasedBesideTheMintIsToldNothing:
    """The erasure deletes the referee's rows its snapshot holds, and the mint's is not yet one."""

    async def test_the_mint_runs_again_and_writes_the_erased_schiedsrichter_no_row(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):

            async def erase_the_schiedsrichter() -> None:
                await erased(database, client, SCHIEDSRICHTER_EMAIL, germany_now=NOW)

            # The mint's read is the first a fresh league's pass makes of the referees.
            interleaved = ThenTheRivalAfterTheFirstSessionRead(database[Collection.SCHIEDSRICHTER], erase_the_schiedsrichter)
            answer = await sweep(database, client, schiedsrichter_collection=interleaved)

            erased_since = await database[Collection.SCHIEDSRICHTER].count_documents({"_id": SCHIEDSRICHTER}) == 0
            stored = await rows(database)

        # The premise: the erasure committed; the mint run again reads no referee, the fixture still to come now booking nobody.
        assert erased_since
        assert answer.told("spiel_einteilung") == []
        assert [row["party"]["kind"] for row in stored] == ["team", "team"]


class TestAnErasedKontaktIsNotToldTheirSpielMoved:
    """The erasure writes the season row the close read its mailboxes off, and nothing of the Spielbestätigung it closes."""

    async def test_the_close_runs_again_and_leaves_the_erased_trainer_out(self, mongo_replica_set_url: str):
        """The erasure lands inside the close, whose anchor alone makes it run again rather than store a mail to the erased address."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await sweep(database, client)
            # Onto today, so the close tells of the move: nobody is asked about a match on its own day.
            await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"date": TODAY}})

            async def erase_the_trainer() -> None:
                await erased(database, client, address(ALPHA, "trainer"), germany_now=NOW)

            interleaved = ThenTheRivalAfterTheFirstSessionRead(database[Collection.SAISON_TEAMS], erase_the_trainer)
            answer = await a_pass(database, client, saison_teams_collection=interleaved)
            owed_to = {row["to"] for row in await database[Collection.OUTBOX].find({"state": "open"}).to_list()}

            passed = await handed_out(database, client, answer, now=NOW)

        # The premise: ALPHA's row was closed and its notice went to its other seats.
        assert address(ALPHA, "ansprechperson") in passed.told("spiel_moved")
        assert address(ALPHA, "trainer") not in owed_to


# Ahead of the real clock, as every drained case's is, so the drain claims nothing the outbox's retention may have erased.
AUFSTELLUNG_TODAY = "2126-04-15"
# A line-up reminder is owed from 48 hours before the kick-off to the due mark 24 hours before it: twenty-nine and a
# half hours out is inside that window, fifty-three and a half before it, and twenty-three and a half past the mark.
IN_THE_WINDOW = a_spiel(SPIEL, 1, "2126-04-16", time="18:00:00")
BEFORE_THE_WINDOW = a_spiel(OTHER_SPIEL, 2, "2126-04-17", time="18:00:00", schiedsrichter=None)
PAST_THE_DUE_MARK = a_spiel(FRESH_SPIEL, 3, "2126-04-16", time="12:00:00", schiedsrichter=None)


class TestTheAufstellungReminder:
    """Owed to a club holding no line-up, once: no line-up document exists to stamp, so the mail's keys are the record."""

    async def test_the_team_without_an_aufstellung_is_reminded_once_inside_the_window_alone(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, spiele=[IN_THE_WINDOW, BEFORE_THE_WINDOW, PAST_THE_DUE_MARK]) as (database, client):
            await database[Collection.AUFSTELLUNGEN].insert_one(documents.aufstellung_document(IN_THE_WINDOW, ALPHA, starters=[ObjectId()]))
            first, later = await sweep(database, client, today=AUFSTELLUNG_TODAY), await sweep(database, client, today=AUFSTELLUNG_TODAY)
            await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"date": days_after(day=IN_THE_WINDOW["date"], days=7)}})
            moved = await sweep(database, client, today=days_after(day=AUFSTELLUNG_TODAY, days=7))

        # Beta's every confirmed seat, Alpha having stored its line-up; due twenty-four hours before kick-off.
        assert first.told("aufstellung_reminder") == BETAS_SEATS
        assert {(data["team"], data["ansetzung"]["date"], data["due_at"]) for _, data in first.mails["aufstellung_reminder"]} == {
            ("Beta", IN_THE_WINDOW["date"], datetime(2126, 4, 15, 16, 0, tzinfo=UTC))
        }
        assert later.told("aufstellung_reminder") == []
        # The first day's mail silences nothing on the day the match was moved to.
        assert moved.told("aufstellung_reminder") == BETAS_SEATS

    async def test_a_team_whose_aufstellung_an_erasure_emptied_is_reminded(self, mongo_replica_set_url: str):
        """Ahead of kick-off an erased pupil's entry goes, and the club picks anew: a line-up holding nobody stands as none."""

        async with on_a_league(mongo_replica_set_url, spiele=[IN_THE_WINDOW]) as (database, client):
            await database[Collection.AUFSTELLUNGEN].insert_one(documents.aufstellung_document(IN_THE_WINDOW, ALPHA))
            reminded = await sweep(database, client, today=AUFSTELLUNG_TODAY)

        assert reminded.told("aufstellung_reminder") == EVERY_SEAT

    async def test_a_spiel_a_teams_austritt_decided_reminds_neither_team(self, mongo_replica_set_url: str):
        """Alpha leaves before the day, so the match is not played: Beta would be asked for a line-up nobody fields against."""

        out = junction(ALPHA, austritt={"type": "rueckzug", "reason": "Schulwechsel", "date": AUFSTELLUNG_TODAY})
        async with on_a_league(mongo_replica_set_url, spiele=[IN_THE_WINDOW], junctions=[out, junction(BETA)]) as (database, client):
            reminded = await sweep(database, client, today=AUFSTELLUNG_TODAY)

        assert reminded.told("aufstellung_reminder") == []

    async def test_a_reminder_owed_to_a_seat_handed_on_before_its_hand_out_is_dropped(self, mongo_replica_set_url: str):
        """The reminder names its club, so the hand-out judges the seat as it stands: sent, it asks a former Trainer for a line-up."""

        async with on_a_league(mongo_replica_set_url, spiele=[IN_THE_WINDOW]) as (database, client):
            answer = await a_pass(database, client, today=AUFSTELLUNG_TODAY)
            await database[Collection.SAISON_TEAMS].update_one(
                {"saison_id": SAISON_ID, "team_id": BETA}, {"$set": {"kontakte.trainer": seated("Nachfolge")}}
            )
            reminded = await handed_out(database, client, answer, now=clock_of(AUFSTELLUNG_TODAY))

        assert reminded.told("aufstellung_reminder") == sorted(set(EVERY_SEAT) - {address(BETA, "trainer")})

    async def test_a_reminder_still_owed_at_the_due_mark_is_never_sent(self, mongo_replica_set_url: str):
        """A drain running behind would otherwise ask for the line-up by a moment already gone by."""

        past_the_due_mark = datetime(2126, 4, 15, 18, 30, tzinfo=ZoneInfo("Europe/Berlin"))

        async with on_a_league(mongo_replica_set_url, spiele=[IN_THE_WINDOW]) as (database, client):
            answer = await a_pass(database, client, today=AUFSTELLUNG_TODAY)
            owed = await database[Collection.OUTBOX].count_documents({"kind": "aufstellung_reminder"})
            late = await handed_out(database, client, answer, now=past_the_due_mark)

        # The premise: both clubs' every confirmed seat was owed one.
        assert owed == 2 * len(KONTAKT_SEATS)
        assert late.told("aufstellung_reminder") == []


# Played the day before `AUFSTELLUNG_TODAY`, twenty-four and a half hours before its pass.
PLAYED_YESTERDAY = {"date": "2126-04-14", "time": "12:00:00"}


class TestTheBerichtReminder:
    """Once the office enters a result, nobody but the referee sees that the goals and cards are missing."""

    async def test_the_schiedsrichter_of_a_spiel_without_a_bericht_is_reminded_once(self, mongo_replica_set_url: str):
        missing = a_spiel(SPIEL, 1, **PLAYED_YESTERDAY, ergebnis="2:1", team1=side(ALPHA, 2), team2=side(BETA, 1))
        reported = a_spiel(OTHER_SPIEL, 2, **PLAYED_YESTERDAY)
        retired = a_spiel(FRESH_SPIEL, 3, **PLAYED_YESTERDAY, schiedsrichter=booked(OTHER_SCHIEDSRICHTER))
        # Its referee was told they no longer referee it, and its report's page refuses them.
        left = a_spiel(PAST_SPIEL, 4, **PLAYED_YESTERDAY, team2=side(GAMMA))
        out = documents.saison_team_document(
            SAISON_ID, GAMMA, *NAMES[GAMMA], austritt={"type": "rueckzug", "reason": "Schulwechsel", "date": "2126-04-14"}
        )

        async with on_a_league(
            mongo_replica_set_url, spiele=[missing, reported, retired, left], junctions=[junction(ALPHA), junction(BETA), out]
        ) as (
            database,
            client,
        ):
            await database[Collection.SPIELBERICHTE].insert_one(documents.spielbericht_document(reported))
            await database[Collection.SCHIEDSRICHTER].update_one({"_id": OTHER_SCHIEDSRICHTER}, {"$set": {"inactive_since": "2126-04-15"}})
            first, later = await sweep(database, client, today=AUFSTELLUNG_TODAY), await sweep(database, client, today=AUFSTELLUNG_TODAY)

        assert [(to, data["spiel_id"]) for to, data in first.mails["bericht_reminder"]] == [(SCHIEDSRICHTER_EMAIL, SPIEL)]
        # Counted too: a pass owing it again every hour reports a mail nobody gets.
        assert (later.mails, later.answer.mails) == ({}, 0)


class TestAnAddressMovedBesideTheMailIsTheOneTold:
    """The pass writes every referee whose address it read, so an address change crossing it conflicts and it reads again."""

    async def test_the_einteilung_goes_to_the_address_the_schiedsrichter_holds_once_the_mint_commits(self, mongo_replica_set_url: str):
        moved_to = "neue-pfeife@example.com"

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):

            async def move_the_address() -> None:
                await database[Collection.SCHIEDSRICHTER].update_one({"_id": SCHIEDSRICHTER}, {"$set": {"kontakt.email": moved_to}})

            # The mint's read is the first a fresh league's pass makes of the referees.
            interleaved = ThenTheRivalAfterTheFirstSessionRead(database[Collection.SCHIEDSRICHTER], move_the_address)
            answer = await sweep(database, client, schiedsrichter_collection=interleaved)

        assert answer.told("spiel_einteilung") == [moved_to]


# Inside the window, so a party asked already is asked about it at once.
LATER = days_after(day=TODAY, days=10)


# No referee is booked, whom both would write, so the fixture is the one document a save and a step share.
class TestASaveLandingInsideAStepLeavesNoMailAboutTheSlotTheSpielLeft:
    """Each step writes the fixture it acts on, as the save does, so the two conflict and the step reads again."""

    async def test_the_question(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK, schiedsrichter=None)]) as (database, client):

            async def move_on() -> None:
                await move(database, client, SPIEL, date=LATER)

            interleaved = InterleavedCollection(database[Collection.SPIELE], move_on, after="aggregate")
            passed, stored = await sweep(database, client, spiele_collection=interleaved), await rows(database)

        assert [request.data["ansetzung"]["date"] for request in passed.requests] == [LATER, LATER]
        assert [row["ansetzung"]["date"] for row in stored] == [LATER, LATER]

    async def test_the_aufstellung_reminder(self, mongo_replica_set_url: str):
        """Sent, it asks for a line-up by a mark the fixture left, and its keys then hold back the one the new day owes."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, "2126-04-16", schiedsrichter=None)]) as (database, client):

            async def move_on() -> None:
                # Fifty-three and a half hours out, before the window.
                await move(database, client, SPIEL, date="2126-04-17")

            # The line-up step alone reads the line-ups, after its read of the fixtures.
            interleaved = ThenTheRivalAfterTheFirstSessionRead(database[Collection.AUFSTELLUNGEN], move_on)
            reminded = await sweep(database, client, today=AUFSTELLUNG_TODAY, aufstellungen_collection=interleaved)

        assert reminded.told("aufstellung_reminder") == []


class TestAPassLandingInsideASaveLeavesItsFormSaving:
    """The pass's write to the fixture moves no `version`, and the save's own write still meets it."""

    async def test_the_save_runs_again_on_the_version_its_form_read_and_commits(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK, schiedsrichter=None)]) as (database, client):
            answers: list[FLSpielbestaetigungSweepResponse] = []

            async def a_pass_beside() -> None:
                answers.append(await a_pass(database, client))

            # The save's first read of the fixtures: its payload carries the version the form read before the pass.
            interleaved = ThenTheRivalAfterTheFirstSessionRead(database[Collection.SPIELE], a_pass_beside)
            outcome = await outcome_of(move(database, client, SPIEL, spiele=interleaved, date=LATER))
            stored = await database[Collection.SPIELE].find_one({"_id": SPIEL})

            passed = await handed_out(database, client, answers[0], now=NOW)

        # The premise: the pass acted on the fixture, asking both clubs about the slot it held as the pass ran.
        assert [request.data["ansetzung"]["date"] for request in passed.requests] == [NEXT_WEEK, NEXT_WEEK]
        assert outcome == COMMITTED
        # The save's own raise alone.
        assert stored is not None
        assert (stored["date"], stored["version"]) == (LATER, 1)
