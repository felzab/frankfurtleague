import logging
from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from typing import Any

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient, ReturnDocument
from pymongo.asynchronous.database import AsyncDatabase

from app.api.bewerbungen.services import compose_confirmation_update, find_unconfirmed_kontakte_refusal
from app.api.bewerbungen.system_router import sweep_saison
from app.api.outbox.schemas import FLOutboxEventPayload
from app.api.outbox.system_router import post_event
from app.api.saisons.system_router import sweep_saison_retention
from app.core.codes import Code
from app.core.collections import Collection
from app.core.crud import patch_one_in_db
from app.core.logging import FL_LOGGER_NAME
from app.shared.links import confirmation_deadline_from
from app.shared.schemas.literals import KONTAKT_SEATS, FLKontaktSeat
from app.shared.tokens import hash_token
from tests import documents
from tests.acts import deletions_of
from tests.bewerbung_routes import answered, declined, resent, viewed
from tests.database import a_clean_database, refuse_writes_breaking
from tests.delivery import a_mail_that_bounced
from tests.documents import (
    SEAT_TEXT_VERSION,
    kontaktperson_document,
    rules_document,
    saison_document,
    saison_team_document,
    team_document,
)
from tests.handles import wired
from tests.isolation import InterleavedCollection, refused_code
from tests.outbox import MAIL_NOW, drained
from tests.stored import the_row
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_bewerbung_sweep_test")

SAISON_ID = "2126"
NEXT_SAISON_ID = "2127"
OTHER_SAISON_ID = "2125"
TODAY = "2126-04-01"
YESTERDAY = "2126-03-31"
MAILED_ON_THE_MARK = "2126-03-29"
# The last day the season's data is kept, and the first it is not.
LAST_KEPT_DAY = "2127-12-31"
FIRST_DUE_DAY = "2128-01-01"
# After every day a case sweeps on but the start's own, since a started season leaves no undecided application.
STARTS_ON = "2126-05-01"

REMIND_OID = ObjectId("6890a1b2c3d4e5f607960001")
DELETE_OID = ObjectId("6890a1b2c3d4e5f607960002")
DECLINED_OID = ObjectId("6890a1b2c3d4e5f607960003")
ACCEPTED_OID = ObjectId("6890a1b2c3d4e5f607960004")
OTHER_SAISON_OID = ObjectId("6890a1b2c3d4e5f607960005")
TEAM_OID = ObjectId("6890a1b2c3d4e5f607960011")
JUNCTION_OID = ObjectId("6890a1b2c3d4e5f607960021")

TEAM_NAME = "Adler"
SCHOOL_NAME = "Zorbanax"


def first_hashes(prefix: str) -> dict[str, str]:
    return {seat: hash_token(f"{prefix}-{seat}") for seat in KONTAKT_SEATS}


# Sought by the leak search over the owed notices, so a surname reaching one is caught.
LAST_NAME = "Mustermann"


def person(first_name: str, **fields: Any) -> dict[str, Any]:
    return kontaktperson_document(first_name, last_name=f"{first_name}-{LAST_NAME}", **fields)


def kontakte(*, pair: str = "Wraxlington", other: str = "Bramblewick") -> dict[str, Any]:
    """One person holding two seats, so the reminder's one mail a person has something to fold."""

    return {
        "trainer": person(pair),
        "ansprechperson": person(pair),
        "stellvertretung": person(other),
        "trainer_is_also": "ansprechperson",
    }


def bewerbung(
    bewerbung_id: ObjectId, *, saison_id: str = SAISON_ID, confirmation_deadline: str = "2126-04-12", **overrides: Any
) -> dict[str, Any]:
    # Each seat's first link minted from the application's id, as `first_hashes` reads it back.
    stored = documents.bewerbung_document(
        bewerbung_id,
        saison_id,
        "submitted",
        kontakte=kontakte(),
        submitted_at=MAILED_ON_THE_MARK,
        confirmation_deadline=confirmation_deadline,
        schule=documents.new_schule_document(SCHOOL_NAME, full_name=f"{SCHOOL_NAME}-Gesamtschule", schulform="gesamtschule"),
    )

    return {**stored, **overrides}


def the_corpus() -> list[dict[str, Any]]:
    """One application per clock, plus one of another season, which that season's own clocks judge."""

    return [
        bewerbung(REMIND_OID),
        bewerbung(DELETE_OID, confirmation_deadline=YESTERDAY),
        bewerbung(DECLINED_OID, status="declined", decision={"made_at": "2126-02-15", "reason": "kein Platz"}),
        bewerbung(
            ACCEPTED_OID,
            status="accepted",
            team_id=TEAM_OID,
            schule=None,
            decision={"made_at": "2126-03-01", "reason": None},
        ),
        bewerbung(
            OTHER_SAISON_OID,
            saison_id=OTHER_SAISON_ID,
            status="declined",
            decision={"made_at": "2125-01-15", "reason": "kein Platz"},
        ),
    ]


def saison(saison_id: str, status: str) -> dict[str, Any]:
    start = {"start_date": STARTS_ON} if saison_id == SAISON_ID else {}

    return saison_document(saison_id, status, rules=rules_document(number_of_gruppen=2, teams_per_gruppe=2), **start)


def junction_row() -> dict[str, Any]:
    # People no application names, whose seat in a club of the season would spare them the deletion notice.
    people = kontakte(pair="Thistledown", other="Marrowby")

    return saison_team_document(SAISON_ID, TEAM_OID, TEAM_NAME, "ADX", _id=JUNCTION_OID, gruppe="B", trikot_farbe="blau", kontakte=people)


# Why a case stores a row the read-back refuses: each the row a write of the pass is to fail on.
NO_SHORTHAND = "a season row without its shorthand, so the installed validator refuses the pass's write"
NO_TRIKOT = "an application without its trikot, so the installed validator refuses the pass's stamp"
UNREADABLE_DATES = "an application whose links hold a date no judge reads, so the pass passes the row over"
NO_SIDES = "a report without its sides, so the installed validator refuses the strip"
NO_DEADLINE = "a Spielbestätigung without its deadline, so the installed validator refuses the strip"


@asynccontextmanager
async def on_a_league(
    url: str,
    *,
    next_status: str | None = "future",
    status: str = "active",
    mutates_schema: bool = False,
    stores_a_refused_shape: str | None = None,
) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """The shipped indexes, the seasons, the club and the corpus."""

    async with a_clean_database(
        url, DATABASE_NAME, constraints=True, mutates_schema=mutates_schema, stores_a_refused_shape=stores_a_refused_shape
    ) as (client, database):
        saisons = [saison(SAISON_ID, status), saison(OTHER_SAISON_ID, "past")]
        if next_status is not None:
            saisons.append(saison(NEXT_SAISON_ID, next_status))
        await database[Collection.SAISONS].insert_many(saisons)
        await database[Collection.TEAMS].insert_one(team_document(TEAM_OID, TEAM_NAME, "ADX", website_url=None, schulform="gymnasium_g9"))
        await database[Collection.SAISON_TEAMS].insert_one(junction_row())
        await database[Collection.BEWERBUNGEN].insert_many(the_corpus())

        yield database, client


async def sweep(database: AsyncDatabase, client: AsyncMongoClient, today: str = TODAY, now: datetime = MAIL_NOW) -> Any:
    """The two passes in the scheduler's order, the applications' and then the season rows', answering the rows both passed over."""

    bewerbungen = await sweep_saison(**wired(sweep_saison, database), db=client, today=today, germany_now=now)
    saison_rows = await sweep_saison_retention(**wired(sweep_saison_retention, database), db=client, today=today)

    return bewerbungen.failed + saison_rows.failed


