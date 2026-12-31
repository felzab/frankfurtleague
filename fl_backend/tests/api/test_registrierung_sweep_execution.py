from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.registrierungen.system_router import sweep_registrierungen
from app.core.clock import german_day
from app.core.collections import Collection
from app.shared.tokens import hash_token
from tests.acts import deletions_of
from tests.app_client import app_client, app_under_test
from tests.config import SYSTEM_AUTH, build_test_config
from tests.database import a_clean_database, refuse_writes_breaking
from tests.documents import (
    SPIELER_TEXT_VERSION,
    kontaktperson_document,
    own_einwilligung_document,
    rules_document,
    saison_document,
    saison_team_document,
    spiel_document,
    team_document,
)
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_registrierung_sweep_test")

SAISON_ID = "2026"
OTHER_SAISON_ID = "2025"
TODAY = "2026-04-01"
YESTERDAY = "2026-03-31"
MAILED_ON_THE_MARK = "2026-03-29"
NOW = datetime(2026, 4, 1, 12, 30, tzinfo=ZoneInfo("Europe/Berlin"))

WAITING_OID = ObjectId("6890a1b2c3d4e5f607970001")
EXPIRED_OID = ObjectId("6890a1b2c3d4e5f607970002")
INSIDE_OID = ObjectId("6890a1b2c3d4e5f607970003")
CONFIRMED_OID = ObjectId("6890a1b2c3d4e5f607970004")
DECLINED_OID = ObjectId("6890a1b2c3d4e5f607970005")
OTHER_SAISON_OID = ObjectId("6890a1b2c3d4e5f607970006")
DECIDED_INSIDE_OID = ObjectId("6890a1b2c3d4e5f607970008")
DECIDED_ON_THE_DAY_OID = ObjectId("6890a1b2c3d4e5f607970009")
DECIDED_UNDATED_OID = ObjectId("6890a1b2c3d4e5f60797000a")
TEAM_OID = ObjectId("6890a1b2c3d4e5f607970011")

TEAM_NAME = "Adler"


def einwilligung(*, confirmed_at: str = MAILED_ON_THE_MARK) -> dict[str, Any]:
    stored = own_einwilligung_document(text_version=SPIELER_TEXT_VERSION, confirmed_at=MAILED_ON_THE_MARK)

    return {**stored, "confirmed_at": confirmed_at}


def confirmation(registrierung_id: ObjectId, *, deadline: str = "2026-04-05", **overrides: Any) -> dict[str, Any]:
    return {
        "token_hashes": [hash_token(f"first-{registrierung_id}")],
        "sent_at": MAILED_ON_THE_MARK,
        "deadline": deadline,
        **overrides,
    }


def registrierung(registrierung_id: ObjectId, *, saison_id: str = SAISON_ID, **overrides: Any) -> dict[str, Any]:
    """One submitted registration inside its deadline, that each row below moves one thing of."""

    return {
        "_id": registrierung_id,
        "saison_id": saison_id,
        "team_id": TEAM_OID,
        "submitted_at": MAILED_ON_THE_MARK,
        "status": "submitted",
        "first_name": "Quillhilde",
        "last_name": "Brackenmoor",
        "email": f"{registrierung_id}@example.com",
        "position": None,
        "nummer": None,
        "stufe": "Q1",
        "birth_date": None,
        "einwilligung": None,
        "confirmation": confirmation(registrierung_id),
        "decision": None,
        "idempotency_key": str(registrierung_id),
        **overrides,
    }


def the_corpus() -> list[dict[str, Any]]:
    """Each clock's boundary from both sides, plus one of the past season, which that season's own end takes."""

    return [
        registrierung(WAITING_OID),
        registrierung(EXPIRED_OID, confirmation=confirmation(EXPIRED_OID, deadline=YESTERDAY)),
        # Its deadline is today, which the link still answers: the pair pins the clock's own boundary.
        registrierung(INSIDE_OID, confirmation=confirmation(INSIDE_OID, deadline=TODAY)),
        # Past its deadline but confirmed, so it waits for the season's end.
        registrierung(
            CONFIRMED_OID, birth_date="2008-05-09", einwilligung=einwilligung(), confirmation=confirmation(CONFIRMED_OID, deadline=YESTERDAY)
        ),
        registrierung(
            DECLINED_OID,
            status="declined",
            decision={"made_at": "2026-02-15", "reason": "other_person"},
        ),
        # Decided thirteen days ago and fourteen: the decline clock's own boundary. The first is past its link's deadline
        # too, which is the deadline clock's for a submitted row alone.
        registrierung(
            DECIDED_INSIDE_OID,
            status="declined",
            decision={"made_at": "2026-03-19", "reason": None},
            confirmation=confirmation(DECIDED_INSIDE_OID, deadline=YESTERDAY),
        ),
        registrierung(DECIDED_ON_THE_DAY_OID, status="declined", decision={"made_at": "2026-03-18", "reason": None}),
        registrierung(DECIDED_UNDATED_OID, status="declined", decision=None),
        registrierung(OTHER_SAISON_OID, saison_id=OTHER_SAISON_ID, confirmation=confirmation(OTHER_SAISON_OID, deadline=YESTERDAY)),
    ]


