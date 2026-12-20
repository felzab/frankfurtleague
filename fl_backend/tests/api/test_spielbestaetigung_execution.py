"""A fixture's Spielbestätigung answered by a club's seat holder signed in and by its referee, against the shipped indexes."""

from collections.abc import AsyncGenerator, Awaitable, Callable, Mapping, Sequence
from contextlib import asynccontextmanager
from datetime import date, datetime, time
from http import HTTPStatus
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.saisons.schemas import FLSaisonRules
from app.api.spielbestaetigungen.admin_router import (
    adopt_spielbestaetigung,
    discard_spielbestaetigung,
    enter_spielbestaetigung,
    enter_stand_in_zusage,
)
from app.api.spielbestaetigungen.person_router import post_schiedsrichter_answer, post_team_answer
from app.api.spielbestaetigungen.schemas import (
    FLSpielbestaetigungEnterPayload,
    FLSpielbestaetigungSchiedsrichterAnswerPayload,
    FLSpielbestaetigungTeamAnswerPayload,
)
from app.api.spielbestaetigungen.services import (
    build_held_filter,
)
from app.api.spiele.crud import advance_bracket_winners
from app.core import clock
from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import APIError, Subject
from app.shared.schemas.literals import KONTAKT_SEATS
from tests import documents
from tests.acts import acts_of
from tests.database import a_clean_database
from tests.erasure import erased
from tests.handles import wired
from tests.isolation import InterleavedCollection, outcome_of
from tests.outbox import MAIL_NOW
from tests.records import record_collections
from tests.spiel_saves import SCHEIN_VALID_UNTIL, call_patch, payload_for, save_collections
from tests.stored import the_row
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_spielbestaetigung_test")

SAISON_ID = "2027"
TODAY = "2126-05-01"
DEADLINE = "2126-05-07"
DATE = "2126-05-14"
TIME = "18:30:00"


def noon(day: str) -> datetime:
    """Midday of a German day, as the request's clock reads it: well before or after any kick-off the cases hold."""

    return datetime.combine(date.fromisoformat(day), time(12), tzinfo=clock.GERMANY)


NOW = noon(TODAY)

TEAM1 = ObjectId("6890a1b2c3d4e5f607d50001")
TEAM2 = ObjectId("6890a1b2c3d4e5f607d50002")
SPIEL = ObjectId("6890a1b2c3d4e5f607d50011")
NEIGHBOUR = ObjectId("6890a1b2c3d4e5f607d50012")
SPIELTAG = ObjectId("6890a1b2c3d4e5f607d50021")
SPIELORT = ObjectId("6890a1b2c3d4e5f607d50031")
SCHIEDSRICHTER = ObjectId("6890a1b2c3d4e5f607d50041")
ROW1 = ObjectId("6890a1b2c3d4e5f607d50051")
ROW2 = ObjectId("6890a1b2c3d4e5f607d50052")

# The matchday the fixture sits on, which a proposal must stay inside.
SPAN = ("2126-05-10", "2126-05-16")

PEOPLE = {
    TEAM1: {"trainer": ("Ida", "Albers"), "ansprechperson": ("Jonas", "Brandt"), "stellvertretung": ("Klara", "Cordes")},
    TEAM2: {"trainer": ("Lea", "Dietz"), "ansprechperson": ("Mats", "Ernst"), "stellvertretung": ("Nora", "Funke")},
}
NAMES = {TEAM1: ("Adler", "ADX"), TEAM2: ("Biber", "BIX")}
SCHIEDSRICHTER_NAME = "Otto Gruber"


def address(team_id: ObjectId, seat: str) -> str:
    return f"{PEOPLE[team_id][seat][0].lower()}@example.com"


# Each club's own row, which a seat of it answers.
ROW_OF = {TEAM1: ROW1, TEAM2: ROW2}


def holder(team_id: ObjectId, seat: str) -> tuple[ObjectId, str]:
    """Whoever holds `seat` on `team_id`, signed in, answering their club's row."""

    return team_id, seat


# As the fixture stores it, naming nothing: a club's name is joined from its season row.
def side(team_id: ObjectId) -> dict[str, Any]:
    return {"team_id": team_id, "tore": None}


def spiel(spiel_id: ObjectId = SPIEL, *, spiel_nr: int = 1, saison_id: str = SAISON_ID, **fields: Any) -> dict[str, Any]:
    """Dated, both sides seated, at the league's ground and with its referee."""

    stored = {
        "team1": side(TEAM1),
        "team2": side(TEAM2),
        "date": DATE,
        "time": TIME,
        "spielort": {"spielort_id": SPIELORT, "mietpreis": 40},
        "schiedsrichter": {"schiedsrichter_id": SCHIEDSRICHTER, "payment": 20},
    }

    return documents.spiel_document(spiel_id=spiel_id, saison_id=saison_id, spiel_nr=spiel_nr, spieltag_id=SPIELTAG, **{**stored, **fields})


def junction(team_id: ObjectId) -> dict[str, Any]:
    name, shorthand = NAMES[team_id]
    kontakte = documents.kontakte_document(
        **{
            # Each confirmed, so its holder answers signed in.
            seat: documents.kontaktperson_document(first_name, last_name=last_name, email=address(team_id, seat), confirmed_at="2126-04-01")
            for seat, (first_name, last_name) in PEOPLE[team_id].items()
        }
    )

    return documents.saison_team_document(SAISON_ID, team_id, name, shorthand, kontakte=kontakte)


def spielbestaetigung(row_id: ObjectId, team_id: ObjectId, **fields: Any) -> dict[str, Any]:
    """An open, asked row about `spiel()`'s Ansetzung."""

    return documents.spielbestaetigung_document(
        spiel(),
        party={"kind": "team", "team_id": team_id},
        _id=row_id,
        deadline=DEADLINE,
        asked_at=TODAY,
        **fields,
    )


