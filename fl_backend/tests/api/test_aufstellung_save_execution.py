"""A line-up saved and read as a seat of the club and as an administrator, each handler handed its clock, against a real database."""

from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any

import pytest
from bson import ObjectId
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.aufstellungen.admin_router import get_aufstellung, put_aufstellung
from app.api.aufstellungen.person_router import get_aufstellung_self, put_aufstellung_self
from app.api.aufstellungen.schemas import (
    FLAufstellungEntry,
    FLAufstellungLast,
    FLAufstellungPayload,
    FLAufstellungResponse,
    FLAufstellungSpieler,
)
from app.api.aufstellungen.screen import AufstellungReads, AufstellungSaveCollections
from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import APIError
from app.core.recording import ACT_BY_KONTAKT
from app.shared.schemas.literals import KONTAKT_SEATS, FLAufstellungFormation
from app.shared.schemas.responses import FLVersionResponse
from tests import documents
from tests.acts import acting_as, acts_of
from tests.app_client import app_client, app_under_test
from tests.config import ADMIN_KEY, ADMINISTRATORS, grants_for_the_suite
from tests.database import a_clean_database
from tests.erasure import erased
from tests.handles import wired
from tests.isolation import InterleavedCollection, outcome_of
from tests.records import record_collections
from tests.session_headers import StampedHeaders
from tests.worker import worker_database

pytestmark = pytest.mark.db

DATABASE_NAME = worker_database("fl_aufstellung_save_test")

SAISON_ID = "2026"
HOME, AWAY = ObjectId("6890a1b2c3d4e5f607470001"), ObjectId("6890a1b2c3d4e5f607470002")
SPIELTAG, FIRST_SPIELTAG = ObjectId("6890a1b2c3d4e5f607470031"), ObjectId("6890a1b2c3d4e5f607470032")
SPIEL, UNDATED = ObjectId("6890a1b2c3d4e5f607470021"), ObjectId("6890a1b2c3d4e5f607470022")
SPIELORT = ObjectId("6890a1b2c3d4e5f607470061")
# The home squad: numbers stored as strings, so `7` must come before `10`, and one pupil without any.
LINA, OLE, MIA, NEWCOMER, LEAVER = (ObjectId(f"6890a1b2c3d4e5f6074700{n}") for n in (41, 42, 43, 44, 45))
# The away club's pupil, in no squad of the home club.
AWAY_PUPIL = ObjectId("6890a1b2c3d4e5f607470051")

HOME_SEAT, AWAY_SEAT = "ansprech.heim@schule.example.org", "ansprech.gast@schule.example.org"
# The home club's seat for the next season alone.
LATER_SAISON_ID, LATER_SEAT = "2027", "ansprech.folge@schule.example.org"
ADMIN = "admin@example.org"
# The administrator a served save is sent by, one the suite's grants hold.
SERVED_ADMIN = ADMINISTRATORS[0]

# Saturday 14 November 2026, 16:00 in Berlin, 15:00 UTC: locked for the club from 14:00 UTC.
OPEN = datetime(2026, 11, 10, 12, tzinfo=UTC)
LOCKED = datetime(2026, 11, 14, 14, 30, tzinfo=UTC)
# Two hours after the kick-off.
PLAYED = datetime(2026, 11, 14, 17, tzinfo=UTC)


def _junction(team_id: ObjectId, name: str, seat: str, *, saison_id: str = SAISON_ID) -> dict[str, Any]:
    ansprech = documents.kontaktperson_document("Anna", confirmed_at="2026-01-06", email=seat, phone="+49 69 90009199")
    kontakte = {**{seat: None for seat in KONTAKT_SEATS}, "ansprechperson": ansprech, "trainer_is_also": None}
    return documents.saison_team_document(saison_id, team_id, name, name[:3].upper(), kontakte=kontakte)