async def view(database: AsyncDatabase, token: str) -> Any:
    return await viewed(database, token, today=TODAY)


async def stored(database: AsyncDatabase, bewerbung_id: ObjectId) -> Mapping[str, Any] | None:
    return await database[Collection.BEWERBUNGEN].find_one({"_id": bewerbung_id})


async def taken_with_the_saison(database: AsyncDatabase) -> tuple[bool, bool]:
    """Whether the accepted application is gone, and whether its season row's contact block is emptied, as stored."""

    row = await database[Collection.SAISON_TEAMS].find_one({"_id": JUNCTION_OID})
    assert row is not None

    return await stored(database, ACCEPTED_OID) is None, row["kontakte"] is None


async def retention_rows(database: AsyncDatabase) -> list[Mapping[str, Any]]:
    """What the log holds of the application clocks' erasures, as a deletion's row reads."""

    rows = await database[Collection.ACTION_LOG].find({"action": "retention.bewerbungen"}, sort=[("_id", 1)]).to_list(length=None)

    return [{key: row[key] for key in ("by", "team", "record_id", "saison_id", "label", "count")} for row in rows]


async def owed(database: AsyncDatabase, kind: str) -> list[Mapping[str, Any]]:
    rows = await database[Collection.OUTBOX].find({"kind": kind}, {"_id": 0, "key": 1, "to": 1, "data": 1}).to_list(length=None)

    return sorted(rows, key=lambda row: str(row["key"]))


async def reminded(database: AsyncDatabase) -> set[Any]:
    """The applications the reminder clock has owed a mail about."""

    rows = await database[Collection.OUTBOX].find({"kind": "bewerbung_reminder"}, {"reference.id": 1}).to_list(length=None)

    return {row["reference"]["id"] for row in rows}


async def refuse_the_ansprechpersons_address(database: AsyncDatabase, client: AsyncMongoClient, bewerbung_id: ObjectId) -> None:
    """The Ansprechperson's last mail, sent and refused by the provider: what the clocks read is what a drain and a real event leave."""

    await a_mail_that_bounced(database, client, bewerbung_id=bewerbung_id, seat="ansprechperson", to="wraxlington@example.com")


CONFIRMED_BIRTH_DATE = "2094-07-19"


async def confirm_the_seats(database: AsyncDatabase, bewerbung_id: ObjectId, *seats: str) -> None:
    await database[Collection.BEWERBUNGEN].update_one(
        {"_id": bewerbung_id}, {"$set": {f"kontakte.{seat}.einwilligung.confirmed_at": MAILED_ON_THE_MARK for seat in seats}}
    )


async def confirm_every_seat(database: AsyncDatabase, bewerbung_id: ObjectId) -> None:
    """Every seat answered, through the production composer: an application in this state is what the fourteen-day clock stops reaching."""

    stored = await database[Collection.BEWERBUNGEN].find_one({"_id": bewerbung_id})
    assert stored is not None

    await patch_one_in_db(
        collection=database[Collection.BEWERBUNGEN],
        db_filter={"_id": bewerbung_id},
        update=compose_confirmation_update(
            kontakte=stored["kontakte"],
            seats=KONTAKT_SEATS,
            birth_date=CONFIRMED_BIRTH_DATE,
            today=MAILED_ON_THE_MARK,
            text_version=SEAT_TEXT_VERSION,
            chosen={"whatsapp": False, "website_media": False, "instagram_media": False},
            at=f"{MAILED_ON_THE_MARK}T08:00:00+00:00",
        ),
        expected_version=None,
        session=None,
        return_document=ReturnDocument.BEFORE,
    )


async def resend(database: AsyncDatabase, seat: FLKontaktSeat) -> Any:
    return await resent(database, REMIND_OID, seat, today=TODAY, germany_now=MAIL_NOW)


async def decline(database: AsyncDatabase, client: AsyncMongoClient, token: str, *, now: datetime) -> Any:
    return await answered(database, client, {"token": token, "answer": "declined"}, today=TODAY, germany_now=now)


def reminder_mail(to: str, name: str, seats: list[str]) -> dict[str, Any]:
    """The reminder the corpus's application owes one person, as the Postausgang holds it."""

    return {
        "key": f"{Collection.BEWERBUNGEN}/{REMIND_OID}/reminder/{seats[0]}/{TODAY}",
        "to": to,
        "data": {"kind": "bewerbung_reminder", "saison_id": SAISON_ID, "name": name, "seats": seats, "deadline": "2126-04-06"},
    }


