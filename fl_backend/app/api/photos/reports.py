"""A picture's report from its post to its decision, and the administration's one removal, which decides the report it meets."""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Any, Literal

from bson import ObjectId
from fastapi import Depends
from pymongo import ASCENDING, AsyncMongoClient
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.identity.services import grants_a_panel
from app.api.invitations.services import confirmed_recipients
from app.api.outbox.schemas import FLOutboxTeam, FLPictureRemovedData, FLReportData
from app.api.outbox.services import OwedMail, enqueue_mails
from app.api.photos.crud import note_removal, remove_picture_in_session
from app.api.photos.schemas import FLPictureBelongsTo, FLPictureOfSpiel, FLPictureOfSpieler, FLPictureOfTeam, FLReportPayload, FLReportReason
from app.api.spiele.schemas import team_id_of
from app.core.crud import patch_many_in_db, pull_one_from_db, pull_whole_from_db
from app.core.dependencies import (
    SaisonSpielerReadCollection,
    SaisonsReadCollection,
    SaisonTeamsReadCollection,
    SpieleReadCollection,
    SpielerReadCollection,
    TeamsReadCollection,
)
from app.core.exceptions import DocumentNotFoundError
from app.core.journal import Journal
from app.core.recording import record_act
from app.core.transactions import transact
from app.shared.schemas.literals import SIDES


@dataclass(frozen=True, kw_only=True)
class HolderCollections:
    """What a picture's pupil, club or match is read from."""

    spieler_collection: SpielerReadCollection
    saison_spieler_collection: SaisonSpielerReadCollection
    teams_collection: TeamsReadCollection
    saison_teams_collection: SaisonTeamsReadCollection
    saisons_collection: SaisonsReadCollection
    spiele_collection: SpieleReadCollection


Holders = Annotated[HolderCollections, Depends()]


async def belongings_of(
    pictures: Iterable[Mapping[str, Any]], holders: HolderCollections, *, session: AsyncClientSession
) -> dict[ObjectId, FLPictureBelongsTo]:
    """What each picture belongs to, by its `owner_id`."""

    ids: dict[str, list[ObjectId]] = {"spieler": [], "team": [], "spiel": []}
    for picture in pictures:
        ids[picture["kind"]].append(picture["owner_id"])

    people = await pull_whole_from_db(
        collection=holders.spieler_collection,
        db_filter={"_id": {"$in": ids["spieler"]}},
        projection=["first_name", "last_name"],
        session=session,
    )
    # Oldest season first, here and for the clubs, so the last row a mapping keeps is the newest season's.
    kader = await pull_whole_from_db(
        collection=holders.saison_spieler_collection,
        db_filter={"spieler_id": {"$in": ids["spieler"]}},
        projection=["spieler_id", "saison_id"],
        sort_by=[("saison_id", ASCENDING)],
        session=session,
    )
    teams = await pull_whole_from_db(
        collection=holders.teams_collection, db_filter={"_id": {"$in": ids["team"]}}, projection=["name"], session=session
    )
    spiele = await pull_whole_from_db(
        collection=holders.spiele_collection,
        db_filter={"_id": {"$in": ids["spiel"]}},
        projection=["saison_id", "spiel_nr", "team1.team_id", "team2.team_id"],
        session=session,
    )
    sides = {spiel["_id"]: [(spiel["saison_id"], team_id_of(spiel, side)) for side in SIDES] for spiel in spiele}
    entries = await pull_whole_from_db(
        collection=holders.saison_teams_collection,
        db_filter={"team_id": {"$in": [*ids["team"], *(team_id for pair in sides.values() for _, team_id in pair)]}},
        projection=["team_id", "saison_id", "name"],
        sort_by=[("saison_id", ASCENDING)],
        session=session,
    )
    kader_saison = {row["spieler_id"]: row["saison_id"] for row in kader}
    team_saison = {row["team_id"]: row["saison_id"] for row in entries}
    names = {(row["saison_id"], row["team_id"]): row["name"] for row in entries}

    belongings: dict[ObjectId, FLPictureBelongsTo] = {}
    for person in people:
        belongings[person["_id"]] = FLPictureOfSpieler(
            kind="spieler",
            spieler_id=person["_id"],
            first_name=person["first_name"],
            last_name=person["last_name"],
            saison_id=kader_saison.get(person["_id"]),
        )
    for team in teams:
        belongings[team["_id"]] = FLPictureOfTeam(kind="team", team_id=team["_id"], name=team["name"], saison_id=team_saison.get(team["_id"]))
    for spiel in spiele:
        team1, team2 = (names.get(side) for side in sides[spiel["_id"]])
        belongings[spiel["_id"]] = FLPictureOfSpiel(
            kind="spiel", spiel_id=spiel["_id"], saison_id=spiel["saison_id"], spiel_nr=spiel["spiel_nr"], team1=team1, team2=team2
        )

    return belongings


def _owed_to_the_reporter(
    photo_id: ObjectId, report: Mapping[str, Any] | None, stage: Literal["received", "removed", "kept"]
) -> list[OwedMail]:
    if report is None or report["email"] is None:
        return []

    # By the report's own moment, since a picture put back may be reported again.
    key = f"report/{photo_id}/{report['received_at'].isoformat()}/{stage}"

    return [OwedMail(key=key, to=report["email"], data=FLReportData(kind="report", stage=stage))]