def saison(saison_id: str, status: str) -> dict[str, Any]:
    return saison_document(saison_id, status, rules=rules_document(number_of_gruppen=2, teams_per_gruppe=2))


@asynccontextmanager
async def on_a_league(
    url: str, *, status: str = "active", mutates_schema: bool = False
) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The shipped indexes, the seasons, the club and the corpus."""

    async with a_clean_database(url, DATABASE_NAME, mutates_schema=mutates_schema) as (client, database):
        await database[Collection.SAISONS].insert_many([saison(SAISON_ID, status), saison(OTHER_SAISON_ID, "past")])
        await database[Collection.TEAMS].insert_one(team_document(TEAM_OID, TEAM_NAME, "ADX", website_url=None, schulform="gymnasium_g9"))
        await database[Collection.SAISON_TEAMS].insert_one(saison_team_document(SAISON_ID, TEAM_OID, TEAM_NAME, "ADX"))
        await database[Collection.REGISTRIERUNGEN].insert_many(the_corpus())

        yield database, client


async def sweep(database: AsyncDatabase, *, now: datetime = NOW) -> Any:
    return await sweep_registrierungen(db=database, today=german_day(now), germany_now=now)


async def stored(database: AsyncDatabase, registrierung_id: ObjectId) -> Mapping[str, Any] | None:
    return await database[Collection.REGISTRIERUNGEN].find_one({"_id": registrierung_id})


async def standing(database: AsyncDatabase) -> list[ObjectId]:
    rows = await database[Collection.REGISTRIERUNGEN].find({}, {"_id": 1}).sort("_id", 1).to_list(length=None)

    return [row["_id"] for row in rows]


class TestTheDeadlineClock:
    async def test_a_running_saisons_pass_takes_exactly_the_rows_past_their_day(self, mongo_replica_set_url: str):
        """Each clock's filter judges its own season: the deadline's own day still answers, and a decision's days end on the fourteenth."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            await sweep(database)

            left = await standing(database)

        # The past season is walked too, and its end, taking every undecided row, takes none of the running season's.
        assert left == [
            WAITING_OID,
            INSIDE_OID,
            CONFIRMED_OID,
            DECIDED_INSIDE_OID,
            DECIDED_UNDATED_OID,
        ]


class TestTheSaisonsOwnEnd:
    async def test_it_takes_every_undecided_row_whatever_the_pupil_answered(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, status="past") as (database, _):
            await sweep(database)

            erasures = await deletions_of(database, "retention.registrierungen")
            left = await standing(database)

        # The older season's end first, then this season's decline clock's one write and its end's: its four undecided
        # rows, confirmed or not.
        assert [(saison, count) for _, saison, count, _ in erasures] == [(OTHER_SAISON_ID, 1), (SAISON_ID, 2), (SAISON_ID, 4)]
        # The two declined ones the decline clock leaves: the season's end takes no decided row.
        assert left == [DECIDED_INSIDE_OID, DECIDED_UNDATED_OID]


async def seat_the_team(database: AsyncDatabase) -> None:
    """Every seat of the club's row held and confirmed."""

    seats = {
        seat: kontaktperson_document(seat.capitalize(), email=f"{seat}@example.org", phone="+49 69 90009111", confirmed_at=MAILED_ON_THE_MARK)
        for seat in ("trainer", "ansprechperson", "stellvertretung")
    }
    await database[Collection.SAISON_TEAMS].update_one({"team_id": TEAM_OID}, {"$set": {"kontakte": {**seats, "trainer_is_also": None}}})


