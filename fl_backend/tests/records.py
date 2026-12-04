"""The subject lookup's collections as a request holds them, any one replaced by name, and the sign-in's read outside a request."""

from collections.abc import Mapping
from datetime import datetime
from typing import Any

from pymongo.asynchronous.database import AsyncDatabase

from app.api.identity.lookup import RecordCollections
from app.api.identity.schemas import FLSignInResponse
from app.api.identity.system_router import get_sign_in
from app.core.collections import Collection
from app.shared.schemas.kontakt import FLEmailPayload
from tests.handles import wired


def record_collections(database: AsyncDatabase | Mapping[Collection, Any], **replaced: Any) -> RecordCollections:
    """The lookup as a request holds it, over one database or a mapping of stand-ins, any handle replaced by name."""

    return RecordCollections(**wired(RecordCollections, database, **replaced))


async def call_sign_in(database: AsyncDatabase, email: str, *, germany_now: datetime) -> FLSignInResponse:
    """The sign-in's read of `email` outside a request."""

    return await get_sign_in(
        sign_in_data=FLEmailPayload(email=email),
        records=record_collections(database),
        **wired(get_sign_in, database),
        germany_now=germany_now,
    )
