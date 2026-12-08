"""The pictures everyone may see, judged where Mongo evaluates the rule, and the 304 a hidden picture is never answered with."""

from collections.abc import AsyncIterator, Mapping
from typing import Any, Final, NamedTuple

import pytest
from bson import ObjectId
from httpx2 import Response
from pymongo.asynchronous.database import AsyncDatabase

from app.core.collections import Collection
from tests import documents
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_KEY, BASE_AUTH
from tests.database import held_corpus
from tests.session_headers import StampedHeaders
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_photo_read_test")

SAISON = "2026"


def consent(**fields: Any) -> dict[str, Any]:
    """A pupil's record publishing their name and granting the media consent, unless `fields` says otherwise."""

    return documents.own_einwilligung_document(
        text_versions=documents.SPIELER_TEXT_VERSIONS, confirmed_at="2026-01-20", **{"media": True, **fields}
    )


class PictureCase(NamedTuple):
    case: str
    kind: str
    # The pupil's record beside a photo, `None` for the two kinds no person's record decides.
    einwilligung: Mapping[str, Any] | None
    report: Mapping[str, Any] | None
    shown: bool


SHOWN: Final = PictureCase("a photo", "spieler", consent(), None, True)
REPORTED: Final = PictureCase("a photo, reported", "spieler", consent(), documents.report_document(), False)

CASES: Final = (
    SHOWN,
    REPORTED,
    PictureCase("a photo, the name withheld", "spieler", consent(scope="internal"), None, False),
    PictureCase("a photo, media false", "spieler", consent(media=False), None, False),
    PictureCase("a photo, its pupil gone", "spieler", None, None, False),
    PictureCase("a logo", "team", None, None, True),
    PictureCase("a logo, reported", "team", None, documents.report_document(), False),
    PictureCase("a match picture", "spiel", None, None, True),
    PictureCase("a match picture, reported", "spiel", None, documents.report_document(), False),
)


def photo_id_of(case: PictureCase) -> ObjectId:
    return ObjectId(f"6890a1b2c3d4e5f6075100{CASES.index(case):02d}")


def owner_id_of(case: PictureCase) -> ObjectId:
    return ObjectId(f"6890a1b2c3d4e5f6075200{CASES.index(case):02d}")


@pytest.fixture(scope="module")
async def seeded_url(mongo_replica_set_url: str) -> AsyncIterator[str]:
    async def seed(database: AsyncDatabase) -> None:
        await database[Collection.PICTURES].insert_many(
            [
                documents.picture_document(
                    case.kind,
                    owner_id_of(case),
                    saison_id=SAISON if case.kind == "spiel" else None,
                    _id=photo_id_of(case),
                    report=case.report,
                )
                for case in CASES
            ]
        )
        await database[Collection.SPIELER].insert_many(
            [
                documents.spieler_document(owner_id_of(case), "Maxim", "Müller", einwilligung=case.einwilligung)
                for case in CASES
                if case.einwilligung is not None
            ]
        )

    async with held_corpus(mongo_replica_set_url, DATABASE_NAME, seed):
        yield mongo_replica_set_url


async def read(url: str, case: PictureCase, **headers: str) -> Response:
    async with app_client(url, app=app_under_test(DATABASE_NAME)) as http:
        return await http.get(f"/api/photos/{photo_id_of(case)}", headers={**BASE_AUTH, **headers})


@pytest.mark.parametrize("case", CASES, ids=[case.case for case in CASES])
async def test_the_public_read_answers_the_table(seeded_url: str, case: PictureCase):
    response = await read(seeded_url, case)

    if case.shown:
        assert (response.status_code, response.headers["content-type"], response.content) == (200, "image/jpeg", b"image")
    else:
        assert response.status_code == 404, response.content


@pytest.mark.parametrize(("case", "status"), [pytest.param(SHOWN, 304, id="shown"), pytest.param(REPORTED, 404, id="hidden since")])
async def test_a_picture_the_caller_holds_is_not_sent_again_while_it_shows(seeded_url: str, case: PictureCase, status: int):
    """The second arm is a browser holding a picture since reported, which a 304 would go on showing."""

    etag = (await read(seeded_url, SHOWN)).headers["etag"].replace(str(photo_id_of(SHOWN)), str(photo_id_of(case)))

    response = await read(seeded_url, case, **{"If-None-Match": etag})

    assert response.status_code == status


@pytest.mark.parametrize(("reader", "status"), [pytest.param(REPORTED, 200, id="its pupil"), pytest.param(SHOWN, 404, id="another pupil")])
async def test_a_hidden_photo_is_its_own_pupils_to_read_alone(seeded_url: str, reader: PictureCase, status: int):
    """Served to any signed-in person, a reported photo would go on being seen, and nothing would say so."""

    # The address `spieler_document` gives the pupil of that id.
    headers = StampedHeaders(f"{owner_id_of(reader)}@schule.example", ADMIN_KEY, lane="person")
    async with app_client(seeded_url, app=app_under_test(DATABASE_NAME)) as http:
        response = await http.get(f"/api/photos/own/{photo_id_of(REPORTED)}", headers=dict(headers))

    assert response.status_code == status, response.content