@asynccontextmanager
async def on_a_spiel(url: str, *, rows: list[dict[str, Any]] | None = None) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The running season, its two clubs with three seats each, the fixture, its ground and its bookable referee, and one open row per club."""

    async with a_clean_database(url, DATABASE_NAME) as (client, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        for team_id, (name, shorthand) in NAMES.items():
            await database[Collection.TEAMS].insert_one(documents.team_document(team_id, name, shorthand))
            await database[Collection.SAISON_TEAMS].insert_one(junction(team_id))
        await database[Collection.SPIELTAGE].insert_one(documents.spieltag_document(SPIELTAG, SAISON_ID, 1, start=SPAN[0], end=SPAN[1]))
        await database[Collection.SPIELORTE].insert_one(documents.spielort_document(SPIELORT, "Halle Ost", default_mietpreis=40))
        await database[Collection.SCHIEDSRICHTER].insert_one(
            documents.schiedsrichter_document(
                SCHIEDSRICHTER,
                email="otto@example.com",
                name=SCHIEDSRICHTER_NAME,
                default_payment=20,
                einwilligung=confirmed_einwilligung(),
                schein_expires_on=SCHEIN_VALID_UNTIL,
            )
        )
        await database[Collection.SPIELE].insert_one(spiel())
        await database[Collection.SPIELBESTAETIGUNGEN].insert_many(
            rows if rows is not None else [spielbestaetigung(ROW1, TEAM1), spielbestaetigung(ROW2, TEAM2)]
        )

        yield database, client


async def press_answer(
    database: AsyncDatabase,
    client: AsyncMongoClient,
    who: tuple[ObjectId, str],
    *,
    row_id: ObjectId | None = None,
    answer: str = "agreed",
    vorschlag: tuple[str, str] | None = None,
    reason: str | None = None,
    now: datetime = NOW,
    **replaced: Any,
) -> None:
    """`who`'s answer, signed in at their own address, to their club's row or to `row_id`."""

    team_id, seat = who
    body = {
        "answer": answer,
        "vorschlag": None if vorschlag is None else {"date": vorschlag[0], "time": vorschlag[1]},
        "reason": reason,
    }

    await post_team_answer(
        spielbestaetigung_id=ROW_OF[team_id] if row_id is None else row_id,
        answer_data=FLSpielbestaetigungTeamAnswerPayload.model_validate(body),
        identifier=address(team_id, seat),
        **wired(post_team_answer, database, **replaced),
        records=record_collections(database),
        db=client,
        germany_now=now,
        today=clock.german_day(now),
    )


async def decline_as_team(
    database: AsyncDatabase, client: AsyncMongoClient, who: tuple[ObjectId, str], vorschlag: tuple[str, str], **kwargs: Any
) -> None:
    await press_answer(database, client, who, answer="declined", vorschlag=vorschlag, **kwargs)


async def row_now(database: AsyncDatabase, row_id: ObjectId) -> Mapping[str, Any]:
    return await the_row(database, Collection.SPIELBESTAETIGUNGEN, {"_id": row_id})


class TestTheSeatTheAnswerRecords:
    async def test_the_stellvertretung_answers_and_the_ansprechpersons_press_then_finds_it_answered(self, mongo_replica_set_url: str):
        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            await press_answer(database, client, holder(TEAM1, "stellvertretung"))
            second = await outcome_of(press_answer(database, client, holder(TEAM1, "ansprechperson")))
            row = await row_now(database, ROW1)
            other = await row_now(database, ROW2)

        assert row["answer"] == {
            "kind": "agreed",
            "at": TODAY,
            "by": {"kind": "kontakt", "seat": "stellvertretung"},
            "vorschlag": None,
            "reason": None,
        }
        assert second == Code.ANSETZUNG_UNANSWERABLE
        # The other club's row is its own question.
        assert other["answer"] is None


class TestOnlyASeatSigningForTheClubAnswers:
    """An answer commits the club to the fixture and its costs, which the Trainer, who may be a minor, signed nothing for."""

    @pytest.mark.parametrize(
        ("answer", "vorschlag"),
        [pytest.param("agreed", None, id="an agreement"), pytest.param("declined", ("2126-05-15", "18:00:00"), id="a decline")],
    )
    async def test_the_trainers_answer_is_refused_and_nothing_written(
        self, mongo_replica_set_url: str, answer: str, vorschlag: tuple[str, str] | None
    ):
        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            outcome = await outcome_of(press_answer(database, client, holder(TEAM1, "trainer"), answer=answer, vorschlag=vorschlag))
            row = await row_now(database, ROW1)

        assert (outcome, row["answer"]) == (Code.ROLE_NOT_HELD, None)

    async def test_a_trainer_who_is_also_the_ansprechperson_answers_as_the_ansprechperson(self, mongo_replica_set_url: str):
        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            trainer = (await the_row(database, Collection.SAISON_TEAMS, {"team_id": TEAM1}))["kontakte"]["trainer"]
            await database[Collection.SAISON_TEAMS].update_one(
                {"team_id": TEAM1}, {"$set": {"kontakte.ansprechperson": trainer, "kontakte.trainer_is_also": "ansprechperson"}}
            )
            await press_answer(database, client, holder(TEAM1, "trainer"))
            row = await row_now(database, ROW1)

        assert row["answer"]["by"] == {"kind": "kontakt", "seat": "ansprechperson"}


class TestAVorschlagIsJudgedWhereTheAdminIsJudged:
    """The administrator's three judges, each through the route, and the standing clash the save itself accepts."""

    @pytest.mark.parametrize(
        ("vorschlag", "neighbour", "austritt", "code", "subject"),
        [
            pytest.param(
                ("2126-05-20", "18:00:00"),
                None,
                None,
                Code.SPIEL_OUTSIDE_SPIELTAG,
                Subject(path=("date",), location="body", bounds={"latest": SPAN[1]}),
                id="outside-the-matchday",
            ),
            # Four hours apart is the buffer; two is inside it, on the referee's other booking.
            pytest.param(
                ("2126-05-15", "20:00:00"),
                ("2126-05-15", "18:00:00"),
                None,
                Code.SPIEL_DOUBLE_BOOKED,
                Subject(path=("schiedsrichter", "schiedsrichter_id"), location="body", bounds={"hours": 4, "time": "18:00:00"}),
                id="beside-the-referees-other-fixture",
            ),
            pytest.param(
                ("2126-05-15", "18:00:00"),
                None,
                "2126-05-15",
                Code.ELIGIBILITY_DISQUALIFIED,
                Subject(path=("team2", "team_id"), location="body"),
                id="on-a-clubs-exit",
            ),
        ],
    )
    async def test_a_refused_vorschlag_names_its_judges_path_and_writes_no_row_and_no_span(
        self,
        mongo_replica_set_url: str,
        vorschlag: tuple[str, str],
        neighbour: tuple[str, str] | None,
        austritt: str | None,
        code: Code,
        subject: Subject,
    ):
        """The path picks the status line's sentence where a code's is keyed by it: which resource is booked, which side left."""

        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            if neighbour is not None:
                await database[Collection.SPIELE].insert_one(
                    spiel(NEIGHBOUR, spiel_nr=2, date=neighbour[0], time=neighbour[1], spielort=None, team1=None, team2=None)
                )
            if austritt is not None:
                austritt_record = {"type": "rueckzug", "reason": "Schule zieht zurück", "date": austritt}
                await database[Collection.SAISON_TEAMS].update_one({"team_id": TEAM2}, {"$set": {"austritt": austritt_record}})

            with pytest.raises(APIError) as refused:
                await decline_as_team(database, client, holder(TEAM1, "ansprechperson"), vorschlag)

            row = await row_now(database, ROW1)
            spieltag = await database[Collection.SPIELTAGE].find_one({"_id": SPIELTAG})

        refusal = refused.value
        assert (refusal.status_code, refusal.error_code, refusal.subject) == (HTTPStatus.CONFLICT, code, subject)
        assert row["answer"] is None
        assert spieltag is not None and (spieltag["start"], spieltag["end"]) == SPAN