def _spiel(spiel_id: ObjectId, spiel_nr: int, **fields: Any) -> dict[str, Any]:
    return documents.spiel_document(
        spiel_id=spiel_id,
        saison_id=SAISON_ID,
        spiel_nr=spiel_nr,
        spieltag_id=SPIELTAG,
        team1={"team_id": HOME, "tore": None},
        team2={"team_id": AWAY, "tore": None},
        **fields,
    )


@asynccontextmanager
async def on_a_saison(url: str) -> AsyncGenerator[tuple[AsyncDatabase, AsyncMongoClient]]:
    """A running season's second matchday of two, one fixture on it dated and one not, and both clubs' squads."""

    async with a_clean_database(url, DATABASE_NAME) as (client, database):
        await database[Collection.SAISONS].insert_one(documents.saison_document(SAISON_ID, "active"))
        await database[Collection.SPIELTAGE].insert_many(
            [documents.spieltag_document(spieltag_id, SAISON_ID, position) for spieltag_id, position in ((FIRST_SPIELTAG, 1), (SPIELTAG, 2))]
        )
        await database[Collection.SAISON_TEAMS].insert_many([_junction(HOME, "Alpha", HOME_SEAT), _junction(AWAY, "Beta", AWAY_SEAT)])
        await database[Collection.SPIELORTE].insert_one(documents.spielort_document(SPIELORT, "Halle Ost"))
        await database[Collection.SPIELE].insert_many(
            [
                _spiel(SPIEL, 1, date="2026-11-14", time="16:00:00", spielort={"spielort_id": SPIELORT, "mietpreis": 40}),
                _spiel(UNDATED, 2),
            ]
        )
        await database[Collection.SPIELER].insert_many(
            [
                documents.spieler_document(pupil, name, "Muster")
                for pupil, name in ((LINA, "Lina"), (OLE, "Ole"), (MIA, "Mia"), (NEWCOMER, "Neu"), (LEAVER, "Weg"), (AWAY_PUPIL, "Fremd"))
            ]
        )
        await database[Collection.SAISON_SPIELER].insert_many(
            [
                documents.saison_spieler_document(LINA, SAISON_ID, HOME, nummer="10", rolle="kapitaen"),
                documents.saison_spieler_document(OLE, SAISON_ID, HOME, nummer="7"),
                documents.saison_spieler_document(MIA, SAISON_ID, HOME),
                documents.saison_spieler_document(NEWCOMER, SAISON_ID, HOME, nummer="3", is_nachnominiert=True),
                documents.saison_spieler_document(LEAVER, SAISON_ID, HOME, nummer="5", inactive_since="2026-10-01"),
                documents.saison_spieler_document(AWAY_PUPIL, SAISON_ID, AWAY, nummer="9"),
            ]
        )
        yield database, client


def _payload(
    *named: ObjectId, starters: int = 0, version: int | None = None, formation: FLAufstellungFormation = "ohne"
) -> FLAufstellungPayload:
    """The first `starters` pupils start, each on the spot of their place in the list where a formation is drawn."""

    def slot(index: int) -> int | None:
        return index if index < starters and formation != "ohne" else None

    return FLAufstellungPayload(
        formation=formation,
        spieler=[FLAufstellungEntry(spieler_id=pupil, starts=index < starters, slot=slot(index)) for index, pupil in enumerate(named)],
        version=version,
    )


def save_collections(database: AsyncDatabase, aufstellungen: Any) -> AufstellungSaveCollections:
    """The line-up save's bundle as a request holds it, its line-ups reached through `aufstellungen` where one is named."""

    if aufstellungen is None:
        return AufstellungSaveCollections(**wired(AufstellungSaveCollections, database))
    return AufstellungSaveCollections(**wired(AufstellungSaveCollections, database, aufstellungen_collection=aufstellungen))


