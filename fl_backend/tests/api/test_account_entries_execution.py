"""The sign-in gate and the account page answer one set of own records."""

from collections.abc import AsyncIterator
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.identity.crud import find_own_entries
from app.api.registrierungen.services import compose_decline_update
from app.core.collections import Collection
from app.shared.einwilligung_evidence import TextVersions
from app.shared.folding import sign_in_identifier
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_KEY
from tests.database import held_corpus, shared_client
from tests.documents import (
    AUSTRITT,
    SCHIEDSRICHTER_TEXT_VERSIONS,
    SPIELER_TEXT_VERSIONS,
    bewerbung_document,
    kontakte_document,
    kontaktperson_document,
    new_schule_document,
    own_einwilligung_document,
    registrierung_confirmed,
    registrierung_document,
    saison_document,
    saison_team_document,
    schiedsrichter_document,
    spieler_document,
    team_document,
)
from tests.records import record_collections
from tests.session_headers import StampedHeaders
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_account_entries_test")

ACCOUNT_PATH = "/api/account/einwilligungen"

NOW = datetime(2026, 10, 3, 12, 0, tzinfo=ZoneInfo("Europe/Berlin"))


PAST, ACTIVE = "2025", "2026"

# One address holding every kind, several records of some and every state of each.
WILTRUDIS = "wiltrudis.ehrenpreis@schule.example.org"
# Asked with its domain in capitals, stored folded.
KAETHE = "kaethe@XN--MLLER-KVA.EXAMPLE.ORG"
# The every-kind address's local part at another domain: a read narrowed by the local part reaches its records.
ELSEWHERE = WILTRUDIS.replace("@schule.example.org", "@anderswo.example.org")
NOBODY = "niemand@schule.example.org"
# Another person seated beside the every-kind address on its pending application.
IRMGARD = "irmgard@schule.example.org"

TEAMS = [ObjectId(f"6890a1b2c3d4e5f6078600{n:02d}") for n in range(1, 7)]

PUPIL = ObjectId("6890a1b2c3d4e5f607860101")
SCHIEDSRICHTER_LIVE = ObjectId("6890a1b2c3d4e5f607860111")
SCHIEDSRICHTER_RETIRED = ObjectId("6890a1b2c3d4e5f607860112")
SCHIEDSRICHTER_UNCONFIRMED = ObjectId("6890a1b2c3d4e5f607860113")
SCHIEDSRICHTER_KAETHE = ObjectId("6890a1b2c3d4e5f607860114")
SCHIEDSRICHTER_RETIRED_UNCONFIRMED = ObjectId("6890a1b2c3d4e5f607860115")

BEWERBUNG_PENDING = ObjectId("6890a1b2c3d4e5f607860121")
BEWERBUNG_DECIDED = ObjectId("6890a1b2c3d4e5f607860122")
BEWERBUNG_UNANSWERED = ObjectId("6890a1b2c3d4e5f607860123")

REGISTRIERUNG_NEW = ObjectId("6890a1b2c3d4e5f607860131")
REGISTRIERUNG_UNCONFIRMED = ObjectId("6890a1b2c3d4e5f607860132")
REGISTRIERUNG_DECLINED = ObjectId("6890a1b2c3d4e5f607860133")
REGISTRIERUNG_KAETHE = ObjectId("6890a1b2c3d4e5f607860135")

EXPECTED: dict[str, set[tuple[str, str]]] = {
    WILTRUDIS: {
        ("spieler", str(PUPIL)),
        ("schiedsrichter", str(SCHIEDSRICHTER_LIVE)),
        ("schiedsrichter", str(SCHIEDSRICHTER_RETIRED)),
        ("seats", f"{TEAMS[0]}/{PAST}"),
        ("seats", f"{TEAMS[1]}/{ACTIVE}"),
        ("seats", f"{TEAMS[2]}/{ACTIVE}"),
        ("bewerbungen", str(BEWERBUNG_PENDING)),
        ("registrierungen", str(REGISTRIERUNG_NEW)),
    },
    KAETHE: {("schiedsrichter", str(SCHIEDSRICHTER_KAETHE)), ("registrierungen", str(REGISTRIERUNG_KAETHE))},
    ELSEWHERE: set(),
    NOBODY: set(),
}


def _person(email: str) -> StampedHeaders:
    return StampedHeaders(email, ADMIN_KEY, lane="person")


def _einwilligung(text_versions: TextVersions = SPIELER_TEXT_VERSIONS) -> dict[str, Any]:
    return own_einwilligung_document(text_versions=text_versions, confirmed_at="2026-09-02")


def _schiedsrichter(schiedsrichter_id: ObjectId, email: str, name: str, **fields: Any) -> dict[str, Any]:
    return schiedsrichter_document(
        schiedsrichter_id,
        email=email,
        name=name,
        default_payment=20,
        **{"einwilligung": _einwilligung(SCHIEDSRICHTER_TEXT_VERSIONS), "birth_date": "2000-05-09", **fields},
    )