class SpielbestaetigungenRunningARivalBeforeTheWrite(InterleavedCollection):
    """The Spielbestätigungen the answer writes, a rival run once after the answer's judgement and before its write."""

    async def find_one_and_update(self, *args: Any, **kwargs: Any) -> Any:
        await self.run_the_rival()
        return await self._collection.find_one_and_update(*args, **kwargs)


async def move_the_anpfiff(database: AsyncDatabase) -> None:
    await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"time": "19:30:00"}})


class TestATeamsAnswerAndASpielSaveCrossing:
    """The answer anchors the fixture it judged, so a fixture's save landing inside it conflicts with it."""

    async def test_a_move_inside_the_answer_refuses_it_and_writes_nothing(self, mongo_replica_set_url: str):
        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            spielbestaetigungen = SpielbestaetigungenRunningARivalBeforeTheWrite(
                database[Collection.SPIELBESTAETIGUNGEN], lambda: move_the_anpfiff(database)
            )
            outcome = await outcome_of(
                press_answer(database, client, holder(TEAM1, "ansprechperson"), spielbestaetigungen_collection=spielbestaetigungen)
            )
            row = await row_now(database, ROW1)

        assert (outcome, row["answer"]) == (Code.ANSETZUNG_UNANSWERABLE, None)


# A decline every rival below turns into a refusal: inside the matchday, clear of the referee's other bookings, on a day
# both clubs still play.
VORSCHLAG = ("2126-05-15", "18:00:00")
REASON = "Leider hat Zora an dem Tag Prüfungen"


async def narrow_the_spieltag(database: AsyncDatabase) -> None:
    await database[Collection.SPIELTAGE].update_one({"_id": SPIELTAG}, {"$set": {"end": "2126-05-14"}})


# A write after which the pass's next close shuts the fixture's rows, though it closes none itself: a page read before
# it still offers an act on an open row.
async def let_the_opponent_leave_by_the_spiel_day(database: AsyncDatabase, _: AsyncMongoClient) -> None:
    austritt_record = {"type": "rueckzug", "reason": "Schule zieht zurück", "date": DATE}
    await database[Collection.SAISON_TEAMS].update_one({"team_id": TEAM2}, {"$set": {"austritt": austritt_record}})


class TestAVorschlagOfAPastDayIsRefusedThroughTheRoute:
    async def test_yesterday_inside_the_spieltag_writes_nothing(self, mongo_replica_set_url: str):
        """A row due today, on a matchday admitting yesterday: this rule refuses."""

        today = "2126-05-12"

        async with on_a_spiel(
            mongo_replica_set_url, rows=[{**spielbestaetigung(ROW1, TEAM1), "deadline": today}, spielbestaetigung(ROW2, TEAM2)]
        ) as (
            database,
            client,
        ):
            outcome = await outcome_of(
                decline_as_team(database, client, holder(TEAM1, "ansprechperson"), ("2126-05-11", "18:00:00"), now=noon(today))
            )
            row = await row_now(database, ROW1)

        assert outcome == Code.ANSETZUNG_VORSCHLAG_PAST
        assert row["answer"] is None


SETTLE_REASON = "Telefonisch mit dem Trainer abgestimmt"


async def enter(database: AsyncDatabase, client: AsyncMongoClient, row_id: ObjectId, **replaced: Any) -> None:
    return await enter_spielbestaetigung(
        spielbestaetigung_id=row_id,
        enter_data=FLSpielbestaetigungEnterPayload(reason=SETTLE_REASON),
        **wired(enter_spielbestaetigung, database, **replaced),
        db=client,
        today=TODAY,
        germany_now=NOW,
    )


