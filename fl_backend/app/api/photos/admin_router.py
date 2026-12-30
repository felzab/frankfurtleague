from fastapi import APIRouter, status
from pymongo import ASCENDING
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.grants.guard import ADMIN_TIER
from app.api.photos.crud import add_match_picture_in_session
from app.api.photos.reports import decline_report, owners_of, remove_for_the_administration
from app.api.photos.schemas import (
    FLDeclineReportPayload,
    FLRemovePicturePayload,
    FLReportedPerson,
    FLReportListResponse,
    FLReportResponse,
    FLReportRow,
)
from app.api.photos.services import JPEG_BODY, Upload
from app.core.collections import Collection
from app.core.crud import pull_and_anchor_one_in_db, pull_one_from_db, pull_whole_from_db
from app.core.dependencies import GermanyNow, ReadDb, SnapshotSession, WriteDb
from app.core.recording import record_act
from app.core.routing import by_id
from app.core.transactions import transact
from app.shared.pictures import match_picture_of
from app.shared.schemas.custom import CustomObjectId

router = APIRouter(prefix="/photos", dependencies=ADMIN_TIER)

REPORT_PATH = f"{by_id('photo_id')}/report"

REPORT_FIELDS = ["kind", "owner_id", "reports"]


@router.post(
    f"/spiele{by_id('spiel_id')}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Add one picture to a match",
    openapi_extra=JPEG_BODY,
)
async def post_spiel_photo(
    spiel_id: CustomObjectId,
    upload: Upload,
    db: WriteDb,
) -> None:
    """Store one more picture of the match, up to the most a match holds, which the refusal names as `max`."""

    picture = await match_picture_of(upload)

    async def add_it(session: AsyncClientSession) -> None:
        # Anchored, so an undraw deleting the match, or a second upload to it, conflicts with this one.
        spiel = await pull_and_anchor_one_in_db(
            collection=db[Collection.SPIELE], db_filter={"_id": spiel_id}, projection=["saison_id", "spiel_nr"], session=session
        )
        await add_match_picture_in_session(db=db, spiel_id=spiel_id, saison_id=spiel["saison_id"], picture=picture, session=session)
        await record_act(
            db=db, action="spiel.photo_added", record_id=spiel_id, saison_id=spiel["saison_id"], spiel_nr=spiel["spiel_nr"], session=session
        )

    await transact(db, add_it)


@router.post(f"{by_id('photo_id')}/remove", status_code=status.HTTP_204_NO_CONTENT, summary="Remove any picture for a reason")
async def post_photo_removal(photo_id: CustomObjectId, removal_data: FLRemovePicturePayload, db: WriteDb, germany_now: GermanyNow) -> None:
    """Delete the picture, deciding its open reports, and tell each reporter, and the photo's pupil or the team's contact people."""

    await remove_for_the_administration(photo_id, removal_data.reason, db=db, now=germany_now)


@router.get("/reports", summary="List the reported pictures")
async def get_reports(db: ReadDb, session: SnapshotSession) -> FLReportListResponse:
    """Every reported picture, the longest waiting first."""

    pictures = await pull_whole_from_db(
        collection=db[Collection.PICTURES],
        # The index's own filter, so the read loads no other picture.
        db_filter={"reports.received_at": {"$type": "date"}},
        projection=REPORT_FIELDS,
        sort_by=[("reports.received_at", ASCENDING)],
        session=session,
    )
    belongs_to = await owners_of(pictures, db, session=session)

    return FLReportListResponse(
        reports=[
            FLReportRow(photo_id=picture["_id"], belongs_to=belongs_to[picture["owner_id"]], reason=picture["reports"][0]["reason"])
            for picture in pictures
        ]
    )


@router.get(REPORT_PATH, summary="One picture's open reports")
async def get_report(photo_id: CustomObjectId, db: ReadDb, session: SnapshotSession) -> FLReportResponse:
    """The picture's open reports, a 404 where none stands."""

    picture = await pull_one_from_db(
        collection=db[Collection.PICTURES], db_filter={"_id": photo_id, "reports": {"$ne": []}}, projection=REPORT_FIELDS, session=session
    )
    person = None
    if picture["kind"] == "spieler":
        pupil = await pull_one_from_db(
            collection=db[Collection.SPIELER], db_filter={"_id": picture["owner_id"]}, projection=["email"], session=session
        )
        # Over the whole log, which keeps a row for 12 months.
        removed_count = await db[Collection.ACTION_LOG].count_documents(
            {"action": {"$in": ["spieler.photo_removed", "report.photo_removed"]}, "record_id": picture["owner_id"]}, session=session
        )
        person = FLReportedPerson(email=pupil["email"], removed_count=removed_count)

    return FLReportResponse(
        photo_id=photo_id,
        belongs_to=(await owners_of([picture], db, session=session))[picture["owner_id"]],
        reason=picture["reports"][0]["reason"],
        reports=picture["reports"],
        person=person,
    )


@router.post(f"{REPORT_PATH}/decline", status_code=status.HTTP_204_NO_CONTENT, summary="Decline a picture's open reports")
async def post_report_decline(photo_id: CustomObjectId, decline_data: FLDeclineReportPayload, db: WriteDb, germany_now: GermanyNow) -> None:
    """End the open reports the page showed, the picture staying, and tell each reporter, a 404 where none of them stands."""

    await decline_report(photo_id, decline_data.newest, db=db, now=germany_now)
