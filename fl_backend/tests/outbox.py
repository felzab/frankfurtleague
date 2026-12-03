"""The clock a case owes mail under, and one drain of the Postausgang as the frontend's drain settles it."""

from datetime import UTC, datetime

from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.outbox.schemas import FLOutboxHandout, FLOutboxResultPayload
from app.api.outbox.system_router import post_handout, post_result
from tests.handles import wired

# The clock a case owes and drains its mails under.
MAIL_NOW = datetime(2126, 4, 16, 12, 30, tzinfo=UTC)


async def drained(database: AsyncDatabase, client: AsyncMongoClient, *, now: datetime = MAIL_NOW) -> list[FLOutboxHandout]:
    """Every mail owed now, handed out and reported sent, oldest first, as one drain of the frontend's settles them."""

    mails: list[FLOutboxHandout] = []
    while True:
        answer = await post_handout(**wired(post_handout, database), db=database, db_client=client, germany_now=now)
        if answer.lease is None:
            return mails

        for mail in answer.mails:
            await post_result(
                result_data=FLOutboxResultPayload(lease=answer.lease, id=mail.id, result="sent", delivery_reason=None),
                **wired(post_result, database),
                germany_now=now,
            )
        mails += answer.mails
