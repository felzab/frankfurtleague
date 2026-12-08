from collections.abc import Mapping
from http import HTTPStatus
from typing import Annotated, Any, Final, Literal

from bson import ObjectId
from fastapi import Depends, Query
from starlette.requests import Request
from starlette.responses import Response

from app.core.codes import Code
from app.core.collections import Collection
from app.core.exceptions import APIError, DocumentNotFoundError
from app.shared.einwilligung import NAME_IS_PUBLIC
from app.shared.einwilligung_evidence import is_given

# Judged on the pupil's document, as `NAME_IS_PUBLIC` is: a photo stands only beside a published name.
PHOTO_IS_PUBLIC: Final[Mapping[str, Any]] = {"$and": [NAME_IS_PUBLIC, {"$eq": ["$einwilligung.media", True]}]}

# The stored field holding the bytes a read serves.
type PictureField = Literal["image", "preview"]

Preview = Annotated[bool, Query(description="A match picture's small copy, which no other picture holds")]


# The JPEG itself is the body, published by FastAPI's `openapi_extra` as no parameter declares it.
JPEG_BODY: Final[dict[str, Any]] = {
    "requestBody": {"content": {"image/jpeg": {"schema": {"type": "string", "format": "binary"}}}, "required": True}
}


async def read_upload(request: Request) -> bytes:
    return await request.body()


Upload = Annotated[bytes, Depends(read_upload)]


class JpegResponse(Response):
    media_type = "image/jpeg"


def field_of(*, preview: bool) -> PictureField:
    return "preview" if preview else "image"


def serve(picture: Mapping[str, Any] | None, field: PictureField, *, headers: Mapping[str, str] | None = None) -> JpegResponse:
    """The bytes a read found, or a 404: one answer for a hidden picture, no picture and a picture holding no preview."""

    image = None if picture is None else picture[field]
    if image is None:
        raise DocumentNotFoundError()

    return JpegResponse(image, headers=headers)


def find_media_refusal(einwilligung: Mapping[str, Any]) -> APIError | None:
    """`choices_stale`: the page offered an upload on a media consent withdrawn since."""

    if is_given("media", einwilligung["media"]):
        return None

    return APIError(HTTPStatus.CONFLICT, Code.CHOICES_STALE)


def build_public_picture_pipeline(photo_id: ObjectId, *, projection: Mapping[str, Any]) -> list[Mapping[str, Any]]:
    """One picture's `projection` where everyone may see the picture, and no document otherwise."""

    return [
        # By type, so a picture lacking the key stays hidden.
        {"$match": {"_id": photo_id, "report": {"$type": "null"}}},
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


def names_etag(if_none_match: str | None, etag: str) -> bool:
    """Whether the header lists `etag`, compared weakly, since a proxy may mark a tag weak on its way."""

    return if_none_match is not None and etag in [tag.strip().removeprefix("W/") for tag in if_none_match.split(",")]
