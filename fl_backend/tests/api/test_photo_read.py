"""The photos everyone may see, judged where Mongo evaluates the rule, and the 304 a withheld photo is never answered with."""

from collections.abc import AsyncIterator, Mapping
from typing import Any, Final, NamedTuple

import pytest
from bson import ObjectId
from httpx2 import Response
from pymongo.asynchronous.database import AsyncDatabase

from app.core.collections import Collection
from tests import documents
from tests.app_client import app_client, app_under_test
from tests.config import BASE_AUTH
from tests.database import held_corpus
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_photo_read_test")


def consent(**fields: Any) -> dict[str, Any]:
    """A pupil's record publishing their name and granting the media consent, unless `fields` says otherwise."""

    return documents.own_einwilligung_document(
        text_version=documents.SPIELER_TEXT_VERSION, confirmed_at="2026-01-20", **{"website_media": True, **fields}
    )


class PhotoCase(NamedTuple):
    case: str
    einwilligung: Mapping[str, Any]
    shown: bool


SHOWN: Final = PhotoCase("both consents", consent(), True)
WITHHELD: Final = PhotoCase("the name withheld", consent(website_name=False), False)

CASES: Final = (SHOWN, WITHHELD, PhotoCase("media false", consent(website_media=False), False))


def photo_id_of(case: PhotoCase) -> ObjectId:
    return ObjectId(f"6890a1b2c3d4e5f6075100{CASES.index(case):02d}")


def owner_id_of(case: PhotoCase) -> ObjectId:
    return ObjectId(f"6890a1b2c3d4e5f6075200{CASES.index(case):02d}")


@pytest.fixture(scope="module")
async def seeded_url(mongo_replica_set_url: str) -> AsyncIterator[str]:
    async def seed(database: AsyncDatabase) -> None:
        await database[Collection.PICTURES].insert_many(
            [documents.picture_document("spieler", owner_id_of(case), _id=photo_id_of(case)) for case in CASES]
        )
        await database[Collection.SPIELER].insert_many(
            [documents.spieler_document(owner_id_of(case), "Maxim", "Müller", einwilligung=case.einwilligung) for case in CASES]
        )

    async with held_corpus(mongo_replica_set_url, DATABASE_NAME, seed):
        yield mongo_replica_set_url


async def read(url: str, case: PhotoCase, **headers: str) -> Response:
    async with app_client(url, app=app_under_test(DATABASE_NAME)) as http:
        return await http.get(f"/api/photos/{photo_id_of(case)}", headers={**BASE_AUTH, **headers})


@pytest.mark.parametrize("case", CASES, ids=[case.case for case in CASES])
async def test_the_public_read_answers_the_table(seeded_url: str, case: PhotoCase):
    response = await read(seeded_url, case)

    if case.shown:
        assert (response.status_code, response.headers["content-type"], response.content) == (200, "image/jpeg", b"image")
    else:
        assert response.status_code == 404, response.content


@pytest.mark.parametrize(("case", "status"), [pytest.param(SHOWN, 304, id="shown"), pytest.param(WITHHELD, 404, id="withheld since")])
async def test_a_photo_the_caller_holds_is_not_sent_again_while_it_shows(seeded_url: str, case: PhotoCase, status: int):
    """The second arm is a browser holding a photo since withheld, which a 304 or a lifetime of its own would go on showing."""

    etag = (await read(seeded_url, SHOWN)).headers["etag"].replace(str(photo_id_of(SHOWN)), str(photo_id_of(case)))

    response = await read(seeded_url, case, **{"If-None-Match": etag})

    assert response.status_code == status
    if status == 304:
        assert response.headers["cache-control"] == "private, no-cache"
