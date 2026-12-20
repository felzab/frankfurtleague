import json
from collections.abc import AsyncGenerator, Iterator, Mapping
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.account.services import compose_person_move
from app.api.outbox.services import row_of
from app.api.registrierungen import person_router
from app.api.registrierungen.crud import OPEN_REGISTRIERUNGEN_CAP
from app.api.registrierungen.person_router import get_open_registrierungen
from app.api.registrierungen.person_router import patch_einwilligung as patch_registrierung_einwilligung
from app.api.registrierungen.public_router import post_confirmation
from app.api.registrierungen.schemas import (
    FLRegistrierungAdmitPayload,
    FLRegistrierungConfirmationPayload,
    FLRegistrierungDeclinePayload,
)
from app.api.registrierungen.services import (
    compose_confirmation_update,
    confirmation_mail,
)
from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import APIError, DocumentNotFoundError
from app.shared.einwilligung_evidence import evidence_state_of
from app.shared.schemas.einwilligung import FLAccountEinwilligungPayload, FLSpielerTextVersions
from app.shared.tokens import hash_token
from tests import documents
from tests.acts import acts_of
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_KEY, grants_for_the_suite
from tests.database import a_clean_database
from tests.documents import SPIELER_TEXT_VERSIONS
from tests.handles import wired
from tests.isolation import COMMITTED, InterleavedCollection, outcome_of, refused_code
from tests.outbox import MAIL_NOW, drained
from tests.records import record_collections
from tests.session_headers import StampedHeaders
from tests.stored import the_row
from tests.whole_database import everything_in, where_held
from tests.worker import worker_database

# Module level: every case below reaches a real mongod, each write being one transaction.
pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_registrierung_admission_test")

SAISON_ID = "2026"
NEXT_SAISON_ID = "2027"
TODAY = "2026-04-01"
# The active season's start unless a case says so: after `TODAY`, so an admission is an ordinary entry.
AFTER_TODAY = "2026-04-20"
# The day every registration here was submitted, the day its marker is judged on.
SUBMITTED_AT = "2026-03-30"
NOW = datetime(2026, 4, 1, 12, 30, tzinfo=ZoneInfo("Europe/Berlin"))
# The morning before the admission, when the pupil withdrew on the account page.
WITHDRAWN_AT = datetime(2026, 4, 1, 9, 0, tzinfo=ZoneInfo("Europe/Berlin"))

TEAM_OID = ObjectId("6890a1b2c3d4e5f607970001")
OTHER_TEAM_OID = ObjectId("6890a1b2c3d4e5f607970002")

# Seat holders, as `kontaktperson_document` folds them. This team and season: Anna (Ansprechperson), Stella
# (Stellvertretung), Theo (Trainer alone). Otto: another team. Nora: this team in the next season only.
ANNA = "anna@example.com"
STELLA = "stella@example.com"
THEO = "theo@example.com"
OTTO = "otto@example.com"
NORA = "nora@example.com"

# The fold every record stores an address under.
FOLDED_EMAIL = "thessaly.okonkwo@beispielschule.example.org"
BIRTH_DATE = "2009-05-04"
# The label of the media wording a press withdrawing it is given under.
MEDIA_LABEL = SPIELER_TEXT_VERSIONS["media"]
TOKEN = "hwGqQ4kP6yJr3VnZbT8sXeM2dLuF9aCwR1oY5iN7pKg"

RULES: Mapping[str, Any] = documents.rules_document(max_kader_size=3, allowed_stufen=["Q1", "Q2"])


def kontakte(*, ansprechperson: str, stellvertretung: str | None = None, trainer: str | None = None) -> dict[str, Any]:
    """Every seat confirmed by its own person, so each grants its panel."""

    stamp = "2026-03-21"

    return {
        "trainer": None if trainer is None else documents.kontaktperson_document(trainer, confirmed_at=stamp),
        "ansprechperson": documents.kontaktperson_document(ansprechperson, confirmed_at=stamp),
        "stellvertretung": None if stellvertretung is None else documents.kontaktperson_document(stellvertretung, confirmed_at=stamp),
        "trainer_is_also": None,
    }


@asynccontextmanager
async def on_a_league(url: str, *, kader_size: int = 0, registrierung: Any = None) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """Two clubs in one active season, each with seats, and `kader_size` live rows on the first, which plays the next season too."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (client, database):
        await database[Collection.SAISONS].insert_one(
            documents.saison_document(SAISON_ID, "active", start_date=AFTER_TODAY, rules=dict(RULES), registrierung=registrierung)
        )
        await database[Collection.TEAMS].insert_many(
            [documents.team_document(TEAM_OID, "Zorbanax", "ZOX"), documents.team_document(OTHER_TEAM_OID, "Quillhilde", "QUX")]
        )
        await database[Collection.SAISON_TEAMS].insert_many(
            [
                documents.saison_team_document(
                    SAISON_ID,
                    TEAM_OID,
                    "Zorbanax",
                    "ZOX",
                    kontakte=kontakte(ansprechperson="Anna", stellvertretung="Stella", trainer="Theo"),
                ),
                documents.saison_team_document(SAISON_ID, OTHER_TEAM_OID, "Quillhilde", "QUX", kontakte=kontakte(ansprechperson="Otto")),
            ]
        )
        await database[Collection.SAISONS].insert_one(
            documents.saison_document(NEXT_SAISON_ID, "future", rules=documents.rules_document(allowed_stufen=["Q1", "Q2"]))
        )
        await database[Collection.SAISON_TEAMS].insert_one(
            documents.saison_team_document(
                NEXT_SAISON_ID, TEAM_OID, "Zorbanax", "ZOX", kontakte=kontakte(ansprechperson="Anna", trainer="Nora")
            )
        )

        if kader_size:
            await database[Collection.SAISON_SPIELER].insert_many(
                [documents.saison_spieler_document(ObjectId(), SAISON_ID, TEAM_OID, nummer=str(seat)) for seat in range(kader_size)]
            )

        yield database, client


def registrierung_document(
    *,
    confirmed: bool = True,
    saison_id: str = SAISON_ID,
    team_id: ObjectId = TEAM_OID,
    email: str = FOLDED_EMAIL,
    first_name: str = "Thessaly",
    last_name: str = "Okonkwo-Brandt",
    birth_date: str = BIRTH_DATE,
    token: str = TOKEN,
    position: str | None = "Mittelfeld",
    nummer: str | None = "17",
    stufe: str | None = "Q1",
    **fields: Any,
) -> dict[str, Any]:
    """A registration as the submission and, where `confirmed`, the pupil's own confirmation leave it."""

    return documents.registrierung_document(
        ObjectId(),
        email,
        saison_id=saison_id,
        team_id=team_id,
        first_name=first_name,
        last_name=last_name,
        token=token,
        submitted_at=SUBMITTED_AT,
        deadline="2026-04-06",
        position=position,
        nummer=nummer,
        stufe=stufe,
        confirmed=None
        if not confirmed
        else {
            "birth_date": birth_date,
            "scope": "internal",
            "media": False,
            "text_versions": SPIELER_TEXT_VERSIONS,
            "today": "2026-03-31",
            "at": "2026-03-31T08:00:00+00:00",
        },
        **fields,
    )


