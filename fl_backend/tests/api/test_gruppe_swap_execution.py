from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import OperationFailure

from app.api.saisons.admin_router import swap_gruppen
from app.api.saisons.schemas import FLSwapGruppenPayload
from app.core import clock
from app.core.codes import Code
from app.core.collections import Collection
from app.core.crud import ANCHOR_FIELD, VERSION_FIELD
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_AUTH, grants_for_the_suite
from tests.database import DOCUMENT_VALIDATION_FAILED, a_clean_database, refuse_writes_breaking
from tests.documents import saison_document, saison_team_document, spiel_document
from tests.handles import wired
from tests.isolation import COMMITTED, SaisonsRunningARivalAfterTheSessionRead, outcome_of, refused_code
from tests.whole_database import everything_in
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_swap_test")


SAISON_ID = "2026"
ALPHA = ObjectId("6890a1b2c3d4e5f607210001")
BETA = ObjectId("6890a1b2c3d4e5f607210002")

# Group-mates: a rewritten fixture keeps an opponent that stays put, so the exchange shows on one side.
ALPHA_RIVAL = ObjectId("6890a1b2c3d4e5f60721000a")
BETA_RIVAL = ObjectId("6890a1b2c3d4e5f60721000b")

NAMES = {
    ALPHA: ("Alpha", "ALX"),
    BETA: ("Beta", "BEX"),
    ALPHA_RIVAL: ("Alpha-Rival", "ARX"),
    BETA_RIVAL: ("Beta-Rival", "BRX"),
}


def junction(team_id: ObjectId, gruppe: str) -> dict[str, Any]:
    """The season's own name and shorthand, which every read joins a side's name from and the swap never copies."""

    name, shorthand = NAMES[team_id]

    return saison_team_document(SAISON_ID, team_id, name, shorthand, gruppe=gruppe)


# The German day the swap is judged on; every season here starts the day after unless a case says so.
TODAY, TOMORROW = "2026-03-01", "2026-03-02"


def side(team_id: ObjectId) -> dict[str, Any]:
    """A side as `spiele` stores it before any result: the club and no goals, the name joined at read."""

    return {"team_id": team_id, "tore": None}


SPIELTAG = ObjectId("6890a1b2c3d4e5f6072100ff")
# The bracket's own, so a knockout fixture shares a matchday with nothing.
KNOCKOUT_SPIELTAG = ObjectId("6890a1b2c3d4e5f6072100fd")

# Past the round robin's, `uniq_saison_id_spiel_nr` holding one number to one fixture per season.
KNOCKOUT_SPIEL_NR = 9


def gruppen_spiel(spiel_nr: int, home: ObjectId, away: ObjectId, *, date: str | None = None) -> dict[str, Any]:
    return spiel_document(
        spiel_id=ObjectId(),
        saison_id=SAISON_ID,
        spiel_nr=spiel_nr,
        spieltag_id=SPIELTAG,
        date=date,
        team1=side(home),
        team2=side(away),
    )


def knockout_spiel(*, ergebnis: str | None) -> dict[str, Any]:
    return spiel_document(
        spiel_id=ObjectId(),
        saison_id=SAISON_ID,
        spiel_nr=KNOCKOUT_SPIEL_NR,
        spieltag_id=KNOCKOUT_SPIELTAG,
        saison_phase="viertelfinale",
        ergebnis=ergebnis,
    )


@asynccontextmanager
async def on_a_seeded_saison(
    url: str,
    *,
    spiele: list[dict[str, Any]] | None = None,
    saison_status: str = "active",
    start_date: str = TOMORROW,
    mutates_schema: bool = False,
) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """`mutates_schema=True` where the case attaches a validator."""

    async with a_clean_database(url, DATABASE_NAME, mutates_schema=mutates_schema) as (client, database):
        # The swap reads the status and the start alone.
        await database[Collection.SAISONS].insert_one(saison_document(SAISON_ID, saison_status, start_date=start_date))
        await database[Collection.SAISON_TEAMS].insert_many(
            [junction(ALPHA, "A"), junction(ALPHA_RIVAL, "A"), junction(BETA, "B"), junction(BETA_RIVAL, "B")]
        )
        if spiele:
            await database[Collection.SPIELE].insert_many(spiele)

        yield database, client


