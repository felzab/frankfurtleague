from collections.abc import AsyncGenerator, Mapping, Sequence
from contextlib import asynccontextmanager
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.codes import Code
from app.core.collections import Collection
from tests.database import a_clean_database
from tests.documents import confirmed_kenntnisnahme, rules_document, saison_document, saison_team_document, spiel_document, team_document
from tests.isolation import refused_code
from tests.outbox import MAIL_NOW
from tests.stored import the_row
from tests.team_writes import record_the_austritt, save_the_team
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_saison_team_write_test")

SAISON_ID = "2026"

ADLER = ObjectId("6890a1b2c3d4e5f607250001")
BIEBER = ObjectId("6890a1b2c3d4e5f607250002")

# Two groups of two, so the move into Bieber's group has room for Adler.
NUMBER_OF_GRUPPEN = 2
TEAMS_PER_GRUPPE = 2

RULES = rules_document(number_of_gruppen=NUMBER_OF_GRUPPEN, teams_per_gruppe=TEAMS_PER_GRUPPE, allowed_stufen=["E1", "Q1"])

PLAYED_AS = {ADLER: ("Adler-Schule", "ASX"), BIEBER: ("Bieber", "BIX")}

AUSTRITT = {"type": "rueckzug", "reason": "Zu wenige Spieler", "date": "2026-04-01"}

# The German day every write here is judged on, past the season's start, which `saison_document` sets to 2026-01-01.
TODAY = "2026-04-15"
# The day before that start.
BEFORE_THE_START = "2025-12-31"

SPIELTAG_OID = ObjectId("6890a1b2c3d4e5f6072500f1")


def junction_document(team_id: ObjectId, gruppe: str, kontakte: dict[str, Any] | None = None) -> dict[str, Any]:
    name, shorthand = PLAYED_AS[team_id]

    return saison_team_document(SAISON_ID, team_id, name, shorthand, gruppe=gruppe, kontakte=kontakte)


def team_spiel_document(team_id: ObjectId, side: str) -> dict[str, Any]:
    """What the move gate counts is one drawn side; every other field is null, so no other rule can answer for the refusal."""

    return spiel_document(
        spiel_id=ObjectId(),
        saison_id=SAISON_ID,
        spiel_nr=1,
        spieltag_id=SPIELTAG_OID,
        **{side: {"team_id": team_id, "tore": None}},
    )


@asynccontextmanager
async def on_a_saison(
    url: str,
    *,
    saison_status: str = "future",
    spiele: Sequence[dict[str, Any]] = (),
    seeded_kontakte: dict[str, Any] | None = None,
) -> AsyncGenerator[AsyncDatabase]:
    """`future` by default, the one status a group move is open in, so a refusal is the gate its case names."""

    async with a_clean_database(url, DATABASE_NAME) as (_, database):
        await database[Collection.SAISONS].insert_one(saison_document(SAISON_ID, saison_status, rules=dict(RULES)))
        await database[Collection.TEAMS].insert_one(team_document(ADLER, "Adler", "ADL"))
        await database[Collection.SAISON_TEAMS].insert_many(
            [junction_document(ADLER, "A", kontakte=seeded_kontakte), junction_document(BIEBER, "B")]
        )
        if spiele:
            await database[Collection.SPIELE].insert_many(list(spiele))

        yield database


async def call_put(database: AsyncDatabase, austritt: dict[str, Any], *, today: str = TODAY, version: int | None = None) -> None:
    await record_the_austritt(database, austritt, team_id=ADLER, saison_id=SAISON_ID, today=today, germany_now=MAIL_NOW, version=version)


async def stored_row(database: AsyncDatabase, team_id: ObjectId = ADLER) -> Mapping[str, Any]:
    return await the_row(
        database, Collection.SAISON_TEAMS, {"saison_id": SAISON_ID, "team_id": team_id}, f"the seed holds no junction row for {team_id}"
    )


