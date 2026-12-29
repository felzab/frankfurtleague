from collections import Counter
from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any, Literal
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.saisons.admin_router import swap_gruppen
from app.api.saisons.schemas import FLSwapGruppenPayload
from app.api.spielbestaetigungen.person_router import post_schiedsrichter_answer, post_team_answer
from app.api.spielbestaetigungen.schemas import (
    FLSpielbestaetigungAppointment,
    FLSpielbestaetigungSchiedsrichterAnswerPayload,
    FLSpielbestaetigungSweepResponse,
    FLSpielbestaetigungTeamAnswerPayload,
)
from app.api.spielbestaetigungen.services import (
    ansetzung_values_of,
    build_holding_filter,
    compose_ansetzung,
    compose_answer_update,
    compose_closing_update,
)
from app.api.spiele.schemas import FLPatchSpielDataResponse
from app.api.spiele.services import ANSETZUNG_CONFIRMED, build_spiele_pipeline
from app.core.clock import days_after
from app.core.codes import Code
from app.core.collections import Collection
from app.shared.schemas.bounds import SPIELBESTAETIGUNG_DEADLINE_DAYS
from app.shared.schemas.literals import KONTAKT_SEATS
from tests import documents
from tests.database import a_clean_database
from tests.documents import kontaktperson_document
from tests.erasure import erased
from tests.handles import wired
from tests.isolation import COMMITTED, InterleavedCollection, Rival, RowsThenTheRival, outcome_of
from tests.outbox import drained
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
    OTHER_SCHIEDSRICHTER_EMAIL,
    PAST_SAISON_ID,
    SAISON_ID,
    SCHIEDSRICHTER,
    SCHIEDSRICHTER_EMAIL,
    SEATS,
    SPIEL,
    TODAY,
    Pass,
    SchiedsrichterNotice,
    TeamNotice,
    a_pass,
    a_spiel,
    address,
    booked,
    clock_of,
    handed_out,
    junction,
    kontakte,
    rows,
    seated,
    side,
    sweep,
    the_league,
)
from tests.team_writes import record_the_austritt, replace_the_team
from tests.worker import worker_database

from .address_change_harness import answer as press_the_change_link
from .address_change_harness import start as start_an_address_change

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_spielbestaetigung_sweep_test")


YESTERDAY = "2126-03-31"

OTHER_SPIEL = ObjectId("6890a1b2c3d4e5f6077500d2")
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
            await sweep(database, client)

            asked = sorted((row["saison_id"], str(row["spiel_id"]), row["party"]["kind"]) for row in await rows(database))

        assert asked == [
            (SAISON_ID, str(SPIEL), "schiedsrichter"),
            (SAISON_ID, str(SPIEL), "team"),
            (SAISON_ID, str(SPIEL), "team"),
            (SAISON_ID, str(TODAYS_SPIEL), "schiedsrichter"),
        ]

    async def test_the_same_pass_twice_owes_each_mail_once(self, mongo_replica_set_url: str):
        """The rows the first pass stamped in the transaction owing their mails are what the second finds asked."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            first = await sweep(database, client)
            second = await sweep(database, client)
            owed = await database[Collection.OUTBOX].find({}, {"to": 1, "kind": 1, "_id": 0}).to_list()

            stored = await rows(database)

        assert (len(first.requests), len(first.einteilungen), second.answer.mails) == (2, 1, 0)
        # One row per recipient: each seat's confirmed holder asked, and the referee told.
        assert sorted((mail["kind"], mail["to"]) for mail in owed) == sorted(
            [
                ("spiel_einteilung", SCHIEDSRICHTER_EMAIL),
                *[("spiel_request", address(team_id, seat)) for team_id in (ALPHA, BETA) for seat in KONTAKT_SEATS],
            ]
        )
        assert {row["asked_at"] for row in stored} == {TODAY}


class TestTheRequestStatesItsKostenanteil:
    async def test_each_half_and_the_due_day_reach_both_teams(self, mongo_replica_set_url: str):
        """At short notice, so the due day is not the answer's deadline: swapped, every team pays the wrong figure or by the wrong day."""

        soon = a_spiel(SPIEL, 1, days_after(day=TODAY, days=6))
        async with on_a_league(mongo_replica_set_url, spiele=[soon]) as (database, client):
            asked = await sweep(database, client)

        assert [request.kostenanteil for request in asked.requests] == [(40.0, 10.0, days_after(day=TODAY, days=2))] * 2


class TestTheWindow:
    """A request answers at most its answer window, so a fixture is asked once its deadline is that window away and not before."""

    async def test_a_spiel_twenty_one_days_out_is_asked_and_twenty_two_is_not(self, mongo_replica_set_url: str):
        spiele = [a_spiel(SPIEL, 1, days_after(day=TODAY, days=21)), a_spiel(OTHER_SPIEL, 2, days_after(day=TODAY, days=22))]

        async with on_a_league(mongo_replica_set_url, spiele=spiele) as (database, client):
            await sweep(database, client)
            stored = await rows(database)

        assert {row["spiel_id"] for row in stored} == {SPIEL}
        assert {row["deadline"] for row in stored} == {days_after(day=TODAY, days=14)}


def answered(answer: Literal["agreed", "declined"]) -> dict[str, Any]:
    """A seat's answer as its press stores it, a decline proposing the day after."""

    return compose_answer_update(
        answer=answer,
        seat="ansprechperson",
        vorschlag=FLSpielbestaetigungAppointment(date=days_after(day=NEXT_WEEK, days=1), time="18:00:00") if answer == "declined" else None,
        reason="Klassenfahrt" if answer == "declined" else None,
        today=TODAY,
    )


async def discard(database: AsyncDatabase, team_id: ObjectId) -> None:
    """The discard's write as it closes the declining club's own row, its decline standing."""

    declined = {"$set": {**answered("declined")["$set"], **compose_closing_update(reason="discarded")["$set"]}}
    await database[Collection.SPIELBESTAETIGUNGEN].update_one({"party.team_id": team_id}, declined)


async def verdict(database: AsyncDatabase) -> bool | None:
    cursor = await database[Collection.SPIELE].aggregate(build_spiele_pipeline(db_filter={"_id": SPIEL}))
    (document,) = await cursor.to_list()

    return document[ANSETZUNG_CONFIRMED]


async def alphas_discard_beside_betas_agreement(database: AsyncDatabase, client: AsyncMongoClient) -> ObjectId:
    """Every row asked and mailed, so a notice the close owed would be answered; the discarded row's id."""

    await sweep(database, client)
    await discard(database, ALPHA)
    await database[Collection.SPIELBESTAETIGUNGEN].update_one({"party.team_id": BETA}, answered("agreed"))

    return row_of(await rows(database), team_id=ALPHA)["_id"]