async def call_swap(
    database: AsyncDatabase,
    client: AsyncMongoClient,
    team1_id: ObjectId,
    team2_id: ObjectId,
    *,
    saison_id: str = SAISON_ID,
    **replaced: Any,
) -> None:
    await swap_gruppen(
        saison_id=saison_id,
        swap_data=FLSwapGruppenPayload(team1_id=team1_id, team2_id=team2_id),
        **wired(swap_gruppen, database, **replaced),
        db=client,
        today=TODAY,
        germany_now=clock.german_instant(TODAY, "12:00:00"),
    )


async def gruppen_now(database: AsyncDatabase) -> dict[ObjectId, str]:
    """Read outside any transaction — what a later request would see."""

    rows = await database[Collection.SAISON_TEAMS].find({"saison_id": SAISON_ID}).to_list(length=None)

    return {row["team_id"]: row["gruppe"] for row in rows}


async def sides_now(database: AsyncDatabase) -> dict[int, tuple[ObjectId | None, ObjectId | None]]:
    rows = await database[Collection.SPIELE].find({"saison_id": SAISON_ID}).to_list(length=None)

    return {row["spiel_nr"]: ((row["team1"] or {}).get("team_id"), (row["team2"] or {}).get("team_id")) for row in rows if "spiel_nr" in row}


async def spiele_now(database: AsyncDatabase) -> dict[int, dict[str, Any]]:
    rows = await database[Collection.SPIELE].find({"saison_id": SAISON_ID}).to_list(length=None)

    return {row["spiel_nr"]: row for row in rows if "spiel_nr" in row}


# Each drawn against their own group's rival, neither dated, so the season has not started.
DRAWN_ROUND_ROBIN = [gruppen_spiel(1, ALPHA, ALPHA_RIVAL), gruppen_spiel(2, BETA_RIVAL, BETA)]

# The round robin and a fixture of neither club, each with its ground and referee booked, and a bracket slot naming one
# of the two: a rewrite filtered on the season, or reaching past the group phase, shows on one of them.
BOOKED_LEAGUE = [
    *(
        {**spiel, "spielort": {"spielort_id": ObjectId(), "mietpreis": 80}, "schiedsrichter": {"schiedsrichter_id": ObjectId(), "payment": 20}}
        for spiel in (*DRAWN_ROUND_ROBIN, gruppen_spiel(3, ALPHA_RIVAL, BETA_RIVAL))
    ),
    {**knockout_spiel(ergebnis=None), "team1": side(ALPHA), "team2": None},
]


def uncounted(spiel: Mapping[str, Any]) -> dict[str, Any]:
    """A fixture without its write count and its anchor count, which a write raises and no reader shows."""

    return {key: value for key, value in spiel.items() if key not in (VERSION_FIELD, ANCHOR_FIELD)}