class TestRecordingAnAustrittFromTheSaison:
    """An austritt is the only way out of a season -- there is no delete -- and it writes the record without moving anyone."""

    async def test_one_that_stands_is_corrected_telling_nobody_and_only_by_a_page_that_read_it(self, mongo_replica_set_url: str):
        """A second round of mails would tell every opponent and pupil that the club has left again."""

        corrected = {"type": "disqualifikation", "reason": "Nicht angetreten", "date": "2026-05-01"}

        async with on_a_saison(mongo_replica_set_url, seeded_kontakte=dict(KONTAKTE), spiele=[team_spiel_document(ADLER, "team1")]) as database:
            await call_put(database, dict(AUSTRITT))
            told = await database[Collection.OUTBOX].count_documents({})
            code = await refused_code(call_put(database, corrected, version=0))
            left_standing = (await stored_row(database))["austritt"]
            await call_put(database, corrected)

            row, told_after = await stored_row(database), await database[Collection.OUTBOX].count_documents({})

        assert (code, left_standing) == (Code.VERSION_STALE, AUSTRITT)
        assert row["austritt"] == corrected
        assert (told > 0, told_after) == (True, told)

    async def test_a_finished_saison_refuses_it_and_writes_nothing(self, mongo_replica_set_url: str):
        """`saison_past`: an exit recorded on a finished season would move its table and podium after the fact."""

        async with on_a_saison(mongo_replica_set_url, saison_status="past") as database:
            before = await stored_row(database)
            code, after = await refused_code(call_put(database, dict(AUSTRITT))), await stored_row(database)

        assert code == Code.SAISON_PAST
        assert after == before, "a refused write changed the row"

    async def test_before_the_start_it_is_taken_from_the_draw_on(self, mongo_replica_set_url: str):
        """Undrawn, another club takes the place, and an exit would leave the draw fielding one that has left."""

        async with on_a_saison(mongo_replica_set_url) as database:
            code, undrawn = await refused_code(call_put(database, dict(AUSTRITT), today=BEFORE_THE_START)), await stored_row(database)
            await database[Collection.SPIELE].insert_one(team_spiel_document(ADLER, "team2"))
            await call_put(database, dict(AUSTRITT), today=BEFORE_THE_START)

            drawn = await stored_row(database)

        assert (code, undrawn["austritt"]) == (Code.AUSTRITT_BEFORE_SPIELPLAN, None)
        assert drawn["austritt"] == AUSTRITT


class TestMovingATeamBetweenGruppen:
    @pytest.mark.parametrize("side", ["team1", "team2"])
    async def test_a_started_saison_with_a_spiel_drawn_refuses_it_and_writes_nothing(self, mongo_replica_set_url: str, side: str):
        """`entry_gruppe_locked`'s move lock through the route: the group phase is a round robin, so a move after the draw strands it."""

        async with on_a_saison(mongo_replica_set_url, saison_status="active", spiele=[team_spiel_document(ADLER, side)]) as database:
            code, row = await refused_code(save_the_team(database, team_id=ADLER, saison_id=SAISON_ID, gruppe="B")), await stored_row(database)

        assert code == Code.ENTRY_GRUPPE_LOCKED
        assert row["gruppe"] == "A"


# One filled-in block, reused: the shape is the payload's, so a field added to it fails here rather
# than at the first real write.
KONTAKTPERSON = {
    "first_name": "Anke",
    "last_name": "Koerner",
    "email": "a.koerner@example.net",
    "phone": "+49 171 3920000",
    "birth_date": "1984-05-09",
    "einwilligung": confirmed_kenntnisnahme(),
}

KONTAKTE = {
    "trainer": dict(KONTAKTPERSON),
    "ansprechperson": dict(KONTAKTPERSON),
    "stellvertretung": dict(KONTAKTPERSON),
    "trainer_is_also": "ansprechperson",
}


class TestTheKontakteBlockTheseWritesDoNotOwn:
    """A seat's write stores the block, and no `$set` here names a `kontakte` key, so the stored block stands."""

    async def test_a_stored_block_survives_a_gruppe_move(self, mongo_replica_set_url: str):
        async with on_a_saison(mongo_replica_set_url, seeded_kontakte=dict(KONTAKTE)) as database:
            await save_the_team(database, team_id=ADLER, saison_id=SAISON_ID, gruppe="B")

            row = await stored_row(database)

        assert row["gruppe"] == "B"
        assert row["kontakte"] == KONTAKTE

    async def test_a_stored_block_survives_an_austritt(self, mongo_replica_set_url: str):
        async with on_a_saison(mongo_replica_set_url, seeded_kontakte=dict(KONTAKTE)) as database:
            await call_put(database, dict(AUSTRITT))

            row = await stored_row(database)

        assert row["kontakte"] == KONTAKTE