async def seat_saves(
    database: AsyncDatabase,
    client: AsyncMongoClient,
    payload: FLAufstellungPayload,
    *,
    seat: str = HOME_SEAT,
    team_id: ObjectId = HOME,
    spiel_id: ObjectId = SPIEL,
    now: datetime = OPEN,
    aufstellungen: Any = None,
) -> FLVersionResponse:
    """A club's line-up, the home club's unless named, saved through the seat's handler."""

    return await put_aufstellung_self(
        spiel_id=spiel_id,
        team_id=team_id,
        aufstellung_data=payload,
        identifier=seat,
        collections=save_collections(database, aufstellungen),
        **wired(put_aufstellung_self, database),
        records=record_collections(database),
        db=client,
        germany_now=now,
    )


async def admin_saves(
    database: AsyncDatabase,
    client: AsyncMongoClient,
    payload: FLAufstellungPayload,
    *,
    spiel_id: ObjectId = SPIEL,
    now: datetime = OPEN,
    aufstellungen: Any = None,
) -> FLVersionResponse:
    """The home club's line-up saved through the administrator's handler, under the actor its request would bind."""

    with acting_as(ADMIN):
        return await put_aufstellung(
            spiel_id=spiel_id,
            team_id=HOME,
            aufstellung_data=payload,
            collections=save_collections(database, aufstellungen),
            db=client,
            germany_now=now,
        )


async def seat_reads(
    database: AsyncDatabase,
    client: AsyncMongoClient,
    *,
    seat: str = HOME_SEAT,
    team_id: ObjectId = HOME,
    spiel_id: ObjectId = SPIEL,
    now: datetime = OPEN,
) -> FLAufstellungResponse:
    """A club's line-up screen, the home club's unless named, read through the seat's handler in a snapshot as its request is."""

    async with client.start_session(snapshot=True) as session:
        return await get_aufstellung_self(
            spiel_id=spiel_id,
            team_id=team_id,
            identifier=seat,
            reads=AufstellungReads(**wired(AufstellungReads, database)),
            records=record_collections(database),
            session=session,
            germany_now=now,
        )


async def admin_reads(
    database: AsyncDatabase, client: AsyncMongoClient, *, team_id: ObjectId = HOME, spiel_id: ObjectId = SPIEL, now: datetime = OPEN
) -> FLAufstellungResponse:
    """A club's line-up screen, the home club's unless named, read through the administrator's handler."""

    async with client.start_session(snapshot=True) as session:
        return await get_aufstellung(
            spiel_id=spiel_id,
            team_id=team_id,
            reads=AufstellungReads(**wired(AufstellungReads, database)),
            session=session,
            germany_now=now,
        )


async def refusal_of(saving: Awaitable[Any]) -> tuple[Code, list[tuple[str | int, ...]]]:
    with pytest.raises(APIError) as refused:
        await saving
    return refused.value.error_code, [fault.path for fault in refused.value.faults]


async def test_a_seats_first_save_creates_the_aufstellung_the_screen_then_reads(mongo_replica_set_url: str):
    """The squad, the matchday by its stored position, the ground by its name, each side with its Kürzel, and the act recorded."""

    async with on_a_saison(mongo_replica_set_url) as (database, client):
        written = await seat_saves(database, client, _payload(LINA, OLE, starters=1, formation="4-4-2"))
        stored = await database[Collection.AUFSTELLUNGEN].find_one({"spiel_id": SPIEL, "team_id": HOME})
        answer = await seat_reads(database, client)
        acts = await acts_of(database)
        logged = [(row["saison_id"], row["spiel_nr"], row["label"]) async for row in database[Collection.ACTION_LOG].find()]

    assert written == FLVersionResponse(version=0)
    assert sorted((row.first_name, row.last_name) for row in answer.kader) == [
        ("Lina", "Muster"),
        ("Mia", "Muster"),
        ("Neu", "Muster"),
        ("Ole", "Muster"),
    ]
    spiel = answer.spiel
    assert (spiel.saison_phase, spiel.spieltag_position, spiel.count_spieltage_in_phase, spiel.for_third_place) == (
        "gruppenphase",
        2,
        2,
        False,
    )
    assert spiel.spielort is not None and spiel.spielort.name == "Halle Ost"
    assert spiel.team1 is not None and spiel.team2 is not None
    assert (spiel.team1.shorthand, spiel.team2.shorthand) == ("ALP", "BET")
    assert answer.marks is not None and (answer.marks.stored, answer.marks.phase) == (True, "open")
    assert (answer.version, answer.formation, [(entry.spieler_id, entry.starts, entry.slot) for entry in answer.spieler]) == (
        0,
        "4-4-2",
        [(LINA, True, 0), (OLE, False, None)],
    )
    assert stored is not None
    assert acts == [("aufstellung.saved", ACT_BY_KONTAKT, "Alpha", stored["_id"])]
    # The act's record is the line-up, so its season and number alone name the fixture in the Protokoll.
    assert logged == [("2026", 1, None)]


