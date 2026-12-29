from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any, ClassVar

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.api.bewerbungen.admin_router import get_bewerbung, get_bewerbungen_admin
from app.api.bewerbungen.services import lapses_on, saison_state_of, schule_name, seat_counts_of, with_delivery
from app.api.outbox.schemas import FLOutboxStatus
from app.core.collections import Collection
from app.shared.schemas.bounds import LIST_LIMIT_DEFAULT
from app.shared.schemas.literals import FLKontaktSeat
from tests import documents
from tests.database import a_clean_database
from tests.delivery import a_mail_that_bounced
from tests.documents import confirmed_kenntnisnahme
from tests.handles import wired
from tests.worker import worker_database

SAISON_ID = "2026"

# 20 fixed characters and a four-digit tail, so every id below is a well-formed ObjectId.
BEWERBUNG_ID = "6890a1b2c3d4e5f60793{:04d}"

KONTAKTPERSON = {
    "first_name": "Anke",
    "last_name": "Koerner",
    "email": "a.koerner@example.net",
    "phone": "+49 171 3920000",
    "birth_date": "1984-05-09",
    "einwilligung": confirmed_kenntnisnahme(),
}


def bewerbung_document(
    index: int,
    status: str = "submitted",
    saison_id: str = SAISON_ID,
    *,
    submitted_at: str = "2026-02-01",
    team_id: ObjectId | None = None,
) -> dict[str, Any]:
    """One stored application, its `schule` emptied where a `team_id` names its club, since the two are exclusive."""

    return documents.bewerbung_document(
        ObjectId(BEWERBUNG_ID.format(index)),
        saison_id,
        status,
        kontakte=documents.kontakte_document(trainer=dict(KONTAKTPERSON)),
        submitted_at=submitted_at,
        team_id=team_id,
        schule=None
        if team_id is not None
        else documents.new_schule_document(
            f"Schule {index}", full_name=f"Schule {index} Gesamtschule", schulform="gesamtschule", website_url="https://example.net"
        ),
        trikot={"existing_set": "16 rote Trikots", "wunschfarbe": "rot"},
    )


VIEW_DATABASE = worker_database("fl_bewerbungen_view_test")

VIEW_SAISON = "2027"
PICKED_TEAM = ObjectId("6890a1b2c3d4e5f600009998")
PICKED, ALSO_PICKED, NEW_SCHOOL, DECLINED, ANOTHER_SAISON = 9101, 9102, 9103, 9104, 9105


@asynccontextmanager
async def on_the_view_corpus(mongo_replica_set_url: str) -> AsyncGenerator[AsyncDatabase]:
    """A `future` season with one full group and one with room, a pair naming one club, a new school, a declined row and another season's."""

    async with a_clean_database(mongo_replica_set_url, VIEW_DATABASE, constraints=True) as (_, database):
        rules = documents.rules_document(teams_per_gruppe=2, number_of_gruppen=2)
        await database[Collection.SAISONS].insert_one(documents.saison_document(VIEW_SAISON, "future", rules=rules))
        await database[Collection.TEAMS].insert_one(documents.team_document(PICKED_TEAM, "Adlerhorst", "ADX"))
        await database[Collection.SAISON_TEAMS].insert_many(
            [
                documents.saison_team_document(VIEW_SAISON, ObjectId(), "Fremd", "FRX", gruppe="A", trikot_farbe="blau"),
                documents.saison_team_document(VIEW_SAISON, ObjectId(), "Anders", "ANX", gruppe="A", trikot_farbe=None),
            ]
        )
        await database[Collection.BEWERBUNGEN].insert_many(
            [
                bewerbung_document(PICKED, saison_id=VIEW_SAISON, team_id=PICKED_TEAM),
                bewerbung_document(ALSO_PICKED, saison_id=VIEW_SAISON, team_id=PICKED_TEAM),
                bewerbung_document(NEW_SCHOOL, saison_id=VIEW_SAISON),
                bewerbung_document(DECLINED, "declined", VIEW_SAISON, team_id=PICKED_TEAM),
                # Its seat confirmed as every row here is, so the list's second read must keep it out by its season.
                bewerbung_document(ANOTHER_SAISON),
            ]
        )

        yield database


async def view_list(database: AsyncDatabase) -> Any:
    return await get_bewerbungen_admin(**wired(get_bewerbungen_admin, database), saison_id=VIEW_SAISON)


async def view_one(database: AsyncDatabase, bewerbung_id: ObjectId) -> Any:
    return await get_bewerbung(bewerbung_id=bewerbung_id, **wired(get_bewerbung, database), today="2026-02-02")