class TestADiscardedDeclineIsNotAskedAgain:
    """A club declines once per Ansetzung, so the decline the administrator discarded is its answer."""

    async def test_the_declining_team_is_asked_nothing_until_the_spiel_moves(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await sweep(database, client)
            await discard(database, BETA)
            discarded = await sweep(database, client)
            await move(database, client, SPIEL, time="19:00:00")
            moved = await sweep(database, client)

        left = {"team1": "Alpha", "team2": "Beta", "date": NEXT_WEEK, "time": "18:00:00"}
        assert (discarded.requests, discarded.einteilungen) == ([], [])
        # Beta too is asked naming the slot left: its discard told it that slot stands, and a request naming none would
        # leave that slot standing beside the new one.
        assert sorted((request.side, request.moved_from) for request in moved.requests) == [("team1", left), ("team2", left)]

    async def test_a_spiel_whose_every_row_is_a_discard_is_asked_at_once_about_a_move_past_the_window(self, mongo_replica_set_url: str):
        """No referee booked, so left to the window both discards would keep the slot they were told stands for months."""

        moved_to = days_after(day=TODAY, days=60)

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK, schiedsrichter=None)]) as (database, client):
            await sweep(database, client)
            await discard(database, ALPHA)
            await discard(database, BETA)
            await move(database, client, SPIEL, date=moved_to)

            moved = await sweep(database, client)

        left = {"team1": "Alpha", "team2": "Beta", "date": NEXT_WEEK, "time": "18:00:00"}
        assert sorted((request.side, request.ansetzung.date, request.moved_from) for request in moved.requests) == [
            ("team1", moved_to, left),
            ("team2", moved_to, left),
        ]
        assert moved.new_ansetzungen == []

    async def test_a_move_onto_today_ends_the_discard_tells_each_team_and_asks_the_referee(self, mongo_replica_set_url: str):
        """No team is asked about a match on its own day, so the close's notice is its last mail about it, the discarding team's too."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await sweep(database, client)
            await discard(database, BETA)
            await move(database, client, SPIEL, date=TODAY)

            told, discarded = await sweep(database, client), row_of(await rows(database), team_id=BETA)

        today = {"team1": "Alpha", "team2": "Beta", "date": TODAY, "time": "18:00:00", "spielort": "Sportpark"}
        assert (told.closed, told.requests, told.schiedsrichter_new_ansetzungen) == (3, [], [])
        # Alpha's row unanswered, Beta's the discard: each club told of the slot it was asked about.
        assert sorted(
            (sorted(r.address for r in notice.recipients), notice.old.date, notice.moved_to, notice.stays) for notice in told.new_ansetzungen
        ) == [(sorted(address(team_id, seat) for seat in KONTAKT_SEATS), NEXT_WEEK, today, True) for team_id in (ALPHA, BETA)]
        left = {"team1": "Alpha", "team2": "Beta", "date": NEXT_WEEK, "time": "18:00:00"}
        assert [einteilung.moved_from for einteilung in told.einteilungen] == [left]
        assert discarded["closed"] == {"reason": "ansetzung_changed", "discarded": True, "matched": False}

    async def test_moved_away_and_back_it_is_asked_again_as_an_agreeing_team_is(self, mongo_replica_set_url: str):
        """A move ends every answer, the discard too, so back on its slot the club is asked afresh, the move named in its request."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await sweep(database, client)
            await discard(database, BETA)
            await move(database, client, SPIEL, time="19:00:00")
            await sweep(database, client)
            await move(database, client, SPIEL, time="18:00:00")

            back = await sweep(database, client)

        left = {"team1": "Alpha", "team2": "Beta", "date": NEXT_WEEK, "time": "19:00:00"}
        assert back.new_ansetzungen == []
        assert sorted((request.side, request.ansetzung.time, request.moved_from) for request in back.requests) == [
            ("team1", "18:00:00", left),
            ("team2", "18:00:00", left),
        ]

    @pytest.mark.parametrize(
        "moved",
        [
            pytest.param({"date": days_after(day=NEXT_WEEK, days=-2)}, id="to an earlier day"),
            pytest.param({"time": "17:00:00"}, id="to an earlier hour of the day"),
        ],
    )
    async def test_an_asked_move_is_told_once_in_its_request_and_never_again_on_the_new_day(
        self, mongo_replica_set_url: str, moved: dict[str, Any]
    ):
        """The request names the slot left; a second notice on the match day would tell a move the club may have agreed to."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await sweep(database, client)
            await discard(database, BETA)
            await move(database, client, SPIEL, **moved)
            asked = await sweep(database, client)
            spiel = await database[Collection.SPIELE].find_one({"_id": SPIEL})
            assert spiel is not None
            # The discard, the first of Beta's rows, ended by the mint asking Beta about the new slot.
            ended = (await rows(database, **{"party.team_id": BETA}))[0]["closed"]

            on_its_day = await sweep(database, client, today=spiel["date"])

        left = {"team1": "Alpha", "team2": "Beta", "date": NEXT_WEEK, "time": "18:00:00"}
        assert [
            (request.side, request.moved_from, sorted(recipient.address for recipient in request.recipients)) for request in asked.requests
        ] == [
            ("team1", left, sorted(address(ALPHA, seat) for seat in KONTAKT_SEATS)),
            ("team2", left, sorted(address(BETA, seat) for seat in KONTAKT_SEATS)),
        ]
        assert (asked.new_ansetzungen, on_its_day.new_ansetzungen) == ([], [])
        assert ended == {"reason": "ansetzung_changed", "discarded": True}

    @pytest.mark.parametrize(
        "change",
        [
            pytest.param("onto today", id="moved onto today"),
            pytest.param("called off", id="called off"),
            pytest.param("taken off", id="its club taken off"),
        ],
    )
    async def test_a_change_after_an_asked_move_tells_the_discarded_team_once(self, mongo_replica_set_url: str, change: str):
        """Asked about the move, the club holds one question about the fixture, so the next change tells it once and names it once."""

        async with on_a_league(
            mongo_replica_set_url,
            spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)],
            junctions=[junction(ALPHA), junction(BETA), documents.saison_team_document(SAISON_ID, GAMMA, *NAMES[GAMMA])],
        ) as (database, client):
            await sweep(database, client)
            await discard(database, BETA)
            await move(database, client, SPIEL, time="19:00:00")
            await sweep(database, client)
            if change == "onto today":
                await move(database, client, SPIEL, date=TODAY)
            elif change == "called off":
                await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"sonderereignis": "ausgefallen"}})
            else:
                # The bracket's own write, which re-fields a side and touches no season row.
                await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"team2": side(GAMMA)}})

            told = await sweep(database, client)

        notices = [*told.new_ansetzungen, *told.spiel_cancelled]
        betas = [notice for notice in notices if {recipient.address for recipient in notice.recipients} & {address(BETA, "trainer")}]
        assert [(notice.old.time, sorted(recipient.address for recipient in notice.recipients)) for notice in betas] == [
            ("19:00:00", sorted(address(BETA, seat) for seat in KONTAKT_SEATS))
        ]


AUSTRITT_ON_THE_DAY = {"austritt": {"type": "rueckzug", "reason": "Schulwechsel", "date": NEXT_WEEK}}


class TestASchiedsrichterHoldsOneQuestionAcrossAMoveAndBack:
    async def test_each_pass_leaves_the_schiedsrichter_one_row_about_the_slot_held_and_tells_each_move(self, mongo_replica_set_url: str):
        """The mint tells a referee of a move only in the Einteilung asking the new slot, so no row of theirs stands about a slot left."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            seen: list[tuple[list[tuple[Any, ...]], tuple[Any, ...], list[bool]]] = []
            for time in (None, "19:00:00", "18:00:00"):
                if time is not None:
                    await move(database, client, SPIEL, time=time)
                passed = await sweep(database, client)
                spiel = await database[Collection.SPIELE].find_one({"_id": SPIEL})
                assert spiel is not None
                held = await rows(database, spiel_id=SPIEL, **{"party.kind": "schiedsrichter"}, **build_holding_filter())
                seen.append(
                    (
                        [ansetzung_values_of(row["ansetzung"]) for row in held],
                        ansetzung_values_of(compose_ansetzung(spiel)),
                        [einteilung.moved_from is not None for einteilung in passed.einteilungen],
                    )
                )

        assert [held for held, _, _ in seen] == [[current] for _, current, _ in seen]
        # Asked first, then told of each move in the Einteilung asking the slot it moved to.
        assert [told for _, _, told in seen] == [[False], [True], [True]]


