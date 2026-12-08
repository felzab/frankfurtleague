"""A report from its post to its decision: who is mailed, what the Protokoll and the journal keep, and whose removals count."""

import logging
from collections import Counter
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any

import pytest
from bson import ObjectId
from httpx2 import AsyncClient
from pymongo.asynchronous.database import AsyncDatabase

from app.core.collections import Collection
from tests import documents
from tests.acts import acts_of, journal_records
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_AUTH, ADMIN_KEY, ADMINISTRATORS, BASE_AUTH, grants_for_the_suite
from tests.database import a_clean_database
from tests.session_headers import StampedHeaders
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_photo_reports_test")

SAISON = "2126"
PAST_SAISON = "2125"
TEAM = ObjectId("6890a1b2c3d4e5f607540001")
SPIELER = ObjectId("6890a1b2c3d4e5f607540002")
SPIEL = ObjectId("6890a1b2c3d4e5f607540003")
PHOTO = ObjectId("6890a1b2c3d4e5f607540004")

PERSON = "pia.person@example.com"
TRAINER = "tom.trainer@example.com"
REPORTER = "rita@example.com"
SECOND = "second@example.com"


@asynccontextmanager
async def served(url: str) -> AsyncGenerator[tuple[AsyncDatabase, AsyncClient]]:
    """The app over a pupil, a match and a club with a confirmed seat, an unconfirmed one and a past season's."""

    def entered(saison_id: str, **seats: Any) -> dict[str, Any]:
        return documents.saison_team_document(saison_id, TEAM, "Lessing", "LEX", kontakte=documents.kontakte_document(**seats))

    def seated(email: str, *, confirmed_at: str | None = "2125-01-12") -> dict[str, Any]:
        return documents.kontaktperson_document("Tom", confirmed_at=confirmed_at, email=email)

    async with a_clean_database(url, DATABASE_NAME) as (_, database), app_client(url, app=app_under_test(DATABASE_NAME)) as http:
        await database[Collection.GRANTS].insert_many(grants_for_the_suite())
        await database[Collection.SAISONS].insert_many(
            [documents.saison_document(PAST_SAISON, "past"), documents.saison_document(SAISON, "active")]
        )
        await database[Collection.TEAMS].insert_one(documents.team_document(TEAM, "Lessing", "LEX"))
        await database[Collection.SAISON_TEAMS].insert_many(
            [
                entered(PAST_SAISON, trainer=seated("former@example.com")),
                entered(SAISON, trainer=seated(TRAINER), stellvertretung=seated("unconfirmed@example.com", confirmed_at=None)),
            ]
        )
        await database[Collection.SPIELER].insert_one(documents.spieler_document(SPIELER, "Pia", "Person", email=PERSON))
        await database[Collection.SPIELE].insert_one(
            documents.spiel_document(spiel_id=SPIEL, saison_id=SAISON, spiel_nr=1, spieltag_id=ObjectId())
        )
        yield database, http


async def mails_of(database: AsyncDatabase) -> Counter[tuple[str, str, str]]:
    """Every owed mail as its recipient, its kind and the facts telling it from the kind's others."""

    rows = await database[Collection.OUTBOX].find().to_list()

    return Counter((row["to"], row["kind"], ", ".join(value for key, value in row["data"].items() if key != "kind")) for row in rows)


async def test_every_report_is_kept_and_the_first_alone_tells_the_owner(mongo_replica_set_url: str):
    """A report thrown away answers its sender „Gemeldet“ and reaches nobody, and one address mailed at each press floods a stranger."""

    async with served(mongo_replica_set_url) as (database, http):
        await database[Collection.PICTURES].insert_one(documents.picture_document("spiel", SPIEL, saison_id=SAISON, _id=PHOTO))

        answers: list[int] = []
        for email, reason in ((REPORTER, "person"), (SECOND, "sexual"), ("rita+2@example.com", "other"), (None, "other"), (None, "abuse")):
            body = {"reason": reason, "note": None, "email": email}
            answers.append((await http.post(f"/api/photos/{PHOTO}/report", headers=dict(BASE_AUTH), json=body)).status_code)
        mails = await mails_of(database)
        listed = (await http.get("/api/photos/reports", headers=dict(ADMIN_AUTH))).json()["reports"]
        reports = (await http.get(f"/api/photos/{PHOTO}/report", headers=dict(ADMIN_AUTH))).json()["reports"]

        await http.post(f"/api/photos/{PHOTO}/report/decline", headers=dict(ADMIN_AUTH), json={"newest": reports[-1]["received_at"]})
        await http.post(f"/api/photos/{PHOTO}/report", headers=dict(BASE_AUTH), json={"reason": "abuse", "note": None, "email": None})
        # Told again, since a picture kept may be reported anew.
        told = await database[Collection.OUTBOX].count_documents({"kind": "report_notice"})

    assert answers == [204] * 5
    assert mails == Counter(
        [
            (REPORTER, "report", "received"),
            (SECOND, "report", "received"),
            (ADMINISTRATORS[0], "report_notice", "person"),
        ]
    )
    assert ([row["photo_id"] for row in listed], told) == ([str(PHOTO)], 2)
    assert [(report["email"], report["reason"]) for report in reports] == [
        (REPORTER, "person"),
        (SECOND, "sexual"),
        (None, "other"),
        (None, "abuse"),
    ]