@pytest.mark.db
class TestTheReviewPagesRead:
    async def test_it_says_what_the_list_says_of_a_duplicate(self, mongo_replica_set_url: str):
        """A row's one chip can hide the Dublette, so this read is where an administrator deciding on it learns of the collision."""

        async with on_the_view_corpus(mongo_replica_set_url) as database:
            served = await view_list(database)
            listed = {row.id: row.duplicate for row in served.bewerbungen}
            reviewed = {row.id: (await view_one(database, row.id)).duplicate for row in served.bewerbungen}

        assert (
            reviewed
            == listed
            == {ObjectId(BEWERBUNG_ID.format(index)): index in (PICKED, ALSO_PICKED) for index in (PICKED, ALSO_PICKED, NEW_SCHOOL, DECLINED)}
        )

    async def test_a_confirmed_seat_serves_neither_its_birthdate_nor_its_evidence(self, mongo_replica_set_url: str):
        """The age check asks the birthdate once and the evidence answers a dispute: no page of the administration shows either."""

        async with on_the_view_corpus(mongo_replica_set_url) as database:
            trainer = (await view_one(database, ObjectId(BEWERBUNG_ID.format(NEW_SCHOOL)))).model_dump(mode="json")["bewerbung"]["kontakte"][
                "trainer"
            ]

        assert trainer == {
            "first_name": KONTAKTPERSON["first_name"],
            "last_name": KONTAKTPERSON["last_name"],
            "email": KONTAKTPERSON["email"],
            "phone": KONTAKTPERSON["phone"],
            "einwilligung": {
                "scope": KONTAKTPERSON["einwilligung"]["scope"],
                "confirmed_at": KONTAKTPERSON["einwilligung"]["confirmed_at"],
                "media": KONTAKTPERSON["einwilligung"]["media"],
            },
        }


@pytest.mark.db
class TestTheSaisonsListRead:
    """The list page's one read: what its rows and its dialogs need, off one request, and no person's details."""

    async def test_a_row_holds_the_list_and_nobody_s_details(self, mongo_replica_set_url: str):
        """The list shows counts, so an address here is personal data served to a page that never shows it."""

        async with on_the_view_corpus(mongo_replica_set_url) as database:
            answered = await view_list(database)

        assert KONTAKTPERSON["email"] not in answered.model_dump_json()
        assert {row.name for row in answered.bewerbungen} == {"Adlerhorst", f"Schule {NEW_SCHOOL}"}
        assert [row.new_school for row in answered.bewerbungen if row.id == ObjectId(BEWERBUNG_ID.format(NEW_SCHOOL))] == [True]

    async def test_a_row_says_it_holds_a_seat_never_mailed(self, mongo_replica_set_url: str):
        """The sweep erases that application on its day, so the list must say so; a seat an erasure cleared and a decided row ask nothing."""

        def row_id(index: int) -> ObjectId:
            return ObjectId(BEWERBUNG_ID.format(index))

        async with on_the_view_corpus(mongo_replica_set_url) as database:
            for index, update in (
                (PICKED, {"confirmations.stellvertretung.sent_at": None}),
                (NEW_SCHOOL, {"confirmations.trainer": None}),
                (DECLINED, {"confirmations.trainer.sent_at": None}),
            ):
                await database[Collection.BEWERBUNGEN].update_one({"_id": row_id(index)}, {"$set": update})
            served = {row.id: row.unmailed for row in (await view_list(database)).bewerbungen}

        assert served == {row_id(PICKED): True, row_id(ALSO_PICKED): False, row_id(NEW_SCHOOL): False, row_id(DECLINED): False}

    async def test_a_row_says_it_waits_on_a_seat_no_mail_reaches(self, mongo_replica_set_url: str):
        """A mistyped address reads as a person who has not answered; a confirmed, an emptied and a decided row's seat wait on none."""

        async with on_the_view_corpus(mongo_replica_set_url) as database:
            await database[Collection.BEWERBUNGEN].update_many(
                {"saison_id": VIEW_SAISON}, {"$set": {"kontakte.ansprechperson": documents.kontaktperson_document("Berta")}}
            )
            emptied = {"kontakte.ansprechperson": None, "confirmations.ansprechperson.declined_at": "2026-02-02"}
            await database[Collection.BEWERBUNGEN].update_one({"_id": ObjectId(BEWERBUNG_ID.format(NEW_SCHOOL))}, {"$set": emptied})
            bounced: tuple[tuple[int, FLKontaktSeat], ...] = (
                (PICKED, "ansprechperson"),
                (ALSO_PICKED, "trainer"),
                (NEW_SCHOOL, "ansprechperson"),
                (DECLINED, "ansprechperson"),
            )
            for index, seat in bounced:
                await a_mail_that_bounced(
                    database, database.client, bewerbung_id=ObjectId(BEWERBUNG_ID.format(index)), seat=seat, to="berta@example.com"
                )
            served = {row.id: row.undeliverable for row in (await view_list(database)).bewerbungen}

        assert served == {ObjectId(BEWERBUNG_ID.format(index)): index == PICKED for index, _ in bounced}

    async def test_a_flood_past_the_cap_cuts_no_confirmed_row(self, mongo_replica_set_url: str):
        """The queue an anonymous form can flood: served short rather than refused, and with the season's confirmed rows."""

        flood = range(1, LIST_LIMIT_DEFAULT + 2)

        async with on_the_view_corpus(mongo_replica_set_url) as database:
            await database[Collection.BEWERBUNGEN].insert_many(
                [
                    {**bewerbung_document(index, saison_id=VIEW_SAISON, submitted_at="2026-03-01"), "kontakte": documents.kontakte_document()}
                    for index in flood
                ]
            )
            answered = await view_list(database)

        served = [row.id for row in answered.bewerbungen]

        assert ObjectId(BEWERBUNG_ID.format(flood[0])) not in served
        assert served[LIST_LIMIT_DEFAULT:] == [ObjectId(BEWERBUNG_ID.format(index)) for index in (DECLINED, NEW_SCHOOL, ALSO_PICKED, PICKED)]

    async def test_the_offer_marks_the_gruppe_an_acceptance_would_be_refused_on(self, mongo_replica_set_url: str):
        """The dialog's greyed entry and `entry_gruppe_full` read one bound, so a page offers nothing the write refuses."""

        async with on_the_view_corpus(mongo_replica_set_url) as database:
            offer = (await view_list(database)).saison

        assert (offer.status, [(row.gruppe, row.free) for row in offer.gruppen]) == ("future", [("A", 0), ("B", 2)])
        # The boxes the dialog disables, which `trikot_farbe_taken` would refuse: a row holding no colour takes none.
        assert offer.taken == ["blau"]


