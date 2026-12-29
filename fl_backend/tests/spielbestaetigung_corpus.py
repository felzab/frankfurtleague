"""A league whose fixtures the Spielbestätigung pass asks about, and the pass run by its route's own function."""

import dataclasses
from collections.abc import Mapping
from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.spielbestaetigungen.crud import PassCollections
from app.api.spielbestaetigungen.schemas import (
    FLSpielbestaetigungSweepResponse,
)
from app.api.spielbestaetigungen.services import (
    side_of,
)
from app.api.spielbestaetigungen.system_router import (
    sweep_spielbestaetigungen,
)
from app.core.collections import Collection
from tests import documents
from tests.documents import kontaktperson_document
from tests.handles import wired
from tests.outbox import drained
from tests.spiel_saves import SCHEIN_VALID_UNTIL
from tests.stored import the_row

SAISON_ID = "2026"
PAST_SAISON_ID = "2025"
TODAY = "2126-04-01"
NOW = datetime(2126, 4, 1, 12, 30, tzinfo=ZoneInfo("Europe/Berlin"))


def clock_of(day: str) -> datetime:
    """A pass's instant on `day`, at `NOW`'s hour: the close judges every kick-off by it, and its mails are owed and drained at it."""

    return datetime.combine(date.fromisoformat(day), NOW.timetz())


NEXT_WEEK = "2126-04-08"

ALPHA = ObjectId("6890a1b2c3d4e5f607750001")
BETA = ObjectId("6890a1b2c3d4e5f607750002")
# A club no season row names, so a fixture fielding it is one the pass cannot answer.
GAMMA = ObjectId("6890a1b2c3d4e5f607750003")
NAMES = {ALPHA: ("Alpha", "ALX"), BETA: ("Beta", "BEX"), GAMMA: ("Gamma", "GAX")}
SPIELTAG = ObjectId("6890a1b2c3d4e5f6077500a1")
PAST_SPIELTAG = ObjectId("6890a1b2c3d4e5f6077500a2")
SPIELORT = ObjectId("6890a1b2c3d4e5f6077500b1")
SCHIEDSRICHTER = ObjectId("6890a1b2c3d4e5f6077500c1")
OTHER_SCHIEDSRICHTER = ObjectId("6890a1b2c3d4e5f6077500c2")
SPIEL = ObjectId("6890a1b2c3d4e5f6077500d1")

SCHIEDSRICHTER_EMAIL = "pfeife@example.com"
OTHER_SCHIEDSRICHTER_EMAIL = "flagge@example.com"

# One person per seat, each at an address of their own.
SEATS = {
    ALPHA: {"trainer": "Tamsin", "ansprechperson": "Anwen", "stellvertretung": "Stellan"},
    BETA: {"trainer": "Bertil", "ansprechperson": "Brigid", "stellvertretung": "Bodo"},
}

# Before any pass of a case, so the pass mails each seat: an address nobody proved is mailed nothing.
CONFIRMED_ON = "2126-03-01"


def seated(first_name: str) -> dict[str, Any]:
    """One seat's person, who confirmed it."""

    return kontaktperson_document(first_name, confirmed_at=CONFIRMED_ON)


def kontakte(team_id: ObjectId, **overrides: Any) -> dict[str, Any]:
    return {**{seat: seated(first_name) for seat, first_name in SEATS[team_id].items()}, "trainer_is_also": None, **overrides}


def address(team_id: ObjectId, seat: str) -> str:
    return f"{SEATS[team_id][seat].lower()}@example.com"


# As the fixture stores them, naming nothing: every name the pass mails is joined from its own row.
def side(team_id: ObjectId, tore: int | None = None) -> dict[str, Any]:
    return {"team_id": team_id, "tore": tore}


def spielort() -> dict[str, Any]:
    return {"spielort_id": SPIELORT, "mietpreis": 80}


def booked(schiedsrichter_id: ObjectId = SCHIEDSRICHTER) -> dict[str, Any]:
    return {"schiedsrichter_id": schiedsrichter_id, "payment": 20}


def a_spiel(spiel_id: ObjectId, spiel_nr: int, date: str | None, *, saison_id: str = SAISON_ID, **fields: Any) -> dict[str, Any]:
    """A fixture every condition of the mint holds for but its date, which each case picks."""

    return documents.spiel_document(
        spiel_id=spiel_id,
        saison_id=saison_id,
        spiel_nr=spiel_nr,
        spieltag_id=SPIELTAG if saison_id == SAISON_ID else PAST_SPIELTAG,
        **{
            "team1": side(ALPHA),
            "team2": side(BETA),
            "date": date,
            "time": "18:00:00",
            "spielort": spielort(),
            "schiedsrichter": booked(),
            **fields,
        },
    )


def junction(team_id: ObjectId, *, saison_id: str = SAISON_ID, **fields: Any) -> dict[str, Any]:
    name, shorthand = NAMES[team_id]

    return documents.saison_team_document(saison_id, team_id, name, shorthand, **{"kontakte": kontakte(team_id), **fields})


