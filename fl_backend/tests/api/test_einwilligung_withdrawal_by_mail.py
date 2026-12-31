"""An administrator's entry of a withdrawal a person asked for by mail, on every record the address holds, and its dry run."""

import logging
from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Any, Final
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from httpx2 import Response
from pymongo.asynchronous.database import AsyncDatabase

from app.core.clock import utc_stamp
from app.core.collections import Collection
from app.shared.einwilligung_evidence import CHOICES, compose_initial
from tests.acts import acts_of, journal_records
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_AUTH, grants_for_the_suite
from tests.database import a_clean_database
from tests.documents import (
    SPIELER_TEXT_VERSION,
    bewerbung_document,
    confirmed_instant,
    confirmed_schiedsrichter_document,
    kontakte_document,
    kontaktperson_document,
    person_choices,
    picture_document,
    registrierung_confirmed,
    registrierung_document,
    saison_document,
    saison_team_document,
    spieler_document,
    team_document,
)
from tests.whole_database import everything_in
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_einwilligung_withdrawal_by_mail_test")

NOW = datetime(2026, 10, 3, 12, 0, tzinfo=ZoneInfo("Europe/Berlin"))
SAISON_ID = "2026"
TEAM_NAME = "Helmholtz-Gymnasium"
ROW_NAME = "Helmholtz"

TEAM_OID = ObjectId("6890a1b2c3d4e5f607860001")
ROW_OID = ObjectId("6890a1b2c3d4e5f607860002")
BEWERBUNG_OID = ObjectId("6890a1b2c3d4e5f607860003")
PUPIL_OID = ObjectId("6890a1b2c3d4e5f607860004")
SCHIEDSRICHTER_OID = ObjectId("6890a1b2c3d4e5f607860005")
REGISTRIERUNG_OID = ObjectId("6890a1b2c3d4e5f607860006")

# The person whose mail asked, holding a record of every kind and two seats of each seat's record, and somebody else
# holding the third seat. Typed as the mail's sender wrote it, which the entry folds as the records store it.
PERSON = "kim.kontakt@example.com"
TYPED = "Kim.Kontakt@Example.com"
OTHER = "lou.leitner@example.com"

URL = "/api/identity/withdrawal"
EVERY_CHOICE: Final = list(CHOICES)


def _seat(email: str) -> dict[str, Any]:
    """A seat its own person confirmed, granting WhatsApp and media."""

    held = kontaktperson_document("Kim", confirmed_at="2026-02-10", einwilligung={"whatsapp": True, "website_media": True})

    return {**held, "email": email}


KONTAKTE: Final = kontakte_document(
    trainer=_seat(PERSON), ansprechperson=_seat(PERSON), stellvertretung=_seat(OTHER), trainer_is_also="ansprechperson"
)

# The pupil's own confirmation, granting all but pictures on Instagram.
PUPIL_EINWILLIGUNG: Final = compose_initial(
    confirmed_at="2026-01-20",
    chosen=person_choices(website_name=True, website_media=True, instagram_name=True),
    at=confirmed_instant("2026-01-20"),
    text_version=SPIELER_TEXT_VERSION,
)


