"""The line-up screen a seat's route and an administrator's both read and save."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Any

from bson import ObjectId
from fastapi import Depends
from pymongo import AsyncMongoClient
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.aufstellungen.crud import write_aufstellung
from app.api.aufstellungen.schemas import (
    FLAufstellungEntry,
    FLAufstellungLast,
    FLAufstellungPayload,
    FLAufstellungResponse,
    FLAufstellungSpiel,
    FLAufstellungSpieler,
)
from app.api.aufstellungen.services import (
    aufstellung_marks,
    aufstellung_stands,
    build_aufstellung_kader_pipeline,
    build_last_aufstellung_pipeline,
    count_nameless,
    judge_the_anpfiff,
    judge_the_names,
    newly_named,
)
from app.api.identity.crud import roles_of
from app.api.identity.lookup import RecordCollections
from app.api.identity.services import find_role_refusal
from app.api.saisons.services import SAISON_AS, SAISON_LOOKUP, SPIELTAG_POSITION_LOOKUP, find_saison_past_refusal, spieltag_of
from app.api.spielberichte.crud import anchor_the_pupils_named
from app.api.spielbestaetigungen.services import joined_decision_of
from app.api.spiele.schemas import team_id_of
from app.api.spiele.services import build_spiele_pipeline
from app.core.crud import (
    GERMAN_COLLATION,
    VERSION_FIELD,
    aggregate_many_from_db,
    anchor_in_db,
    find_stale_first_save_refusal,
    pull_whole_from_db,
    refuse,
)
from app.core.dependencies import (
    AufstellungenCollection,
    AufstellungenReadCollection,
    SaisonsCollection,
    SaisonSpielerReadCollection,
    SpieleCollection,
    SpielerCollection,
    SpieleReadCollection,
    SpielerReadCollection,
)
from app.core.exceptions import DocumentNotFoundError
from app.core.readonly import ReadCollection
from app.core.recording import ACT_BY_KONTAKT
from app.core.transactions import transact
from app.shared.schemas.literals import SIDES, FLSaisonStatus, FLSpielSide
from app.shared.schemas.responses import FLVersionResponse


@dataclass(frozen=True, kw_only=True)
class SeatHolder:
    """The signed-in person a seat's route acts for, and the collections their seats are read from."""

    identifier: str
    records: RecordCollections


@dataclass(frozen=True, kw_only=True)
class SeatSaver(SeatHolder):
    """A seat holder saving: with the season rows the seats sit on, one of which the save anchors."""

    saison_teams: AsyncCollection


@dataclass(frozen=True, kw_only=True)
class AufstellungReads:
    """Every collection the screen reads."""

    spiele_collection: SpieleReadCollection
    saison_spieler_collection: SaisonSpielerReadCollection
    spieler_collection: SpielerReadCollection
    aufstellungen_collection: AufstellungenReadCollection


AufstellungReadHandles = Annotated[AufstellungReads, Depends()]


@dataclass(frozen=True, kw_only=True)
class AufstellungSaveCollections:
    """Every collection a line-up's save reads or writes."""

    # The fixture the save judges, which it anchors.
    spiele_collection: SpieleCollection
    saison_spieler_collection: SaisonSpielerReadCollection
    spieler_collection: SpielerCollection
    aufstellungen_collection: AufstellungenCollection
    saisons_collection: SaisonsCollection


AufstellungSaveHandles = Annotated[AufstellungSaveCollections, Depends()]


@dataclass(frozen=True, kw_only=True)
class _State:
    """What the screen is composed from and a save is judged against, read at one moment."""

    spiel: Mapping[str, Any]
    side: FLSpielSide
    saison_status: FLSaisonStatus
    # Every squad row of the club in the fixture's season, ausgetragen ones too, in shirt-number order.
    kader: Sequence[Mapping[str, Any]]


async def _pull_spiel(*, spiele_collection: ReadCollection, spiel_id: ObjectId, session: AsyncClientSession) -> Mapping[str, Any] | None:
    """The fixture as the public reads join it, with its matchday's position and its season's status, or None."""

    found = await aggregate_many_from_db(
        collection=spiele_collection,
        pipeline=[*build_spiele_pipeline(db_filter={"_id": spiel_id}), SPIELTAG_POSITION_LOOKUP, SAISON_LOOKUP],
        limit=1,
        session=session,
    )

    return found[0] if found else None