def schiedsrichter(schiedsrichter_id: ObjectId, email: str, name: str) -> dict[str, Any]:
    """A referee a save books: confirmed and holding a licence the league saw, so a move of their match keeps the booking."""

    return documents.confirmed_schiedsrichter_document(
        schiedsrichter_id, email, name, confirmed_at="2126-01-20", schein_expires_on=SCHEIN_VALID_UNTIL
    )


async def the_league(database: AsyncDatabase, *, spiele: list[dict[str, Any]], junctions: list[dict[str, Any]] | None = None) -> None:
    """A running season and a past one, two clubs, a ground and two referees, and `spiele` on them."""

    await database[Collection.SAISONS].insert_many(
        [
            documents.saison_document(SAISON_ID, "active", start_date="2126-01-01", end_date="2126-06-30"),
            documents.saison_document(PAST_SAISON_ID, "past", start_date="2125-01-01", end_date="2125-06-30"),
        ]
    )
    await database[Collection.TEAMS].insert_many([documents.team_document(team_id, *NAMES[team_id]) for team_id in NAMES])
    await database[Collection.SAISON_TEAMS].insert_many(junctions if junctions is not None else [junction(ALPHA), junction(BETA)])
    await database[Collection.SPIELTAGE].insert_many(
        [
            documents.spieltag_document(SPIELTAG, SAISON_ID, 1, start="2126-03-01", end="2126-06-30"),
            documents.spieltag_document(PAST_SPIELTAG, PAST_SAISON_ID, 1, start="2125-03-01", end="2125-06-30"),
        ]
    )
    await database[Collection.SPIELORTE].insert_one(documents.spielort_document(SPIELORT, "Sportpark"))
    await database[Collection.SCHIEDSRICHTER].insert_many(
        [
            schiedsrichter(SCHIEDSRICHTER, SCHIEDSRICHTER_EMAIL, "Paula Pfiff"),
            schiedsrichter(OTHER_SCHIEDSRICHTER, OTHER_SCHIEDSRICHTER_EMAIL, "Fritz Flagge"),
        ]
    )
    if spiele:
        await database[Collection.SPIELE].insert_many(spiele)


@dataclasses.dataclass(frozen=True)
class Request:
    """A team row's request, a mail per confirmed seat of the club, as the last of them stated it."""

    spielbestaetigung_id: Any
    side: str
    data: Mapping[str, Any]
    addresses: list[str]


@dataclasses.dataclass
class Pass:
    """One pass's counted answer, and every mail owed since the last drain, handed out as the frontend's drain hands it."""

    answer: FLSpielbestaetigungSweepResponse
    # Every mail's address and data, by its kind.
    mails: dict[str, list[tuple[str, Mapping[str, Any]]]] = dataclasses.field(default_factory=dict)
    requests: list[Request] = dataclasses.field(default_factory=list)

    def told(self, kind: str) -> list[str]:
        """The mailboxes a mail of this kind went to, sorted, one told twice standing twice."""

        return sorted(address for address, _ in self.mails.get(kind, []))


async def handed_out(database: AsyncDatabase, client: AsyncMongoClient, answer: FLSpielbestaetigungSweepResponse, *, now: datetime) -> Pass:
    """Drains the Postausgang and sorts what it handed out by kind, each club's requests gathered by their row."""

    pass_ = Pass(answer=answer)
    requests: dict[Any, Request] = {}
    for mail in await drained(database, client, now=now):
        data = mail.data.model_dump()
        # A fixture mail carries no link: the club answers on its own pages, signed in.
        assert mail.token is None, data["kind"]
        pass_.mails.setdefault(data["kind"], []).append((mail.to, data))
        if data["kind"] == "spiel_request":
            stored = await the_row(database, Collection.OUTBOX, {"_id": mail.id})
            row = await the_row(database, Collection.SPIELBESTAETIGUNGEN, {"_id": stored["reference"]["id"]})
            assert data["team_id"] == row["party"]["team_id"]
            request = requests.setdefault(row["_id"], Request(row["_id"], side_of(row), data, []))
            request.addresses.append(mail.to)
    pass_.requests = list(requests.values())

    return pass_


async def a_pass(database: AsyncDatabase, client: AsyncMongoClient, *, today: str = TODAY, **replaced: Any) -> FLSpielbestaetigungSweepResponse:
    """One pass as the endpoint runs it at `clock_of(today)`, any collection replaced by name, and nothing drained."""

    return await sweep_spielbestaetigungen(
        collections=PassCollections(**wired(PassCollections, database, **replaced)),
        saisons_collection=database[Collection.SAISONS],
        db=client,
        germany_now=clock_of(today),
    )


async def sweep(
    database: AsyncDatabase,
    client: AsyncMongoClient,
    *,
    today: str = TODAY,
    passed_over: int = 0,
    **replaced: Any,
) -> Pass:
    """One pass and the drain after it, asserting how many rows it passed over, so a case seeing nothing minted sees it for its reason."""

    answer = await a_pass(database, client, today=today, **replaced)
    assert answer.failed == passed_over, answer

    return await handed_out(database, client, answer, now=clock_of(today))


async def rows(database: AsyncDatabase, **db_filter: Any) -> list[Mapping[str, Any]]:
    return await database[Collection.SPIELBESTAETIGUNGEN].find(db_filter).sort("_id", 1).to_list(length=None)
