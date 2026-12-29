"""The account page's read, and the press its person makes on each record it serves beside the pupil's."""

from collections.abc import AsyncGenerator, Callable, Mapping
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from httpx2 import AsyncClient, Response
from pymongo.asynchronous.database import AsyncDatabase

from app.api.registrierungen.services import compose_decline_update
from app.core.codes import Code
from app.core.collections import Collection
from app.shared.einwilligung_evidence import EVIDENCE
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_KEY, grants_for_the_suite
from tests.database import a_clean_database
from tests.documents import (
    AUSTRITT,
    SCHIEDSRICHTER_TEXT_VERSION,
    SEAT_TEXT_VERSION,
    SPIELER_TEXT_VERSION,
    bewerbung_document,
    kontakte_document,
    kontaktperson_document,
    new_schule_document,
    own_einwilligung_document,
    person_choices,
    person_press,
    registrierung_confirmed,
    registrierung_document,
    saison_document,
    saison_team_document,
    schiedsrichter_document,
    seat_press,
    spiel_document,
    spieler_document,
    team_document,
)
from tests.session_headers import StampedHeaders
from tests.stored import the_row
from tests.worker import worker_database

DATABASE_NAME = worker_database("fl_account_einwilligung_test")

NOW = datetime(2026, 10, 3, 12, 0, tzinfo=ZoneInfo("Europe/Berlin"))

# The folded form a signed-in person is bound under, which every record stores.
IDENTIFIER = "ortrud.zwiebelmayer@schule.example.org"
SCHIEDSRICHTER_STORED = IDENTIFIER
RETIRED = "rudolf.ruhestand@schule.example.org"
UNCONFIRMED = "ottilie.wartezeit@schule.example.org"
BYSTANDER = "baldur.krautzberger@example.com"

ACCOUNT_PATH = "/api/account/einwilligungen"

PAST_SAISON = "2025"
ACTIVE_SAISON = "2026"
TEAM_A_OID = ObjectId("6890a1b2c3d4e5f607850001")
TEAM_B_OID = ObjectId("6890a1b2c3d4e5f607850002")
ROW_NAME_A_PAST = "Helmholtz"
ROW_NAME_A_ACTIVE = "Helmholtz-Gymnasium"
ROW_NAME_B = "Lessing"
PUPIL_OID = ObjectId("6890a1b2c3d4e5f607850021")
NOBODY = "niemand@schule.example.org"

SCHIEDSRICHTER_OID = ObjectId("6890a1b2c3d4e5f607850011")
RETIRED_OID = ObjectId("6890a1b2c3d4e5f607850013")
UNCONFIRMED_OID = ObjectId("6890a1b2c3d4e5f607850014")
BYSTANDER_OID = ObjectId("6890a1b2c3d4e5f607850019")
ELSEWHERE = IDENTIFIER.replace("@schule.example.org", "@anderswo.example.org")
ELSEWHERE_OID = ObjectId("6890a1b2c3d4e5f60785001a")

# A fixture the referee leads, embedding their name: the copy a withdrawal would be fanned out onto.
SPIEL = spiel_document(
    spiel_id=ObjectId("6890a1b2c3d4e5f607850041"),
    saison_id="2026",
    spiel_nr=1,
    spieltag_id=ObjectId("6890a1b2c3d4e5f607850042"),
    schiedsrichter={"schiedsrichter_id": SCHIEDSRICHTER_OID, "payment": 20},
)
ADULT_BIRTHDATE = "2000-05-09"
# The club the referee belongs to, and the last day of the licence the league saw.
SCHIEDSRICHTER_TEAM_OID = TEAM_A_OID
SCHEIN_EXPIRES_ON = "2027-08-31"
SEVENTEEN_BIRTHDATE = "2008-10-04"


# The instant each seeded record's own confirmation was pressed, and the evidence it left on each choice.
CONFIRMED_AT = "2026-09-02T08:00:00+00:00"
CONFIRMED_RECEIPT = {"at": CONFIRMED_AT, "text_version": SCHIEDSRICHTER_TEXT_VERSION}


def _einwilligung(*, text_version: str = SCHIEDSRICHTER_TEXT_VERSION, **fields: Any) -> dict[str, Any]:
    """A referee's record as their confirmation left it, or with `text_versions` a pupil's."""

    return own_einwilligung_document(text_version=text_version, confirmed_at="2026-09-02", at=CONFIRMED_AT, **fields)


def _schiedsrichter(schiedsrichter_id: ObjectId, email: str, name: str, **fields: Any) -> dict[str, Any]:
    # The `version` the create writes, which the editor's save is checked against.
    return schiedsrichter_document(
        schiedsrichter_id,
        email=email,
        name=name,
        default_payment=20,
        **{"einwilligung": _einwilligung(), "birth_date": ADULT_BIRTHDATE, "version": 0, **fields},
    )


def _block(einwilligung: dict[str, Any]) -> dict[str, Any]:
    """The block without its evidence, which the cases on a press assert by themselves."""

    return {key: value for key, value in einwilligung.items() if key != EVIDENCE}


# `NOW` in UTC, as evidence spells its instant.
AT = "2026-10-03T10:00:00+00:00"


def _payload(**moved: bool) -> dict[str, Any]:
    return person_press(SCHIEDSRICHTER_TEXT_VERSION, **moved)


# The administrator whose save a case sends, one the suite's grants hold.
EDITOR = "admin@frankfurtleague.de"


def _person(email: str) -> StampedHeaders:
    return StampedHeaders(email, ADMIN_KEY, lane="person")


def _schiedsrichter_path(schiedsrichter_id: ObjectId | str) -> str:
    return f"/api/schiedsrichter/{schiedsrichter_id}/einwilligung"


async def _editor_save(http: AsyncClient, database: AsyncDatabase, *, version: int, default_payment: int) -> Response:
    """The referee editor's save of the seeded referee on `version`, sent by an administrator the suite's grants hold."""

    await database[Collection.GRANTS].insert_many(grants_for_the_suite())

    return await http.patch(
        f"/api/schiedsrichter/{SCHIEDSRICHTER_OID}",
        json={
            "first_name": "Ortrud",
            "last_name": "Zwiebelmayer",
            "team_id": str(SCHIEDSRICHTER_TEAM_OID),
            "schein_expires_on": SCHEIN_EXPIRES_ON,
            "default_payment": default_payment,
            "kontakt": {"phone": "+49 69 90009202", "email": SCHIEDSRICHTER_STORED},
            "version": version,
        },
        headers=StampedHeaders(EDITOR, ADMIN_KEY),
    )