async def seed(database: AsyncDatabase, document: Mapping[str, Any]) -> ObjectId:
    await database[Collection.REGISTRIERUNGEN].insert_one(dict(document))

    return document["_id"]


async def admit(
    database: AsyncDatabase,
    client: AsyncMongoClient,
    registrierung_id: Any,
    *,
    spieler_id: Any = None,
    identifier: str = ANNA,
    saisons: Any = None,
    spieler: Any = None,
) -> Any:
    """`saisons` and `spieler` stand in for the two collections a race case interleaves a rival at."""

    stand_ins = {"saisons_collection": saisons, "spieler_collection": spieler}
    handles = wired(person_router.admit, database, **{name: stand_in for name, stand_in in stand_ins.items() if stand_in is not None})
    return await person_router.admit(
        registrierung_id=registrierung_id,
        admit_data=FLRegistrierungAdmitPayload(spieler_id=spieler_id),
        identifier=identifier,
        **handles,
        records=record_collections(database, spieler_collection=handles["spieler_collection"]),
        db=client,
        germany_now=NOW,
    )


async def decline(
    database: AsyncDatabase,
    client: AsyncMongoClient,
    registrierung_id: Any,
    *,
    reason: Any = None,
    identifier: str = ANNA,
    registrierungen: Any = None,
) -> Any:
    replaced = {} if registrierungen is None else {"registrierungen_collection": registrierungen}
    return await person_router.decline(
        registrierung_id=registrierung_id,
        decline_data=FLRegistrierungDeclinePayload(reason=reason),
        identifier=identifier,
        **wired(person_router.decline, database, **replaced),
        records=record_collections(database),
        db=client,
        today=TODAY,
        germany_now=MAIL_NOW,
    )


async def notes_owed(database: AsyncDatabase) -> list[Mapping[str, Any]]:
    return await database[Collection.OUTBOX].find({"kind": "registrierung_absage"}).to_list(length=None)


async def read(database: AsyncDatabase, client: AsyncMongoClient, *, identifier: str = ANNA, team_id: ObjectId = TEAM_OID) -> Any:
    async with client.start_session(snapshot=True) as session:
        return await get_open_registrierungen(
            team_id=team_id,
            saison_id=SAISON_ID,
            identifier=identifier,
            **wired(get_open_registrierungen, database),
            records=record_collections(database),
            session=session,
        )


async def persons(database: AsyncDatabase) -> list[Mapping[str, Any]]:
    return await database[Collection.SPIELER].find().sort("_id", 1).to_list(length=None)


async def kader_rows(database: AsyncDatabase, *, spieler_id: Any) -> list[Mapping[str, Any]]:
    return await database[Collection.SAISON_SPIELER].find({"spieler_id": spieler_id}).to_list(length=None)


async def admitted_row(database: AsyncDatabase) -> Mapping[str, Any]:
    """The one squad row of the person holding the registration's address, which the admission wrote or revived."""

    person = await database[Collection.SPIELER].find_one({"email": FOLDED_EMAIL}, projection={"_id": 1})
    assert person is not None
    [row] = await kader_rows(database, spieler_id=person["_id"])

    return row


def a_stored_person(spieler_id: ObjectId, *, email: str | None = FOLDED_EMAIL, **fields: Any) -> dict[str, Any]:
    stored = {"birth_date": BIRTH_DATE, **fields}
    if email is not None:
        stored["email"] = email

    return documents.spieler_document(spieler_id, stored.pop("first_name", "Thessaly"), stored.pop("last_name", "Okonkwo-Brandt"), **stored)


# A person's record as their own earlier confirmation left it, both choices granted, and the evidence each choice left.
STORED_AT = "2026-01-20T11:00:00+00:00"
STORED_GRANT = {choice: {"at": STORED_AT, "text_version": label} for choice, label in SPIELER_TEXT_VERSIONS.items()}


def granted_by_an_earlier_registrierung() -> dict[str, Any]:
    return documents.own_einwilligung_document(
        text_versions=documents.SPIELER_TEXT_VERSIONS, confirmed_at="2026-01-20", at=STORED_AT, media=True
    )