async def _read_state(
    *,
    seat: SeatHolder | None,
    spiel_id: ObjectId,
    team_id: ObjectId,
    spiele_collection: ReadCollection,
    saison_spieler_collection: ReadCollection,
    session: AsyncClientSession,
) -> _State:
    """The fixture, the seat and the squad, refused in that order: no fixture, no seat on the club, the club on neither side."""

    spiel = await _pull_spiel(spiele_collection=spiele_collection, spiel_id=spiel_id, session=session)
    if spiel is None:
        raise DocumentNotFoundError()

    if seat is not None:
        subject = await roles_of(seat.identifier, seat.records, session=session)
        refuse(find_role_refusal(seats=subject.seats, team_id=team_id, saison_id=spiel["saison_id"]))

    fielding: list[FLSpielSide] = [side for side in SIDES if team_id_of(spiel, side) == team_id]
    if not fielding:
        raise DocumentNotFoundError()

    kader = await aggregate_many_from_db(
        collection=saison_spieler_collection,
        pipeline=build_aufstellung_kader_pipeline(saison_id=spiel["saison_id"], team_id=team_id),
        collation=GERMAN_COLLATION,
        session=session,
    )

    return _State(spiel=spiel, side=fielding[0], saison_status=spiel[SAISON_AS][0]["status"], kader=kader)


def _judge_the_spiel(state: _State, *, locks: bool, now: datetime) -> None:
    """The fixture's season and then its clock, since a finished season's record takes no write from anybody."""

    refuse(find_saison_past_refusal(saison_status=state.saison_status))
    # The marks' phase is the clock's alone, so whether one is stored is no part of the judgement.
    spiel = state.spiel
    judge_the_anpfiff(aufstellung_marks(date=spiel.get("date"), time=spiel.get("time"), stored=False, now=now), locks=locks)


async def _pull_people(
    *, spieler_collection: ReadCollection, state: _State, saved: Mapping[str, Any] | None, session: AsyncClientSession
) -> dict[ObjectId, Mapping[str, Any]]:
    """The names of every pupil the stored line-up names who holds no squad row of the club in the season, by id."""

    rows = {row["spieler_id"] for row in state.kader}
    named = set() if saved is None else {entry["spieler_id"] for entry in saved["spieler"] if entry["spieler_id"] is not None}
    rest = sorted(named - rows)
    if not rest:
        return {}

    people = await pull_whole_from_db(
        collection=spieler_collection,
        db_filter={"_id": {"$in": rest}},
        projection=["first_name", "last_name"],
        session=session,
    )

    return {person["_id"]: person for person in people}


async def _pull_last(
    *, aufstellungen_collection: ReadCollection, state: _State, team_id: ObjectId, session: AsyncClientSession
) -> Mapping[str, Any] | None:
    """The club's latest line-up of the season before this fixture naming a starter, or None, as for an undated fixture."""

    spiel = state.spiel
    date, time = spiel.get("date"), spiel.get("time")
    if date is None or time is None:
        return None

    found = await aggregate_many_from_db(
        collection=aufstellungen_collection,
        pipeline=build_last_aufstellung_pipeline(saison_id=spiel["saison_id"], team_id=team_id, date=date, time=time),
        limit=1,
        session=session,
    )

    return found[0] if found else None


def _compose(
    *,
    state: _State,
    team_id: ObjectId,
    saved: Mapping[str, Any] | None,
    people: Mapping[ObjectId, Mapping[str, Any]],
    last: Mapping[str, Any] | None,
    now: datetime,
) -> FLAufstellungResponse:
    """The screen: the live squad, every pupil the stored line-up names outside it, the stored line-up with its marks, and the last one."""

    live = [row for row in state.kader if row["inactive_since"] is None]
    live_ids = {row["spieler_id"] for row in live}
    rows = {row["spieler_id"]: row for row in state.kader}
    entries = [] if saved is None else saved["spieler"]

    def outside(spieler_id: ObjectId) -> FLAufstellungSpieler:
        row = rows.get(spieler_id)
        if row is not None:
            return FLAufstellungSpieler.model_validate(row)
        person = people.get(spieler_id, {})
        return FLAufstellungSpieler(
            spieler_id=spieler_id,
            first_name=person.get("first_name"),
            last_name=person.get("last_name"),
            nummer=None,
            position=None,
            rolle=None,
            is_nachnominiert=False,
            freigegeben_at=None,
        )

    spiel = state.spiel
    marks = aufstellung_marks(date=spiel.get("date"), time=spiel.get("time"), stored=aufstellung_stands(saved), now=now)
    # A fixture owing no line-up keeps its marks from the lock on, since the club's page turns read-only by them.
    if marks is not None and marks.phase != "locked" and joined_decision_of(spiel) is not None:
        marks = None

    return FLAufstellungResponse(
        spiel=FLAufstellungSpiel.model_validate({**spiel, "spiel_id": spiel["_id"], **spieltag_of(spiel)}),
        saison_status=state.saison_status,
        team_id=team_id,
        kader=[FLAufstellungSpieler.model_validate(row) for row in live],
        named=[outside(entry["spieler_id"]) for entry in entries if entry["spieler_id"] is not None and entry["spieler_id"] not in live_ids],
        formation=None if saved is None else saved["formation"],
        spieler=[FLAufstellungEntry.model_validate(entry) for entry in entries],
        version=None if saved is None else saved[VERSION_FIELD],
        marks=marks,
        last=None
        if last is None
        else FLAufstellungLast.model_validate({**last, "spieler": [entry for entry in last["spieler"] if entry["spieler_id"] in live_ids]}),
    )


