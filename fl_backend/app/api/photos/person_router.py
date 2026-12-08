from fastapi import APIRouter
from starlette.responses import Response

from app.api.identity.crud import roles_of
from app.api.identity.lookup import SubjectLookup
from app.api.photos.services import JpegResponse, serve
from app.core.dependencies import PicturesReadCollection, SnapshotSession
from app.core.routing import by_id
from app.core.security import PERSON_TIER, PersonIdentifier
from app.shared.schemas.custom import CustomObjectId

router = APIRouter(prefix="/photos", dependencies=PERSON_TIER)


@router.get(f"/own{by_id('photo_id')}", summary="The caller's own photo or their team's logo, hidden or not", response_class=JpegResponse)
async def get_own_photo(
    photo_id: CustomObjectId,
    identifier: PersonIdentifier,
    pictures_collection: PicturesReadCollection,
    records: SubjectLookup,
    session: SnapshotSession,
) -> Response:
    """The picture's JPEG, a 404 for any picture but the caller's own photo and the logo of a team they hold a contact seat in."""

    subject = await roles_of(identifier, records, session=session)
    own = {*(seat.team_id for seat in subject.seats), *([] if subject.spieler is None else [subject.spieler.spieler_id])}
    picture = await pictures_collection.find_one({"_id": photo_id, "owner_id": {"$in": list(own)}}, {"image": 1}, session=session)

    return serve(picture, "image")