class TestWhatAnAdmissionWrites:
    async def test_a_new_person_is_written_with_the_folded_address_and_the_registrierungs_record(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            registrierung_id = await seed(database, registrierung_document())
            await admit(database, client, registrierung_id)
            stored = await persons(database)

            rows = await kader_rows(database, spieler_id=stored[0]["_id"])
            acts = await acts_of(database)

        assert acts == [("registrierung.admitted", "kontakt", "Zorbanax", registrierung_id)]
        assert len(stored) == 1
        person = stored[0]
        assert (person["email"], person["first_name"], person["last_name"], person["birth_date"]) == (
            FOLDED_EMAIL,
            "Thessaly",
            "Okonkwo-Brandt",
            BIRTH_DATE,
        )
        assert person["einwilligung"]["confirmed_at"] == "2026-03-31" and person["einwilligung"]["scope"] == "internal"
        assert len(rows) == 1
        assert {key: rows[0][key] for key in ("team_id", "saison_id", "nummer", "position", "stufe", "rolle", "inactive_since")} == {
            "team_id": TEAM_OID,
            "saison_id": SAISON_ID,
            "nummer": "17",
            "position": "Mittelfeld",
            "stufe": "Q1",
            "rolle": None,
            "inactive_since": None,
        }

    async def test_the_registrierung_is_gone_and_its_values_survive_nowhere(self, mongo_replica_set_url: str):
        """The as-typed address and the link's hash exist in the registration alone; the name and the birthdate became the person."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            registrierung_id = await seed(database, registrierung_document(confirmed=False))
            await post_confirmation(
                answer_data=FLRegistrierungConfirmationPayload(
                    token=TOKEN,
                    birth_date=BIRTH_DATE,
                    scope="internal",
                    media=False,
                    text_versions=FLSpielerTextVersions.model_validate(SPIELER_TEXT_VERSIONS),
                ),
                **wired(post_confirmation, database),
                db=client,
                today=TODAY,
                germany_now=NOW,
            )
            await admit(database, client, registrierung_id)

            remaining = await database[Collection.REGISTRIERUNGEN].count_documents({})

            # The link's hash alone: the address is the person's too, whom the admission writes.
            held = await where_held(database, hash_token(TOKEN))

        assert remaining == 0
        assert held == {hash_token(TOKEN): []}

    async def test_it_writes_nothing_beyond_the_person_the_kader_row_the_anchor_the_log_and_the_pupils_mail(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            registrierung_id = await seed(database, registrierung_document())
            before = await everything_in(database)
            await admit(database, client, registrierung_id)

            after = await everything_in(database)

        moved = {name for name in before.keys() | after.keys() if before.get(name) != after.get(name)}
        assert moved == {
            Collection.SPIELER,
            Collection.SAISON_SPIELER,
            Collection.REGISTRIERUNGEN,
            Collection.SAISONS,
            Collection.ACTION_LOG,
            Collection.OUTBOX,
        }


class TestTheLateEntry:
    """The marker is judged on the day the pupil submitted, so a team admitting late costs nobody a place in the cap."""

    @pytest.mark.parametrize(
        ("window", "flagged"),
        [({"open": True, "end": "2026-03-29"}, True), ({"open": True, "end": SUBMITTED_AT}, False)],
        ids=("submitted past the end", "submitted on the last day"),
    )
    async def test_the_marker_is_derived_at_the_admission(self, mongo_replica_set_url: str, window: Any, flagged: bool):
        async with on_a_league(mongo_replica_set_url, registrierung=window) as (database, client):
            await admit(database, client, await seed(database, registrierung_document()))

            marked = (await admitted_row(database))["is_nachnominiert"]

        assert marked is flagged

    async def test_a_retired_nominee_keeps_the_mark_whatever_the_window_has_moved_to(self, mongo_replica_set_url: str):
        """The mark is never lifted within its season: derived afresh, a moved window would put a nominee back inside the cap."""

        stored_id = ObjectId()

        async with on_a_league(mongo_replica_set_url, registrierung={"open": True, "end": SUBMITTED_AT}) as (database, client):
            await database[Collection.SPIELER].insert_one(a_stored_person(stored_id))
            await database[Collection.SAISON_SPIELER].insert_one(
                documents.saison_spieler_document(stored_id, SAISON_ID, TEAM_OID, is_nachnominiert=True, inactive_since="2026-03-01")
            )
            await admit(database, client, await seed(database, registrierung_document()))

            marked = (await admitted_row(database))["is_nachnominiert"]

        assert marked is True


class TestTheFreigabe:
    async def test_an_admission_waits_on_the_league_a_released_retired_row_re_admitted_included(self, mongo_replica_set_url: str):
        """Kept from the retired row, the league's earlier release would field a pupil it never released for this admission."""

        stored_id = ObjectId()

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.SPIELER].insert_one(a_stored_person(stored_id))
            await database[Collection.SAISON_SPIELER].insert_one(
                documents.saison_spieler_document(stored_id, SAISON_ID, TEAM_OID, freigegeben_at="2026-03-01", inactive_since="2026-03-10")
            )
            await admit(database, client, await seed(database, registrierung_document()))

            row = await admitted_row(database)

        assert (row["spieler_id"], row["inactive_since"], row["freigegeben_at"]) == (stored_id, None, None)


