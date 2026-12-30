"""A referee's link, from the writes that mint it to the person's answer through it."""

import dataclasses
from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.action_log.admin_router import get_action_log
from app.api.action_log.schemas import FLActionLogFilterPayload
from app.api.schiedsrichter.admin_router import (
    delete_schiedsrichter,
    patch_schiedsrichter,
    post_schiedsrichter,
    reactivate_schiedsrichter,
    resend_confirmation,
)
from app.api.schiedsrichter.public_router import get_confirmation_view, post_confirmation, post_decline
from app.api.schiedsrichter.schemas import (
    FLPatchSchiedsrichterPayload,
    FLPostSchiedsrichterPayload,
    FLSchiedsrichterConfirmationPayload,
)
from app.api.schiedsrichter.services import (
    CONFIRMATION_FIELD,
    EINWILLIGUNG_FIELD,
)
from app.api.schiedsrichter.system_router import sweep_schiedsrichter
from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import APIError
from app.shared.links import confirmation_deadline_from
from app.shared.schemas.confirmation import FLTokenPayload
from app.shared.tokens import hash_token
from tests import documents
from tests.acts import acting_as, acts_of, deletions_of
from tests.database import a_clean_database
from tests.handles import replacing
from tests.isolation import InterleavedCollection
from tests.outbox import MAIL_NOW, drained
from tests.stored import the_row
from tests.worker import worker_database

# Module level: every case below reaches a real mongod, the whole slice being one transaction each.
pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_schiedsrichter_confirmation_test")

SAISON_ID = "2026"
TODAY = "2126-04-01"
# One day past the deadline a link minted on `TODAY` carries, so the expiry case needs no second mint.
AFTER_THE_DEADLINE = "2126-04-16"
NOW = datetime(2126, 4, 1, 12, 30, tzinfo=ZoneInfo("Europe/Berlin"))
# The deadline of a link minted on `TODAY`, and the German midnight closing its day, from which the hourly pass erases an
# entry still unanswered: 2126-04-16 at 00:00 in summer time.
DEADLINE = "2126-04-15"
LAPSED_AT = datetime(2126, 4, 15, 22, tzinfo=UTC)

SCHIEDSRICHTER_OID = ObjectId("6890a1b2c3d4e5f607810001")
# A second person's row, which holds the address a case moves the first towards.
ANOTHER_OID = ObjectId("6890a1b2c3d4e5f607810003")
# The names and the number the referee gives on their confirmation.
FIRST_NAME, LAST_NAME = "Erika", "Mustermann"
PHONE = "+49 69 90009123"
DEFAULT_PAYMENT = 20

EMAIL = "mustermann@example.com"
CORRECTED_EMAIL = "erika.mustermann@example.com"

# The administrator whose save this suite's corrections are, and who looks at a licence there.
OPERATOR = "admin@example.com"

AN_ADULTS_BIRTHDATE = "2084-05-09"
A_CHILDS_BIRTHDATE = "2118-01-01"


def saison_document() -> dict[str, Any]:
    """The running season."""

    return documents.saison_document(SAISON_ID, "active")


def schiedsrichter_document(*, email: str = EMAIL, **overrides: Any) -> dict[str, Any]:
    """A referee nobody has heard from: the address alone, their create's link block owed far ahead, no record, no birthdate."""

    return documents.schiedsrichter_document(
        overrides.pop("_id", SCHIEDSRICHTER_OID),
        email=email,
        name=None,
        default_payment=DEFAULT_PAYMENT,
        einwilligung=None,
        **{"kontakt": {"phone": None, "email": email}, **overrides},
    )


def create_body(*, email: str | None = EMAIL) -> dict[str, Any]:
    return {"email": email, "team_id": None, "default_payment": DEFAULT_PAYMENT}


def payload_body(*, email: str | None = EMAIL) -> dict[str, Any]:
    """The editor's save of an entry not yet confirmed, which holds no name to send."""

    return {
        "first_name": None,
        "last_name": None,
        "team_id": None,
        "schein_expires_on": None,
        "default_payment": DEFAULT_PAYMENT,
        "kontakt": {"phone": None, "email": email},
    }