class TestADiscardEndsWhereAnAgreementBesideItEnds:
    """The public verdict counts a discard as its club's agreement only while an agreement would count."""

    @pytest.mark.parametrize(
        ("saison_team", "spiel", "reason"),
        [
            pytest.param(AUSTRITT_ON_THE_DAY, {}, "austritt", id="the agreeing club gone by the day"),
            pytest.param({}, {"sonderereignis": "ausgefallen"}, "cancelled", id="called off"),
        ],
    )
    async def test_the_pass_closing_the_agreement_ends_the_discard_and_tells_what_its_closing_owes(
        self, mongo_replica_set_url: str, saison_team: dict[str, Any], spiel: dict[str, Any], reason: str
    ):
        """Kept, the discard alone would read the fixture provisional where two agreements read null; ended, it owes what its closing owes."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            discarded = await alphas_discard_beside_betas_agreement(database, client)
            if saison_team:
                await database[Collection.SAISON_TEAMS].update_one({"team_id": BETA, "saison_id": SAISON_ID}, {"$set": saison_team})
            if spiel:
                await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": spiel})
            before = await verdict(database)
            answer = await sweep(database, client)

            after, stored = await verdict(database), await rows(database)

        assert (before, after) == (True, None)
        # Both clubs' rows and the referee's, the discard among them.
        assert (len(stored), {row["closed"]["reason"] for row in stored}) == (3, {reason})
        # The referee's notice among them: a club's ended discard is neither a move nor a referee change.
        assert (answer.new_ansetzungen, answer.schiedsrichter_new_ansetzungen) == ([], [])
        # An exit lifts the booked referee's Einteilung, and owes neither club a thing here: the opponents heard at its write.
        assert [notice.address for notice in answer.schiedsrichter_switched] == ([SCHIEDSRICHTER_EMAIL] if reason == "austritt" else [])
        told = {notice.spielbestaetigung_id for notice in [*answer.spiel_cancelled, *answer.schiedsrichter_spiel_cancelled]}
        # By row, the discarded club's named: the call-off's notices go to every party it closed a mailed row of.
        assert told == ({row["_id"] for row in stored} if reason == "cancelled" else set())
        assert (discarded in told) is (reason == "cancelled")


class TestTheCloseEndingARowStoresWhetherItAnsweredTheSpiel:
    """What the close stores for a closed row's state to be read by."""

    @pytest.mark.parametrize(
        ("change", "team_id", "closed"),
        [
            pytest.param({}, ALPHA, {"reason": "spiel_past", "discarded": True, "matched": True}, id="a discard ended at its slot"),
            # A move onto a slot gone by, which nobody is asked about, ends it about the slot the fixture left.
            pytest.param(
                {"time": "19:00:00"}, ALPHA, {"reason": "ansetzung_changed", "discarded": True, "matched": False}, id="a discard the match left"
            ),
            # The result entered with the kick-off corrected, ahead of the pass: the agreement was to the match played.
            pytest.param(
                {"time": "18:30:00", "team1.tore": 2, "team2.tore": 1, "ergebnis": "2:1"},
                BETA,
                {"reason": "spiel_decided", "matched": True},
                id="an agreement retimed as it is decided",
            ),
            # And the discard beside it, judged as the agreement is: no discard outlives a move to differ from it.
            pytest.param(
                {"time": "18:30:00", "team1.tore": 2, "team2.tore": 1, "ergebnis": "2:1"},
                ALPHA,
                {"reason": "spiel_decided", "discarded": True, "matched": True},
                id="a discard retimed as it is decided",
            ),
        ],
    )
    async def test_the_pass_after_the_day_stores_the_mark_and_the_judgement(
        self, mongo_replica_set_url: str, change: dict[str, Any], team_id: ObjectId, closed: dict[str, Any]
    ):
        """The end keeps the discard's mark, and the judgement is stored once, so a kick-off corrected later turns no answer invalid."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await alphas_discard_beside_betas_agreement(database, client)
            if change:
                await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": change})
            await sweep(database, client, today=days_after(day=NEXT_WEEK, days=1))

            stored = row_of(await rows(database), team_id=team_id)

        assert stored["closed"] == closed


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
        assert second.closed == 3
        # The request about the new slot is the one mail telling each party of the move: no notice beside it.
        left = {"team1": "Alpha", "team2": "Beta", "date": NEXT_WEEK, "time": "18:00:00"}
        assert (second.new_ansetzungen, second.schiedsrichter_new_ansetzungen) == ([], [])
        assert sorted((request.side, request.moved_from, request.ansetzung.time) for request in second.requests) == [
            ("team1", left, "19:00:00"),
            ("team2", left, "19:00:00"),
        ]
        assert [(einteilung.address, einteilung.moved_from) for einteilung in second.einteilungen] == [(SCHIEDSRICHTER_EMAIL, left)]
        alpha_request = next(request for request in second.requests if request.side == "team1")
        assert sorted(recipient.address for recipient in alpha_request.recipients) == sorted(address(ALPHA, seat) for seat in KONTAKT_SEATS)

    async def test_a_team_never_asked_about_the_slot_left_is_asked_naming_none(self, mongo_replica_set_url: str):
        """A club first mailed after the move was asked nothing before, so its request names no slot left and speaks of no payment made."""

        unconfirmed = {**{seat: kontaktperson_document(first_name) for seat, first_name in SEATS[ALPHA].items()}, "trainer_is_also": None}

        async with on_a_league(
            mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)], junctions=[junction(ALPHA, kontakte=unconfirmed), junction(BETA)]
        ) as (database, client):
            await sweep(database, client)
            await database[Collection.SAISON_TEAMS].update_one(
                {"team_id": ALPHA, "saison_id": SAISON_ID}, {"$set": {"kontakte.ansprechperson": seated("Anwen")}}
            )
            await move(database, client, SPIEL, time="19:00:00")

            second = await sweep(database, client)

        left = {"team1": "Alpha", "team2": "Beta", "date": NEXT_WEEK, "time": "18:00:00"}
        assert sorted((request.side, request.moved_from, request.asked_again) for request in second.requests) == [
            ("team1", None, False),
            ("team2", left, True),
        ]


class TestAMovePastTheWindowIsAskedAtOnce:
    """Left to the window, a party told only of the move hears of no later move, call-off or exit until the window reaches it."""

    MOVED_TO = days_after(day=TODAY, days=60)

    async def asked_then_moved_out(self, database: AsyncDatabase, client: AsyncMongoClient) -> Pass:
        await sweep(database, client)
        await move(database, client, SPIEL, date=self.MOVED_TO)

        return await sweep(database, client)

    async def test_the_parties_asked_are_asked_about_the_new_slot_in_the_pass_after_the_move(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            moved, stored = await self.asked_then_moved_out(database, client), await rows(database)

        left = {"team1": "Alpha", "team2": "Beta", "date": NEXT_WEEK, "time": "18:00:00"}
        assert Counter((row["closed"] or {}).get("reason") for row in stored) == {"ansetzung_changed": 3, None: 3}
        standing = [row for row in stored if row["closed"] is None]
        assert {(row["ansetzung"]["date"], row["asked_at"]) for row in standing} == {(self.MOVED_TO, TODAY)}
        assert {row["deadline"] for row in standing if row["party"]["kind"] == "team"} == {
            days_after(day=self.MOVED_TO, days=-SPIELBESTAETIGUNG_DEADLINE_DAYS)
        }
        # The request and the Einteilung are the mails telling of the move: no notice beside them.
        assert (moved.new_ansetzungen, moved.schiedsrichter_new_ansetzungen) == ([], [])
        assert sorted((request.side, request.moved_from) for request in moved.requests) == [("team1", left), ("team2", left)]
        assert [(einteilung.address, einteilung.moved_from) for einteilung in moved.einteilungen] == [(SCHIEDSRICHTER_EMAIL, left)]

    async def test_a_team_leaving_after_it_lifts_the_schiedsrichters_einteilung(self, mongo_replica_set_url: str):
        """The referee keeps the new day free only while a row of theirs stands open to be told it no longer holds."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await self.asked_then_moved_out(database, client)
            await database[Collection.SAISON_TEAMS].update_one(
                {"team_id": BETA, "saison_id": SAISON_ID},
                {"$set": {"austritt": {"type": "rueckzug", "reason": "Schulwechsel", "date": TODAY}}},
            )

            left = await sweep(database, client)

        assert [(notice.address, notice.old.date) for notice in left.schiedsrichter_switched] == [(SCHIEDSRICHTER_EMAIL, self.MOVED_TO)]

    async def test_a_slot_left_with_no_hour_tells_every_party_still_on_it_of_the_move(self, mongo_replica_set_url: str):
        """Its notice names no new slot, so only `stays` tells a party still on the fixture from one the move took off it."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await sweep(database, client)
            await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"time": None}})

            told = await sweep(database, client)

        assert [(notice.moved_to, notice.stays) for notice in told.new_ansetzungen] == [(None, True), (None, True)]
        assert [(notice.moved_to, notice.stays) for notice in told.schiedsrichter_new_ansetzungen] == [(None, True)]


class TestASchiedsrichterChangeClosesTheirRowAlone:
    async def test_the_new_schiedsrichter_is_asked_and_the_old_one_told_though_they_accepted(self, mongo_replica_set_url: str):
        """The close shuts the old referee's row answered or not: their acceptance is no reason to tell them nothing."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await sweep(database, client)
            await as_the_schiedsrichter(database, client, "agreed")
            await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"schiedsrichter": booked(OTHER_SCHIEDSRICHTER)}})
            second, stored = await sweep(database, client), await rows(database)

        old = row_of(stored, schiedsrichter_id=SCHIEDSRICHTER)
        assert old["closed"]["reason"] == "schiedsrichter_switched"
        assert [einteilung.address for einteilung in second.einteilungen] == [OTHER_SCHIEDSRICHTER_EMAIL]
        # The referee taken off is told so at their own address, about the slot they were booked for.
        assert [(notice.spielbestaetigung_id, notice.address, notice.old.date) for notice in second.schiedsrichter_switched] == [
            (old["_id"], SCHIEDSRICHTER_EMAIL, NEXT_WEEK)
        ]
        assert (second.schiedsrichter_new_ansetzungen, second.requests, second.closed) == ([], [], 1)


class TestAReplacedTeamsRowsClose:
    """The club leaving takes its season row along, so a notice naming it off that row would hold every mailed row open for good."""

    async def test_the_opponent_and_the_schiedsrichter_are_told_and_every_row_closes(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await sweep(database, client)
            # A replacement runs only before the season's start, so it starts the day after `TODAY`.
            await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"start_date": "2126-04-02"}})
            await replace_the_team(database, team_id=ALPHA, saison_id=SAISON_ID, incoming_team_id=GAMMA, today=TODAY)
            second, stored = await sweep(database, client), await rows(database)

        assert second.closed == 3
        assert Counter(row["closed"]["reason"] for row in stored if row["closed"] is not None) == {"ansetzung_changed": 3}
        # The leaving club's people left with its row, so its own row closes telling nobody; the opponent and the referee,
        # still the fixture's, are told by the request and the Einteilung about the new Ansetzung.
        left = {"team1": "Gamma", "team2": "Beta", "date": NEXT_WEEK, "time": "18:00:00"}
        assert (second.new_ansetzungen, second.schiedsrichter_new_ansetzungen) == ([], [])
        assert [(request.team, request.moved_from) for request in second.requests if request.team == "Beta"] == [("Beta", left)]
        assert [(einteilung.address, einteilung.moved_from) for einteilung in second.einteilungen] == [(SCHIEDSRICHTER_EMAIL, left)]


class TestASideReFieldedNamesThePaarungEachPartyWasAskedAbout:
    """A knockout correction re-fields a side, the club taken off keeping its season row: no party was asked about the new pairing."""

    async def test_the_team_taken_off_and_the_parties_still_on_it_are_told_of_the_slot_they_were_asked_about(self, mongo_replica_set_url: str):
        async with on_a_league(
            mongo_replica_set_url,
            spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)],
            junctions=[junction(ALPHA), junction(BETA), documents.saison_team_document(SAISON_ID, GAMMA, *NAMES[GAMMA])],
        ) as (database, client):
            await sweep(database, client)
            # The bracket's own write, which re-fields a side and touches no season row.
            await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"team1": side(GAMMA)}})

            second = await sweep(database, client)

        left = {"team1": "Alpha", "team2": "Beta", "date": NEXT_WEEK, "time": "18:00:00"}
        # Alpha, off the fixture, is told the request it was sent no longer stands, about the pairing it was sent: told it
        # stays, it would read that the match it no longer plays moved.
        assert [
            ((notice.team1_name, notice.team2_name), notice.moved_to, notice.stays, sorted(r.address for r in notice.recipients))
            for notice in second.new_ansetzungen
        ] == [(("Alpha", "Beta"), None, False, sorted(address(ALPHA, seat) for seat in KONTAKT_SEATS))]
        assert [(request.team, request.moved_from) for request in second.requests] == [("Beta", left)]
        assert [(einteilung.address, einteilung.moved_from) for einteilung in second.einteilungen] == [(SCHIEDSRICHTER_EMAIL, left)]


class TestASideReFieldedWithADepartedTeamIsToldAtOnce:
    """No request can ask about a pairing fielding a club out by the fixture's day, so the close tells of it at once."""

    async def test_every_row_closes_and_each_party_is_told(self, mongo_replica_set_url: str):
        async with on_a_league(
            mongo_replica_set_url,
            spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)],
            junctions=[junction(ALPHA), junction(BETA), documents.saison_team_document(SAISON_ID, GAMMA, *NAMES[GAMMA], **AUSTRITT_ON_THE_DAY)],
        ) as (database, client):
            await sweep(database, client)
            await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"team1": side(GAMMA)}})

            second, stored = await sweep(database, client), await rows(database)

        assert Counter(row["closed"]["reason"] for row in stored if row["closed"] is not None) == {"ansetzung_changed": 3}
        # Alpha, off the fixture, is told it no longer plays; Beta and the referee that the match they are still on changed.
        assert Counter(notice.stays for notice in second.new_ansetzungen) == Counter([False, True])
        assert [notice.stays for notice in second.schiedsrichter_new_ansetzungen] == [True]
        assert (second.requests, second.einteilungen) == ([], [])


