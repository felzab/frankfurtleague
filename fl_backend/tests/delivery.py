"""A mail the provider reported undeliverable, seeded straight into the Postausgang."""

from datetime import datetime
from typing import Any

from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.api.outbox.schemas import FLBewerbungLinkData, FLOutboxReference
from app.api.outbox.services import OwedMail, enqueue_mails
from app.core.collections import Collection
from app.shared.schemas.literals import FLKontaktSeat
from tests.outbox import MAIL_NOW


def _bouncing_mail(*, bewerbung_id: Any, seat: FLKontaktSeat, to: str) -> OwedMail:
    return OwedMail(
        key=f"{Collection.BEWERBUNGEN}/{bewerbung_id}/seeded-bounce/{seat}",
        to=to,
        data=FLBewerbungLinkData(kind="bewerbung_confirmation", saison_id="2026", name="Ada Ansprech", seats=[seat], deadline="2026-04-15"),
        reference=FLOutboxReference(collection=Collection.BEWERBUNGEN, id=bewerbung_id, seat=seat),
    )


async def a_mail_that_bounced(
    database: AsyncDatabase, client: AsyncMongoClient, *, bewerbung_id: Any, seat: FLKontaktSeat, to: str, now: datetime = MAIL_NOW
) -> None:
    """One mail about an application's seat, owed, sent and then reported undeliverable, as the drain and the provider leave it."""

    mail = _bouncing_mail(bewerbung_id=bewerbung_id, seat=seat, to=to)
    async with client.start_session() as session:
        await enqueue_mails(outbox_collection=database[Collection.OUTBOX], session=session, mails=[mail], now=now)
    await database[Collection.OUTBOX].update_one({"key": mail.key}, {"$set": {"state": "sent", "delivery": {"state": "undeliverable"}}})