async def discard_row(database: AsyncDatabase, client: AsyncMongoClient, row_id: ObjectId, **replaced: Any) -> None:
    return await discard_spielbestaetigung(
        spielbestaetigung_id=row_id,
        **wired(discard_spielbestaetigung, database, **replaced),
        db=client,
        germany_now=NOW,
    )


class TestTheAdministratorsZusage:
    async def test_the_agreement_it_stores_names_nobody(self, mongo_replica_set_url: str):
        """Key for key: a seat or a holder on it would let a person's erasure reach the league's reason."""

        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            await enter(database, client, ROW1)
            row = await row_now(database, ROW1)

        expected = {"kind": "agreed", "at": TODAY, "by": {"kind": "admin"}, "vorschlag": None, "reason": SETTLE_REASON}
        assert row["answer"] == expected

    async def test_a_move_landing_inside_the_settle_refuses_it(self, mongo_replica_set_url: str):
        """The settle anchors the fixture it judged, so the move conflicts with it and the retry refuses."""

        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            spielbestaetigungen = SpielbestaetigungenRunningARivalBeforeTheWrite(
                database[Collection.SPIELBESTAETIGUNGEN], lambda: move_the_anpfiff(database)
            )
            outcome = await outcome_of(enter(database, client, ROW1, spielbestaetigungen_collection=spielbestaetigungen))
            row = await row_now(database, ROW1)

        assert (outcome, row["answer"]) == (Code.ANSETZUNG_NOT_ACTIONABLE, None)


async def enter_for_the_stand_in(database: AsyncDatabase, client: AsyncMongoClient, *, now: datetime) -> None:
    return await enter_stand_in_zusage(
        spiel_id=SPIEL,
        enter_data=FLSpielbestaetigungEnterPayload(reason=SETTLE_REASON),
        **wired(enter_stand_in_zusage, database),
        db=client,
        today=clock.german_day(now),
        germany_now=now,
    )


# The match's own day, before its kick-off: no pass asks about a fixture on the day it is played.
ON_THE_DAY = noon(DATE)


class TestTheStandInsZusage:
    """A referee booked where no pass will ask them, a match-day stand-in, has their agreement entered by the league."""

    async def test_it_stores_their_agreement_about_the_ansetzung_as_it_stands_and_mails_nobody(self, mongo_replica_set_url: str):
        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            await enter_for_the_stand_in(database, client, now=ON_THE_DAY)
            rows = await database[Collection.SPIELBESTAETIGUNGEN].find({"party.kind": "schiedsrichter"}).to_list()
            owed = await database[Collection.OUTBOX].count_documents({})
            acts = await database[Collection.ACTION_LOG].find({}, {"action": 1, "record_id": 1, "spiel_nr": 1, "_id": 0}).to_list()

        (row,) = rows
        assert (row["party"], row["ansetzung"]["date"], row["ansetzung"]["time"], row["asked_at"], row["closed"]) == (
            {"kind": "schiedsrichter", "schiedsrichter_id": SCHIEDSRICHTER},
            DATE,
            TIME,
            None,
            None,
        )
        assert row["answer"] == {"kind": "agreed", "at": DATE, "by": {"kind": "admin"}, "vorschlag": None, "reason": SETTLE_REASON}
        assert owed == 0
        # With the match's number, without which the Protokoll's line names no match.
        assert acts == [{"action": "spielbestaetigung.entered", "record_id": row["_id"], "spiel_nr": 1}]

    async def test_it_is_refused_where_the_pass_will_ask_them(self, mongo_replica_set_url: str):
        """Two weeks out the pass asks the referee itself, which the editor's `request_on` names, so no Zusage is entered for them."""

        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            outcome = await outcome_of(enter_for_the_stand_in(database, client, now=NOW))
            stored = await database[Collection.SPIELBESTAETIGUNGEN].count_documents({"party.kind": "schiedsrichter"})

        assert (outcome, stored) == (Code.ANSETZUNG_NOT_ACTIONABLE, 0)

    async def test_it_is_refused_where_a_pass_will_ask_them_once_the_season_runs(self, mongo_replica_set_url: str):
        """`request_on` is null here too, and the route reads the season's stored state, which no fixture carries."""

        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            await database[Collection.SAISONS].replace_one({"_id": SAISON_ID}, documents.saison_document(SAISON_ID, "future"))
            outcome = await outcome_of(enter_for_the_stand_in(database, client, now=ON_THE_DAY))
            stored = await database[Collection.SPIELBESTAETIGUNGEN].count_documents({"party.kind": "schiedsrichter"})

        assert (outcome, stored) == (Code.ANSETZUNG_NOT_ACTIONABLE, 0)

    async def test_it_is_refused_where_the_referee_holds_a_row(self, mongo_replica_set_url: str):
        """Their own row is the one the league's Zusage goes on, and a second would stand beside it."""

        async with on_a_spiel(mongo_replica_set_url, rows=[schiedsrichter_row()]) as (database, client):
            outcome = await outcome_of(enter_for_the_stand_in(database, client, now=ON_THE_DAY))
            stored = await database[Collection.SPIELBESTAETIGUNGEN].count_documents({"party.kind": "schiedsrichter"})

        assert (outcome, stored) == (Code.ANSETZUNG_NOT_ACTIONABLE, 1)


# The same day an hour later: a move the save takes.
MOVED_TO = "19:30:00"


async def move_the_spiel(database: AsyncDatabase, client: AsyncMongoClient) -> None:
    await call_patch(database, client, SPIEL, await payload_for(database, SPIEL, time=MOVED_TO), confirming=[], now=NOW)


