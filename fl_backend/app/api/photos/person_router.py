from typing import Literal

from bson import ObjectId
from fastapi import APIRouter, status
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.account.services import find_own_entry_refusal
from app.api.identity.crud import refuse_without_a_seat, roles_of
from app.api.identity.lookup import RecordCollections, SubjectLookup
from app.api.identity.services import is_own_spieler
from app.api.photos.crud import note_removal, remove_picture_in_session, replace_picture_in_session
from app.api.photos.services import JPEG_BODY, Upload, find_photo_refusal
from app.api.spieler.services import build_self_pupil_filter
from app.core.crud import anchor_in_db, refuse
from app.core.dependencies import DBClient, PicturesCollection, SpielerCollection
from app.core.journal import Journal
from app.core.recording import ACT_BY_KONTAKT, record_act, seat_team_name
from app.core.routing import by_id
from app.core.security import PERSON_TIER, PersonIdentifier
from app.core.transactions import transact
from app.shared.pictures import logo_of, photo_of
from app.shared.schemas.custom import CustomObjectId

router = APIRouter(prefix="/photos", dependencies=PERSON_TIER)

LOGO_PATH = f"/teams{by_id('team_id')}/saisons/{{saison_id}}"


@router.put(
    "/self",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Upload the caller's own photo, or replace the standing one",
    openapi_extra=JPEG_BODY,
)
async def put_own_photo(
    upload: Upload,
    identifier: PersonIdentifier,
    spieler_collection: SpielerCollection,
    pictures_collection: PicturesCollection,
    db: DBClient,
) -> None:
    """Store the photo of the pupil the caller is, whose name and media consents both stand."""

    picture = await photo_of(upload)

    async def replace_it(session: AsyncClientSession) -> None:
        pupil = await spieler_collection.find_one(build_self_pupil_filter(identifier), {"einwilligung": 1}, session=session)
        refuse(find_own_entry_refusal(held=pupil is not None and is_own_spieler(pupil)))
        assert pupil is not None
        refuse(find_photo_refusal(pupil["einwilligung"]))

        # So an erasure or a withdrawal committed since conflicts, rather than leaving a photo of a person who is gone.
        await anchor_in_db(collection=spieler_collection, db_filter={"_id": pupil["_id"]}, session=session)
        await replace_picture_in_session(
            pictures_collection=pictures_collection, kind="spieler", owner_id=pupil["_id"], picture=picture, session=session
        )

    await transact(db, replace_it)


@router.delete("/self", status_code=status.HTTP_204_NO_CONTENT, summary="Remove the caller's own photo")
async def delete_own_photo(
    identifier: PersonIdentifier,
    records: SubjectLookup,
    pictures_collection: PicturesCollection,
    db: DBClient,
) -> None:
    """Delete the photo of the pupil the caller is, its open reports going with it; nothing where none stands."""

    journal = Journal()

    @journal.attempted
    async def remove_it(session: AsyncClientSession) -> None:
        subject = await roles_of(identifier, records, session=session)
        refuse(find_own_entry_refusal(held=subject.spieler is not None))
        assert subject.spieler is not None

        removed = await remove_picture_in_session(
            pictures_collection=pictures_collection, db_filter={"owner_id": subject.spieler.spieler_id}, session=session
        )
        if removed is not None:
            note_removal(journal, removed)

    async with journal:
        await transact(db, remove_it)


async def _record_the_logo(
    action: Literal["team.logo_changed", "team.logo_removed"],
    *,
    pictures_collection: AsyncCollection,
    records: RecordCollections,
    team_id: ObjectId,
    saison_id: str,
    session: AsyncClientSession,
) -> None:
    await record_act(
        collection=pictures_collection,
        action=action,
        by=ACT_BY_KONTAKT,
        team=await seat_team_name(records.saison_teams_collection, team_id=team_id, saison_id=saison_id, session=session),
        record_id=team_id,
        saison_id=saison_id,
        session=session,
    )


@router.put(
    LOGO_PATH,
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Upload a team's logo as its seat holder, or replace the standing one",
    openapi_extra=JPEG_BODY,
)
async def put_logo(
    team_id: CustomObjectId,
    saison_id: str,
    upload: Upload,
    identifier: PersonIdentifier,
    records: SubjectLookup,
    pictures_collection: PicturesCollection,
    db: DBClient,
) -> None:
    """Store the team's logo, as any contact seat of it may.

    A team holds one logo, which outlives the season the seat stands in.
    """

    picture = await logo_of(upload)

    async def replace_it(session: AsyncClientSession) -> None:
        await refuse_without_a_seat(identifier, records, team_id=team_id, saison_id=saison_id, session=session)

        await replace_picture_in_session(
            pictures_collection=pictures_collection, kind="team", owner_id=team_id, picture=picture, session=session
        )
        await _record_the_logo(
            "team.logo_changed",
            pictures_collection=pictures_collection,
            records=records,
            team_id=team_id,
            saison_id=saison_id,
            session=session,
        )

    await transact(db, replace_it)


@router.delete(LOGO_PATH, status_code=status.HTTP_204_NO_CONTENT, summary="Remove a team's logo as its seat holder")
async def delete_logo(
    team_id: CustomObjectId,
    saison_id: str,
    identifier: PersonIdentifier,
    records: SubjectLookup,
    pictures_collection: PicturesCollection,
    db: DBClient,
) -> None:
    """Delete the team's logo, as any contact seat of it may, its open reports going with it; nothing where none stands."""

    journal = Journal()

    @journal.attempted
    async def remove_it(session: AsyncClientSession) -> None:
        await refuse_without_a_seat(identifier, records, team_id=team_id, saison_id=saison_id, session=session)

        removed = await remove_picture_in_session(pictures_collection=pictures_collection, db_filter={"owner_id": team_id}, session=session)
        if removed is not None:
            note_removal(journal, removed)
            await _record_the_logo(
                "team.logo_removed",
                pictures_collection=pictures_collection,
                records=records,
                team_id=team_id,
                saison_id=saison_id,
                session=session,
            )

    async with journal:
        await transact(db, remove_it)