# What the editor of a confirmed referee sends back of their own answer.
CONFIRMED_NAMES: Mapping[str, Any] = {"first_name": FIRST_NAME, "last_name": LAST_NAME}


@dataclasses.dataclass(frozen=True)
class Mailed:
    """A write's answer, beside the link the Postausgang minted for the mail it owed and its address: `None` where it owed none."""

    answer: Any
    token: str | None
    to: str | None


async def mailed(database: AsyncDatabase, answer: Any) -> Mailed:
    """The write's answer and the one link its mail carries, the outbox drained as the frontend drains it after the write."""

    mails = await drained(database)
    assert len(mails) <= 1, "one write owes one referee one mail at most"

    return Mailed(answer=answer, token=mails[0].token if mails else None, to=mails[0].to if mails else None)


@asynccontextmanager
async def on_a_league(
    url: str, *, schiedsrichter: list[dict[str, Any]] | None = None
) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The shipped indexes, so a block or a record production would refuse fails here too."""

    async with a_clean_database(url, DATABASE_NAME) as (client, database):
        await database[Collection.SAISONS].insert_one(saison_document())
        seeded = [schiedsrichter_document()] if schiedsrichter is None else schiedsrichter
        if seeded:
            await database[Collection.SCHIEDSRICHTER].insert_many(seeded)

        yield database, client


async def create(database: AsyncDatabase, client: AsyncMongoClient, *, email: str | None = EMAIL) -> Mailed:
    async with client.start_session(snapshot=True) as session:
        answer = await post_schiedsrichter(
            schiedsrichter_data=FLPostSchiedsrichterPayload.model_validate(create_body(email=email)),
            db=database,
            today=TODAY,
            germany_now=MAIL_NOW,
            session=session,
        )

    return await mailed(database, answer)


async def correct(
    database: AsyncDatabase,
    client: AsyncMongoClient,
    *,
    email: str | None,
    today: str = TODAY,
    now: datetime = MAIL_NOW,
    version: int | None = None,
    **changes: Any,
) -> Mailed:
    # The version an editor opened now would be served unless the case names an earlier one, as the save sends it back.
    sent = (await stored(database))["version"] if version is None else version
    async with client.start_session(snapshot=True) as session:
        answer = await patch_schiedsrichter(
            schiedsrichter_id=SCHIEDSRICHTER_OID,
            schiedsrichter_data=FLPatchSchiedsrichterPayload.model_validate({**payload_body(email=email), **changes, "version": sent}),
            db=database,
            today=today,
            germany_now=now,
            session=session,
        )

    return await mailed(database, answer)


async def resend(database: AsyncDatabase, *, schiedsrichter_id: ObjectId = SCHIEDSRICHTER_OID) -> Mailed:
    await resend_confirmation(schiedsrichter_id=schiedsrichter_id, db=database, today=TODAY, germany_now=MAIL_NOW)

    return await mailed(database, None)


async def read_view(database: AsyncDatabase, token: str | None) -> Any:
    assert token is not None, "the write owed no link to open"

    return await get_confirmation_view(view_data=FLTokenPayload(token=token), db=database, today=TODAY)


async def confirm(database: AsyncDatabase, token: str | None, *, today: str = TODAY, **overrides: Any) -> Any:
    body = {
        "token": token,
        "first_name": FIRST_NAME,
        "last_name": LAST_NAME,
        "phone": PHONE,
        "birth_date": AN_ADULTS_BIRTHDATE,
        **documents.schiedsrichter_choices(website_name=True, website_media=True),
        "text_version": documents.SCHIEDSRICHTER_TEXT_VERSION,
        **overrides,
    }

    return await post_confirmation(
        answer_data=FLSchiedsrichterConfirmationPayload.model_validate(body),
        db=database,
        today=today,
        germany_now=NOW,
    )


async def decline(database: AsyncDatabase, token: str | None) -> None:
    assert token is not None, "the write owed no link to decline through"

    await post_decline(decline_data=FLTokenPayload(token=token), db=database, today=TODAY, germany_now=NOW)


async def sweep(database: AsyncDatabase, *, now: datetime) -> Any:
    return await sweep_schiedsrichter(db=database, germany_now=now)


async def stored(database: AsyncDatabase) -> Mapping[str, Any]:
    return await the_row(database, Collection.SCHIEDSRICHTER, {"_id": SCHIEDSRICHTER_OID}, "the referee this case seeded is gone")


class TestTheCreateIsTheInvitation:
    """Entering an address is the invitation, so no second press decides whether this person is asked."""

    async def test_a_create_with_an_address_answers_a_token_the_stored_hash_matches(self, mongo_replica_set_url: str):
        """The create mints the link its mail carries and starts the entry's clock: a hash the token misses opens nothing."""

        async with on_a_league(mongo_replica_set_url, schiedsrichter=[]) as (database, client):
            response = await create(database, client)
            row = await the_row(database, Collection.SCHIEDSRICHTER, {"kontakt.email": EMAIL})

        assert response.to == EMAIL
        assert row[CONFIRMATION_FIELD]["token_hashes"] == [hash_token(str(response.token))]
        assert row[CONFIRMATION_FIELD]["deadline"] == confirmation_deadline_from(today=TODAY)
        # Stored null, as a registration's: absent, the read and record models requiring the keys refuse the row.
        assert (row[EINWILLIGUNG_FIELD], row["birth_date"]) == (None, None)

    async def test_the_answer_names_the_mailbox_as_stored_not_as_typed(self, mongo_replica_set_url: str):
        """The dialog's note names this address, so a capital typed into it reads as the mailbox the editor later shows."""

        async with on_a_league(mongo_replica_set_url, schiedsrichter=[]) as (database, client):
            response = await create(database, client, email=" Mustermann@Example.COM ")

        assert (response.to, response.answer.confirmation.email) == (EMAIL, EMAIL)