ACHTELFINALE = ObjectId("6890a1b2c3d4e5f6077500d7")
ACHTELFINALE_SPIELTAG = ObjectId("6890a1b2c3d4e5f6077500a4")


class TestASideEmptiedIsToldAtOnce:
    """A correction upstream empties a knockout side, and no request can ask about a pairing missing a club."""

    async def test_the_club_taken_off_and_the_parties_still_on_it_are_told(self, mongo_replica_set_url: str):
        """The club whose place the correction empties would prepare for a match it no longer plays."""

        played = documents.spiel_document(
            spiel_id=ACHTELFINALE,
            saison_id=SAISON_ID,
            spiel_nr=1,
            spieltag_id=ACHTELFINALE_SPIELTAG,
            saison_phase="achtelfinale",
            team1=side(BETA, 3),
            team2=side(GAMMA, 1),
            ergebnis="3:1",
            date=YESTERDAY,
            time="18:00:00",
        )
        winner = {"type": "spiel", "spiel_nr": 1, "ausgang": "sieger"}
        quarter = a_spiel(SPIEL, 5, NEXT_WEEK, saison_phase="viertelfinale", team1=side(BETA), team2=side(ALPHA), team1_quelle=winner)
        async with on_a_league(
            mongo_replica_set_url, spiele=[played, quarter], junctions=[junction(ALPHA), junction(BETA), UNSEATED_GAMMA]
        ) as (database, client):
            await database[Collection.SPIELTAGE].insert_one(
                documents.spieltag_document(
                    ACHTELFINALE_SPIELTAG, SAISON_ID, 1, saison_phase="achtelfinale", start="2126-03-01", end="2126-06-30"
                )
            )
            await sweep(database, client)
            # The result withdrawn, so the quarter-final's side it fed names nobody.
            asked = await move(database, client, ACHTELFINALE, team1=side(BETA), team2=side(GAMMA))

            closed, stored = await sweep(database, client), await rows(database, spiel_id=SPIEL)

        assert asked.advanced_to == [5]
        assert Counter(row["closed"]["reason"] for row in stored) == {"ansetzung_changed": 3}
        assert stays_of(closed) == {**seats_of(BETA, False), **seats_of(ALPHA, True), SCHIEDSRICHTER_EMAIL: True}
        assert (closed.requests, closed.einteilungen) == ([], [])


class TestARowClosesOnceItsDayHasPassed:
    """A fixture nobody entered a result for keeps no row open past its day."""

    async def test_the_day_after_closes_every_row_answered_or_not_and_the_day_itself_none(self, mongo_replica_set_url: str):
        day_after = days_after(day=NEXT_WEEK, days=1)

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            first = await sweep(database, client)
            await press_answer(
                database, client, next(request.spielbestaetigung_id for request in first.requests if request.side == "team1"), ALPHA
            )
            answered = row_of(await rows(database), team_id=ALPHA)

            on_the_day, after, stored = (
                await sweep(database, client, today=NEXT_WEEK),
                await sweep(database, client, today=day_after),
                await rows(database),
            )

        assert on_the_day.closed == 0
        assert after.closed == 3
        assert [row["closed"] for row in stored] == [{"reason": "spiel_past", "matched": True}] * 3
        assert row_of(stored, team_id=ALPHA)["answer"] == answered["answer"]
        # A day gone by is no new Ansetzung: nobody is told it moved, nor asked again.
        assert (after.new_ansetzungen, after.schiedsrichter_new_ansetzungen, after.requests, after.einteilungen) == ([], [], [], [])


class ThenTheRivalAfterTheFirstSessionRead(InterleavedCollection):
    """A collection running the rival once the pass's first in-transaction read of it has answered."""

    def find(self, *args: Any, **kwargs: Any) -> Any:
        cursor = self._collection.find(*args, **kwargs)
        if kwargs.get("session") is None:
            return cursor

        return RowsThenTheRival(cursor, self.run_the_rival)


# Fourteen days out, so the deadline falls a week before the fixture and the reminder inside it.
FORTNIGHT = days_after(day=TODAY, days=14)
DEADLINE = days_after(day=FORTNIGHT, days=-7)
REMINDER = days_after(day=DEADLINE, days=-3)