async def test_a_mailbox_on_three_open_reports_is_sent_no_fourth_receipt(mongo_replica_set_url: str):
    """One address typed on every picture of a match would fill a stranger's mailbox."""

    async with served(mongo_replica_set_url) as (database, http):
        pictures = [documents.picture_document("spiel", SPIEL, saison_id=SAISON) for _ in range(4)]
        await database[Collection.PICTURES].insert_many(pictures)

        for picture in pictures:
            body = {"reason": "other", "note": None, "email": REPORTER}
            await http.post(f"/api/photos/{picture['_id']}/report", headers=dict(BASE_AUTH), json=body)
        stored = await database[Collection.PICTURES].find().to_list()
        receipts = await database[Collection.OUTBOX].count_documents({"to": REPORTER})

    # The fourth keeps its address, which its decision still answers.
    assert Counter(report["email"] for picture in stored for report in picture["reports"]) == {REPORTER: 4}
    assert receipts == 3


@pytest.mark.parametrize(
    ("kind", "owner_id", "recipient", "removed"),
    [
        pytest.param("spieler", SPIELER, PERSON, "photo", id="a photo tells its pupil"),
        pytest.param("team", TEAM, TRAINER, "logo", id="a logo tells the running season's confirmed seats alone"),
    ],
)
async def test_a_decision_is_recorded_and_tells_whom_it_concerns(
    mongo_replica_set_url: str, caplog: pytest.LogCaptureFixture, kind: str, owner_id: ObjectId, recipient: str, removed: str
):
    """A decision that lost a mail, its act or its journal line would show on no page."""

    # Of one moment, whose mails a key by the moment alone would refuse together.
    reports = [documents.report_document(email=email) for email in (REPORTER, SECOND)]

    async with served(mongo_replica_set_url) as (database, http):
        pictures = database[Collection.PICTURES]
        await pictures.insert_one(documents.picture_document(kind, owner_id, _id=PHOTO, reports=reports))

        later = documents.report_document(email="later@example.com", received_at=datetime(2026, 3, 15, 21, tzinfo=UTC))
        await pictures.update_one({"_id": PHOTO}, {"$push": {"reports": later}})
        shown = {"newest": reports[-1]["received_at"].isoformat()}
        declined = await http.post(f"/api/photos/{PHOTO}/report/decline", headers=dict(ADMIN_AUTH), json=shown)
        # The one that arrived once the page was read, which nobody judged.
        unread = await pictures.count_documents({"_id": PHOTO, "reports": [later]})
        kept = await mails_of(database)

        await pictures.update_one({"_id": PHOTO}, {"$set": {"reports": reports}})
        with caplog.at_level(logging.INFO):
            decided = await http.post(f"/api/photos/{PHOTO}/remove", headers=dict(ADMIN_AUTH), json={"reason": "sexual"})
        left = await pictures.count_documents({})
        mails = await mails_of(database)
        acts = [(action, record_id) for action, _, _, record_id in await acts_of(database)]

    assert (declined.status_code, unread, kept) == (204, 1, Counter([(REPORTER, "report", "kept"), (SECOND, "report", "kept")]))
    assert (decided.status_code, left) == (204, 0)
    assert mails - kept == Counter(
        [(REPORTER, "report", "removed"), (SECOND, "report", "removed"), (recipient, "picture_removed", f"{removed}, sexual")]
    )
    assert acts == [("report.declined", owner_id), (f"report.{removed}_removed", owner_id)]
    assert [(vars(line)["act"], vars(line)["records"]) for line in journal_records(caplog)] == [("removal", [f"pictures/{PHOTO}"])]


async def test_a_persons_count_holds_the_administrations_removals_of_their_photos_alone(
    mongo_replica_set_url: str, caplog: pytest.LogCaptureFixture
):
    """A wrong figure beside „Sperre eintragen“ would bar a person over removals that were never theirs to answer for."""

    async with served(mongo_replica_set_url) as (database, http):

        async def uploaded(kind: str, owner_id: ObjectId, **fields: Any) -> ObjectId:
            picture = documents.picture_document(kind, owner_id, saison_id=SAISON if kind == "spiel" else None, **fields)
            await database[Collection.PICTURES].insert_one(picture)
            return picture["_id"]

        async def remove(photo_id: ObjectId) -> int:
            return (await http.post(f"/api/photos/{photo_id}/remove", headers=dict(ADMIN_AUTH), json={"reason": "other"})).status_code

        counted = [await remove(await uploaded("spieler", SPIELER))]
        counted.append(await remove(await uploaded("spieler", SPIELER, reports=[documents.report_document()])))

        uncounted = [await remove(await uploaded("spiel", SPIEL, reports=[documents.report_document()]))]
        own = await uploaded("spieler", SPIELER, reports=[documents.report_document()])
        with caplog.at_level(logging.INFO):
            response = await http.delete("/api/photos/self", headers=dict(StampedHeaders(PERSON, ADMIN_KEY, lane="person")))
        uncounted.append(response.status_code)

        standing = await uploaded("spieler", SPIELER, reports=[documents.report_document()])
        served_report = await http.get(f"/api/photos/{standing}/report", headers=dict(ADMIN_AUTH))
        actions = [action for action, *_ in await acts_of(database)]

    assert (counted, uncounted) == ([204, 204], [204, 204])
    assert served_report.json()["person"] == {"email": PERSON, "removed_count": 2}
    # The match picture's removal is an act of the same name, so the count tells the two apart by the record alone.
    assert actions == ["spieler.photo_removed", "report.photo_removed", "report.photo_removed"]
    # The own removal's line too, since a restore would show the photo its person took away.
    assert [vars(line)["records"] for line in journal_records(caplog)] == [[f"pictures/{own}"]]