async def test_the_lock_refuses_the_seat_and_never_the_administrator(mongo_replica_set_url: str):
    """From one hour before kick-off the line-up is the administration's, its save recorded under the address its request bound."""

    async with on_a_saison(mongo_replica_set_url) as (database, client):
        refused = await refusal_of(seat_saves(database, client, _payload(LINA), now=LOCKED))
        # Through the route, so the act is recorded for the administrator its request binds and no one else.
        await database[Collection.GRANTS].insert_many(grants_for_the_suite())
        async with app_client(mongo_replica_set_url, app=app_under_test(DATABASE_NAME), now=LOCKED) as http:
            response = await http.put(
                f"/api/aufstellungen/spiele/{SPIEL}/teams/{HOME}/admin",
                json=_payload(LINA).model_dump(mode="json"),
                headers=StampedHeaders(SERVED_ADMIN, ADMIN_KEY),
            )
        acts = [act[:3] for act in await acts_of(database)]

    assert (refused, response.status_code, acts) == ((Code.AUFSTELLUNG_LOCKED, []), 200, [("aufstellung.saved", SERVED_ADMIN, None)])


async def test_a_spiel_against_a_departed_team_owes_no_aufstellung_and_locks_all_the_same(mongo_replica_set_url: str):
    """The marks ask for a line-up until the lock, and from it on close the club's page."""

    async with on_a_saison(mongo_replica_set_url) as (database, client):
        austritt = {"type": "rueckzug", "reason": "Schule zieht zurück", "date": "2026-11-12"}
        await database[Collection.SAISON_TEAMS].update_one({"saison_id": SAISON_ID, "team_id": AWAY}, {"$set": {"austritt": austritt}})
        ahead = (await seat_reads(database, client)).marks
        locked = (await seat_reads(database, client, now=LOCKED)).marks

    assert (ahead, locked is not None and locked.phase) == (None, "locked")


async def test_an_undated_spiel_takes_no_aufstellung_from_anybody(mongo_replica_set_url: str):
    async with on_a_saison(mongo_replica_set_url) as (database, client):
        by_the_seat = await refusal_of(seat_saves(database, client, _payload(LINA), spiel_id=UNDATED))
        by_the_administrator = await refusal_of(admin_saves(database, client, _payload(LINA), spiel_id=UNDATED))

    assert (by_the_seat, by_the_administrator) == ((Code.AUFSTELLUNG_SPIEL_UNDATED, []),) * 2


async def test_another_teams_seat_is_refused_the_team(mongo_replica_set_url: str):
    """On the read as on the save."""

    async with on_a_saison(mongo_replica_set_url) as (database, client):
        read = await refusal_of(seat_reads(database, client, seat=AWAY_SEAT))
        saved = await refusal_of(seat_saves(database, client, _payload(LINA), seat=AWAY_SEAT))

    assert (read, saved) == ((Code.ROLE_NOT_HELD, []),) * 2