class TestEachRowIsRemindedOnce:
    """The reminder's stamp is what holds it to one: every later pass before the deadline finds the row reminded."""

    async def test_the_reminder_goes_on_its_day_alone(self, mongo_replica_set_url: str):
        """A second reminder on any later day would mail every seat again, where the league owes one reminder."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, FORTNIGHT)]) as (database, client):
            answers = [await sweep(database, client)]
            answers += [
                await sweep(database, client, today=day)
                for day in (REMINDER, days_after(day=REMINDER, days=1), days_after(day=DEADLINE, days=-1), DEADLINE)
            ]

            alpha = row_of(await rows(database), team_id=ALPHA)

        assert [len(answer.reminders) for answer in answers] == [0, 2, 0, 0, 0]
        alpha_reminder = next(request for request in answers[1].reminders if request.side == "team1")
        assert sorted(recipient.address for recipient in alpha_reminder.recipients) == sorted(address(ALPHA, seat) for seat in KONTAKT_SEATS)
        assert alpha["reminded_at"] == REMINDER
        assert alpha["deadline"] == DEADLINE


class TestATeamIsMailedAtItsConfirmedSeats:
    """An address nobody proved is mailed nothing, and one person holding two seats is mailed once."""

    async def test_a_person_on_two_seats_gets_one_mail_and_an_unconfirmed_seat_none(self, mongo_replica_set_url: str):
        mirrored = kontakte(
            ALPHA, ansprechperson=seated("Tamsin"), stellvertretung=kontaktperson_document("Stellan"), trainer_is_also="ansprechperson"
        )

        async with on_a_league(
            mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)], junctions=[junction(ALPHA, kontakte=mirrored), junction(BETA)]
        ) as (database, client):
            answer = await sweep(database, client)

        recipients = next(request.recipients for request in answer.requests if request.side == "team1")
        assert [(recipient.address, recipient.seats) for recipient in recipients] == [(address(ALPHA, "trainer"), ["trainer"])]

    async def test_a_team_whose_trainer_alone_confirmed_is_asked_once_a_signatory_has(self, mongo_replica_set_url: str):
        """The Trainer may not answer: stamped on a request to them alone, the row would never ask anybody who may."""

        trainer_alone = kontakte(ALPHA, ansprechperson=kontaktperson_document("Anwen"), stellvertretung=kontaktperson_document("Stellan"))

        async with on_a_league(
            mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)], junctions=[junction(ALPHA, kontakte=trainer_alone), junction(BETA)]
        ) as (database, client):
            first = await sweep(database, client)
            unasked = row_of(await rows(database), team_id=ALPHA)
            await database[Collection.SAISON_TEAMS].update_one(
                {"team_id": ALPHA, "saison_id": SAISON_ID}, {"$set": {"kontakte.ansprechperson": seated("Anwen")}}
            )
            second = await sweep(database, client)
            third = await sweep(database, client)

            asked = row_of(await rows(database), team_id=ALPHA)

        assert [request.side for request in first.requests] == ["team2"]
        assert unasked["asked_at"] is None
        assert [(request.spielbestaetigung_id, [recipient.address for recipient in request.recipients]) for request in second.requests] == [
            (unasked["_id"], [address(ALPHA, "trainer"), address(ALPHA, "ansprechperson")])
        ]
        assert (third.requests, asked["asked_at"]) == ([], TODAY)

    async def test_a_team_asked_that_lost_its_signatories_is_told_of_a_move_by_a_notice(self, mongo_replica_set_url: str):
        """No request names the new slot to a Trainer alone, who would stand at the ground at the old one."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await sweep(database, client)
            await database[Collection.SAISON_TEAMS].update_one(
                {"team_id": ALPHA, "saison_id": SAISON_ID}, {"$set": {"kontakte.ansprechperson": None, "kontakte.stellvertretung": None}}
            )
            await move(database, client, SPIEL, time="19:00:00")
            moved = await sweep(database, client)

        assert [request.side for request in moved.requests] == ["team2"]
        assert [
            (notice.old.time, notice.moved_to and notice.moved_to["time"], [recipient.address for recipient in notice.recipients])
            for notice in moved.new_ansetzungen
        ] == [("18:00:00", "19:00:00", [address(ALPHA, "trainer")])]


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

    async def test_a_schiedsrichter_no_record_holds(self, mongo_replica_set_url: str):
        """Only a hand edit leaves a row or a booking naming one: the close passes the row over and the mint the fixture."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await sweep(database, client)
            await database[Collection.SCHIEDSRICHTER].delete_one({"_id": SCHIEDSRICHTER})
            await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"sonderereignis": "ausgefallen"}})
            await database[Collection.SPIELE].insert_one(a_spiel(FRESH_SPIEL, 3, NEXT_WEEK))
            called_off = await sweep(database, client, passed_over=2)
            await sweep(database, client, passed_over=2)
            stored = await rows(database)

        assert {row["spiel_id"] for row in stored} == {SPIEL}
        assert row_of(stored, schiedsrichter_id=SCHIEDSRICHTER)["closed"] is None
        assert [row_of(stored, team_id=team_id)["closed"]["reason"] for team_id in (ALPHA, BETA)] == ["cancelled", "cancelled"]
        # The clubs' rows closed in the same pass, each club told.
        assert {notice.spielbestaetigung_id for notice in called_off.spiel_cancelled} == {
            row_of(stored, team_id=team_id)["_id"] for team_id in (ALPHA, BETA)
        }
        assert called_off.closed == 2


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
        assert answer.einteilungen == []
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
        assert address(ALPHA, "ansprechperson") in {recipient.address for notice in passed.new_ansetzungen for recipient in notice.recipients}
        assert address(ALPHA, "trainer") not in owed_to


# Eight and ten days out: each row's deadline is one of today's reminder days.
ON_REMINDER_DAYS = [a_spiel(SPIEL, 1, days_after(day=TODAY, days=8)), a_spiel(OTHER_SPIEL, 2, days_after(day=TODAY, days=10))]


class TestARowMintedOnAReminderDayIsRemindedOfNothingThatDay:
    async def test_its_request_is_the_days_one_message_on_its_pass_and_after_its_stamp(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, spiele=ON_REMINDER_DAYS) as (database, client):
            minted = await sweep(database, client)
            later = await sweep(database, client)

            stored = await rows(database, **{"party.kind": "team"})

        # The premise: both fixtures' deadlines fall on today's reminders, and every side was asked.
        assert sorted({str(row["deadline"]) for row in stored}) == sorted({days_after(day=TODAY, days=1), days_after(day=TODAY, days=3)})
        assert (len(minted.requests), minted.reminders) == (4, [])
        assert (later.requests, later.reminders) == ([], [])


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
        assert sorted((reminder.spiel_id, reminder.team, reminder.address) for reminder in first.aufstellungen) == sorted(
            (str(SPIEL), "Beta", address(BETA, seat)) for seat in KONTAKT_SEATS
        )
        assert {reminder.due_at for reminder in first.aufstellungen} == {datetime(2126, 4, 15, 16, 0, tzinfo=UTC)}
        assert later.aufstellungen == []
        # The first day's mail silences nothing on the day the match was moved to.
        assert sorted(reminder.address for reminder in moved.aufstellungen) == sorted(address(BETA, seat) for seat in KONTAKT_SEATS)

    async def test_a_team_whose_aufstellung_an_erasure_emptied_is_reminded(self, mongo_replica_set_url: str):
        """Ahead of kick-off an erased pupil's entry goes, and the club picks anew: a line-up holding nobody stands as none."""

        async with on_a_league(mongo_replica_set_url, spiele=[IN_THE_WINDOW]) as (database, client):
            await database[Collection.AUFSTELLUNGEN].insert_one(documents.aufstellung_document(IN_THE_WINDOW, ALPHA))
            reminded = await sweep(database, client, today=AUFSTELLUNG_TODAY)

        assert {reminder.team for reminder in reminded.aufstellungen} == {"Alpha", "Beta"}

    async def test_a_spiel_a_teams_austritt_decided_reminds_neither_team(self, mongo_replica_set_url: str):
        """Alpha leaves before the day, so the match is not played: Beta would be asked for a line-up nobody fields against."""

        out = junction(ALPHA, austritt={"type": "rueckzug", "reason": "Schulwechsel", "date": AUFSTELLUNG_TODAY})
        async with on_a_league(mongo_replica_set_url, spiele=[IN_THE_WINDOW], junctions=[out, junction(BETA)]) as (database, client):
            reminded = await sweep(database, client, today=AUFSTELLUNG_TODAY)

        assert reminded.aufstellungen == []

    async def test_a_reminder_owed_to_a_seat_handed_on_before_its_hand_out_is_dropped(self, mongo_replica_set_url: str):
        """The reminder names its club, so the hand-out judges the seat as it stands: sent, it asks a former Trainer for a line-up."""

        async with on_a_league(mongo_replica_set_url, spiele=[IN_THE_WINDOW]) as (database, client):
            answer = await a_pass(database, client, today=AUFSTELLUNG_TODAY)
            await database[Collection.SAISON_TEAMS].update_one(
                {"saison_id": SAISON_ID, "team_id": BETA}, {"$set": {"kontakte.trainer": seated("Nachfolge")}}
            )
            reminded = await handed_out(database, client, answer, now=clock_of(AUFSTELLUNG_TODAY))

        assert sorted(reminder.address for reminder in reminded.aufstellungen if reminder.team == "Beta") == sorted(
            address(BETA, seat) for seat in KONTAKT_SEATS if seat != "trainer"
        )

    async def test_a_reminder_still_owed_at_the_due_mark_is_never_sent(self, mongo_replica_set_url: str):
        """A drain running behind would otherwise ask for the line-up by a moment already gone by."""

        past_the_due_mark = datetime(2126, 4, 15, 18, 30, tzinfo=ZoneInfo("Europe/Berlin"))

        async with on_a_league(mongo_replica_set_url, spiele=[IN_THE_WINDOW]) as (database, client):
            answer = await a_pass(database, client, today=AUFSTELLUNG_TODAY)
            owed = await database[Collection.OUTBOX].count_documents({"kind": "aufstellung_reminder"})
            late = await handed_out(database, client, answer, now=past_the_due_mark)

        # The premise: both clubs' every confirmed seat was owed one.
        assert owed == 2 * len(KONTAKT_SEATS)
        assert late.aufstellungen == []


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

        assert first.berichte == [(SPIEL, SCHIEDSRICHTER_EMAIL)]
        # Counted too: a pass owing it again every hour reports a mail nobody gets.
        assert (later.berichte, later.answer.mails) == ([], 0)


async def told_and_taken_off(database: AsyncDatabase, client: AsyncMongoClient) -> None:
    """The first pass asks the referee, and the fixture is handed to another referee."""

    await sweep(database, client)
    await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"schiedsrichter": booked(OTHER_SCHIEDSRICHTER)}})


async def as_the_schiedsrichter(database: AsyncDatabase, client: AsyncMongoClient, answer: Any, reason: str | None = None) -> None:
    """The booked referee, their record confirmed, answering their one row on their own panel."""

    await database[Collection.SCHIEDSRICHTER].update_one(
        {"_id": SCHIEDSRICHTER},
        {
            "$set": {
                "einwilligung": documents.own_einwilligung_document(
                    text_versions=documents.SCHIEDSRICHTER_TEXT_VERSIONS, confirmed_at=YESTERDAY
                )
            }
        },
    )
    (own,) = await rows(database, **{"party.schiedsrichter_id": SCHIEDSRICHTER})
    await post_schiedsrichter_answer(
        spielbestaetigung_id=own["_id"],
        answer_data=FLSpielbestaetigungSchiedsrichterAnswerPayload(answer=answer, reason=reason),
        identifier=SCHIEDSRICHTER_EMAIL,
        **wired(post_schiedsrichter_answer, database),
        records=record_collections(database),
        db=client,
        germany_now=NOW,
        today=TODAY,
    )


class TestAnAddressMovedBesideTheNoticeIsTheOneTold:
    """Each step writes every referee whose address it read, so an address change crossing it conflicts and it reads again."""

    async def test_the_einteilung_goes_to_the_address_the_schiedsrichter_holds_once_the_mint_commits(self, mongo_replica_set_url: str):
        moved_to = "neue-pfeife@example.com"

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):

            async def move_the_address() -> None:
                await database[Collection.SCHIEDSRICHTER].update_one({"_id": SCHIEDSRICHTER}, {"$set": {"kontakt.email": moved_to}})

            # The mint's read is the first a fresh league's pass makes of the referees.
            interleaved = ThenTheRivalAfterTheFirstSessionRead(database[Collection.SCHIEDSRICHTER], move_the_address)
            answer = await sweep(database, client, schiedsrichter_collection=interleaved)

        assert [einteilung.address for einteilung in answer.einteilungen] == [moved_to]

    async def test_the_notice_goes_to_the_address_the_schiedsrichter_holds_once_it_commits(self, mongo_replica_set_url: str):
        moved_to = "neue-pfeife@example.com"

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await told_and_taken_off(database, client)

            async def move_the_address() -> None:
                await database[Collection.SCHIEDSRICHTER].update_one({"_id": SCHIEDSRICHTER}, {"$set": {"kontakt.email": moved_to}})

            interleaved = ThenTheRivalAfterTheFirstSessionRead(database[Collection.SCHIEDSRICHTER], move_the_address)
            answer = await sweep(database, client, schiedsrichter_collection=interleaved)

        assert [notice.address for notice in answer.schiedsrichter_switched] == [moved_to]


class TestACalledOffSpielTellsEveryPartyItAsked:
    async def test_both_teams_and_the_schiedsrichter_are_told_once_whatever_each_answered_and_asked_afresh_once_reinstated(
        self, mongo_replica_set_url: str
    ):
        """Told on every pass, each party would be mailed the same call-off every hour, and closed rows never stand in for a request."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            first = await sweep(database, client)
            # One club agreed before the call-off, which tells it no less.
            await press_answer(
                database, client, next(request for request in first.requests if request.side == "team1").spielbestaetigung_id, ALPHA
            )
            await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"sonderereignis": "ausgefallen"}})
            second, third = await sweep(database, client), await sweep(database, client)
            await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"sonderereignis": None}})

            reinstated, stored = await sweep(database, client), await rows(database)

        assert (second.closed, second.requests) == (3, [])
        assert sorted(recipient.address for notice in second.spiel_cancelled for recipient in notice.recipients) == sorted(
            address(team_id, seat) for team_id in (ALPHA, BETA) for seat in KONTAKT_SEATS
        )
        assert [notice.address for notice in second.schiedsrichter_spiel_cancelled] == [SCHIEDSRICHTER_EMAIL]
        # Each names the event its mail is worded by.
        told = [*second.spiel_cancelled, *second.schiedsrichter_spiel_cancelled]
        assert {(notice.old.date, notice.old.time, notice.sonderereignis) for notice in told} == {(NEXT_WEEK, "18:00:00", "ausgefallen")}
        assert (third.spiel_cancelled, third.schiedsrichter_spiel_cancelled) == ([], []), "a call-off was told twice"
        assert (len(reinstated.requests), len(reinstated.einteilungen)) == (2, 1), "the reinstated fixture was not asked afresh"
        assert Counter((row["closed"] or {}).get("reason") for row in stored) == {"cancelled": 3, None: 3}


def told_mailboxes(teams: list[TeamNotice], schiedsrichter: list[SchiedsrichterNotice]) -> list[str]:
    """Every mailbox a pass's notices of one kind went to, sorted, a mailbox told twice standing twice."""

    team_addresses = [recipient.address for notice in teams for recipient in notice.recipients]
    return sorted([*team_addresses, *(notice.address for notice in schiedsrichter)])