class TestAnAddressALiveSchiedsrichterHolds:
    """One person stored twice: two rows the booking, the mail and the erasure each reach on their own."""

    async def test_a_second_entry_is_refused_on_its_box_and_writes_no_row(self, mongo_replica_set_url: str):
        """Refused on the address's box, so the dialog names it rather than a retry, and nothing is mailed."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            with pytest.raises(APIError) as refused:
                await create(database, client)

            rows = await database[Collection.SCHIEDSRICHTER].count_documents({"kontakt.email": EMAIL})
            mails = await database[Collection.OUTBOX].count_documents({})

        assert (refused.value.error_code, tuple(fault.path for fault in refused.value.faults)) == (Code.KONTAKT_EMAIL_TAKEN, (("email",),))
        assert (rows, mails) == (1, 0)

    async def test_a_correction_to_an_address_another_live_schiedsrichter_holds_is_refused_on_its_box(self, mongo_replica_set_url: str):
        """On the editor's address box, and the row keeps its address and its link."""

        holder = schiedsrichter_document(_id=ANOTHER_OID, email=CORRECTED_EMAIL)
        async with on_a_league(mongo_replica_set_url, schiedsrichter=[schiedsrichter_document(), holder]) as (database, client):
            with pytest.raises(APIError) as refused:
                await correct(database, client, email=CORRECTED_EMAIL)

            row = await stored(database)
            mails = await database[Collection.OUTBOX].count_documents({})

        assert (refused.value.error_code, tuple(fault.path for fault in refused.value.faults)) == (
            Code.KONTAKT_EMAIL_TAKEN,
            (("kontakt", "email"),),
        )
        assert (row["kontakt"]["email"], row["version"], mails) == (EMAIL, 0, 0)

    async def test_bringing_back_a_schiedsrichter_whose_address_a_live_one_holds_since_is_refused(self, mongo_replica_set_url: str):
        """Under the path the press's sentence is keyed by, as the editor shows the retired row no address box to act on."""

        seeded = [schiedsrichter_document(**RETIRED), schiedsrichter_document(_id=ANOTHER_OID)]
        async with on_a_league(mongo_replica_set_url, schiedsrichter=seeded) as (database, _):
            with pytest.raises(APIError) as refused:
                await reactivate(database)

            row = await stored(database)
            mails = await database[Collection.OUTBOX].count_documents({})

        assert (refused.value.error_code, tuple(fault.path for fault in refused.value.faults)) == (
            Code.KONTAKT_EMAIL_TAKEN,
            (("kontakt", "email"),),
        )
        assert (row["inactive_since"], mails) == (RETIRED["inactive_since"], 0)