class TestEachSeatServesWhereItStands:
    """The state the triage's page chips and offers a re-send on: a state served wrong there asks an administrator to chase an answered seat."""

    LIVE: ClassVar[dict[str, Any]] = {"deadline": "2026-04-20", "declined_at": None}

    def read(self, *, status: str = "submitted", **confirmations: Any) -> dict[str, Any]:
        row = {
            "_id": "bewerbung",
            "status": status,
            "kontakte": {
                "trainer": documents.kontaktperson_document("Anke", confirmed_at="2026-04-02"),
                "ansprechperson": documents.kontaktperson_document("Berta"),
                "stellvertretung": None,
                "trainer_is_also": None,
            },
            "confirmations": {"trainer": self.LIVE, "ansprechperson": self.LIVE, "stellvertretung": None, **confirmations},
        }

        return with_delivery(row, {}, today="2026-04-10")["confirmations"]

    def test_a_stamp_a_decline_and_a_running_link_each_read_as_their_link_does(self):
        served = self.read(stellvertretung={"deadline": "2026-04-20", "declined_at": "2026-04-05"})

        assert [served[seat]["state"] for seat in ("trainer", "ansprechperson", "stellvertretung")] == ["confirmed", "valid", "declined"]

    def test_a_link_past_its_day_is_spent(self):
        assert self.read(ansprechperson={"deadline": "2026-04-09", "declined_at": None})["ansprechperson"]["state"] == "expired"

    def test_a_decision_spends_an_unanswered_link_whatever_its_day(self):
        assert self.read(status="declined")["ansprechperson"]["state"] == "expired"

    def test_a_saison_row_s_confirmed_seat_reads_confirmed_and_offers_its_link_no_press(self):
        """Read off anything but the row's block, its link asks a person who answered to confirm again."""

        row = {
            "kontakte": {"trainer": documents.kontaktperson_document("Anke", confirmed_at="2026-04-02")},
            "confirmations": {"trainer": self.LIVE},
        }

        assert saison_state_of(row=row, seat="trainer", today="2026-04-10", saison_status="active") == "confirmed"