class TestTheStufe:
    async def test_a_stufe_the_saison_no_longer_offers_is_refused_and_writes_nothing(self, mongo_replica_set_url: str):
        """Seeded past the submission's own refusal, which is how a season narrowed after the pupil registered reaches the admission."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            registrierung_id = await seed(database, registrierung_document(stufe="Q4"))
            before = await everything_in(database)
            code = await refused_code(admit(database, client, registrierung_id))

            after = await everything_in(database)

        assert code == Code.REGISTRIERUNG_STUFE_NOT_ALLOWED
        assert after == before


class TestTheKaderCap:
    async def test_the_registrierung_past_the_cap_is_refused_and_every_collection_stays(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, kader_size=3) as (database, client):
            registrierung_id = await seed(database, registrierung_document())
            before = await everything_in(database)
            code = await refused_code(admit(database, client, registrierung_id))

            after = await everything_in(database)

        assert code == Code.KADER_FULL
        assert after == before

    async def test_a_rival_admission_landing_inside_takes_the_last_place(self, mongo_replica_set_url: str):
        """The count reads the snapshot before the rival's row, so only the anchor's conflict lets the retry count it and refuse."""

        async with on_a_league(mongo_replica_set_url, kader_size=2) as (database, client):
            first = await seed(database, registrierung_document())
            second = await seed(database, registrierung_document(email="zweite@beispielschule.example.org", first_name="Zweite"))

            async def the_rival_takes_the_place() -> None:
                await admit(database, client, second)

            saisons = InterleavedCollection(database[Collection.SAISONS], the_rival_takes_the_place, before="update_many")
            outcome = await outcome_of(admit(database, client, first, saisons=saisons))
            # Serially the refused admission reaches the anchor once; landing inside, its retry reaches it again.
            saisons.assert_landed_inside(serially=1)

            live = await database[Collection.SAISON_SPIELER].count_documents({"team_id": TEAM_OID, "inactive_since": None})

            still_pending = await database[Collection.REGISTRIERUNGEN].count_documents({"_id": first})

        assert outcome == Code.KADER_FULL
        assert (live, still_pending) == (3, 1)

    @pytest.mark.parametrize(
        ("kader_size", "window", "retired_nominee", "full", "nominee"),
        [
            (2, None, False, False, False),
            (3, None, False, True, False),
            (3, {"open": True, "end": "2026-03-29"}, False, False, True),
            (3, {"open": True, "end": SUBMITTED_AT}, True, False, True),
        ],
        ids=("room left", "at the cap", "a nominee by the window", "a nominee by their stored mark"),
    )
    async def test_the_read_marks_a_full_kader_and_a_nominee_as_the_admission_judges_them(
        self, mongo_replica_set_url: str, kader_size: int, window: Any, retired_nominee: bool, full: bool, nominee: bool
    ):
        """The page locks „Aufnehmen“ on `kader_full` and says „Nachnominiert“: a mark the admission contradicts misleads the team."""

        stored_id = ObjectId()

        async with on_a_league(mongo_replica_set_url, kader_size=kader_size, registrierung=window) as (database, client):
            if retired_nominee:
                await database[Collection.SPIELER].insert_one(a_stored_person(stored_id))
                await database[Collection.SAISON_SPIELER].insert_one(
                    documents.saison_spieler_document(stored_id, SAISON_ID, OTHER_TEAM_OID, is_nachnominiert=True, inactive_since="2026-03-01")
                )
            registrierung_id = await seed(database, registrierung_document())
            listed = await read(database, client)
            (row,) = listed.registrierungen

            marked = (row.kader_full, row.is_nachnominiert)
            outcome = await outcome_of(admit(database, client, registrierung_id))

        assert (marked, outcome) == ((full, nominee), Code.KADER_FULL if full else COMMITTED)
        # The count the page shows beside the lock, the retired nominee of another club counted nowhere.
        assert (listed.kader_room.size, listed.kader_room.cap) == (kader_size, 3)


class TestAnUnconfirmedRegistrierung:
    async def test_it_is_listed_marked_inadmissible_and_resolved_to_nobody(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.SPIELER].insert_one(a_stored_person(ObjectId()))
            await seed(database, registrierung_document(confirmed=False))

            (row,) = (await read(database, client)).registrierungen

        assert (row.admissible, row.person) == (False, None)

    async def test_the_admission_refuses_it_and_writes_nothing(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            registrierung_id = await seed(database, registrierung_document(confirmed=False))
            before = await everything_in(database)
            code = await refused_code(admit(database, client, registrierung_id))

            after = await everything_in(database)

        assert code == Code.REGISTRIERUNG_UNCONFIRMED
        assert after == before


class TestThePersonAnAdmissionNames:
    @pytest.mark.parametrize(
        "differs",
        [{"first_name": "Thessa"}, {"birth_date": "2009-05-05"}],
        ids=("another name", "another birthdate"),
    )
    async def test_an_address_match_that_differs_is_refused_unless_the_body_names_it(
        self, mongo_replica_set_url: str, differs: Mapping[str, Any]
    ):
        stored_id = ObjectId()

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.SPIELER].insert_one(a_stored_person(stored_id, **differs))
            registrierung_id = await seed(database, registrierung_document())
            listed = await read(database, client)
            before = await everything_in(database)
            code = await refused_code(admit(database, client, registrierung_id))
            untouched = await everything_in(database) == before
            await admit(database, client, registrierung_id, spieler_id=stored_id)

            person = listed.registrierungen[0].person
            rows = await kader_rows(database, spieler_id=stored_id)
            stored = await persons(database)

        assert person is not None and (person.spieler_id, person.deviates_from) == (stored_id, True)
        assert (code, untouched) == (Code.REGISTRIERUNG_PERSON_NOT_NAMED, True)
        # No second person: the yes overwrites the stored name and birthdate with the confirmed ones.
        assert len(rows) == 1
        assert [(row["_id"], row["first_name"], row["birth_date"]) for row in stored] == [(stored_id, "Thessaly", BIRTH_DATE)]

    async def test_an_address_match_under_the_same_name_is_admitted_with_no_spieler_id(self, mongo_replica_set_url: str):
        stored_id = ObjectId()

        async with on_a_league(mongo_replica_set_url) as (database, client):
            # Stored in another case and spacing, which the name fold reads as the same person.
            await database[Collection.SPIELER].insert_one(a_stored_person(stored_id, first_name="THESSALY"))
            registrierung_id = await seed(database, registrierung_document())
            listed = await read(database, client)
            await admit(database, client, registrierung_id)

            person = listed.registrierungen[0].person
            rows = await kader_rows(database, spieler_id=stored_id)
            stored = await persons(database)

        assert person is not None and person.deviates_from is False
        assert len(rows) == 1
        assert len(stored) == 1 and stored[0]["birth_date"] == BIRTH_DATE

    async def test_a_returning_persons_record_is_renewed_with_the_registrierungs_evidence(self, mongo_replica_set_url: str):
        """The confirmation page promises renewal, so the registration's evidence renews the record, an older narrowed answer ignored."""

        stored_id = ObjectId()

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.SPIELER].insert_one(
                a_stored_person(stored_id, einwilligung={**granted_by_an_earlier_registrierung(), "media": False})
            )
            registrierung_id = await seed(database, registrierung_document())
            fresh = (await database[Collection.REGISTRIERUNGEN].find_one({"_id": registrierung_id}) or {})["einwilligung"]
            await admit(database, client, registrierung_id)

            einwilligung = (await persons(database))[0]["einwilligung"]

        assert fresh["evidence"], "the registration carries no evidence, so nothing proves it was carried"
        # The narrowed scope names the grant the stored record held, which its own confirmation evidenced.
        assert fresh["scope"] == "internal", "the registration narrows nothing, so no grant ends here"
        assert einwilligung == {
            **fresh,
            "evidence": {
                **fresh["evidence"],
                "scope": {**fresh["evidence"]["scope"], "given_before": STORED_GRANT["scope"]},
            },
        }

    async def test_a_withdrawal_the_person_made_after_confirming_the_registrierung_stands(self, mongo_replica_set_url: str):
        """The interleaving the per-choice renewal exists for: media granted at the registration, withdrawn afterwards, then admitted."""

        stored_id = ObjectId()
        confirmed = compose_confirmation_update(
            birth_date=BIRTH_DATE,
            scope="internal",
            media=True,
            text_versions=SPIELER_TEXT_VERSIONS,
            today="2026-03-31",
            at="2026-03-31T08:00:00+00:00",
        )["$set"]["einwilligung"]

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.SPIELER].insert_one(a_stored_person(stored_id, einwilligung=granted_by_an_earlier_registrierung()))
            registrierung_id = await seed(database, registrierung_document(einwilligung=confirmed))
            stored = (await database[Collection.SPIELER].find_one({"_id": stored_id}) or {})["einwilligung"]
            # The account page's own composer over the stored block, so the case drives what that write leaves.
            press = compose_person_move(
                saved=stored, chosen={"media": False}, at="2026-04-01T09:00:00+00:00", text_versions=SPIELER_TEXT_VERSIONS
            )
            assert press is not None, "the press moved nothing, so this case proves nothing"
            await database[Collection.SPIELER].update_one({"_id": stored_id}, press)
            await admit(database, client, registrierung_id)

            einwilligung = (await persons(database))[0]["einwilligung"]

        # The withdrawal is newer than the registration's grant, so it stands with its own evidence,
        # naming the stored grant it ended.
        assert (einwilligung["media"], einwilligung["evidence"]["media"]) == (
            False,
            {
                "at": "2026-04-01T09:00:00+00:00",
                "text_version": MEDIA_LABEL,
                "given_before": STORED_GRANT["media"],
            },
        )
        # The scope set at the registration is newer than the person's stored grant, so it is renewed,
        # naming that grant.
        assert (einwilligung["scope"], einwilligung["evidence"]["scope"]) == (
            "internal",
            {
                "at": "2026-03-31T08:00:00+00:00",
                "text_version": SPIELER_TEXT_VERSIONS["scope"],
                "given_before": STORED_GRANT["scope"],
            },
        )
        assert einwilligung["confirmed_at"] == "2026-03-31"

    async def test_a_withdrawal_the_pupil_made_on_the_pending_registrierung_is_carried(self, mongo_replica_set_url: str):
        """The account page's registration control, then the admission: the withdrawal is newer than every grant, so it stands."""

        stored_id = ObjectId()
        confirmed = compose_confirmation_update(
            birth_date=BIRTH_DATE,
            scope="internal",
            media=True,
            text_versions=SPIELER_TEXT_VERSIONS,
            today="2026-03-31",
            at="2026-03-31T08:00:00+00:00",
        )["$set"]["einwilligung"]

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.SPIELER].insert_one(a_stored_person(stored_id, einwilligung=granted_by_an_earlier_registrierung()))
            registrierung_id = await seed(database, registrierung_document(einwilligung=confirmed))
            await patch_registrierung_einwilligung(
                registrierung_id=registrierung_id,
                einwilligung_data=FLAccountEinwilligungPayload.model_validate(
                    {
                        "scope": "internal",
                        "media": False,
                        "text_versions": dict(SPIELER_TEXT_VERSIONS),
                        "evidence_state": evidence_state_of(blocks=[confirmed]),
                    }
                ),
                identifier=FOLDED_EMAIL,
                **wired(patch_registrierung_einwilligung, database),
                db=client,
                germany_now=WITHDRAWN_AT,
            )
            await admit(database, client, registrierung_id)

            einwilligung = (await persons(database))[0]["einwilligung"]

        # Carried onto the person, the withdrawal ends the grant the person's record held, as the account
        # page's own press on it would.
        assert (einwilligung["media"], einwilligung["evidence"]["media"]) == (
            False,
            {
                "at": "2026-04-01T07:00:00+00:00",
                "text_version": MEDIA_LABEL,
                "given_before": STORED_GRANT["media"],
            },
        )

    async def test_a_consent_the_registrierung_ends_is_told_to_every_holder_and_takes_the_photo(self, mongo_replica_set_url: str):
        """Without it nobody learns that a returning player's name and pictures have to leave Instagram."""

        stored_id = ObjectId()

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.GRANTS].insert_many(grants_for_the_suite())
            await database[Collection.SPIELER].insert_one(a_stored_person(stored_id, einwilligung=granted_by_an_earlier_registrierung()))
            await database[Collection.PICTURES].insert_one(documents.picture_document("spieler", stored_id))
            # Ausgetragen from the squad their name was shown in, and admitted into the other club's.
            await database[Collection.SAISON_SPIELER].insert_one(
                documents.saison_spieler_document(stored_id, SAISON_ID, OTHER_TEAM_OID, inactive_since="2026-03-01")
            )
            await admit(database, client, await seed(database, registrierung_document()))

            photos = await database[Collection.PICTURES].count_documents({})
            owed = await database[Collection.OUTBOX].find({}, {"_id": 0, "to": 1, "data": 1}).to_list(length=None)

        notice = {
            "kind": "withdrawal_notice",
            "name": "Thessaly Okonkwo-Brandt",
            "seat": {"team": "Quillhilde", "saison_id": SAISON_ID},
            "phone": None,
            "withdrawn": ["name", "media"],
            "erased": False,
            "withdrawn_on": "2026-04-01",
        }
        admitted = {"kind": "kader_admitted", "team": "Zorbanax", "saison_id": SAISON_ID}
        assert {mail["to"]: mail["data"] for mail in owed} == {
            **{grant["address"]: notice for grant in grants_for_the_suite()},
            FOLDED_EMAIL: admitted,
        }
        assert photos == 0

    async def test_a_returning_pupil_who_grants_both_again_keeps_the_photo(self, mongo_replica_set_url: str):
        stored_id = ObjectId()
        again = documents.own_einwilligung_document(
            text_versions=documents.SPIELER_TEXT_VERSIONS, confirmed_at="2026-03-31", at="2026-03-31T08:00:00+00:00", media=True
        )

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.SPIELER].insert_one(a_stored_person(stored_id, einwilligung=granted_by_an_earlier_registrierung()))
            await database[Collection.PICTURES].insert_one(documents.picture_document("spieler", stored_id))
            await admit(database, client, await seed(database, registrierung_document(einwilligung=again)))
            einwilligung = (await persons(database))[0]["einwilligung"]
            photos = await database[Collection.PICTURES].count_documents({})

        assert (photos, einwilligung["confirmed_at"]) == (1, "2026-03-31")

    async def test_a_body_naming_anyone_but_the_address_match_is_refused(self, mongo_replica_set_url: str):
        other_id = ObjectId()

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.SPIELER].insert_many(
                [a_stored_person(ObjectId()), a_stored_person(other_id, email="andere@beispielschule.example.org")]
            )
            registrierung_id = await seed(database, registrierung_document())

            code = await refused_code(admit(database, client, registrierung_id, spieler_id=other_id))

        assert code == Code.REGISTRIERUNG_PERSON_NOT_NAMED

    async def test_a_body_naming_anyone_where_the_address_resolves_to_nobody_is_refused_and_writes_nothing(self, mongo_replica_set_url: str):
        """A person holding another address is never admitted into: a yes would hand their record to whoever holds the registering mailbox."""

        named = a_stored_person(ObjectId(), email="andere@beispielschule.example.org")

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.SPIELER].insert_one(dict(named))
            registrierung_id = await seed(database, registrierung_document())
            before = await everything_in(database)
            code = await refused_code(admit(database, client, registrierung_id, spieler_id=named["_id"]))

            after = await everything_in(database)

        assert code == Code.REGISTRIERUNG_PERSON_NOT_NAMED
        assert after == before