class TestACorrectedAddressReMintsAndRetiresTheOldLink:
    async def test_the_old_token_dies_and_the_new_one_opens_the_entry(self, mongo_replica_set_url: str):
        """The old link left live is a credential in a mailbox nobody reads, and nothing on any page says it is."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            first = await resend(database)
            corrected = await correct(database, client, email=CORRECTED_EMAIL)

            with pytest.raises(APIError) as old_link:
                await read_view(database, first.token)

            row = await stored(database)

        assert corrected.answer.confirmation is not None
        assert row[CONFIRMATION_FIELD]["token_hashes"] == [hash_token(str(corrected.token))]
        assert row["kontakt"]["email"] == CORRECTED_EMAIL
        assert old_link.value.error_code == Code.LINK_INVALID

    async def test_a_retired_schiedsrichters_new_address_is_stored_and_mints_nothing(self, mongo_replica_set_url: str):
        """Asked nothing, since nobody gives a retired person the role; the old link dies, and the unconfirmed entry keeps its deadline."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            first = await resend(database)
            await database[Collection.SCHIEDSRICHTER].update_one({"_id": SCHIEDSRICHTER_OID}, {"$set": {"inactive_since": "2126-01-01"}})
            saved = await correct(database, client, email=CORRECTED_EMAIL)

            with pytest.raises(APIError) as old_link:
                await read_view(database, first.token)

            row = await stored(database)

        assert saved.answer.confirmation is None
        assert row["kontakt"]["email"] == CORRECTED_EMAIL
        assert row[CONFIRMATION_FIELD] == {"token_hashes": [], "sent_at": TODAY, "deadline": DEADLINE}
        assert old_link.value.error_code == Code.LINK_INVALID