async def test_a_seat_is_asked_for_the_spiels_saison_and_a_missing_spiel_is_not_found(mongo_replica_set_url: str):
    """A seat for the next season alone saves nothing on this season's line-up, and a fixture fielding no such club is not found."""

    async with on_a_saison(mongo_replica_set_url) as (database, client):
        await database[Collection.SAISONS].insert_one(documents.saison_document(LATER_SAISON_ID, "future"))
        await database[Collection.SAISON_TEAMS].insert_one(_junction(HOME, "Alpha", LATER_SEAT, saison_id=LATER_SAISON_ID))
        nowhere = ObjectId()

        refusals = (
            await refusal_of(seat_saves(database, client, _payload(LINA), seat=LATER_SEAT)),
            await refusal_of(seat_reads(database, client, spiel_id=nowhere)),
            await refusal_of(admin_reads(database, client, team_id=nowhere)),
        )

    assert refusals == (
        (Code.ROLE_NOT_HELD, []),
        (Code.DOCUMENT_NOT_FOUND, []),
        (Code.DOCUMENT_NOT_FOUND, []),
    )


async def test_a_pupil_the_aufstellung_names_outside_the_teams_kader_is_named_off_their_record(mongo_replica_set_url: str):
    """A pupil whose one squad row of the season is another club's is named off their person record, read and saved again."""

    async with on_a_saison(mongo_replica_set_url) as (database, client):
        await database[Collection.AUFSTELLUNGEN].insert_one(
            documents.aufstellung_document({"_id": SPIEL, "saison_id": SAISON_ID}, HOME, starters=[AWAY_PUPIL])
        )
        read = await admin_reads(database, client)
        await admin_saves(database, client, FLAufstellungPayload(formation="ohne", spieler=read.spieler, version=read.version))
        reread = await admin_reads(database, client)

    named = FLAufstellungSpieler(
        spieler_id=AWAY_PUPIL,
        first_name="Fremd",
        last_name="Muster",
        nummer=None,
        position=None,
        rolle=None,
        is_nachnominiert=False,
        freigegeben_at=None,
    )

    assert (read.named, reread.named) == ([named], [named])


async def test_a_save_judges_its_names_against_the_kader_and_the_stored_aufstellung(mongo_replica_set_url: str):
    """The club's squad is read for the judgement, and so is the stored line-up, which keeps a pupil ausgetragen since."""

    async with on_a_saison(mongo_replica_set_url) as (database, client):
        refused, _ = await refusal_of(seat_saves(database, client, _payload(OLE, LEAVER)))
        await database[Collection.AUFSTELLUNGEN].insert_one(
            documents.aufstellung_document({"_id": SPIEL, "saison_id": SAISON_ID}, HOME, starters=[LEAVER])
        )
        await seat_saves(database, client, _payload(LEAVER, OLE, version=0))
        read = await seat_reads(database, client)

    assert (refused, [row.first_name for row in read.named]) == (Code.SPIELER_NOT_IN_KADER, ["Weg"])


async def test_a_pupil_the_league_has_not_released_is_refused_to_the_seat_and_the_administrator(mongo_replica_set_url: str):
    """Named, the pupil would play unreleased, which the league is fined for; the administration releases first."""

    async with on_a_saison(mongo_replica_set_url) as (database, client):
        await database[Collection.SAISON_SPIELER].update_one({"spieler_id": MIA, "saison_id": SAISON_ID}, {"$set": {"freigegeben_at": None}})
        by_the_seat = await refusal_of(seat_saves(database, client, _payload(OLE, MIA)))
        by_the_administrator = await refusal_of(admin_saves(database, client, _payload(OLE, MIA)))
        waiting = [row.freigegeben_at for row in (await seat_reads(database, client)).kader if row.spieler_id == MIA]
        released = await seat_saves(database, client, _payload(OLE, LINA))

    assert (by_the_seat, by_the_administrator) == ((Code.SPIELER_NOT_FREIGEGEBEN, [("spieler", 1, "spieler_id")]),) * 2
    assert (waiting, released) == ([None], FLVersionResponse(version=0))


async def the_saison_ends(database: AsyncDatabase) -> None:
    await database[Collection.SAISONS].update_one({"_id": SAISON_ID}, {"$set": {"status": "past"}})


