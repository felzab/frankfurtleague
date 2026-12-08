from fastapi import APIRouter
from starlette.responses import Response

from app.api.grants.guard import ADMIN_TIER
from app.api.photos.services import JpegResponse, Preview, field_of, serve
from app.core.dependencies import PicturesReadCollection
from app.core.routing import by_id
from app.shared.schemas.custom import CustomObjectId

router = APIRouter(prefix="/photos", dependencies=ADMIN_TIER)

PHOTO_PATH = f"/admin{by_id('photo_id')}"


@router.get(PHOTO_PATH, summary="Any picture as an administrator sees it, hidden or not", response_class=JpegResponse)
async def get_photo_admin(photo_id: CustomObjectId, pictures_collection: PicturesReadCollection, preview: Preview = False) -> Response:
    """The picture's JPEG, whatever hides it from everyone else."""

    field = field_of(preview=preview)

    return serve(await pictures_collection.find_one({"_id": photo_id}, {field: 1}), field)