class TestTheSaveOnAConfirmedSchiedsrichter:
    """`schiedsrichter_address_only_per_change`: a confirmed referee's address is who signs in as them, and the save moves it never."""

    async def test_a_save_moving_it_is_refused_and_nothing_of_the_save_lands(self, mongo_replica_set_url: str):
        """Landing the rest, an editor stale on the address would lose its other fields unseen."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            minted = await resend(database)
            await confirm(database, minted.token)
            before = await stored(database)

            # A changed payment beside the address, so a save that lands the rest shows as a moved payment, not a moved version alone.
            with pytest.raises(APIError) as refused:
                await correct(database, client, email=CORRECTED_EMAIL, default_payment=DEFAULT_PAYMENT + 5, **CONFIRMED_NAMES)

            row = await stored(database)

        assert refused.value.error_code == Code.SCHIEDSRICHTER_ADDRESS_ONLY_PER_CHANGE
        assert row == before


class TestTheReSend:
    async def test_a_second_re_send_replaces_the_block_whole(self, mongo_replica_set_url: str):
        """Every earlier link stops at the re-send: one left live answers beside the link the person was last sent."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            first = await resend(database)
            second = await resend(database)

            with pytest.raises(APIError) as first_link:
                await read_view(database, first.token)

            row = await stored(database)

        assert second.token is not None
        # Spelled out rather than composed: built by the composer the write calls, a key it misspelled would stand on both sides.
        assert row[CONFIRMATION_FIELD] == {"token_hashes": [hash_token(second.token)], "sent_at": TODAY, "deadline": "2126-04-15"}
        assert first_link.value.error_code == Code.LINK_INVALID

    async def test_a_retired_schiedsrichter_is_refused(self, mongo_replica_set_url: str):
        """Mailed, a retired person is asked to consent to a role nobody gives them."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            await delete_schiedsrichter(schiedsrichter_id=SCHIEDSRICHTER_OID, db=database, today=TODAY)
            before = await stored(database)

            with pytest.raises(APIError) as refused:
                await resend(database)

            row = await stored(database)

        assert refused.value.error_code == Code.SCHIEDSRICHTER_RETIRED
        assert row == before

    # No null: every referee record holds an address, which the record model and the read-back hold it to.
    async def test_a_schiedsrichter_holding_no_address_a_link_can_go_to_is_refused(self, mongo_replica_set_url: str):
        """A mint here records a message nobody composed and restarts the deletion clock on a person nobody asked."""

        async with on_a_league(mongo_replica_set_url, schiedsrichter=[schiedsrichter_document(email="no-address")]) as (database, _):
            before = await stored(database)

            with pytest.raises(APIError) as refused:
                await resend(database)

            row = await stored(database)

        assert (refused.value.error_code, refused.value.status_code) == (Code.SCHIEDSRICHTER_NO_ADDRESS, 409)
        assert row == before

    async def test_a_schiedsrichter_who_has_already_answered_is_refused_and_keeps_their_block(self, mongo_replica_set_url: str):
        """A fresh link for them can never be spent."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            first = await resend(database)
            await confirm(database, first.token)

            with pytest.raises(APIError) as refused:
                await resend(database)

            row = await stored(database)

        assert refused.value.error_code == Code.CONFIRMATION_EXISTS
        assert row[CONFIRMATION_FIELD]["token_hashes"] == [hash_token(str(first.token))]


async def reactivate(database: AsyncDatabase) -> Mailed:
    answer = await reactivate_schiedsrichter(
        schiedsrichter_id=SCHIEDSRICHTER_OID,
        db=database,
        today=TODAY,
        germany_now=MAIL_NOW,
    )

    return await mailed(database, answer)


RETIRED: Mapping[str, Any] = {"inactive_since": "2126-01-01"}


class TestTheReactivation:
    """The mint a retired referee's save withholds: bringing an unanswered referee back is what asks them."""

    async def test_an_unanswered_schiedsrichter_is_minted_a_link_the_stored_hash_matches(self, mongo_replica_set_url: str):
        """A referee brought back unasked is bookable by nobody and asked by nothing: no page says the link is owed."""

        async with on_a_league(mongo_replica_set_url, schiedsrichter=[schiedsrichter_document(**RETIRED)]) as (database, _):
            response = await reactivate(database)
            row = await stored(database)

        assert row["inactive_since"] is None
        # The answer names the mailbox the link went to, which the editor reports once the press is done.
        assert (response.to, response.answer.confirmation.email) == (EMAIL, EMAIL)
        assert row[CONFIRMATION_FIELD]["token_hashes"] == [hash_token(str(response.token))]
        assert row[CONFIRMATION_FIELD]["deadline"] == DEADLINE

    async def test_a_schiedsrichter_who_confirmed_comes_back_unasked(self, mongo_replica_set_url: str):
        """A mint here replaces a confirmed person's block with a link nobody can spend."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            first = await resend(database)
            await confirm(database, first.token)
            await database[Collection.SCHIEDSRICHTER].update_one({"_id": SCHIEDSRICHTER_OID}, {"$set": dict(RETIRED)})

            response = await reactivate(database)
            row = await stored(database)

        assert (response.token, response.answer.confirmation) == (None, None)
        assert row[CONFIRMATION_FIELD]["token_hashes"] == [hash_token(str(first.token))]


class TestTheRetirePressKeepsTheDayItFinds:
    """Driven through the endpoint, since what keeps the day is the retire write's own filter."""

    async def test_a_press_after_an_earlier_retirement_leaves_that_day(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, schiedsrichter=[schiedsrichter_document(**RETIRED)]) as (database, _):
            # Pressed on `TODAY`, later than the seeded day, so a stamp that moved reads as this press's.
            await delete_schiedsrichter(schiedsrichter_id=SCHIEDSRICHTER_OID, db=database, today=TODAY)

            row = await stored(database)

        assert row["inactive_since"] == RETIRED["inactive_since"]