class TestTheDiscard:
    async def test_it_closes_the_decline_and_leaves_the_teams_answer_as_given(self, mongo_replica_set_url: str):
        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            await decline_as_team(database, client, holder(TEAM1, "ansprechperson"), VORSCHLAG, reason=REASON)
            declined = (await row_now(database, ROW1))["answer"]
            await discard_row(database, client, ROW1)
            owed = await database[Collection.OUTBOX].find({}, {"to": 1, "kind": 1, "reference": 1, "_id": 0}).to_list()
            row = await row_now(database, ROW1)

        assert (row["answer"], row["closed"]) == (declined, {"reason": "discarded"})
        # Owed the club in the discard's own transaction, the fixture's day being to come: every address its seats hold.
        assert sorted((mail["to"], mail["kind"], mail["reference"]["seat"]) for mail in owed) == sorted(
            (address(TEAM1, seat), "spiel_vorschlag_discarded", seat) for seat in KONTAKT_SEATS
        )

    async def test_a_save_landing_inside_the_discard_refuses_it_and_tells_the_team_nothing(self, mongo_replica_set_url: str):
        """The discard writes the fixture it judges, or the club would be told the date stands for a slot the match has left."""

        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            await decline_as_team(database, client, holder(TEAM1, "ansprechperson"), VORSCHLAG, reason=REASON)
            # Ahead of the discard's write of the fixture, the latest point a save can commit ahead of it.
            spiele = InterleavedCollection(database[Collection.SPIELE], lambda: move_the_spiel(database, client), before="update_many")
            outcome = await outcome_of(discard_row(database, client, ROW1, spiele_collection=spiele))
            told = await database[Collection.OUTBOX].count_documents({"kind": "spiel_vorschlag_discarded"})
            row = await row_now(database, ROW1)

        assert (outcome, row["closed"], told) == (Code.ANSETZUNG_NOT_ACTIONABLE, None, 0)


async def adopt(database: AsyncDatabase, client: AsyncMongoClient, row_id: ObjectId, *, today: str = TODAY, **replaced: Any) -> None:
    return await adopt_spielbestaetigung(
        spielbestaetigung_id=row_id,
        **wired(adopt_spielbestaetigung, database),
        collections=save_collections(database, **replaced),
        db=client,
        today=today,
        germany_now=MAIL_NOW,
    )


class TestTheAdoption:
    async def test_the_spiel_moves_to_the_vorschlag_and_the_row_reads_the_ansetzung_left(self, mongo_replica_set_url: str):
        """Adopted, a fixture left at the slot its club declined would ask every party about a date the league gave up."""

        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            await decline_as_team(database, client, holder(TEAM1, "ansprechperson"), VORSCHLAG, reason=REASON)
            await adopt(database, client, ROW1)
            spiel = await spiel_now(database)
            again = await outcome_of(adopt(database, client, ROW1))
            row = await row_now(database, ROW1)

        assert (spiel["date"], spiel["time"]) == VORSCHLAG
        # Left for the pass to close, which tells every party of the move alike; a second adoption finds the proposal spent.
        assert (row["closed"], again) == (None, Code.ANSETZUNG_NOT_ACTIONABLE)

    async def test_a_discard_landing_inside_the_adoption_leaves_the_spiel_where_it_stands(self, mongo_replica_set_url: str):
        """The discard anchors the fixture, or the club would be told the date stands and every party asked about the proposal's."""

        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            await decline_as_team(database, client, holder(TEAM1, "ansprechperson"), VORSCHLAG, reason=REASON)

            async def discard() -> None:
                await discard_row(database, client, ROW1)

            # After the adoption's reads and ahead of its save's write of the fixture.
            spiele = InterleavedCollection(database[Collection.SPIELE], discard, before="find_one_and_update")
            outcome = await outcome_of(adopt(database, client, ROW1, spiele_collection=spiele))
            spiel = await spiel_now(database)
            row = await row_now(database, ROW1)

        assert (outcome, row["closed"]["reason"]) == (Code.ANSETZUNG_NOT_ACTIONABLE, "discarded")
        assert (spiel["date"], spiel["time"]) != VORSCHLAG

    async def test_a_vorschlag_against_a_team_gone_by_its_day_is_refused_before_the_pass_closes_it(self, mongo_replica_set_url: str):
        """Adopted, a match against a club gone by its day would be moved, its rows read as a move."""

        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            # Ahead of an exit on the match day, so the save's own eligibility check would take the move.
            await decline_as_team(database, client, holder(TEAM1, "ansprechperson"), ("2126-05-12", "18:00:00"), reason=REASON)
            await let_the_opponent_leave_by_the_spiel_day(database, client)
            outcome = await outcome_of(adopt(database, client, ROW1))
            spiel = await spiel_now(database)

        assert (outcome, (spiel["date"], spiel["time"])) == (Code.ANSETZUNG_NOT_ACTIONABLE, (DATE, TIME))

    @pytest.mark.parametrize(
        ("since", "today", "code", "subject"),
        [
            # The proposed day passing between the club's press and the administrator's.
            pytest.param(
                None,
                "2126-05-16",
                Code.ANSETZUNG_VORSCHLAG_PAST,
                Subject(path=("vorschlag", "date"), location="body", bounds={"earliest": "2126-05-16"}),
                id="the-proposed-day-gone-by",
            ),
            # The save's own refusal of the proposed day, past the narrowed matchday's end.
            pytest.param(
                narrow_the_spieltag,
                TODAY,
                Code.SPIEL_OUTSIDE_SPIELTAG,
                Subject(path=("date",), location="body", bounds={"latest": "2126-05-14"}),
                id="the-save-refusing-the-day",
            ),
        ],
    )
    async def test_a_refused_adoption_keeps_the_path_and_bounds_its_judge_named_and_leaves_the_spiel_where_it_stands(
        self,
        mongo_replica_set_url: str,
        since: Callable[[AsyncDatabase], Awaitable[None]] | None,
        today: str,
        code: Code,
        subject: Subject,
    ):
        """The adoption posts no body, so the 409 says the proposal moved since the page was read, and the path picks the sentence."""

        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            await decline_as_team(database, client, holder(TEAM1, "ansprechperson"), VORSCHLAG, reason=REASON)
            if since is not None:
                await since(database)
            with pytest.raises(APIError) as refused:
                await adopt(database, client, ROW1, today=today)
            spiel = await spiel_now(database)

        refusal = refused.value
        assert (refusal.status_code, refusal.error_code, refusal.subject) == (HTTPStatus.CONFLICT, code, subject)
        assert (spiel["date"], spiel["time"]) == (DATE, TIME)


