from fastapi import APIRouter, status
from pymongo import ASCENDING
from pymongo.asynchronous.client_session import AsyncClientSession
from starlette.responses import Response

from app.api.grants.guard import ADMIN_TIER
from app.api.photos.crud import add_match_picture_in_session
from app.api.photos.reports import Holders, belongings_of, decline_report, remove_for_the_administration
from app.api.photos.schemas import FLRemovePicturePayload, FLReportedPerson, FLReportListResponse, FLReportResponse, FLReportRow
from app.api.photos.services import JPEG_BODY, JpegResponse, Preview, Upload, field_of, serve
from app.core.crud import pull_and_anchor_one_in_db, pull_one_from_db, pull_whole_from_db
from app.core.dependencies import (
    ActionLogReadCollection,
    DBClient,
    GermanyNow,
    OutboxCollection,
    PicturesCollection,
    PicturesReadCollection,
    SnapshotSession,
    SpieleCollection,
)
from app.core.recording import record_act
from app.core.routing import by_id
from app.core.transactions import transact
from app.shared.pictures import match_picture_of
from app.shared.schemas.custom import CustomObjectId

router = APIRouter(prefix="/photos", dependencies=ADMIN_TIER)

PHOTO_PATH = f"/admin{by_id('photo_id')}"
REPORT_PATH = f"{by_id('photo_id')}/report"

# Everything of a reported picture but its bytes.
REPORT_FIELDS = ["kind", "owner_id", "report"]


@router.get(PHOTO_PATH, summary="Any picture as an administrator sees it, hidden or not", response_class=JpegResponse)
async def get_photo_admin(photo_id: CustomObjectId, pictures_collection: PicturesReadCollection, preview: Preview = False) -> Response:
    """The picture's JPEG, whatever hides it from everyone else."""

    field = field_of(preview=preview)

    return serve(await pictures_collection.find_one({"_id": photo_id}, {field: 1}), field)


@router.post(
    f"/spiele{by_id('spiel_id')}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Add one picture to a match",
    openapi_extra=JPEG_BODY,
)
async def post_spiel_photo(
    spiel_id: CustomObjectId,
    upload: Upload,
    spiele_collection: SpieleCollection,
    pictures_collection: PicturesCollection,
    db: DBClient,
) -> None:
    """Store one more picture of the match, up to the most a match holds, which the refusal names as `max`."""

    picture = await match_picture_of(upload)

    async def add_it(session: AsyncClientSession) -> None:
        # Anchored, so an undraw deleting the match, or a second upload to it, conflicts with this one.
        spiel = await pull_and_anchor_one_in_db(
            collection=spiele_collection, db_filter={"_id": spiel_id}, projection=["saison_id", "spiel_nr"], session=session
        )
        await add_match_picture_in_session(
            pictures_collection=pictures_collection, spiel_id=spiel_id, saison_id=spiel["saison_id"], picture=picture, session=session
        )
        await record_act(
            collection=pictures_collection,
            action="spiel.photo_added",
            record_id=spiel_id,
            saison_id=spiel["saison_id"],
            spiel_nr=spiel["spiel_nr"],
            session=session,
        )

    await transact(db, add_it)


@router.delete(PHOTO_PATH, status_code=status.HTTP_204_NO_CONTENT, summary="Remove one picture from a match")
async def delete_spiel_photo(
    photo_id: CustomObjectId,
    pictures_collection: PicturesCollection,
    outbox_collection: OutboxCollection,
    holders: Holders,
    db: DBClient,
    germany_now: GermanyNow,
) -> None:
    """Delete one match picture, deciding a report that stands, a 404 for a pupil's photo and a team's logo."""

    await remove_for_the_administration(
        {"_id": photo_id, "kind": "spiel"},
        None,
        db=db,
        pictures_collection=pictures_collection,
        outbox_collection=outbox_collection,
        holders=holders,
        now=germany_now,
    )


@router.post(f"{by_id('photo_id')}/remove", status_code=status.HTTP_204_NO_CONTENT, summary="Remove any picture for a reason")
async def post_photo_removal(
    photo_id: CustomObjectId,
    removal_data: FLRemovePicturePayload,
    pictures_collection: PicturesCollection,
    outbox_collection: OutboxCollection,
    holders: Holders,
    db: DBClient,
    germany_now: GermanyNow,
) -> None:
    """Delete the picture, deciding a report that stands, and tell the reporter, and the photo's pupil or the team's contact people."""

    await remove_for_the_administration(
        {"_id": photo_id},
        removal_data.reason,
        db=db,
        pictures_collection=pictures_collection,
        outbox_collection=outbox_collection,
        holders=holders,
        now=germany_now,
    )


@router.get("/reports", summary="List the open reports")
async def get_reports(pictures_collection: PicturesReadCollection, holders: Holders, session: SnapshotSession) -> FLReportListResponse:
    """Every picture a report hides, the longest waiting first."""

    pictures = await pull_whole_from_db(
        collection=pictures_collection,
        # The index's own filter, so the read loads no other picture.
        db_filter={"report.received_at": {"$type": "date"}},
        projection=REPORT_FIELDS,
        sort_by=[("report.received_at", ASCENDING)],
        session=session,
    )
    belongings = await belongings_of(pictures, holders, session=session)

    return FLReportListResponse(
        reports=[
            FLReportRow(
                photo_id=picture["_id"],
                belongs_to=belongings[picture["owner_id"]],
                reason=picture["report"]["reason"],
                received_at=picture["report"]["received_at"],
            )
            for picture in pictures
        ]
    )


@router.get(REPORT_PATH, summary="One picture's open report")
async def get_report(
    photo_id: CustomObjectId,
    pictures_collection: PicturesReadCollection,
    action_log_collection: ActionLogReadCollection,
    holders: Holders,
    session: SnapshotSession,
) -> FLReportResponse:
    """The report hiding this picture, a 404 where none does."""

    picture = await pull_one_from_db(
        collection=pictures_collection, db_filter={"_id": photo_id, "report": {"$ne": None}}, projection=REPORT_FIELDS, session=session
    )
    person = None
    if picture["kind"] == "spieler":
        pupil = await pull_one_from_db(
            collection=holders.spieler_collection, db_filter={"_id": picture["owner_id"]}, projection=["email"], session=session
        )
        # Over the whole log, which keeps a row for 12 months.
        removed_count = await action_log_collection.count_documents(
            {"action": {"$in": ["spieler.photo_removed", "report.photo_removed"]}, "record_id": picture["owner_id"]}, session=session
        )
        person = FLReportedPerson(email=pupil["email"], removed_count=removed_count)

    return FLReportResponse(
        photo_id=photo_id,
        belongs_to=(await belongings_of([picture], holders, session=session))[picture["owner_id"]],
        person=person,
        **picture["report"],
    )


@router.post(f"{REPORT_PATH}/decline", status_code=status.HTTP_204_NO_CONTENT, summary="Decline a picture's report")
async def post_report_decline(
    photo_id: CustomObjectId,
    pictures_collection: PicturesCollection,
    outbox_collection: OutboxCollection,
    holders: Holders,
    db: DBClient,
    germany_now: GermanyNow,
) -> None:
    """Show the picture again and tell its reporter, a 404 where no report stands."""

    await decline_report(
        photo_id, db=db, pictures_collection=pictures_collection, outbox_collection=outbox_collection, holders=holders, now=germany_now
    )