class TestTheDayTheApplicationLapses:
    """The day the page names as the application's last, as the deletion pass reads it: a later day would let it go unforeseen."""

    CONFIRMED = documents.kontaktperson_document("Anke", confirmed_at="2026-04-02")
    WAITING = documents.kontaktperson_document("Berta")

    def day(self, kontakte: dict[str, Any], confirmations: dict[str, Any], status: str = "submitted") -> str | None:
        return lapses_on(status=status, kontakte=kontakte, confirmations=confirmations)

    def test_the_earlier_waiting_signatory_ends_it_whatever_a_re_send_gave_the_other_and_never_the_trainer(self):
        kontakte = {"trainer": self.WAITING, "ansprechperson": self.WAITING, "stellvertretung": self.WAITING}
        confirmations = {
            "trainer": {"deadline": "2026-04-01"},
            "ansprechperson": {"deadline": "2026-04-20"},
            "stellvertretung": {"deadline": "2026-04-06"},
        }

        assert self.day(kontakte, confirmations) == "2026-04-06"

    def test_an_erased_signatory_ends_it_on_the_day_the_other_holds(self):
        kontakte = {"trainer": self.CONFIRMED, "ansprechperson": None, "stellvertretung": self.CONFIRMED}
        confirmations = {"trainer": {"deadline": "2026-04-20"}, "ansprechperson": None, "stellvertretung": {"deadline": "2026-04-13"}}

        assert self.day(kontakte, confirmations) == "2026-04-13"

    def test_a_decided_application_or_one_waiting_on_no_seat_names_none(self):
        kontakte = {"trainer": self.CONFIRMED, "ansprechperson": self.CONFIRMED, "stellvertretung": self.WAITING}
        confirmations = {seat: {"deadline": "2026-04-06"} for seat in ("trainer", "ansprechperson", "stellvertretung")}

        assert self.day(kontakte, confirmations, status="accepted") is None
        assert self.day({**kontakte, "stellvertretung": self.CONFIRMED}, confirmations) is None


class TestTheSeatsConfirmed:
    """How far a pending application stands from the league's decision."""

    def test_a_seat_counts_once_its_person_confirmed_it(self):
        confirmed, waiting = documents.kontaktperson_document("Anke", confirmed_at="2026-04-02"), documents.kontaktperson_document("Berta")
        kontakte = {"trainer": confirmed, "ansprechperson": waiting, "stellvertretung": confirmed, "trainer_is_also": None}

        assert seat_counts_of(kontakte=kontakte, confirmations=None) == {"seats_confirmed": 2, "seats_asked": 3}

    def test_an_emptied_trainer_is_asked_no_more_and_an_acceptance_keeps_the_count(self):
        """Counted as asked, the Trainer nobody can confirm would hold the application back for good."""

        confirmed = documents.kontaktperson_document("Anke", confirmed_at="2026-04-02")
        signed = {"confirmed_on": "2026-04-02"}

        assert seat_counts_of(kontakte={"ansprechperson": confirmed, "stellvertretung": confirmed, "trainer": None}, confirmations=None) == {
            "seats_confirmed": 2,
            "seats_asked": 2,
        }
        assert seat_counts_of(
            kontakte=dict.fromkeys(("trainer", "ansprechperson", "stellvertretung")),
            confirmations={"trainer": None, "ansprechperson": signed, "stellvertretung": signed},
        ) == {"seats_confirmed": 2, "seats_asked": 2}


class TestTheSchoolEachReadNames:
    """The page, the list row and the action log's label name an application's school by one rule."""

    def test_the_school_is_the_submitted_name_or_the_picked_teams(self):
        assert schule_name(bewerbung_raw={"schule": {"team_name": "Zorbanax"}, "team_id": None}, team_names={}) == "Zorbanax"
        assert schule_name(bewerbung_raw={"schule": None, "team_id": "club-1"}, team_names={"club-1": "Adler"}) == "Adler"
        assert schule_name(bewerbung_raw={"schule": None, "team_id": "club-9"}, team_names={}) == ""


class TestEachSeatReadsItsLastMail:
    """The join the reads serve `delivery` by: one person is sent one mail for two seats, read by the seat it mirrors."""

    def test_a_trainer_who_is_another_seats_person_reads_that_seats_mail_and_an_emptied_seat_reads_none(self):
        """Served wrong, the bounce chip goes, the administrator's one sign that nobody was reached."""

        sent = FLOutboxStatus(state="sent", delivery=None)
        abandoned = FLOutboxStatus(state="abandoned", delivery=None)
        row = {
            "_id": "bewerbung",
            "kontakte": {"trainer_is_also": "ansprechperson"},
            "confirmations": {
                "trainer": {"sent_at": "2026-04-01"},
                "ansprechperson": {"sent_at": "2026-04-01"},
                "stellvertretung": None,
            },
        }

        served = with_delivery(row, {("bewerbung", "ansprechperson"): sent, ("bewerbung", "trainer"): abandoned}, today="2026-03-01")

        assert served["confirmations"]["trainer"]["delivery"] == served["confirmations"]["ansprechperson"]["delivery"] == sent
        assert served["confirmations"]["stellvertretung"] is None