# The answering Ansprechperson's address, and the clock their erasure runs on.
JONAS = "jonas@example.com"
ERASED_AT = datetime(2126, 5, 1, 12, 30, tzinfo=ZoneInfo("Europe/Berlin"))


class JunctionsRunningARivalBeforeTheAnchor(InterleavedCollection):
    """The season rows the answer anchors the seat it was judged from on, a rival run once ahead of that anchor."""

    async def update_many(self, *args: Any, **kwargs: Any) -> Any:
        await self.run_the_rival()
        return await self._collection.update_many(*args, **kwargs)


class JunctionsRunningARivalBeforeTheClearing(InterleavedCollection):
    """The season rows an erasure empties its person's seats on, a rival run once ahead of the first of those writes."""

    async def find_one_and_update(self, *args: Any, **kwargs: Any) -> Any:
        await self.run_the_rival()
        return await self._collection.find_one_and_update(*args, **kwargs)


class TestAnAnswerAndItsWritersErasureCross:
    """The answer anchors the season row the erasure empties, or a reason stored under the erasure's snapshot would stand all season."""

    async def test_an_erasure_landing_inside_the_answer_leaves_it_refused_and_nothing_stored(self, mongo_replica_set_url: str):
        """The answer run again finds the person holding no seat on the row's club."""

        async with on_a_spiel(mongo_replica_set_url) as (database, client):

            async def erase_the_ansprechperson() -> None:
                await erased(database, client, JONAS, germany_now=ERASED_AT)

            junctions = JunctionsRunningARivalBeforeTheAnchor(database[Collection.SAISON_TEAMS], erase_the_ansprechperson)
            outcome = await outcome_of(
                decline_as_team(database, client, holder(TEAM1, "ansprechperson"), VORSCHLAG, reason=REASON, saison_teams_collection=junctions)
            )
            row = await row_now(database, ROW1)

        assert (outcome, row["answer"]) == (Code.ANSETZUNG_FOREIGN_ROW, None)

    async def test_an_answer_landing_inside_the_erasure_has_its_reason_taken(self, mongo_replica_set_url: str):
        """The erasure run again finds the reason the answer stored from the seat, and nulls it; the way and the seat stay."""

        async with on_a_spiel(mongo_replica_set_url) as (database, client):

            async def answer_as_the_ansprechperson() -> None:
                await decline_as_team(database, client, holder(TEAM1, "ansprechperson"), VORSCHLAG, reason=REASON)

            junctions = JunctionsRunningARivalBeforeTheClearing(database[Collection.SAISON_TEAMS], answer_as_the_ansprechperson)
            await erased(database, client, JONAS, germany_now=ERASED_AT, saison_teams_collection=junctions)

            row = await row_now(database, ROW1)

        assert (row["answer"]["kind"], row["answer"]["by"], row["answer"]["reason"]) == (
            "declined",
            {"kind": "kontakt", "seat": "ansprechperson"},
            None,
        )


class TestADiscardAndASeatHoldersErasureCross:
    """The discard anchors the season row it read the mailboxes off, or its notice would reach a person who had just erased themselves."""

    async def test_an_erasure_landing_inside_the_discard_leaves_its_mailbox_untold(self, mongo_replica_set_url: str):
        """The Ansprechperson is erased between the discard's read of the seats and its write: the discard run again mails the rest."""

        async with on_a_spiel(mongo_replica_set_url) as (database, client):
            await decline_as_team(database, client, holder(TEAM1, "stellvertretung"), VORSCHLAG, reason=REASON)

            async def erase_the_ansprechperson() -> None:
                await erased(database, client, address(TEAM1, "ansprechperson"), germany_now=ERASED_AT)

            # Ahead of the row's write rather than the anchor, so the race stands whether or not the anchor is there; the
            # erasure writes the season row and never this row, whose answer came from another seat.
            spielbestaetigungen = SpielbestaetigungenRunningARivalBeforeTheWrite(
                database[Collection.SPIELBESTAETIGUNGEN], erase_the_ansprechperson
            )
            # Not refused: the proposal still stands once the erasure has committed, so the run again closes it.
            await discard_row(database, client, ROW1, spielbestaetigungen_collection=spielbestaetigungen)
            told = await database[Collection.OUTBOX].find({"kind": "spiel_vorschlag_discarded"}, {"to": 1, "_id": 0}).to_list()
            row = await row_now(database, ROW1)

        assert row["closed"] == {"reason": "discarded"}
        assert sorted(mail["to"] for mail in told) == sorted(address(TEAM1, seat) for seat in KONTAKT_SEATS if seat != "ansprechperson")


OTTO = "otto@example.com"
# A second referee, booked nowhere, so whatever row they reach is somebody else's.
UTE = ObjectId("6890a1b2c3d4e5f607d50042")
UTE_ADDRESS = "ute@example.com"
SCHIEDSRICHTER_ROW = ObjectId("6890a1b2c3d4e5f607d50061")
NO_SUCH_ROW = ObjectId("6890a1b2c3d4e5f607d50069")
DECLINE_REASON = "An dem Abend habe ich Prüfungen"