def _seat(email: str, *, confirmed_at: str | None = "2026-09-03") -> dict[str, Any]:
    return kontaktperson_document(
        "Wiltrudis",
        confirmed_at=confirmed_at,
        email=email,
        phone="+49 69 90009101",
        birth_date="2000-05-09",
        einwilligung={"date": "2026-09-01", "media": True},
    )


def _kontakte(**seats: Any) -> dict[str, Any]:
    return kontakte_document(**seats)


def _bewerbung(oid: ObjectId, *, status: str, kontakte: dict[str, Any]) -> dict[str, Any]:
    return bewerbung_document(
        oid,
        ACTIVE,
        status,
        kontakte=kontakte,
        submitted_at="2026-09-01",
        confirmation_deadline="2026-09-15",
        schule=new_schule_document(f"Schule {oid}"),
    )


def _registrierung(oid: ObjectId, email: str, *, answered: bool = True, first_name: str = "Wiltrudis") -> dict[str, Any]:
    """A registration as its composers leave it, its pupil's own confirmation among them unless `answered` is false."""

    confirmed = (
        registrierung_confirmed(birth_date="2008-05-09", today="2026-09-21", at="2026-09-21T08:00:00+00:00", scope="kader_public", media=True)
        if answered
        else None
    )

    return registrierung_document(
        oid,
        email,
        saison_id=ACTIVE,
        team_id=TEAMS[3],
        first_name=first_name,
        last_name="Ehrenpreis",
        token=str(oid),
        submitted_at="2026-09-20",
        deadline="2026-09-27",
        position="Mittelfeld",
        nummer="17",
        stufe="Q1",
        confirmed=confirmed,
    )


async def _seed(database: AsyncDatabase) -> None:
    await database[Collection.TEAMS].insert_many([team_document(team_id, f"Schule{n}", f"S{chr(65 + n)}N") for n, team_id in enumerate(TEAMS)])
    await database[Collection.SAISONS].insert_many([saison_document(PAST, "past"), saison_document(ACTIVE, "active")])
    await database[Collection.SPIELER].insert_one(
        spieler_document(PUPIL, "Wiltrudis", "Ehrenpreis", email=WILTRUDIS, birth_date="2008-05-09", einwilligung=_einwilligung())
    )
    await database[Collection.SCHIEDSRICHTER].insert_many(
        [
            _schiedsrichter(SCHIEDSRICHTER_LIVE, WILTRUDIS, "Wiltrudis Ehrenpreis"),
            _schiedsrichter(SCHIEDSRICHTER_RETIRED, WILTRUDIS, "Wiltrudis E.", inactive_since="2026-07-01"),
            _schiedsrichter(SCHIEDSRICHTER_UNCONFIRMED, WILTRUDIS, "W. Ehrenpreis", einwilligung=None),
            _schiedsrichter(SCHIEDSRICHTER_RETIRED_UNCONFIRMED, WILTRUDIS, "W. E. Ehrenpreis", inactive_since="2026-07-01", einwilligung=None),
            _schiedsrichter(SCHIEDSRICHTER_KAETHE, "kaethe@xn--mller-kva.example.org", "Käthe Müller"),
        ]
    )
    await database[Collection.SAISON_TEAMS].insert_many(
        [
            saison_team_document(PAST, TEAMS[0], "Schule0", "SAN", kontakte=_kontakte(trainer=_seat(WILTRUDIS))),
            saison_team_document(
                ACTIVE,
                TEAMS[1],
                "Schule1",
                "SBN",
                kontakte=_kontakte(trainer=_seat(WILTRUDIS), ansprechperson=_seat(WILTRUDIS), trainer_is_also="ansprechperson"),
            ),
            # A withdrawn team's seat: its consent stands, so it stays the person's to withdraw.
            saison_team_document(ACTIVE, TEAMS[2], "Schule2", "SCN", austritt=dict(AUSTRITT), kontakte=_kontakte(trainer=_seat(WILTRUDIS))),
            saison_team_document(ACTIVE, TEAMS[4], "Schule4", "SEN", kontakte=_kontakte(trainer=_seat(WILTRUDIS, confirmed_at=None))),
            saison_team_document(
                ACTIVE, TEAMS[5], "Schule5", "SFN", austritt=dict(AUSTRITT), kontakte=_kontakte(trainer=_seat(WILTRUDIS, confirmed_at=None))
            ),
        ]
    )
    await database[Collection.BEWERBUNGEN].insert_many(
        [
            _bewerbung(
                BEWERBUNG_PENDING,
                status="submitted",
                kontakte=_kontakte(trainer=_seat(IRMGARD), stellvertretung=_seat(WILTRUDIS), ansprechperson=_seat(IRMGARD, confirmed_at=None)),
            ),
            _bewerbung(BEWERBUNG_DECIDED, status="accepted", kontakte=_kontakte(trainer=_seat(WILTRUDIS))),
            _bewerbung(BEWERBUNG_UNANSWERED, status="submitted", kontakte=_kontakte(trainer=_seat(WILTRUDIS, confirmed_at=None))),
        ]
    )
    declined = _registrierung(REGISTRIERUNG_DECLINED, WILTRUDIS)
    declined.update(compose_decline_update(reason=None, today="2026-09-22")["$set"])
    await database[Collection.REGISTRIERUNGEN].insert_many(
        [
            _registrierung(REGISTRIERUNG_NEW, WILTRUDIS),
            _registrierung(REGISTRIERUNG_UNCONFIRMED, WILTRUDIS, answered=False),
            declined,
            _registrierung(REGISTRIERUNG_KAETHE, "kaethe@xn--mller-kva.example.org", first_name="Käthe"),
        ]
    )