# The instant each seeded seat's own confirmation was pressed, and the evidence it left on each choice.
SEAT_ANSWERED_AT = "2026-09-03T08:00:00+00:00"
SEAT_RECEIPT = {"at": SEAT_ANSWERED_AT, "text_version": SEAT_TEXT_VERSION}


def _seat(email: str, *, confirmed_at: str | None = "2026-09-03", **einwilligung: Any) -> dict[str, Any]:
    """One contact seat, confirmed by its own person unless the caller says otherwise."""

    return kontaktperson_document(
        "Ortrud",
        confirmed_at=confirmed_at,
        at=SEAT_ANSWERED_AT,
        email=email,
        phone="+49 69 90009101",
        birth_date=ADULT_BIRTHDATE,
        einwilligung={"date": "2026-09-01", **einwilligung},
    )


async def _seed(database: AsyncDatabase) -> None:
    # The clubs as they are called today, apart from each season row's copy, so the `{schule}` fill is seen to be the club's.
    await database[Collection.TEAMS].insert_many(
        [team_document(TEAM_A_OID, "Helmholtz-Gymnasium Frankfurt", "HEX"), team_document(TEAM_B_OID, "Lessing-Gymnasium", "LEX")]
    )
    await database[Collection.SAISONS].insert_many([saison_document(PAST_SAISON, "past"), saison_document(ACTIVE_SAISON, "active")])
    await database[Collection.SAISON_TEAMS].insert_many(
        [
            # One person in two seats of one past row: one entry, both seats named.
            saison_team_document(
                PAST_SAISON,
                TEAM_A_OID,
                ROW_NAME_A_PAST,
                "HEX",
                kontakte=kontakte_document(
                    trainer=_seat(SCHIEDSRICHTER_STORED, website_media=True),
                    ansprechperson=_seat(SCHIEDSRICHTER_STORED, website_media=True),
                    trainer_is_also="ansprechperson",
                ),
            ),
            saison_team_document(
                ACTIVE_SAISON,
                TEAM_B_OID,
                ROW_NAME_B,
                "LEX",
                kontakte=kontakte_document(
                    trainer=_seat(BYSTANDER, website_media=True), stellvertretung=_seat(SCHIEDSRICHTER_STORED, website_media=True)
                ),
            ),
            # Awaiting its person's confirmation: nothing on it to change yet.
            saison_team_document(
                ACTIVE_SAISON,
                TEAM_A_OID,
                ROW_NAME_A_ACTIVE,
                "HEX",
                kontakte=kontakte_document(trainer=_seat(SCHIEDSRICHTER_STORED, confirmed_at=None)),
            ),
        ]
    )
    await database[Collection.SPIELE].insert_one(dict(SPIEL))
    await database[Collection.SPIELER].insert_one(
        spieler_document(
            PUPIL_OID,
            "Ortrud",
            "Zwiebelmayer",
            email=IDENTIFIER,
            birth_date=ADULT_BIRTHDATE,
            einwilligung=_einwilligung(text_version=SPIELER_TEXT_VERSION),
        )
    )
    await database[Collection.SCHIEDSRICHTER].insert_many(
        [
            # A club and a licence of their own, which the account entry serves as stored.
            _schiedsrichter(
                SCHIEDSRICHTER_OID,
                SCHIEDSRICHTER_STORED,
                "Ortrud Zwiebelmayer",
                team_id=SCHIEDSRICHTER_TEAM_OID,
                schein_expires_on=SCHEIN_EXPIRES_ON,
            ),
            _schiedsrichter(
                RETIRED_OID,
                RETIRED,
                "Rudolf Ruhestand",
                inactive_since="2026-07-01",
                einwilligung=_einwilligung(website_media=True, instagram_name=True),
            ),
            _schiedsrichter(UNCONFIRMED_OID, UNCONFIRMED, "Ottilie Wartezeit", birth_date=None, einwilligung=None),
            _schiedsrichter(BYSTANDER_OID, BYSTANDER, "Baldur Krautzberger"),
            # Confirmed, at the asked address's local part: every read narrowed by that local part reaches it, and the fold
            # after the read alone keeps it from the asker's page, list and press.
            _schiedsrichter(ELSEWHERE_OID, ELSEWHERE, "Ortrud Anderswo"),
        ]
    )


@asynccontextmanager
async def served(url: str) -> AsyncGenerator[tuple[AsyncClient, AsyncDatabase]]:
    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (_client, database):
        await _seed(database)
        async with app_client(url, app=app_under_test(DATABASE_NAME), now=NOW) as http:
            yield http, database


async def _records(database: AsyncDatabase) -> dict[Any, Any]:
    return {row["_id"]: row async for row in database[Collection.SCHIEDSRICHTER].find({}, {"einwilligung": 1})}


