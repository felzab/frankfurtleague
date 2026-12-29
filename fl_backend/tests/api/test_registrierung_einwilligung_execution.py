from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.registrierungen.public_router import get_confirmation_view, post_confirmation
from app.api.registrierungen.schemas import FLRegistrierungConfirmationPayload
from app.api.registrierungen.services import compose_confirmation
from app.core.codes import Code
from app.core.collections import Collection
from app.shared.schemas.confirmation import FLTokenPayload
from app.shared.tokens import hash_token
from tests import documents
from tests.database import a_clean_database
from tests.handles import wired
from tests.isolation import refused_code
from tests.stored import the_row
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_registrierung_einwilligung_test")

SAISON_ID = "2026"
TODAY = "2026-04-01"
# The press's instant, and the UTC spelling its entry records it under.
NOW = datetime(2026, 4, 1, 12, 30, tzinfo=ZoneInfo("Europe/Berlin"))
AT = "2026-04-01T10:30:00+00:00"
YESTERDAY = "2026-03-31"
TOMORROW = "2026-04-02"

REGISTRIERUNG_OID = ObjectId("6890a1b2c3d4e5f607960001")
TEAM_OID = ObjectId("6890a1b2c3d4e5f607960011")
OTHER_TEAM_OID = ObjectId("6890a1b2c3d4e5f607960012")

TEAM_NAME = "Adler"
TEAM_FULL_NAME = "Zorbanax-Gesamtschule"

# The other team in the league, whose name no link to this team may carry.
OTHER_TEAM_NAME = "Falken"
OTHER_SCHOOL = "Wraxlington"

RAW = "raw-token-for-this-pupil"
TOKEN_HASH = hash_token(RAW)

# Folded, as every address payload stores it, the registration's and the person's alike.
FOLDED_EMAIL = "quillhilde@example.com"

# Against `TODAY`, `2010-04-01` is 16 to the day and `2010-04-02` is 15 years and 364 days.
AT_THE_FLOOR = "2010-04-01"
A_DAY_SHORT = "2010-04-02"
# The labels the confirmation page names.
THIS_SAISONS_LABELS = dict(documents.SPIELER_TEXT_VERSIONS)


def team_document(team_id: ObjectId, name: str, full_name: str) -> dict[str, Any]:
    return documents.team_document(team_id, name, name[:3].upper(), full_name=full_name, website_url=None, schulform="gymnasium_g9")


def registrierung_document(**overrides: Any) -> dict[str, Any]:
    """One submitted registration with its live link, inside its deadline, that each case moves one thing of."""

    return {
        "_id": REGISTRIERUNG_OID,
        "saison_id": SAISON_ID,
        "team_id": TEAM_OID,
        "submitted_at": "2026-03-26",
        "status": "submitted",
        "first_name": "Quillhilde",
        "last_name": "Brackenmoor",
        "email": FOLDED_EMAIL,
        "position": "Abwehr",
        "nummer": "7",
        "stufe": "Q1",
        "birth_date": None,
        "einwilligung": None,
        "confirmation": {**compose_confirmation(today="2026-03-26", deadline=TOMORROW, mailed=True), "token_hashes": [TOKEN_HASH]},
        "decision": None,
        "idempotency_key": str(REGISTRIERUNG_OID),
        **overrides,
    }


@asynccontextmanager
async def on_a_league(
    url: str, *, registrierungen: list[dict[str, Any]] | None = None
) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """A clean database carrying the shipped indexes."""

    async with a_clean_database(url, DATABASE_NAME, constraints=True) as (client, database):
        # The other club first, so a link reading whichever club comes first names that one rather than its own.
        await database[Collection.TEAMS].insert_many(
            [
                team_document(OTHER_TEAM_OID, OTHER_TEAM_NAME, f"{OTHER_SCHOOL}-Gymnasium"),
                team_document(TEAM_OID, TEAM_NAME, TEAM_FULL_NAME),
            ]
        )
        await database[Collection.SAISON_TEAMS].insert_many(
            [
                documents.saison_team_document(SAISON_ID, TEAM_OID, TEAM_NAME, "ADX"),
                documents.saison_team_document(SAISON_ID, OTHER_TEAM_OID, OTHER_TEAM_NAME, "OTX"),
            ]
        )
        await database[Collection.REGISTRIERUNGEN].insert_many(registrierungen if registrierungen is not None else [registrierung_document()])

        yield database, client


async def read_view(database: AsyncDatabase, token: str) -> Any:
    return await get_confirmation_view(view_data=FLTokenPayload(token=token), **wired(get_confirmation_view, database), today=TODAY)


async def answer(database: AsyncDatabase, client: AsyncMongoClient, token: str, *, today: str = TODAY, **overrides: Any) -> Any:
    body = {
        "token": token,
        "birth_date": AT_THE_FLOOR,
        "scope": "kader_public",
        "media": False,
        "text_versions": THIS_SAISONS_LABELS,
        **overrides,
    }

    return await post_confirmation(
        answer_data=FLRegistrierungConfirmationPayload.model_validate(body),
        **wired(post_confirmation, database),
        db=client,
        today=today,
        germany_now=NOW,
    )


async def stored(database: AsyncDatabase) -> Mapping[str, Any]:
    return await the_row(database, Collection.REGISTRIERUNGEN, {"_id": REGISTRIERUNG_OID}, "the seeded registration is gone")


