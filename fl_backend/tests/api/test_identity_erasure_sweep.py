"""The season-after rule's run, against the shipped indexes and the whole database."""

import logging
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any, Final

import pytest
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.identity.crud import erasure_due_page, saison_statuses
from app.core.codes import Code
from app.core.collections import Collection
from app.core.logging import JSONFormatter
from tests.acts import deletions_of
from tests.app_client import app_client, app_under_test
from tests.config import SYSTEM_AUTH
from tests.database import a_clean_database, refuse_writes_breaking
from tests.documents import (
    kontakte_document,
    kontaktperson_document,
    saison_team_document,
    schiedsrichter_document,
)
from tests.erasure_sweep_corpus import (
    NOW,
    TEAM_OID,
    a_due_pupil,
    a_spielbericht_naming,
    address_of,
    kader_row,
    numbered,
    pupil,
    registrierung,
    run,
    seeded,
    the_league,
)
from tests.isolation import InterleavedCollection, Rival
from tests.whole_database import where_held
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_erasure_sweep_test")
PATH = "/api/identity/erasure/sweep"

TODAY = "2026-04-01"

# The latest ended season: the rule keeps a squad row in it and in every later one.
JUST_ENDED = "2025"


@asynccontextmanager
async def on_a_league(url: str, *, mutates_schema: bool = False) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The shipped indexes, the seasons and one team."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True, mutates_schema=mutates_schema) as (client, database):
        await the_league(database)

        yield database, client


# A schema no seeded report meets, so any write to one is refused and a pupil no report names passes.
NO_SPIELBERICHT_WRITTEN: Final = {"required": ["a_field_no_report_holds"]}


def counts(answer: Any) -> dict[str, Any]:
    return answer.model_dump()


# Past any population a case seeds, so the read names every due pupil at once.
WHOLE = 1000


async def population(database: AsyncDatabase) -> list[Any]:
    page = await erasure_due_page(
        await saison_statuses(saisons_collection=database[Collection.SAISONS]),
        size=WHOLE,
        spieler_collection=database[Collection.SPIELER],
        registrierungen_collection=database[Collection.REGISTRIERUNGEN],
    )

    return [row["_id"] for row in page]


def written_after_the_population_read(database: AsyncDatabase, rival: Rival) -> InterleavedCollection:
    """The pupils' collection, writing `rival` once the run's population read has answered and before any pupil's own transaction."""

    # The population read is the run's first `aggregate` of the pupils, and the rival runs once.
    return InterleavedCollection(database[Collection.SPIELER], rival, after="aggregate")


# --- The population: whom the read names, before any transaction re-judges them.

TWO_SAISONS_BACK = numbered(1)
DECLINED_ALONE = numbered(2)
LIVE_IN_THE_SAISON_JUST_ENDED = numbered(3)
RETIRED_IN_THE_SAISON_JUST_ENDED = numbered(4)
IN_THE_RUNNING_SAISON = numbered(5)
IN_THE_PLANNED_SAISON = numbered(6)
WITH_A_PENDING_REGISTRIERUNG = numbered(7)

PENDING = "thessaly.okonkwo@beispielschule.example.org"

LABELS = {
    TWO_SAISONS_BACK: "a squad row two seasons back alone",
    DECLINED_ALONE: "a declined registration alone",
    LIVE_IN_THE_SAISON_JUST_ENDED: "a live row in the season just ended",
    RETIRED_IN_THE_SAISON_JUST_ENDED: "a retired row in the season just ended",
    IN_THE_RUNNING_SAISON: "a row in the running season",
    IN_THE_PLANNED_SAISON: "a row in the planned season",
    WITH_A_PENDING_REGISTRIERUNG: "a pending registration",
}


async def a_league_of_every_kind(database: AsyncDatabase) -> None:
    await database[Collection.SPIELER].insert_many(
        [pupil(spieler_id, address_of(position)) for position, spieler_id in enumerate(LABELS, start=1)]
    )
    await database[Collection.SPIELER].update_one({"_id": WITH_A_PENDING_REGISTRIERUNG}, {"$set": {"email": PENDING}})
    await database[Collection.SAISON_SPIELER].insert_many(
        [
            kader_row(TWO_SAISONS_BACK, "2024"),
            kader_row(LIVE_IN_THE_SAISON_JUST_ENDED, JUST_ENDED),
            # Retired as removing a player leaves the row; only the erasure deletes one.
            kader_row(RETIRED_IN_THE_SAISON_JUST_ENDED, JUST_ENDED, inactive_since="2025-03-01"),
            kader_row(IN_THE_RUNNING_SAISON, "2026"),
            kader_row(IN_THE_PLANNED_SAISON, "2027"),
        ]
    )
    await database[Collection.REGISTRIERUNGEN].insert_many(
        [
            registrierung(numbered(101), address_of(2), declined=True),
            registrierung(numbered(102), PENDING),
        ]
    )