class TestTheConfirmation:
    async def test_it_writes_the_birthdate_and_the_record_in_one_update(self, mongo_replica_set_url: str):
        """The consent's evidence names the wording each choice was given under, since one citing another proves nothing."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            minted = await resend(database)
            await confirm(database, minted.token)

            row = await stored(database)

        assert (row["first_name"], row["last_name"], row["kontakt"]["phone"], row["birth_date"]) == (
            FIRST_NAME,
            LAST_NAME,
            PHONE,
            AN_ADULTS_BIRTHDATE,
        )
        # Each choice evidenced by the confirmation, its instant in UTC: `NOW` is half past noon in
        # Frankfurt's summer time.
        assert row[EINWILLIGUNG_FIELD] == {
            **documents.schiedsrichter_choices(website_name=True, website_media=True),
            "confirmed_at": TODAY,
            "evidence": {
                choice: {"at": "2126-04-01T10:30:00+00:00", "text_version": documents.SCHIEDSRICHTER_TEXT_VERSION}
                for choice in documents.schiedsrichter_choices()
            },
        }

    async def test_a_second_press_is_refused(self, mongo_replica_set_url: str):
        """A second press writing would replace what the person chose first."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            minted = await resend(database)
            await confirm(database, minted.token)

            with pytest.raises(APIError) as refused:
                await confirm(database, minted.token, website_name=False)

            row = await stored(database)

        assert refused.value.error_code == Code.CONFIRMATION_EXISTS
        assert row[EINWILLIGUNG_FIELD]["website_name"] is True

    async def test_a_press_after_the_deadline_is_refused_and_writes_nothing(self, mongo_replica_set_url: str):
        """A lapsed link still answering takes a consent after the deadline the mail named, on an entry already due to go."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            minted = await resend(database)

            with pytest.raises(APIError) as refused:
                await confirm(database, minted.token, today=AFTER_THE_DEADLINE)

            row = await stored(database)

        assert refused.value.error_code == Code.LINK_EXPIRED
        assert row.get(EINWILLIGUNG_FIELD) is None
        assert row.get("birth_date") is None

    async def test_a_birthdate_under_the_floor_is_refused_before_anything_is_written(self, mongo_replica_set_url: str):
        """A consent from someone under the referees' minimum age is one the league may not hold."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            minted = await resend(database)

            with pytest.raises(APIError) as refused:
                await confirm(database, minted.token, birth_date=A_CHILDS_BIRTHDATE)

            row = await stored(database)

        assert refused.value.error_code == Code.CONFIRMATION_AGE
        assert row.get("birth_date") is None

    async def test_an_editors_save_on_the_version_read_before_it_is_refused(self, mongo_replica_set_url: str):
        """The answer writes the names and the number the editor saves: landing, an editor opened before it would put its empty boxes back."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            minted = await resend(database)
            served = (await stored(database))["version"]
            await confirm(database, minted.token)

            with pytest.raises(APIError) as refused:
                await correct(database, client, email=EMAIL, default_payment=DEFAULT_PAYMENT + 5, version=served)

            row = await stored(database)

        assert refused.value.error_code == Code.VERSION_STALE
        assert (row["first_name"], row["last_name"], row["kontakt"]["phone"], row["default_payment"]) == (
            FIRST_NAME,
            LAST_NAME,
            PHONE,
            DEFAULT_PAYMENT,
        )


A_LICENCES_LAST_DAY = "2127-03-31"


class TestTheLicenceLook:
    """Who saw a licence, and when: the referee's row holds its last day alone, so the log is the league's one trace of the look."""

    async def test_a_save_entering_a_day_logs_the_look_and_one_leaving_or_clearing_it_logs_none(self, mongo_replica_set_url: str):
        """A look logged on every save, or on none, leaves nobody to ask who saw the licence that let a referee be booked."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            with acting_as(OPERATOR):
                await correct(database, client, email=EMAIL, schein_expires_on=A_LICENCES_LAST_DAY)
            await correct(database, client, email=EMAIL, schein_expires_on=A_LICENCES_LAST_DAY, default_payment=DEFAULT_PAYMENT + 5)
            await correct(database, client, email=EMAIL, schein_expires_on=None)
            looks = [act for act in await acts_of(database) if act[0] == "schiedsrichter.schein_seen"]
            log = await get_action_log(db=database, filters=FLActionLogFilterPayload())
            by_address = await get_action_log(db=database, filters=FLActionLogFilterPayload(q=EMAIL))
            await database[Collection.SCHIEDSRICHTER].update_one(
                {"_id": SCHIEDSRICHTER_OID}, {"$set": {"first_name": FIRST_NAME, "last_name": LAST_NAME}}
            )
            by_name = await get_action_log(db=database, filters=FLActionLogFilterPayload(q=f"{FIRST_NAME} {LAST_NAME}".upper()))
            by_another = await get_action_log(db=database, filters=FLActionLogFilterPayload(q="Zorbanax"))

        assert looks == [("schiedsrichter.schein_seen", OPERATOR, None, SCHIEDSRICHTER_OID)]
        # Named on the look alone, or the page lists looks and nobody can say at whose licence.
        assert {(entry.action, entry.schiedsrichter) for entry in log.action_log} == {
            ("schiedsrichter.changed", None),
            # The address, since they have yet to confirm and so to give their name.
            ("schiedsrichter.schein_seen", EMAIL),
        }
        # Found by the words its row shows: „who saw this licence?“ is asked by the referee's name.
        assert [[entry.schiedsrichter for entry in found.action_log] for found in (by_address, by_name, by_another)] == [
            [EMAIL],
            [f"{FIRST_NAME} {LAST_NAME}"],
            [],
        ]


