"""The consent table the rule publishing a person's name is judged against, where Mongo evaluates it."""

from collections.abc import AsyncIterator, Mapping
from typing import Any, Final, NamedTuple

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.spieler.services import build_spieler_pipeline
from app.core.crud import aggregate_many_from_db
from tests.database import held_corpus, shared_client
from tests.documents import saison_spieler_document, spieler_document
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_name_is_public_table_test")

SAISON = "2026"
TEAM_OID = ObjectId("6890a1b2c3d4e5f607410001")

CONFIRMED = "2026-01-20"

# One pair of names for every row: what a case here decides is whether the pair is served at all,
# and distinct names would only make two failures look different.
FIRST_NAME = "Maxim"
LAST_NAME = "Müller"
INITIAL = "M."

# Outside `FLEinwilligung`'s Literal, and stored anyway: the predicate is read against documents, so
# a value of the shape before is a state it has to answer rather than one it may assume away.
UNKNOWN = "kader_public"

# A key the document does not carry, which is what `$type` answering "missing" is. `FLEinwilligung`
# requires both keys, so no save stores a record short of either; a hand edit or a migration can.
ABSENT: Final = "<no such key>"


class EinwilligungCase(NamedTuple):
    """One stored state a public read meets, and whether the person's name is published there."""

    case: str
    einwilligung: Mapping[str, Any] | None
    published: bool


def _record(website_name: Any, confirmed_at: Any) -> dict[str, Any]:
    record = {"website_name": website_name, "confirmed_at": confirmed_at}

    return {key: value for key, value in record.items() if value is not ABSENT}


# Written by hand, since one derived from the rule would compare it with itself, over the three inputs it reads: the
# record's presence, its `website_name`, and whether `confirmed_at` is stamped, each key's own absence among its states.
NAME_IS_PUBLIC: Final[tuple[EinwilligungCase, ...]] = (
    EinwilligungCase("no record at all", None, False),
    EinwilligungCase("given, confirmed", _record(True, CONFIRMED), True),
    EinwilligungCase("given, unconfirmed", _record(True, None), False),
    EinwilligungCase("given, no stamp key", _record(True, ABSENT), False),
    EinwilligungCase("withheld, confirmed", _record(False, CONFIRMED), False),
    EinwilligungCase("withheld, unconfirmed", _record(False, None), False),
    EinwilligungCase("withheld, no stamp key", _record(False, ABSENT), False),
    EinwilligungCase("no boolean, confirmed", _record(UNKNOWN, CONFIRMED), False),
    EinwilligungCase("no boolean, unconfirmed", _record(UNKNOWN, None), False),
    EinwilligungCase("no boolean, no stamp key", _record(UNKNOWN, ABSENT), False),
    EinwilligungCase("no name key, confirmed", _record(ABSENT, CONFIRMED), False),
    EinwilligungCase("no name key, unconfirmed", _record(ABSENT, None), False),
    EinwilligungCase("no name key, no stamp key", _record(ABSENT, ABSENT), False),
)

CASE_IDS = [case.case for case in NAME_IS_PUBLIC]


def _oid(position: int) -> ObjectId:
    return ObjectId(f"6890a1b2c3d4e5f6074100{position:02d}")


def _oid_for(case: EinwilligungCase) -> ObjectId:
    return _oid(NAME_IS_PUBLIC.index(case) + 10)


def _nummer_for(case: EinwilligungCase) -> str:
    """The row's shirt, which is how the squad read's answer is told apart: it carries no record id."""

    return str(NAME_IS_PUBLIC.index(case) + 1)


@pytest.mark.db
class TestTheKaderPipelineAnswersTheSameTable:
    """`build_spieler_pipeline`'s `$cond`, which the referees' join projects too, judged where Mongo evaluates it."""

    async def _rows(self, url: str) -> list[Mapping[str, Any]]:
        return await aggregate_many_from_db(
            collection=shared_client(url)[DATABASE_NAME].saison_spieler,
            pipeline=build_spieler_pipeline(team_id=TEAM_OID, saison_id=SAISON),
        )

    @pytest.mark.parametrize("case", NAME_IS_PUBLIC, ids=CASE_IDS)
    async def test_the_projection_answers_the_table(self, seeded_url: str, case: EinwilligungCase):
        """A published row is found by its number; a withheld one serves none, so its number is nowhere in the read."""

        numbered = {row["nummer"]: row for row in await self._rows(seeded_url) if row["nummer"] is not None}

        if case.published:
            assert (numbered[_nummer_for(case)]["first_name"], numbered[_nummer_for(case)]["last_name"]) == (FIRST_NAME, INITIAL)
        else:
            assert _nummer_for(case) not in numbered


@pytest.fixture(scope="module")
async def seeded_url(mongo_replica_set_url: str) -> AsyncIterator[str]:
    """One person per row of the table, each holding a name and a live squad row in one team's season."""

    async def seed(database: AsyncDatabase) -> None:
        # Each case's record laid over the builder's own: the table holds records no model reads, a missing one among them.
        await database.spieler.insert_many(
            [{**spieler_document(_oid_for(case), FIRST_NAME, LAST_NAME), "einwilligung": case.einwilligung} for case in NAME_IS_PUBLIC]
        )
        await database.saison_spieler.insert_many(
            [
                saison_spieler_document(_oid_for(case), SAISON, TEAM_OID, nummer=_nummer_for(case), position="Angriff", stufe="Q3")
                for case in NAME_IS_PUBLIC
            ]
        )

    async with held_corpus(
        mongo_replica_set_url,
        DATABASE_NAME,
        seed,
        constraints=False,
        stores_a_refused_shape="consent records of every shape the table judges, ones no model reads among them",
    ):
        yield mongo_replica_set_url