# A knockout pair beside the fixture: the quarter-final is played and its winner not yet carried into the semi-final, so a
# resolution of the season would write the semi-final.
VIERTELFINALE = ObjectId("6890a1b2c3d4e5f607d50014")
HALBFINALE = ObjectId("6890a1b2c3d4e5f607d50015")
DUE_RESOLUTION = [
    spiel(
        VIERTELFINALE,
        spiel_nr=21,
        saison_phase="viertelfinale",
        schiedsrichter=None,
        ergebnis="2:1",
        team1={**side(TEAM1), "tore": 2},
        team2={**side(TEAM2), "tore": 1},
    ),
    spiel(
        HALBFINALE,
        spiel_nr=22,
        saison_phase="halbfinale",
        schiedsrichter=None,
        team1=None,
        team1_quelle={"type": "spiel", "spiel_nr": 21, "ausgang": "sieger"},
    ),
]


def confirmed_einwilligung() -> dict[str, Any]:
    return documents.own_einwilligung_document(text_versions=documents.SCHIEDSRICHTER_TEXT_VERSIONS, confirmed_at="2126-04-01")


def schiedsrichter_row(row_id: ObjectId = SCHIEDSRICHTER_ROW, *, schiedsrichter_id: ObjectId = SCHIEDSRICHTER, **fields: Any) -> dict[str, Any]:
    """The open, mailed row the pass minted for the fixture's referee about `spiel()`'s Ansetzung."""

    return documents.spielbestaetigung_document(
        spiel(),
        party={"kind": "schiedsrichter", "schiedsrichter_id": schiedsrichter_id},
        _id=row_id,
        deadline=DEADLINE,
        asked_at=TODAY,
        **fields,
    )


@asynccontextmanager
async def on_a_refereed_spiel(url: str, *, spiele: Sequence[dict[str, Any]] = ()) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """`on_a_spiel` with Ute confirmed and booked nowhere, and the referee's row beside the clubs'."""

    async with on_a_spiel(url, rows=[spielbestaetigung(ROW1, TEAM1), spielbestaetigung(ROW2, TEAM2), schiedsrichter_row()]) as (
        database,
        client,
    ):
        await database[Collection.SCHIEDSRICHTER].insert_one(
            documents.schiedsrichter_document(
                UTE,
                email=UTE_ADDRESS,
                name="Ute Lang",
                default_payment=20,
                einwilligung=confirmed_einwilligung(),
                schein_expires_on=SCHEIN_VALID_UNTIL,
            )
        )
        if spiele:
            await database[Collection.SPIELE].insert_many(list(spiele))

        yield database, client


async def einsatz_answer(
    database: AsyncDatabase,
    client: AsyncMongoClient,
    row_id: ObjectId = SCHIEDSRICHTER_ROW,
    *,
    answer: str = "agreed",
    reason: str | None = None,
    identifier: str = OTTO,
    **replaced: Any,
) -> None:
    await post_schiedsrichter_answer(
        spielbestaetigung_id=row_id,
        answer_data=FLSpielbestaetigungSchiedsrichterAnswerPayload.model_validate({"answer": answer, "reason": reason}),
        identifier=identifier,
        **wired(post_schiedsrichter_answer, database, **replaced),
        records=record_collections(database),
        db=client,
        germany_now=NOW,
        today=clock.german_day(NOW),
    )


async def decline_as_schiedsrichter(database: AsyncDatabase, client: AsyncMongoClient, **kwargs: Any) -> Any:
    return await einsatz_answer(database, client, answer="declined", reason=DECLINE_REASON, **kwargs)


async def spiel_now(database: AsyncDatabase, spiel_id: ObjectId = SPIEL) -> Mapping[str, Any]:
    return await the_row(database, Collection.SPIELE, {"_id": spiel_id})


class TestASchiedsrichtersDeclineReturnsTheSpiel:
    async def test_the_slot_alone_empties_and_the_saison_is_resolved_by_nobody(self, mongo_replica_set_url: str):
        """The semi-final's due winner is the case: a decline running the season's resolution would write it."""

        async with on_a_refereed_spiel(mongo_replica_set_url, spiele=DUE_RESOLUTION) as (database, client):
            before = await spiel_now(database)
            await decline_as_schiedsrichter(database, client)
            after, halbfinale = await spiel_now(database), await spiel_now(database, HALBFINALE)

            # The premise: the resolution is due, so a decline that ran it would have filled the semi-final.
            async def resolve(session: Any) -> Any:
                rules = FLSaisonRules.model_validate(documents.rules_document())
                return await advance_bracket_winners(database[Collection.SPIELE], database[Collection.TEAMS], SAISON_ID, rules, session)

            async with client.start_session() as session:
                await session.with_transaction(resolve)

            resolved = await spiel_now(database, HALBFINALE)
            row = await row_now(database, SCHIEDSRICHTER_ROW)
            acts = await acts_of(database)

        assert acts == [("spielbestaetigung.answered", "schiedsrichter", None, SCHIEDSRICHTER_ROW)]
        # Seeded without a version, so the one write leaves it at 1.
        assert after == {**before, "schiedsrichter": None, "version": 1}
        assert halbfinale["team1"] is None and resolved["team1"]["team_id"] == TEAM1
        assert row["answer"] == {
            "kind": "declined",
            "at": TODAY,
            "by": {"kind": "schiedsrichter"},
            "vorschlag": None,
            "reason": DECLINE_REASON,
        }
        assert row["closed"] == {"reason": "schiedsrichter_declined"}

    async def test_booking_the_same_schiedsrichter_again_leaves_them_unheld(self, mongo_replica_set_url: str):
        """Held, the declined row would keep the next pass from asking them about the booking at all."""

        async with on_a_refereed_spiel(mongo_replica_set_url) as (database, client):
            await decline_as_schiedsrichter(database, client)
            await database[Collection.SPIELE].update_one(
                {"_id": SPIEL}, {"$set": {"schiedsrichter": {"schiedsrichter_id": SCHIEDSRICHTER, "payment": 20}}}
            )

            held = await database[Collection.SPIELBESTAETIGUNGEN].count_documents(
                {**build_held_filter(saison_id=SAISON_ID, spiel_ids=[SPIEL]), "party.kind": "schiedsrichter"}
            )

        assert held == 0