class TestARetiredRow:
    @pytest.mark.parametrize("team_id", [TEAM_OID, OTHER_TEAM_OID], ids=("on this team", "on another team"))
    async def test_their_retired_row_of_the_saison_is_rewritten_rather_than_a_second_written(
        self, mongo_replica_set_url: str, team_id: ObjectId
    ):
        """`uniq_spieler_id_saison_id` keeps one row per player per season, a retired one included."""

        stored_id = ObjectId()

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.SPIELER].insert_one(a_stored_person(stored_id))
            await database[Collection.SAISON_SPIELER].insert_one(
                documents.saison_spieler_document(stored_id, SAISON_ID, team_id, nummer="9", rolle="kapitaen", inactive_since="2026-03-01")
            )
            await admit(database, client, await seed(database, registrierung_document()))

            rows = await kader_rows(database, spieler_id=stored_id)

        assert len(rows) == 1
        assert {key: rows[0][key] for key in ("team_id", "nummer", "rolle", "inactive_since")} == {
            "team_id": TEAM_OID,
            "nummer": "17",
            "rolle": None,
            "inactive_since": None,
        }


class TestAPersonAlreadyInAKader:
    @pytest.mark.parametrize("team_id", [TEAM_OID, OTHER_TEAM_OID], ids=("this team", "another team"))
    async def test_a_live_row_this_saison_refuses_the_admission(self, mongo_replica_set_url: str, team_id: ObjectId):
        stored_id = ObjectId()

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.SPIELER].insert_one(a_stored_person(stored_id))
            await database[Collection.SAISON_SPIELER].insert_one(documents.saison_spieler_document(stored_id, SAISON_ID, team_id, nummer="9"))
            registrierung_id = await seed(database, registrierung_document())
            before = await everything_in(database)
            with pytest.raises(APIError) as refused:
                await admit(database, client, registrierung_id)

            after = await everything_in(database)

        assert refused.value.error_code == Code.REGISTRIERUNG_ALREADY_IN_KADER
        # Names no club, since the public squad hides a pupil's club without the pupil's consent.
        assert refused.value.subject is None
        assert after == before