async def seeded(database: AsyncDatabase) -> None:
    await database[Collection.GRANTS].insert_many(grants_for_the_suite())
    await database[Collection.TEAMS].insert_one(team_document(TEAM_OID, TEAM_NAME, "HEX"))
    await database[Collection.SAISONS].insert_one(saison_document(SAISON_ID, "active"))
    await database[Collection.SAISON_TEAMS].insert_one(
        {**saison_team_document(SAISON_ID, TEAM_OID, ROW_NAME, "HEX", kontakte=KONTAKTE), "_id": ROW_OID}
    )
    await database[Collection.BEWERBUNGEN].insert_one(
        bewerbung_document(BEWERBUNG_OID, SAISON_ID, "submitted", kontakte=KONTAKTE, submitted_at="2026-02-01", team_id=TEAM_OID)
    )
    await database[Collection.SPIELER].insert_one(spieler_document(PUPIL_OID, "Anna", "Muster", email=PERSON, einwilligung=PUPIL_EINWILLIGUNG))
    await database[Collection.PICTURES].insert_one(picture_document("spieler", PUPIL_OID))
    # Retired, which a withdrawal reaches too; publishing the name and no media, as their own confirmation left it.
    await database[Collection.SCHIEDSRICHTER].insert_one(
        confirmed_schiedsrichter_document(SCHIEDSRICHTER_OID, PERSON, "Rita Ref", confirmed_at="2026-02-01", inactive_since="2026-07-01")
    )
    await database[Collection.REGISTRIERUNGEN].insert_one(
        registrierung_document(
            REGISTRIERUNG_OID,
            PERSON,
            saison_id=SAISON_ID,
            team_id=TEAM_OID,
            first_name="Rosa",
            last_name="Reg",
            token="registration-link",
            submitted_at="2026-01-02",
            deadline="2026-01-09",
            confirmed=registrierung_confirmed(
                birth_date="2009-05-04", today="2026-01-03", at="2026-01-03T08:00:00+00:00", website_name=True, website_media=False
            ),
        )
    )


# Each record at the address: its collection, its id, the blocks the person holds there, by path, and the seats they sit in.
RECORDS: Final[dict[str, tuple[Collection, ObjectId, tuple[str, ...], list[str]]]] = {
    "spieler": (Collection.SPIELER, PUPIL_OID, ("einwilligung",), []),
    "schiedsrichter": (Collection.SCHIEDSRICHTER, SCHIEDSRICHTER_OID, ("einwilligung",), []),
    "kontakt_seats": (
        Collection.SAISON_TEAMS,
        ROW_OID,
        ("kontakte.trainer.einwilligung", "kontakte.ansprechperson.einwilligung"),
        ["ansprechperson", "trainer"],
    ),
    "bewerbung_seats": (
        Collection.BEWERBUNGEN,
        BEWERBUNG_OID,
        ("kontakte.trainer.einwilligung", "kontakte.ansprechperson.einwilligung"),
        ["ansprechperson", "trainer"],
    ),
    "registrierungen": (Collection.REGISTRIERUNGEN, REGISTRIERUNG_OID, ("einwilligung",), []),
}

# What the mail naming every choice ends on each kind: every grant the seed gives, the others
# being withheld already.
EVERY_CHOICE_ENDS: Final = {
    "spieler": ["website_name", "website_media", "instagram_name"],
    "schiedsrichter": ["website_name"],
    "kontakt_seats": ["website_media", "whatsapp"],
    "bewerbung_seats": ["website_media", "whatsapp"],
    "registrierungen": ["website_name"],
}

# The Protokoll's row of each kind, as `acts_of` reads it, and its label.
ACTS: Final = {
    "spieler": (("spieler.einwilligung_withdrawn", ADMIN_AUTH.email, None, PUPIL_OID), None),
    "schiedsrichter": (("schiedsrichter.einwilligung_withdrawn", ADMIN_AUTH.email, None, SCHIEDSRICHTER_OID), None),
    "kontakt_seats": (("team.seat_einwilligung_withdrawn", ADMIN_AUTH.email, None, TEAM_OID), ROW_NAME),
    "bewerbung_seats": (("bewerbung.seat_einwilligung_withdrawn", ADMIN_AUTH.email, None, BEWERBUNG_OID), TEAM_NAME),
    "registrierungen": (("registrierung.einwilligung_withdrawn", ADMIN_AUTH.email, None, REGISTRIERUNG_OID), None),
}


def block(document: Mapping[str, Any], path: str) -> Mapping[str, Any]:
    """The consent block at a dotted path."""

    held: Any = document
    for name in path.split("."):
        held = held[name]

    return held


async def records_of(database: AsyncDatabase) -> dict[str, dict[str, Any]]:
    """Each kind's record at the address as it stands."""

    found = {kind: await database[collection].find_one({"_id": record_id}) for kind, (collection, record_id, *_) in RECORDS.items()}
    assert all(record is not None for record in found.values())

    return {kind: dict(record or {}) for kind, record in found.items()}


