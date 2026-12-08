"""A picture's reports from their post to their decision, and the administration's one removal, which decides those it meets."""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Any, Final, Literal

from bson import ObjectId
from fastapi import Depends
from pymongo import ASCENDING, AsyncMongoClient
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.grants.crud import read_holders_in_effect
from app.api.identity.services import grants_a_panel
from app.api.invitations.services import confirmed_recipients
from app.api.outbox.schemas import FLOutboxTeam, FLPictureRemovedData, FLReportData, FLReportNoticeData
from app.api.outbox.services import OwedMail, enqueue_mails
from app.api.photos.crud import note_removal, remove_picture_in_session
from app.api.photos.schemas import FLPictureBelongsTo, FLPictureOfSpiel, FLPictureOfSpieler, FLPictureOfTeam, FLReportPayload, FLReportReason
from app.api.spiele.schemas import team_id_of
from app.core.collections import Collection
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
from app.shared.mailbox import mailbox_pattern
from app.shared.schemas.literals import SIDES


@dataclass(frozen=True, kw_only=True)
class OwnerCollections:
    """What a picture's pupil, club or match is read from."""

    spieler_collection: SpielerReadCollection
    saison_spieler_collection: SaisonSpielerReadCollection
    teams_collection: TeamsReadCollection
    saison_teams_collection: SaisonTeamsReadCollection
    saisons_collection: SaisonsReadCollection
    spiele_collection: SpieleReadCollection


Owners = Annotated[OwnerCollections, Depends()]


async def owners_of(
    pictures: Iterable[Mapping[str, Any]], owners: OwnerCollections, *, session: AsyncClientSession
) -> dict[ObjectId, FLPictureBelongsTo]:
    """What each picture belongs to, by its `owner_id`."""

    ids: dict[str, list[ObjectId]] = {"spieler": [], "team": [], "spiel": []}
    for picture in pictures:
        ids[picture["kind"]].append(picture["owner_id"])

    people = await pull_whole_from_db(
        collection=owners.spieler_collection,
        db_filter={"_id": {"$in": ids["spieler"]}},
        projection=["first_name", "last_name"],
        session=session,
    )
    # Oldest season first, here and for the clubs, so the last row a mapping keeps is the newest season's.
    kader = await pull_whole_from_db(
        collection=owners.saison_spieler_collection,
        db_filter={"spieler_id": {"$in": ids["spieler"]}},
        projection=["spieler_id", "saison_id"],
        sort_by=[("saison_id", ASCENDING)],
        session=session,
    )
    teams = await pull_whole_from_db(
        collection=owners.teams_collection, db_filter={"_id": {"$in": ids["team"]}}, projection=["name"], session=session
    )
    spiele = await pull_whole_from_db(
        collection=owners.spiele_collection,
        db_filter={"_id": {"$in": ids["spiel"]}},
        projection=["saison_id", "spiel_nr", "team1.team_id", "team2.team_id"],
        session=session,
    )
    sides = {spiel["_id"]: [(spiel["saison_id"], team_id_of(spiel, side)) for side in SIDES] for spiel in spiele}
    entries = await pull_whole_from_db(
        collection=owners.saison_teams_collection,
        db_filter={"team_id": {"$in": [*ids["team"], *(team_id for pair in sides.values() for _, team_id in pair)]}},
        projection=["team_id", "saison_id", "name"],
        sort_by=[("saison_id", ASCENDING)],
        session=session,
    )
    kader_saison = {row["spieler_id"]: row["saison_id"] for row in kader}
    team_saison = {row["team_id"]: row["saison_id"] for row in entries}
    names = {(row["saison_id"], row["team_id"]): row["name"] for row in entries}

    found: dict[ObjectId, FLPictureBelongsTo] = {}
    for person in people:
        found[person["_id"]] = FLPictureOfSpieler(
            kind="spieler",
            spieler_id=person["_id"],
            first_name=person["first_name"],
            last_name=person["last_name"],
            saison_id=kader_saison.get(person["_id"]),
        )
    for team in teams:
        found[team["_id"]] = FLPictureOfTeam(kind="team", team_id=team["_id"], name=team["name"], saison_id=team_saison.get(team["_id"]))
    for spiel in spiele:
        team1, team2 = (names.get(side) for side in sides[spiel["_id"]])
        found[spiel["_id"]] = FLPictureOfSpiel(
            kind="spiel", spiel_id=spiel["_id"], saison_id=spiel["saison_id"], spiel_nr=spiel["spiel_nr"], team1=team1, team2=team2
        )

    return found


def _owed_to_the_reporters(
    photo_id: ObjectId, reports: Iterable[Mapping[str, Any]], stage: Literal["received", "removed", "kept"]
) -> list[OwedMail]:
    return [
        OwedMail(
            # By its moment, since a picture kept may be reported again, and its place, since two may share a millisecond.
            key=f"report/{photo_id}/{report['received_at'].isoformat()}/{place}/{stage}",
            to=report["email"],
            data=FLReportData(kind="report", stage=stage),
        )
        for place, report in enumerate(reports)
        if report["email"] is not None
    ]