class TestTheAddressesOtherPendingRows:
    @pytest.mark.parametrize(
        ("team_id", "confirmed"),
        [(TEAM_OID, True), (TEAM_OID, False), (OTHER_TEAM_OID, True)],
        ids=("confirmed on this team", "unconfirmed on this team", "confirmed on another team"),
    )
    async def test_they_go_with_the_admission_and_nobody_is_mailed(self, mongo_replica_set_url: str, team_id: ObjectId, confirmed: bool):
        """Left standing, each is refused as already in a squad, and declining a confirmed one mails the pupil just admitted."""

        seat = ANNA if team_id == TEAM_OID else OTTO

        async with on_a_league(mongo_replica_set_url) as (database, client):
            admitted = await seed(database, registrierung_document())
            other = await seed(
                database, registrierung_document(team_id=team_id, confirmed=confirmed, token="Zt5rYb8nK2wQ7xM4jL9cV6sD1fH3gP0aU5eI7oT2mXk")
            )
            # Plus-tagged, it resolves to another person, whom an admission still takes, so it stays.
            tagged = await seed(
                database,
                registrierung_document(
                    email="thessaly.okonkwo+zwei@beispielschule.example.org",
                    first_name="Zweite",
                    token="Qm3vB7xL1cR9sT4yN6wK2pD8fJ5hG0aZ3eU1iO7kXbc",
                ),
            )
            await admit(database, client, admitted)
            code = await refused_code(decline(database, client, other, identifier=seat))

            listed = [row.registrierung_id for row in (await read(database, client, identifier=seat, team_id=team_id)).registrierungen]
            stored = [row["_id"] for row in await database[Collection.REGISTRIERUNGEN].find({}, {"_id": 1}).to_list(length=None)]
            counted = await database[Collection.ACTION_LOG].distinct("count", {"action": "registrierung.admitted"})
            owed = await notes_owed(database)

        assert code == Code.ROLE_NOT_HELD
        # The admission's one act counts the other row it took, so a team asking after it finds why it went.
        assert counted == [1]
        assert stored == [tagged]
        assert listed == ([tagged] if team_id == TEAM_OID else [])
        assert owed == []