class TestASwapExchangesTheTwoTeamsAndNothingElse:
    async def test_the_rows_and_the_drawn_sides_exchange_and_everything_else_stands(self, mongo_replica_set_url: str):
        """A booking precedes the start, the swap's one lock, so each club inherits the other's booked schedule."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=BOOKED_LEAGUE) as (database, client):
            before = await spiele_now(database)
            await call_swap(database, client, ALPHA, BETA)
            gruppen = await gruppen_now(database)
            after = await spiele_now(database)

        assert gruppen == {ALPHA: "B", ALPHA_RIVAL: "A", BETA: "A", BETA_RIVAL: "B"}, "the two clubs' rows did not exchange their groups"
        assert {nr: uncounted(spiel) for nr, spiel in after.items()} == {
            **{nr: uncounted(spiel) for nr, spiel in before.items()},
            1: {**uncounted(before[1]), "team1": side(BETA)},
            2: {**uncounted(before[2]), "team2": side(ALPHA)},
        }, (
            "the fixtures: each club takes over the other's drawn sides, on both slots, keeping the opponent, the matchday, the "
            "date and the bookings; a fixture of neither club and a bracket side, a statement about the club, stand"
        )

    async def test_the_log_row_names_both_clubs(self, mongo_replica_set_url: str):
        """The swap is the season's act on two clubs, so its one row names both, which the Protokoll's search then finds."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=list(DRAWN_ROUND_ROBIN)) as (database, client):
            await call_swap(database, client, ALPHA, BETA)
            rows = await database[Collection.ACTION_LOG].find({"action": "saison.gruppen_swapped"}).to_list(length=None)

        assert [(row["saison_id"], row["label"]) for row in rows] == [(SAISON_ID, "Alpha · Beta")]


class TestWhatTheSwapJudgesBeforeItsFirstWrite:
    async def test_a_malformed_saison_id_is_a_404_and_writes_nothing(self, mongo_replica_set_url: str):
        """Over the wire, since a width constraint on the path would answer 422 where an id of another width names no season."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=list(DRAWN_ROUND_ROBIN)) as (database, _):
            await database[Collection.GRANTS].insert_many(grants_for_the_suite())
            before = await everything_in(database)
            async with app_client(mongo_replica_set_url, app=app_under_test(DATABASE_NAME)) as http:
                response = await http.post(
                    f"/api/saisons/{SAISON_ID}0/gruppen/swap", json={"team1_id": str(ALPHA), "team2_id": str(BETA)}, headers=dict(ADMIN_AUTH)
                )
            after = await everything_in(database)

        assert (response.status_code, response.json()["error_code"]) == (404, Code.DOCUMENT_NOT_FOUND)
        assert after == before


class TestTheDrawnSpieleMoveWithTheTeams:
    """The shape the round robin cannot hold beside the fold above."""

    async def test_a_spiel_between_the_two_teams_exchanges_both_sides(self, mongo_replica_set_url: str):
        """Both clubs in one fixture: the passes are disjoint, so the second never swaps back what the first wrote."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=[gruppen_spiel(1, ALPHA, BETA)]) as (database, client):
            await call_swap(database, client, ALPHA, BETA)
            spiele = await spiele_now(database)

        assert spiele[1]["team1"] == side(BETA)
        assert spiele[1]["team2"] == side(ALPHA)


