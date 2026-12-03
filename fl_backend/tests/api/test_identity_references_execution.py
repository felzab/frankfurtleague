from collections.abc import AsyncIterator, Mapping
from datetime import UTC, datetime
from typing import Any

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.codes import Code
from app.core.collections import Collection
from tests.app_client import app_client, app_under_test
from tests.config import SYSTEM_AUTH
from tests.database import a_clean_database, held_corpus
from tests.documents import (
    AUSTRITT,
    ban_document,
    bewerbung_document,
    confirmed_referee_document,
    kontakte_document,
    kontaktperson_document,
    new_schule_document,
    pupils_registrierung_document,
    saison_document,
    saison_team_document,
    spieler_document,
)
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_identity_references_test")
# A league holding no owner, beside the held corpus.
EMPTY_DATABASE = worker_database("fl_identity_references_empty_test")

PATH = "/api/identity/references"

PAST_SAISON = "2425"
ACTIVE_SAISON = "2526"
STAMP = "2026-01-20"

# One mailbox per kind of record, each held by that record alone, so an arm the read drops answers
# exactly its own address.
SEAT_PAST = "sitz.vergangen@schule.example.org"
SEAT_PAST_OPEN = "sitz.vergangen.offen@schule.example.org"
SEAT_OPEN = "sitz.offen@schule.example.org"
SEAT_EXITED = "sitz.ausgetreten@schule.example.org"
BEWERBUNG_OPEN = "bewerbung.offen@schule.example.org"
BEWERBUNG_UNCONFIRMED = "bewerbung.unbestaetigt@schule.example.org"
SPIELER = "spieler.anna@schule.example.org"
SCHIEDSRICHTER_RETIRED = "pfeife.ruhestand@schule.example.org"
REGISTERED = "rita.registriert@schule.example.org"
ADMIN = "verena.verwaltung@schule.example.org"
# Barred while the running season lasts, the one holding a referee record and the other nothing: a ban
# keeps no account, so the record alone decides.
BARRED_SCHIEDSRICHTER = "gesa.pfeife@schule.example.org"
BARRED = "gerda.gesperrt@schule.example.org"
# Today's address rule refuses a local part beyond ASCII, so no ban can be keyed under this one, and no
# record holds it: a ban keeping no account, it is judged as any other.
OUTSIDE_THE_RULE = "jürgen@schule.example.org"

REGISTERED_OPEN = "rita.offen@schule.example.org"
# Asked as an account may store it, so the answer is shown to keep the asker's spelling.
NOBODY = "Niemand.Hier@Example.COM"

# The league's owner, asked about nowhere: what lets the read answer at all.
OWNER = "olga.inhaberin@schule.example.org"

TEAM_OIDS = [ObjectId(f"6890a1b2c3d4e5f6079900{n:02d}") for n in range(1, 5)]
GRANT_OID = ObjectId("6890a1b2c3d4e5f607990051")

# One pass's batch, as the sweep sends it, one address in it twice. The retired pupil is asked in
# capitals against a row storing the fold, as every record stores it.
ASKED = [
    SEAT_PAST,
    SEAT_PAST_OPEN,
    SEAT_OPEN,
    SEAT_EXITED,
    NOBODY,
    BEWERBUNG_OPEN,
    BEWERBUNG_UNCONFIRMED,
    "Spieler.Anna@Schule.EXAMPLE.ORG",
    SCHIEDSRICHTER_RETIRED,
    REGISTERED,
    REGISTERED_OPEN,
    ADMIN,
    BARRED_SCHIEDSRICHTER,
    BARRED,
    OUTSIDE_THE_RULE,
    NOBODY,
]


def _seat(email: str, *, confirmed_at: str | None = STAMP) -> dict[str, Any]:
    return kontaktperson_document("Anna", confirmed_at=confirmed_at, email=email)


def _row(team_id: ObjectId, saison_id: str, shorthand: str, **fields: Any) -> dict[str, Any]:
    return saison_team_document(saison_id, team_id, f"Schule {shorthand}", shorthand, **fields)