@pytest.mark.db
class TestTheChoices:
    async def test_moving_one_choice_moves_this_row_alone_writes_no_spiel_and_leaves_the_others(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            before = await _records(database)
            response = await http.patch(
                _schiedsrichter_path(SCHIEDSRICHTER_OID), json=_payload(website_name=False), headers=_person(IDENTIFIER)
            )
            after, spiele = await _records(database), await database[Collection.SPIELE].find({}).to_list()

        assert response.status_code == 204, response.text
        assert _block(after[SCHIEDSRICHTER_OID]["einwilligung"]) == {
            **_block(before[SCHIEDSRICHTER_OID]["einwilligung"]),
            "website_name": False,
        }
        # The moved choice alone, under the account control's label, naming the grant its confirmation gave.
        assert after[SCHIEDSRICHTER_OID]["einwilligung"][EVIDENCE] == {
            **dict.fromkeys(person_choices(), CONFIRMED_RECEIPT),
            "website_name": {"at": AT, "text_version": SCHIEDSRICHTER_TEXT_VERSION, "given_before": CONFIRMED_RECEIPT},
        }
        assert {key: value for key, value in after.items() if key != SCHIEDSRICHTER_OID} == {
            key: value for key, value in before.items() if key != SCHIEDSRICHTER_OID
        }
        # No copy of the verdict on the fixture naming the referee, held byte for byte.
        assert spiele == [SPIEL]

    async def test_a_press_moving_no_choice_writes_nothing(self, mongo_replica_set_url: str):
        """The stored answer sent again: no evidence restamped, and no log row."""

        async with served(mongo_replica_set_url) as (http, database):
            before = await _records(database), await database[Collection.ACTION_LOG].count_documents({})
            response = await http.patch(_schiedsrichter_path(SCHIEDSRICHTER_OID), json=_payload(website_name=True), headers=_person(IDENTIFIER))
            after = (await _records(database), await database[Collection.ACTION_LOG].count_documents({}))

        assert response.status_code == 204, response.text
        assert after == before

    async def test_a_grant_is_evidenced_beside_the_others(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            response = await http.patch(
                _schiedsrichter_path(SCHIEDSRICHTER_OID), json=_payload(website_media=True), headers=_person(IDENTIFIER)
            )
            after = await _records(database)

        assert response.status_code == 204, response.text
        assert _block(after[SCHIEDSRICHTER_OID]["einwilligung"]) == _block(_einwilligung(website_media=True))
        assert after[SCHIEDSRICHTER_OID]["einwilligung"][EVIDENCE] == {
            **dict.fromkeys(person_choices(), CONFIRMED_RECEIPT),
            "website_media": {"at": AT, "text_version": SCHIEDSRICHTER_TEXT_VERSION},
        }

    async def test_an_editor_opened_before_the_press_saves_and_the_press_stands(self, mongo_replica_set_url: str):
        """The consent is no field the editor saves, so a press leaves the version the editor was served."""

        async with served(mongo_replica_set_url) as (http, database):
            opened = await database[Collection.SCHIEDSRICHTER].find_one({"_id": SCHIEDSRICHTER_OID}, {"version": 1})
            assert opened is not None
            pressed = await http.patch(_schiedsrichter_path(SCHIEDSRICHTER_OID), json=_payload(website_name=False), headers=_person(IDENTIFIER))
            saved = await _editor_save(http, database, version=opened["version"], default_payment=25)
            stored = await the_row(database, Collection.SCHIEDSRICHTER, SCHIEDSRICHTER_OID)

        assert (pressed.status_code, saved.status_code) == (204, 200), (pressed.text, saved.text)
        assert (saved.json()["version"], stored["default_payment"], stored["einwilligung"]["website_name"]) == (1, 25, False)


@pytest.mark.db
class TestARecordNotHeld:
    @pytest.mark.parametrize(
        ("email", "schiedsrichter_id"),
        [(IDENTIFIER, BYSTANDER_OID), (IDENTIFIER, ELSEWHERE_OID), (UNCONFIRMED, UNCONFIRMED_OID)],
        ids=["another-persons-row", "another-mailbox-at-the-local-part", "unconfirmed"],
    )
    async def test_a_row_that_is_not_the_addresss_own_is_refused_and_unwritten(
        self, mongo_replica_set_url: str, email: str, schiedsrichter_id: ObjectId
    ):
        async with served(mongo_replica_set_url) as (http, database):
            before = await _records(database)
            response = await http.patch(_schiedsrichter_path(schiedsrichter_id), json=_payload(website_name=False), headers=_person(email))
            after = await _records(database)

        assert (response.status_code, response.json()["error_code"]) == (403, Code.ROLE_NOT_HELD)
        assert after == before


async def _withdrawn_then_granted(http: AsyncClient, path: str, press: Callable[..., dict[str, Any]], email: str) -> tuple[int, str | None]:
    """A media withdrawal, then a grant: the grant's status and code are the record's to answer."""

    withdrawn = await http.patch(path, json=press(website_media=False), headers=_person(email))
    assert withdrawn.status_code == 204, withdrawn.text

    granted = await http.patch(path, json=press(website_media=True), headers=_person(email))

    return granted.status_code, None if granted.status_code == 204 else granted.json()["error_code"]


@pytest.mark.db
class TestGivableIsTheGrantThePressTakes:
    """Every entry the account read serves is offered a grant exactly where its PATCH takes one."""

    @staticmethod
    async def _a_withdrawn_teams_confirmed_seat(database: AsyncDatabase) -> None:
        # Beside the asker's live seat of the same season, so a `givable` judged by the season alone offers it a grant.
        await database[Collection.SAISON_TEAMS].update_one(
            {"team_id": TEAM_A_OID, "saison_id": ACTIVE_SAISON},
            {"$set": {"kontakte.trainer.einwilligung.confirmed_at": "2026-09-03", "austritt": dict(AUSTRITT)}},
        )

    @pytest.mark.parametrize("email", [IDENTIFIER, RETIRED], ids=["a live person", "a retired referee"])
    async def test_a_grant_is_taken_on_each_served_entry_exactly_where_the_read_offered_one(self, mongo_replica_set_url: str, email: str):
        async with served(mongo_replica_set_url) as (http, database):
            await self._a_withdrawn_teams_confirmed_seat(database)
            body = (await http.get(ACCOUNT_PATH, headers=_person(email))).json()
            outcomes: list[tuple[str, bool, tuple[int, str | None]]] = []

            for entry in body["schiedsrichter"]:
                granted = await _withdrawn_then_granted(http, _schiedsrichter_path(entry["schiedsrichter_id"]), _payload, email)
                outcomes.append((entry["schiedsrichter_id"], entry["givable"], granted))

            for seat in body["seats"]:
                granted = await _withdrawn_then_granted(http, _seat_path(seat["team_id"], seat["saison_id"]), seat_press, email)
                outcomes.append((f"{seat['team_id']}/{seat['saison_id']}", seat["givable"], granted))

        assert outcomes, "the read served nothing, so nothing was compared"
        assert [(entry, answer) for entry, _, answer in outcomes] == [
            (entry, (204, None) if givable else (403, Code.GIVING_NOT_ALLOWED)) for entry, givable, _ in outcomes
        ]
        assert {givable for _, givable, _ in outcomes} == ({True, False} if email == IDENTIFIER else {False})


@pytest.mark.db
class TestTheAccountPagesRead:
    async def test_every_confirmed_record_the_address_holds_is_answered_past_saisons_included(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, _database):
            response = await http.get(ACCOUNT_PATH, headers=_person(IDENTIFIER))

        assert response.status_code == 200, response.text
        body = response.json()
        assert body["spieler"]["spieler_id"] == str(PUPIL_OID)
        assert [
            (record["schiedsrichter_id"], record["name"], record["schein_expires_on"], record["birth_date"])
            for record in body["schiedsrichter"]
        ] == [(str(SCHIEDSRICHTER_OID), "Ortrud Zwiebelmayer", SCHEIN_EXPIRES_ON, ADULT_BIRTHDATE)]
        assert [
            (seat["team_name"], seat["saison_id"], sorted(seat["seats"]), seat["einwilligung"]["website_media"], seat["givable"])
            for seat in body["seats"]
        ] == [
            (ROW_NAME_B, ACTIVE_SAISON, ["stellvertretung"], True, True),
            (ROW_NAME_A_PAST, PAST_SAISON, ["ansprechperson", "trainer"], True, False),
        ]

    async def test_each_held_seat_serves_its_person_as_that_seat_stores_them(self, mongo_replica_set_url: str):
        """One person on two seats may be typed two ways, so each seat's name, telephone and birthdate is served, on rows and applications."""

        async with served(mongo_replica_set_url) as (http, database):
            await database[Collection.SAISON_TEAMS].update_one(
                {"team_id": TEAM_A_OID, "saison_id": PAST_SAISON},
                {"$set": {"kontakte.ansprechperson.last_name": "Zwiebelmeyer", "kontakte.ansprechperson.phone": "+49 69 90009102"}},
            )
            await _bewerbungen(database)
            response = await http.get(ACCOUNT_PATH, headers=_person(IDENTIFIER))

        assert response.status_code == 200, response.text
        body = response.json()
        ortrud = {"first_name": "Ortrud", "last_name": "Ortrud-Mustermann", "phone": "+49 69 90009101", "birth_date": ADULT_BIRTHDATE}
        [past] = [seat for seat in body["seats"] if seat["saison_id"] == PAST_SAISON]
        assert past["persons"] == [
            {"seat": "trainer", **ortrud},
            {"seat": "ansprechperson", **ortrud, "last_name": "Zwiebelmeyer", "phone": "+49 69 90009102"},
        ]
        assert [bewerbung["persons"] for bewerbung in body["bewerbungen"]] == [
            [{"seat": "trainer", **ortrud}, {"seat": "ansprechperson", **ortrud}]
        ]


# A seated grant's withdrawal, naming the grant the seat's own confirmation gave.
SEAT_WITHDRAWAL = {"at": AT, "text_version": SEAT_TEXT_VERSION, "given_before": SEAT_RECEIPT}


def _seat_path(team_id: ObjectId | str, saison_id: str) -> str:
    return f"/api/teams/{team_id}/saisons/{saison_id}/einwilligung"


async def _rows(database: AsyncDatabase) -> dict[Any, Any]:
    return {
        (row["team_id"], row["saison_id"]): row["kontakte"]
        async for row in database[Collection.SAISON_TEAMS].find({}, {"team_id": 1, "saison_id": 1, "kontakte": 1})
    }


async def _seat_press(
    http: AsyncClient, database: AsyncDatabase, email: str, team_id: ObjectId, saison_id: str, media: bool
) -> tuple[Any, dict[Any, Any], dict[Any, Any]]:
    """A press's response, and the rows before and after it."""

    stored = await _rows(database)
    response = await http.patch(_seat_path(team_id, saison_id), json=seat_press(website_media=media), headers=_person(email))
    return response, stored, await _rows(database)


@pytest.mark.db
class TestTheSeatsMediaChoice:
    async def test_a_withdrawal_moves_the_askers_seats_on_that_row_and_no_other_seat_or_row(self, mongo_replica_set_url: str):
        """The case that goes red the day the write reaches every seat of the row rather than the asker's."""

        async with served(mongo_replica_set_url) as (http, database):
            response, before, after = await _seat_press(http, database, IDENTIFIER, TEAM_B_OID, ACTIVE_SAISON, False)

        assert response.status_code == 204, response.text
        row_before, row_after = before[(TEAM_B_OID, ACTIVE_SAISON)], after[(TEAM_B_OID, ACTIVE_SAISON)]
        assert _block(row_after["stellvertretung"]["einwilligung"]) == {
            **_block(row_before["stellvertretung"]["einwilligung"]),
            "website_media": False,
        }
        assert row_after["stellvertretung"]["einwilligung"][EVIDENCE] == {
            "whatsapp": SEAT_RECEIPT,
            "website_media": SEAT_WITHDRAWAL,
            "instagram_media": SEAT_RECEIPT,
        }
        assert row_after["trainer"] == row_before["trainer"]
        assert {key: value for key, value in after.items() if key != (TEAM_B_OID, ACTIVE_SAISON)} == {
            key: value for key, value in before.items() if key != (TEAM_B_OID, ACTIVE_SAISON)
        }

    @pytest.mark.parametrize(("email", "team_id"), [(IDENTIFIER, TEAM_A_OID), (NOBODY, TEAM_B_OID)], ids=["unconfirmed-seat", "no-seat"])
    async def test_a_row_holding_no_confirmed_seat_of_the_address_is_refused_and_unwritten(
        self, mongo_replica_set_url: str, email: str, team_id: ObjectId
    ):
        async with served(mongo_replica_set_url) as (http, database):
            response, before, after = await _seat_press(http, database, email, team_id, ACTIVE_SAISON, False)

        assert (response.status_code, response.json()["error_code"]) == (403, Code.ROLE_NOT_HELD)
        assert after == before

    async def test_a_press_moving_no_seat_writes_nothing(self, mongo_replica_set_url: str):
        """The row's held seat already grants media, so pressing it on again restamps nothing and logs nothing."""

        async with served(mongo_replica_set_url) as (http, database):
            before = await _rows(database), await database[Collection.ACTION_LOG].count_documents({})
            response, _, _ = await _seat_press(http, database, IDENTIFIER, TEAM_B_OID, ACTIVE_SAISON, True)
            after = (await _rows(database), await database[Collection.ACTION_LOG].count_documents({}))

        assert response.status_code == 204, response.text
        assert after == before


async def _whatsapp_on_every_held_seat(database: AsyncDatabase) -> None:
    """The asker's seats as their confirmations left them with WhatsApp granted: both past seats and the active one."""

    for (team_id, saison_id), seats in {
        (TEAM_A_OID, PAST_SAISON): ("trainer", "ansprechperson"),
        (TEAM_B_OID, ACTIVE_SAISON): ("stellvertretung",),
    }.items():
        await database[Collection.SAISON_TEAMS].update_one(
            {"team_id": team_id, "saison_id": saison_id},
            {"$set": {f"kontakte.{seat}.einwilligung.whatsapp": True for seat in seats}},
        )


@pytest.mark.db
class TestTheSeatsWhatsAppChoice:
    """The seat control moves the WhatsApp scope beside the media consent, each with its own evidence."""

    async def test_a_past_saisons_withdrawal_lands_on_every_held_seat_naming_the_grant_it_ended(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            await _whatsapp_on_every_held_seat(database)
            body = seat_press(whatsapp=False)
            response = await http.patch(_seat_path(TEAM_A_OID, PAST_SAISON), json=body, headers=_person(IDENTIFIER))
            after = await _rows(database)

        assert response.status_code == 204, response.text
        for seat in ("trainer", "ansprechperson"):
            einwilligung = after[(TEAM_A_OID, PAST_SAISON)][seat]["einwilligung"]
            assert (einwilligung["whatsapp"], einwilligung["website_media"], einwilligung[EVIDENCE]) == (
                False,
                True,
                {"whatsapp": SEAT_WITHDRAWAL, "website_media": SEAT_RECEIPT, "instagram_media": SEAT_RECEIPT},
            )

    async def test_a_past_saisons_re_grant_is_refused_and_unwritten(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            await _whatsapp_on_every_held_seat(database)
            withdrawn = await http.patch(
                _seat_path(TEAM_A_OID, PAST_SAISON),
                json=seat_press(whatsapp=False),
                headers=_person(IDENTIFIER),
            )
            before = await _rows(database)
            granted = await http.patch(
                _seat_path(TEAM_A_OID, PAST_SAISON),
                json=seat_press(whatsapp=True),
                headers=_person(IDENTIFIER),
            )
            after = await _rows(database)

        assert withdrawn.status_code == 204, withdrawn.text
        assert (granted.status_code, granted.json()["error_code"]) == (403, Code.GIVING_NOT_ALLOWED)
        assert after == before

    async def test_moving_the_scope_leaves_the_media_einwilligung_and_its_evidence_standing(self, mongo_replica_set_url: str):
        """The media evidence seeded first, so a write setting the block's evidence whole is seen to drop it."""

        media_receipt = {"at": "2026-09-20T08:00:00+00:00", "text_version": SEAT_TEXT_VERSION}

        async with served(mongo_replica_set_url) as (http, database):
            await _whatsapp_on_every_held_seat(database)
            await database[Collection.SAISON_TEAMS].update_one(
                {"team_id": TEAM_B_OID, "saison_id": ACTIVE_SAISON},
                {"$set": {"kontakte.stellvertretung.einwilligung.evidence.website_media": media_receipt}},
            )
            response = await http.patch(_seat_path(TEAM_B_OID, ACTIVE_SAISON), json=seat_press(whatsapp=False), headers=_person(IDENTIFIER))
            after = await _rows(database)

        assert response.status_code == 204, response.text
        seat = after[(TEAM_B_OID, ACTIVE_SAISON)]["stellvertretung"]["einwilligung"]
        assert (seat["whatsapp"], seat["website_media"], seat[EVIDENCE]["website_media"]) == (False, True, media_receipt)
        assert seat[EVIDENCE]["whatsapp"] == SEAT_WITHDRAWAL


async def _owed_notices(database: AsyncDatabase) -> list[tuple[str, Any]]:
    """Every owed mail as its recipient and its facts, by recipient."""

    rows = await database[Collection.OUTBOX].find({}, {"_id": 0, "to": 1, "data": 1}).to_list()

    return sorted((row["to"], row["data"]) for row in rows)


def _told_every_holder(data: Mapping[str, Any]) -> list[tuple[str, Any]]:
    """One notice of a press's `data` per holder the suite's grants hold, each in effect."""

    notice = {"kind": "withdrawal_notice", "phone": None, **data, "erased": False, "withdrawn_on": "2026-10-03"}

    return sorted((grant["address"], notice) for grant in grants_for_the_suite())


@pytest.mark.db
class TestTheHoldersNotice:
    """A person's own press ending what a holder carries out by hand tells every holder: the groups, the name on Instagram, the pictures."""

    async def test_a_seats_whatsapp_withdrawal_tells_every_holder_naming_the_person_and_the_row(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            await database[Collection.GRANTS].insert_many(grants_for_the_suite())
            await _whatsapp_on_every_held_seat(database)
            body = seat_press(whatsapp=False)
            response = await http.patch(_seat_path(TEAM_B_OID, ACTIVE_SAISON), json=body, headers=_person(IDENTIFIER))
            owed = await _owed_notices(database)

        assert response.status_code == 204, response.text
        assert owed == _told_every_holder(
            {
                "name": "Ortrud Ortrud-Mustermann",
                "seat": {"team": ROW_NAME_B, "saison_id": ACTIVE_SAISON},
                # What a WhatsApp group shows a member by.
                "phone": "+49 69 90009101",
                "withdrawn": ["whatsapp"],
            }
        )

    async def test_a_pending_bewerbungs_media_withdrawal_names_its_school_and_no_number(self, mongo_replica_set_url: str):
        """WhatsApp stays granted, so the number would reach every holder with nothing for them to do by it."""

        async with served(mongo_replica_set_url) as (http, database):
            await database[Collection.GRANTS].insert_many(grants_for_the_suite())
            await _bewerbungen(database)
            await database[Collection.BEWERBUNGEN].update_one(
                {"_id": PENDING_OID},
                {"$set": {f"kontakte.{seat}.einwilligung.whatsapp": True for seat in ("trainer", "ansprechperson")}},
            )
            body = seat_press(website_media=False)
            response = await http.patch(_bewerbung_path(PENDING_OID), json=body, headers=_person(IDENTIFIER))
            owed = await _owed_notices(database)

        assert response.status_code == 204, response.text
        assert owed == _told_every_holder(
            {"name": "Ortrud Ortrud-Mustermann", "seat": {"team": PENDING_SCHULE, "saison_id": ACTIVE_SAISON}, "withdrawn": ["website_media"]}
        )

    async def test_a_referees_withdrawal_names_what_a_holder_does_by_hand_and_the_club(self, mongo_replica_set_url: str):
        """The website drops the name with the next read; a holder's hand alone takes it off Instagram, by the club and its season."""

        async with served(mongo_replica_set_url) as (http, database):
            await database[Collection.GRANTS].insert_many(grants_for_the_suite())
            await database[Collection.SCHIEDSRICHTER].update_one({"_id": RETIRED_OID}, {"$set": {"team_id": TEAM_A_OID}})
            await database[Collection.SAISONS].insert_one(saison_document("2027", "future"))
            await database[Collection.SAISON_TEAMS].insert_one(saison_team_document("2027", TEAM_A_OID, "Helmholtz-Schule", "HEX"))
            body = _payload(website_name=False, website_media=False, instagram_name=False)
            response = await http.patch(_schiedsrichter_path(RETIRED_OID), json=body, headers=_person(RETIRED))
            owed = await _owed_notices(database)

        assert response.status_code == 204, response.text
        assert owed == _told_every_holder(
            {
                "name": "Rudolf Ruhestand",
                "seat": {"team": ROW_NAME_A_ACTIVE, "saison_id": ACTIVE_SAISON},
                "withdrawn": ["website_media", "instagram_name"],
            }
        )


# The unanswered application sorts first by its id, so a read stopping at an application holding none of the person's
# confirmed seats, rather than passing it, drops the pending one.
UNANSWERED_OID = ObjectId("6890a1b2c3d4e5f607850050")
PENDING_OID = ObjectId("6890a1b2c3d4e5f607850051")
DECIDED_OID = ObjectId("6890a1b2c3d4e5f607850052")
PENDING_SCHULE = "Goethe, wie beworben"


def _bewerbung(oid: ObjectId, *, status: str, kontakte: dict[str, Any]) -> dict[str, Any]:
    """An application naming its school, as the submission stores one; `kontakte` its seats as the case needs them."""

    return bewerbung_document(
        oid,
        ACTIVE_SAISON,
        status,
        kontakte=kontakte,
        submitted_at="2026-09-01",
        confirmation_deadline="2026-09-15",
        schule=new_schule_document(PENDING_SCHULE),
    )


async def _bewerbungen(database: AsyncDatabase) -> None:
    """A pending application this person confirmed two seats on, granting media; a decided one; and one they have not answered."""

    await database[Collection.BEWERBUNGEN].insert_many(
        [
            _bewerbung(
                PENDING_OID,
                status="submitted",
                kontakte=kontakte_document(
                    trainer=_seat(SCHIEDSRICHTER_STORED, website_media=True),
                    ansprechperson=_seat(SCHIEDSRICHTER_STORED, website_media=True),
                    stellvertretung=_seat(BYSTANDER, website_media=True),
                    trainer_is_also="ansprechperson",
                ),
            ),
            _bewerbung(DECIDED_OID, status="accepted", kontakte=kontakte_document(trainer=_seat(SCHIEDSRICHTER_STORED, website_media=True))),
            _bewerbung(UNANSWERED_OID, status="submitted", kontakte=kontakte_document(trainer=_seat(SCHIEDSRICHTER_STORED, confirmed_at=None))),
        ]
    )


def _bewerbung_path(bewerbung_id: ObjectId) -> str:
    return f"/api/bewerbungen/{bewerbung_id}/einwilligung"


async def _bewerbung_docs(database: AsyncDatabase) -> dict[Any, Any]:
    return {row["_id"]: row["kontakte"] async for row in database[Collection.BEWERBUNGEN].find({}, {"kontakte": 1})}


@pytest.mark.db
class TestAPendingBewerbungsSeats:
    """A media consent given on an application's link is withdrawn on the account page before the application is decided."""

    async def test_the_read_lists_a_pending_bewerbung_the_address_confirmed_and_no_other(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            await _bewerbungen(database)
            response = await http.get(ACCOUNT_PATH, headers=_person(IDENTIFIER))

        assert response.status_code == 200, response.text
        assert response.json()["bewerbungen"] == [
            {
                "bewerbung_id": str(PENDING_OID),
                "saison_id": ACTIVE_SAISON,
                "seats_confirmed": 3,
                "seats_asked": 3,
                "seats": ["trainer", "ansprechperson"],
                "persons": [
                    {
                        "seat": seat,
                        "first_name": "Ortrud",
                        "last_name": "Ortrud-Mustermann",
                        "phone": "+49 69 90009101",
                        "birth_date": ADULT_BIRTHDATE,
                    }
                    for seat in ("trainer", "ansprechperson")
                ],
                "einwilligung": {"whatsapp": False, "website_media": True, "instagram_media": False},
            }
        ]

    async def test_a_withdrawal_reaches_every_seat_the_person_holds_there_and_no_other(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            await _bewerbungen(database)
            before = await _bewerbung_docs(database)
            response = await http.patch(_bewerbung_path(PENDING_OID), json=seat_press(website_media=False), headers=_person(IDENTIFIER))
            after = await _bewerbung_docs(database)

        assert response.status_code == 204, response.text
        for seat in ("trainer", "ansprechperson"):
            einwilligung = after[PENDING_OID][seat]["einwilligung"]
            assert (einwilligung["website_media"], einwilligung[EVIDENCE]) == (
                False,
                {"whatsapp": SEAT_RECEIPT, "website_media": SEAT_WITHDRAWAL, "instagram_media": SEAT_RECEIPT},
            )
        assert after[PENDING_OID]["stellvertretung"] == before[PENDING_OID]["stellvertretung"]
        assert {key: value for key, value in after.items() if key != PENDING_OID} == {
            key: value for key, value in before.items() if key != PENDING_OID
        }

    async def test_a_withdrawal_finding_every_seat_off_writes_nothing(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            await _bewerbungen(database)
            await database[Collection.BEWERBUNGEN].update_one(
                {"_id": PENDING_OID}, {"$set": {f"kontakte.{seat}.einwilligung.website_media": False for seat in ("trainer", "ansprechperson")}}
            )
            before = await _bewerbung_docs(database), await database[Collection.ACTION_LOG].count_documents({})
            response = await http.patch(_bewerbung_path(PENDING_OID), json=seat_press(website_media=False), headers=_person(IDENTIFIER))
            after = (await _bewerbung_docs(database), await database[Collection.ACTION_LOG].count_documents({}))

        assert response.status_code == 204, response.text
        assert after == before

    @pytest.mark.parametrize(("email", "bewerbung_id"), [(IDENTIFIER, DECIDED_OID), (IDENTIFIER, UNANSWERED_OID), (NOBODY, PENDING_OID)])
    async def test_a_decided_bewerbung_or_one_holding_no_confirmed_seat_of_the_address_is_refused(
        self, mongo_replica_set_url: str, email: str, bewerbung_id: ObjectId
    ):
        async with served(mongo_replica_set_url) as (http, database):
            await _bewerbungen(database)
            before = await _bewerbung_docs(database)
            response = await http.patch(_bewerbung_path(bewerbung_id), json=seat_press(website_media=False), headers=_person(email))
            after = await _bewerbung_docs(database)

        assert (response.status_code, response.json()["error_code"]) == (403, Code.ROLE_NOT_HELD)
        assert after == before

    @pytest.mark.parametrize("choice", ["whatsapp", "website_media", "instagram_media"])
    async def test_a_grant_is_refused_and_unwritten(self, mongo_replica_set_url: str, choice: str):
        """Withdraw-only by kind: the season seat's payload carries a grant, and the press refuses it before any rule a grant meets."""

        async with served(mongo_replica_set_url) as (http, database):
            await _bewerbungen(database)
            await database[Collection.BEWERBUNGEN].update_one(
                {"_id": PENDING_OID}, {"$set": {f"kontakte.{seat}.einwilligung.website_media": False for seat in ("trainer", "ansprechperson")}}
            )
            before = await _bewerbung_docs(database)
            body = seat_press(**{choice: True})
            response = await http.patch(_bewerbung_path(PENDING_OID), json=body, headers=_person(IDENTIFIER))
            after = await _bewerbung_docs(database)

        assert (response.status_code, response.json()["error_code"]) == (403, Code.GIVING_NOT_ALLOWED)
        assert after == before

    async def test_a_whatsapp_withdrawal_reaches_every_seat_the_person_holds_there(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            await _bewerbungen(database)
            await database[Collection.BEWERBUNGEN].update_one(
                {"_id": PENDING_OID},
                {"$set": {f"kontakte.{seat}.einwilligung.whatsapp": True for seat in ("trainer", "ansprechperson")}},
            )
            response = await http.patch(
                _bewerbung_path(PENDING_OID),
                json=seat_press(whatsapp=False),
                headers=_person(IDENTIFIER),
            )
            after = await _bewerbung_docs(database)

        assert response.status_code == 204, response.text
        for seat in ("trainer", "ansprechperson"):
            einwilligung = after[PENDING_OID][seat]["einwilligung"]
            assert (einwilligung["whatsapp"], einwilligung["website_media"], einwilligung[EVIDENCE]) == (
                False,
                True,
                {"whatsapp": SEAT_WITHDRAWAL, "website_media": SEAT_RECEIPT, "instagram_media": SEAT_RECEIPT},
            )


REGISTRIERUNG_OWN = ObjectId("6890a1b2c3d4e5f607850061")
REGISTRIERUNG_UNCONFIRMED = ObjectId("6890a1b2c3d4e5f607850062")
REGISTRIERUNG_DECLINED = ObjectId("6890a1b2c3d4e5f607850063")
REGISTRIERUNG_BYSTANDER = ObjectId("6890a1b2c3d4e5f607850065")
# The new pupil's grant, evidenced by the confirmation that gave it.
REGISTRIERUNG_GRANT = {"at": "2026-09-21T08:00:00+00:00", "text_version": SPIELER_TEXT_VERSION}


def _registrierung(oid: ObjectId, email: str, *, answered: bool = True, **choices: Any) -> dict[str, Any]:
    """A registration as its composers leave it, its pupil's own confirmation among them unless `answered` is false."""

    chosen = {"website_name": True, "website_media": True, **choices}
    confirmed = (
        registrierung_confirmed(birth_date=SEVENTEEN_BIRTHDATE, today="2026-09-21", at=REGISTRIERUNG_GRANT["at"], **chosen)
        if answered
        else None
    )

    return registrierung_document(
        oid,
        email,
        saison_id=ACTIVE_SAISON,
        team_id=TEAM_A_OID,
        first_name="Ortrud",
        last_name="Zwiebelmayer",
        token=str(oid),
        submitted_at="2026-09-20",
        deadline="2026-09-27",
        position="Mittelfeld",
        nummer="17",
        stufe="Q1",
        confirmed=confirmed,
    )


async def _registrierungen(database: AsyncDatabase, **choices: Any) -> None:
    """The person's own registration; one of theirs in each state that leaves nothing to change; a stranger's."""

    declined = _registrierung(REGISTRIERUNG_DECLINED, SCHIEDSRICHTER_STORED)
    declined.update(compose_decline_update(reason=None, today="2026-09-22")["$set"])
    await database[Collection.REGISTRIERUNGEN].insert_many(
        [
            _registrierung(REGISTRIERUNG_OWN, SCHIEDSRICHTER_STORED, **choices),
            _registrierung(REGISTRIERUNG_UNCONFIRMED, IDENTIFIER, answered=False),
            declined,
            _registrierung(REGISTRIERUNG_BYSTANDER, BYSTANDER),
        ]
    )


def _registrierung_path(registrierung_id: ObjectId) -> str:
    return f"/api/registrierungen/{registrierung_id}/einwilligung"


async def _registrierung_docs(database: AsyncDatabase) -> dict[Any, Any]:
    return {row["_id"]: row async for row in database[Collection.REGISTRIERUNGEN].find({})}


@pytest.mark.db
class TestAPendingRegistrierung:
    """A consent a new pupil gave on their registration's link, withdrawn on the account page before their team decides."""

    async def test_a_withdrawal_lands_with_its_evidence_and_moves_nothing_else(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            await _registrierungen(database)
            before = await _registrierung_docs(database)
            body = person_press(SPIELER_TEXT_VERSION, website_name=False)
            response = await http.patch(_registrierung_path(REGISTRIERUNG_OWN), json=body, headers=_person(IDENTIFIER))
            after = await _registrierung_docs(database)

        assert response.status_code == 204, response.text
        einwilligung = after[REGISTRIERUNG_OWN]["einwilligung"]
        assert (einwilligung["website_name"], einwilligung[EVIDENCE]["website_name"]) == (
            False,
            {"at": AT, "text_version": SPIELER_TEXT_VERSION, "given_before": REGISTRIERUNG_GRANT},
        )
        stood = before[REGISTRIERUNG_OWN]["einwilligung"]
        # The other choice, its evidence and the days the pupil confirmed all stand.
        assert {key: value for key, value in einwilligung.items() if key not in ("website_name", EVIDENCE)} == {
            key: value for key, value in stood.items() if key not in ("website_name", EVIDENCE)
        }
        assert einwilligung[EVIDENCE]["website_media"] == stood[EVIDENCE]["website_media"]
        assert {key: value for key, value in after.items() if key != REGISTRIERUNG_OWN} == {
            key: value for key, value in before.items() if key != REGISTRIERUNG_OWN
        }

    @pytest.mark.parametrize("choice", ["website_name", "website_media", "instagram_name", "instagram_media"])
    async def test_a_grant_is_refused_and_unwritten(self, mongo_replica_set_url: str, choice: str):
        async with served(mongo_replica_set_url) as (http, database):
            await _registrierungen(database, website_name=False, website_media=False)
            before = await _registrierung_docs(database)
            body = person_press(SPIELER_TEXT_VERSION, **{choice: True})
            response = await http.patch(_registrierung_path(REGISTRIERUNG_OWN), json=body, headers=_person(IDENTIFIER))
            after = await _registrierung_docs(database)

        assert (response.status_code, response.json()["error_code"]) == (403, Code.GIVING_NOT_ALLOWED)
        assert after == before

    @pytest.mark.parametrize(
        "registrierung_id",
        [REGISTRIERUNG_UNCONFIRMED, REGISTRIERUNG_DECLINED, REGISTRIERUNG_BYSTANDER],
        ids=["unconfirmed", "declined", "another address's"],
    )
    async def test_a_registrierung_leaving_this_person_nothing_to_withdraw_is_refused(
        self, mongo_replica_set_url: str, registrierung_id: ObjectId
    ):
        async with served(mongo_replica_set_url) as (http, database):
            await _registrierungen(database)
            before = await _registrierung_docs(database)
            # The own registration's state and choices, so only the record the path names can refuse.
            body = person_press(SPIELER_TEXT_VERSION, website_name=False)
            response = await http.patch(_registrierung_path(registrierung_id), json=body, headers=_person(IDENTIFIER))
            after = await _registrierung_docs(database)

        assert (response.status_code, response.json()["error_code"]) == (403, Code.ROLE_NOT_HELD)
        assert after == before


async def _seats_disagreeing(database: AsyncDatabase) -> None:
    """The asker's two seats on each row answered apart, as each seat's own link may leave them: WhatsApp on the first alone."""

    await database[Collection.SAISON_TEAMS].update_one(
        {"team_id": TEAM_A_OID, "saison_id": PAST_SAISON}, {"$set": {"kontakte.trainer.einwilligung.whatsapp": True}}
    )
    await database[Collection.SAISON_TEAMS].update_one(
        {"team_id": TEAM_B_OID, "saison_id": ACTIVE_SAISON},
        {
            "$set": {
                "kontakte.stellvertretung.einwilligung.whatsapp": True,
                "kontakte.ansprechperson": _seat(SCHIEDSRICHTER_STORED, website_media=True),
            }
        },
    )


@pytest.mark.db
class TestSeatsAnsweredApart:
    """A press moves the choices its person changed on the page, never another the page showed as the row's."""

    async def test_a_past_saisons_media_withdrawal_is_taken_and_leaves_each_seats_whatsapp_answer(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            await _seats_disagreeing(database)
            body = seat_press(website_media=False)
            response = await http.patch(_seat_path(TEAM_A_OID, PAST_SAISON), json=body, headers=_person(IDENTIFIER))
            after = await _rows(database)

        assert response.status_code == 204, response.text
        row = after[(TEAM_A_OID, PAST_SAISON)]
        assert [
            (row[seat]["einwilligung"]["whatsapp"], row[seat]["einwilligung"]["website_media"]) for seat in ("trainer", "ansprechperson")
        ] == [
            (True, False),
            (False, False),
        ]
        assert all(
            row[seat]["einwilligung"][EVIDENCE] == {"whatsapp": SEAT_RECEIPT, "website_media": SEAT_WITHDRAWAL, "instagram_media": SEAT_RECEIPT}
            for seat in ("trainer", "ansprechperson")
        )

    async def test_a_running_saisons_media_withdrawal_grants_no_whatsapp(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            await _seats_disagreeing(database)
            body = seat_press(website_media=False)
            response = await http.patch(_seat_path(TEAM_B_OID, ACTIVE_SAISON), json=body, headers=_person(IDENTIFIER))
            after = await _rows(database)

        assert response.status_code == 204, response.text
        row = after[(TEAM_B_OID, ACTIVE_SAISON)]
        assert [
            (row[seat]["einwilligung"]["whatsapp"], row[seat]["einwilligung"]["website_media"])
            for seat in ("stellvertretung", "ansprechperson")
        ] == [
            (True, False),
            (False, False),
        ]

    async def test_a_whatsapp_withdrawal_reaches_the_seat_that_held_it_alone(self, mongo_replica_set_url: str):
        async with served(mongo_replica_set_url) as (http, database):
            await _seats_disagreeing(database)
            body = seat_press(whatsapp=False)
            response = await http.patch(_seat_path(TEAM_A_OID, PAST_SAISON), json=body, headers=_person(IDENTIFIER))
            after = await _rows(database)

        assert response.status_code == 204, response.text
        row = after[(TEAM_A_OID, PAST_SAISON)]
        assert [
            (row[seat]["einwilligung"]["whatsapp"], row[seat]["einwilligung"]["website_media"]) for seat in ("trainer", "ansprechperson")
        ] == [
            (False, True),
            (False, True),
        ]
        assert (row["trainer"]["einwilligung"][EVIDENCE], row["ansprechperson"]["einwilligung"][EVIDENCE]) == (
            {"whatsapp": SEAT_WITHDRAWAL, "website_media": SEAT_RECEIPT, "instagram_media": SEAT_RECEIPT},
            dict.fromkeys(("whatsapp", "website_media", "instagram_media"), SEAT_RECEIPT),
        )


@pytest.mark.db
async def test_a_pending_bewerbungs_media_withdrawal_leaves_each_seats_whatsapp_answer(mongo_replica_set_url: str):
    """The application's seat press takes the same repair, a split there being stored data rather than an answer the API takes."""

    async with served(mongo_replica_set_url) as (http, database):
        await _bewerbungen(database)
        await database[Collection.BEWERBUNGEN].update_one({"_id": PENDING_OID}, {"$set": {"kontakte.trainer.einwilligung.whatsapp": True}})
        body = seat_press(website_media=False)
        response = await http.patch(_bewerbung_path(PENDING_OID), json=body, headers=_person(IDENTIFIER))
        after = await _bewerbung_docs(database)

    assert response.status_code == 204, response.text
    seats = after[PENDING_OID]
    assert [
        (seats[seat]["einwilligung"]["whatsapp"], seats[seat]["einwilligung"]["website_media"]) for seat in ("trainer", "ansprechperson")
    ] == [
        (True, False),
        (False, False),
    ]