class TestOneAddressAdmittedTwiceAtOnce:
    async def test_a_rival_admission_of_the_address_landing_inside_leaves_one_person(self, mongo_replica_set_url: str):
        """The rival's person conflicts with this admission's insert, and the retry admits into it."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            first = await seed(database, registrierung_document())
            # Two seasons, so the address alone is shared.
            second = await seed(database, registrierung_document(saison_id=NEXT_SAISON_ID, token="Zt5rYb8nK2wQ7xM4jL9cV6sD1fH3gP0aU5eI7oT2mXk"))

            async def the_rival_writes_the_person() -> None:
                await admit(database, client, second)

            # Before the new person's insert, after the address was read and found nobody.
            spieler = InterleavedCollection(database[Collection.SPIELER], the_rival_writes_the_person, before="insert_one")
            outcome = await outcome_of(admit(database, client, first, spieler=spieler))
            # Serially the address resolves before any insert; landing inside, the first attempt reaches it.
            spieler.assert_landed_inside(serially=0)

            stored = await persons(database)

            rows = await kader_rows(database, spieler_id=stored[0]["_id"])

        assert outcome == COMMITTED
        assert len(stored) == 1
        assert sorted(row["saison_id"] for row in rows) == [SAISON_ID, NEXT_SAISON_ID]


class TestASeatGrantingNothingHereIsRefused:
    async def test_an_id_no_registrierung_holds_answers_as_another_teams_row(self, mongo_replica_set_url: str):
        """A seat holder learns nothing of which ids exist: the answer is the seat check's, never a 404."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await seed(database, registrierung_document())
            before = await everything_in(database)
            code = await refused_code(admit(database, client, ObjectId(), identifier=ANNA))

            after = await everything_in(database)

        assert code == Code.ROLE_NOT_HELD
        assert after == before

    @pytest.mark.parametrize(
        ("operation", "identifier"),
        [("read", OTTO), ("admit", NORA), ("decline", OTTO)],
        ids=("read by another team's seat", "admit by a seat in another season", "decline by another team's seat"),
    )
    async def test_a_seat_granting_nothing_here_is_refused_and_writes_nothing(
        self, mongo_replica_set_url: str, operation: str, identifier: str
    ):
        """One per route, since each reaches the seat check on its own path; which seats grant nothing is that check's own rule."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            registrierung_id = await seed(database, registrierung_document())
            before = await everything_in(database)
            call = {
                "read": lambda: read(database, client, identifier=identifier),
                "admit": lambda: admit(database, client, registrierung_id, identifier=identifier),
                "decline": lambda: decline(database, client, registrierung_id, identifier=identifier),
            }[operation]
            code = await refused_code(call())

            after = await everything_in(database)

        assert code == Code.ROLE_NOT_HELD
        assert after == before


class TestTheTrainerDecidesNoRegistrierung:
    """An admission is the release the participation contract gives the Ansprechperson and the Stellvertretung alone."""

    @pytest.mark.parametrize("operation", ["admit", "decline"])
    async def test_the_trainers_decision_is_refused_and_writes_nothing(self, mongo_replica_set_url: str, operation: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            registrierung_id = await seed(database, registrierung_document())
            before = await everything_in(database)
            call = {
                "admit": lambda: admit(database, client, registrierung_id, identifier=THEO),
                "decline": lambda: decline(database, client, registrierung_id, identifier=THEO),
            }[operation]
            code = await refused_code(call())

            after = await everything_in(database)

        assert code == Code.ROLE_NOT_HELD
        assert after == before

    async def test_the_trainer_reads_the_open_registrierungen(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            registrierung_id = await seed(database, registrierung_document())
            listed = [row.registrierung_id for row in (await read(database, client, identifier=THEO)).registrierungen]

        assert listed == [registrierung_id]


class TestTheDecline:
    async def test_a_rival_decision_landing_after_its_read_makes_it_retry_and_miss(self, mongo_replica_set_url: str):
        """The rival's decision stands: the decline's write conflicts with it, and the retry's read finds nothing pending."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            registrierung_id = await seed(database, registrierung_document())

            async def the_rival_declines() -> None:
                await decline(database, client, registrierung_id, reason="other_person", identifier=STELLA)

            # After the decline read the pending registration, before it writes.
            registrierungen = InterleavedCollection(database[Collection.REGISTRIERUNGEN], the_rival_declines, after="find_one")
            with pytest.raises(DocumentNotFoundError):
                await decline(database, client, registrierung_id, registrierungen=registrierungen)

            stored = await database[Collection.REGISTRIERUNGEN].find_one({"_id": registrierung_id})

        assert stored is not None and stored["decision"] == {"made_at": TODAY, "reason": "other_person"}
        assert registrierungen.passes == 2, "one read is a decline that wrote over the rival's decision without a retry"

    @pytest.mark.parametrize("reason", [None, "other_person"])
    async def test_it_writes_the_state_and_the_decision_and_nothing_else(self, mongo_replica_set_url: str, reason: str | None):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            registrierung_id = await seed(database, registrierung_document())
            before = await the_row(database, Collection.REGISTRIERUNGEN, registrierung_id)
            await decline(database, client, registrierung_id, reason=reason, identifier=STELLA)

            after = await the_row(database, Collection.REGISTRIERUNGEN, registrierung_id)
            owed = await notes_owed(database)
            acts = await acts_of(database)

        assert after == {**before, "status": "declined", "decision": {"made_at": TODAY, "reason": reason}}
        assert acts == [("registrierung.declined", "kontakt", "Zorbanax", before["_id"])]
        # The confirmed pupil's note, owed in the decline's own transaction.
        assert [(row["to"], row["data"]["team"], row["data"]["reason"]) for row in owed] == [(FOLDED_EMAIL, "Zorbanax", reason)]

    async def test_a_decided_registrierung_answers_404_to_either_press(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            registrierung_id = await seed(database, registrierung_document())
            await decline(database, client, registrierung_id)
            before = await everything_in(database)
            for press in (decline, admit):
                with pytest.raises(DocumentNotFoundError):
                    await press(database, client, registrierung_id)

            after = await everything_in(database)

        assert after == before

    async def test_an_unconfirmed_registrierung_may_be_declined_and_owes_nobody_a_note(self, mongo_replica_set_url: str):
        """An unconfirmed address is anybody's typing, and a note to it tells a stranger about a team's decision."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await decline(database, client, await seed(database, registrierung_document(confirmed=False)))

            owed = await notes_owed(database)

        assert owed == []

    async def test_its_confirmation_still_owed_goes_with_it_and_no_other_does(self, mongo_replica_set_url: str):
        """Left owed, the mail goes out after the decision with a link the confirmation refuses on a declined row."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            declined = await seed(database, registrierung_document(confirmed=False))
            pending = await seed(
                database, registrierung_document(confirmed=False, email="zweite@beispielschule.example.org", first_name="Zweite")
            )
            for registrierung_id, address in ((declined, FOLDED_EMAIL), (pending, "zweite@beispielschule.example.org")):
                owed = confirmation_mail(
                    registrierung_id=registrierung_id,
                    key=f"{Collection.REGISTRIERUNGEN}/{registrierung_id}/confirmation",
                    address=address,
                    team="Zorbanax",
                    saison_id=SAISON_ID,
                    deadline="2026-04-06",
                )
                await database[Collection.OUTBOX].insert_one(row_of(owed, now=MAIL_NOW, secret=None, valid_until=None))
            await decline(database, client, declined)

            sent = [(mail.to, mail.data.kind) for mail in await drained(database, client)]

        assert sent == [("zweite@beispielschule.example.org", "registrierung_confirmation")]


def keys_at_every_depth(value: Any) -> Iterator[str]:
    if isinstance(value, Mapping):
        for key, inner in value.items():
            yield key
            yield from keys_at_every_depth(inner)
    elif isinstance(value, list):
        for inner in value:
            yield from keys_at_every_depth(inner)


class TestThePendingReadServesTheShirtNumbers:
    async def test_each_row_carries_its_number_and_one_the_kader_wears_is_marked(self, mongo_replica_set_url: str):
        """The team decides on the mark before it admits: a number left unread would serve none and mark no double."""

        async with on_a_league(mongo_replica_set_url, kader_size=1) as (database, client):
            await seed(database, registrierung_document())
            # The one squad row of `on_a_league` wears „0“.
            await seed(database, registrierung_document(email="doppelt@beispielschule.example.org", first_name="Doppelt", nummer="0"))

            listed = (await read(database, client)).registrierungen

        assert {row.first_name: (row.nummer, row.nummer_double) for row in listed} == {"Thessaly": ("17", False), "Doppelt": ("0", True)}


class TestThePendingReadMarksAPupilTheKaderHolds:
    async def test_by_name_under_any_address_and_never_by_the_address_alone(self, mongo_replica_set_url: str):
        """Under another address the admission writes a second person, so the team learns of the pupil it holds from the mark alone."""

        mira, renamed, retired, elsewhere = ObjectId(), ObjectId(), ObjectId(), ObjectId()

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.SPIELER].insert_many(
                [
                    a_stored_person(mira, email="mira.okafor@beispielschule.example.org", first_name="Mira", last_name="Okafor"),
                    # The registration's own address, stored under another first name: perhaps another person's.
                    a_stored_person(renamed, first_name="Thessa"),
                    a_stored_person(retired, email="rhea.lund@beispielschule.example.org", first_name="Rhea", last_name="Lund"),
                    a_stored_person(elsewhere, email="ivo.brandt@beispielschule.example.org", first_name="Ivo", last_name="Brandt"),
                ]
            )
            await database[Collection.SAISON_SPIELER].insert_many(
                [
                    documents.saison_spieler_document(mira, SAISON_ID, TEAM_OID),
                    documents.saison_spieler_document(renamed, SAISON_ID, TEAM_OID),
                    documents.saison_spieler_document(retired, SAISON_ID, TEAM_OID, inactive_since="2026-03-01"),
                    documents.saison_spieler_document(elsewhere, SAISON_ID, OTHER_TEAM_OID),
                ]
            )
            await seed(database, registrierung_document())
            for first_name, last_name in (("MIRA", "okafor"), ("Rhea", "Lund"), ("Ivo", "Brandt"), ("Neele", "Sandvik")):
                await seed(
                    database,
                    registrierung_document(
                        confirmed=False,
                        email=f"{first_name.lower()}.neu@beispielschule.example.org",
                        first_name=first_name,
                        last_name=last_name,
                    ),
                )

            listed = (await read(database, client)).registrierungen

        # Mira by name under a new address and unconfirmed. A retired row, another club's squad and a name the squad lacks
        # mark nobody, and nor does an address whose person is named otherwise.
        assert {row.first_name: row.in_kader for row in listed} == {
            "Thessaly": False,
            "MIRA": True,
            "Rhea": False,
            "Ivo": False,
            "Neele": False,
        }


