from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.core.crud import delete_many_from_db
from app.core.recording import ACT_BY_SYSTEM, record_act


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