class TestThePopulation:
    async def test_it_names_the_pupils_the_rule_makes_due_and_no_other(self, mongo_replica_set_url: str):
        """Each pupil stands for one arm of the rule; a kept one appearing names the arm that broke."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            await a_league_of_every_kind(database)

            found = [LABELS.get(spieler_id, str(spieler_id)) for spieler_id in await population(database)]

        assert found == [LABELS[TWO_SAISONS_BACK], LABELS[DECLINED_ALONE]]


# --- The run.

ADDRESS = "quirinus.vandersloot@beispielschule.example.org"
REACHED = numbered(11)
REACHED_ROWS = (numbered(12), numbered(13))
REACHED_REGISTRIERUNG = numbered(14)
SEAT_ROW = numbered(15)
SCHIEDSRICHTER = numbered(16)
GRANT = numbered(17)


async def one_address_in_four_roles(database: AsyncDatabase) -> None:
    """A due pupil, and a contact seat, a referee row and a grant held at the same address."""

    await database[Collection.SPIELER].insert_one(pupil(REACHED, ADDRESS, last_name="Pupillensloot"))
    await database[Collection.SAISON_SPIELER].insert_many(
        [kader_row(REACHED, saison_id, _id=row_id) for saison_id, row_id in zip(("2023", "2024"), REACHED_ROWS, strict=True)]
    )
    await database[Collection.REGISTRIERUNGEN].insert_one(
        registrierung(REACHED_REGISTRIERUNG, ADDRESS, declined=True, last_name="Pupillensloot")
    )
    await database[Collection.SAISON_TEAMS].insert_one(
        {
            "_id": SEAT_ROW,
            **saison_team_document(
                "2026",
                TEAM_OID,
                "Lindenschule",
                "LSX",
                kontakte=kontakte_document(
                    ansprechperson=kontaktperson_document("Quirinus", confirmed_at="2026-03-01", last_name="Sitzsloot", email=ADDRESS)
                ),
            ),
        }
    )
    await database[Collection.SCHIEDSRICHTER].insert_one(
        schiedsrichter_document(SCHIEDSRICHTER, email=ADDRESS, name="Quirinus Schiedssloot", default_payment=20, einwilligung=None)
    )
    await database[Collection.GRANTS].insert_one(
        {
            "_id": GRANT,
            "address": ADDRESS,
            "admin_tier": "administration",
            "effective_from": datetime(2026, 1, 1, tzinfo=UTC),
        }
    )


class TestThePupilsOwnDataAlone:
    async def test_the_pupil_goes_whole_and_every_other_role_at_the_address_stands(self, mongo_replica_set_url: str):
        """Run as the full erasure and this fails: the seat empties, the referee row and the grant go."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await one_address_in_four_roles(database)
            answer = await run(database, client)

            held = await where_held(database, "Pupillensloot", "Sitzsloot", "Schiedssloot", ADDRESS)

            answer, deletions = counts(answer), await deletions_of(database, "retention.spieler")

        assert deletions == [("system", JUST_ENDED, 1, None)]
        assert answer == {
            "completed_saison_id": JUST_ENDED,
            "spieler": 1,
            "saison_spieler": 2,
            "registrierungen": 1,
            "skipped": 0,
            "failed": 0,
        }
        assert held == {
            "Pupillensloot": [],
            "Sitzsloot": ["saison_teams"],
            "Schiedssloot": ["schiedsrichter"],
            ADDRESS: ["grants", "saison_teams", "schiedsrichter"],
        }