async def nothing_saved(database: AsyncDatabase) -> tuple[Any, list[Any]]:
    """The line-up and the save's own acts: an erasure records its own."""

    return await database[Collection.AUFSTELLUNGEN].find_one({}), [act for act in await acts_of(database) if act[0] == "aufstellung.saved"]


async def test_a_finished_saisons_aufstellung_is_read_only_for_the_administrator(mongo_replica_set_url: str):
    """The save refused as every other administrator write about a finished season's match is, and the read says why."""

    async with on_a_saison(mongo_replica_set_url) as (database, client):
        await the_saison_ends(database)
        refused = await refusal_of(admin_saves(database, client, _payload(LINA)))
        read = await admin_reads(database, client)
        saved = await nothing_saved(database)

    assert (refused, read.saison_status, saved) == ((Code.SAISON_PAST, []), "past", (None, []))


async def erase(database: AsyncDatabase, client: AsyncMongoClient, *pupils: ObjectId, now: datetime) -> None:
    """Each pupil erased through the person erasure, by the address their record holds, at `now`."""

    for pupil in pupils:
        person = await database[Collection.SPIELER].find_one({"_id": pupil}, {"email": 1})
        assert person is not None
        await erased(database, client, person["email"], germany_now=now)


class TestAnErasedPupilsEntry:
    """Kept naming nobody where the match was played, removed where it is still to come."""

    async def test_two_erased_after_anpfiff_stand_naming_nobody_and_the_aufstellung_saves_as_served(self, mongo_replica_set_url: str):
        """A played match keeps its shape, its spots on the pitch included, and each erasure raises the line-up's count."""

        async with on_a_saison(mongo_replica_set_url) as (database, client):
            saved = await admin_saves(database, client, _payload(LINA, OLE, MIA, starters=2, formation="4-4-2"))
            await erase(database, client, LINA, OLE, now=PLAYED)
            stale = await refusal_of(admin_saves(database, client, _payload(LINA, OLE, MIA, starters=2, version=saved.version), now=PLAYED))
            served = await admin_reads(database, client, now=PLAYED)
            assert served.formation is not None
            await admin_saves(
                database, client, FLAufstellungPayload(formation=served.formation, spieler=served.spieler, version=served.version), now=PLAYED
            )
            answer = await admin_reads(database, client, now=PLAYED)
            stored = await database[Collection.AUFSTELLUNGEN].find_one({"spiel_id": SPIEL, "team_id": HOME})

        assert stale == (Code.VERSION_STALE, [])
        assert [(entry.spieler_id, entry.starts) for entry in served.spieler] == [(None, True), (None, True), (MIA, False)]
        assert (served.named, answer.spieler) == ([], served.spieler)
        assert stored is not None
        assert stored["spieler"] == [
            {"spieler_id": None, "starts": True, "slot": 0},
            {"spieler_id": None, "starts": True, "slot": 1},
            {"spieler_id": MIA, "starts": False, "slot": None},
        ]

    async def test_one_erased_once_the_aufstellung_locked_before_anpfiff_leaves_it(self, mongo_replica_set_url: str):
        """The match is still to come, though locked for the club: an entry kept would hold a place in the Startelf nobody could name."""

        async with on_a_saison(mongo_replica_set_url) as (database, client):
            await seat_saves(database, client, _payload(LINA, OLE, starters=2))
            await erase(database, client, LINA, now=LOCKED)
            stored = await database[Collection.AUFSTELLUNGEN].find_one({"spiel_id": SPIEL, "team_id": HOME})

        assert stored is not None
        assert stored["spieler"] == [{"spieler_id": OLE, "starts": True, "slot": None}]

    async def test_one_naming_only_the_erased_after_anpfiff_stands_as_stored(self, mongo_replica_set_url: str):
        """It is the club's record of whom it fielded: read as none, the club's marks would ask for a line-up it gave."""

        async with on_a_saison(mongo_replica_set_url) as (database, client):
            await admin_saves(database, client, _payload(LINA, starters=1))
            await erase(database, client, LINA, now=PLAYED)
            screen = await seat_reads(database, client, now=PLAYED)

        marks = screen.marks
        assert marks is not None
        assert ((marks.stored, marks.phase), screen.spieler) == (
            (True, "locked"),
            [FLAufstellungEntry(spieler_id=None, starts=True, slot=None)],
        )