async def entered(
    url: str, choices: Sequence[str]
) -> tuple[Response, dict[str, dict[str, Any]], dict[str, dict[str, Any]], list[Any], list[Any], int]:
    """The entry posted once, each kind's record before and after, the Protokoll's rows and their labels, and the photos left."""

    async with a_clean_database(url, DATABASE_NAME) as (_, database):
        await seeded(database)
        before = await records_of(database)
        async with app_client(url, app=app_under_test(DATABASE_NAME), now=NOW) as http:
            response = await http.post(URL, json={"email": TYPED, "choices": choices}, headers=ADMIN_AUTH)
        after = await records_of(database)
        acts = await acts_of(database)
        labels = [row["label"] async for row in database[Collection.ACTION_LOG].find().sort("_id", 1)]
        photos = await database[Collection.PICTURES].count_documents({"owner_id": PUPIL_OID})

    return response, before, after, acts, labels, photos


def report(**ended: list[str]) -> dict[str, list[str]]:
    """The entry's answer: per kind what it ends, nothing where a kind is not named."""

    return {kind: ended.get(kind, []) for kind in RECORDS}


def withdrawn(was: Mapping[str, Any], choice: str) -> tuple[Any, Any]:
    """A choice and its evidence as the entry leaves a block that granted it: withheld, marked `via` `mail`, naming the grant."""

    return False, {"at": utc_stamp(NOW), "via": "mail", "given_before": was["evidence"][choice]}


def kept(was: Mapping[str, Any], choice: str) -> tuple[Any, Any]:
    return was[choice], was["evidence"][choice]


async def test_every_kind_at_the_address_ends_each_named_choice_it_grants(mongo_replica_set_url: str, caplog: pytest.LogCaptureFixture):
    """Each kind's record moves, recorded under its own act and journalled once, and the other person's seat stays."""

    with caplog.at_level(logging.INFO):
        response, before, after, acts, labels, _ = await entered(mongo_replica_set_url, EVERY_CHOICE)
    journalled = [vars(line) for line in journal_records(caplog)]

    assert (response.status_code, response.json()) == (200, report(**EVERY_CHOICE_ENDS))
    assert len(acts) == len(RECORDS)
    for kind, (collection, record_id, paths, seats) in RECORDS.items():
        moves = EVERY_CHOICE_ENDS[kind]
        for path in paths:
            was, held = block(before[kind], path), block(after[kind], path)
            for choice in was["evidence"]:
                # A choice withheld already keeps its own evidence, so the record keeps who set it and when.
                expected = withdrawn(was, choice) if choice in moves else kept(was, choice)
                assert (held[choice], held["evidence"][choice]) == expected, (kind, path, choice)
        if seats:
            assert after[kind]["kontakte"]["stellvertretung"] == before[kind]["kontakte"]["stellvertretung"], kind
        # Past the count, as the person's own press is: no form saves the consent.
        assert after[kind].get("version") == before[kind].get("version"), kind
        act, label = ACTS[kind]
        assert act in acts, kind
        assert labels[acts.index(act)] == label, kind
        lines = [line for line in journalled if line["records"] == [f"{collection}/{record_id}"]]
        assert [(line["act"], line["choices"], line["seats"]) for line in lines] == [("withdrawal", moves, seats)], kind


# Each choice alone, on an address holding a pupil and seats: the kinds it ends one on.
ONE_CHOICE: Final = {
    "website_name": ("spieler", "schiedsrichter", "registrierungen"),
    "instagram_name": ("spieler",),
    "whatsapp": ("kontakt_seats", "bewerbung_seats"),
    "website_media": ("spieler", "kontakt_seats", "bewerbung_seats"),
}


@pytest.mark.parametrize("choice", ONE_CHOICE, ids=ONE_CHOICE)
async def test_each_choice_ends_its_own_einwilligung_and_leaves_the_others_granted(mongo_replica_set_url: str, choice: str):
    """The name off the website leaves a seat's WhatsApp consent granted, and WhatsApp leaves the pupil's name published."""

    ends = {kind: [choice] for kind in ONE_CHOICE[choice]}

    response, before, after, acts, _, photos = await entered(mongo_replica_set_url, [choice])

    assert (response.status_code, response.json()) == (200, report(**ends))
    for kind, (_collection, _record_id, paths, _seats) in RECORDS.items():
        for path in paths:
            was, held = block(before[kind], path), block(after[kind], path)
            for each in was["evidence"]:
                expected = withdrawn(was, each) if kind in ends and each == choice else kept(was, each)
                assert (held[each], held["evidence"][each]) == expected, (kind, path, each)
    assert len(acts) == len(ends)
    # The photo stands on the two website consents.
    assert photos == (0 if choice.startswith("website") else 1)