class TestEachPupilIsJudgedAgainInTheirOwnTransaction:
    @pytest.mark.parametrize(
        "rival",
        [
            pytest.param(lambda database: database[Collection.SAISON_SPIELER].insert_one(kader_row(numbered(1), "2026")), id="a squad row"),
            pytest.param(
                lambda database: database[Collection.REGISTRIERUNGEN].insert_one(registrierung(numbered(901), address_of(1))),
                id="a pending registration",
            ),
        ],
    )
    async def test_what_arrives_after_the_read_keeps_its_pupil(
        self, mongo_replica_set_url: str, rival: Callable[[AsyncDatabase], Awaitable[Any]]
    ):
        """Drop the re-judgement and this fails: the read named them due, and the erasure would take the new record too."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await seeded(database, a_due_pupil(1))
            pupils = written_after_the_population_read(database, lambda: rival(database))
            answer = await run(database, client, spieler_collection=pupils)

            answer, standing = counts(answer), await database[Collection.SPIELER].count_documents({"_id": numbered(1)})

        assert (answer["spieler"], answer["skipped"], standing) == (0, 1, 1)

    async def test_an_address_corrected_by_hand_is_erased_as_it_stands_now(self, mongo_replica_set_url: str):
        """Carry the read's address into the erasure and this fails: the pupil stands, and a stranger's registration goes."""

        corrected = "quintessa.neu@beispielschule.example.org"
        stranger = numbered(902)

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await seeded(database, a_due_pupil(1))
            # Another person's, at the address the pupil held when the run read them.
            await database[Collection.REGISTRIERUNGEN].insert_one(registrierung(stranger, address_of(1), declined=True, last_name="Fremd"))
            await database[Collection.REGISTRIERUNGEN].update_one({"_id": numbered(5001)}, {"$set": {"email": corrected}})

            async def correct_it() -> None:
                await database[Collection.SPIELER].update_one({"_id": numbered(1)}, {"$set": {"email": corrected}})

            answer = await run(database, client, spieler_collection=written_after_the_population_read(database, correct_it))

            answer, standing, registrierungen = (
                counts(answer),
                await database[Collection.SPIELER].count_documents({"_id": numbered(1)}),
                [row["_id"] for row in await database[Collection.REGISTRIERUNGEN].find().to_list(None)],
            )

        assert (answer["spieler"], answer["registrierungen"], standing) == (1, 1, 0)
        assert registrierungen == [stranger]


class TestOneRecordHoldsBackNobody:
    async def test_a_refused_erasure_is_counted_and_the_next_pupil_goes(self, mongo_replica_set_url: str, caplog: pytest.LogCaptureFixture):
        """A report refusing the pupil's repoint fails under strict validation: without the catch, the second pupil stands."""

        with caplog.at_level(logging.ERROR):
            async with on_a_league(mongo_replica_set_url, mutates_schema=True) as (database, _):
                await seeded(database, a_due_pupil(1), a_due_pupil(2), a_spielbericht_naming(1))
                await refuse_writes_breaking(database, Collection.SPIELBERICHTE, NO_SPIELBERICHT_WRITTEN)

                async with app_client(mongo_replica_set_url, app=app_under_test(DATABASE_NAME), now=NOW) as http:
                    response = await http.post(PATH, headers=SYSTEM_AUTH)

                status, answer = response.status_code, response.json()
                standing = await database[Collection.SPIELER].distinct("_id", {"email": {"$type": "string"}})

        assert status == 200, answer
        assert (answer["spieler"], answer["failed"]) == (1, 1)
        assert standing == [numbered(1)]
        failures = [record for record in caplog.records if getattr(record, "error_code", None) == Code.DATABASE_FAILED]
        assert [(getattr(record, "row_id", None), "WriteError" in getattr(record, "diagnosis", "")) for record in failures] == [
            (str(numbered(1)), True)
        ]
        # Neither the address nor the name, which the line would keep past the erasure it reports.
        lines = [JSONFormatter().format(record) for record in failures]
        assert not [line for line in lines if address_of(1) in line or "Quintessa" in line]


class TestNoJournalLine:
    async def test_the_run_writes_none(self, mongo_replica_set_url: str, caplog: pytest.LogCaptureFixture):
        """Repeating it by hand after a restore would erase the whole address, where the rule deletes the pupil again on its own."""

        with caplog.at_level(logging.INFO):
            async with on_a_league(mongo_replica_set_url) as (database, client):
                await seeded(database, a_due_pupil(1))

                erased_count = (await run(database, client)).spieler

        assert erased_count == 1
        assert "journal.act" not in [record.getMessage() for record in caplog.records]
