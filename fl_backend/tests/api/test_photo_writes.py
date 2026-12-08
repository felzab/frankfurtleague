"""The uploads carried out: what refuses one, and what stands in the store after it."""

from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from io import BytesIO

import pytest
from bson import ObjectId
from httpx2 import AsyncClient
from PIL import Image
from pymongo.asynchronous.database import AsyncDatabase

from app.api.photos.crud import SPIEL_PHOTOS_MAX
from app.core.codes import Code
from app.core.collections import Collection
from tests import documents
from tests.acts import acts_of
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_AUTH, ADMIN_KEY, grants_for_the_suite
from tests.database import a_clean_database
from tests.session_headers import StampedHeaders
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_photo_writes_test")

SAISON = "2126"
TEAM = ObjectId("6890a1b2c3d4e5f607530001")
SPIELER = ObjectId("6890a1b2c3d4e5f607530002")
SPIEL = ObjectId("6890a1b2c3d4e5f607530003")

PERSON = "pia.person@example.com"
PERSON_AUTH = StampedHeaders(PERSON, ADMIN_KEY, lane="person")


def a_jpeg() -> bytes:
    out = BytesIO()
    Image.new("RGB", (400, 300)).save(out, "JPEG")

    return out.getvalue()


@asynccontextmanager
async def served(url: str) -> AsyncGenerator[tuple[AsyncDatabase, AsyncClient]]:
    """The app over an emptied database holding the suite's administrators."""

    async with a_clean_database(url, DATABASE_NAME) as (_, database), app_client(url, app=app_under_test(DATABASE_NAME)) as http:
        await database[Collection.GRANTS].insert_many(grants_for_the_suite())
        yield database, http


async def send(http: AsyncClient, method: str, path: str, headers: Mapping[str, str]) -> tuple[int, str | None]:
    """One upload's or removal's status, and its refusal's code."""

    response = await http.request(method, path, headers=dict(headers), content=None if method == "DELETE" else a_jpeg())

    return response.status_code, response.json()["error_code"] if response.content else None


async def test_a_reported_logo_is_not_replaced_and_its_team_may_still_remove_it(mongo_replica_set_url: str):
    """A replacement would take the picture away before anybody judged the report; a photo and a logo share the write."""

    path = f"/api/photos/teams/{TEAM}/saisons/{SAISON}"

    async with served(mongo_replica_set_url) as (database, http):
        pictures = database[Collection.PICTURES]
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON, "active"))
        trainer = documents.kontaktperson_document("Pia", confirmed_at="2126-01-12", email=PERSON)
        await database[Collection.SAISON_TEAMS].insert_one(
            documents.saison_team_document(SAISON, TEAM, "Lessing", "LEX", kontakte=documents.kontakte_document(trainer=trainer))
        )
        await pictures.insert_one(documents.picture_document("team", TEAM))

        # The premise: the same press replaces a logo nobody reported.
        replaced = await send(http, "PUT", path, PERSON_AUTH)
        standing = await pictures.find().to_list()
        await pictures.update_one({"owner_id": TEAM}, {"$set": {"report": documents.report_document()}})
        refused = await send(http, "PUT", path, PERSON_AUTH)
        reported = await pictures.distinct("_id")
        removed = await send(http, "DELETE", path, PERSON_AUTH)
        left = await pictures.count_documents({})
        acts = await acts_of(database)

    assert (replaced, len(standing), standing[0]["image"] != b"image") == ((204, None), 1, True)
    assert (refused, reported) == ((409, Code.PHOTO_REPORTED), [standing[0]["_id"]])
    assert (removed, left) == ((204, None), 0)
    assert acts == [("team.logo_changed", "kontakt", "Lessing", TEAM)] * 2


@pytest.mark.parametrize(
    ("media", "answer", "stored"),
    [pytest.param(True, (204, None), 1, id="given"), pytest.param(False, (409, Code.CHOICES_STALE), 0, id="not given")],
)
async def test_an_own_photo_is_stored_on_the_media_consent_alone(
    mongo_replica_set_url: str, media: bool, answer: tuple[int, str | None], stored: int
):
    einwilligung = documents.own_einwilligung_document(text_versions=documents.SPIELER_TEXT_VERSIONS, confirmed_at="2126-01-10", media=media)

    async with served(mongo_replica_set_url) as (database, http):
        await database[Collection.SPIELER].insert_one(
            documents.spieler_document(SPIELER, "Pia", "Person", email=PERSON, einwilligung=einwilligung)
        )
        answered = await send(http, "PUT", "/api/photos/own", PERSON_AUTH)
        count = await database[Collection.PICTURES].count_documents({"kind": "spieler", "owner_id": SPIELER})

    assert (answered, count) == (answer, stored)


async def test_the_picture_past_a_matchs_most_is_refused_with_the_bound(mongo_replica_set_url: str):
    path = f"/api/photos/spiele/{SPIEL}"

    async with served(mongo_replica_set_url) as (database, http):
        pictures = database[Collection.PICTURES]
        await database[Collection.SPIELE].insert_one(
            documents.spiel_document(spiel_id=SPIEL, saison_id=SAISON, spiel_nr=1, spieltag_id=ObjectId())
        )
        await pictures.insert_many([documents.picture_document("spiel", SPIEL, saison_id=SAISON) for _ in range(SPIEL_PHOTOS_MAX - 1)])

        last = await send(http, "POST", path, ADMIN_AUTH)
        past = await http.post(path, headers=dict(ADMIN_AUTH), content=a_jpeg())
        count = await pictures.count_documents({"owner_id": SPIEL, "saison_id": SAISON})
        spiel = await database[Collection.SPIELE].find_one({"_id": SPIEL})
        photo_id = (await pictures.find_one() or {})["_id"]
        removed = await http.post(f"/api/photos/{photo_id}/remove", headers=dict(ADMIN_AUTH), json={"reason": "other"})
        acts = await acts_of(database)

    assert (last, past.status_code, count) == ((204, None), 409, 30)
    assert past.json()["error_code"] == Code.SPIEL_PHOTOS_FULL
    assert [(field["path"], field["ctx"]) for field in past.json()["fields"]] == [(["spiel_id"], {"max": 30})]
    # An upload moves nothing the match's form saves, so it makes no open editor stale.
    assert spiel is not None and spiel["version"] == 0
    assert removed.status_code == 204
    assert [(action, record_id) for action, _, _, record_id in acts] == [("spiel.photo_added", SPIEL), ("spiel.photo_removed", SPIEL)]
