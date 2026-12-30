"""What a case reads back: the one row by its id or by a filter, where each season stands, and which keys an answer holds."""

from collections.abc import Mapping
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.collections import Collection


async def the_row(
    database: AsyncDatabase, collection: Collection, which: ObjectId | Mapping[str, Any], missing: str | None = None
) -> Mapping[str, Any]:
    """The one row `which` names, by its `_id` or by a filter, refused where none stands, `missing` wording why it should."""

    found = await database[collection].find_one(which)
    assert found is not None, missing or f"the {collection} collection holds no row matching {which}"

    return found


async def statuses_now(database: AsyncDatabase) -> dict[str, str]:
    """Each season's status, read outside any transaction as a later request reads it."""

    return {row["_id"]: row["status"] async for row in database[Collection.SAISONS].find({})}


def keys_anywhere(served: Any) -> set[str]:
    """Every key a served answer holds at any depth, since a check path by path proves only the paths somebody thought of."""

    if isinstance(served, Mapping):
        return {*served, *(key for value in served.values() for key in keys_anywhere(value))}
    if isinstance(served, list):
        return {key for value in served for key in keys_anywhere(value)}

    return set()