class TestWhatALinkOpens:
    async def test_the_link_shows_what_a_yes_publishes_and_nothing_else_of_the_registrierung(self, mongo_replica_set_url: str):
        """The pupil sees what the consent is to, whoever typed it, and a stranger behind a mistyped address no surname and no Stufe."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            view = await read_view(database, RAW)
            rendered = view.model_dump_json()

        registrierung = registrierung_document()
        assert OTHER_TEAM_NAME not in rendered and OTHER_SCHOOL not in rendered
        assert view.state == "valid"
        assert view.published_name == f"{registrierung['first_name']} {registrierung['last_name'][0]}."
        assert (view.nummer, view.position) == (registrierung["nummer"], registrierung["position"])
        assert registrierung["last_name"] not in rendered
        assert FOLDED_EMAIL not in rendered
        assert registrierung["stufe"] not in rendered

    @pytest.mark.parametrize("held", [True, False], ids=("an address holding a pupil", "an address holding nobody"))
    async def test_it_says_whether_the_address_already_holds_a_pupil(self, mongo_replica_set_url: str, held: bool):
        """The page tells a returning pupil that the answer replaces their choices for every season, which nothing else shows them."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            if held:
                await database[Collection.SPIELER].insert_one(
                    documents.spieler_document(ObjectId(), "Quillhilde", "Brackenmoor", email=FOLDED_EMAIL)
                )
            view = await read_view(database, RAW)

        assert view.state == "valid" and view.returning is held


class TestWhatAConfirmationWrites:
    """One `$set`: the pairing lands whole, and the hash stays where it is."""

    async def test_the_date_and_the_whole_record_land_together(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            await answer(database, client, RAW)

            document = await stored(database)

        assert document["birth_date"] == AT_THE_FLOOR
        assert document["einwilligung"] == {
            "scope": "kader_public",
            "confirmed_at": TODAY,
            "media": False,
            "evidence": {
                "scope": {"at": AT, "text_version": THIS_SAISONS_LABELS["scope"]},
                "media": {"at": AT, "text_version": THIS_SAISONS_LABELS["media"]},
            },
        }
        # Not nulled on use: single use is the stamp's doing, so the reopened link can show its state.
        assert document["confirmation"]["token_hashes"] == [TOKEN_HASH]


class TestTheLinkIsSpentByTheStamp:
    async def test_a_second_press_is_refused_and_the_first_answer_stands(self, mongo_replica_set_url: str):
        """The first answer carries `media`, so a refused press that overwrote either half of the pair turns this red."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await answer(database, client, RAW, media=True)

            code = await refused_code(answer(database, client, RAW, scope="internal", media=False))
            document = await stored(database)
            view = await read_view(database, RAW)

        assert code == Code.CONFIRMATION_EXISTS
        assert (document["einwilligung"]["scope"], document["einwilligung"]["media"]) == ("kader_public", True)
        assert (view.state, view.answered_at) == ("confirmed", TODAY)

    async def test_an_age_refusal_spends_nothing(self, mongo_replica_set_url: str):
        """A mistyped year is the commonest error on a date field, and a link voided by one has no remedy but registering again."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            code = await refused_code(answer(database, client, RAW, birth_date=A_DAY_SHORT))
            view = await read_view(database, RAW)
            document = await stored(database)

        assert code == Code.CONFIRMATION_AGE
        assert (view.state, view.deadline) == ("valid", TOMORROW)
        assert document == registrierung_document()

    async def test_a_confirmed_pupil_pressing_again_after_the_deadline_is_told_the_answer_stands(self, mongo_replica_set_url: str):
        """Judged as the reopened link shows it: an expired link would tell them to doubt an answer that counted."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await answer(database, client, RAW)

            # The day after the seeded deadline.
            code = await refused_code(answer(database, client, RAW, today="2026-04-03"))

        assert code == Code.CONFIRMATION_EXISTS

    async def test_an_unanswered_link_past_its_deadline_is_refused(self, mongo_replica_set_url: str):
        expired = registrierung_document(
            confirmation={**compose_confirmation(today="2026-03-20", deadline=YESTERDAY, mailed=True), "token_hashes": [TOKEN_HASH]}
        )

        async with on_a_league(mongo_replica_set_url, registrierungen=[expired]) as (database, client):
            code = await refused_code(answer(database, client, RAW))
            document = await stored(database)

        assert code == Code.LINK_EXPIRED
        assert document["einwilligung"] is None

    async def test_a_decided_registrierung_takes_no_answer_either(self, mongo_replica_set_url: str):
        """One code for both: a pupil whose registration was declined while their link stood open is told the link is over, not why."""

        decision = {"made_at": YESTERDAY, "reason": "other_person"}
        declined = registrierung_document(status="declined", decision=decision)

        async with on_a_league(mongo_replica_set_url, registrierungen=[declined]) as (database, client):
            code = await refused_code(answer(database, client, RAW))

        assert code == Code.LINK_EXPIRED

    @pytest.mark.parametrize("route", ["austritt", "replacement"])
    async def test_a_departed_teams_link_reads_over_and_takes_no_answer(self, mongo_replica_set_url: str, route: str):
        """Its club takes no one in, so the pupil's answer would stand on a registration nobody can ever admit."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            junction_row = {"saison_id": SAISON_ID, "team_id": TEAM_OID}
            if route == "austritt":
                austritt = {"type": "rueckzug", "reason": "Schulwechsel", "date": YESTERDAY}
                await database[Collection.SAISON_TEAMS].update_one(junction_row, {"$set": {"austritt": austritt}})
            else:
                # A replacement hands the club's row to another club, so it leaves no row rather than a record.
                await database[Collection.SAISON_TEAMS].delete_one(junction_row)
            view = await read_view(database, RAW)
            code = await refused_code(answer(database, client, RAW))
            document = await stored(database)

        assert (view.state, code) == ("expired", Code.LINK_EXPIRED)
        assert document["einwilligung"] is None
