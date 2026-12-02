from collections.abc import Awaitable, Callable, Mapping
from datetime import UTC, datetime
from typing import Any

import pytest
from bson import ObjectId
from httpx2 import Response
from pymongo.asynchronous.database import AsyncDatabase

from app.api.identity.crud import roles_from
from app.api.identity.schemas import FLSignInResponse
from app.api.identity.services import own_entries, seat_saisons
from app.core.collections import Collection
from tests.app_client import app_client, app_under_test
from tests.config import SYSTEM_AUTH
from tests.database import a_clean_database
from tests.documents import (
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
from tests.records import call_sign_in
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_identity_sign_in_test")

PATH = "/api/identity/sign_in"

ACTIVE_SAISON = "2526"
STAMP = "2026-01-20"

# One mailbox per case, each spelled so that a hit in the corpus cannot be a coincidence.
SEAT_OPEN = "sitz.offen@schule.example.org"
BEWERBUNG_UNCONFIRMED = "bewerbung.unbestaetigt@schule.example.org"
# A registration's address, stored folded as every payload stores one, and asked in another spelling.
REGISTERED = "rita.registriert@schule.example.org"
BARRED = "gerda.gesperrt@schule.example.org"
ADMIN = "verena.verwaltung@schule.example.org"

TEAM_OIDS = [ObjectId(f"6890a1b2c3d4e5f6078600{n:02d}") for n in range(1, 8)]
BEWERBUNG_UNCONFIRMED_OID = ObjectId("6890a1b2c3d4e5f607860013")
REGISTRIERUNG_OID = ObjectId("6890a1b2c3d4e5f607860041")
GRANT_OID = ObjectId("6890a1b2c3d4e5f607860051")


def _seat(email: str, *, confirmed_at: str | None = STAMP) -> dict[str, Any]:
    return kontaktperson_document("Anna", confirmed_at=confirmed_at, email=email)


def _row(team_id: ObjectId, saison_id: str, shorthand: str, **seats: Any) -> dict[str, Any]:
    return saison_team_document(saison_id, team_id, f"Schule {shorthand}", shorthand, kontakte=kontakte_document(**seats))


def _bewerbung(oid: ObjectId, *, status: str, trainer: Mapping[str, Any]) -> dict[str, Any]:
    """An application naming a new school, as the submission stores one."""

    return bewerbung_document(
        oid,
        ACTIVE_SAISON,
        status,
        kontakte=kontakte_document(trainer=dict(trainer)),
        submitted_at="2026-01-01",
        confirmation_deadline="2026-01-15",
        schule=new_schule_document(f"Bewerberschule {oid}"),
    )


async def _seed(database: AsyncDatabase) -> None:
    await database[Collection.SAISONS].insert_one(saison_document(ACTIVE_SAISON, "active"))
    await database[Collection.SAISON_TEAMS].insert_many(
        [
            _row(TEAM_OIDS[0], ACTIVE_SAISON, "SAX", ansprechperson=_seat(BARRED)),
            _row(TEAM_OIDS[3], ACTIVE_SAISON, "SOX", trainer=_seat(SEAT_OPEN, confirmed_at=None)),
        ]
    )
    await database[Collection.BEWERBUNGEN].insert_one(
        _bewerbung(BEWERBUNG_UNCONFIRMED_OID, status="submitted", trainer=_seat(BEWERBUNG_UNCONFIRMED, confirmed_at=None))
    )
    await database[Collection.REGISTRIERUNGEN].insert_one(
        pupils_registrierung_document(
            REGISTRIERUNG_OID, REGISTERED, saison_id=ACTIVE_SAISON, team_id=TEAM_OIDS[0], token=str(REGISTRIERUNG_OID), confirmed=True
        )
    )
    await database[Collection.BAN_LIST].insert_one(ban_document(BARRED, until=ACTIVE_SAISON))
    await database[Collection.GRANTS].insert_one(
        {
            "_id": GRANT_OID,
            "address": ADMIN,
            "admin_tier": "administration",
            "effective_from": datetime(2026, 1, 1, tzinfo=UTC),
        }
    )


Body = Callable[[AsyncDatabase], Awaitable[Any]]


async def on_a_league(url: str, body: Body) -> Any:
    """The shipped indexes, so every seeded row meets the constraints a real one meets."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (_, database):
        await _seed(database)

        return await body(database)


async def answered(url: str, email: str) -> FLSignInResponse:
    return await on_a_league(url, lambda database: call_sign_in(database, email, germany_now=datetime(2026, 6, 1, tzinfo=UTC)))


@pytest.mark.db
class TestTheFlagsBesideIt:
    async def test_records_awaiting_confirmation_raise_the_subject_s_flag_and_admit_nothing_else(self, mongo_replica_set_url: str):
        """The flag is `POST /identity/subject`'s own; only the records granting a panel raise it, and neither mailbox is admitted."""

        answers = [await answered(mongo_replica_set_url, email) for email in (SEAT_OPEN, BEWERBUNG_UNCONFIRMED)]

        assert [(answer.unconfirmed, answer.account) for answer in answers] == [(True, False), (False, False)]

    async def test_a_barred_address_is_flagged_and_still_counted(self, mongo_replica_set_url: str):
        """The ban narrows nothing beside it: refusing the barred holder is the gate's own decision."""

        answer = await answered(mongo_replica_set_url, BARRED)

        assert (answer.barred, answer.account) == (True, True)

    async def test_a_grant_is_answered_beside_records_it_does_not_need(self, mongo_replica_set_url: str):
        answer = await answered(mongo_replica_set_url, ADMIN)

        assert (answer.admin_tier, answer.account, answer.barred) == ("administration", False, False)


def test_a_seat_whose_season_has_no_row_is_raised_rather_than_dropped():
    """A silently shorter list is a person shown no panel at all; the control reads a joined season."""

    assert seat_saisons([{"saison_id": ACTIVE_SAISON, "saison": [{"status": "active"}]}]) == {ACTIVE_SAISON: {"status": "active"}}
    with pytest.raises(RuntimeError):
        seat_saisons([{"saison_id": ACTIVE_SAISON, "saison": []}])


def test_every_role_list_is_drawn_from_the_own_records():
    """One row seating the mailbox confirmed and again unconfirmed, and an unconfirmed referee row.

    Kills a Funktion list built from the rows the pre-filter matched rather than from the own records. Both judgements
    are pure over the rows the subject's reads hand them, so the rows are given as those reads leave them.
    """

    identifier = "ortrud.zwiebelmayer@schule.example.org"
    seat_rows: list[Mapping[str, Any]] = [
        {
            **_row(TEAM_OIDS[4], ACTIVE_SAISON, "OZX", trainer=_seat(identifier), ansprechperson=_seat(identifier, confirmed_at=None)),
            # As `app/api/saisons/services.py :: SAISON_LOOKUP` joins the row's season.
            "saison": [{"status": "active", "start_date": "2026-01-01", "end_date": "2026-12-31"}],
        }
    ]
    referee_rows: list[Mapping[str, Any]] = [
        confirmed_referee_document(ObjectId(), identifier, "O. Zwiebelmayer", confirmed_at=STAMP, einwilligung=None)
    ]
    pupil_rows: list[Mapping[str, Any]] = [spieler_document(ObjectId(), "Ortrud", "Zwiebelmayer", email=identifier)]

    subject = roles_from(identifier, seat_rows=seat_rows, referee_rows=referee_rows, pupil_rows=pupil_rows)
    entries = own_entries(
        identifier, seat_rows=seat_rows, referee_rows=referee_rows, pupil_rows=pupil_rows, bewerbung_rows=[], registrierung_rows=[]
    )

    assert [seat.seat for seat in subject.seats] == ["trainer"]
    assert {("seats", (seat.team_id, seat.saison_id)) for seat in subject.seats} | {
        ("spieler", e.spieler_id) for e in [subject.spieler] if e is not None
    } <= entries
    assert subject.schiedsrichter == []


@pytest.mark.db
async def test_the_mounted_route_answers_the_four_flags_and_nothing_else(mongo_replica_set_url: str):
    """The whole body through the mounted route: a lookup bound to the wrong handle answers a flag false, which no keyword call can tell."""

    async def _no_body(_: AsyncDatabase) -> None:
        return None

    await on_a_league(mongo_replica_set_url, _no_body)

    async def _answered() -> Response:
        async with app_client(mongo_replica_set_url, app=app_under_test(DATABASE_NAME)) as http:
            return await http.post(PATH, headers=SYSTEM_AUTH, json={"email": REGISTERED.upper()})

    response = await _answered()

    assert response.status_code == 200
    assert response.json() == {"unconfirmed": False, "account": True, "barred": False, "admin_tier": None}