async def _owed_to_the_pictures_people(
    picture: Mapping[str, Any], reason: FLReportReason, holders: HolderCollections, *, session: AsyncClientSession
) -> Sequence[OwedMail]:
    """The removal's reason to the photo's pupil, or to each confirmed seat the club holds in a running or coming season."""

    key = f"picture_removed/{picture['_id']}"
    if picture["kind"] == "spieler":
        person = await pull_one_from_db(
            collection=holders.spieler_collection, db_filter={"_id": picture["owner_id"]}, projection=["email"], session=session
        )
        return [OwedMail(key=key, to=person["email"], data=FLPictureRemovedData(kind="picture_removed", object="photo", reason=reason))]

    saisons = await pull_whole_from_db(collection=holders.saisons_collection, db_filter={}, projection=["status"], session=session)
    rows = await pull_whole_from_db(
        collection=holders.saison_teams_collection,
        db_filter={
            "team_id": picture["owner_id"],
            "saison_id": {"$in": [saison["_id"] for saison in saisons if grants_a_panel(saison["status"])]},
        },
        projection=["saison_id", "kontakte"],
        session=session,
    )
    # By address, so a person seated in both seasons is told once.
    mails = {
        recipient.email: OwedMail(
            key=f"{key}/{row['saison_id']}/{recipient.seat}",
            to=recipient.email,
            data=FLPictureRemovedData(kind="picture_removed", object="logo", reason=reason),
            team=FLOutboxTeam(saison_id=row["saison_id"], team_id=picture["owner_id"]),
        )
        for row in rows
        for recipient in confirmed_recipients(kontakte=row["kontakte"])
    }

    return list(mails.values())


def _act_facts(belongs_to: FLPictureBelongsTo) -> tuple[str | None, int | None, str | None]:
    """The season, the fixture and the label an act on the picture records, none of them for a pupil, whom the log never names."""

    match belongs_to:
        case FLPictureOfSpieler():
            return None, None, None
        case FLPictureOfTeam():
            return None, None, belongs_to.name
        case FLPictureOfSpiel():
            return belongs_to.saison_id, belongs_to.spiel_nr, None


async def report_picture(
    photo_id: ObjectId,
    payload: FLReportPayload,
    *,
    db: AsyncMongoClient,
    pictures_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    now: datetime,
) -> None:
    """Hide the picture behind the report and owe its receipt; nothing where a report already hides it."""

    report = {**payload.model_dump(), "received_at": now}

    async def hide_it(session: AsyncClientSession) -> None:
        hidden = await patch_many_in_db(
            collection=pictures_collection,
            db_filter={"_id": photo_id, "report": {"$type": "null"}},
            update={"$set": {"report": report}},
            session=session,
        )
        if hidden.modified_count:
            mails = _owed_to_the_reporter(photo_id, report, "received")
            await enqueue_mails(outbox_collection=outbox_collection, session=session, mails=mails, now=now)

    await transact(db, hide_it)


async def decline_report(
    photo_id: ObjectId,
    *,
    db: AsyncMongoClient,
    pictures_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    holders: HolderCollections,
    now: datetime,
) -> None:
    """Put a reported picture back and tell its reporter, a 404 where no report stands."""

    async def put_it_back(session: AsyncClientSession) -> None:
        picture = await pull_one_from_db(
            collection=pictures_collection,
            db_filter={"_id": photo_id, "report": {"$ne": None}},
            projection=["kind", "owner_id", "report"],
            session=session,
        )
        await patch_many_in_db(collection=pictures_collection, db_filter={"_id": photo_id}, update={"$set": {"report": None}}, session=session)
        saison_id, spiel_nr, label = _act_facts((await belongings_of([picture], holders, session=session))[picture["owner_id"]])
        await record_act(
            collection=pictures_collection,
            action="report.declined",
            record_id=picture["owner_id"],
            saison_id=saison_id,
            spiel_nr=spiel_nr,
            label=label,
            session=session,
        )
        mails = _owed_to_the_reporter(photo_id, picture["report"], "kept")
        await enqueue_mails(outbox_collection=outbox_collection, session=session, mails=mails, now=now)

    await transact(db, put_it_back)


async def remove_for_the_administration(
    db_filter: Mapping[str, Any],
    # Null for a match picture alone, whose removal owes nobody a reason.
    reason: FLReportReason | None,
    *,
    db: AsyncMongoClient,
    pictures_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    holders: HolderCollections,
    now: datetime,
) -> None:
    """Delete the one picture `db_filter` names and tell whom it concerns, deciding a report that stands; a 404 where none matches."""

    journal = Journal()

    @journal.attempted
    async def remove_it(session: AsyncClientSession) -> None:
        picture = await remove_picture_in_session(pictures_collection=pictures_collection, db_filter=db_filter, session=session)
        if picture is None:
            raise DocumentNotFoundError()
        note_removal(journal, picture)

        kind, report = picture["kind"], picture["report"]
        saison_id, spiel_nr, label = _act_facts((await belongings_of([picture], holders, session=session))[picture["owner_id"]])
        await record_act(
            collection=pictures_collection,
            action=("report.logo_removed" if kind == "team" else "report.photo_removed")
            if report is not None
            else ("team.logo_removed" if kind == "team" else "spieler.photo_removed" if kind == "spieler" else "spiel.photo_removed"),
            # The pupil's id on a photo's, which is what a later report counts their removals by.
            record_id=picture["owner_id"],
            saison_id=saison_id,
            spiel_nr=spiel_nr,
            label=label,
            session=session,
        )

        mails = _owed_to_the_reporter(picture["_id"], report, "removed")
        if kind != "spiel":
            assert reason is not None
            mails += await _owed_to_the_pictures_people(picture, reason, holders, session=session)
        await enqueue_mails(outbox_collection=outbox_collection, session=session, mails=mails, now=now)

    async with journal:
        await transact(db, remove_it)
