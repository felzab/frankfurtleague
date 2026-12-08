from fastapi import APIRouter, status
from pymongo.asynchronous.client_session import AsyncClientSession
from starlette.responses import Response

from app.api.grants.guard import ADMIN_TIER
from app.api.photos.crud import add_match_picture_in_session, remove_picture_in_session
from app.api.photos.services import JPEG_BODY, JpegResponse, Preview, Upload, field_of, serve
from app.core.crud import pull_and_anchor_one_in_db, pull_one_from_db
from app.core.dependencies import DBClient, PicturesCollection, PicturesReadCollection, SpieleCollection, SpieleReadCollection
from app.core.exceptions import DocumentNotFoundError
from app.core.recording import record_act
from app.core.routing import by_id
from app.core.transactions import transact
from app.shared.pictures import match_picture_of
from app.shared.schemas.custom import CustomObjectId

router = APIRouter(prefix="/photos", dependencies=ADMIN_TIER)

PHOTO_PATH = f"/admin{by_id('photo_id')}"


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
    spiele_collection: SpieleReadCollection,
    pictures_collection: PicturesCollection,
    db: DBClient,
) -> None:
    """Delete one match picture, a 404 for a pupil's photo and a team's logo."""

    async def remove_it(session: AsyncClientSession) -> None:
        removed = await remove_picture_in_session(
            pictures_collection=pictures_collection, db_filter={"_id": photo_id, "kind": "spiel"}, session=session
        )
        if removed is None:
            raise DocumentNotFoundError()

        spiel = await pull_one_from_db(
            collection=spiele_collection, db_filter={"_id": removed["owner_id"]}, projection=["spiel_nr"], session=session
        )
        await record_act(
            collection=pictures_collection,
            action="spiel.photo_removed",
            record_id=removed["owner_id"],
            saison_id=removed["saison_id"],
            spiel_nr=spiel["spiel_nr"],
            session=session,
        )

    await transact(db, remove_it)