async def test_the_dry_run_answers_the_entrys_report_and_writes_nothing(mongo_replica_set_url: str, caplog: pytest.LogCaptureFixture):
    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await seeded(database)
        before = await everything_in(database)
        with caplog.at_level(logging.INFO):
            async with app_client(mongo_replica_set_url, app=app_under_test(DATABASE_NAME), now=NOW) as http:
                response = await http.post(URL, params={"dry_run": "true"}, json={"email": TYPED, "choices": EVERY_CHOICE}, headers=ADMIN_AUTH)
        after = await everything_in(database)

    assert (response.status_code, response.json()) == (200, report(**EVERY_CHOICE_ENDS))
    assert after == before
    assert journal_records(caplog) == []


async def test_a_choice_already_withheld_is_left_out_and_a_second_mail_moves_nothing(
    mongo_replica_set_url: str, caplog: pytest.LogCaptureFixture
):
    """The second mail's answer names nothing, the first entry's evidence stands, and the Protokoll holds the first's acts alone."""

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await seeded(database)
        async with app_client(mongo_replica_set_url, app=app_under_test(DATABASE_NAME), now=NOW) as http:
            first = await http.post(URL, json={"email": TYPED, "choices": EVERY_CHOICE}, headers=ADMIN_AUTH)
            once = await records_of(database)
            with caplog.at_level(logging.INFO):
                second = await http.post(URL, json={"email": TYPED, "choices": EVERY_CHOICE}, headers=ADMIN_AUTH)
        twice = await records_of(database)
        acts = await acts_of(database)

    assert (first.status_code, first.json()) == (200, report(**EVERY_CHOICE_ENDS))
    assert (second.status_code, second.json()) == (200, report())
    assert twice == once
    assert len(acts) == len(RECORDS)
    assert journal_records(caplog) == []


async def test_the_entry_tells_every_holder_once_a_record_of_what_is_ended_by_hand(mongo_replica_set_url: str):
    """The administrator entering it need not be the one keeping the groups or the league's Instagram."""

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await seeded(database)
        await database[Collection.SCHIEDSRICHTER].update_one({"_id": SCHIEDSRICHTER_OID}, {"$set": {"einwilligung.whatsapp": True}})
        async with app_client(mongo_replica_set_url, app=app_under_test(DATABASE_NAME), now=NOW) as http:
            await http.post(URL, json={"email": TYPED, "choices": EVERY_CHOICE}, headers=ADMIN_AUTH)
        owed = [(row["to"], row["data"]) async for row in database[Collection.OUTBOX].find()]

    facts = {"kind": "withdrawal_notice", "as_schiedsrichter": False, "whatsapp_elsewhere": False, "erased": False}
    on_a_seat = {"name": "Kim Kim-Mustermann", "phone": "+49 171 3920000", "withdrawn": ["website_media", "whatsapp"]}
    # The registration granted the name on the website alone, which no holder has to take down.
    notices = [
        {"name": "Anna Muster", "phone": None, "withdrawn": ["website_media", "instagram_name"], "seat": None},
        {"name": "Rita Ref", "phone": "+49 69 90009202", "withdrawn": ["whatsapp"], "seat": None, "as_schiedsrichter": True},
        {**on_a_seat, "seat": {"team": ROW_NAME, "saison_id": SAISON_ID}},
        {**on_a_seat, "seat": {"team": TEAM_NAME, "saison_id": SAISON_ID}},
    ]
    for grant in grants_for_the_suite():
        told = [data for to, data in owed if to == grant["address"]]
        assert told == [{**facts, "withdrawn_on": "2026-10-03", **notice} for notice in notices]