async def _owed_to_the_pictures_people(
    picture: Mapping[str, Any], reason: FLReportReason, owners: OwnerCollections, *, session: AsyncClientSession
) -> Sequence[OwedMail]:
    """The removal's reason to the photo's pupil, or to each confirmed seat the club holds in a running or coming season."""

    key = f"picture_removed/{picture['_id']}"
    if picture["kind"] == "spieler":
        person = await pull_one_from_db(
            collection=owners.spieler_collection, db_filter={"_id": picture["owner_id"]}, projection=["email"], session=session
        )
        return [OwedMail(key=key, to=person["email"], data=FLPictureRemovedData(kind="picture_removed", object="photo", reason=reason))]

    saisons = await pull_whole_from_db(collection=owners.saisons_collection, db_filter={}, projection=["status"], session=session)
    rows = await pull_whole_from_db(
        collection=owners.saison_teams_collection,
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


# The open reports one mailbox is mailed for, the other forms' bound, since anyone may type a stranger's address.
ANSWERED_REPORTS_PER_MAILBOX: Final = 3


async def report_picture(
    photo_id: ObjectId,
    payload: FLReportPayload,
    *,
    db: AsyncMongoClient,
    pictures_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    now: datetime,
) -> None:
    """Add the report to its picture and owe its receipt and, for the first open one, every holder in effect the notice."""

    mailbox = None if payload.email is None else {"$regex": mailbox_pattern(payload.email)}

    async def store_it(session: AsyncClientSession) -> None:
        report = {**payload.model_dump(), "received_at": now}
        if mailbox is not None:
            held = await pictures_collection.count_documents(
                # The date term is the open reports' index, without which the read walks every picture's bytes.
                {"reports.received_at": {"$type": "date"}, "reports.email": mailbox},
                limit=ANSWERED_REPORTS_PER_MAILBOX,
                session=session,
            )
            # Kept without its address, since a refusal would leave the picture unreported.
            if held >= ANSWERED_REPORTS_PER_MAILBOX:
                report["email"] = None

        # One open report of a picture a mailbox.
        unheld = {} if mailbox is None else {"reports.email": {"$not": mailbox}}
        # Answered as it stood before the push.
        picture = await pictures_collection.find_one_and_update(
            {"_id": photo_id, **unheld}, {"$push": {"reports": report}}, projection=["reports"], session=session
        )
        if picture is None:
            return

        mails = _owed_to_the_reporters(photo_id, [report], "received")
        if not picture["reports"]:
            grants_collection = pictures_collection.database[Collection.GRANTS]
            holders = await read_holders_in_effect(grants_collection=grants_collection, now=now, session=session)
            data = FLReportNoticeData(kind="report_notice", reason=payload.reason)
            mails += [
                OwedMail(key=f"report_notice/{photo_id}/{now.isoformat()}/{grant_id}", to=address, data=data)
                for address, grant_id in sorted(holders.items())
            ]
        await enqueue_mails(outbox_collection=outbox_collection, session=session, mails=mails, now=now)

    await transact(db, store_it)


async def decline_report(
    photo_id: ObjectId,
    newest: datetime,
    *,
    db: AsyncMongoClient,
    pictures_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    owners: OwnerCollections,
    now: datetime,
) -> None:
    """End a picture's open reports up to the `newest` read, the picture staying, and tell each reporter, a 404 where none stands."""

    async def end_it(session: AsyncClientSession) -> None:
        picture = await pull_one_from_db(
            collection=pictures_collection,
            db_filter={"_id": photo_id, "reports.received_at": {"$lte": newest}},
            projection=["kind", "owner_id", "reports"],
            session=session,
        )
        await patch_many_in_db(
            collection=pictures_collection,
            db_filter={"_id": photo_id},
            update={"$pull": {"reports": {"received_at": {"$lte": newest}}}},
            session=session,
        )
        saison_id, spiel_nr, label = _act_facts((await owners_of([picture], owners, session=session))[picture["owner_id"]])
        await record_act(
            collection=pictures_collection,
            action="report.declined",
            record_id=picture["owner_id"],
            saison_id=saison_id,
            spiel_nr=spiel_nr,
            label=label,
            session=session,
        )
        ended = [report for report in picture["reports"] if report["received_at"] <= newest]
        mails = _owed_to_the_reporters(photo_id, ended, "kept")
        await enqueue_mails(outbox_collection=outbox_collection, session=session, mails=mails, now=now)

    await transact(db, end_it)


async def remove_for_the_administration(
    photo_id: ObjectId,
    reason: FLReportReason,
    *,
    db: AsyncMongoClient,
    pictures_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    owners: OwnerCollections,
    now: datetime,
) -> None:
    """Delete the picture and tell whom it concerns, deciding its open reports; a 404 where the picture is gone."""

    journal = Journal()

    @journal.attempted
    async def remove_it(session: AsyncClientSession) -> None:
        picture = await remove_picture_in_session(pictures_collection=pictures_collection, db_filter={"_id": photo_id}, session=session)
        if picture is None:
            raise DocumentNotFoundError()
        note_removal(journal, picture)

        kind, reports = picture["kind"], picture["reports"]
        saison_id, spiel_nr, label = _act_facts((await owners_of([picture], owners, session=session))[picture["owner_id"]])
        await record_act(
            collection=pictures_collection,
            action=("report.logo_removed" if kind == "team" else "report.photo_removed")
            if reports
            else ("team.logo_removed" if kind == "team" else "spieler.photo_removed" if kind == "spieler" else "spiel.photo_removed"),
            # The pupil's id on a photo's, which is what a later report counts their removals by.
            record_id=picture["owner_id"],
            saison_id=saison_id,
            spiel_nr=spiel_nr,
            label=label,
            session=session,
        )

        mails = _owed_to_the_reporters(picture["_id"], reports, "removed")
        if kind != "spiel":
            mails += await _owed_to_the_pictures_people(picture, reason, owners, session=session)
        await enqueue_mails(outbox_collection=outbox_collection, session=session, mails=mails, now=now)

    async with journal:
        await transact(db, remove_it)
