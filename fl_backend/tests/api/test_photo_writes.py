"""The uploads carried out: what refuses one, and what stands in the store after it."""

from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from io import BytesIO
from typing import Any

import pytest
from bson import ObjectId
from httpx2 import AsyncClient
from PIL import Image
from pymongo.asynchronous.database import AsyncDatabase

from app.core.codes import Code
from app.core.collections import Collection
from tests import documents
from tests.acts import acts_of
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_KEY
from tests.database import a_clean_database
from tests.session_headers import StampedHeaders
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_photo_writes_test")

SAISON = "2126"
TEAM = ObjectId("6890a1b2c3d4e5f607530001")
SPIELER = ObjectId("6890a1b2c3d4e5f607530002")

PERSON = "pia.person@example.com"
PERSON_AUTH = StampedHeaders(PERSON, ADMIN_KEY, lane="person")


def a_jpeg() -> bytes:
    out = BytesIO()
    Image.new("RGB", (400, 300)).save(out, "JPEG")

    return out.getvalue()


@asynccontextmanager
async def served(url: str) -> AsyncGenerator[tuple[AsyncDatabase, AsyncClient]]:
    """The app over an emptied database."""

    async with a_clean_database(url, DATABASE_NAME) as (_, database), app_client(url, app=app_under_test(DATABASE_NAME)) as http:
        yield database, http


async def send(http: AsyncClient, method: str, path: str, headers: Mapping[str, str]) -> tuple[int, str | None]:
    """One upload's or removal's status, and its refusal's code."""

    response = await http.request(method, path, headers=dict(headers), content=None if method == "DELETE" else a_jpeg())

    return response.status_code, response.json()["error_code"] if response.content else None


async def test_a_logo_is_its_teams_contact_seats_to_change_alone(mongo_replica_set_url: str):
    """Without the seat's check any signed-in person would put a picture of theirs on the site as any club's logo."""

    stranger = StampedHeaders("fremd@example.com", ADMIN_KEY, lane="person")
    path = f"/api/photos/teams/{TEAM}/saisons/{SAISON}"

    async with served(mongo_replica_set_url) as (database, http):
        pictures = database[Collection.PICTURES]
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON, "active"))
        trainer = documents.kontaktperson_document("Pia", confirmed_at="2126-01-12", email=PERSON)
        await database[Collection.SAISON_TEAMS].insert_one(
            documents.saison_team_document(SAISON, TEAM, "Lessing", "LEX", kontakte=documents.kontakte_document(trainer=trainer))
        )
        # Kept by the replacement, or an uploader ends a report nobody has read by sending the same picture again.
        reports = [documents.report_document()]
        await pictures.insert_one(documents.picture_document("team", TEAM, reports=reports))

        refusals = [await send(http, method, path, stranger) for method in ("PUT", "DELETE")]
        replaced = await send(http, "PUT", path, PERSON_AUTH)
        standing = await pictures.find().to_list()
        removed = await send(http, "DELETE", path, PERSON_AUTH)
        left = await pictures.count_documents({})
        acts = await acts_of(database)

    assert refusals == [(403, Code.ROLE_NOT_HELD)] * 2
    assert (replaced, len(standing), standing[0]["image"] != b"image", standing[0]["reports"]) == ((204, None), 1, True, reports)
    assert (removed, left) == ((204, None), 0)
    assert acts == [("team.logo_changed", "kontakt", "Lessing", TEAM), ("team.logo_removed", "kontakt", "Lessing", TEAM)]


@pytest.mark.parametrize(
    ("choices", "answer", "stored"),
    [
        pytest.param({"media": True}, (204, None), 1, id="both given"),
        pytest.param({"media": False}, (409, Code.CHOICES_STALE), 0, id="media withheld"),
        pytest.param({"media": True, "scope": "internal"}, (409, Code.CHOICES_STALE), 0, id="the name withheld"),
    ],
)
async def test_an_own_photo_is_stored_on_both_consents_alone(
    mongo_replica_set_url: str, choices: Mapping[str, Any], answer: tuple[int, str | None], stored: int
):
    """A photo taken without one would be kept though nobody may be shown it."""

    einwilligung = documents.own_einwilligung_document(text_versions=documents.SPIELER_TEXT_VERSIONS, confirmed_at="2126-01-10", **choices)

    async with served(mongo_replica_set_url) as (database, http):
        await database[Collection.SPIELER].insert_one(
            documents.spieler_document(SPIELER, "Pia", "Person", email=PERSON, einwilligung=einwilligung)
        )
        answered = await send(http, "PUT", "/api/photos/self", PERSON_AUTH)
        count = await database[Collection.PICTURES].count_documents({"kind": "spieler", "owner_id": SPIELER})

    assert (answered, count) == (answer, stored)
