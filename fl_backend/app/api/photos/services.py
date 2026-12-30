from collections.abc import Mapping
from http import HTTPStatus
from typing import Annotated, Any, Final

from bson import ObjectId
from fastapi import Depends, Query
from starlette.requests import Request
from starlette.responses import Response

from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import APIError
from app.shared.einwilligung import NAME_IS_PUBLIC
from app.shared.einwilligung_evidence import is_given

# Judged on the pupil's document, as `NAME_IS_PUBLIC` is: a photo stands only beside a published name.
PHOTO_IS_PUBLIC: Final[Mapping[str, Any]] = {"$and": [NAME_IS_PUBLIC, {"$eq": ["$einwilligung.website_media", True]}]}

Preview = Annotated[bool, Query(description="The picture's small copy")]


# The JPEG itself is the body, published by FastAPI's `openapi_extra` as no parameter declares it.
JPEG_BODY: Final[dict[str, Any]] = {
    "requestBody": {"content": {"image/jpeg": {"schema": {"type": "string", "format": "binary"}}}, "required": True}
}


async def read_upload(request: Request) -> bytes:
    return await request.body()


Upload = Annotated[bytes, Depends(read_upload)]


class JpegResponse(Response):
    media_type = "image/jpeg"


def find_photo_refusal(einwilligung: Mapping[str, Any]) -> APIError | None:
    """`choices_stale`: the page offered an upload on a name or a media consent withdrawn since."""

    if is_given(einwilligung, "website_name") and is_given(einwilligung, "website_media"):
        return None

    return APIError(HTTPStatus.CONFLICT, Code.CHOICES_STALE)


def build_public_picture_pipeline(photo_id: ObjectId, *, projection: Mapping[str, Any]) -> list[Mapping[str, Any]]:
    """One picture's `projection` where everyone may see the picture, and no document otherwise."""

    return [
        {"$match": {"_id": photo_id}},
        # A withdrawal deletes the photo, and one set by hand, as after a restore, may leave it.
        {
            "$lookup": {
                "from": Collection.SPIELER,
                "localField": "owner_id",
                "foreignField": "_id",
                "pipeline": [{"$match": {"$expr": PHOTO_IS_PUBLIC}}, {"$project": {"_id": 1}}],
                "as": "public_person",
            }
        },
        {"$match": {"$or": [{"kind": {"$in": ["team", "spiel"]}}, {"kind": "spieler", "public_person": {"$ne": []}}]}},
        {"$project": projection},
    ]


def etag_of(photo_id: ObjectId, *, preview: bool) -> str:
    """The id alone, since a picture's bytes never change under it."""

    return f'"{photo_id}-preview"' if preview else f'"{photo_id}"'


def cache_control_of(kind: str) -> str:
    """How long a browser draws the picture unasked: a club's logo, which every list repeats, a day, and a picture of people never."""

    # `private`, so no proxy on the way keeps either; a new logo has an id of its own, so no page shows an old one.
    return "private, max-age=86400" if kind == "team" else "private, no-cache"
