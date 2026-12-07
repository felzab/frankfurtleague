"""A ban entered through its route rather than seeded."""

from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.ban_list.admin_router import post_ban_list_entry
from app.api.ban_list.schemas import FLPostBanListEntryPayload, FLPostBanListEntryResponse
from tests.acts import acting_as
from tests.handles import wired
from tests.records import record_collections


async def ban_through_the_route(
    database: AsyncDatabase,
    client: AsyncMongoClient,
    *,
    email: str,
    ban_reason: str,
    by: str,
    today: str,
    grants: Any = None,
    notify: bool = False,
    dry_run: bool = False,
) -> FLPostBanListEntryResponse:
    """A ban as an administrator enters it: its own transaction and the anchors it writes, where `ban_document` seeds the row alone."""

    # The administrator `bind_actor` would bind: `record_act` reads who acted off the request.
    with acting_as(by):
        async with client.start_session(snapshot=True) as session:
            return await post_ban_list_entry(
                ban_list_data=FLPostBanListEntryPayload(email=email, ban_reason=ban_reason, notify=notify),
                **wired(post_ban_list_entry, database, **({} if grants is None else {"grants_collection": grants})),
                records=record_collections(database),
                db=client,
                today=today,
                germany_now=datetime.fromisoformat(today).replace(hour=12, tzinfo=ZoneInfo("Europe/Berlin")),
                session=session,
                dry_run=dry_run,
            )