async def read_aufstellung_screen(
    *,
    seat: SeatHolder | None,
    spiel_id: ObjectId,
    team_id: ObjectId,
    reads: AufstellungReads,
    now: datetime,
    # One snapshot, so the seat, the fixture, the squad and the stored line-up never straddle a commit.
    session: AsyncClientSession,
) -> FLAufstellungResponse:
    """One club's line-up screen for one fixture, as a seat of the club reads it, or an administrator where `seat` is None."""

    state = await _read_state(
        seat=seat,
        spiel_id=spiel_id,
        team_id=team_id,
        spiele_collection=reads.spiele_collection,
        saison_spieler_collection=reads.saison_spieler_collection,
        session=session,
    )
    saved = await reads.aufstellungen_collection.find_one({"spiel_id": spiel_id, "team_id": team_id}, session=session)
    people = await _pull_people(spieler_collection=reads.spieler_collection, state=state, saved=saved, session=session)
    last = await _pull_last(aufstellungen_collection=reads.aufstellungen_collection, state=state, team_id=team_id, session=session)

    return _compose(state=state, team_id=team_id, saved=saved, people=people, last=last, now=now)


async def save_aufstellung_screen(
    *,
    # The seat's holder, whose save the lock refuses, or None for an administrator's save at any time.
    seat: SeatSaver | None,
    spiel_id: ObjectId,
    team_id: ObjectId,
    payload: FLAufstellungPayload,
    collections: AufstellungSaveCollections,
    db: AsyncMongoClient,
    now: datetime,
) -> FLVersionResponse:
    """Save one club's whole line-up for one fixture and answer the version it leaves."""

    entries = payload.spieler

    async def write(session: AsyncClientSession) -> FLVersionResponse:
        state = await _read_state(
            seat=seat,
            spiel_id=spiel_id,
            team_id=team_id,
            spiele_collection=collections.spiele_collection,
            saison_spieler_collection=collections.saison_spieler_collection,
            session=session,
        )
        spiel = state.spiel
        _judge_the_spiel(state, locks=seat is not None, now=now)
        saved = await collections.aufstellungen_collection.find_one({"spiel_id": spiel_id, "team_id": team_id}, session=session)
        refuse(find_stale_first_save_refusal(saved, version=payload.version))
        new = newly_named(entries, saved)
        nameless = count_nameless(saved)
        judge_the_names(entries=entries, new=new, nameless=nameless, kader=state.kader)

        # So an erasure of a pupil this save names conflicts with it rather than leaving the line-up naming a pupil no record holds.
        await anchor_the_pupils_named(spieler_collection=collections.spieler_collection, spieler_ids=new, session=session)
        written = await write_aufstellung(
            aufstellungen_collection=collections.aufstellungen_collection,
            saisons_collection=collections.saisons_collection,
            saison_id=spiel["saison_id"],
            spiel_id=spiel_id,
            team_id=team_id,
            formation=payload.formation,
            spieler=entries,
            saved=saved,
            version=payload.version,
            by=None if seat is None else ACT_BY_KONTAKT,
            team=None if seat is None else spiel[state.side]["name"],
            spiel_nr=spiel["spiel_nr"],
            session=session,
        )
        # A fixture re-dated or re-fielded under this save, or the other club's save, then conflicts with it and is retried.
        await anchor_in_db(collection=collections.spiele_collection, db_filter={"_id": spiel_id}, session=session)
        if seat is not None:
            # So no line-up is saved from a seat its holder has left under this save.
            await anchor_in_db(collection=seat.saison_teams, db_filter={"saison_id": spiel["saison_id"], "team_id": team_id}, session=session)

        return FLVersionResponse(version=written[VERSION_FIELD])

    return await transact(db, write)