async def an_asked_league(database: AsyncDatabase, client: AsyncMongoClient) -> list[str]:
    """Every party asked a week ahead, the referee confirmed, so a save books them again: each mailbox holding a request."""

    einwilligung = documents.own_einwilligung_document(text_versions=documents.SCHIEDSRICHTER_TEXT_VERSIONS, confirmed_at=YESTERDAY)
    await database[Collection.SCHIEDSRICHTER].update_one({"_id": SCHIEDSRICHTER}, {"$set": {"einwilligung": einwilligung}})
    await sweep(database, client)

    return sorted([*(address(team_id, seat) for team_id in (ALPHA, BETA) for seat in KONTAKT_SEATS), SCHIEDSRICHTER_EMAIL])


async def a_called_off_league(database: AsyncDatabase, client: AsyncMongoClient) -> Pass:
    """Every party asked, then the fixture called off: the pass handing out the call-off's notices."""

    await an_asked_league(database, client)
    await move(database, client, SPIEL, sonderereignis="ausgefallen")

    return await sweep(database, client)


class TestASaveLiftingACallOffTellsWhomTheCallOffTold:
    async def test_each_mailbox_told_of_the_call_off_is_told_once_that_the_spiel_takes_place(self, mongo_replica_set_url: str):
        """Told by nothing else, a party would stay away from a match played after all, since the call-off closed its rows."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            called_off = await a_called_off_league(database, client)
            await move(database, client, SPIEL, sonderereignis=None)
            lifted = await sweep(database, client)
            # That pass asked every party afresh, so calling the fixture off again is the close's to tell, and the save's not besides.
            await move(database, client, SPIEL, sonderereignis="ausgefallen")
            called_off_again = await sweep(database, client)
            await move(database, client, SPIEL, sonderereignis=None)

            lifted_again = await sweep(database, client)

        told = told_mailboxes(called_off.spiel_cancelled, called_off.schiedsrichter_spiel_cancelled)
        assert len(told) == 7, told
        assert told_mailboxes(lifted.spiel_reinstated, lifted.schiedsrichter_spiel_reinstated) == told
        reinstated = [*lifted.spiel_reinstated, *lifted.schiedsrichter_spiel_reinstated]
        assert {(notice.team1_name, notice.team2_name, notice.old.date, notice.old.time) for notice in reinstated} == {
            ("Alpha", "Beta", NEXT_WEEK, "18:00:00")
        }
        assert told_mailboxes(called_off_again.spiel_cancelled, called_off_again.schiedsrichter_spiel_cancelled) == told, "not each told once"
        assert told_mailboxes(lifted_again.spiel_reinstated, lifted_again.schiedsrichter_spiel_reinstated) == told, "not each told once"

    async def test_a_spiel_replayed_after_its_old_kick_off_is_told_to_whom_the_call_off_told(self, mongo_replica_set_url: str):
        """Judged by the old slot's kick-off at the lift, every call-off told would read as never told, and the replay told nobody."""

        after = days_after(day=NEXT_WEEK, days=1)
        replay = days_after(day=NEXT_WEEK, days=7)
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            called_off = await a_called_off_league(database, client)
            await move(database, client, SPIEL, sonderereignis=None, date=replay, now=clock_of(after))

            replayed = await sweep(database, client, today=after)

        told = told_mailboxes(called_off.spiel_cancelled, called_off.schiedsrichter_spiel_cancelled)
        assert told_mailboxes(replayed.spiel_reinstated, replayed.schiedsrichter_spiel_reinstated) == told, "not each told once"
        reinstated = [*replayed.spiel_reinstated, *replayed.schiedsrichter_spiel_reinstated]
        assert {(notice.old.date, notice.old.time) for notice in reinstated} == {(replay, "18:00:00")}
        # Asked afresh, naming no slot left: only `asked_again` keeps a club that paid from reading a second demand.
        assert sorted((request.side, request.ansetzung.date, request.moved_from, request.asked_again) for request in replayed.requests) == [
            ("team1", replay, None, True),
            ("team2", replay, None, True),
        ]

    async def test_a_party_whose_address_moved_since_the_call_off_is_told_at_the_address_it_holds(self, mongo_replica_set_url: str):
        """An address change deletes the call-off's mails sent to the replaced address, so a lift judged by them tells that party nothing."""

        moved = {SCHIEDSRICHTER_EMAIL: "pfeife-neu@example.com", address(ALPHA, "ansprechperson"): "anwen-neu@example.com"}
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            called_off = await a_called_off_league(database, client)
            for old, new in moved.items():
                started = await start_an_address_change(database, client, identifier=old, email=new)
                await press_the_change_link(database, client, started.token)
            # The notice each change owes the replaced address, which is about no fixture.
            await drained(database, client, now=NOW)
            await move(database, client, SPIEL, sonderereignis=None)

            lifted = await sweep(database, client)

        told = told_mailboxes(called_off.spiel_cancelled, called_off.schiedsrichter_spiel_cancelled)
        assert set(moved) <= set(told), told
        expected = sorted(moved.get(mailbox, mailbox) for mailbox in told)
        assert told_mailboxes(lifted.spiel_reinstated, lifted.schiedsrichter_spiel_reinstated) == expected, "not each told once, where it is"


class TestASaveAfterALiftTellsWhomTheLiftToldAsTheCloseWould:
    """The rows the call-off closed are still each party's latest, so no close tells the parties the lift told of a later change."""

    # On the match day no pass asks afresh, and two days ahead one asks only at its next run.
    @pytest.mark.parametrize("day", [NEXT_WEEK, days_after(day=NEXT_WEEK, days=-2)])
    async def test_each_call_off_and_lift_before_a_pass_asks_afresh_is_told_once(self, mongo_replica_set_url: str, day: str):
        """Told by nothing else, a party the lift told the match is on would turn up for a match called off again."""

        now = clock_of(day)
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            called_off = await a_called_off_league(database, client)
            await move(database, client, SPIEL, sonderereignis=None, now=now)
            await move(database, client, SPIEL, sonderereignis="ausgefallen", now=now)
            called_off_again = await sweep(database, client, today=day)
            await move(database, client, SPIEL, sonderereignis=None, now=now)

            lifted_again = await sweep(database, client, today=day)

        told = told_mailboxes(called_off.spiel_cancelled, called_off.schiedsrichter_spiel_cancelled)
        assert told_mailboxes(called_off_again.spiel_reinstated, called_off_again.schiedsrichter_spiel_reinstated) == told
        cancelled = [*called_off_again.spiel_cancelled, *called_off_again.schiedsrichter_spiel_cancelled]
        assert told_mailboxes(called_off_again.spiel_cancelled, called_off_again.schiedsrichter_spiel_cancelled) == told, "not each told once"
        assert {(notice.old.date, notice.old.time, notice.sonderereignis) for notice in cancelled} == {(NEXT_WEEK, "18:00:00", "ausgefallen")}
        assert called_off_again.closed == 0
        assert told_mailboxes(lifted_again.spiel_reinstated, lifted_again.schiedsrichter_spiel_reinstated) == told, "not each told once"
        assert (lifted_again.spiel_cancelled, lifted_again.schiedsrichter_spiel_cancelled) == ([], []), "a call-off was told twice"

    async def test_each_move_on_the_match_day_is_told_from_the_slot_last_told(self, mongo_replica_set_url: str):
        """No pass asks a team about a fixture on its own day, so one told the match is on would come at the hour the lift named."""

        now = clock_of(NEXT_WEEK)
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            called_off = await a_called_off_league(database, client)
            await move(database, client, SPIEL, sonderereignis=None, now=now)
            await move(database, client, SPIEL, time="20:00:00", now=now)
            moved = await sweep(database, client, today=NEXT_WEEK)
            await move(database, client, SPIEL, time="20:30:00", now=now)
            moved_again = await sweep(database, client, today=NEXT_WEEK)

        told = told_mailboxes(called_off.spiel_cancelled, [])
        assert told_mailboxes(moved.spiel_reinstated, []) == told
        for answer, left, to in ((moved, "18:00:00", "20:00:00"), (moved_again, "20:00:00", "20:30:00")):
            assert answer.requests == []
            assert told_mailboxes(answer.new_ansetzungen, []) == told, "not each told once"
            assert {
                (notice.old.date, notice.old.time, (notice.moved_to or {}).get("date"), (notice.moved_to or {}).get("time"), notice.stays)
                for notice in answer.new_ansetzungen
            } == {(NEXT_WEEK, left, NEXT_WEEK, to, True)}

    async def test_a_referee_switched_off_before_a_pass_asks_afresh_is_told_the_booking_is_lifted(self, mongo_replica_set_url: str):
        """A referee the lift told the match is on would keep a booking another referee now holds."""

        day = days_after(day=NEXT_WEEK, days=-2)
        now = clock_of(day)
        einwilligung = documents.own_einwilligung_document(text_versions=documents.SCHIEDSRICHTER_TEXT_VERSIONS, confirmed_at=YESTERDAY)
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            called_off = await a_called_off_league(database, client)
            await database[Collection.SCHIEDSRICHTER].update_one({"_id": OTHER_SCHIEDSRICHTER}, {"$set": {"einwilligung": einwilligung}})
            await move(database, client, SPIEL, sonderereignis=None, now=now)
            await move(database, client, SPIEL, schiedsrichter=booked(OTHER_SCHIEDSRICHTER), now=now)

            switched = await sweep(database, client, today=day)

        assert [notice.address for notice in called_off.schiedsrichter_spiel_cancelled] == [SCHIEDSRICHTER_EMAIL]
        assert [(notice.address, notice.old.date, notice.old.time) for notice in switched.schiedsrichter_switched] == [
            (SCHIEDSRICHTER_EMAIL, NEXT_WEEK, "18:00:00")
        ], "the referee switched off was not told once"
        assert (switched.new_ansetzungen, switched.schiedsrichter_new_ansetzungen, switched.spiel_cancelled) == ([], [], [])