async def the_seat_is_handed_on(database: AsyncDatabase, client: AsyncMongoClient) -> None:
    ansprech = documents.kontaktperson_document(
        "Berta", confirmed_at="2026-01-06", email="ansprech.neu@schule.example.org", phone="+49 69 90009198"
    )
    await database[Collection.SAISON_TEAMS].update_one(
        {"saison_id": SAISON_ID, "team_id": HOME}, {"$set": {"kontakte.ansprechperson": ansprech}}
    )


async def the_saison_is_ended(database: AsyncDatabase, client: AsyncMongoClient) -> None:
    await the_saison_ends(database)


async def lina_is_erased(database: AsyncDatabase, client: AsyncMongoClient) -> None:
    await erase(database, client, LINA, now=OPEN)


async def the_spiel_is_undated(database: AsyncDatabase, client: AsyncMongoClient) -> None:
    await database[Collection.SPIELE].update_one({"_id": SPIEL}, {"$set": {"date": None, "time": None}})


class TestWhatTheSaveAnchorsMovingInsideItIsRefusedInItsTransaction:
    """Each rival writes a document the save is judged on and anchors, so the anchor conflicts and the retry refuses the save."""

    @pytest.mark.parametrize(
        ("rival", "saves", "code"),
        [
            pytest.param(the_seat_is_handed_on, seat_saves, Code.ROLE_NOT_HELD, id="the-seat-handed-on"),
            # The administrator's save, since a finished season grants no seat.
            pytest.param(the_saison_is_ended, admin_saves, Code.SAISON_PAST, id="the-season-ended"),
            pytest.param(lina_is_erased, seat_saves, Code.SPIELER_NOT_IN_KADER, id="the-pupil-erased"),
        ],
    )
    async def test_the_save_retries_and_writes_nothing(
        self,
        mongo_replica_set_url: str,
        rival: Callable[[AsyncDatabase, AsyncMongoClient], Awaitable[None]],
        saves: Callable[..., Awaitable[Any]],
        code: Code,
    ):
        async with on_a_saison(mongo_replica_set_url) as (database, client):
            # Once the save has read the squad and before it reads the line-up.
            aufstellungen = InterleavedCollection(database[Collection.AUFSTELLUNGEN], lambda: rival(database, client), before="find_one")
            outcome = await outcome_of(saves(database, client, _payload(LINA), aufstellungen=aufstellungen))
            saved = await nothing_saved(database)

        assert (outcome, saved) == (str(code), (None, []))


class TestAnAufstellungAndASpielSaveCrossing:
    """The save anchors the fixture it judged, so a fixture's save landing inside it conflicts with it."""

    async def test_a_spiel_undated_inside_the_save_refuses_it(self, mongo_replica_set_url: str):
        """Unanchored, the line-up would stand on a fixture no longer dated."""

        async with on_a_saison(mongo_replica_set_url) as (database, client):
            aufstellungen = InterleavedCollection(
                database[Collection.AUFSTELLUNGEN], lambda: the_spiel_is_undated(database, client), before="find_one"
            )
            outcome = await outcome_of(seat_saves(database, client, _payload(LINA), aufstellungen=aufstellungen))
            saved = await nothing_saved(database)

        assert (outcome, saved) == (str(Code.AUFSTELLUNG_SPIEL_UNDATED), (None, []))