class TestThePendingReadsCap:
    async def test_a_flood_of_unconfirmed_rows_hides_no_confirmed_one(self, mongo_replica_set_url: str):
        """Anybody holding the link types unconfirmed rows newer than every confirmed one, which newest first alone would cut."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            confirmed = await seed(database, registrierung_document())
            # One insert, in order: each `ObjectId` is newer than the one before, which the read's sort breaks its tie on.
            flood = [
                registrierung_document(confirmed=False, email=f"flut{index}@beispielschule.example.org", first_name=f"Flut{index}")
                for index in range(OPEN_REGISTRIERUNGEN_CAP)
            ]
            await database[Collection.REGISTRIERUNGEN].insert_many(flood)
            served = [row.registrierung_id for row in (await read(database, client)).registrierungen]

        # The confirmed row kept, the room left taken by the newest unconfirmed rows, newest first: the oldest is the one cut.
        assert served == [*reversed([row["_id"] for row in flood[1:]]), confirmed]


class TestThePendingReadServesNoAddress:
    async def test_no_key_or_value_of_an_address_birthdate_or_einwilligung_at_any_depth(self, mongo_replica_set_url: str):
        """Over the serialised body, so a nested block cannot smuggle one in."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            # A match, a confirmed row resolving to nobody and an unconfirmed row, each with an address and birthdate to find.
            await database[Collection.SPIELER].insert_one(a_stored_person(ObjectId(), first_name="Thessa"))
            await seed(database, registrierung_document())
            await seed(database, registrierung_document(email="zweite@beispielschule.example.org", first_name="Zweite"))
            await seed(database, registrierung_document(confirmed=False, email="dritte@beispielschule.example.org", first_name="Dritte"))

            async with app_client(mongo_replica_set_url, app=app_under_test(DATABASE_NAME), now=NOW) as http:
                response = await http.get(
                    f"/api/registrierungen/teams/{TEAM_OID}/saisons/{SAISON_ID}",
                    headers=StampedHeaders(ANNA, ADMIN_KEY, lane="person"),
                )

            status = response.status_code
            served = response.json()

        assert status == 200
        assert len(served["registrierungen"]) == 3
        assert "person" in keys_at_every_depth(served)
        assert not {"email", "phone", "birth_date", "einwilligung"} & set(keys_at_every_depth(served))
        text = json.dumps(served)
        assert not any(value in text for value in ("beispielschule.example.org", BIRTH_DATE, "@"))