def moves_told(answer: Pass) -> set[tuple[Any, ...]]:
    """The slot left and the slot taken of every move a pass's mails name."""

    return {
        (notice.old.date, notice.old.time, (notice.moved_to or {}).get("date"), (notice.moved_to or {}).get("time"))
        for notice in [*answer.new_ansetzungen, *answer.schiedsrichter_new_ansetzungen]
    }


class TestASaveOnTheMatchDayTellsWhomTheMoveTold:
    """The pass telling a move onto or within the day closes every team's row and asks none, so no close tells a later change."""

    async def test_each_move_onto_within_and_away_from_the_day_is_told_once(self, mongo_replica_set_url: str):
        """Told by nothing else, every party would come at the hour the first move named."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            everyone = [mailbox for mailbox in await an_asked_league(database, client) if mailbox != SCHIEDSRICHTER_EMAIL]
            await move(database, client, SPIEL, date=TODAY, time="20:00:00")
            onto, onto_again = await sweep(database, client), await sweep(database, client)
            await move(database, client, SPIEL, time="20:30:00")
            within, within_again = await sweep(database, client), await sweep(database, client)
            await move(database, client, SPIEL, date=LATER)
            away, away_again = await sweep(database, client), await sweep(database, client)

        steps = (
            (onto, (NEXT_WEEK, "18:00:00", TODAY, "20:00:00")),
            (within, (TODAY, "20:00:00", TODAY, "20:30:00")),
            (away, (TODAY, "20:30:00", LATER, "20:30:00")),
        )
        for answer, told in steps:
            assert told_mailboxes(answer.new_ansetzungen, []) == everyone, "not each told once"
            assert moves_told(answer) == {told}
        for answer in (onto_again, within_again, away_again):
            assert (answer.new_ansetzungen, answer.schiedsrichter_new_ansetzungen, answer.requests, answer.einteilungen) == ([], [], [], [])
        # The teams asked about the new day alone, and once; the referee asked about each slot, its mail naming the one left.
        assert [(len(answer.requests), len(answer.einteilungen)) for answer in (onto, within, away)] == [(0, 1), (0, 1), (2, 1)]

    async def test_a_call_off_after_a_move_within_the_day_and_its_lift_are_told_once_each(self, mongo_replica_set_url: str):
        """Told by nothing else, every party would stand at the ground of a match called off after it moved."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            everyone = [mailbox for mailbox in await an_asked_league(database, client) if mailbox != SCHIEDSRICHTER_EMAIL]
            now = clock_of(NEXT_WEEK)
            await move(database, client, SPIEL, time="20:00:00", now=now)
            moved = await sweep(database, client, today=NEXT_WEEK)
            await move(database, client, SPIEL, sonderereignis="nichtantreten_team2", now=now)
            await move(database, client, SPIEL, sonderereignis=None, team1=side(ALPHA), team2=side(BETA), now=now)
            no_show_taken_back = await sweep(database, client, today=NEXT_WEEK)
            await move(database, client, SPIEL, sonderereignis="ausgefallen", now=now)
            called_off, called_off_again = await sweep(database, client, today=NEXT_WEEK), await sweep(database, client, today=NEXT_WEEK)
            await move(database, client, SPIEL, sonderereignis=None, now=now)
            lifted_again = await sweep(database, client, today=NEXT_WEEK)

        assert told_mailboxes(moved.new_ansetzungen, []) == everyone
        # Entered on the day, a no-show tells nobody the match is off, so its going tells nobody it is on.
        assert (no_show_taken_back.spiel_reinstated, no_show_taken_back.schiedsrichter_spiel_reinstated) == ([], [])
        assert told_mailboxes(called_off.spiel_cancelled, []) == everyone, "not each told once"
        cancelled = [*called_off.spiel_cancelled, *called_off.schiedsrichter_spiel_cancelled]
        assert {(notice.old.date, notice.old.time) for notice in cancelled} == {(NEXT_WEEK, "20:00:00")}
        assert (called_off_again.spiel_cancelled, called_off_again.schiedsrichter_spiel_cancelled) == ([], [])
        assert told_mailboxes(lifted_again.spiel_reinstated, []) == everyone, "not each told once"


# Two days ahead of the fixture, so a pass asks its parties afresh only at its next run.
LIFTED_ON = days_after(day=NEXT_WEEK, days=-2)

VIERTELFINALE = ObjectId("6890a1b2c3d4e5f6077500d6")
VIERTELFINALE_SPIELTAG = ObjectId("6890a1b2c3d4e5f6077500a3")

UNSEATED_GAMMA = documents.saison_team_document(SAISON_ID, GAMMA, *NAMES[GAMMA])


async def lifted(database: AsyncDatabase, client: AsyncMongoClient) -> list[str]:
    """Every party asked, the fixture called off and the pass telling them, then lifted with no pass since: each mailbox told."""

    called_off = await a_called_off_league(database, client)
    await move(database, client, SPIEL, sonderereignis=None, now=clock_of(LIFTED_ON))

    return told_mailboxes(called_off.spiel_cancelled, called_off.schiedsrichter_spiel_cancelled)


def stays_of(answer: Pass) -> dict[str, bool | None]:
    """Each mailbox a pass told of a move, and whether it was told it is still the fixture's."""

    teams = {recipient.address: notice.stays for notice in answer.new_ansetzungen for recipient in notice.recipients}
    return {**teams, **{notice.address: notice.stays for notice in answer.schiedsrichter_new_ansetzungen}}


def seats_of(team_id: ObjectId, stays: bool) -> dict[str, bool | None]:
    return {address(team_id, seat): stays for seat in KONTAKT_SEATS}