class TestTheReminderClock:
    async def test_it_stamps_every_due_seat_and_owes_one_mail_a_person_and_the_erasure_takes_exactly_the_due_bewerbung(
        self, mongo_replica_set_url: str
    ):
        """One mail for the double-seated person naming both seats, its first links standing, and of the other rows only the due one goes."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            # A re-send moved one person's own deadline past this one, which still takes the whole application.
            await database[Collection.BEWERBUNGEN].update_one(
                {"_id": REMIND_OID}, {"$set": {"confirmations.stellvertretung.deadline": "2126-04-06"}}
            )
            await sweep(database, client)
            chased, mails, document, due, other, rows = (
                await reminded(database),
                await owed(database, "bewerbung_reminder"),
                await stored(database, REMIND_OID),
                await stored(database, DELETE_OID),
                await stored(database, OTHER_SAISON_OID),
                await retention_rows(database),
            )

        assert due is None
        # The older season walked first: its own decline clock takes its long-declined application.
        assert other is None
        # Each decline clock's one write and this application's, each in its own transaction, naming nobody; the one nobody
        # decided names its school, which the office learns from no other row.
        assert rows == [
            {"by": "system", "team": None, "record_id": None, "saison_id": saison_id, "label": label, "count": 1}
            for saison_id, label in ((OTHER_SAISON_ID, None), (SAISON_ID, None), (SAISON_ID, SCHOOL_NAME))
        ]
        assert chased == {REMIND_OID}
        assert mails == [
            reminder_mail("wraxlington@example.com", "Wraxlington Wraxlington-Mustermann", ["ansprechperson", "trainer"]),
            reminder_mail("bramblewick@example.com", "Bramblewick Bramblewick-Mustermann", ["stellvertretung"]),
        ]
        assert document is not None
        first = first_hashes(str(REMIND_OID))
        for seat in KONTAKT_SEATS:
            bookkeeping = document["confirmations"][seat]
            # No link before the hand-out: the first one alone stands until the drain mints the reminder's beside it.
            assert bookkeeping["token_hashes"] == [first[seat]]
            assert (bookkeeping["reminded_at"], bookkeeping["sent_at"]) == (TODAY, MAILED_ON_THE_MARK)
        assert document["confirmations"]["trainer"]["deadline"] == "2126-04-12"

    async def test_the_reminders_link_joins_the_first_and_both_open_the_seat(self, mongo_replica_set_url: str):
        """The reader still looking at the first mail is not punished by the chase."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await sweep(database, client, now=MAIL_NOW)
            mails = await drained(database, client)
            [paired] = [mail for mail in mails if mail.data.kind == "bewerbung_reminder" and mail.to == "wraxlington@example.com"]
            assert paired.token is not None
            old_view, new_view, token, document = (
                await view(database, f"{REMIND_OID}-trainer"),
                await view(database, paired.token),
                paired.token,
                await stored(database, REMIND_OID),
            )

        assert (old_view.state, old_view.seat) == ("valid", "trainer")
        assert new_view.state == "valid"
        assert document is not None
        first = first_hashes(str(REMIND_OID))
        for seat in ("trainer", "ansprechperson"):
            assert document["confirmations"][seat]["token_hashes"] == [first[seat], hash_token(token)]

    async def test_a_resend_after_a_reminder_voids_every_link_on_both_seats_the_person_holds(self, mongo_replica_set_url: str):
        """A re-send replaces the person's links, so nothing it replaces may still open the seat."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            # The reminder pairs the seats: without it the mirrored seat holds no second entry and no second hash.
            await sweep(database, client, now=MAIL_NOW)
            reminders = {mail.to: mail.token for mail in await drained(database, client)}
            await resend(database, "trainer")
            [fresh] = await drained(database, client)
            assert fresh.token is not None

            # The reminder's shared link and both first links, one of them the mirrored seat's own copy, which a re-send
            # writing a single entry leaves open.
            dead = []
            for gone in (reminders["wraxlington@example.com"] or "", f"{REMIND_OID}-trainer", f"{REMIND_OID}-ansprechperson"):
                dead.append(await refused_code(view(database, gone)))
            state = (await view(database, fresh.token)).state
            # The Stellvertretung is nobody's pair, so its own reminder link is untouched.
            foreign_state = (await view(database, reminders["bramblewick@example.com"] or "")).state
            fresh_token, document = fresh.token, await stored(database, REMIND_OID)

        assert dead == [Code.LINK_INVALID] * 3
        assert (state, foreign_state) == ("valid", "valid")
        assert document is not None
        # One link answering both, each entry written back as the create writes it, and the reminder owed again.
        for seat in ("trainer", "ansprechperson"):
            assert document["confirmations"][seat] == {
                "token_hashes": [hash_token(fresh_token)],
                "sent_at": TODAY,
                "deadline": confirmation_deadline_from(today=TODAY),
                "reminded_at": None,
                "confirmed_on": None,
                "declined_at": None,
            }


class TestTheFourteenDayClock:
    async def test_the_pass_erases_the_candidate_and_owes_the_seat_that_confirmed_the_notice(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            await confirm_the_seats(database, DELETE_OID, "stellvertretung")
            # A seat of the same person in an earlier season, which spares them no notice of this one.
            earlier = {**junction_row(), "_id": ObjectId(), "saison_id": OTHER_SAISON_ID}
            await database[Collection.SAISON_TEAMS].insert_one({**earlier, "kontakte": kontakte(pair="Thistledown", other="Bramblewick")})
            await sweep(database, client, now=MAIL_NOW)
            document, notices = await stored(database, DELETE_OID), await owed(database, "deletion_notice")

        assert document is None
        assert notices == [
            {
                "key": f"{Collection.BEWERBUNGEN}/{DELETE_OID}/deletion/stellvertretung",
                "to": "bramblewick@example.com",
                "data": {"kind": "deletion_notice", "saison_id": SAISON_ID},
            }
        ]
        # Nothing of the people outlives the application in the notice.
        assert LAST_NAME not in str(notices)

    async def test_an_emptied_ansprechperson_seat_is_erased_with_nobody_told(self, mongo_replica_set_url: str):
        """No mailbox is left to tell, which is not a refused address: the application cannot complete and goes."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.BEWERBUNGEN].update_one(
                {"_id": DELETE_OID}, {"$set": {"kontakte.ansprechperson": None, "kontakte.trainer_is_also": None}}
            )
            await sweep(database, client, now=MAIL_NOW)
            document, notices = await stored(database, DELETE_OID), await owed(database, "deletion_notice")

        assert (document, notices) == (None, [])

    async def test_a_bewerbung_confirmed_after_the_pass_read_it_stays(self, mongo_replica_set_url: str):
        """The pass judges each application again in its own transaction, or one every seat confirmed in the last moment is gone."""

        async with on_a_league(mongo_replica_set_url) as (database, client):

            async def confirm_in_between() -> None:
                await confirm_every_seat(database, DELETE_OID)

            # On a running season the clock's own transaction is the first to read one application: the confirmation
            # commits after the clock's read of its applications and before that transaction's snapshot.
            bewerbungen = InterleavedCollection(database[Collection.BEWERBUNGEN], confirm_in_between, before="find_one")
            await sweep_saison(
                **wired(sweep_saison, database, bewerbungen_collection=bewerbungen), db=client, today=TODAY, germany_now=MAIL_NOW
            )
            document, notices = await stored(database, DELETE_OID), await owed(database, "deletion_notice")

        assert document is not None
        assert notices == []


