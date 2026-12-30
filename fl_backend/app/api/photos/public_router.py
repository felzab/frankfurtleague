from http import HTTPStatus
from typing import Annotated

from fastapi import APIRouter, Header, status
from starlette.responses import Response

from app.api.photos.reports import report_picture
from app.api.photos.schemas import FLReportPayload
from app.api.photos.services import JpegResponse, Preview, build_public_picture_pipeline, cache_control_of, etag_of
from app.core.crud import aggregate_many_from_db
from app.core.dependencies import DBClient, GermanyNow, OutboxCollection, PicturesCollection, PicturesReadCollection
from app.core.exceptions import DocumentNotFoundError
from app.core.routing import by_id
from app.core.security import BASE_TIER
from app.shared.schemas.custom import CustomObjectId

router = APIRouter(prefix="/photos", dependencies=BASE_TIER)


@router.get(
    by_id("photo_id"),
    summary="One picture as everyone may see it",
    response_class=JpegResponse,
    responses={HTTPStatus.NOT_MODIFIED: {"description": "The picture still shows, and the caller holds its bytes"}},
)
async def get_photo(
    photo_id: CustomObjectId,
    pictures_collection: PicturesReadCollection,
    preview: Preview = False,
    if_none_match: Annotated[str | None, Header()] = None,
) -> Response:
    """The picture's JPEG, or a 404 for a pupil's photo while the name or the media consent is withheld."""

    etag = etag_of(photo_id, preview=preview)
    field = "preview" if preview else "image"
    # Searched for, since the header may list several tags, and a proxy may mark one weak.
    held = etag in (if_none_match or "")

    # Judged before the 304 too, so a photo withdrawn since is gone at the next view; the bytes are read only to be sent.
    found = await aggregate_many_from_db(
        collection=pictures_collection,
        pipeline=build_public_picture_pipeline(photo_id, projection={"kind": 1} if held else {"kind": 1, field: 1}),
    )
    if not found:
        raise DocumentNotFoundError()
    headers = {"ETag": etag, "Cache-Control": cache_control_of(found[0]["kind"])}
    if held:
        return Response(status_code=HTTPStatus.NOT_MODIFIED, headers=headers)

    return JpegResponse(found[0][field], headers=headers)


@router.post(f"{by_id('photo_id')}/report", status_code=status.HTTP_204_NO_CONTENT, summary="Report one picture")
async def post_report(
    photo_id: CustomObjectId,
    report_data: FLReportPayload,
    pictures_collection: PicturesCollection,
    outbox_collection: OutboxCollection,
    db: DBClient,
    germany_now: GermanyNow,
) -> None:
    """Report the picture, which stays until an administrator removes it.

    Nothing where an open report of it holds the given address's mailbox, or the picture is gone.
    """

    await report_picture(
        photo_id, report_data, db=db, pictures_collection=pictures_collection, outbox_collection=outbox_collection, now=germany_now
    )