class TestAMidFlightFailureTakesBothWritesBack:
    async def test_neither_row_moves_when_the_second_write_is_refused(self, mongo_replica_set_url: str):
        """A narrower `$jsonSchema` refuses group A, so the second write fails inside an already-changed transaction."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=list(DRAWN_ROUND_ROBIN), mutates_schema=True) as (database, client):
            await refuse_writes_breaking(database, Collection.SAISON_TEAMS, {"properties": {"gruppe": {"enum": ["B", "C", "D"]}}})

            with pytest.raises(OperationFailure) as failure:
                await call_swap(database, client, ALPHA, BETA)

            stored = await gruppen_now(database)
            sides = await sides_now(database)

        code = failure.value.code

        # Asserted on the code, so this cannot pass because something else failed before either write.
        assert code == DOCUMENT_VALIDATION_FAILED, f"expected the validator to refuse the second write, got code {code}"
        # The validator admits B, so Alpha reading A can only mean the first write was taken back.
        assert stored == {ALPHA: "A", ALPHA_RIVAL: "A", BETA: "B", BETA_RIVAL: "B"}
        # The rewrite runs before either junction write, so it has stood longest when the abort arrives.
        assert sides == {1: (ALPHA, ALPHA_RIVAL), 2: (BETA_RIVAL, BETA)}, "the fixture rewrite survived a rolled-back swap"


class TestTheRefusalsReadTheRealDocuments:
    async def test_a_past_saison_is_refused(self, mongo_replica_set_url: str):
        """Nothing has been played, so the season being over is the only thing refusing this."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=list(DRAWN_ROUND_ROBIN), saison_status="past") as (database, client):
            code = await refused_code(call_swap(database, client, ALPHA, BETA))
            sides = await sides_now(database)

        assert code == Code.SAISON_PAST
        assert sides == {1: (ALPHA, ALPHA_RIVAL), 2: (BETA_RIVAL, BETA)}, "a refused swap rewrote a fixture"

    async def test_a_saison_starting_today_closes_the_window(self, mongo_replica_set_url: str):
        """The start lock, the swap's one: a swap on the season's first day would hand a club's fixtures to another as they are played."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=list(DRAWN_ROUND_ROBIN), start_date=TODAY) as (database, client):
            code = await refused_code(call_swap(database, client, ALPHA, BETA))
            stored = await gruppen_now(database)
            sides = await sides_now(database)

        assert code == Code.SWAP_SAISON_STARTED
        assert stored[ALPHA] == "A" and stored[BETA] == "B", "a refused swap moved a junction row"
        assert sides == {1: (ALPHA, ALPHA_RIVAL), 2: (BETA_RIVAL, BETA)}, "a refused swap rewrote a fixture"

    async def test_a_team_that_left_keeps_its_gruppe(self, mongo_replica_set_url: str):
        """Swapped, it is drawn against clubs its exit never told, and each expects a match."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=list(DRAWN_ROUND_ROBIN)) as (database, client):
            austritt = {"type": "rueckzug", "reason": "Zu wenige Spieler", "date": TODAY}
            await database[Collection.SAISON_TEAMS].update_one({"team_id": BETA}, {"$set": {"austritt": austritt}})
            code = await refused_code(call_swap(database, client, ALPHA, BETA))
            sides = await sides_now(database)

        assert code == Code.SWAP_TEAM_DEPARTED
        assert sides == {1: (ALPHA, ALPHA_RIVAL), 2: (BETA_RIVAL, BETA)}, "a refused swap rewrote a fixture"

    async def test_a_spiel_dated_today_does_not_start_the_saison(self, mongo_replica_set_url: str):
        """The start is the season's date and never a match's: the day before it, the swap runs whatever is dated."""

        async with on_a_seeded_saison(
            mongo_replica_set_url,
            spiele=[gruppen_spiel(1, ALPHA, ALPHA_RIVAL, date=TODAY), gruppen_spiel(2, BETA_RIVAL, BETA)],
        ) as (database, client):
            await call_swap(database, client, ALPHA, BETA)
            stored = await gruppen_now(database)

        assert stored[ALPHA] == "B" and stored[BETA] == "A"


class TestAStartMovedUnderTheSwapIsJudgedAgain:
    """The season has not started when the swap judges, and has when it writes: `PATCH /saisons` moved its start."""

    async def test_the_swap_is_refused_on_the_start_moved_under_it(self, mongo_replica_set_url: str):
        """Drop the season's anchor from `swap_gruppen` and this fails: the swap reads the start and writes only the clubs' rows."""

        async with on_a_seeded_saison(mongo_replica_set_url, spiele=list(DRAWN_ROUND_ROBIN)) as (database, client):

            async def move_the_start_to_today() -> None:
                # The season patch's own write, the one document both share.
                await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"start_date": TODAY}})

            saisons = SaisonsRunningARivalAfterTheSessionRead(database[Collection.SAISONS], move_the_start_to_today)
            outcome = await outcome_of(call_swap(database, client, ALPHA, BETA, saisons_collection=saisons))
            stored = await gruppen_now(database)

        assert outcome != COMMITTED, "the swap committed on a start it judged before the patch moved it"
        assert outcome == Code.SWAP_SAISON_STARTED
        assert stored == {ALPHA: "A", ALPHA_RIVAL: "A", BETA: "B", BETA_RIVAL: "B"}