class TestAPersonWhoseSchoolIsStillIn:
    """The notice names no school, so it would tell a person whose school is in by another way that it is out, and to apply again."""

    async def test_a_person_confirmed_in_another_open_bewerbung_is_owed_none(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            await confirm_the_seats(database, DELETE_OID, "stellvertretung")
            await confirm_the_seats(database, REMIND_OID, "stellvertretung")
            await sweep(database, client)
            document, notices = await stored(database, DELETE_OID), await owed(database, "deletion_notice")

        assert (document, notices) == (None, [])

    async def test_a_person_seated_by_a_club_of_the_saison_is_owed_none_and_the_others_are_told(self, mongo_replica_set_url: str):
        """A school sent two applications and one was accepted: the other goes undecided, every seat of it confirmed."""

        async with on_a_league(mongo_replica_set_url, status="past", next_status="active") as (database, client):
            await confirm_every_seat(database, DELETE_OID)
            await database[Collection.SAISON_TEAMS].update_one(
                {"_id": JUNCTION_OID}, {"$set": {"kontakte.stellvertretung": person("Bramblewick")}}
            )
            await sweep(database, client)
            document, notices = await stored(database, DELETE_OID), await owed(database, "deletion_notice")

        assert document is None
        assert [notice["to"] for notice in notices] == ["wraxlington@example.com"]


class TestABewerbungWhoseNoticeCannotArrive:
    """The stated day holds: the people named were promised it, and a mail to the Ansprechperson that bounced changes nothing of it."""

    async def test_the_pass_takes_it_and_owes_the_notice_as_for_any_address(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            await confirm_the_seats(database, DELETE_OID, "trainer", "ansprechperson")
            await refuse_the_ansprechpersons_address(database, client, DELETE_OID)
            await sweep(database, client, now=MAIL_NOW)
            document, notices = await stored(database, DELETE_OID), await owed(database, "deletion_notice")

        assert document is None
        assert [notice["to"] for notice in notices] == ["wraxlington@example.com"]

    async def test_a_seat_never_mailed_is_owed_neither_a_reminder_nor_the_notice(self, mongo_replica_set_url: str):
        """The two later mails past the bound: that mailbox has heard of nothing, and the day stands for the people who have."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            unmailed = {f"confirmations.{seat}.sent_at": None for seat in KONTAKT_SEATS}
            await database[Collection.BEWERBUNGEN].update_many({"_id": {"$in": [REMIND_OID, DELETE_OID]}}, {"$set": unmailed})
            await sweep(database, client, now=MAIL_NOW)
            document, reminders, notices = (
                await stored(database, DELETE_OID),
                await owed(database, "bewerbung_reminder"),
                await owed(database, "deletion_notice"),
            )

        assert (document, reminders, notices) == (None, [], [])


class TestASeatNoMailReaches:
    """A seat whose last mail did not arrive is passed over on every pass, judged anew from its last mail each time."""

    async def test_only_the_seat_no_mail_reaches_is_passed_over(self, mongo_replica_set_url: str):
        """A row's other seat, reachable and re-sent, keeps its own reminder; the refused one, with no later mail, owes nothing on any pass."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await refuse_the_ansprechpersons_address(database, client, REMIND_OID)
            await database[Collection.BEWERBUNGEN].update_one(
                {"_id": REMIND_OID},
                {"$set": {"confirmations.stellvertretung.sent_at": YESTERDAY, "confirmations.stellvertretung.deadline": "2126-04-14"}},
            )
            await sweep(database, client, now=MAIL_NOW)
            closed = await stored(database, REMIND_OID)
            await sweep(database, client, today="2126-04-03", now=MAIL_NOW + timedelta(days=2))
            mails = await owed(database, "bewerbung_reminder")

        assert closed is not None
        assert closed["confirmations"]["ansprechperson"]["reminded_at"] is None
        assert [mail["to"] for mail in mails] == ["bramblewick@example.com"]

    async def test_a_mail_delivered_to_the_address_makes_the_next_pass_owe_the_reminder(self, mongo_replica_set_url: str):
        """The Stellvertretung's Widerspruch tells the Ansprechperson, so a mail reaches the address the link's mail bounced from."""

        declined_at = MAIL_NOW + timedelta(hours=1)

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await refuse_the_ansprechpersons_address(database, client, REMIND_OID)
            await sweep(database, client, now=MAIL_NOW)
            closed = await stored(database, REMIND_OID)
            await database[Collection.OUTBOX].delete_many({"kind": "bewerbung_reminder"})
            await decline(database, client, f"{REMIND_OID}-stellvertretung", now=declined_at)
            await drained(database, client, now=declined_at)
            notice = await database[Collection.OUTBOX].find_one({"kind": "bewerbung_objection"})
            assert notice is not None
            await post_event(event_data=FLOutboxEventPayload(id=notice["_id"], state="delivered"), **wired(post_event, database))
            await sweep(database, client, today="2126-04-02", now=MAIL_NOW + timedelta(days=1))
            mails = await owed(database, "bewerbung_reminder")

        assert closed is not None
        assert closed["confirmations"]["ansprechperson"]["reminded_at"] is None
        assert [(mail["to"], mail["data"]["seats"]) for mail in mails] == [("wraxlington@example.com", ["ansprechperson", "trainer"])]

    async def test_a_re_send_makes_it_due_on_its_own_day(self, mongo_replica_set_url: str):
        """The re-send replaces the entry and its last mail, and the seats it left reach their mark on their own day."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await refuse_the_ansprechpersons_address(database, client, REMIND_OID)
            await sweep(database, client, now=MAIL_NOW)
            closed = await stored(database, REMIND_OID)
            await resend(database, "trainer")
            await drained(database, client)
            await sweep(database, client, today="2126-04-04", now=MAIL_NOW + timedelta(days=3))
            mails = await owed(database, "bewerbung_reminder")

        assert closed is not None
        assert closed["confirmations"]["ansprechperson"]["reminded_at"] is None
        assert any(mail["key"].endswith("reminder/ansprechperson/2126-04-04") for mail in mails), mails


async def served_version(database: AsyncDatabase) -> int:
    """The count the administrator's page was served at."""

    document = await stored(database, REMIND_OID)
    assert document is not None

    return int(document["version"])


async def declined_on(database: AsyncDatabase, version: int) -> Mapping[str, Any]:
    """The administrator's decline, sent on the count their page was served at, and the application it left."""

    await declined(database, REMIND_OID, {"reason": "kein Platz", "version": version}, today=TODAY, germany_now=MAIL_NOW)
    document = await stored(database, REMIND_OID)
    assert document is not None

    return document


class TestADecisionReadBeforeAJobsMailBookkeeping:
    """A job's reminder stamp is no field a form saves, so it leaves the count: a decision read before it lands, the stamp standing."""

    async def test_the_reminders_stamp(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            served = await served_version(database)
            await sweep(database, client, now=MAIL_NOW)
            assert REMIND_OID in await reminded(database)
            document = await declined_on(database, served)

        assert document["status"] == "declined"
        assert document["confirmations"]["stellvertretung"]["reminded_at"] == TODAY


# An address today's rule refuses, its local part being no ASCII: a stored row may hold one, and no
# ban can be keyed on it.
REFUSED_ADDRESS = "müller@example.com"


class TestAnAddressTheRuleRefusesIsStillMailed:
    async def test_an_address_the_rule_refuses_is_barred_by_nothing(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.BEWERBUNGEN].update_one(
                {"_id": REMIND_OID}, {"$set": {"kontakte.stellvertretung.email": REFUSED_ADDRESS}}
            )
            await sweep(database, client, now=MAIL_NOW)
            addresses = [mail.to for mail in await drained(database, client)]

        assert REFUSED_ADDRESS in addresses


# The Stellvertretung's stamp, the one seat nobody mirrors, in each state the clocks' queries must judge.
STELLVERTRETUNG_STAMP = "kontakte.stellvertretung.einwilligung.confirmed_at"
STAMP_STATES = [
    pytest.param({"$set": {STELLVERTRETUNG_STAMP: MAILED_ON_THE_MARK}}, False, id="confirmed, the control"),
    # No stamp at all, the field missing, which the query's null term has to reach as well.
    pytest.param({"$set": {"kontakte.stellvertretung": None}}, True, id="the seat erased"),
]


class TestTheFourteenDayClocksTerms:
    """Its rule is its query alone (`build_deletion_filter`), so each of its terms is pinned here."""

    @pytest.mark.parametrize(("update", "outstanding"), STAMP_STATES)
    async def test_the_fourteen_day_clock_takes_a_bewerbung_whose_seat_is_unconfirmed(
        self, mongo_replica_set_url: str, update: Mapping[str, Any], outstanding: bool
    ):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            await confirm_every_seat(database, DELETE_OID)
            await database[Collection.BEWERBUNGEN].update_one({"_id": DELETE_OID}, update)
            await sweep(database, client)
            gone = await stored(database, DELETE_OID) is None

        assert gone is outstanding

    async def test_a_trainer_who_never_answered_leaves_alone_and_the_bewerbung_stands_complete(self, mongo_replica_set_url: str):
        """The Trainer is optional in the agreement: their silence must not cost the school its place."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await confirm_every_seat(database, DELETE_OID)
            waiting = {"kontakte.trainer.einwilligung.confirmed_at": None, "kontakte.trainer_is_also": None}
            await database[Collection.BEWERBUNGEN].update_one({"_id": DELETE_OID}, {"$set": waiting})
            await sweep(database, client)
            row = await stored(database, DELETE_OID)

        assert row is not None
        assert (row["kontakte"]["trainer"], row["confirmations"]["trainer"]) == (None, None)
        assert find_unconfirmed_kontakte_refusal(kontakte=row["kontakte"]) is None

    async def test_a_bewerbung_on_its_deadlines_own_day_stands(self, mongo_replica_set_url: str):
        """Strictly past: the link still answers on its deadline's own day."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            on_the_day = {f"confirmations.{seat}.deadline": TODAY for seat in KONTAKT_SEATS}
            await database[Collection.BEWERBUNGEN].update_one({"_id": DELETE_OID}, {"$set": on_the_day})
            await sweep(database, client)
            row = await stored(database, DELETE_OID)

        assert row is not None

    async def test_an_accepted_bewerbung_whose_links_have_lapsed_stands(self, mongo_replica_set_url: str):
        """The acceptance empties the seats and its links pass their day, so the status alone keeps it off this clock."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            lapsed = {
                **{f"kontakte.{seat}": None for seat in KONTAKT_SEATS},
                **{f"confirmations.{seat}.deadline": YESTERDAY for seat in KONTAKT_SEATS},
            }
            await database[Collection.BEWERBUNGEN].update_one({"_id": ACCEPTED_OID}, {"$set": lapsed})
            await sweep(database, client)
            gone = await stored(database, ACCEPTED_OID) is None

        assert gone is False

    async def test_one_seats_lapsed_deadline_reaches_the_query_beside_another_seats_fresh_link(self, mongo_replica_set_url: str):
        """The filter's first arm, each seat its own: a read judging the latest deadline would wait on the fresh link."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.BEWERBUNGEN].update_one(
                {"_id": DELETE_OID}, {"$set": {"confirmations.stellvertretung.deadline": "2126-04-12"}}
            )
            await sweep(database, client)
            gone = await stored(database, DELETE_OID) is None

        assert gone is True

    @pytest.mark.parametrize(
        ("other_deadline", "taken"),
        [pytest.param(TODAY, False, id="another seat's link runs its last day"), pytest.param(YESTERDAY, True, id="no link runs")],
    )
    async def test_a_seat_an_erasure_emptied_reaches_the_query_once_no_link_runs(
        self, mongo_replica_set_url: str, other_deadline: str, taken: bool
    ):
        """The filter's second arm: the erased seat holds no deadline for the first arm to read."""

        async with on_a_league(mongo_replica_set_url) as (database, client):
            await confirm_every_seat(database, DELETE_OID)
            await database[Collection.BEWERBUNGEN].update_one(
                {"_id": DELETE_OID},
                {
                    "$set": {
                        "kontakte.stellvertretung": None,
                        "confirmations.stellvertretung": None,
                        "confirmations.trainer.deadline": other_deadline,
                        "confirmations.ansprechperson.deadline": other_deadline,
                    }
                },
            )
            await sweep(database, client)
            gone = await stored(database, DELETE_OID) is None

        assert gone is taken


class TestTheDeclineClock:
    """Its rule is its query alone, so its boundary is pinned here."""

    @pytest.mark.parametrize(
        ("made_at", "erased"),
        [pytest.param("2126-03-19", False, id="decided thirteen days ago"), pytest.param("2126-03-18", True, id="decided fourteen days ago")],
    )
    async def test_a_declined_bewerbung_goes_on_the_fourteenth_day_after_its_decision(
        self, mongo_replica_set_url: str, made_at: str, erased: bool
    ):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            await database[Collection.BEWERBUNGEN].update_one({"_id": DECLINED_OID}, {"$set": {"decision.made_at": made_at}})
            await sweep(database, client)
            gone = await stored(database, DECLINED_OID) is None

        assert gone is erased


class TestTheSaisonsOwnStartClock:
    """The bound on an application nobody decided, which the fourteen-day clock drops as soon as every seat confirms."""

    async def test_a_bewerbung_every_seat_confirmed_and_nobody_decided_is_erased_and_its_people_told(self, mongo_replica_set_url: str):
        """Both submitted rows go, the confirmed one and the one past its deadline; a decided one is no business of this clock."""

        async with on_a_league(mongo_replica_set_url, status="past", next_status="active") as (database, client):
            await confirm_every_seat(database, REMIND_OID)
            await sweep(database, client, now=MAIL_NOW)
            confirmed, past_its_deadline, accepted, notices = (
                await stored(database, REMIND_OID),
                await stored(database, DELETE_OID),
                await stored(database, ACCEPTED_OID),
                await owed(database, "deletion_notice"),
            )

        assert (confirmed, past_its_deadline) == (None, None)
        # The accepted one is kept through the year after its season.
        assert accepted is not None
        # An application nobody decided has not served: only the one confirmed row owes anybody the notice.
        assert [notice["to"] for notice in notices] == ["wraxlington@example.com", "bramblewick@example.com"]

    @pytest.mark.parametrize(
        ("status", "today", "taken"),
        [
            pytest.param("active", STARTS_ON, True, id="active, on its start"),
            pytest.param("future", STARTS_ON, False, id="planned, on its start"),
        ],
    )
    async def test_it_goes_once_an_active_saison_starts(self, mongo_replica_set_url: str, status: str, today: str, taken: bool):
        """Confirmed by all three, so no other clock takes it: an active season accepts none from its start, a planned one each still."""

        async with on_a_league(mongo_replica_set_url, status=status, next_status=None) as (database, client):
            await confirm_every_seat(database, REMIND_OID)
            await sweep(database, client, today=today)
            gone = await stored(database, REMIND_OID) is None

        assert gone is taken

    async def test_the_pass_offers_neither_a_reminder_nor_a_notice_for_a_row_this_clock_takes_and_keeps_the_accepted_one(
        self, mongo_replica_set_url: str
    ):
        """Run after either, the caller mails about an application this pass has erased; the accepted one waits for the year after."""

        # Both undecided rows go by this clock, the one the reminder would chase and the one the fourteen days would take.
        async with on_a_league(mongo_replica_set_url, status="past", next_status="active") as (database, client):
            await sweep(database, client)
            after_the_pass = (
                await reminded(database),
                await stored(database, REMIND_OID),
                await stored(database, DELETE_OID),
                await database[Collection.OUTBOX].count_documents({}),
                await taken_with_the_saison(database),
            )

        assert after_the_pass == (set(), None, None, 0, (False, False))


class TestTheSaisonAndOneClock:
    async def test_the_bewerbung_goes_and_the_kontakte_block_empties_once_the_year_after_has_ended(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, status="past", next_status="active") as (database, client):
            await sweep(database, client, today=FIRST_DUE_DAY)
            document, row = (
                await stored(database, ACCEPTED_OID),
                await database[Collection.SAISON_TEAMS].find_one({"_id": JUNCTION_OID}),
            )

        assert document is None
        assert row is not None and row["kontakte"] is None
        # The block's own keys survive around the clearing: the row is still a junction row.
        assert (row["gruppe"], row["trikot_farbe"]) == ("B", "blau")

    async def test_a_pass_finding_no_block_left_writes_no_row(self, mongo_replica_set_url: str):
        """Every hourly pass reads every old season, so a row for a pass that took nothing would fill the Protokoll."""

        async with on_a_league(mongo_replica_set_url, status="past", next_status="active") as (database, client):
            await sweep(database, client, today=FIRST_DUE_DAY)
            await sweep(database, client, today=FIRST_DUE_DAY)
            rows = await database[Collection.ACTION_LOG].count_documents({"action": "retention.kontakte"})

        assert rows == 1

    @pytest.mark.parametrize("people", [pytest.param(kontakte(), id="beside their people"), pytest.param(None, id="left by an older image")])
    async def test_the_rows_confirmation_links_go_too(self, mongo_replica_set_url: str, people: Any):
        """A link's entry carries a token hash, which has no clock of its own."""

        link = {"token_hashes": ["a" * 64], "sent_at": "2126-03-02", "deadline": "2126-03-16", "declined_at": None}

        async with on_a_league(mongo_replica_set_url, status="past", next_status="active") as (database, client):
            await database[Collection.SAISON_TEAMS].update_one(
                {"_id": JUNCTION_OID},
                {"$set": {"kontakte": people, "confirmations": {"trainer": link, "ansprechperson": None, "stellvertretung": None}}},
            )
            await sweep(database, client, today=FIRST_DUE_DAY)
            row = await database[Collection.SAISON_TEAMS].find_one({"_id": JUNCTION_OID})

        assert row is not None and (row["kontakte"], row["confirmations"]) == (None, None)

    async def test_the_last_day_of_that_year_keeps_everything(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url, status="past", next_status="past") as (database, client):
            await sweep(database, client, today=LAST_KEPT_DAY)
            taken = await taken_with_the_saison(database)

        assert taken == (False, False)


SECOND_OID = ObjectId("6890a1b2c3d4e5f607960007")
SECOND_TEAM_OID = ObjectId("6890a1b2c3d4e5f607960012")
SECOND_JUNCTION_OID = ObjectId("6890a1b2c3d4e5f607960022")


# What a write the validator refuses reads as on a passed-over line: the driver's type and the server's code. Each write
# it refuses is an update rather than a find-and-modify, which the driver raises as its `WriteError`.
REFUSED_WRITE = "WriteError, code 121"

# A hand-edited deadline as the reminder's facts refuse it: the field and the rule, never the value.
REFUSED_DEADLINE = (
    "ValidationError: [{'loc': 'deadline', 'type': 'string_pattern_mismatch', "
    "'msg': \"String should match pattern '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'\"}]"
)


def passed_over(caplog: pytest.LogCaptureFixture) -> list[tuple[Any, ...]]:
    return [
        (
            record.levelname,
            getattr(record, "error_code", None),
            getattr(record, "what", None),
            getattr(record, "row_id", None),
            getattr(record, "clock", None),
            getattr(record, "diagnosis", None),
        )
        for record in caplog.records
        if record.getMessage() == "transactions.row_passed_over"
    ]


class TestOneRowHoldsBackNoOther:
    """One case per write the call makes: with the site's isolation gone the whole call raises, every hour."""

    async def test_a_refused_kontakte_block(self, mongo_replica_set_url: str, caplog: pytest.LogCaptureFixture):
        """The blocks clear in one write, so the refused one keeps the season's other block too."""

        with caplog.at_level(logging.ERROR, logger=FL_LOGGER_NAME):
            async with on_a_league(
                mongo_replica_set_url, status="future", next_status="active", mutates_schema=True, stores_a_refused_shape=NO_SHORTHAND
            ) as (database, client):
                await database[Collection.SAISON_TEAMS].insert_one({**junction_row(), "_id": SECOND_JUNCTION_OID, "team_id": SECOND_TEAM_OID})
                await database[Collection.SAISON_TEAMS].update_one({"_id": JUNCTION_OID}, {"$unset": {"shorthand": ""}})
                await refuse_writes_breaking(database, Collection.SAISON_TEAMS, {"required": ["shorthand"]})
                answer = await sweep(database, client, today=FIRST_DUE_DAY, now=MAIL_NOW)
                found = await database[Collection.SAISON_TEAMS].find({}, {"kontakte": 1}).sort("_id", 1).to_list(None)
                blocks = [(block["_id"], block["kontakte"] is not None) for block in found]

        assert answer == 1
        assert blocks == [(JUNCTION_OID, True), (SECOND_JUNCTION_OID, True)]
        assert passed_over(caplog) == [("ERROR", Code.DATABASE_FAILED, "Season", SAISON_ID, "contact block", REFUSED_WRITE)]

    async def test_a_reminder_the_mail_cannot_carry(self, mongo_replica_set_url: str, caplog: pytest.LogCaptureFixture):
        """A deadline the mail's facts refuse before any stamp is written, so the row is passed over and nothing taken apart."""

        with caplog.at_level(logging.ERROR, logger=FL_LOGGER_NAME):
            async with on_a_league(mongo_replica_set_url, stores_a_refused_shape=UNREADABLE_DATES) as (database, client):
                seeded = bewerbung(SECOND_OID)
                # Written past the builder, which refuses a deadline its record model does not read.
                unreadable = {seat: {**entry, "deadline": "2126-04-1"} for seat, entry in seeded["confirmations"].items()}
                await database[Collection.BEWERBUNGEN].insert_one({**seeded, "confirmations": unreadable})
                count = await sweep(database, client, now=MAIL_NOW)
                refused = await stored(database, SECOND_OID)
                assert refused is not None
                chased, stamps = await reminded(database), [seat["reminded_at"] for seat in refused["confirmations"].values()]

        assert (chased, count, stamps) == ({REMIND_OID}, 1, [None, None, None])
        assert passed_over(caplog) == [("ERROR", Code.STORED_DATA_INVALID, "Application", str(SECOND_OID), "reminder", f"{REFUSED_DEADLINE}")]

    async def test_a_refused_reminder_stamp(self, mongo_replica_set_url: str, caplog: pytest.LogCaptureFixture):
        """A reminder whose stamp the database refuses chases nobody of its application, and the pass goes on to the next one."""

        async with on_a_league(mongo_replica_set_url, mutates_schema=True, stores_a_refused_shape=NO_TRIKOT) as (database, client):
            invalid = {key: value for key, value in bewerbung(SECOND_OID).items() if key != "trikot"}
            await database[Collection.BEWERBUNGEN].insert_one(invalid)
            await refuse_writes_breaking(database, Collection.BEWERBUNGEN, {"required": ["trikot"]})
            # Inside: the level outside is whatever an earlier test on this worker left.
            with caplog.at_level(logging.INFO, logger=FL_LOGGER_NAME):
                count = await sweep(database, client, now=MAIL_NOW)
            refused = await stored(database, SECOND_OID)
            assert refused is not None
            chased, stamps = await reminded(database), [seat["reminded_at"] for seat in refused["confirmations"].values()]

        # The refused row's mails went with its stamp: nobody is chased whose seat says they were not.
        assert (chased, count, stamps) == ({REMIND_OID}, 1, [None, None, None])
        assert passed_over(caplog) == [("ERROR", Code.DATABASE_FAILED, "Application", str(SECOND_OID), "reminder", REFUSED_WRITE)]

    async def test_a_refused_retention_row_leaves_its_rows_owes_no_notice_and_stops_no_later_clock(self, mongo_replica_set_url: str):
        """No deletion stands without its row, and nobody is told of an erasure that did not happen."""

        async with on_a_league(mongo_replica_set_url, mutates_schema=True) as (database, client):
            await confirm_the_seats(database, DELETE_OID, "stellvertretung")
            await refuse_writes_breaking(
                database, Collection.ACTION_LOG, {"properties": {"action": {"not": {"enum": ["retention.bewerbungen"]}}}}
            )
            answer = await sweep(database, client, now=MAIL_NOW)
            left = [await stored(database, row) is not None for row in (OTHER_SAISON_OID, DECLINED_OID, DELETE_OID)]
            notices, chased = await owed(database, "deletion_notice"), await reminded(database)

        # The older season's decline clock, then this season's and its deadline clock's.
        assert answer == 3
        assert left == [True, True, True]
        assert notices == []
        assert chased == {REMIND_OID}


class TestTheSaisonsWalked:
    async def test_every_saison_is_swept_oldest_first_whatever_its_status(self, mongo_replica_set_url: str):
        """A `future` season holds every open application, so a pass walking the running season alone would erase none of them."""

        async with on_a_league(mongo_replica_set_url, next_status="future") as (database, client):
            await database[Collection.BEWERBUNGEN].insert_one(
                bewerbung(SECOND_OID, saison_id=NEXT_SAISON_ID, status="declined", decision={"made_at": "2126-02-15", "reason": "kein Platz"})
            )
            await sweep(database, client)
            walked, erased = (
                [row["saison_id"] for row in await retention_rows(database) if row["saison_id"] != SAISON_ID],
                [await stored(database, row) is None for row in (OTHER_SAISON_OID, SECOND_OID)],
            )

        assert walked == [OTHER_SAISON_ID, NEXT_SAISON_ID]
        assert erased == [True, True]


def open_spielbestaetigung(team_id: ObjectId) -> dict[str, Any]:
    """One team's open row about a fixture, asked today."""

    spiel = documents.spiel_document(
        spiel_id=ObjectId(),
        saison_id=SAISON_ID,
        spiel_nr=1,
        spieltag_id=ObjectId(),
        date="2126-04-18",
        time="14:00:00",
        team1={"team_id": team_id, "tore": None},
        team2={"team_id": TEAM_OID, "tore": None},
    )

    return documents.spielbestaetigung_document(
        spiel,
        party={"kind": "team", "team_id": team_id},
        deadline="2126-04-11",
        asked_at=TODAY,
    )


class TestTheSaisonRowSeatClock:
    """A season row's seat its person never confirmed: the mail and the page promise it goes on its day."""

    @staticmethod
    async def two_lapsed_seats(database: AsyncDatabase) -> None:
        """One person confirmed as the Trainer and lapsed in the seat beside it, a second lapsed with a reason typed from their seat."""

        links = documents.row_confirmations(hashes=first_hashes("row"), today=MAILED_ON_THE_MARK)
        await database[Collection.SAISON_TEAMS].update_one(
            {"_id": JUNCTION_OID},
            {
                "$set": {
                    "kontakte": {**kontakte(), "trainer": person("Wraxlington", confirmed_at=MAILED_ON_THE_MARK)},
                    "confirmations": {seat: {**entry, "deadline": YESTERDAY} for seat, entry in links.items()},
                }
            },
        )
        spielbestaetigung = {
            **open_spielbestaetigung(TEAM_OID),
            "answer": documents.kontakt_answer_document("stellvertretung", reason="Wir sind auf Klassenfahrt"),
        }
        await database[Collection.SPIELBESTAETIGUNGEN].insert_one(spielbestaetigung)

    async def test_the_first_pass_past_its_day_empties_it_and_leaves_the_confirmed_seat(self, mongo_replica_set_url: str):
        async with on_a_league(mongo_replica_set_url) as (database, client):
            await self.two_lapsed_seats(database)
            await sweep(database, client)
            code = await refused_code(view(database, "row-stellvertretung"))
            spielbestaetigung = await database[Collection.SPIELBESTAETIGUNGEN].find_one({})
            assert spielbestaetigung is not None
            row = await the_row(database, Collection.SAISON_TEAMS, {"_id": JUNCTION_OID})
            deletions = await deletions_of(database, "retention.kontakte")

        assert (row["kontakte"]["ansprechperson"], row["kontakte"]["stellvertretung"]) == (None, None)
        assert (row["confirmations"]["ansprechperson"], row["confirmations"]["stellvertretung"]) == (None, None)
        assert row["kontakte"]["trainer"]["einwilligung"]["confirmed_at"] == MAILED_ON_THE_MARK
        assert row["confirmations"]["trainer"] is not None
        # The two seats emptied, in one row naming nobody.
        assert deletions == [("system", SAISON_ID, 2, None)]
        assert code == Code.LINK_INVALID

        assert spielbestaetigung["answer"]["reason"] is None

    async def test_a_past_saisons_seat_goes_on_its_day_and_a_confirmed_one_stays(self, mongo_replica_set_url: str):
        """The mail's promise holds for a link minted shortly before a rollover: only a confirmed seat is the season's record."""

        async with on_a_league(mongo_replica_set_url, status="past", next_status="active") as (database, client):
            await self.two_lapsed_seats(database)
            await sweep(database, client)
            row, deletions = (
                await the_row(database, Collection.SAISON_TEAMS, {"_id": JUNCTION_OID}),
                await deletions_of(database, "retention.kontakte"),
            )

        assert deletions == [("system", SAISON_ID, 2, None)]
        assert (row["kontakte"]["ansprechperson"], row["kontakte"]["stellvertretung"]) == (None, None)
        assert row["kontakte"]["trainer"]["einwilligung"]["confirmed_at"] == MAILED_ON_THE_MARK


# A club the season replaced: its season row went to the incoming club, so no block clearing names its rows.
REPLACED_TEAM_OID = ObjectId("6890a1b2c3d4e5f6079600f1")


def a_declined_spielbestaetigung(team_id: ObjectId, saison_id: str) -> dict[str, Any]:
    """A team row its Trainer declined with a reason, closed since."""

    spiel = documents.spiel_document(
        spiel_id=ObjectId(),
        saison_id=saison_id,
        spiel_nr=1,
        spieltag_id=ObjectId(),
        date=f"{saison_id}-04-18",
        time="14:00:00",
        team1={"team_id": team_id, "tore": None},
        team2={"team_id": TEAM_OID, "tore": None},
    )
    return documents.spielbestaetigung_document(
        spiel,
        party={"kind": "team", "team_id": team_id},
        asked_at=f"{saison_id}-04-01",
        answer=documents.kontakt_answer_document("trainer", reason="Wir sind auf Klassenfahrt"),
        closed={"reason": "spiel_past"},
    )


class TestTheSpielberichtStripStandsApart:
    async def test_a_strip_failing_holds_back_neither_the_spielbestaetigungen_nor_a_block_and_is_passed_over_under_the_saison(
        self, mongo_replica_set_url: str, caplog: pytest.LogCaptureFixture
    ):
        """A report the installed validator refuses once stripped: the report strip alone meets it, in its own transaction."""

        refused = a_spielbericht(SAISON_ID)
        del refused["bericht"]["sides"]
        declined = a_declined_spielbestaetigung(TEAM_OID, SAISON_ID)

        async with on_a_league(
            mongo_replica_set_url, status="past", next_status="active", mutates_schema=True, stores_a_refused_shape=NO_SIDES
        ) as (database, client):
            await database[Collection.SPIELBERICHTE].insert_one(refused)
            await refuse_writes_breaking(database, Collection.SPIELBERICHTE, {"properties": {"bericht": {"required": ["sides"]}}})
            await database[Collection.SPIELBESTAETIGUNGEN].insert_one(declined)
            with caplog.at_level(logging.ERROR, logger=FL_LOGGER_NAME):
                response = await sweep(database, client, today=FIRST_DUE_DAY)
            junction, spielbestaetigung, spielbericht = (
                await the_row(database, Collection.SAISON_TEAMS, {"_id": JUNCTION_OID}),
                await the_row(database, Collection.SPIELBESTAETIGUNGEN, {"_id": declined["_id"]}),
                await the_row(database, Collection.SPIELBERICHTE, {"_id": refused["_id"]}),
            )

        assert (response, junction["kontakte"]) == (1, None)
        assert spielbestaetigung["answer"]["reason"] is None, "the strip of the Spielbestätigungen fell with the reports'"
        assert spielbericht["bericht"]["remarks"] == refused["bericht"]["remarks"], "the failed strip left a write behind"
        assert [(level, what, row_id, clock) for level, _, what, row_id, clock, _ in passed_over(caplog)] == [
            ("ERROR", "Season", SAISON_ID, "report strip")
        ]


class TestTheSaisonsEndStripsItsSpielbestaetigungen:
    async def test_its_team_rows_keep_the_answer_alone_and_another_saison_keeps_everything(self, mongo_replica_set_url: str):
        """The club's own row, a replaced club's no clearing names, and the next season's row as the control."""

        rows = {
            "own": a_declined_spielbestaetigung(TEAM_OID, SAISON_ID),
            "replaced": a_declined_spielbestaetigung(REPLACED_TEAM_OID, SAISON_ID),
            "next season": a_declined_spielbestaetigung(TEAM_OID, NEXT_SAISON_ID),
        }

        async with on_a_league(mongo_replica_set_url, status="past", next_status="active") as (database, client):
            spielbestaetigungen = database[Collection.SPIELBESTAETIGUNGEN]
            await spielbestaetigungen.insert_many([dict(row) for row in rows.values()])
            await sweep(database, client, today=FIRST_DUE_DAY)
            stored = {name: await the_row(database, Collection.SPIELBESTAETIGUNGEN, row["_id"]) for name, row in rows.items()}
            blocks, deletions = (
                await deletions_of(database, "retention.kontakte"),
                await deletions_of(database, "retention.spielbestaetigungen"),
            )

        # The premise: the pass cleared the season's one block, which is what owes the strip.
        assert blocks == [("system", SAISON_ID, 1, None)]
        # Both rows' reasons, the replaced club's among them.
        assert deletions == [("system", SAISON_ID, 2, None)]
        kept = rows["own"]["answer"]
        stripped = {**kept, "reason": None}
        for name in ("own", "replaced"):
            assert stored[name]["answer"] == stripped, name
        assert stored["next season"]["answer"] == rows["next season"]["answer"]

    async def test_a_saison_with_no_block_left_to_clear_is_stripped_all_the_same(self, mongo_replica_set_url: str):
        """The club entered no contacts, as a replacement's incoming side holds none: no pass clears a block of the season."""

        row = a_declined_spielbestaetigung(TEAM_OID, SAISON_ID)

        async with on_a_league(mongo_replica_set_url, status="past", next_status="active") as (database, client):
            await database[Collection.SAISON_TEAMS].update_one({"_id": JUNCTION_OID}, {"$set": {"kontakte": None, "confirmations": None}})
            await database[Collection.SPIELBESTAETIGUNGEN].insert_one(row)
            response = await sweep(database, client, today=FIRST_DUE_DAY)
            blocks, stripped = (
                await deletions_of(database, "retention.kontakte"),
                await the_row(database, Collection.SPIELBESTAETIGUNGEN, {"_id": row["_id"]}),
            )

        assert (blocks, response) == ([], 0)
        assert stripped["answer"]["reason"] is None

    async def test_a_strip_failing_holds_back_no_block_and_is_passed_over_under_the_saison(
        self, mongo_replica_set_url: str, caplog: pytest.LogCaptureFixture
    ):
        """A replaced club's row the installed validator refuses, which no block clearing writes: the strip alone meets it."""

        refused = {key: value for key, value in a_declined_spielbestaetigung(REPLACED_TEAM_OID, SAISON_ID).items() if key != "deadline"}

        async with on_a_league(
            mongo_replica_set_url, status="past", next_status="active", mutates_schema=True, stores_a_refused_shape=NO_DEADLINE
        ) as (database, client):
            await database[Collection.SPIELBESTAETIGUNGEN].insert_one(refused)
            await refuse_writes_breaking(database, Collection.SPIELBESTAETIGUNGEN, {"required": ["deadline"]})
            with caplog.at_level(logging.ERROR, logger=FL_LOGGER_NAME):
                response = await sweep(database, client, today=FIRST_DUE_DAY)
            junction = await the_row(database, Collection.SAISON_TEAMS, {"_id": JUNCTION_OID})

        assert (response, junction["kontakte"]) == (1, None)
        assert [(level, what, row_id, clock) for level, _, what, row_id, clock, _ in passed_over(caplog)] == [
            ("ERROR", "Season", SAISON_ID, "confirmation strip")
        ]

    async def test_an_administrators_settle_reason_goes_and_their_answer_gains_no_holder(self, mongo_replica_set_url: str):
        settled = {
            **a_declined_spielbestaetigung(TEAM_OID, SAISON_ID),
            "answer": {"kind": "declined", "at": "2126-04-03", "by": {"kind": "admin"}, "vorschlag": None, "reason": "Platz gesperrt"},
        }

        async with on_a_league(mongo_replica_set_url, status="past", next_status="active") as (database, client):
            await database[Collection.SPIELBESTAETIGUNGEN].insert_one(settled)
            await sweep(database, client, today=FIRST_DUE_DAY)
            stripped = await the_row(database, Collection.SPIELBESTAETIGUNGEN, {"_id": settled["_id"]})

        assert stripped["answer"] == {**settled["answer"], "reason": None}

    async def test_a_schiedsrichter_rows_reason_goes_and_its_answer_stays(self, mongo_replica_set_url: str):
        """Settled for the referee with a reason, the next season's twin the control."""

        def schiedsrichter_row(saison_id: str) -> dict[str, Any]:
            return {
                **a_declined_spielbestaetigung(TEAM_OID, saison_id),
                "party": {"kind": "schiedsrichter", "schiedsrichter_id": ObjectId()},
                "answer": {
                    "kind": "agreed",
                    "at": f"{saison_id}-04-03",
                    "by": {"kind": "admin"},
                    "vorschlag": None,
                    "reason": "Telefonisch",
                },
            }

        rows = {"this season": schiedsrichter_row(SAISON_ID), "next season": schiedsrichter_row(NEXT_SAISON_ID)}

        async with on_a_league(mongo_replica_set_url, status="past", next_status="active") as (database, client):
            spielbestaetigungen = database[Collection.SPIELBESTAETIGUNGEN]
            await spielbestaetigungen.insert_many([dict(row) for row in rows.values()])
            await sweep(database, client, today=FIRST_DUE_DAY)
            stored = {name: await the_row(database, Collection.SPIELBESTAETIGUNGEN, row["_id"]) for name, row in rows.items()}

        assert stored["this season"]["answer"] == {**rows["this season"]["answer"], "reason": None}
        assert stored["next season"]["answer"] == rows["next season"]["answer"]


def a_spielbericht(saison_id: str, *, remarks: str | None = "Starker Regen ab der Pause.") -> dict[str, Any]:
    """A report with a named scorer and a caution."""

    return documents.spielbericht_document({"_id": ObjectId(), "saison_id": saison_id}, bericht=documents.bericht_document(remarks=remarks))


class TestTheSaisonsEndStripsItsSpielberichte:
    async def test_the_remarks_go_and_another_saison_keeps_them(self, mongo_replica_set_url: str):
        """The scorers, the cards and the proposed result stay: the record of the match."""

        spielberichte = {
            "this season": a_spielbericht(SAISON_ID),
            # What the strip writes nothing on, so its row counts the one report it changed.
            "this season, no remarks": a_spielbericht(SAISON_ID, remarks=None),
            "next season": a_spielbericht(NEXT_SAISON_ID),
        }

        async with on_a_league(mongo_replica_set_url, status="past", next_status="active") as (database, client):
            berichte = database[Collection.SPIELBERICHTE]
            await berichte.insert_many([dict(spielbericht) for spielbericht in spielberichte.values()])
            response = await sweep(database, client, today=FIRST_DUE_DAY)
            stored = {
                name: (await berichte.find_one({"_id": spielbericht["_id"]}) or {})["bericht"] for name, spielbericht in spielberichte.items()
            }
            strip_rows = await database[Collection.ACTION_LOG].find({"action": "retention.spielberichte"}).to_list(length=None)

        assert response == 0
        # One row for the strip, counting this season's report holding remarks alone, the next season's left standing.
        assert [(row["saison_id"], row["count"]) for row in strip_rows] == [(SAISON_ID, 1)]
        for name in ("this season", "this season, no remarks"):
            kept = spielberichte[name]["bericht"]
            left = stored[name]
            assert left["remarks"] is None, name
            assert (left["scorers"], left["cards"], left["ergebnis_vorschlag"]) == (
                kept["scorers"],
                kept["cards"],
                kept["ergebnis_vorschlag"],
            ), name
        assert (stored["next season"]["remarks"], stored["next season"]["cards"]) == (
            spielberichte["next season"]["bericht"]["remarks"],
            spielberichte["next season"]["bericht"]["cards"],
        )
