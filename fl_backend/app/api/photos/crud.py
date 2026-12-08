from collections.abc import Mapping
from http import HTTPStatus
from typing import Any, Final

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.photos.schemas import FLPictureKind
from app.core.codes import Code
from app.core.crud import delete_many_from_db, post_one_to_db
from app.core.exceptions import APIError, Subject
from app.core.recording import ACT_BY_SYSTEM, record_act
from app.shared.pictures import MatchPicture

SPIEL_PHOTOS_MAX: Final = 30


async def _insert(
    *,
    pictures_collection: AsyncCollection,
    kind: FLPictureKind,
    owner_id: ObjectId,
    saison_id: str | None,
    image: bytes,
    preview: bytes | None,
    session: AsyncClientSession,
) -> None:
    document = {"kind": kind, "owner_id": owner_id, "saison_id": saison_id, "image": image, "preview": preview, "report": None}
    await post_one_to_db(collection=pictures_collection, document=document, session=session)


async def replace_picture_in_session(
    *,
    pictures_collection: AsyncCollection,
    kind: FLPictureKind,
    owner_id: ObjectId,
    image: bytes,
    session: AsyncClientSession,
) -> None:
    """A pupil's photo or a club's logo in place of the standing one, refused `photo_reported` while a report hides that one."""

    standing = await pictures_collection.find_one({"owner_id": owner_id}, {"report": 1}, session=session)
    if standing is not None and standing["report"] is not None:
        raise APIError(HTTPStatus.CONFLICT, Code.PHOTO_REPORTED)

    # Judged above and deleted here in one transaction, so a report received in between conflicts with the delete.
    await remove_picture_in_session(pictures_collection=pictures_collection, db_filter={"owner_id": owner_id}, session=session)
    await _insert(
        pictures_collection=pictures_collection, kind=kind, owner_id=owner_id, saison_id=None, image=image, preview=None, session=session
    )


async def add_match_picture_in_session(
    *,
    pictures_collection: AsyncCollection,
    # Anchored by the caller, so two uploads to one match run one after another and the second counts the first.
    spiel_id: ObjectId,
    saison_id: str,
    picture: MatchPicture,
    session: AsyncClientSession,
) -> None:
    """One more picture of a match, refused `spiel_photos_full` past `SPIEL_PHOTOS_MAX`, hidden ones counted."""

    if await pictures_collection.count_documents({"owner_id": spiel_id}, session=session) >= SPIEL_PHOTOS_MAX:
        raise APIError(
            HTTPStatus.CONFLICT,
            Code.SPIEL_PHOTOS_FULL,
            subject=Subject(path=("spiel_id",), location="path", bounds={"max": SPIEL_PHOTOS_MAX}),
        )

    await _insert(
        pictures_collection=pictures_collection,
        kind="spiel",
        owner_id=spiel_id,
        saison_id=saison_id,
        image=picture.image,
        preview=picture.preview,
        session=session,
    )


async def remove_picture_in_session(
    *, pictures_collection: AsyncCollection, db_filter: Mapping[str, Any], session: AsyncClientSession
) -> Mapping[str, Any] | None:
    """The one picture `db_filter` names, its open report going with it, answered without its bytes; `None` where none stands."""

    return await pictures_collection.find_one_and_delete(db_filter, projection={"image": 0, "preview": 0}, session=session)


async def strip_the_saisons_pictures(
    *,
    pictures_collection: AsyncCollection,
    saison_id: str,
    # The caller has judged the season after ended, outside this session: a past season never reopens, so that still holds.
    session: AsyncClientSession,
) -> None:
    """Once the season after `saison_id` has ended, every picture of its matches, an open report going with its picture."""

    removed = await delete_many_from_db(collection=pictures_collection, db_filter={"saison_id": saison_id}, session=session)
    if removed.deleted_count:
        await record_act(
            collection=pictures_collection,
            action="retention.spiel_photos",
            by=ACT_BY_SYSTEM,
            saison_id=saison_id,
            count=removed.deleted_count,
            session=session,
        )