def match_of(nr: int, phase: str, team_id: ObjectId, *, ergebnis: str | None = "2:1") -> dict[str, Any]:
    """The club's match against another, over unless `ergebnis` is `None`."""

    return spiel_document(
        spiel_id=ObjectId(),
        saison_id=SAISON_ID,
        spiel_nr=nr,
        spieltag_id=ObjectId(),
        saison_phase=phase,
        team1={"team_id": team_id, "tore": None if ergebnis is None else 2},
        team2={"team_id": ObjectId(), "tore": None if ergebnis is None else 1},
        ergebnis=ergebnis,
    )


class TestTheTeamsReminder:
    async def test_the_two_signatories_are_told_after_three_days_and_then_once_a_week(self, mongo_replica_set_url: str):
        """Sent every hour, or never, nothing else shows it: the pass runs unwatched and a pupil waiting says nothing."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            await seat_the_team(database)
            owed = []
            for now in (NOW - timedelta(days=1), NOW, NOW + timedelta(hours=1), NOW + timedelta(days=6), NOW + timedelta(days=7)):
                await sweep(database, now=now)
                owed.append(await database[Collection.OUTBOX].count_documents({"kind": "registrierung_reminder"}))
            told = await database[Collection.OUTBOX].distinct("to")

        assert owed == [0, 2, 2, 2, 4]
        assert told == ["ansprechperson@example.org", "stellvertretung@example.org"]

    @pytest.mark.parametrize(
        ("to_come", "owed"),
        [
            pytest.param([match_of(2, "halbfinale", TEAM_OID, ergebnis=None)], 2, id="in a knockout match to come"),
            pytest.param([match_of(2, "gruppenphase", ObjectId(), ergebnis=None)], 2, id="done while the groups still play"),
            pytest.param([match_of(2, "halbfinale", ObjectId(), ergebnis=None)], 0, id="out"),
            pytest.param([], 0, id="the season played out"),
        ],
    )
    async def test_a_team_with_no_match_to_come_is_not_reminded(self, mongo_replica_set_url: str, to_come: list[dict[str, Any]], owed: int):
        """Every week until the season's end, two pupils would be asked to admit players to a squad that never plays again."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            await seat_the_team(database)
            await database[Collection.SPIELE].insert_many([match_of(1, "gruppenphase", TEAM_OID), *to_come])
            await sweep(database)
            reminders = await database[Collection.OUTBOX].count_documents({"kind": "registrierung_reminder"})

        assert reminders == owed


class TestOneRowHoldsBackNoOther:
    """One case per write the call makes: with the site's isolation gone the whole call raises, every hour."""

    async def test_a_refused_retention_row_leaves_its_rows_and_stops_no_later_clock(self, mongo_replica_set_url: str):
        """No deletion stands without its row, and a clock that raised would end the pass ahead of every clock behind it."""

        async with on_a_league(mongo_replica_set_url, mutates_schema=True) as (database, _):
            await refuse_writes_breaking(
                database, Collection.ACTION_LOG, {"properties": {"action": {"not": {"enum": ["retention.registrierungen"]}}}}
            )
            answer = await sweep(database)

            left = await standing(database)

        # The past season's end, then the running season's two clocks.
        assert answer.failed == 3
        assert {OTHER_SAISON_OID, DECLINED_OID, EXPIRED_OID} <= set(left)


async def through_the_app(url: str, path: str, *, auth: Mapping[str, str]) -> tuple[int, list[Mapping[str, Any]]]:
    """One call over the wire, so the guard, the system binder and the route template all run."""

    database_name = build_test_config().db_base_name

    async with a_clean_database(url, database_name) as (_, database):
        await database[Collection.SAISONS].insert_many([saison(SAISON_ID, "active"), saison(OTHER_SAISON_ID, "past")])
        await database[Collection.REGISTRIERUNGEN].insert_one(
            registrierung(EXPIRED_OID, confirmation=confirmation(EXPIRED_OID, deadline=YESTERDAY))
        )

        async with app_client(url, app=app_under_test(), now=NOW) as http:
            response = await http.post(f"/api{path}", json=None, headers=dict(auth))

        return response.status_code, await database[Collection.ACTION_LOG].find({"action": "retention.registrierungen"}).to_list(length=None)


class TestTheSystemTierOverTheWire:
    async def test_the_erasure_answers_on_the_system_tier_and_writes_its_row(self, mongo_replica_set_url: str):
        status, rows = await through_the_app(mongo_replica_set_url, "/registrierungen/sweep", auth=SYSTEM_AUTH)

        assert status == 200
        assert [(row["by"], row["saison_id"], row["count"]) for row in rows] == [("system", SAISON_ID, 1)]