async def book_ute(database: AsyncDatabase) -> None:
    await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"schiedsrichter": {"schiedsrichter_id": UTE, "payment": 20}}})


class TestASchiedsrichtersAnswerAndASpielSaveCrossing:
    """The acceptance anchors the fixture it judged, so a write to the fixture landing inside it conflicts with it."""

    async def test_a_reassignment_inside_the_acceptance_refuses_it(self, mongo_replica_set_url: str):
        async with on_a_refereed_spiel(mongo_replica_set_url) as (database, client):
            spielbestaetigungen = SpielbestaetigungenRunningARivalBeforeTheWrite(
                database[Collection.SPIELBESTAETIGUNGEN], lambda: book_ute(database)
            )
            outcome = await outcome_of(einsatz_answer(database, client, spielbestaetigungen_collection=spielbestaetigungen))
            row = await row_now(database, SCHIEDSRICHTER_ROW)

        assert (outcome, row["answer"]) == (Code.ANSETZUNG_UNANSWERABLE, None)


class TestASaveFromAnEditorOpenedBeforeTheDecline:
    """The decline raises the fixture's version, so a wholesale save from before it never books a decliner again unasked."""

    async def test_a_save_keeping_the_schiedsrichter_who_declined_is_refused(self, mongo_replica_set_url: str):
        async with on_a_refereed_spiel(mongo_replica_set_url) as (database, client):
            # Built off the fixture as the editor loaded it, ahead of the decline.
            from_the_editor = await payload_for(database, SPIEL, spielort={"spielort_id": SPIELORT, "mietpreis": 45})
            await decline_as_schiedsrichter(database, client)
            outcome = await outcome_of(call_patch(database, client, SPIEL, from_the_editor, confirming=[], now=NOW))
            stored = await spiel_now(database)

        assert (outcome, stored["schiedsrichter"], stored["spielort"]["mietpreis"]) == (Code.VERSION_STALE, None, 40)


class TestARowAnswersOnlyToItsOwnSchiedsrichter:
    """Holding the referee Funktion, and answering a row it does not name."""

    @pytest.mark.parametrize(
        ("identifier", "row_id"),
        [
            pytest.param(UTE_ADDRESS, SCHIEDSRICHTER_ROW, id="another referee's row"),
            pytest.param(OTTO, ROW1, id="a club's row"),
        ],
    )
    async def test_a_row_naming_none_of_the_addresss_records_is_refused(self, mongo_replica_set_url: str, identifier: str, row_id: ObjectId):
        """Every row compared whole, the one the press named among them: watching one row alone would miss a write to another."""

        async with on_a_refereed_spiel(mongo_replica_set_url) as (database, client):
            spielbestaetigungen = database[Collection.SPIELBESTAETIGUNGEN]
            before = await spielbestaetigungen.find().sort("_id", 1).to_list(length=None)
            outcome = await outcome_of(einsatz_answer(database, client, row_id, identifier=identifier))
            after = await spielbestaetigungen.find().sort("_id", 1).to_list(length=None)

        assert (outcome, after == before) == (Code.ANSETZUNG_FOREIGN_ROW, True)

    async def test_a_row_of_a_saison_ended_since_is_refused_as_none_of_theirs(self, mongo_replica_set_url: str):
        """The panel lists the active seasons' rows alone: answered, a decline would empty a slot of the archive."""

        async with on_a_refereed_spiel(mongo_replica_set_url) as (database, client):
            await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"status": "past"}})
            outcome = await outcome_of(decline_as_schiedsrichter(database, client))
            row = await row_now(database, SCHIEDSRICHTER_ROW)
            stored = await spiel_now(database)

        assert (outcome, row["answer"], stored["schiedsrichter"] is not None) == (Code.ANSETZUNG_FOREIGN_ROW, None, True)


class TestARowAnswersOnlyToItsOwnTeamsSeats:
    """One answer whether the id names no row or a row the signed-in person holds no seat on."""

    @pytest.mark.parametrize(
        ("who", "row_id", "unconfirmed"),
        [
            pytest.param(holder(TEAM2, "ansprechperson"), ROW1, False, id="the other club's row"),
            pytest.param(holder(TEAM1, "ansprechperson"), NO_SUCH_ROW, False, id="an id naming no row"),
            pytest.param(holder(TEAM1, "ansprechperson"), SCHIEDSRICHTER_ROW, False, id="the referee's row"),
            pytest.param(holder(TEAM1, "ansprechperson"), ROW1, True, id="their own club's row from a seat they never confirmed"),
        ],
    )
    async def test_a_row_of_no_seat_the_person_holds_is_refused_and_nothing_written(
        self, mongo_replica_set_url: str, who: tuple[ObjectId, str], row_id: ObjectId, unconfirmed: bool
    ):
        rows = [spielbestaetigung(ROW1, TEAM1), spielbestaetigung(ROW2, TEAM2), schiedsrichter_row()]

        async with on_a_spiel(mongo_replica_set_url, rows=rows) as (database, client):
            if unconfirmed:
                await database[Collection.SAISON_TEAMS].update_one(
                    {"team_id": TEAM1}, {"$set": {"kontakte.ansprechperson.einwilligung.confirmed_at": None}}
                )
            spielbestaetigungen = database[Collection.SPIELBESTAETIGUNGEN]
            before = await spielbestaetigungen.find().sort("_id", 1).to_list(length=None)
            outcome = await outcome_of(press_answer(database, client, who, row_id=row_id))
            after = await spielbestaetigungen.find().sort("_id", 1).to_list(length=None)

        assert (outcome, after == before) == (Code.ANSETZUNG_FOREIGN_ROW, True)