async def _seed(database: AsyncDatabase) -> None:
    await database[Collection.SAISONS].insert_many([saison_document(PAST_SAISON, "past"), saison_document(ACTIVE_SAISON, "active")])
    await database[Collection.SAISON_TEAMS].insert_many(
        [
            _row(
                TEAM_OIDS[0],
                PAST_SAISON,
                "SVX",
                kontakte=kontakte_document(trainer=_seat(SEAT_PAST), ansprechperson=_seat(SEAT_PAST_OPEN, confirmed_at=None)),
            ),
            _row(TEAM_OIDS[1], ACTIVE_SAISON, "SOX", kontakte=kontakte_document(trainer=_seat(SEAT_OPEN, confirmed_at=None))),
            _row(TEAM_OIDS[2], ACTIVE_SAISON, "SWX", austritt=dict(AUSTRITT), kontakte=kontakte_document(trainer=_seat(SEAT_EXITED))),
        ]
    )
    await database[Collection.BEWERBUNGEN].insert_one(
        bewerbung_document(
            ObjectId(),
            ACTIVE_SAISON,
            "submitted",
            kontakte=kontakte_document(trainer=_seat(BEWERBUNG_OPEN), ansprechperson=_seat(BEWERBUNG_UNCONFIRMED, confirmed_at=None)),
            submitted_at="2026-01-01",
            confirmation_deadline="2026-01-15",
            schule=new_schule_document("Bewerberschule"),
        )
    )
    await database[Collection.SPIELER].insert_one(spieler_document(ObjectId(), "Anna", "Anders", email=SPIELER))
    await database[Collection.SCHIEDSRICHTER].insert_many(
        [
            confirmed_referee_document(ObjectId(), SCHIEDSRICHTER_RETIRED, "B. Ruhestand", confirmed_at=STAMP, inactive_since="2026-03-01"),
            confirmed_referee_document(ObjectId(), BARRED_SCHIEDSRICHTER, "G. Pfeife", confirmed_at=STAMP),
        ]
    )
    await database[Collection.REGISTRIERUNGEN].insert_many(
        [
            pupils_registrierung_document(
                ObjectId(), address, saison_id=ACTIVE_SAISON, team_id=TEAM_OIDS[0], token=address, confirmed=confirmed
            )
            for address, confirmed in ((REGISTERED, True), (REGISTERED_OPEN, False))
        ]
    )
    await database[Collection.BAN_LIST].insert_many(
        [ban_document(BARRED_SCHIEDSRICHTER, until=ACTIVE_SAISON), ban_document(BARRED, until=ACTIVE_SAISON)]
    )
    granted = datetime(2026, 1, 1, tzinfo=UTC)
    await database[Collection.GRANTS].insert_many(
        [
            {"_id": GRANT_OID, "address": ADMIN, "admin_tier": "administration", "effective_from": granted},
            {"_id": ObjectId(), "address": OWNER, "admin_tier": "owner", "effective_from": granted},
        ]
    )


async def _ask(url: str, identifiers: list[str], *, database_name: str = DATABASE_NAME) -> tuple[int, Mapping[str, Any]]:
    async with app_client(url, app=app_under_test(database_name)) as http:
        response = await http.post(PATH, headers=SYSTEM_AUTH, json={"identifiers": identifiers})

    return response.status_code, response.json()


# Module-scoped, under the shipped indexes: the case reading it writes nothing, which `held_corpus` keeps from being left
# as a claim.
@pytest.fixture(scope="module")
async def seeded_league(mongo_replica_set_url: str) -> AsyncIterator[str]:
    async with held_corpus(mongo_replica_set_url, DATABASE_NAME, _seed):
        yield mongo_replica_set_url


@pytest.mark.db
class TestWhatLetsAnAccountGo:
    async def test_the_answer_holds_each_once_in_the_spelling_asked_and_nothing_else(self, seeded_league: str):
        """One pass's batch through the MOUNTED route over the whole league.

        One request rather than one per address: a judgement mixing two addresses of one batch shows only in a batch.
        """

        assert await _ask(seeded_league, ASKED) == (
            200,
            {
                "unreferenced": [NOBODY, REGISTERED_OPEN, BARRED, OUTSIDE_THE_RULE],
            },
        )


@pytest.mark.db
class TestALeagueWithoutAnOwner:
    """An empty or foreign database answers every address unreferenced, and the sweep would delete every account on it."""

    async def test_the_whole_batch_is_refused(self, mongo_replica_set_url: str):
        async with a_clean_database(mongo_replica_set_url, EMPTY_DATABASE, constraints=True):
            status, body = await _ask(mongo_replica_set_url, [NOBODY, SEAT_OPEN], database_name=EMPTY_DATABASE)

        assert (status, body["error_code"]) == (409, Code.NO_OWNER), body
        assert "unreferenced" not in body