async def stored_aufstellungen(database: AsyncDatabase) -> list[tuple[ObjectId, list[ObjectId], int]]:
    """Every stored line-up of the fixture: its club, whom it names and its count, in the order written."""

    rows = await database[Collection.AUFSTELLUNGEN].find({"spiel_id": SPIEL}).sort("_id").to_list(length=None)

    return [(row["team_id"], [entry["spieler_id"] for entry in row["spieler"]], row["version"]) for row in rows]


async def test_the_other_teams_first_save_for_the_same_spiel_stands_beside_it(mongo_replica_set_url: str):
    """And its save and its read answer its own line-up, never the home club's written before it, which its second save replaced."""

    async with on_a_saison(mongo_replica_set_url) as (database, client):
        await seat_saves(database, client, _payload(LINA))
        resaved = await seat_saves(database, client, _payload(LINA, OLE, version=0))
        answer = await seat_saves(database, client, _payload(AWAY_PUPIL), seat=AWAY_SEAT, team_id=AWAY)
        read = await seat_reads(database, client, seat=AWAY_SEAT, team_id=AWAY)
        stored = await stored_aufstellungen(database)

    assert ((resaved.version, answer.version), [entry.spieler_id for entry in read.spieler], stored) == (
        (1, 0),
        [AWAY_PUPIL],
        [(HOME, [LINA, OLE], 1), (AWAY, [AWAY_PUPIL], 0)],
    )


async def test_the_screen_offers_the_clubs_latest_earlier_aufstellung_of_the_saison_and_none_where_it_holds_none(mongo_replica_set_url: str):
    """Its starters and bench still in the squad; its own, another season's or one naming no starter is the wrong one."""

    earlier, latest, nameless, elsewhere = (ObjectId() for _ in range(4))
    anpfiffe = {
        earlier: ("2026-10-31", "16:00:00"),
        latest: ("2026-11-14", "10:00:00"),
        # These two and the screen's own kick off after `latest`, so a read taking one would offer it in `latest`'s place.
        nameless: ("2026-11-14", "14:00:00"),
        elsewhere: ("2026-11-14", "12:00:00"),
    }

    def fixture(spiel_id: ObjectId, spiel_nr: int, saison_id: str = SAISON_ID) -> dict[str, Any]:
        date, time = anpfiffe[spiel_id]
        return {**_spiel(spiel_id, spiel_nr, date=date, time=time), "saison_id": saison_id}

    fixtures = [fixture(earlier, 3), fixture(latest, 4), fixture(nameless, 5), fixture(elsewhere, 1, LATER_SAISON_ID)]
    of = {spiel["_id"]: spiel for spiel in fixtures}

    async with on_a_saison(mongo_replica_set_url) as (database, client):
        await database[Collection.SPIELE].insert_many(fixtures)
        await database[Collection.AUFSTELLUNGEN].insert_many(
            [
                documents.aufstellung_document(of[earlier], HOME, starters=[LINA, OLE], formation="4-4-2", slots=[0, 1]),
                documents.aufstellung_document(
                    of[latest], HOME, starters=[OLE, None, MIA], bench=[LINA, LEAVER], formation="4-3-3", slots=[0, 4, 9]
                ),
                documents.aufstellung_document(of[nameless], HOME, starters=[None], bench=[LINA]),
                documents.aufstellung_document(_spiel(SPIEL, 1), HOME, starters=[LINA], formation="5-4-1", slots=[3]),
                documents.aufstellung_document(of[elsewhere], HOME, starters=[MIA], formation="3-4-3", slots=[2]),
            ]
        )
        home = await seat_reads(database, client)
        away = await seat_reads(database, client, seat=AWAY_SEAT, team_id=AWAY)

    assert home.last == FLAufstellungLast(
        formation="4-3-3",
        spieler=[
            FLAufstellungEntry(spieler_id=OLE, starts=True, slot=0),
            FLAufstellungEntry(spieler_id=MIA, starts=True, slot=9),
            FLAufstellungEntry(spieler_id=LINA, starts=False, slot=None),
        ],
    )
    assert away.last is None
