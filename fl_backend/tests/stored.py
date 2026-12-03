"""The one row a case reads back, by its id or by a filter."""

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
