from collections.abc import Iterable, Mapping
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession

from app.core.collections import Collection
from app.core.crud import pull_whole_from_db
from app.core.readonly import ReadDatabase


async def pull_pupil_names(
    *, db: ReadDatabase, spieler_ids: Iterable[ObjectId], session: AsyncClientSession | None = None
) -> dict[ObjectId, Mapping[str, Any]]:
    """The two names of each of these pupils a record still holds, by id, and nothing else of the record."""

    wanted = sorted(set(spieler_ids))
    if not wanted:
        return {}

    people = await pull_whole_from_db(
        collection=db[Collection.SPIELER], db_filter={"_id": {"$in": wanted}}, projection=["first_name", "last_name"], session=session
    )

    return {person["_id"]: person for person in people}