class TestAWriteChangingALiftedSpielTellsWhomTheLiftTold:
    """Writes beside the fixture's own save change a lifted fixture too, and no close tells the parties the lift told of them."""

    async def test_an_austritt_by_the_day_tells_the_referee_the_booking_is_lifted(self, mongo_replica_set_url: str):
        """A referee the lift told the match is on would travel to a match the club's exit ended."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await lifted(database, client)
            await record_the_austritt(
                database,
                {"type": "rueckzug", "reason": "Schulwechsel", "date": NEXT_WEEK},
                team_id=BETA,
                saison_id=SAISON_ID,
                today=LIFTED_ON,
                germany_now=clock_of(LIFTED_ON),
            )

            exited = await sweep(database, client, today=LIFTED_ON)

        assert [(notice.address, notice.old.date, notice.old.time) for notice in exited.schiedsrichter_switched] == [
            (SCHIEDSRICHTER_EMAIL, NEXT_WEEK, "18:00:00")
        ], "the referee was not told once"
        # The opponent hears of it by the exit's own notice alone.
        assert sorted(exited.austritt_notices) == sorted(seats_of(ALPHA, True))
        assert (exited.new_ansetzungen, exited.schiedsrichter_new_ansetzungen, exited.spiel_cancelled, exited.requests) == ([], [], [], [])

    async def test_a_save_after_the_austritt_told_the_referee_tells_them_nothing_again(self, mongo_replica_set_url: str):
        """The exit ended what the lift told, so a referee switched off afterwards would hear the booking is lifted twice."""

        einwilligung = documents.own_einwilligung_document(text_versions=documents.SCHIEDSRICHTER_TEXT_VERSIONS, confirmed_at=YESTERDAY)
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await lifted(database, client)
            await database[Collection.SCHIEDSRICHTER].update_one({"_id": OTHER_SCHIEDSRICHTER}, {"$set": {"einwilligung": einwilligung}})
            await record_the_austritt(
                database,
                {"type": "rueckzug", "reason": "Schulwechsel", "date": NEXT_WEEK},
                team_id=BETA,
                saison_id=SAISON_ID,
                today=LIFTED_ON,
                germany_now=clock_of(LIFTED_ON),
            )
            await move(database, client, SPIEL, schiedsrichter=booked(OTHER_SCHIEDSRICHTER), now=clock_of(LIFTED_ON))

            switched = await sweep(database, client, today=LIFTED_ON)

        assert [notice.address for notice in switched.schiedsrichter_switched] == [SCHIEDSRICHTER_EMAIL], "not told once"

    async def test_a_side_released_for_another_spiel_of_the_spieltag_tells_each_party(self, mongo_replica_set_url: str):
        """A club the lift told plays would come to a match it was taken off, and the others would expect it."""

        # Knockout fixtures, since a group fixture's clubs are the draw's.
        held = a_spiel(
            OTHER_SPIEL, 2, NEXT_WEEK, saison_phase="viertelfinale", team1=side(GAMMA), team2=None, spielort=None, schiedsrichter=None
        )
        lifted_spiel = a_spiel(SPIEL, 1, NEXT_WEEK, saison_phase="viertelfinale")
        async with on_a_league(
            mongo_replica_set_url, spiele=[lifted_spiel, held], junctions=[junction(ALPHA), junction(BETA), UNSEATED_GAMMA]
        ) as (database, client):
            told = await lifted(database, client)
            asked = await move(database, client, OTHER_SPIEL, team2=side(BETA), now=clock_of(LIFTED_ON))

            released = await sweep(database, client, today=LIFTED_ON)

        assert asked.released_sides == [1]
        assert told_mailboxes(released.new_ansetzungen, released.schiedsrichter_new_ansetzungen) == told, "not each told once"
        assert stays_of(released) == {**seats_of(ALPHA, True), **seats_of(BETA, False), SCHIEDSRICHTER_EMAIL: True}

    async def test_a_side_the_bracket_re_fields_tells_each_party(self, mongo_replica_set_url: str):
        """A club the lift told plays the semi-final would come to one a corrected quarter-final handed to another club."""

        quarter = documents.spiel_document(
            spiel_id=VIERTELFINALE,
            saison_id=SAISON_ID,
            spiel_nr=1,
            spieltag_id=VIERTELFINALE_SPIELTAG,
            saison_phase="viertelfinale",
            team1=side(BETA, 3),
            team2=side(GAMMA, 1),
            ergebnis="3:1",
            date=YESTERDAY,
            time="18:00:00",
        )
        winner = {"type": "spiel", "spiel_nr": 1, "ausgang": "sieger"}
        semi = a_spiel(SPIEL, 5, NEXT_WEEK, saison_phase="halbfinale", team1=side(BETA), team2=side(ALPHA), team1_quelle=winner)
        async with on_a_league(mongo_replica_set_url, spiele=[quarter, semi], junctions=[junction(ALPHA), junction(BETA), UNSEATED_GAMMA]) as (
            database,
            client,
        ):
            await database[Collection.SPIELTAGE].insert_one(
                documents.spieltag_document(
                    VIERTELFINALE_SPIELTAG, SAISON_ID, 1, saison_phase="viertelfinale", start="2126-03-01", end="2126-06-30"
                )
            )
            told = await lifted(database, client)
            asked = await move(database, client, VIERTELFINALE, team1=side(BETA, 1), team2=side(GAMMA, 3), now=clock_of(LIFTED_ON))

            refielded = await sweep(database, client, today=LIFTED_ON)

        assert asked.advanced_to == [5]
        assert told_mailboxes(refielded.new_ansetzungen, refielded.schiedsrichter_new_ansetzungen) == told, "not each told once"
        assert stays_of(refielded) == {**seats_of(BETA, False), **seats_of(ALPHA, True), SCHIEDSRICHTER_EMAIL: True}

    async def test_a_gruppe_swap_tells_each_party(self, mongo_replica_set_url: str):
        """A club the lift told plays would come to a match the swap handed to the club it changed groups with."""

        async with on_a_league(
            mongo_replica_set_url,
            spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)],
            junctions=[junction(ALPHA), junction(BETA), documents.saison_team_document(SAISON_ID, GAMMA, *NAMES[GAMMA], gruppe="B")],
        ) as (database, client):
            # A swap runs only before the season's start, so the season starts between the lift and the fixture.
            await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"start_date": days_after(day=LIFTED_ON, days=1)}})
            told = await lifted(database, client)
            await swap_gruppen(
                saison_id=SAISON_ID,
                swap_data=FLSwapGruppenPayload(team1_id=ALPHA, team2_id=GAMMA),
                **wired(swap_gruppen, database),
                db=client,
                today=LIFTED_ON,
                germany_now=clock_of(LIFTED_ON),
            )

            swapped = await sweep(database, client, today=LIFTED_ON)

        assert told_mailboxes(swapped.new_ansetzungen, swapped.schiedsrichter_new_ansetzungen) == told, "not each told once"
        assert stays_of(swapped) == {**seats_of(ALPHA, False), **seats_of(BETA, True), SCHIEDSRICHTER_EMAIL: True}

    async def test_a_replacement_tells_each_party_still_on_it(self, mongo_replica_set_url: str):
        """The opponent and the referee the lift told would expect the club that left; that club's people left with its row."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK)]) as (database, client):
            await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"start_date": days_after(day=LIFTED_ON, days=1)}})
            await lifted(database, client)
            await replace_the_team(database, team_id=ALPHA, saison_id=SAISON_ID, incoming_team_id=GAMMA, today=LIFTED_ON)

            replaced = await sweep(database, client, today=LIFTED_ON)

        assert told_mailboxes(replaced.new_ansetzungen, replaced.schiedsrichter_new_ansetzungen) == sorted(
            [*seats_of(BETA, True), SCHIEDSRICHTER_EMAIL]
        ), "not each told once"
        assert stays_of(replaced) == {**seats_of(BETA, True), SCHIEDSRICHTER_EMAIL: True}


# Inside the window, so a party asked already is asked about it at once.
LATER = days_after(day=TODAY, days=10)


class ThenTheRivalAfterTheNthJoinedRead(InterleavedCollection):
    """The fixtures, running the rival once the pass's `nth` read of them through the name join has answered."""

    def __init__(self, collection: Any, rival: Rival, *, nth: int) -> None:
        super().__init__(collection, rival, after="aggregate")
        self._nth = nth

    async def run_the_rival(self) -> None:
        self.passes += 1
        if self.passes == self._nth and self._rival is not None:
            rival, self._rival = self._rival, None
            await rival()


# No referee is booked, whom both would write, so the fixture is the one document a save and a step share.
class TestASaveLandingInsideAStepLeavesNoMailAboutTheSlotTheSpielLeft:
    """Each step writes the fixtures it acts on, as the save writes the fixture, so the two conflict and the step reads again."""

    async def test_the_close(self, mongo_replica_set_url: str):
        """Moved onto today, the close tells of the move; moved on again under it, the mint asks about the new slot instead."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK, schiedsrichter=None)]) as (database, client):
            await sweep(database, client)
            await move(database, client, SPIEL, date=TODAY)

            async def move_on() -> None:
                await move(database, client, SPIEL, date=LATER)

            # The close's read judging its rows is the pass's first, and the read inside the row's own transaction its second.
            interleaved = ThenTheRivalAfterTheNthJoinedRead(database[Collection.SPIELE], move_on, nth=2)
            passed, reads = await sweep(database, client, spiele_collection=interleaved), interleaved.passes

        # The premise: the move landed in the row's transaction, whose read ran again after the conflict; landed outside
        # it, the pass reads one fewer.
        assert reads == 8
        assert passed.new_ansetzungen == []
        assert sorted((request.ansetzung.date, (request.moved_from or {}).get("date")) for request in passed.requests) == [
            (LATER, NEXT_WEEK),
            (LATER, NEXT_WEEK),
        ]

    async def test_the_mint(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, NEXT_WEEK, schiedsrichter=None)]) as (database, client):

            async def move_on() -> None:
                await move(database, client, SPIEL, date=LATER)

            # A fresh league: the close reads no row and so no fixture, the mint's read of the window is the first, and the
            # read inside the fixture's own transaction the second.
            interleaved = ThenTheRivalAfterTheNthJoinedRead(database[Collection.SPIELE], move_on, nth=2)
            passed, stored, reads = await sweep(database, client, spiele_collection=interleaved), await rows(database), interleaved.passes

        # The premise: the move landed in the fixture's transaction, whose read ran again after the conflict; landed
        # outside it, the pass reads one fewer.
        assert reads == 5
        assert [request.ansetzung.date for request in passed.requests] == [LATER, LATER]
        assert [row["ansetzung"]["date"] for row in stored] == [LATER, LATER]

    async def test_the_reminder(self, mongo_replica_set_url: str):
        """A reminder of a slot the fixture left asks the club to confirm a match nobody plays then."""

        later = days_after(day=FORTNIGHT, days=1)

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, FORTNIGHT, schiedsrichter=None)]) as (database, client):
            await sweep(database, client)

            async def move_on() -> None:
                await move(database, client, SPIEL, date=later)

            # The close's read judging its rows and the mint's come first, the reminder's third, and the read inside its
            # first row's own transaction the fourth.
            interleaved = ThenTheRivalAfterTheNthJoinedRead(database[Collection.SPIELE], move_on, nth=4)
            passed, stored, reads = (
                await sweep(database, client, today=REMINDER, spiele_collection=interleaved),
                await rows(database),
                interleaved.passes,
            )

        # The premise: the move landed in the first row's transaction, whose read ran again after the conflict, before the
        # second row's and the two last steps'; landed outside it, nothing runs again and the pass reads one fewer.
        assert reads == 8
        assert passed.requests == []
        assert passed.reminders == []
        assert [row["reminded_at"] for row in stored] == [None, None]

    async def test_the_aufstellung_reminder(self, mongo_replica_set_url: str):
        """Sent, it asks for a line-up by a mark the fixture left, and its keys then hold back the one the new day owes."""

        async with on_a_league(mongo_replica_set_url, spiele=[a_spiel(SPIEL, 1, "2126-04-16", schiedsrichter=None)]) as (database, client):

            async def move_on() -> None:
                # Fifty-three and a half hours out, before the window.
                await move(database, client, SPIEL, date="2126-04-17")

            # The line-up step alone reads the line-ups, after its read of the fixtures.
            interleaved = ThenTheRivalAfterTheFirstSessionRead(database[Collection.AUFSTELLUNGEN], move_on)
            reminded = await sweep(database, client, today=AUFSTELLUNG_TODAY, aufstellungen_collection=interleaved)

        assert reminded.aufstellungen == []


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
        assert [request.ansetzung.date for request in passed.requests] == [NEXT_WEEK, NEXT_WEEK]
        assert outcome == COMMITTED
        # The save's own raise alone.
        assert stored is not None
        assert (stored["date"], stored["version"]) == (LATER, 1)
