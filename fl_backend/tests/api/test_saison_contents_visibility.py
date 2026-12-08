from collections.abc import AsyncIterator, Mapping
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

# One group per season, so the club read back names the season the read resolved: the club document is
# season-independent and the junction row is not.
GRUPPE_OF = {ARCHIVED: "A", RUNNING: "B", PLANNED: "C"}

TEAM_OID = ObjectId("6890a1b2c3d4e5f607250001")
SPIELER_OID = ObjectId("6890a1b2c3d4e5f607250002")
# The club's opponent in the archived season's one played match, which only that season's figures count.
OPPONENT_OID = ObjectId("6890a1b2c3d4e5f607250003")

PREFIX = "/api"


def an_id(kind: str, saison_id: str) -> ObjectId:
    """One id per document per season, so a failure names the same document every run."""

    return ObjectId(f"6890a1b2c3d4e5f6072{kind}{saison_id}")


def saison_document(saison_id: str) -> dict[str, Any]:
    return documents.saison_document(saison_id, STATUS_OF[saison_id])


def team_document() -> dict[str, Any]:
    """One club, entered in all three seasons: the same id has to read differently per season."""

    return documents.team_document(TEAM_OID, "Helmholtz", "HGX", full_name="Helmholtz-Gymnasium")


def junction_row(saison_id: str) -> dict[str, Any]:
    return documents.saison_team_document(saison_id, TEAM_OID, "Helmholtz", "HGX", gruppe=GRUPPE_OF[saison_id])


def opponent_row() -> dict[str, Any]:
    """Every fielded club holds its season's row: a read joins a side's name from it, and a fixture stores none."""

    return documents.saison_team_document(ARCHIVED, OPPONENT_OID, "Lessing", "LSX", gruppe=GRUPPE_OF[ARCHIVED])


def spieler_document(spieler_id: ObjectId, first_name: str) -> dict[str, Any]:
    """A player of that club, holding a row in all three seasons, consent passed since only a published, confirmed one serves the forename."""

    published = documents.own_einwilligung_document(text_versions=documents.SPIELER_TEXT_VERSIONS, confirmed_at="2026-01-20")

    return documents.spieler_document(spieler_id, first_name, "Müller", einwilligung=published)


def kader_row(saison_id: str) -> dict[str, Any]:
    return documents.saison_spieler_document(SPIELER_OID, saison_id, TEAM_OID, _id=an_id("4", saison_id), nummer="7", stufe="Q3")


def spiel_document(saison_id: str) -> dict[str, Any]:
    """The archived season's match is a 2:0 win, which only that season's figures count."""

    won = saison_id == ARCHIVED

    return documents.spiel_document(
        spiel_id=an_id("2", saison_id),
        saison_id=saison_id,
        spiel_nr=1,
        spieltag_id=an_id("3", saison_id),
        team1={"team_id": TEAM_OID, "tore": 2 if won else None},
        team2={"team_id": OPPONENT_OID, "tore": 0} if won else None,
        ergebnis="2:0" if won else None,
        date=f"{saison_id}-03-15",
        time="14:00:00",
    )


@pytest.fixture(scope="module")
async def seeded_league(mongo_replica_set_url: str) -> AsyncIterator[str]:
    """Three seasons, one club entered in each, and a fixture, a matchday and squad rows per season."""

    async def seed(database: AsyncDatabase) -> None:
        await database[Collection.SAISONS].insert_many([saison_document(saison_id) for saison_id in STATUS_OF])
        await database[Collection.TEAMS].insert_one(team_document())
        await database[Collection.SAISON_TEAMS].insert_many([junction_row(saison_id) for saison_id in STATUS_OF] + [opponent_row()])
        await database[Collection.SPIELE].insert_many([spiel_document(saison_id) for saison_id in STATUS_OF])
        await database[Collection.SPIELTAGE].insert_many(
            [
                documents.spieltag_document(an_id("3", saison_id), saison_id, 1, start=f"{saison_id}-03-15", end=f"{saison_id}-03-15")
                for saison_id in STATUS_OF
            ]
        )
        await database[Collection.SPIELER].insert_one(spieler_document(SPIELER_OID, "Maxim"))
        await database[Collection.SAISON_SPIELER].insert_many([kader_row(saison_id) for saison_id in STATUS_OF])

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

# The application reads name a `future` season by design: it is the one taking applications. The stages read serves
# one with nothing of its draw.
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