class TestTheObjection:
    async def test_it_erases_the_entry_in_its_own_write_and_its_link_opens_nothing(self, mongo_replica_set_url: str):
        """An objection deletes the entry, and a link still opening it would take a refused consent."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            minted = await resend(database)
            await decline(database, minted.token)

            with pytest.raises(APIError) as reopened:
                await read_view(database, minted.token)
            with pytest.raises(APIError) as consented:
                await confirm(database, minted.token)

            left = await database[Collection.SCHIEDSRICHTER].count_documents({"_id": SCHIEDSRICHTER_OID})

        assert (left, reopened.value.error_code, consented.value.error_code) == (0, Code.LINK_INVALID, Code.LINK_INVALID)

    async def test_a_confirmed_entry_s_old_link_erases_nothing(self, mongo_replica_set_url: str):
        """The link stays readable after the answer, so the old mail's objection would take the referee, their consent and their bookings."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            minted = await resend(database)
            await confirm(database, minted.token)
            before = await stored(database)

            with pytest.raises(APIError) as refused:
                await decline(database, minted.token)

            after = await stored(database)

        assert (refused.value.error_code, after) == (Code.CONFIRMATION_EXISTS, before)


CONFIRMED_OID = ObjectId("6890a1b2c3d4e5f607810002")
CONFIRMED_EMAIL = "lieschen.mueller@example.com"