def _served(body: dict[str, Any]) -> set[tuple[str, str]]:
    """Every (kind, id) the account read serves, a season seat by its row."""

    return {
        *((("spieler", body["spieler"]["spieler_id"]),) if body["spieler"] is not None else ()),
        *(("schiedsrichter", entry["schiedsrichter_id"]) for entry in body["schiedsrichter"]),
        *(("seats", f"{entry['team_id']}/{entry['saison_id']}") for entry in body["seats"]),
        *(("bewerbungen", entry["bewerbung_id"]) for entry in body["bewerbungen"]),
        *(("registrierungen", entry["registrierung_id"]) for entry in body["registrierungen"]),
    }


def _counted(entries: frozenset[tuple[str, Any]]) -> set[tuple[str, str]]:
    """The gate's set in the read's spelling."""

    return {(kind, f"{key[0]}/{key[1]}" if kind == "seats" else str(key)) for kind, key in entries}


# One corpus for the module, since no case writes it, which `held_corpus` checks.
@pytest.fixture(scope="module")
async def seeded_league(mongo_replica_set_url: str) -> AsyncIterator[str]:
    async with held_corpus(mongo_replica_set_url, DATABASE_NAME, _seed):
        yield mongo_replica_set_url


@pytest.mark.db
@pytest.mark.parametrize(
    "address", list(EXPECTED), ids=["every kind and state", "a domain asked in capitals", "the local part at another domain", "nothing held"]
)
async def test_the_gate_counts_exactly_what_the_account_page_serves(seeded_league: str, address: str):
    _subject, entries = await find_own_entries(sign_in_identifier(address), record_collections(shared_client(seeded_league)[DATABASE_NAME]))
    async with app_client(seeded_league, app=app_under_test(DATABASE_NAME), now=NOW) as http:
        response = await http.get(ACCOUNT_PATH, headers=_person(address))
        assert response.status_code == 200, response.text

    counted, served = _counted(entries), _served(response.json())

    assert served == counted
    # Both sides read through the same predicates, so one wrong on both alike leaves them equal.
    assert served == EXPECTED[address]


@pytest.mark.db
async def test_the_account_page_serves_a_registrierung_as_its_pupil_stored_it(seeded_league: str):
    """The stored fields the box names its pupil by, and the words' fill read today."""

    async with app_client(seeded_league, app=app_under_test(DATABASE_NAME), now=NOW) as http:
        response = await http.get(ACCOUNT_PATH, headers=_person(WILTRUDIS))

    assert response.status_code == 200, response.text
    [entry] = [entry for entry in response.json()["registrierungen"] if entry["registrierung_id"] == str(REGISTRIERUNG_NEW)]
    assert {key: value for key, value in entry.items() if key != "evidence_state"} == {
        "registrierung_id": str(REGISTRIERUNG_NEW),
        "team_name": "Schule3",
        "saison_id": ACTIVE,
        "scope": "kader_public",
        "media": True,
        "first_name": "Wiltrudis",
        "last_name": "Ehrenpreis",
        "birth_date": "2008-05-09",
    }
    assert set(entry["evidence_state"]) == {"scope", "media"}
    assert all(isinstance(value, str) for value in entry["evidence_state"].values())


@pytest.mark.db
async def test_the_account_page_counts_every_confirmed_seat_of_a_pending_bewerbung(seeded_league: str):
    """Another person's confirmation counts and an unanswered seat does not: the count says how far the decision is."""

    async with app_client(seeded_league, app=app_under_test(DATABASE_NAME), now=NOW) as http:
        response = await http.get(ACCOUNT_PATH, headers=_person(WILTRUDIS))

    assert response.status_code == 200, response.text
    [entry] = [entry for entry in response.json()["bewerbungen"] if entry["bewerbung_id"] == str(BEWERBUNG_PENDING)]
    assert (entry["seats"], entry["seats_confirmed"]) == (["stellvertretung"], 2)
