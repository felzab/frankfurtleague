from collections.abc import AsyncIterator, Mapping
from datetime import UTC, datetime
from typing import Any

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

DATABASE_NAME = worker_database("fl_saison_contents_visibility_test")

ARCHIVED = "2024"
RUNNING = "2025"
PLANNED = "2026"

STATUS_OF = {ARCHIVED: "past", RUNNING: "active", PLANNED: "future"}

TEAM_OID = ObjectId("6890a1b2c3d4e5f607250001")
PREFIX = "/api"


def an_id(kind: str, saison_id: str) -> ObjectId:
    """One id per document per season, so a failure names the same document every run."""

    return ObjectId(f"6890a1b2c3d4e5f6072{kind}{saison_id}")


def saison_document(saison_id: str) -> dict[str, Any]:
    return documents.saison_document(saison_id, STATUS_OF[saison_id])


def team_document() -> dict[str, Any]:
    """One club, entered in all three seasons."""

    return documents.team_document(TEAM_OID, "Helmholtz", "HGX", full_name="Helmholtz-Gymnasium")


def junction_row(saison_id: str) -> dict[str, Any]:
    return documents.saison_team_document(saison_id, TEAM_OID, "Helmholtz", "HGX")


def spiel_document(saison_id: str) -> dict[str, Any]:
    return documents.spiel_document(
        spiel_id=an_id("2", saison_id),
        saison_id=saison_id,
        spiel_nr=1,
        spieltag_id=an_id("3", saison_id),
        team1={"team_id": TEAM_OID, "tore": None},
        date=f"{saison_id}-03-15",
        time="14:00:00",
    )


@pytest.fixture(scope="module")
async def seeded_league(mongo_replica_set_url: str) -> AsyncIterator[str]:
    """Three seasons, one club entered in each, and a fixture and a matchday per season."""

    async def seed(database: AsyncDatabase) -> None:
        await database[Collection.SAISONS].insert_many([saison_document(saison_id) for saison_id in STATUS_OF])
        await database[Collection.TEAMS].insert_one(team_document())
        await database[Collection.SAISON_TEAMS].insert_many([junction_row(saison_id) for saison_id in STATUS_OF])
        await database[Collection.SPIELE].insert_many([spiel_document(saison_id) for saison_id in STATUS_OF])
        await database[Collection.SPIELTAGE].insert_many(
            [
                documents.spieltag_document(an_id("3", saison_id), saison_id, 1, start=f"{saison_id}-03-15", end=f"{saison_id}-03-15")
                for saison_id in STATUS_OF
            ]
        )

    async with held_corpus(mongo_replica_set_url, DATABASE_NAME, seed):
        yield mongo_replica_set_url


async def answered(url: str, path: str) -> Response:
    async with app_client(url, app=app_under_test(DATABASE_NAME)) as http:
        return await http.get(path, headers=BASE_AUTH)


# What fills each parameter a season-scoped read can take, the season or its own document of that kind: a read taking
# any other fails its case on the missing key, so a new read is filled here rather than passed over.
VALUE_OF: Mapping[str, Any] = {
    "saison_id": lambda saison_id: saison_id,
    "team_id": lambda _: TEAM_OID,
    "spiel_id": lambda saison_id: an_id("2", saison_id),
    "spieltag_id": lambda saison_id: an_id("3", saison_id),
}

# A path parameter naming one document of a season's contents, which a by-id read judges by that document's season.
SAISON_DOCUMENT_IDS = frozenset({"spiel_id", "spieltag_id"})

# By design: the application reads name the season taking applications, and the stages read serves one without its draw.
SERVES_A_PLANNED_SAISON = (f"{PREFIX}/bewerbungen/", f"{PREFIX}/saisons/{{saison_id}}/stages")


def _saison_scoped_reads() -> list[tuple[str, list[Mapping[str, Any]]]]:
    """Every base-tier GET naming a season or one of a season's documents, read off the document the app publishes."""

    reads: list[tuple[str, list[Mapping[str, Any]]]] = []
    for path, operations in app_under_test().openapi()["paths"].items():
        operation = operations.get("get")
        if operation is None or {"BaseKey": []} not in operation.get("security", []) or path.startswith(SERVES_A_PLANNED_SAISON):
            continue
        parameters = operation.get("parameters", [])
        if any(parameter["name"] == "saison_id" or parameter["name"] in SAISON_DOCUMENT_IDS for parameter in parameters):
            reads.append((path, parameters))

    return reads


SAISON_SCOPED_READS = _saison_scoped_reads()


def request_for(path: str, parameters: list[Mapping[str, Any]], saison_id: str) -> str:
    """The request naming this season: each path parameter and every required query one filled, and `saison_id` always."""

    filled = {parameter["name"]: VALUE_OF[parameter["name"]](saison_id) for parameter in parameters if parameter["in"] == "path"}
    query = [
        f"{parameter['name']}={VALUE_OF[parameter['name']](saison_id)}"
        for parameter in parameters
        if parameter["in"] == "query" and (parameter.get("required") or parameter["name"] == "saison_id")
    ]

    return path.format(**filled) + (f"?{'&'.join(query)}" if query else "")


@pytest.mark.parametrize(("path", "parameters"), SAISON_SCOPED_READS, ids=[path for path, _ in SAISON_SCOPED_READS])
@pytest.mark.db
class TestEveryReadScopedByASaisonResolvesIt:
    """The public season's resolver makes the refusal; these hold each read to calling it."""

    async def test_the_planned_saison_misses(self, path: str, parameters: list[Mapping[str, Any]], seeded_league: str):
        response = await answered(seeded_league, request_for(path, parameters, PLANNED))

        assert response.status_code == 404, response.text


@pytest.mark.db
async def test_the_frame_lists_every_saison_newest_first_beside_the_active_one(seeded_league: str):
    frame = (await answered(seeded_league, f"{PREFIX}/saisons/frame")).json()

    assert ([saison["id"] for saison in frame["saisons"]], frame["active_saison_id"]) == ([PLANNED, RUNNING, ARCHIVED], RUNNING)


@pytest.mark.db
async def test_the_frame_names_last_years_saison_as_the_oldest_whose_people_stand(seeded_league: str):
    """A year late, the site says of pupils still stored that they are deleted."""

    async with app_client(seeded_league, app=app_under_test(DATABASE_NAME), now=datetime(2027, 1, 1, 12, tzinfo=UTC)) as http:
        frame = (await http.get(f"{PREFIX}/saisons/frame", headers=BASE_AUTH)).json()

    assert frame["oldest_kept_saison_id"] == "2026"


def test_the_inventory_is_read_off_the_app():
    """Not empty, so a security scheme or a parameter renamed past these filters cannot pass by matching nothing."""

    assert {f"{PREFIX}/saisons/{{saison_id}}/spiele/{{spiel_id}}", f"{PREFIX}/saisons/{{saison_id}}/teams/{{team_id}}"} <= {
        path for path, _ in SAISON_SCOPED_READS
    }


@pytest.mark.db
async def test_a_spiel_of_another_saison_misses_on_the_saison_s_spiel_page(seeded_league: str):
    """The match page names its season in the path; a readable season with another season's match id holds no such match."""

    response = await answered(seeded_league, f"{PREFIX}/saisons/{RUNNING}/spiele/{an_id('2', ARCHIVED)}")

    assert response.status_code == 404, response.text