class TestTheClock:
    async def test_a_lapsed_entry_goes_and_a_confirmed_one_stays(self, mongo_replica_set_url: str):
        """An unconfirmed entry goes after the fourteen days the privacy notice gives it and not before, and a confirmed one never."""

        schiedsrichter = [schiedsrichter_document(), schiedsrichter_document(_id=CONFIRMED_OID, email=CONFIRMED_EMAIL)]

        async with on_a_league(mongo_replica_set_url, schiedsrichter=schiedsrichter) as (database, _):
            await resend(database)
            kept = await resend(database, schiedsrichter_id=CONFIRMED_OID)
            await confirm(database, kept.token)

            early = await sweep(database, now=LAPSED_AT - timedelta(seconds=1))
            standing = await database[Collection.SCHIEDSRICHTER].count_documents({"_id": SCHIEDSRICHTER_OID})
            late = await sweep(database, now=LAPSED_AT)
            left = await database[Collection.SCHIEDSRICHTER].find({}, {"_id": 1}).to_list(length=None)
            deletions = await deletions_of(database, "retention.schiedsrichter")

        assert (early.erased, standing) == (0, 1)
        assert (late.erased, late.failed) == (1, 0)
        assert deletions == [("system", None, 1, None)]
        assert {row["_id"] for row in left} >= {CONFIRMED_OID}
        assert SCHIEDSRICHTER_OID not in {row["_id"] for row in left}

    async def test_an_entry_confirmed_after_the_pass_read_it_stays(self, mongo_replica_set_url: str):
        """The pass judges each entry again in its own transaction, or a referee who confirmed at the last moment is erased."""

        async with on_a_league(mongo_replica_set_url) as (database, _):
            minted = await resend(database)

            async def confirm_in_between() -> None:
                await confirm(database, minted.token)

            # The entry's transaction opens on this read: the confirmation commits after the pass's read of its entries
            # and before the transaction's snapshot.
            schiedsrichter = InterleavedCollection(database[Collection.SCHIEDSRICHTER], confirm_in_between, before="find_one")
            answer = await sweep_schiedsrichter(db=replacing(database, schiedsrichter=schiedsrichter), germany_now=LAPSED_AT)

            standing = await database[Collection.SCHIEDSRICHTER].count_documents({"_id": SCHIEDSRICHTER_OID})

        # The premise: the pass read the entry as lapsed and reached its transaction.
        assert schiedsrichter.passes == 1
        assert ((answer.erased, answer.failed), standing) == ((0, 0), 1)


async def test_a_referee_goes_once_the_year_after_their_last_match_has_ended(mongo_replica_set_url: str):
    """Each arm keeps one: a booking in last year's season, and a confirmation given last year with no booking yet."""

    booked, unbooked, fresh = ObjectId(), ObjectId(), ObjectId()
    long_ago = documents.own_einwilligung_document(text_version=documents.SCHIEDSRICHTER_TEXT_VERSION, confirmed_at="2123-02-01")
    last_year = documents.own_einwilligung_document(text_version=documents.SCHIEDSRICHTER_TEXT_VERSION, confirmed_at="2125-01-01")

    def referee(schiedsrichter_id: ObjectId, einwilligung: dict[str, Any]) -> dict[str, Any]:
        return documents.schiedsrichter_document(
            schiedsrichter_id, email=f"{schiedsrichter_id}@example.org", name="Alrun Pfeifer", default_payment=20, einwilligung=einwilligung
        )

    def match(schiedsrichter_id: ObjectId, saison_id: str) -> dict[str, Any]:
        return documents.spiel_document(
            spiel_id=ObjectId(),
            saison_id=saison_id,
            spiel_nr=1,
            spieltag_id=ObjectId(),
            schiedsrichter={"schiedsrichter_id": schiedsrichter_id, "payment": 20},
        )

    async with a_clean_database(mongo_replica_set_url, DATABASE_NAME) as (_, database):
        await database[Collection.SCHIEDSRICHTER].insert_many(
            [referee(booked, long_ago), referee(unbooked, long_ago), referee(fresh, last_year)]
        )
        await database[Collection.SPIELE].insert_many([match(booked, "2125"), match(unbooked, "2124")])
        answer = await sweep(database, now=NOW)
        left = set(await database[Collection.SCHIEDSRICHTER].distinct("_id"))

    assert (answer.erased, answer.failed, left) == (1, 0, {booked, fresh})
